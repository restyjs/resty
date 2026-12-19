import { describe, expect, it } from "vitest";
import { Controller, Get, RequestValue, Use, currentContext, inject, requestId, resty, type Ctx, type OnDestroy, type OnInit } from "./index";

describe("lifecycle hooks", () => {
    function build(log: string[], failInit = false) {
        class Database implements OnInit, OnDestroy {
            async onInit() {
                if (failInit) throw new Error("db down");
                log.push("db:init");
            }
            async onDestroy() {
                log.push("db:destroy");
            }
        }
        class Repo implements OnInit, OnDestroy {
            db = inject(Database);
            onInit() {
                log.push("repo:init");
            }
            onDestroy() {
                log.push("repo:destroy");
                throw new Error("repo cleanup failed");
            }
        }
        @Controller()
        class Api {
            repo = inject(Repo);
            @Get("/ping")
            ping() {
                return "pong";
            }
        }
        return resty({ controllers: [Api] });
    }

    it("runs onInit once, dependencies first, before the first request", async () => {
        const log: string[] = [];
        const app = build(log);
        expect(log).toEqual([]);
        await Promise.all([app.request("/ping"), app.request("/ping"), app.init()]);
        expect(log).toEqual(["db:init", "repo:init"]);
    });

    it("runs every onDestroy in reverse order on close, then refuses requests", async () => {
        const log: string[] = [];
        const app = build(log);
        await app.init();
        await expect(app.close()).rejects.toThrow("repo cleanup failed");
        expect(log).toEqual(["db:init", "repo:init", "repo:destroy", "db:destroy"]);
        const res = await app.request("/ping");
        expect(res.status).toBe(503);
    });

    it("surfaces a failing onInit", async () => {
        const app = build([], true);
        await expect(app.init()).rejects.toThrow("db down");
        await expect(app.request("/ping")).rejects.toThrow("db down");
    });
});

describe("request scope", () => {
    interface User {
        id: string;
    }
    const CurrentUser = new RequestValue<User>("CurrentUser");

    class AuditService {
        describe() {
            return `${CurrentUser.find()?.id ?? "anonymous"} via ${requestId()} on ${currentContext().req.path}`;
        }
    }

    const authenticate = async (c: { req: { header(name: string): string | undefined } }, next: () => Promise<void>) => {
        const id = c.req.header("x-user");
        if (id) CurrentUser.set({ id });
        await next();
    };

    @Controller("/me")
    @Use(authenticate)
    class MeController {
        audit = inject(AuditService);

        @Get()
        me() {
            return { user: CurrentUser.get(), audit: this.audit.describe() };
        }

        @Get("/audit")
        auditOnly() {
            return { audit: this.audit.describe() };
        }
    }

    const app = resty({ controllers: [MeController] });

    it("lets middleware hand values to services without passing them along", async () => {
        const res = await app.request("/me", { headers: { "x-user": "ada", "x-request-id": "req-1" } });
        expect(await res.json()).toEqual({ user: { id: "ada" }, audit: "ada via req-1 on /me" });
        expect(res.headers.get("x-request-id")).toBe("req-1");
    });

    it("keeps concurrent requests apart", async () => {
        const users = ["a", "b", "c", "d"];
        const bodies = await Promise.all(
            users.map(async (u) => (await app.request("/me", { headers: { "x-user": u } })).json()),
        );
        expect(bodies.map((b: { user: User }) => b.user.id)).toEqual(users);
    });

    it("generates a request id and handles missing values", async () => {
        const res = await app.request("/me/audit");
        const id = res.headers.get("x-request-id");
        expect(id).toMatch(/^[0-9a-f-]{36}$/);
        expect(await res.json()).toEqual({ audit: `anonymous via ${id} on /me/audit` });

        const missing = await app.request("/me");
        expect(missing.status).toBe(500);
    });

    it("refuses request values outside a request", () => {
        expect(() => CurrentUser.get()).toThrow("CurrentUser.get() was called outside of a request");
        expect(CurrentUser.find()).toBeUndefined();
    });

    it("skips the request id when nothing uses it", async () => {
        @Controller()
        class Plain {
            @Get("/plain")
            plain() {
                return { ok: true };
            }
        }
        const plain = resty({ controllers: [Plain] });
        expect((await plain.request("/plain")).headers.get("x-request-id")).toBeNull();
        expect((await plain.request("/plain", { headers: { "x-request-id": "abc" } })).headers.get("x-request-id")).toBe("abc");
        const invalid = await plain.request("/plain", { headers: { "x-request-id": "bad id!" } });
        expect(invalid.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
    });

    it("keeps request scope and id echo working without any middleware", async () => {
        @Controller()
        class NoMiddleware {
            @Get("/id")
            id() {
                return { id: requestId(), path: currentContext().req.path };
            }
        }
        const app = resty({ controllers: [NoMiddleware] });
        const res = await app.request("/id");
        const body = await res.json();
        expect(body.path).toBe("/id");
        expect(res.headers.get("x-request-id")).toBe(body.id);
    });

    it("can turn request ids off", async () => {
        const quiet = resty({ controllers: [MeController], requestId: false });
        const res = await quiet.request("/me", { headers: { "x-user": "z" } });
        expect(res.headers.get("x-request-id")).toBeNull();
    });
});

describe("inject() during a request", () => {
    it("works in guard callbacks and middleware defined outside any class", async () => {
        const { bearer } = await import("./index");
        class Sessions {
            private readonly tokens = new Map([["t1", { name: "ada" }]]);
            find(token: string) {
                return this.tokens.get(token);
            }
        }
        const auth = bearer({ verify: (token) => inject(Sessions).find(token) });

        @Controller("/me")
        @Use(auth)
        class Me {
            @Get()
            show(ctx: Ctx) {
                return auth.user(ctx);
            }
        }
        const app = resty({ controllers: [Me] });
        expect(await (await app.request("/me", { headers: { authorization: "Bearer t1" } })).json()).toEqual({ name: "ada" });
        expect((await app.request("/me", { headers: { authorization: "Bearer nope" } })).status).toBe(401);
        expect(() => inject(Sessions)).toThrow("outside of resty's container");
    });
});
