import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createClient, ClientError } from "./client";
import { Controller, Get, Post, Use, apiKey, rateLimit, resty, sse, type Ctx } from "./index";

const create = { body: z.object({ title: z.string().min(1) }) };

@Controller("/items")
class Items {
    @Post("/", create)
    create({ body }: Ctx<typeof create>) {
        return body;
    }

    @Get("/boom")
    boom(): never {
        throw new Error("secret internals");
    }

    @Get("/stream")
    async *stream() {
        yield sse({ n: 1 });
        throw new Error("secret internals");
    }
}

@Controller("/guarded")
@Use(apiKey({ verify: (key) => key === "k" }))
class Guarded {
    @Get("/")
    get() {
        return { ok: true };
    }
}

const PROBLEM = "application/problem+json";
const problem = resty({ controllers: { items: Items, guarded: Guarded }, errorFormat: "problem", onError: () => {} });
const plain = resty({ controllers: { items: Items, guarded: Guarded }, onError: () => {} });

const post = (app: typeof problem, body: unknown) =>
    app.request("/items", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

describe('errorFormat: "problem" (RFC 9457)', () => {
    it("answers validation errors with problem details and the issues", async () => {
        const res = await post(problem, { title: "" });
        expect(res.status).toBe(400);
        expect(res.headers.get("content-type")).toBe(PROBLEM);
        expect(await res.json()).toMatchObject({
            type: "about:blank",
            title: "Bad Request",
            status: 400,
            detail: "Validation failed",
            issues: [{ in: "body", path: "title" }],
        });
    });

    it("uses the same shape for not found, guards, limits and unknown errors, without leaking internals", async () => {
        const notFound = await problem.request("/nope");
        expect(notFound.headers.get("content-type")).toBe(PROBLEM);
        expect(await notFound.json()).toEqual({ type: "about:blank", title: "Not Found", status: 404 });

        const guarded = await problem.request("/guarded");
        expect(guarded.status).toBe(401);
        expect(await guarded.json()).toEqual({ type: "about:blank", title: "Unauthorized", status: 401 });

        const big = await post(problem, { title: "x".repeat(2 * 1024 * 1024) });
        expect(await big.json()).toEqual({ type: "about:blank", title: "Content Too Large", status: 413, limit: 1_048_576 });

        const boom = await problem.request("/items/boom");
        const text = await boom.text();
        expect(boom.status).toBe(500);
        expect(text).not.toContain("secret");
        expect(JSON.parse(text)).toEqual({ type: "about:blank", title: "Internal Server Error", status: 500 });
    });

    it("keeps headers such as Retry-After and RateLimit on problem responses", async () => {
        @Controller("/limited")
        @Use(rateLimit({ limit: 1, window: 60, key: () => "one" }))
        class Limited {
            @Get("/")
            get() {
                return { ok: true };
            }
        }
        const app = resty({ controllers: { limited: Limited }, errorFormat: "problem" });
        await app.request("/limited");
        const res = await app.request("/limited");
        expect(res.status).toBe(429);
        expect(res.headers.get("content-type")).toBe(PROBLEM);
        expect(res.headers.get("retry-after")).not.toBeNull();
        expect(await res.json()).toMatchObject({ title: "Too Many Requests", status: 429 });
    });

    it("ends streams with a problem error event", async () => {
        const body = await (await problem.request("/items/stream")).text();
        expect(body).toContain("event: error");
        expect(body).toContain('"title":"Internal Server Error"');
        expect(body).not.toContain("secret");
    });

    it("documents error schemas in OpenAPI for the chosen format", () => {
        const doc = problem.openapi({ info: { title: "t", version: "1" } }) as {
            paths: Record<string, Record<string, { responses: Record<string, { content?: Record<string, unknown> }> }>>;
            components: { schemas: Record<string, { required?: string[] }> };
        };
        expect(doc.components.schemas.Error!.required).toEqual(["type", "title", "status"]);
        expect(doc.paths["/items"]!.post!.responses["400"]!.content).toEqual({
            [PROBLEM]: { schema: { $ref: "#/components/schemas/ValidationError" } },
        });
        expect(doc.paths["/guarded"]!.get!.responses["401"]!.content).toEqual({
            [PROBLEM]: { schema: { $ref: "#/components/schemas/Error" } },
        });

        const json = plain.openapi({ info: { title: "t", version: "1" } }) as typeof doc;
        expect(json.components.schemas.Error!.required).toEqual(["error"]);
    });

    it("gives the typed client a readable message for either format", async () => {
        for (const app of [problem, plain]) {
            const client = createClient<typeof app>({ baseUrl: "http://x", manifest: app.manifest(), fetch: (r) => app.fetch(r) });
            const error = await client.items.create({ body: { title: "" } }).catch((e: unknown) => e);
            expect(error).toBeInstanceOf(ClientError);
            expect((error as ClientError).message).toBe("400 Validation failed");
        }
    });
});

describe('errorFormat: "json" (default)', () => {
    it("keeps the { error } shape", async () => {
        const res = await post(plain, { title: "" });
        expect(res.headers.get("content-type")).toContain("application/json");
        expect(await res.json()).toMatchObject({ error: "Validation failed", issues: [{ in: "body", path: "title" }] });
        expect(await (await plain.request("/nope")).json()).toEqual({ error: "Not Found" });
    });
});
