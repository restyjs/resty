import { Hono, type Context as HonoContext, type ExecutionContext, type MiddlewareHandler } from "hono";
import type { RouteContext } from "./context";
import { Container, type Constructor, type Provider } from "./di";
import { HttpError, ValidationError, errorBody, errorResponse, type ErrorFormat, type RequestPart, type ValidationIssue } from "./errors";
import { readMetadata, type HttpMethod, type RouteOptions } from "./metadata";
import { buildOpenAPI, docsPage, type OpenAPIOptions } from "./openapi";
import type { StandardSchemaV1 } from "./standard-schema";
import { mountMcp, type McpOptions } from "./mcp";
import { limitBody } from "./body-limit";
import { currentStore, idFor, runInRequest, type RequestStore } from "./request-scope";
import { isAsyncGeneratorFunction, isAsyncIterable, sseResponse } from "./streaming";
import type { UpgradeWebSocket } from "hono/ws";
import { webSocketHandler, type WsCtx, type WsHandlers, type WsOptions } from "./websocket";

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
    openapi?: OpenAPIOptions & {
        path?: string;
        docs?: string | false;
        /** Serve the reference UI's script from elsewhere, e.g. your own host. Defaults to a pinned, SRI-checked CDN copy. */
        docsScript?: { src: string; integrity?: string };
    };
    /**
     * Gives every request an id (from a valid incoming `X-Request-Id`, else a new UUID),
     * echoed in the response header and readable with `requestId()`. On by default.
     */
    requestId?: false | { headerName?: string };
    /**
     * Track each request in AsyncLocalStorage so `RequestValue`, `currentContext()`
     * and `requestId()` work anywhere below a handler. On by default. Turning it off
     * buys throughput on Node versions before 24, where AsyncLocalStorage is costly.
     */
    requestScope?: boolean;
    /**
     * Serve a Model Context Protocol endpoint so AI agents can call routes
     * marked with `mcp: true` as tools. Off unless set.
     */
    mcp?: McpOptions;
    /**
     * Largest request body accepted, in bytes. Bigger bodies get 413 before they are read.
     * Default 1 MiB; raise it per route with the `bodyLimit` route option, or `false` to turn it off.
     */
    bodyLimit?: number | false;
    /**
     * Your runtime's WebSocket upgrade helper, needed for `@Ws()` routes:
     * `upgradeWebSocket` from `@hono/node-server`, `@hono/bun`, `@hono/deno` or `@hono/cloudflare-workers`.
     */
    websocket?: UpgradeWebSocket;
    /** Called with every error that is not an HttpError, before the 500 response. */
    onError?: (error: unknown, c: HonoContext) => void;
    /**
     * The shape of every error response: `"json"` (default) sends `{ "error": message, ...details }`,
     * `"problem"` sends RFC 9457 problem details as `application/problem+json`.
     */
    errorFormat?: ErrorFormat;
}

/** Sends an error through Hono's context, so headers set by middleware (CORS, request id) are kept. */
function sendError(
    c: HonoContext,
    format: ErrorFormat | undefined,
    status: number,
    message: string,
    details?: Record<string, unknown>,
    headers?: Record<string, string>,
): Response {
    const response = c.json(errorBody(format, status, message, details), status as 400, headers);
    if (format === "problem") response.headers.set("content-type", "application/problem+json");
    return response;
}

/**
 * A route as resty registered it: `app.routes`, and the input to `buildOpenAPI()`.
 * @experimental May change in a minor release; see API.md.
 */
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
    /** True for `@Ws()` routes. */
    websocket: boolean;
    /** Every middleware the route runs: the app's, then the controller's, then the route's own. */
    middleware: MiddlewareHandler[];
}

/** Where each handler lives: `manifest[controllerKey][methodName] = { method, path }`. JSON-safe. */
export type Manifest = Record<string, Record<string, { method: HttpMethod; path: string; ws?: true }>>;

export interface RestyApp<C extends Controllers = Controllers> {
    /** Type-only: the controllers this app was built from, for `createClient<typeof app>`. */
    readonly __controllers?: C;
    /**
     * The web-standard handler. Pass it to your runtime as is: the runtime's extra
     * arguments (Node's request info, Workers' env and execution context) reach
     * middleware as `c.env` and `c.executionCtx`.
     */
    fetch: (request: Request, env?: unknown, executionCtx?: ExecutionContext) => Response | Promise<Response>;
    /** Sends a request straight to the app, with no server. Handy in tests. */
    request: (input: string | Request | URL, init?: RequestInit) => Promise<Response>;
    /** Every registered route, in registration order. */
    routes: ResolvedRoute[];
    container: Container;
    /** The underlying Hono app, for anything resty does not wrap. */
    hono: Hono;
    /**
     * The OpenAPI document. Uses the `openapi` options given to `resty()`; pass options to override
     * them, or to build a document for an app that doesn't serve one (`info` is then required).
     */
    openapi: (options?: Partial<OpenAPIOptions>) => Record<string, unknown>;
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

async function readBody(c: HonoContext, limit?: number | false): Promise<unknown> {
    const method = c.req.method;
    if (method === "GET" || method === "HEAD") return undefined;
    limitBody(c, limit);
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

/** The handler context. Unvalidated parts are read lazily, so routes that don't use them pay nothing. */
class Context implements RouteContext {
    private _params?: unknown;
    private _query?: unknown;
    private _headers?: unknown;
    private _set?: { status?: number; headers: Headers };
    body: unknown;
    readonly request: Request;

    constructor(readonly c: HonoContext) {
        this.request = c.req.raw;
    }

    get params(): Record<string, string> {
        return (this._params ??= this.c.req.param()) as Record<string, string>;
    }
    set params(value: unknown) {
        this._params = value;
    }
    get query(): Record<string, string | undefined> {
        return (this._query ??= this.c.req.query()) as Record<string, string | undefined>;
    }
    set query(value: unknown) {
        this._query = value;
    }
    get headers(): Record<string, string> {
        return (this._headers ??= headersRecord(this.request.headers)) as Record<string, string>;
    }
    set headers(value: unknown) {
        this._headers = value;
    }
    get set(): { status?: number; headers: Headers } {
        return (this._set ??= { headers: new Headers() });
    }
    /** Whether a handler touched `set`, so the response needs its status or headers. */
    get hasSet(): boolean {
        return this._set !== undefined;
    }
}

function headersRecord(headers: Headers): Record<string, string> {
    const out: Record<string, string> = {};
    headers.forEach((value, key) => {
        out[key] = value;
    });
    return out;
}

async function buildContext(c: HonoContext, options: RouteOptions): Promise<Context> {
    const ctx = new Context(c);
    const needsBody = c.req.method !== "GET" && c.req.method !== "HEAD";
    if (!options.params && !options.query && !options.headers && !options.body) {
        if (needsBody) ctx.body = await readBody(c, options.bodyLimit);
        return ctx;
    }
    const issues: ValidationIssue[] = [];
    if (options.params) ctx.params = await validate(options.params, c.req.param(), "params", issues);
    if (options.query) ctx.query = await validate(options.query, c.req.query(), "query", issues);
    if (options.headers) ctx.headers = await validate(options.headers, headersRecord(c.req.raw.headers), "headers", issues);
    const raw = needsBody ? await readBody(c, options.bodyLimit) : undefined;
    ctx.body = options.body ? await validate(options.body, raw, "body", issues) : raw;
    if (issues.length > 0) throw new ValidationError(issues);
    return ctx;
}

function toResponse(
    c: HonoContext,
    result: unknown,
    ctx: Context,
    options: RouteOptions,
    onError?: (error: unknown) => void,
    errorFormat?: ErrorFormat,
): Response {
    if (result instanceof Response) return result;
    const set = ctx.hasSet ? ctx.set : undefined;
    if (typeof result !== "string" && isAsyncIterable(result)) {
        const sse = sseResponse(result, { status: set?.status ?? options.status, headers: set?.headers, onError, errorFormat });
        // newResponse keeps headers set by middleware, such as X-Request-Id.
        return c.newResponse(sse.body, sse);
    }
    let response: Response;
    if (result === undefined) {
        response = c.body(null, (set?.status ?? options.status ?? 204) as 204);
    } else {
        const status = (set?.status ?? options.status ?? 200) as 200;
        response = typeof result === "string" ? c.text(result, status) : c.json(result as object, status);
    }
    set?.headers.forEach((value, key) => response.headers.set(key, value));
    return response;
}

/** Creates a resty app from decorated controller classes. */
export function resty<const C extends Controllers>(options: RestyOptions<C>): RestyApp<C> {
    const appOptions = options;
    const hono = new Hono();
    const container = new Container(options.providers);
    const routes: ResolvedRoute[] = [];

    let closed = false;
    const ridHeader = options.requestId === false ? undefined : (options.requestId?.headerName ?? "X-Request-Id");
    const scoped = options.requestScope !== false;

    /**
     * Resty's per-request core: the request's async context and request id echo.
     * Kept synchronous on the common path, since every extra async frame shows up in throughput.
     */
    const core = <R>(c: HonoContext, next: () => Promise<R>): Promise<R> => {
        if (!scoped) return next();
        const store: RequestStore = { c, container, idHeader: ridHeader };
        if (!ridHeader || c.req.header(ridHeader) === undefined) return runInRequest(store, next);
        // The client sent an id: echo it (or its replacement) on whatever response comes back.
        return runInRequest(store, next).then((result) => {
            const res = result instanceof Response ? result : c.res;
            res.headers.set(ridHeader, idFor(store)!);
            return result;
        });
    };

    const entries: [string, Constructor][] = Array.isArray(options.controllers)
        ? options.controllers.map((c) => [c.name, c])
        : Object.entries(options.controllers);
    const metas = entries.map(([key, controller]) => {
        const meta = readMetadata(controller);
        if (!meta.controller) throw new TypeError(`${controller.name} is missing the @Controller() decorator`);
        return { key, controller, meta, controllerDef: meta.controller };
    });

    // With no middleware anywhere, the core runs inside each route handler instead of as Hono
    // middleware. Hono then skips its middleware chain entirely: roughly 20% more throughput.
    const hasMiddleware =
        (options.middleware?.length ?? 0) > 0 ||
        metas.some(({ meta }) => meta.classMiddleware.length > 0 || meta.routes.some((r) => meta.methodMiddleware(r.handler).length > 0));
    const wrap = (h: MiddlewareHandler): MiddlewareHandler =>
        hasMiddleware ? h : (c, next) => core(c, () => Promise.resolve(h(c, next)));
    if (hasMiddleware) hono.use((c, next) => core(c, next));
    for (const mw of options.middleware ?? []) hono.use(mw);

    for (const { key, controller, meta, controllerDef } of metas) {
        const instance = container.resolve(controller) as Record<string | symbol, (ctx: RouteContext) => unknown>;

        for (const route of meta.routes) {
            const path = joinPath(controllerDef.prefix, route.path);
            const middleware = [...meta.classMiddleware, ...meta.methodMiddleware(route.handler)];
            const tags = route.options.tags ?? controllerDef.tags;
            const options = { ...route.options, tags, bodyLimit: route.options.bodyLimit ?? appOptions.bodyLimit ?? 1_048_576 };
            const streaming = isAsyncGeneratorFunction(instance[route.handler]);
            routes.push({
                method: route.method,
                path,
                key,
                controller,
                handler: route.handler,
                options,
                streaming,
                websocket: route.websocket === true,
                middleware: [...(appOptions.middleware ?? []), ...middleware],
            });

            const simple =
                !options.params && !options.query && !options.headers && !options.body &&
                (route.method === "GET" || route.method === "HEAD");
            if (route.websocket) {
                if (!appOptions.websocket) {
                    throw new TypeError(
                        `${controller.name}.${String(route.handler)} is a @Ws() route: pass your runtime's upgradeWebSocket as the websocket option`,
                    );
                }
                if (options.mcp) throw new TypeError(`${controller.name}.${String(route.handler)}: WebSocket routes can't be MCP tools`);
                const handler = webSocketHandler(
                    appOptions.websocket,
                    options as WsOptions,
                    (c) => buildContext(c, options),
                    (ctx: WsCtx) => instance[route.handler](ctx) as WsHandlers<unknown, unknown>,
                    (error, c) => appOptions.onError?.(error, c),
                );
                const on = hono.on.bind(hono) as (method: string, path: string, ...handlers: MiddlewareHandler[]) => unknown;
                on("GET", path, ...middleware, wrap(handler));
                continue;
            }
            const handler: MiddlewareHandler = async (c) => {
                // GET routes without schemas skip validation and body parsing entirely.
                const ctx = simple ? new Context(c) : await buildContext(c, options);
                let result = instance[route.handler](ctx);
                if (result instanceof Promise) result = await result;
                // An id created while handling (by requestId() or a logger) is echoed back to the client.
                const store = currentStore();
                if (store?.id !== undefined && ridHeader) c.header(ridHeader, store.id);
                return toResponse(c, result, ctx, options, (error) => appOptions.onError?.(error, c), appOptions.errorFormat);
            };
            // Hono's overloads cannot type a spread of middleware, so register the chain via a plain signature.
            const on = hono.on.bind(hono) as (method: string, path: string, ...handlers: MiddlewareHandler[]) => unknown;
            on(route.method, path, ...middleware, wrap(handler));
        }
    }

    hono.onError((error, c) => {
        if (error instanceof HttpError) {
            return sendError(c, options.errorFormat, error.status, error.message, error.details, error.headers);
        }
        // Errors from Hono middleware (e.g. jwt, bearerAuth) carry their own response.
        const maybe = error as { getResponse?: () => Response };
        if (typeof maybe.getResponse === "function") return maybe.getResponse();
        options.onError?.(error, c);
        return sendError(c, options.errorFormat, 500, "Internal Server Error");
    });

    if (options.mcp) mountMcp(hono, routes, { toJSONSchema: options.openapi?.toJSONSchema, ...options.mcp }, wrap);

    hono.notFound((c) => sendError(c, options.errorFormat, 404, "Not Found"));

    const openapi = (opts?: Partial<OpenAPIOptions>) => {
        const merged = { ...options.openapi, ...opts };
        if (!merged.info) throw new TypeError("app.openapi(): pass { info }, or set openapi in resty()");
        return buildOpenAPI(routes, { errorFormat: options.errorFormat, ...(merged as OpenAPIOptions) });
    };
    if (options.openapi) {
        const doc = openapi(options.openapi);
        const specPath = options.openapi.path ?? "/openapi.json";
        hono.get(specPath, (c) => c.json(doc));
        const docsPath = options.openapi.docs ?? "/docs";
        if (docsPath !== false) {
            const html = docsPage(options.openapi.info.title, specPath, options.openapi.docsScript);
            hono.get(docsPath, (c) => c.html(html));
        }
    }

    const manifest = (): Manifest => {
        const out: Manifest = {};
        for (const r of routes) {
            if (typeof r.handler !== "string") continue;
            (out[r.key] ??= {})[r.handler] = { method: r.method, path: r.path, ...(r.websocket && { ws: true as const }) };
        }
        return out;
    };

    let initializing: Promise<void> | undefined;
    let ready = false;
    const init = () =>
        (initializing ??= container.init().then(() => {
            ready = true;
        }));
    const close = async () => {
        closed = true;
        await initializing?.catch(() => undefined);
        await container.destroy();
    };

    const unavailable = () => errorResponse(options.errorFormat, 503, "Service Unavailable");
    return {
        fetch: (request, env, executionCtx) =>
            closed
                ? unavailable()
                : ready
                  ? hono.fetch(request, env, executionCtx)
                  : init().then(() => hono.fetch(request, env, executionCtx)),
        request: async (input, reqInit) => {
            if (closed) return unavailable();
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
