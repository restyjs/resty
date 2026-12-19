import type { Context as HonoContext, MiddlewareHandler } from "hono";
import { documented, type SecurityScheme } from "./documented";
import { Forbidden, HttpError } from "./errors";
import { tryGetContext } from "./request-scope";

type Awaitable<T> = T | Promise<T>;
/** A verifier returns the user for a credential, or a falsy value to reject it. */
export type Verify<U, C = string> = (credential: C, c: HonoContext) => Awaitable<U | null | undefined | false>;

/** Anything that carries a Hono context: a route's `ctx`, or the Hono context itself. */
export type HasContext = { c: HonoContext } | HonoContext;

/**
 * Middleware that authenticates a request and remembers who made it.
 * Use it with `@Use(auth)` on a controller or route, or in the app's `middleware`.
 */
export interface Guard<U> extends MiddlewareHandler {
    /**
     * The authenticated user. Pass the route's `ctx`, or call it with no argument
     * anywhere below a handler (needs request scope, which is on by default).
     * Throws 401 if the request is not authenticated.
     */
    user(ctx?: HasContext): U;
    /** The authenticated user, or `undefined` for an anonymous request. */
    find(ctx?: HasContext): U | undefined;
    /** The same guard, but anonymous requests pass through. Bad credentials are still rejected. */
    optional(): Guard<U>;
    /** The same guard, plus a check on the user. Requests that fail it get 403. */
    where(check: (user: U, c: HonoContext) => Awaitable<boolean>, message?: string): Guard<U>;
}

interface GuardSpec<U> {
    /** Security scheme name in OpenAPI. */
    name: string;
    scheme: SecurityScheme;
    /** Reads the credential from the request; undefined when absent. */
    read(c: HonoContext): string | undefined;
    verify: Verify<U>;
    /** Builds the 401 for a missing (`undefined`) or rejected credential. */
    reject(c: HonoContext, reason: "missing" | "invalid"): HttpError;
}

function makeGuard<U>(
    spec: GuardSpec<U>,
    key: string,
    optional: boolean,
    checks: { check: (user: U, c: HonoContext) => Awaitable<boolean>; message: string }[],
): Guard<U> {
    const middleware: MiddlewareHandler = async (c, next) => {
        const vars = c.var as Record<string, unknown>;
        // Guards that share a key (e.g. a class guard and a route's .where()) authenticate once.
        let user = vars[key] as U | undefined;
        if (user === undefined) {
            const credential = spec.read(c);
            if (credential === undefined) {
                if (!optional) throw spec.reject(c, "missing");
            } else {
                const verified = await spec.verify(credential, c);
                if (!verified) throw spec.reject(c, "invalid");
                user = verified;
                (c.set as (k: string, v: unknown) => void)(key, user);
            }
        }
        if (user !== undefined) {
            for (const { check, message } of checks) {
                if (!(await check(user, c))) throw Forbidden(message);
            }
        }
        await next();
    };

    const contextOf = (ctx?: HasContext): HonoContext | undefined =>
        ctx === undefined ? tryGetContext() : "req" in ctx ? ctx : ctx.c;

    const find = (ctx?: HasContext): U | undefined => (contextOf(ctx)?.var as Record<string, unknown> | undefined)?.[key] as U | undefined;

    const guard = Object.assign(middleware, {
        find,
        user(ctx?: HasContext): U {
            const user = find(ctx);
            if (user === undefined) throw spec.reject(contextOf(ctx)!, "missing");
            return user;
        },
        optional: () => makeGuard(spec, key, true, checks),
        where: (check: (user: U, c: HonoContext) => Awaitable<boolean>, message = "Forbidden") =>
            makeGuard(spec, key, optional, [...checks, { check, message }]),
    });

    return documented(guard, {
        security: { name: spec.name, scheme: spec.scheme, optional },
        responses: {
            "401": { description: "Missing or invalid credentials" },
            ...(checks.length > 0 && { "403": { description: "Not allowed" } }),
        },
    });
}

let guards = 0;
const newKey = (name: string) => `resty:guard:${name}:${++guards}`;

export interface BearerOptions<U> {
    /** Returns the user for a token, or a falsy value to reject it. Throw an HttpError for a custom response. */
    verify: Verify<U>;
    /** Security scheme name in OpenAPI. Defaults to `bearer`. */
    name?: string;
    /** Hint for docs, e.g. `JWT`. */
    bearerFormat?: string;
    /** Realm sent in `WWW-Authenticate`. */
    realm?: string;
}

// RFC 6750: "Bearer" then a token68.
const BEARER = /^Bearer +([A-Za-z0-9\-._~+/]+=*) *$/i;

/**
 * Authenticates `Authorization: Bearer <token>` requests. Bring any token check:
 * a JWT library, a session lookup, or an introspection call.
 *
 * ```ts
 * const auth = bearer({ verify: (token) => sessions.find(token) });
 *
 * @Controller("/me") @Use(auth)
 * class Me { @Get() show(ctx: Ctx) { return auth.user(ctx); } }
 * ```
 */
export function bearer<U>(options: BearerOptions<U>): Guard<U> {
    const name = options.name ?? "bearer";
    const realm = options.realm ? `realm="${options.realm.replace(/["\\]/g, "")}"` : "";
    return makeGuard(
        {
            name,
            scheme: { type: "http", scheme: "bearer", ...(options.bearerFormat && { bearerFormat: options.bearerFormat }) },
            read(c) {
                const header = c.req.header("authorization");
                if (header === undefined) return undefined;
                // A malformed header is a bad credential, not a missing one.
                return BEARER.exec(header)?.[1] ?? "";
            },
            verify: (token, c) => (token === "" ? undefined : options.verify(token, c)),
            reject(_c, reason) {
                const params = [realm, reason === "invalid" ? 'error="invalid_token"' : ""].filter(Boolean).join(", ");
                return new HttpError(401, reason === "invalid" ? "Invalid token" : "Unauthorized", undefined, {
                    "WWW-Authenticate": params ? `Bearer ${params}` : "Bearer",
                });
            },
        },
        newKey(name),
        false,
        [],
    );
}

export interface ApiKeyOptions<U> {
    /** Returns the client for a key, or a falsy value to reject it. */
    verify: Verify<U>;
    /** Header carrying the key. Defaults to `x-api-key`. */
    header?: string;
    /** Security scheme name in OpenAPI. Defaults to `apiKey`. */
    name?: string;
}

/** Authenticates requests by an API key header. */
export function apiKey<U>(options: ApiKeyOptions<U>): Guard<U> {
    const header = options.header ?? "x-api-key";
    const name = options.name ?? "apiKey";
    return makeGuard(
        {
            name,
            scheme: { type: "apiKey", name: header, in: "header" },
            read: (c) => c.req.header(header),
            verify: options.verify,
            reject: (_c, reason) => new HttpError(401, reason === "invalid" ? "Invalid API key" : "Unauthorized"),
        },
        newKey(name),
        false,
        [],
    );
}
