import type { MiddlewareHandler } from "hono";

/** An OpenAPI security scheme object, e.g. `{ type: "http", scheme: "bearer" }`. */
export type SecurityScheme =
    | { type: "http"; scheme: string; bearerFormat?: string; description?: string }
    | { type: "apiKey"; name: string; in: "header" | "query" | "cookie"; description?: string }
    | { type: "oauth2"; flows: Record<string, unknown>; description?: string }
    | { type: "openIdConnect"; openIdConnectUrl: string; description?: string }
    | { type: "mutualTLS"; description?: string };

/** What a middleware adds to the OpenAPI operations of the routes it guards. */
export interface MiddlewareDocs {
    /** Security scheme this middleware enforces, by name. Added to `components.securitySchemes`. */
    security?: { name: string; scheme: SecurityScheme; scopes?: string[]; optional?: boolean };
    /** Extra responses the middleware can send, by status code. */
    responses?: Record<string, { description: string; headers?: Record<string, unknown> }>;
}

const DOCS = Symbol.for("resty.middlewareDocs");

type Documented = MiddlewareHandler & { [DOCS]?: MiddlewareDocs };

/**
 * Attaches OpenAPI docs to any Hono middleware, so routes that use it document
 * its security scheme and responses. resty's own `bearer()`, `apiKey()` and
 * `rateLimit()` are documented already.
 *
 * ```ts
 * const auth = documented(jwt({ secret, alg: "HS256" }), {
 *     security: { name: "jwt", scheme: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
 * });
 * ```
 * @experimental May change in a minor release; see API.md.
 */
export function documented<M extends MiddlewareHandler>(middleware: M, docs: MiddlewareDocs): M {
    const target = middleware as M & Documented;
    const previous = target[DOCS];
    target[DOCS] = {
        security: docs.security ?? previous?.security,
        responses: { ...previous?.responses, ...docs.responses },
    };
    return middleware;
}

export function docsOf(middleware: MiddlewareHandler): MiddlewareDocs | undefined {
    return (middleware as Documented)[DOCS];
}
