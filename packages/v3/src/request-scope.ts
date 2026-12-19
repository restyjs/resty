import type { Context as HonoContext } from "hono";
import { tryGetContext } from "hono/context-storage";

/**
 * A value that lives for one request, such as the current user or tenant.
 * Middleware sets it; services read it anywhere below, without passing it along.
 *
 * ```ts
 * const CurrentUser = new RequestValue<User>("CurrentUser");
 * // in middleware:  CurrentUser.set(user)
 * // in a service:   const user = CurrentUser.get()
 * ```
 *
 * Uses AsyncLocalStorage (`node:async_hooks`), which Node, Bun, Deno and
 * Cloudflare Workers (with `nodejs_compat`) all provide.
 */
export class RequestValue<T> {
    private readonly key: string;

    constructor(public readonly description: string) {
        this.key = `resty:${description}:${Math.random().toString(36).slice(2)}`;
    }

    /** The value for the current request. Throws if it was not set or there is no request. */
    get(): T {
        const c = requireContext(`${this.description}.get()`);
        const vars = c.var as Record<string, unknown>;
        if (!(this.key in vars)) throw new Error(`${this.description} was not set for this request`);
        return vars[this.key] as T;
    }

    /** The value for the current request, or `undefined`. */
    find(): T | undefined {
        return (tryGetContext()?.var as Record<string, unknown> | undefined)?.[this.key] as T | undefined;
    }

    set(value: T): void {
        (requireContext(`${this.description}.set()`).set as (key: string, value: unknown) => void)(this.key, value);
    }
}

function requireContext(what: string): HonoContext {
    const c = tryGetContext();
    if (!c) throw new Error(`${what} was called outside of a request`);
    return c;
}

/** The Hono context of the request being handled, from anywhere below the handler. */
export function currentContext(): HonoContext {
    return requireContext("currentContext()");
}

/**
 * The current request's id: the incoming `X-Request-Id` when valid, otherwise
 * a new UUID. `undefined` when the app was created with `requestId: false`.
 */
export function requestId(): string | undefined {
    return currentContext().get("requestId" as never) as string | undefined;
}
