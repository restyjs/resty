import type { Context as HonoContext, MiddlewareHandler } from "hono";

type Awaitable<T> = T | Promise<T>;

/**
 * A string key-value store with expiry. Implement it over Redis, Valkey, Memcached, a KV
 * service or a database table to share a cache across instances.
 */
export interface CacheStore {
    get(key: string): Awaitable<string | null | undefined>;
    /** `ttlMs` undefined means no expiry. */
    set(key: string, value: string, ttlMs?: number): Awaitable<unknown>;
    delete(key: string): Awaitable<unknown>;
}

/** An in-process LRU cache. Entries expire after their TTL, and the least recently used go first when full. */
export class MemoryCache implements CacheStore {
    private readonly entries = new Map<string, { value: string; expiresAt: number }>();
    private readonly maxEntries: number;
    private readonly now: () => number;

    constructor(options: { maxEntries?: number; now?: () => number } = {}) {
        this.maxEntries = options.maxEntries ?? 10_000;
        this.now = options.now ?? Date.now;
        if (!(this.maxEntries > 0)) throw new RangeError("MemoryCache: maxEntries must be positive");
    }

    get size(): number {
        return this.entries.size;
    }

    get(key: string): string | undefined {
        const entry = this.entries.get(key);
        if (!entry) return undefined;
        this.entries.delete(key);
        if (entry.expiresAt <= this.now()) return undefined;
        this.entries.set(key, entry); // most recently used goes last
        return entry.value;
    }

    set(key: string, value: string, ttlMs?: number): void {
        this.entries.delete(key);
        this.entries.set(key, { value, expiresAt: ttlMs === undefined ? Infinity : this.now() + ttlMs });
        if (this.entries.size > this.maxEntries) {
            // Expired entries go first, then the least recently used.
            const now = this.now();
            for (const [k, e] of this.entries) if (e.expiresAt <= now) this.entries.delete(k);
            for (const k of this.entries.keys()) {
                if (this.entries.size <= this.maxEntries) break;
                this.entries.delete(k);
            }
        }
    }

    delete(key: string): void {
        this.entries.delete(key);
    }

    clear(): void {
        this.entries.clear();
    }
}

/** The part of a Redis client that `RedisCache` uses. ioredis, Bun's `RedisClient` and iovalkey fit as they are. */
export interface RedisLike {
    get(key: string): Promise<string | null>;
    set(key: string, value: string, ...args: (string | number)[]): Promise<unknown>;
    del(key: string): Promise<unknown>;
}

/**
 * A `CacheStore` over Redis or Valkey.
 *
 * ```ts
 * new RedisCache(new Redis(process.env.REDIS_URL))
 * ```
 *
 * For node-redis, pass `{ get: (k) => r.get(k), set: (k, v, _px, ms) => r.set(k, v, ms ? { PX: Number(ms) } : {}), del: (k) => r.del(k) }`.
 */
export class RedisCache implements CacheStore {
    private readonly prefix: string;

    constructor(
        private readonly client: RedisLike,
        options: { prefix?: string } = {},
    ) {
        this.prefix = options.prefix ?? "resty:";
    }

    async get(key: string): Promise<string | null> {
        return this.client.get(this.prefix + key);
    }

    async set(key: string, value: string, ttlMs?: number): Promise<void> {
        if (ttlMs === undefined) await this.client.set(this.prefix + key, value);
        else await this.client.set(this.prefix + key, value, "PX", Math.max(1, Math.ceil(ttlMs)));
    }

    async delete(key: string): Promise<void> {
        await this.client.del(this.prefix + key);
    }
}

export interface CacheOptions {
    /** Defaults to a `MemoryCache`. */
    store?: CacheStore;
    /** Default time to live in seconds. Without it, entries never expire (a `MemoryCache` still evicts when full). */
    ttl?: number;
    /** Prepended to every key, to keep several caches apart in one store. */
    prefix?: string;
}

/**
 * Caches values as JSON. Provide one in the container and `inject(Cache)` it in services.
 *
 * ```ts
 * resty({ controllers, providers: [{ provide: Cache, useValue: new Cache({ store: new RedisCache(redis), ttl: 300 }) }] });
 *
 * const user = await this.cache.wrap(`user:${id}`, () => this.users.find(id), 60);
 * ```
 *
 * @experimental May change in a minor release; see API.md.
 */
export class Cache {
    readonly store: CacheStore;
    private readonly ttl: number | undefined;
    private readonly prefix: string;
    private readonly loading = new Map<string, Promise<unknown>>();

    constructor(options: CacheOptions = {}) {
        this.store = options.store ?? new MemoryCache();
        this.ttl = options.ttl;
        this.prefix = options.prefix ?? "";
        if (this.ttl !== undefined && !(this.ttl > 0)) throw new RangeError("Cache: ttl must be positive");
    }

    async get<T>(key: string): Promise<T | undefined> {
        const raw = await this.store.get(this.prefix + key);
        return raw == null ? undefined : (JSON.parse(raw) as T);
    }

    /** Stores `value` for `ttl` seconds (default: the cache's ttl). `undefined` is not stored. */
    async set<T>(key: string, value: T, ttl: number | undefined = this.ttl): Promise<void> {
        const json = JSON.stringify(value);
        if (json === undefined) return;
        await this.store.set(this.prefix + key, json, ttl === undefined ? undefined : ttl * 1000);
    }

    async delete(key: string): Promise<void> {
        await this.store.delete(this.prefix + key);
    }

    /**
     * Returns the cached value, or calls `load`, caches its result and returns it.
     * Concurrent calls for the same key in this process share one `load`.
     */
    async wrap<T>(key: string, load: () => Awaitable<T>, ttl: number | undefined = this.ttl): Promise<T> {
        const hit = await this.get<T>(key);
        if (hit !== undefined) return hit;
        const pending = this.loading.get(key);
        if (pending) return pending as Promise<T>;
        const promise = (async () => {
            try {
                const value = await load();
                await this.set(key, value, ttl);
                return value;
            } finally {
                this.loading.delete(key);
            }
        })();
        this.loading.set(key, promise);
        return promise;
    }
}

export interface ResponseCacheOptions {
    /** Seconds to keep a response. */
    ttl: number;
    /** Defaults to a `MemoryCache` of its own. */
    store?: CacheStore;
    /**
     * The cache key for a request; return undefined to skip the cache. Defaults to the path and
     * query string. Requests that carry `Authorization` or `Cookie` skip the cache unless you set
     * a key, because their responses may differ per user: include the user in your key.
     */
    key?: (c: HonoContext) => Awaitable<string | undefined>;
    /** Prepended to every key. Default `res:`. */
    prefix?: string;
    /** Sets `Cache-Control` on responses served by this middleware, e.g. `public, max-age=60`. */
    cacheControl?: string;
    /** Larger bodies are not cached. Default 1 MiB. */
    maxBodySize?: number;
}

export interface ResponseCache extends MiddlewareHandler {
    /** Drops the cached response for a path and query string, e.g. after a write: `invalidate("/todos")`. */
    invalidate(pathAndQuery: string): Promise<void>;
}

interface CachedResponse {
    status: number;
    headers: [string, string][];
    body: string; // base64
    storedAt: number;
}

/**
 * Caches successful GET responses, so the handler runs once per key per `ttl`.
 * Responses say `X-Cache: HIT`, `MISS` or `BYPASS`, and hits carry `Age`. If the store fails,
 * requests are served as misses.
 *
 * Only 200 responses are stored, and not ones with `Set-Cookie`, `Cache-Control: no-store`
 * or `private`, a `Vary` other than `Accept-Encoding`, or a stream (`text/event-stream`).
 *
 * ```ts
 * const listCache = cache({ ttl: 30 });
 *
 * @Get("/", { response: z.array(Todo) })
 * @Use(listCache)
 * list() { ... }
 *
 * @Post("/")
 * async create() { ...; await listCache.invalidate("/todos"); }
 * ```
 *
 * @experimental May change in a minor release; see API.md.
 */
export function cache(options: ResponseCacheOptions): ResponseCache {
    const { ttl } = options;
    if (!(ttl > 0)) throw new RangeError("cache: ttl must be positive");
    const store = options.store ?? new MemoryCache();
    const prefix = options.prefix ?? "res:";
    const maxBodySize = options.maxBodySize ?? 1024 * 1024;

    const defaultKey = (c: HonoContext): string | undefined => {
        if (c.req.header("authorization") !== undefined || c.req.header("cookie") !== undefined) return undefined;
        const url = new URL(c.req.url);
        return url.pathname + url.search;
    };
    const keyOf = options.key ?? defaultKey;

    const middleware = async (c: HonoContext, next: () => Promise<void>) => {
        if (c.req.method !== "GET" && c.req.method !== "HEAD") return next();
        const key = await keyOf(c);
        if (key === undefined) {
            await next();
            c.res.headers.set("X-Cache", "BYPASS");
            return;
        }
        // A store outage (say Redis is down) degrades to running the handler, not to errors.
        const raw = await Promise.resolve()
            .then(() => store.get(prefix + key))
            .catch(() => undefined);
        if (raw != null) {
            const hit = JSON.parse(raw) as CachedResponse;
            const headers = new Headers(hit.headers);
            headers.set("X-Cache", "HIT");
            headers.set("Age", String(Math.max(0, Math.floor((Date.now() - hit.storedAt) / 1000))));
            if (options.cacheControl) headers.set("Cache-Control", options.cacheControl);
            return new Response(c.req.method === "HEAD" ? null : fromBase64(hit.body), { status: hit.status, headers });
        }

        await next();
        const res = c.res;
        if (c.req.method === "GET" && cacheable(res)) {
            const body = new Uint8Array(await res.clone().arrayBuffer());
            if (body.byteLength <= maxBodySize) {
                const headers: [string, string][] = [];
                res.headers.forEach((value, name) => {
                    if (!UNCACHED_HEADERS.has(name.toLowerCase())) headers.push([name, value]);
                });
                const entry: CachedResponse = { status: res.status, headers, body: toBase64(body), storedAt: Date.now() };
                await Promise.resolve()
                    .then(() => store.set(prefix + key, JSON.stringify(entry), ttl * 1000))
                    .catch(() => undefined);
            }
        }
        res.headers.set("X-Cache", "MISS");
        if (options.cacheControl) res.headers.set("Cache-Control", options.cacheControl);
    };

    return Object.assign(middleware as MiddlewareHandler, {
        invalidate: async (pathAndQuery: string) => {
            await store.delete(prefix + pathAndQuery);
        },
    });
}

// Per-request headers that must not be replayed from the cache.
const UNCACHED_HEADERS = new Set(["x-cache", "age", "x-request-id", "date", "ratelimit", "ratelimit-policy"]);

function cacheable(res: Response): boolean {
    if (res.status !== 200 || res.headers.has("set-cookie")) return false;
    const cacheControl = res.headers.get("cache-control")?.toLowerCase() ?? "";
    if (/(^|[\s,])(no-store|private)([\s,=]|$)/.test(cacheControl)) return false;
    const vary = res.headers.get("vary");
    if (vary && vary.split(",").some((v) => v.trim().toLowerCase() !== "accept-encoding")) return false;
    return !res.headers.get("content-type")?.startsWith("text/event-stream");
}

function toBase64(bytes: Uint8Array): string {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
}

function fromBase64(base64: string): Uint8Array<ArrayBuffer> {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}
