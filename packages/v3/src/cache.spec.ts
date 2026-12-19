import { describe, expect, it } from "vitest";
import { Cache, Controller, Get, MemoryCache, Post, RedisCache, Use, cache, inject, resty, type Ctx, type RedisLike } from "./index";

let calls = 0;
const listCache = cache({ ttl: 30 });
const store = new MemoryCache();
const userCache = cache({ ttl: 30, store, key: (c) => `${c.req.header("authorization")}:${new URL(c.req.url).pathname}` });

@Controller("/todos")
class Todos {
    @Get()
    @Use(listCache)
    list() {
        calls++;
        return [{ id: 1, n: calls }];
    }

    @Post()
    async create() {
        await listCache.invalidate("/todos");
        return { ok: true };
    }

    @Get("/fail")
    @Use(listCache)
    fail(ctx: Ctx) {
        calls++;
        return ctx.c.json({ error: "nope" }, 500);
    }

    @Get("/private")
    @Use(listCache)
    secret(ctx: Ctx) {
        calls++;
        ctx.c.header("Cache-Control", "private");
        return { n: calls };
    }

    @Get("/cookie")
    @Use(listCache)
    cookie(ctx: Ctx) {
        calls++;
        ctx.c.header("Set-Cookie", "a=b");
        return { n: calls };
    }

    @Get("/me")
    @Use(userCache)
    me(ctx: Ctx) {
        calls++;
        return { user: ctx.c.req.header("authorization"), n: calls };
    }
}

class Users {
    cache = inject(Cache);
    loads = 0;
    find(id: string) {
        return this.cache.wrap(`user:${id}`, async () => {
            this.loads++;
            await new Promise((r) => setTimeout(r, 5));
            return { id, loads: this.loads };
        });
    }
}

describe("cache()", () => {
    const app = resty({ controllers: [Todos] });

    it("serves repeat GETs from the cache until invalidated", async () => {
        calls = 0;
        const first = await app.fetch(new Request("http://x/todos"));
        expect(first.headers.get("x-cache")).toBe("MISS");
        expect(await first.json()).toEqual([{ id: 1, n: 1 }]);

        const second = await app.fetch(new Request("http://x/todos"));
        expect(second.headers.get("x-cache")).toBe("HIT");
        expect(second.headers.get("age")).toBe("0");
        expect(second.headers.get("content-type")).toContain("application/json");
        expect(await second.json()).toEqual([{ id: 1, n: 1 }]);

        const head = await app.fetch(new Request("http://x/todos", { method: "HEAD" }));
        expect(head.headers.get("x-cache")).toBe("HIT");
        expect(await head.text()).toBe("");

        // A different query string is a different entry.
        expect((await app.fetch(new Request("http://x/todos?page=2"))).headers.get("x-cache")).toBe("MISS");

        await app.fetch(new Request("http://x/todos", { method: "POST" }));
        const after = await app.fetch(new Request("http://x/todos"));
        expect(after.headers.get("x-cache")).toBe("MISS");
        expect(calls).toBe(3);
    });

    it("does not store errors, private responses or cookies", async () => {
        for (const path of ["/todos/fail", "/todos/private", "/todos/cookie"]) {
            calls = 0;
            await app.fetch(new Request(`http://x${path}`));
            const again = await app.fetch(new Request(`http://x${path}`));
            expect(again.headers.get("x-cache"), path).toBe("MISS");
            expect(calls, path).toBe(2);
        }
    });

    it("bypasses requests with credentials unless the key covers them", async () => {
        calls = 0;
        const auth = { headers: { authorization: "Bearer a" } };
        expect((await app.fetch(new Request("http://x/todos", auth))).headers.get("x-cache")).toBe("BYPASS");
        expect((await app.fetch(new Request("http://x/todos", { headers: { cookie: "s=1" } }))).headers.get("x-cache")).toBe("BYPASS");

        await app.fetch(new Request("http://x/todos/me", auth));
        const mine = await app.fetch(new Request("http://x/todos/me", auth));
        expect(mine.headers.get("x-cache")).toBe("HIT");
        const theirs = await app.fetch(new Request("http://x/todos/me", { headers: { authorization: "Bearer b" } }));
        expect(theirs.headers.get("x-cache")).toBe("MISS");
        expect((await theirs.json()).user).toBe("Bearer b");
        expect(store.size).toBe(2);
    });

    it("rejects a non-positive ttl", () => {
        expect(() => cache({ ttl: 0 })).toThrow(RangeError);
    });
});

describe("Cache", () => {
    it("wraps loads and shares concurrent ones", async () => {
        const app = resty({ controllers: [], providers: [{ provide: Cache, useValue: new Cache({ ttl: 60 }) }] });
        const users = app.container.resolve(Users);
        const [a, b] = await Promise.all([users.find("1"), users.find("1")]);
        expect(a).toEqual({ id: "1", loads: 1 });
        expect(b).toEqual(a);
        expect(await users.find("1")).toEqual(a);
        expect(users.loads).toBe(1);
    });

    it("stores JSON copies and skips undefined", async () => {
        const c = new Cache({ prefix: "p:" });
        const value = { list: [1] };
        await c.set("k", value);
        value.list.push(2);
        expect(await c.get("k")).toEqual({ list: [1] });
        await c.set("u", undefined);
        expect(await c.get("u")).toBeUndefined();
        await c.delete("k");
        expect(await c.get("k")).toBeUndefined();
    });
});

describe("MemoryCache", () => {
    it("expires entries and evicts the least recently used", () => {
        let now = 0;
        const m = new MemoryCache({ maxEntries: 2, now: () => now });
        m.set("a", "1", 1000);
        m.set("b", "2");
        expect(m.get("a")).toBe("1"); // a is now most recently used
        m.set("c", "3");
        expect(m.get("b")).toBeUndefined();
        expect(m.get("a")).toBe("1");
        now = 1000;
        expect(m.get("a")).toBeUndefined();
        expect(m.get("c")).toBe("3");
    });
});

describe("RedisCache", () => {
    it("prefixes keys and passes the TTL as PX", async () => {
        const calls: unknown[][] = [];
        const data = new Map<string, string>();
        const client: RedisLike = {
            get: async (k) => data.get(k) ?? null,
            set: async (k, v, ...args) => {
                calls.push([k, v, ...args]);
                data.set(k, v);
            },
            del: async (k) => data.delete(k),
        };
        const redis = new RedisCache(client, { prefix: "app:" });
        await redis.set("k", "v", 1500);
        await redis.set("forever", "v");
        expect(calls).toEqual([
            ["app:k", "v", "PX", 1500],
            ["app:forever", "v"],
        ]);
        expect(await redis.get("k")).toBe("v");
        await redis.delete("k");
        expect(await redis.get("k")).toBeNull();
    });
});

describe("cache() with a failing store", () => {
    it("serves misses instead of errors", async () => {
        const broken = { get: () => Promise.reject(new Error("down")), set: () => Promise.reject(new Error("down")), delete: () => undefined };
        const mw = cache({ ttl: 5, store: broken });
        @Controller("/b")
        class B {
            @Get()
            @Use(mw)
            get() {
                return { ok: true };
            }
        }
        const res = await resty({ controllers: [B] }).fetch(new Request("http://x/b"));
        expect(res.status).toBe(200);
        expect(res.headers.get("x-cache")).toBe("MISS");
    });
});
