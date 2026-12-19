/**
 * A Model Context Protocol server over Streamable HTTP that exposes chosen
 * routes as tools. A tool call becomes an ordinary request to the route, so
 * validation, middleware (auth included) and error handling all apply.
 *
 * Stateless and dual-era: modern clients (2026-07-28, per-request `_meta`)
 * and legacy clients (2025-03-26 to 2025-11-25, `initialize` handshake) are
 * both served on the same endpoint. No sessions are minted.
 */
import type { Hono, Context as HonoContext, MiddlewareHandler } from "hono";
import type { ResolvedRoute } from "./app";
import { toJSONSchema, type JSONSchema, type JSONSchemaConverter } from "./json-schema";
import type { McpToolOptions } from "./metadata";
import { HttpError } from "./errors";
import { requestId } from "./request-scope";
import { parseSse } from "./sse-parse";
import { limitBody } from "./body-limit";

export const MODERN_VERSIONS = ["2026-07-28"] as const;
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;
const SUPPORTED = [...MODERN_VERSIONS, ...LEGACY_VERSIONS];

const META = {
    version: "io.modelcontextprotocol/protocolVersion",
    serverInfo: "io.modelcontextprotocol/serverInfo",
};

const ERR = {
    parse: -32700,
    invalidRequest: -32600,
    methodNotFound: -32601,
    invalidParams: -32602,
    internal: -32603,
    headerMismatch: -32020,
    unsupportedVersion: -32022,
};

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The MCP spec asks servers to validate Origin against DNS rebinding. A rebinding page sends
 * a matching Origin and Host, so "same origin" alone proves nothing: without an explicit
 * list, only loopback servers accept same-origin browser calls.
 */
function originAllowed(origin: string, requestUrl: string, allowed: string[] | undefined): boolean {
    if (allowed) return allowed.includes(origin);
    const url = new URL(requestUrl);
    return origin === url.origin && LOOPBACK.has(url.hostname);
}

/**
 * Options for the MCP endpoint (`resty({ mcp })`).
 * @experimental The MCP spec still changes between versions; this may change in a minor release. See API.md.
 */
export interface McpOptions {
    /** Endpoint path. Default `/mcp`. */
    path?: string;
    /** Server name and version reported to clients. */
    name: string;
    version: string;
    /** Guidance for the model on how to use these tools. */
    instructions?: string;
    /**
     * Origins allowed to call the endpoint from a browser. Requests without an
     * Origin header (most agents) are always allowed. Default: only same-origin
     * requests to a loopback host (localhost, 127.0.0.1, [::1]). Other browser
     * origins must be listed, because a same-origin check based on the Host header
     * can't stop DNS rebinding.
     */
    allowedOrigins?: string[];
    /** Request headers copied onto the route request a tool call makes. Default: authorization, cookie. */
    forwardHeaders?: string[];
    /**
     * How long clients may cache `tools/list`, in ms (2026-07-28 `ttlMs`). Tools are fixed when the
     * app starts, so the default is 5 minutes.
     */
    listTtlMs?: number;
    /** Largest JSON-RPC message accepted, in bytes. Default 1 MiB. */
    bodyLimit?: number | false;
    toJSONSchema?: JSONSchemaConverter;
}

interface Tool {
    name: string;
    route: ResolvedRoute;
    /** Which request part each flattened argument belongs to; undefined when arguments are nested by part. */
    flat?: Map<string, "params" | "query" | "body">;
    definition: Record<string, unknown>;
    /** Limits for streaming routes. */
    maxItems: number;
    maxDurationMs: number;
}

type Parts = "params" | "query" | "body";

function objectSchema(s: JSONSchema | undefined): { properties: Record<string, JSONSchema>; required: string[] } | undefined {
    if (!s || s.type !== "object" || typeof s.properties !== "object") return undefined;
    return { properties: s.properties as Record<string, JSONSchema>, required: (s.required as string[]) ?? [] };
}

function pathParamNames(path: string): string[] {
    return [...path.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]!);
}

function buildTool(route: ResolvedRoute, convert?: JSONSchemaConverter): Tool {
    const o = route.options;
    const opts: McpToolOptions = typeof o.mcp === "object" ? o.mcp : {};
    const name = opts.name ?? `${route.key}_${String(route.handler)}`.replace(/[^A-Za-z0-9_.-]/g, "_");
    if (!/^[A-Za-z0-9_.-]{1,128}$/.test(name)) throw new TypeError(`Invalid MCP tool name "${name}"`);
    if (o.headers) throw new TypeError(`MCP tool ${name}: routes with a headers schema can't be tools`);

    const parts: Partial<Record<Parts, JSONSchema>> = {};
    if (o.params) parts.params = toJSONSchema(o.params, "input", convert);
    else if (pathParamNames(route.path).length > 0) {
        parts.params = {
            type: "object",
            properties: Object.fromEntries(pathParamNames(route.path).map((p) => [p, { type: "string" }])),
            required: pathParamNames(route.path),
        };
    }
    if (o.query) parts.query = toJSONSchema(o.query, "input", convert);
    if (o.body) parts.body = toJSONSchema(o.body, "input", convert);

    // Flatten into one object when every part is an object schema and no names collide; models do better with flat args.
    let flat: Map<string, Parts> | undefined = new Map();
    const properties: Record<string, JSONSchema> = {};
    const required: string[] = [];
    for (const [part, schema] of Object.entries(parts) as [Parts, JSONSchema][]) {
        const obj = objectSchema(schema);
        if (!obj || Object.keys(obj.properties).some((k) => flat!.has(k))) {
            flat = undefined;
            break;
        }
        for (const [k, v] of Object.entries(obj.properties)) {
            flat.set(k, part);
            properties[k] = v;
        }
        required.push(...obj.required);
    }
    let inputSchema: JSONSchema;
    if (flat) {
        inputSchema = { type: "object", properties, ...(required.length > 0 && { required }) };
        if (flat.size === 0) inputSchema = { type: "object", additionalProperties: false };
    } else {
        inputSchema = {
            type: "object",
            properties: parts,
            required: (Object.keys(parts) as Parts[]).filter((p) => p !== "query"),
        };
    }

    const output = o.response ? toJSONSchema(o.response, "output", convert) : undefined;
    const readOnly = route.method === "GET" || route.method === "HEAD";
    const definition: Record<string, unknown> = {
        name,
        ...(opts.title && { title: opts.title }),
        description: opts.description ?? o.description ?? o.summary ?? `${route.method} ${route.path}`,
        inputSchema,
        ...(!route.streaming && output?.type === "object" && { outputSchema: output }),
        annotations: {
            readOnlyHint: readOnly,
            destructiveHint: route.method === "DELETE",
            idempotentHint: readOnly || route.method === "PUT" || route.method === "DELETE",
            ...opts.annotations,
        },
    };
    const maxItems = opts.maxItems ?? 100;
    const maxDurationMs = opts.maxDurationMs ?? 30_000;
    if (!(maxItems > 0) || !(maxDurationMs > 0)) throw new TypeError(`MCP tool ${name}: maxItems and maxDurationMs must be positive`);
    return { name, route, flat, definition, maxItems, maxDurationMs };
}

/** Collects the tools declared on routes. Throws on duplicate names. */
export function collectTools(routes: ResolvedRoute[], convert?: JSONSchemaConverter): Tool[] {
    const tools: Tool[] = [];
    const seen = new Set<string>();
    for (const route of routes) {
        if (!route.options.mcp) continue;
        const tool = buildTool(route, convert);
        if (seen.has(tool.name)) throw new TypeError(`Duplicate MCP tool name "${tool.name}"`);
        seen.add(tool.name);
        tools.push(tool);
    }
    return tools;
}

function splitArguments(tool: Tool, args: Record<string, unknown>): Partial<Record<Parts, Record<string, unknown> | unknown>> {
    if (!tool.flat) return args as Partial<Record<Parts, unknown>>;
    const out: Partial<Record<Parts, Record<string, unknown>>> = {};
    for (const [k, v] of Object.entries(args)) {
        const part = tool.flat.get(k);
        if (!part) continue; // unknown argument: ignore, as the route schema would
        (out[part] ??= {})[k] = v;
    }
    return out;
}

function toRequest(tool: Tool, args: Record<string, unknown>, base: URL, headers: Headers): Request {
    const parts = splitArguments(tool, args);
    const params = (parts.params ?? {}) as Record<string, unknown>;
    const path = tool.route.path.replace(/:([A-Za-z0-9_]+)/g, (_, n: string) =>
        encodeURIComponent(String(params[n] ?? "")),
    );
    const url = new URL(path, base);
    for (const [k, v] of Object.entries((parts.query ?? {}) as Record<string, unknown>)) {
        if (v === undefined || v === null) continue;
        for (const item of Array.isArray(v) ? v : [v]) url.searchParams.append(k, String(item));
    }
    const hasBody = tool.route.options.body !== undefined;
    if (hasBody) headers.set("content-type", "application/json");
    return new Request(url, {
        method: tool.route.method,
        headers,
        body: hasBody ? JSON.stringify(parts.body ?? {}) : undefined,
    });
}

const decodeHeader = (value: string | undefined): string | undefined => {
    const m = value?.match(/^=\?base64\?(.*)\?=$/);
    if (!m) return value;
    try {
        return new TextDecoder().decode(Uint8Array.from(atob(m[1]!), (ch) => ch.charCodeAt(0)));
    } catch {
        return undefined;
    }
};

type JsonRpcId = string | number | null;

interface Collected {
    items: unknown[];
    /** Why reading stopped early, when it did. */
    stopped?: string;
    error?: unknown;
}

/**
 * Reads a streaming route's events into a list. Stops at `maxItems` or after
 * `maxMs`, whichever comes first, and cancels the route's generator then.
 */
function collect(body: ReadableStream, maxItems: number, maxMs: number) {
    return async (onItem?: (item: unknown, n: number) => void): Promise<Collected> => {
        const items: unknown[] = [];
        const timeout = new AbortController();
        const timer = setTimeout(() => timeout.abort(), maxMs);
        try {
            for await (const { event, data } of parseSse(body, timeout.signal)) {
                if (event === "error") return { items, error: data };
                items.push(data);
                onItem?.(data, items.length);
                if (items.length >= maxItems) return { items, stopped: `${maxItems} items` }; // leaving the loop cancels the route
            }
        } catch (error) {
            return { items, error: error instanceof Error ? error.message : String(error) };
        } finally {
            clearTimeout(timer);
        }
        return timeout.signal.aborted ? { items, stopped: `${maxMs} ms` } : { items };
    };
}

const truncate = (s: string, max = 1000) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Registers the MCP endpoint on the Hono app. */
export function mountMcp(
    hono: Hono,
    routes: ResolvedRoute[],
    options: McpOptions,
    wrap: (handler: MiddlewareHandler) => MiddlewareHandler = (h) => h,
): Tool[] {
    const path = options.path ?? "/mcp";
    const tools = collectTools(routes, options.toJSONSchema);
    const byName = new Map(tools.map((t) => [t.name, t]));
    const forward = (options.forwardHeaders ?? ["authorization", "cookie"]).map((h) => h.toLowerCase());
    const serverInfo = { name: options.name, version: options.version };
    const capabilities = { tools: { listChanged: false } };

    const reply = (c: HonoContext, id: JsonRpcId, result: unknown, status = 200) =>
        c.json({ jsonrpc: "2.0", id, result }, status as 200);
    const fail = (c: HonoContext, id: JsonRpcId, code: number, message: string, status = 200, data?: unknown) =>
        c.json({ jsonrpc: "2.0", id, error: { code, message, ...(data !== undefined && { data }) } }, status as 200);

    hono.on(["GET", "DELETE"], path, (c) => c.body(null, 405, { Allow: "POST" }));

    hono.post(path, wrap(async (c) => {
        const origin = c.req.header("origin");
        if (origin) {
            if (!originAllowed(origin, c.req.url, options.allowedOrigins)) {
                return fail(c, null, ERR.invalidRequest, "Origin not allowed", 403);
            }
        }

        let msg: { jsonrpc?: string; id?: JsonRpcId; method?: string; params?: Record<string, unknown> };
        try {
            limitBody(c, options.bodyLimit ?? 1_048_576);
            msg = await c.req.json();
        } catch (error) {
            if (error instanceof HttpError) return fail(c, null, ERR.invalidRequest, error.message, error.status);
            return fail(c, null, ERR.parse, "Parse error", 400);
        }
        if (!msg || typeof msg !== "object" || Array.isArray(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
            return fail(c, null, ERR.invalidRequest, "Invalid request: expected one JSON-RPC 2.0 message", 400);
        }
        if (msg.id === undefined) return c.body(null, 202); // notification

        const id = msg.id;
        const params = msg.params ?? {};
        const meta = (params._meta ?? {}) as Record<string, unknown>;
        const metaVersion = meta[META.version] as string | undefined;
        const headerVersion = c.req.header("mcp-protocol-version");
        const modern = metaVersion !== undefined;

        if (modern) {
            if (!(MODERN_VERSIONS as readonly string[]).includes(metaVersion)) {
                return fail(c, id, ERR.unsupportedVersion, "Unsupported protocol version", 400, {
                    supported: SUPPORTED,
                    requested: metaVersion,
                });
            }
            if (headerVersion !== metaVersion) {
                return fail(c, id, ERR.headerMismatch, "Header mismatch: MCP-Protocol-Version must match _meta", 400);
            }
            if (c.req.header("mcp-method") !== msg.method) {
                return fail(c, id, ERR.headerMismatch, "Header mismatch: Mcp-Method must match the method", 400);
            }
            if (msg.method === "tools/call" && decodeHeader(c.req.header("mcp-name")) !== params.name) {
                return fail(c, id, ERR.headerMismatch, "Header mismatch: Mcp-Name must match params.name", 400);
            }
        } else if (msg.method !== "initialize" && headerVersion && !(LEGACY_VERSIONS as readonly string[]).includes(headerVersion)) {
            return fail(c, id, ERR.unsupportedVersion, "Unsupported protocol version", 400, {
                supported: SUPPORTED,
                requested: headerVersion,
            });
        }

        // Modern results name the server in _meta (SHOULD); legacy ones carry nothing extra.
        const complete = <T extends object>(result: T) =>
            modern
                ? { resultType: "complete", ...result, _meta: { [META.serverInfo]: serverInfo, ...(result as { _meta?: object })._meta } }
                : result;

        switch (msg.method) {
            case "initialize": {
                const requested = params.protocolVersion as string | undefined;
                const protocolVersion = (LEGACY_VERSIONS as readonly string[]).includes(requested ?? "")
                    ? requested
                    : LEGACY_VERSIONS[0];
                return reply(c, id, {
                    protocolVersion,
                    capabilities,
                    serverInfo,
                    ...(options.instructions && { instructions: options.instructions }),
                });
            }
            case "server/discover":
                return reply(
                    c,
                    id,
                    complete({
                        supportedVersions: SUPPORTED,
                        capabilities,
                        ...(options.instructions && { instructions: options.instructions }),
                    }),
                );
            case "ping":
                // Removed in 2026-07-28; legacy clients still use it.
                if (modern) break;
                return reply(c, id, {});
            case "tools/list":
                return reply(
                    c,
                    id,
                    complete({
                        tools: tools.map((t) => t.definition),
                        // 2026-07-28 CacheableResult. The list is the same for every client.
                        ...(modern && { ttlMs: options.listTtlMs ?? 300_000, cacheScope: "public" }),
                    }),
                );
            case "tools/call": {
                const tool = byName.get(params.name as string);
                if (!tool) return fail(c, id, ERR.invalidParams, `Unknown tool: ${String(params.name)}`);
                const args = params.arguments ?? {};
                if (typeof args !== "object" || Array.isArray(args)) {
                    return fail(c, id, ERR.invalidParams, "arguments must be an object");
                }
                const headers = new Headers();
                for (const h of forward) {
                    const v = c.req.header(h);
                    if (v) headers.set(h, v);
                }
                // Trace context travels in _meta (2026-07-28); hand it to the route as W3C headers.
                for (const key of ["traceparent", "tracestate", "baggage"]) {
                    if (typeof meta[key] === "string") headers.set(key, meta[key] as string);
                }
                const rid = requestId();
                if (rid) headers.set("x-request-id", rid);

                const res = await hono.fetch(toRequest(tool, args as Record<string, unknown>, new URL(c.req.url), headers));

                if (tool.route.streaming && res.ok && res.body && (res.headers.get("content-type") ?? "").includes("text/event-stream")) {
                    const progressToken = meta.progressToken as string | number | undefined;
                    const items = collect(res.body, tool.maxItems, tool.maxDurationMs);
                    const finish = (r: Collected) => {
                        const text = JSON.stringify(r.items);
                        const content = [{ type: "text", text }];
                        if (r.stopped) content.push({ type: "text", text: `Stopped reading after ${r.stopped} (the tool's limit).` });
                        if (r.error !== undefined) content.push({ type: "text", text: `Error: ${JSON.stringify(r.error)}` });
                        return complete({
                            content,
                            ...(r.error === undefined && { structuredContent: modern ? r.items : { items: r.items } }),
                            isError: r.error !== undefined,
                        });
                    };
                    // With a progress token and an SSE-capable client, report each item as it arrives.
                    if (progressToken !== undefined && (c.req.header("accept") ?? "").includes("text/event-stream")) {
                        const encoder = new TextEncoder();
                        const send = (message: unknown) => encoder.encode(`event: message\ndata: ${JSON.stringify(message)}\n\n`);
                        const stream = new ReadableStream<Uint8Array>({
                            async start(controller) {
                                const result = await items((item, n) =>
                                    controller.enqueue(
                                        send({
                                            jsonrpc: "2.0",
                                            method: "notifications/progress",
                                            params: { progressToken, progress: n, message: truncate(JSON.stringify(item)) },
                                        }),
                                    ),
                                );
                                controller.enqueue(send({ jsonrpc: "2.0", id, result: finish(result) }));
                                controller.close();
                            },
                        });
                        return new Response(stream, {
                            headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
                        });
                    }
                    return reply(c, id, finish(await items()));
                }

                const text = await res.text();
                let data: unknown = text;
                if ((res.headers.get("content-type") ?? "").includes("application/json")) {
                    try {
                        data = JSON.parse(text);
                    } catch {
                        // keep raw text
                    }
                }
                const isError = !res.ok;
                const content = [
                    { type: "text", text: res.status === 204 ? "Done (no content)" : typeof data === "string" ? data : JSON.stringify(data) },
                ];
                return reply(
                    c,
                    id,
                    complete({
                        content,
                        // Legacy revisions only allow an object here; modern ones allow any JSON value.
                        ...(!isError &&
                            data !== null &&
                            typeof data === "object" &&
                            (modern || !Array.isArray(data)) && { structuredContent: data }),
                        isError,
                    }),
                );
            }
        }
        return fail(c, id, ERR.methodNotFound, `Method not found: ${msg.method}`, modern ? 404 : 200);
    }));

    return tools;
}
