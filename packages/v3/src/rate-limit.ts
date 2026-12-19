import type { Context as HonoContext, MiddlewareHandler } from "hono";
import { documented } from "./documented";
import { HttpError } from "./errors";

type Awaitable<T> = T | Promise<T>;

/** Counts hits per key in fixed windows. Implement it over Redis or a database to share limits across instances. */
export interface RateLimitStore {
    /** Records a hit and returns the count so far in the current window and when that window ends (epoch ms). */
    hit(key: string, windowMs: number): Awaitable<{ count: number; resetAt: number }>;
}

/** Fixed-window counters in memory, for a single process. */
export class MemoryRateLimitStore implements RateLimitStore {
    private readonly windows = new Map<string, { count: number; resetAt: number }>();
    private nextSweep = 0;

    constructor(private readonly now: () => number = Date.now) {}

    hit(key: string, windowMs: number): { count: number; resetAt: number } {
        const now = this.now();
        if (now >= this.nextSweep) {
            // Drop expired windows now and then, so idle keys don't pile up.
            for (const [k, w] of this.windows) if (w.resetAt <= now) this.windows.delete(k);
            this.nextSweep = now + windowMs;
        }
        let w = this.windows.get(key);
        if (!w || w.resetAt <= now) {
            w = { count: 0, resetAt: now + windowMs };
            this.windows.set(key, w);
        }
        w.count++;
        return { count: w.count, resetAt: w.resetAt };
    }
}

export interface RateLimitOptions {
    /** Requests allowed per window. */
    limit: number;
    /** Window length in seconds. */
    window: number;
    /**
     * Who is being limited. Defaults to the client's IP address (see `trustProxy`).
     * Return e.g. a user id from a guard to limit per account.
     */
    key?: (c: HonoContext) => Awaitable<string>;
    /**
     * Read the client IP from `X-Forwarded-For`, which only your own proxies can be trusted to set.
     * `true` trusts one proxy; a number trusts that many. The IP is taken that many entries from the
     * right, since anything further left was sent by the client and can be forged. Default false.
     */
    trustProxy?: boolean | number;
    /** Policy name in the `RateLimit` headers. Defaults to `default`. */
    name?: string;
    store?: RateLimitStore;
    /** Skip limiting for some requests, e.g. health checks. */
    skip?: (c: HonoContext) => boolean;
}

/** The client's IP address, from the runtime's connection info when it exposes it. */
export function clientIp(c: HonoContext, trustProxy: boolean | number = false): string {
    const hops = trustProxy === true ? 1 : trustProxy === false ? 0 : Math.max(0, Math.floor(trustProxy));
    if (hops > 0) {
        const chain = c.req.header("x-forwarded-for")?.split(",").map((ip) => ip.trim()).filter(Boolean) ?? [];
        // Each trusted proxy appends the address it saw, so the client is `hops` entries from the right.
        const forwarded = chain[chain.length - hops] ?? chain[0];
        if (forwarded) return forwarded;
    }
    const env = c.env as
        | {
              incoming?: { socket?: { remoteAddress?: string } };
              remoteAddr?: { hostname?: string };
              requestIP?: (request: Request) => { address: string } | null;
          }
        | undefined;
    // @hono/node-server exposes the Node request as env.incoming; Deno.serve passes remoteAddr;
    // Bun passes its server, which has requestIP().
    return (
        env?.incoming?.socket?.remoteAddress ??
        env?.remoteAddr?.hostname ??
        (typeof env?.requestIP === "function" ? env.requestIP(c.req.raw)?.address : undefined) ??
        "unknown"
    );
}

/**
 * Limits how often each client can call the routes it guards, and tells clients
 * their quota with the IETF `RateLimit-Policy` and `RateLimit` headers.
 * Over the limit, requests get 429 with `Retry-After`.
 *
 * ```ts
 * @Use(rateLimit({ limit: 100, window: 60 }))
 * ```
 */
export function rateLimit(options: RateLimitOptions): MiddlewareHandler {
    const { limit, window } = options;
    if (!(limit > 0) || !(window > 0)) throw new RangeError("rateLimit: limit and window must be positive");
    const store = options.store ?? new MemoryRateLimitStore();
    const name = JSON.stringify(options.name ?? "default");
    const policy = `${name};q=${limit};w=${window}`;
    const trustProxy = options.trustProxy ?? false;
    const keyOf = options.key ?? ((c: HonoContext) => clientIp(c, trustProxy));

    const middleware: MiddlewareHandler = async (c, next) => {
        if (options.skip?.(c)) return next();
        const { count, resetAt } = await store.hit(await keyOf(c), window * 1000);
        const remaining = Math.max(0, limit - count);
        const resetIn = Math.max(0, Math.ceil((resetAt - Date.now()) / 1000));
        const headers = {
            "RateLimit-Policy": policy,
            RateLimit: `${name};a=${remaining};w=${resetIn}`,
        };
        if (count > limit) {
            throw new HttpError(429, "Too Many Requests", undefined, { ...headers, "Retry-After": String(resetIn) });
        }
        await next();
        for (const [k, v] of Object.entries(headers)) c.res.headers.set(k, v);
    };

    return documented(middleware, {
        responses: {
            "429": {
                description: "Rate limit exceeded",
                headers: { "Retry-After": { schema: { type: "integer" }, description: "Seconds until the window resets" } },
            },
        },
    });
}
