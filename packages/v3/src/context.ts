import type { Context as HonoContext } from "hono";
import type { NoSchemas, RouteSchemas } from "./metadata";
import type { StandardSchemaV1 } from "./standard-schema";

/** The output type of `S[K]` when the route declares that schema, otherwise `Fallback`. */
type Part<S, K extends keyof RouteSchemas, Fallback> = S extends { [P in K]: infer X }
    ? X extends StandardSchemaV1
        ? StandardSchemaV1.InferOutput<X>
        : Fallback
    : Fallback;

/**
 * What a route handler receives. Each part is typed from the route's schema
 * when it has one, so `Ctx<typeof route>` gives fully typed `params`, `query`,
 * `headers` and `body`.
 */
export interface RouteContext<S extends RouteSchemas = NoSchemas> {
    params: Part<S, "params", Record<string, string>>;
    query: Part<S, "query", Record<string, string | undefined>>;
    headers: Part<S, "headers", Record<string, string>>;
    body: Part<S, "body", unknown>;
    /** The incoming web-standard Request. */
    request: Request;
    /** The underlying Hono context, for anything resty does not wrap. */
    c: HonoContext;
    /** Response status and headers to apply to the handler's return value. */
    set: { status?: number; headers: Headers };
    /** Type-only marker that lets the typed client recover the route's schemas. Never set at runtime. */
    readonly __schemas?: S;
}

/** Shorthand: `Ctx<typeof schemas>` is the context for a route declared with those schemas. */
export type Ctx<S extends RouteSchemas = NoSchemas> = RouteContext<S>;
