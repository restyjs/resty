import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Controller, Post, resty, type Ctx } from "./index";

const small = { body: z.object({ text: z.string() }) };
const upload = { body: z.object({ text: z.string() }), bodyLimit: 64 * 1024 };

@Controller()
class Api {
    @Post("/small", small)
    small({ body }: Ctx<typeof small>) {
        return { length: body.text.length };
    }

    @Post("/upload", upload)
    upload({ body }: Ctx<typeof upload>) {
        return { length: body.text.length };
    }
}

const json = (text: string) => JSON.stringify({ text });
const post = (app: ReturnType<typeof resty>, path: string, body: BodyInit, headers: Record<string, string> = {}) =>
    app.request(path, { method: "POST", body, headers: { "content-type": "application/json", ...headers }, duplex: "half" } as RequestInit);

/** A body with no Content-Length, as a chunked upload would arrive. */
function streamed(text: string): ReadableStream<Uint8Array> {
    const bytes = new TextEncoder().encode(text);
    return new ReadableStream({
        start(controller) {
            for (let i = 0; i < bytes.length; i += 1024) controller.enqueue(bytes.slice(i, i + 1024));
            controller.close();
        },
    });
}

describe("body limits", () => {
    const app = resty({ controllers: [Api], bodyLimit: 1024, mcp: { name: "x", version: "1", bodyLimit: 1024 } });

    it("answers 413 by Content-Length before reading", async () => {
        const res = await post(app, "/small", json("x".repeat(2000)), { "content-length": "2012" });
        expect(res.status).toBe(413);
        expect(await res.json()).toEqual({ error: "Content Too Large", limit: 1024 });
    });

    it("answers 413 for streamed bodies that grow past the limit", async () => {
        expect((await post(app, "/small", streamed(json("x".repeat(5000))))).status).toBe(413);
        expect(await (await post(app, "/small", streamed(json("ok")))).json()).toEqual({ length: 2 });
    });

    it("lets a route raise its own limit", async () => {
        const res = await post(app, "/upload", json("x".repeat(5000)));
        expect(await res.json()).toEqual({ length: 5000 });
    });

    it("defaults to 1 MiB and can be turned off", async () => {
        const big = json("x".repeat(1_100_000));
        expect((await post(resty({ controllers: [Api] }), "/small", big)).status).toBe(413);
        expect((await post(resty({ controllers: [Api], bodyLimit: false }), "/small", big)).status).toBe(200);
    });

    it("limits MCP messages too", async () => {
        const res = await post(app, "/mcp", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", pad: "x".repeat(2000) }));
        expect(res.status).toBe(413);
    });
});

describe("API reference page", () => {
    it("loads a pinned script with Subresource Integrity", async () => {
        const app = resty({ controllers: [Api], openapi: { info: { title: "<T>", version: "1" } } });
        const html = await (await app.request("/docs")).text();
        expect(html).toMatch(/@scalar\/api-reference@\d+\.\d+\.\d+\/dist\/browser\/standalone\.js/);
        expect(html).toMatch(/integrity="sha384-[A-Za-z0-9+/=]+" crossorigin="anonymous"/);
        expect(html).toContain("&lt;T&gt;");
    });

    it("can load the script from your own host", async () => {
        const app = resty({ controllers: [Api], openapi: { info: { title: "t", version: "1" }, docsScript: { src: "/static/scalar.js" } } });
        const html = await (await app.request("/docs")).text();
        expect(html).toContain('src="/static/scalar.js" crossorigin="anonymous"');
    });
});
