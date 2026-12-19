import type { Context as HonoContext } from "hono";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { Container } from "./di";

/** What resty keeps per request. The id is only created when something asks for it. */
export interface RequestStore {
    c: HonoContext;
    /** The app's container, so inject() works in middleware and guard callbacks during a request. */
    container?: Container;
    /** Header carrying the request id, or undefined when request ids are off. */
    idHeader?: string;
    id?: string;
}

const storage = new AsyncLocalStorage<RequestStore>();

/** Runs the rest of the request inside the request's async context. Used by resty's core middleware. */
export function runInRequest<T>(store: RequestStore, fn: () => T): T {
    return storage.run(store, fn);
}

/** The current request's store, if inside a request. */
export function currentStore(): RequestStore | undefined {
    return storage.getStore();
}

/** The current request's Hono context, or undefined outside a request or with request scope off. */
export function tryGetContext(): HonoContext | undefined {
    return storage.getStore()?.c;
}

const VALID_ID = /^[\w\-=]{1,255}$/;

/** Gets or creates the id for a request store: a valid incoming header value, else a UUID. */
export function idFor(store: RequestStore): string | undefined {
    if (!store.idHeader) return undefined;
    if (store.id === undefined) {
        const incoming = store.c.req.header(store.idHeader);
        // node:crypto's randomUUID is several times faster than the global crypto.randomUUID.
        store.id = incoming && VALID_ID.test(incoming) ? incoming : randomUUID();
    }
    return store.id;
}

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
 * The id is created on first use and then echoed in the response header.
 */
export function requestId(): string | undefined {
    const store = storage.getStore();
    if (!store) throw new Error("requestId() was called outside of a request");
    return idFor(store);
}
