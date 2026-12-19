import { ClientError } from "@restyjs/v3/client";
import { testApp } from "@restyjs/v3/testing";
import { describe, expect, it } from "vitest";
import { options } from "./app";
import { hashPassword, verifyPassword } from "@restyjs/v3/password";
import { loadEnv } from "./env";

// Each test gets a fresh in-memory Postgres (PGlite) with the real migrations applied.
const start = () => testApp(options(loadEnv({ NODE_ENV: "test", PGLITE_DIR: "memory://" })));

type T = Awaited<ReturnType<typeof start>>;
async function signUp(t: T, email: string) {
    await t.client.auth.register({ body: { email, password: "correct horse battery" } });
    const { token } = await t.client.auth.login({ body: { email, password: "correct horse battery" } });
    return t.as({ authorization: `Bearer ${token}` });
}
const fail = (p: Promise<unknown>) => p.then(() => expect.unreachable(), (e: unknown) => e as ClientError);

describe("accounts", () => {
    it("registers, logs in and returns the current user", async () => {
        await using t = await start();
        const ada = await signUp(t, "Ada@Example.com");
        expect(await ada.auth.me({})).toMatchObject({ email: "ada@example.com" });
    });

    it("rejects duplicate emails, wrong passwords and bad tokens", async () => {
        await using t = await start();
        await signUp(t, "ada@example.com");
        expect((await fail(t.client.auth.register({ body: { email: "ADA@example.com", password: "another password" } }))).status).toBe(409);
        const wrong = await fail(t.client.auth.login({ body: { email: "ada@example.com", password: "wrong password" } }));
        expect([wrong.status, wrong.body]).toEqual([401, { type: "about:blank", title: "Unauthorized", status: 401, detail: "Wrong email or password" }]);
        expect((await fail(t.client.auth.login({ body: { email: "nobody@example.com", password: "whatever123" } }))).status).toBe(401);
        expect((await fail(t.as({ authorization: "Bearer not.a.jwt" }).auth.me({}))).status).toBe(401);
    });

    it("validates input with problem details", async () => {
        await using t = await start();
        const res = await t.request("/auth/register", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email: "not-an-email", password: "short" }),
        });
        expect(res.headers.get("content-type")).toBe("application/problem+json");
        const body = (await res.json()) as { issues: { path: string }[] };
        expect(body.issues.map((i) => i.path).sort()).toEqual(["email", "password"]);
    });

    it("hashes passwords with scrypt and a per-password salt", async () => {
        const [a, b] = await Promise.all([hashPassword("same password"), hashPassword("same password")]);
        expect(a).not.toBe(b);
        expect(a).toMatch(/^scrypt\$131072\$8\$1\$/);
        expect(await verifyPassword("same password", a)).toBe(true);
        expect(await verifyPassword("other password", a)).toBe(false);
    });
});

describe("bookmarks", () => {
    it("needs a token", async () => {
        await using t = await start();
        expect((await fail(t.client.bookmarks.list({ query: {} }))).status).toBe(401);
    });

    it("creates, edits, filters and deletes bookmarks", async () => {
        await using t = await start();
        const ada = await signUp(t, "ada@example.com");
        const saved = await ada.bookmarks.create({ body: { url: "https://resty.dev", title: "Resty", tags: ["TS", "http"] } });
        expect(saved).toMatchObject({ url: "https://resty.dev", title: "Resty", tags: ["ts", "http"] });
        await ada.bookmarks.create({ body: { url: "https://example.com/100%", title: "Percent" } });

        expect((await ada.bookmarks.list({ query: { tag: "ts" } })).items.map((b) => b.title)).toEqual(["Resty"]);
        expect((await ada.bookmarks.list({ query: { q: "100%" } })).items.map((b) => b.title)).toEqual(["Percent"]);
        expect((await ada.bookmarks.list({ query: { q: "%" } })).items.map((b) => b.title)).toEqual(["Percent"]);

        expect(await ada.bookmarks.update({ params: { id: saved.id }, body: { title: "Resty v3" } })).toMatchObject({ title: "Resty v3" });
        await ada.bookmarks.remove({ params: { id: saved.id } });
        expect((await fail(ada.bookmarks.get({ params: { id: saved.id } }))).status).toBe(404);
    });

    it("pages newest first with a cursor", async () => {
        await using t = await start();
        const ada = await signUp(t, "ada@example.com");
        for (let i = 1; i <= 5; i++) await ada.bookmarks.create({ body: { url: `https://example.com/${i}`, title: `#${i}` } });

        const first = await ada.bookmarks.list({ query: { limit: 2 } });
        const second = await ada.bookmarks.list({ query: { limit: 2, cursor: first.nextCursor! } });
        const third = await ada.bookmarks.list({ query: { limit: 2, cursor: second.nextCursor! } });
        expect([first, second, third].map((p) => p.items.map((b) => b.title))).toEqual([["#5", "#4"], ["#3", "#2"], ["#1"]]);
        expect(third.nextCursor).toBeNull();
    });

    it("keeps each user's bookmarks private", async () => {
        await using t = await start();
        const ada = await signUp(t, "ada@example.com");
        const bob = await signUp(t, "bob@example.com");
        const secret = await ada.bookmarks.create({ body: { url: "https://ada.example", title: "Ada's" } });

        expect((await bob.bookmarks.list({ query: {} })).items).toEqual([]);
        expect((await fail(bob.bookmarks.get({ params: { id: secret.id } }))).status).toBe(404);
        expect((await fail(bob.bookmarks.update({ params: { id: secret.id }, body: { title: "mine" } }))).status).toBe(404);
        expect((await fail(bob.bookmarks.remove({ params: { id: secret.id } }))).status).toBe(404);
        expect(await ada.bookmarks.get({ params: { id: secret.id } })).toMatchObject({ title: "Ada's" });
    });

    it("refuses non-http URLs", async () => {
        await using t = await start();
        const ada = await signUp(t, "ada@example.com");
        expect((await fail(ada.bookmarks.create({ body: { url: "javascript:alert(1)", title: "x" } }))).status).toBe(400);
    });
});

describe("operations", () => {
    it("answers health and readiness, and documents the API", async () => {
        await using t = await start();
        expect(await (await t.request("/health")).json()).toEqual({ status: "ok" });
        expect(await (await t.request("/ready")).json()).toEqual({ status: "ready" });
        const doc = (await (await t.request("/openapi.json")).json()) as { paths: Record<string, unknown> };
        expect(Object.keys(doc.paths)).toEqual(expect.arrayContaining(["/auth/login", "/bookmarks", "/bookmarks/{id}"]));
        expect((await t.request("/health")).headers.get("x-content-type-options")).toBe("nosniff");
    });

    it("lets AI agents use the bookmark tools with the user's token", async () => {
        await using t = await start();
        await signUp(t, "ada@example.com");
        const { token } = await t.client.auth.login({ body: { email: "ada@example.com", password: "correct horse battery" } });
        const call = (method: string, params: object) =>
            t.request("/mcp", {
                method: "POST",
                headers: {
                    authorization: `Bearer ${token}`,
                    "content-type": "application/json",
                    accept: "application/json, text/event-stream",
                    "mcp-protocol-version": "2025-11-25",
                },
                body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
            }).then((r) => r.json() as Promise<{ result: { tools?: { name: string }[]; structuredContent?: unknown } }>);
        const { result } = await call("tools/list", {});
        expect(result.tools!.map((tool) => tool.name).sort()).toEqual(["bookmarks_create", "bookmarks_list"]);
        const created = await call("tools/call", { name: "bookmarks_create", arguments: { url: "https://mcp.dev", title: "MCP" } });
        expect(created.result.structuredContent).toMatchObject({ title: "MCP", tags: [] });
    });

    it("refuses to start in production without secrets", () => {
        expect(() => loadEnv({ NODE_ENV: "production" })).toThrow("JWT_SECRET and DATABASE_URL are required");
        expect(() => loadEnv({ JWT_SECRET: "short" })).toThrow("Invalid environment");
    });
});
