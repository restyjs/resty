import { Hono, type Context as HonoContext, type MiddlewareHandler } from "hono";
import { contextStorage } from "hono/context-storage";
import { requestId } from "hono/request-id";
import type { RouteContext } from "./context";
import { Container, type Constructor, type Provider } from "./di";
import { HttpError, ValidationError, type RequestPart, type ValidationIssue } from "./errors";
import { readMetadata, type HttpMethod, type RouteOptions } from "./metadata";
import { buildOpenAPI, docsPage, type OpenAPIOptions } from "./openapi";
import type { StandardSchemaV1 } from "./standard-schema";
import { mountMcp, type McpOptions } from "./mcp";
import { isAsyncGeneratorFunction, isAsyncIterable, sseResponse } from "./streaming";

/**
 * Controllers as a list, or as a record whose keys name them. The record form
 * is what the typed client uses: `{ todos: TodoController }` gives `client.todos`.
 */
export type Controllers = Constructor[] | Record<string, Constructor>;

export interface RestyOptions<C extends Controllers = Controllers> {
    controllers: C;
    /** Overrides or extra values for the container, e.g. a fake service in tests. */
    providers?: Provider[];
    /** Hono middleware that runs before every route. */
    middleware?: MiddlewareHandler[];
    /**
     * Serve an OpenAPI document at `path` (default `/openapi.json`), and an
     * interactive API reference at `docs` (default `/docs`; `false` turns it off).
     */
    openapi?: OpenAPIOptions & { path?: string; docs?: string | false };
    /**
     * Gives every request an id (from a valid incoming `X-Request-Id`, else a new UUID),
     * echoed in the response header and readable with `requestId()`. On by default.
     */
    requestId?: false | { headerName?: string };
    /**
     * Serve a Model Context Protocol endpoint so AI agents can call routes
     * marked with `mcp: true` as tools. Off unless set.
     */
    mcp?: McpOptions;
    /** Called with every error that is not an HttpError, before the 500 response. */
    onError?: (error: unknown, c: HonoContext) => void;
}

export interface ResolvedRoute {
    method: HttpMethod;
    path: string;
    /** The controller's key in a record of controllers, or its class name in a list. */
    key: string;
    controller: Constructor;
    handler: string | symbol;
    options: RouteOptions;
    /** True for `async *` handlers, which respond with server-sent events. */
    streaming: boolean;
}

/** Where each handler lives: `manifest[controllerKey][methodName] = { method, path }`. JSON-safe. */
export type Manifest = Record<string, Record<string, { method: HttpMethod; path: string }>>;

export interface RestyApp<C extends Controllers = Controllers> {
    /** Type-only: the controllers this app was built from, for `createClient<typeof app>`. */
    readonly __controllers?: C;
    /** Web-standard handler: pass it to Bun.serve, Deno.serve, @hono/node-server or a worker. */
    fetch: (request: Request) => Response | Promise<Response>;
    /** Sends a request straight to the app, with no server. Handy in tests. */
    request: (input: string | Request | URL, init?: RequestInit) => Promise<Response>;
    /** Every registered route, in registration order. */
    routes: ResolvedRoute[];
    container: Container;
    /** The underlying Hono app, for anything resty does not wrap. */
    hono: Hono;
    openapi: (options: OpenAPIOptions) => Record<string, unknown>;
    /**
     * Runs every `onInit()` hook. Called for you before the first request, so
     * calling it yourself is only needed to fail fast at startup. Safe to call twice.
     */
    init: () => Promise<void>;
    /** Runs every `onDestroy()` hook; requests after this get 503. Wire it to SIGTERM for graceful shutdown. */
    close: () => Promise<void>;
    /** The route manifest the typed client needs. Serve it, or write it to a file at build time. */
    manifest: () => Manifest;
}

function joinPath(...parts: string[]): string {
    const joined = parts
        .map((p) => p.replace(/^\/+|\/+$/g, ""))
        .filter(Boolean)
        .join("/");
    return "/" + joined;
}

function formatPath(path: StandardSchemaV1.Issue["path"]): string {
    if (!path) return "";
    return path.map((seg) => String(typeof seg === "object" ? seg.key : seg)).join(".");
}

async function validate(
    schema: StandardSchemaV1 | undefined,
    value: unknown,
    part: RequestPart,
    issues: ValidationIssue[],
): Promise<unknown> {
    if (!schema) return value;
    const result = await schema["~standard"].validate(value);
    if (result.issues) {
        for (const issue of result.issues) {
            issues.push({ in: part, path: formatPath(issue.path), message: issue.message });
        }
        return undefined;
    }
    return result.value;
}

async function readBody(c: HonoContext): Promise<unknown> {
    const method = c.req.method;
    if (method === "GET" || method === "HEAD") return undefined;
    const type = c.req.header("content-type") ?? "";
    if (type.includes("application/json")) {
        const text = await c.req.text();
        if (text === "") return undefined;
        try {
            return JSON.parse(text);
        } catch {
            throw new HttpError(400, "Malformed JSON body");
        }
    }
    if (type.includes("multipart/form-data") || type.includes("application/x-www-form-urlencoded")) {
        return c.req.parseBody();
    }
    if (type.startsWith("text/")) return c.req.text();
    return undefined;
}

async function buildContext(c: HonoContext, options: RouteOptions): Promise<RouteContext> {
    const issues: ValidationIssue[] = [];
    const headers: Record<string, string> = {};
    c.req.raw.headers.forEach((value, key) => {
        headers[key] = value;
    });
    const [params, query, hdrs, body] = await Promise.all([
        validate(options.params, c.req.param(), "params", issues),
        validate(options.query, c.req.query(), "query", issues),
        validate(options.headers, headers, "headers", issues),
        readBody(c).then((raw) => validate(options.body, raw, "body", issues)),
    ]);
    if (issues.length > 0) throw new ValidationError(issues);
    return {
        params,
        query,
        headers: hdrs,
        body,
        request: c.req.raw,
        c,
        set: { headers: new Headers() },
    } as RouteContext;
}

function toResponse(
    c: HonoContext,
    result: unknown,
    ctx: RouteContext,
    options: RouteOptions,
    onError?: (error: unknown) => void,
): Response {
    if (result instanceof Response) return result;
    const headers = ctx.set.headers;
    if (typeof result !== "string" && isAsyncIterable(result)) {
        const sse = sseResponse(result, { status: ctx.set.status ?? options.status, headers, onError });
        // newResponse keeps headers set by middleware, such as X-Request-Id.
        return c.newResponse(sse.body, sse);
    }
    let response: Response;
    if (result === undefined) {
        response = c.body(null, (ctx.set.status ?? options.status ?? 204) as 204);
    } else {
        const status = (ctx.set.status ?? options.status ?? 200) as 200;
        response = typeof result === "string" ? c.text(result, status) : c.json(result as object, status);
    }
    headers.forEach((value, key) => response.headers.set(key, value));
    return response;
}

/** Creates a resty app from decorated controller classes. */
export function resty<const C extends Controllers>(options: RestyOptions<C>): RestyApp<C> {
    const appOptions = options;
    const hono = new Hono();
    const container = new Container(options.providers);
    const routes: ResolvedRoute[] = [];

    let closed = false;
    hono.use(contextStorage());
    if (options.requestId !== false) hono.use(requestId(options.requestId || {}));
    hono.use(async (c, next) => {
        if (closed) return c.json({ error: "Service Unavailable" }, 503);
        await next();
    });
    for (const mw of options.middleware ?? []) hono.use(mw);

    const entries: [string, Constructor][] = Array.isArray(options.controllers)
        ? options.controllers.map((c) => [c.name, c])
        : Object.entries(options.controllers);

    for (const [key, controller] of entries) {
        const meta = readMetadata(controller);
        if (!meta.controller) {
            throw new TypeError(`${controller.name} is missing the @Controller() decorator`);
        }
        const instance = container.resolve(controller) as Record<string | symbol, (ctx: RouteContext) => unknown>;

        for (const route of meta.routes) {
            const path = joinPath(meta.controller.prefix, route.path);
            const middleware = [...meta.classMiddleware, ...meta.methodMiddleware(route.handler)];
            const tags = route.options.tags ?? meta.controller.tags;
            const options = { ...route.options, tags };
            const streaming = isAsyncGeneratorFunction(instance[route.handler]);
            routes.push({ method: route.method, path, key, controller, handler: route.handler, options, streaming });

            const handler: MiddlewareHandler = async (c) => {
                const ctx = await buildContext(c, options);
                const result = await instance[route.handler](ctx);
                return toResponse(c, result, ctx, options, (error) => appOptions.onError?.(error, c));
            };
            // Hono's overloads cannot type a spread of middleware, so register the chain via a plain signature.
            const on = hono.on.bind(hono) as (method: string, path: string, ...handlers: MiddlewareHandler[]) => unknown;
            on(route.method, path, ...middleware, handler);
        }
    }

    hono.onError((error, c) => {
        if (error instanceof HttpError) {
            return c.json(error.toJSON(), error.status as 400);
        }
        // Errors from Hono middleware (e.g. jwt, bearerAuth) carry their own response.
        const maybe = error as { getResponse?: () => Response };
        if (typeof maybe.getResponse === "function") return maybe.getResponse();
        options.onError?.(error, c);
        return c.json({ error: "Internal Server Error" }, 500);
    });

    if (options.mcp) mountMcp(hono, routes, { toJSONSchema: options.openapi?.toJSONSchema, ...options.mcp });

    hono.notFound((c) => c.json({ error: "Not Found" }, 404));

    const openapi = (opts: OpenAPIOptions) => buildOpenAPI(routes, opts);
    if (options.openapi) {
        const doc = openapi(options.openapi);
        const specPath = options.openapi.path ?? "/openapi.json";
        hono.get(specPath, (c) => c.json(doc));
        const docsPath = options.openapi.docs ?? "/docs";
        if (docsPath !== false) {
            const html = docsPage(options.openapi.info.title, specPath);
            hono.get(docsPath, (c) => c.html(html));
        }
    }

    const manifest = (): Manifest => {
        const out: Manifest = {};
        for (const r of routes) {
            if (typeof r.handler !== "string") continue;
            (out[r.key] ??= {})[r.handler] = { method: r.method, path: r.path };
        }
        return out;
    };

    let initializing: Promise<void> | undefined;
    const init = () => (initializing ??= container.init());
    const close = async () => {
        closed = true;
        await initializing?.catch(() => undefined);
        await container.destroy();
    };

    return {
        fetch: async (request) => {
            await init();
            return hono.fetch(request);
        },
        request: async (input, reqInit) => {
            await init();
            return hono.request(input, reqInit);
        },
        init,
        close,
        routes,
        container,
        hono,
        openapi,
        manifest,
    };
}
