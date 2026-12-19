import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Controller, Get, InjectionToken, Post, Use, bearer, inject, type Ctx, type OnDestroy, type OnInit } from "./index";
import { ClientError } from "./client";
import { testApp } from "./testing";

class Mailer {
    sent: string[] = [];
    send(to: string) {
        this.sent.push(to);
    }
}

class Repo implements OnInit, OnDestroy {
    log: string[] = [];
    names = ["ada"];
    onInit() {
        this.log.push("init");
    }
    onDestroy() {
        this.log.push("destroy");
    }
}

const Greeting = new InjectionToken<string>("Greeting");
const auth = bearer({ verify: (t) => (t === "ok" ? { id: "u1" } : undefined) });

@Controller("/users")
class Users {
    repo = inject(Repo);
    mailer = inject(Mailer);
    greeting = inject(Greeting);

    @Get()
    list() {
        return this.repo.names;
    }

    @Post("/", { body: z.object({ name: z.string() }), status: 201 })
    create(ctx: Ctx<{ body: z.ZodObject<{ name: z.ZodString }> }>) {
        this.repo.names.push(ctx.body.name);
        this.mailer.send(ctx.body.name);
        return { name: ctx.body.name, greeting: this.greeting };
    }

    @Get("/me")
    @Use(auth)
    me(ctx: Ctx) {
        return auth.user(ctx);
    }
}

const providers = [{ provide: Greeting, useValue: "hello" }];

describe("testApp()", () => {
    it("gives a typed in-memory client, overrides and access to services", async () => {
        const mailer = new Mailer();
        await using t = await testApp(
            { controllers: { users: Users }, providers },
            { overrides: [{ provide: Mailer, useValue: mailer }, { provide: Greeting, useValue: "hi" }] },
        );
        expect(t.get(Repo).log).toEqual(["init"]);

        const created = await t.client.users.create({ body: { name: "bob" } });
        expect(created).toEqual({ name: "bob", greeting: "hi" });
        expect(mailer.sent).toEqual(["bob"]);
        expect(await t.client.users.list({})).toEqual(["ada", "bob"]);

        const bad = await t.request("/users", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
        expect(bad.status).toBe(400);
    });

    it("sends per-client headers with as()", async () => {
        const t = await testApp({ controllers: { users: Users }, providers });
        await expect(t.client.users.me({})).rejects.toBeInstanceOf(ClientError);
        expect(await t.as({ authorization: "Bearer ok" }).users.me({})).toEqual({ id: "u1" });
        const repo = t.get(Repo);
        await t.close();
        expect(repo.log).toEqual(["init", "destroy"]);
    });
});
