import type { MiddlewareHandler } from "hono";
import type { StandardSchemaV1 } from "./standard-schema";

// Standard decorators store per-class metadata on `Symbol.metadata`. Node 22
// does not define it yet, and compilers only attach metadata when it exists,
// so this must run before any decorated class is defined. Importing resty does that.
(Symbol as { metadata?: symbol }).metadata ??= Symbol.for("Symbol.metadata");

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

export interface RouteSchemas {
    params?: StandardSchemaV1;
    query?: StandardSchemaV1;
    headers?: StandardSchemaV1;
    body?: StandardSchemaV1;
}

/** A route with no schemas: every part of the context falls back to its untyped default. */
export type NoSchemas = Record<never, never>;

export interface RouteOptions extends RouteSchemas {
    /** Status code for a successful response. Defaults to 200, or 204 when the handler returns nothing. */
    status?: number;
    /** Schema of the response body, used for OpenAPI output only. */
    response?: StandardSchemaV1;
    summary?: string;
    description?: string;
    tags?: string[];
    /** Largest request body this route accepts, in bytes; `false` for no limit. Defaults to the app's `bodyLimit`. */
    bodyLimit?: number | false;
    /** Expose this route as an MCP tool for AI agents. Needs the app's `mcp` option. */
    mcp?: boolean | McpToolOptions;
}

export interface McpToolOptions {
    /** Tool name. Defaults to `<controller>_<method>`, e.g. `todos_create`. */
    name?: string;
    /** Display name for clients. */
    title?: string;
    /** What the tool does, for the model. Defaults to the route's description or summary. */
    description?: string;
    /** For `async *` routes: stop after this many items, since agents need a result that ends. Default 100. */
    maxItems?: number;
    /** For `async *` routes: stop after this long (ms) and return what arrived. Default 30000. */
    maxDurationMs?: number;
    /** Behaviour hints. Clients treat them as untrusted. Defaults derive from the HTTP method. */
    annotations?: {
        readOnlyHint?: boolean;
        destructiveHint?: boolean;
        idempotentHint?: boolean;
        openWorldHint?: boolean;
    };
}

export interface RouteDefinition {
    method: HttpMethod;
    path: string;
    handler: string | symbol;
    options: RouteOptions;
    /** A `@Ws()` route: the GET upgrades to a WebSocket. */
    websocket?: boolean;
}

export interface ControllerDefinition {
    prefix: string;
    tags?: string[];
}

const ROUTES = Symbol("resty.routes");
const CONTROLLER = Symbol("resty.controller");
const CLASS_MIDDLEWARE = Symbol("resty.classMiddleware");
const METHOD_MIDDLEWARE = Symbol("resty.methodMiddleware");

type Metadata = DecoratorMetadataObject & {
    [ROUTES]?: RouteDefinition[];
    [CONTROLLER]?: ControllerDefinition;
    [CLASS_MIDDLEWARE]?: MiddlewareHandler[];
    [METHOD_MIDDLEWARE]?: Map<string | symbol, MiddlewareHandler[]>;
};

/** Returns the metadata's own array for `key`, seeded from a parent class's metadata. */
function own<K extends typeof ROUTES | typeof CLASS_MIDDLEWARE>(meta: Metadata, key: K): NonNullable<Metadata[K]> {
    if (!Object.prototype.hasOwnProperty.call(meta, key)) {
        meta[key] = [...(meta[key] ?? [])] as Metadata[K];
    }
    return meta[key] as NonNullable<Metadata[K]>;
}

export function addRoute(meta: DecoratorMetadataObject, route: RouteDefinition): void {
    own(meta as Metadata, ROUTES).push(route);
}

export function setController(meta: DecoratorMetadataObject, def: ControllerDefinition): void {
    (meta as Metadata)[CONTROLLER] = def;
}

export function addClassMiddleware(meta: DecoratorMetadataObject, middleware: MiddlewareHandler[]): void {
    // Class decorators run bottom-up; unshift keeps them in the order they are written.
    own(meta as Metadata, CLASS_MIDDLEWARE).unshift(...middleware);
}

export function addMethodMiddleware(meta: DecoratorMetadataObject, name: string | symbol, middleware: MiddlewareHandler[]): void {
    const m = meta as Metadata;
    if (!Object.prototype.hasOwnProperty.call(m, METHOD_MIDDLEWARE)) {
        m[METHOD_MIDDLEWARE] = new Map(m[METHOD_MIDDLEWARE]);
    }
    const map = m[METHOD_MIDDLEWARE]!;
    map.set(name, [...middleware, ...(map.get(name) ?? [])]);
}

export interface ControllerMetadata {
    controller?: ControllerDefinition;
    routes: RouteDefinition[];
    classMiddleware: MiddlewareHandler[];
    methodMiddleware(name: string | symbol): MiddlewareHandler[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function readMetadata(target: abstract new (...args: any[]) => unknown): ControllerMetadata {
    const meta = ((target as unknown as Record<symbol, unknown>)[Symbol.metadata] ?? {}) as Metadata;
    return {
        controller: meta[CONTROLLER],
        routes: meta[ROUTES] ?? [],
        classMiddleware: meta[CLASS_MIDDLEWARE] ?? [],
        methodMiddleware: (name) => meta[METHOD_MIDDLEWARE]?.get(name) ?? [],
    };
}
