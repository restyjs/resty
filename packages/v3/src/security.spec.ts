import { cors } from "hono/cors";
import { jwt, sign } from "hono/jwt";
import { secureHeaders } from "hono/secure-headers";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
    Controller,
    Get,
    MemoryRateLimitStore,
    Post,
    Use,
    apiKey,
    bearer,
    documented,
    inject,
    rateLimit,
    resty,
    type Ctx,
} from "./index";

interface User {
    id: string;
    role: "admin" | "member";
}
const users: Record<string, User> = { t1: { id: "ada", role: "admin" }, t2: { id: "bob", role: "member" } };
const auth = bearer<User>({ verify: (token) => users[token], realm: "todos", bearerFormat: "opaque" });

class Greeter {
    // Services read the user from request scope, without it being passed in.
    greet() {
        return `hi ${auth.user().id}`;
    }
}

@Controller("/me")
@Use(auth)
class Me {
    greeter = inject(Greeter);

    @Get()
    show(ctx: Ctx) {
        return auth.user(ctx);
    }

    @Get("/greeting")
    greeting() {
        return this.greeter.greet();
    }

    @Post("/admin", { body: z.object({ x: z.number() }) })
    @Use(auth.where((u) => u.role === "admin", "Admins only"))
    admin() {
        return { ok: true };
    }
}

@Controller("/feed")
class Feed {
    @Get()
    @Use(auth.optional())
    list(ctx: Ctx) {
        return { viewer: auth.find(ctx)?.id ?? null };
    }
}

const bearerHeader = (t: string) => ({ headers: { authorization: `Bearer ${t}` } });

describe("bearer()", () => {
    const app = resty({ controllers: [Me, Feed], openapi: { info: { title: "t", version: "1" } } });

    it("rejects missing and bad tokens per RFC 6750", async () => {
        const missing = await app.request("/me");
        expect(missing.status).toBe(401);
        expect(missing.headers.get("www-authenticate")).toBe('Bearer realm="todos"');

        const bad = await app.request("/me", bearerHeader("nope"));
        expect(bad.status).toBe(401);
        expect(bad.headers.get("www-authenticate")).toBe('Bearer realm="todos", error="invalid_token"');
        expect(await bad.json()).toEqual({ error: "Invalid token" });

        const malformed = await app.request("/me", { headers: { authorization: "Basic abc" } });
        expect(malformed.status).toBe(401);
    });

    it("exposes the user to handlers and services", async () => {
        expect(await (await app.request("/me", bearerHeader("t1"))).json()).toEqual(users.t1);
        expect(await (await app.request("/me/greeting", bearerHeader("t2"))).text()).toBe("hi bob");
    });

    it("checks where() conditions after authenticating once", async () => {
        const init = { method: "POST", body: JSON.stringify({ x: 1 }), headers: { "content-type": "application/json" } };
        const member = await app.request("/me/admin", { ...init, headers: { ...init.headers, ...bearerHeader("t2").headers } });
        expect(member.status).toBe(403);
        expect(await member.json()).toEqual({ error: "Admins only" });
        const admin = await app.request("/me/admin", { ...init, headers: { ...init.headers, ...bearerHeader("t1").headers } });
        expect(await admin.json()).toEqual({ ok: true });
    });

    it("lets anonymous requests through optional() guards but still rejects bad tokens", async () => {
        expect(await (await app.request("/feed")).json()).toEqual({ viewer: null });
        expect(await (await app.request("/feed", bearerHeader("t1"))).json()).toEqual({ viewer: "ada" });
        expect((await app.request("/feed", bearerHeader("bad"))).status).toBe(401);
    });

    it("documents security schemes and responses in OpenAPI", () => {
        const doc = app.openapi({ info: { title: "t", version: "1" } }) as {
            components: unknown;
            paths: Record<string, Record<string, { security?: unknown; responses: Record<string, unknown> }>>;
        };
        expect(doc.components).toMatchObject({ securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "opaque" } } });
        expect(doc.paths["/me"]!.get!.security).toEqual([{ bearer: [] }]);
        expect(doc.paths["/me/admin"]!.post!.responses).toHaveProperty("403");
        expect(doc.paths["/feed"]!.get!.security).toEqual([{ bearer: [] }, {}]);
    });
});

describe("apiKey()", () => {
    it("authenticates by header", async () => {
        const key = apiKey({ verify: (k) => (k === "secret" ? { client: "ci" } : undefined) });
        @Controller()
        @Use(key)
        class Hooks {
            @Get("/hook")
            hook(ctx: Ctx) {
                return key.user(ctx);
            }
        }
        const app = resty({ controllers: [Hooks] });
        expect((await app.request("/hook")).status).toBe(401);
        expect((await app.request("/hook", { headers: { "x-api-key": "wrong" } })).status).toBe(401);
        expect(await (await app.request("/hook", { headers: { "x-api-key": "secret" } })).json()).toEqual({ client: "ci" });
        const doc = app.openapi({ info: { title: "t", version: "1" } }) as { components: unknown };
        expect(doc.components).toMatchObject({ securitySchemes: { apiKey: { type: "apiKey", name: "x-api-key", in: "header" } } });
    });
});

describe("rateLimit()", () => {
    function build(now: { t: number }) {
        @Controller()
        @Use(rateLimit({ limit: 2, window: 60, key: (c) => c.req.header("x-client") ?? "anon", store: new MemoryRateLimitStore(() => now.t) }))
        class Api {
            @Get("/ping")
            ping() {
                return "pong";
            }
        }
        return resty({ controllers: [Api] });
    }

    it("counts per key, sends RateLimit headers and 429s with Retry-After", async () => {
        const now = { t: Date.now() };
        const app = build(now);
        const a = { headers: { "x-client": "a" } };
        const first = await app.request("/ping", a);
        expect(first.status).toBe(200);
        expect(first.headers.get("ratelimit-policy")).toBe('"default";q=2;w=60');
        expect(first.headers.get("ratelimit")).toBe('"default";a=1;w=60');
        expect((await app.request("/ping", a)).status).toBe(200);
        const limited = await app.request("/ping", a);
        expect(limited.status).toBe(429);
        expect(limited.headers.get("retry-after")).toBe("60");
        expect(limited.headers.get("ratelimit")).toBe('"default";a=0;w=60');
        // Another client has its own budget.
        expect((await app.request("/ping", { headers: { "x-client": "b" } })).status).toBe(200);
        // A new window resets the count.
        now.t += 60_000;
        expect((await app.request("/ping", a)).status).toBe(200);
    });

    it("documents 429 in OpenAPI and rejects bad options", () => {
        const app = build({ t: 0 });
        const doc = app.openapi({ info: { title: "t", version: "1" } }) as {
            paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
        };
        expect(doc.paths["/ping"]!.get!.responses).toHaveProperty("429");
        expect(() => rateLimit({ limit: 0, window: 1 })).toThrow(RangeError);
    });
});

describe("Hono middleware recipes", () => {
    it("works with hono/jwt, documented() and app-wide cors + secure headers", async () => {
        const secret = "test-secret";
        const auth = documented(jwt({ secret, alg: "HS256" }), {
            security: { name: "jwt", scheme: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
        });
        @Controller("/private")
        @Use(auth)
        class Private {
            @Get()
            show(ctx: Ctx) {
                return { sub: (ctx.c.get("jwtPayload") as { sub: string }).sub };
            }
        }
        const app = resty({
            controllers: [Private],
            middleware: [cors({ origin: "https://app.example" }), secureHeaders()],
        });
        expect((await app.request("/private")).status).toBe(401);
        const token = await sign({ sub: "ada" }, secret, "HS256");
        const ok = await app.request("/private", { headers: { authorization: `Bearer ${token}`, origin: "https://app.example" } });
        expect(await ok.json()).toEqual({ sub: "ada" });
        expect(ok.headers.get("access-control-allow-origin")).toBe("https://app.example");
        expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
        const doc = app.openapi({ info: { title: "t", version: "1" } }) as { paths: Record<string, Record<string, { security?: unknown }>> };
        expect(doc.paths["/private"]!.get!.security).toEqual([{ jwt: [] }]);
    });
});

describe("security review fixes", () => {
    it("rateLimit({ trustProxy }) reads X-Forwarded-For from the right, so clients can't forge their IP", async () => {
        const { Hono } = await import("hono");
        const { clientIp } = await import("./rate-limit");
        const ipOf = async (xff: string, trust: boolean | number) => {
            const app = new Hono().get("/", (c) => c.text(clientIp(c, trust)));
            return (await app.request("/", { headers: { "x-forwarded-for": xff } })).text();
        };
        // The client sent "1.1.1.1"; our proxy appended the address it really saw.
        expect(await ipOf("1.1.1.1, 203.0.113.9", true)).toBe("203.0.113.9");
        // Two trusted proxies: the client is the second entry from the right.
        expect(await ipOf("1.1.1.1, 203.0.113.9, 10.0.0.2", 2)).toBe("203.0.113.9");
        expect(await ipOf("1.1.1.1", false)).toBe("unknown");
    });

    it("the typed client refuses . and .. path params instead of calling another route", async () => {
        const { createClient } = await import("./client");
        @Controller("/todos")
        class Todos {
            @Get("/:id")
            get(ctx: Ctx) {
                return { id: (ctx.params as { id: string }).id };
            }
        }
        const app = resty({ controllers: { todos: Todos } });
        const client = createClient<typeof app>({ baseUrl: "http://x", manifest: app.manifest(), fetch: (r) => app.fetch(r) });
        await expect(client.todos.get({ params: { id: ".." } })).rejects.toThrow(`Path param "id" can't be ".."`);
        await expect(client.todos.get({ params: { id: "a.b" } })).resolves.toEqual({ id: "a.b" });
    });
});
