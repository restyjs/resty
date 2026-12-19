import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";
import { ClientError, createClient } from "./client";
import { BadRequest, Controller, Get, RequestValue, Use, resty, sse, sseResponse, type Ctx } from "./index";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const Tenant = new RequestValue<string>("Tenant");
const cleanup = vi.fn();
const onError = vi.fn();

const chatRoute = { query: z.object({ prompt: z.string(), fail: z.enum(["http", "crash"]).optional() }) };

@Controller("/chat")
@Use(async (c, next) => {
    Tenant.set(c.req.header("x-tenant") ?? "none");
    await next();
})
class ChatController {
    @Get("", chatRoute)
    async *complete({ query }: Ctx<typeof chatRoute>) {
        for (const [i, word] of query.prompt.split(" ").entries()) {
            await sleep(1);
            if (i === 1 && query.fail === "http") throw BadRequest("Prompt rejected");
            if (i === 1 && query.fail === "crash") throw new Error("model crashed");
            yield { token: word, tenant: Tenant.get() };
        }
    }

    @Get("/events")
    async *events() {
        yield sse({ step: "start" }, { event: "status", id: "1" });
        yield "multi\nline";
    }

    @Get("/forever")
    async *forever() {
        try {
            for (let i = 0; ; i++) {
                await sleep(1);
                yield i;
            }
        } finally {
            cleanup();
        }
    }
}

const app = resty({
    controllers: { chat: ChatController },
    onError,
    openapi: { info: { title: "t", version: "1" } },
});
const api = createClient<typeof app>({
    baseUrl: "http://test.local",
    manifest: app.manifest(),
    fetch: (req) => app.fetch(req),
});

describe("server-sent events", () => {
    it("streams each yielded value as a JSON data event", async () => {
        const res = await app.request("/chat?prompt=hello%20there", { headers: { "x-tenant": "acme", "x-request-id": "r-1" } });
        expect(res.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
        expect(res.headers.get("x-request-id")).toBe("r-1");
        expect(await res.text()).toBe(
            'data: {"token":"hello","tenant":"acme"}\n\n' + 'data: {"token":"there","tenant":"acme"}\n\n',
        );
    });

    it("supports named events and ids, and keeps multi-line data on one line", async () => {
        const text = await (await app.request("/chat/events")).text();
        expect(text).toBe('event: status\ndata: {"step":"start"}\nid: 1\n\n' + 'data: "multi\\nline"\n\n');
    });

    it("ends with an error event when the handler throws", async () => {
        const http = await (await app.request("/chat?prompt=a%20b&fail=http")).text();
        expect(http).toContain('event: error\ndata: {"error":"Prompt rejected"}');
        expect(onError).not.toHaveBeenCalled();

        const crash = await (await app.request("/chat?prompt=a%20b&fail=crash")).text();
        expect(crash).toContain('event: error\ndata: {"error":"Internal Server Error"}');
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "model crashed" }), expect.anything());
    });

    it("still validates input before streaming", async () => {
        expect((await app.request("/chat")).status).toBe(400);
    });

    it("documents streaming routes as text/event-stream", async () => {
        const doc = await (await app.request("/openapi.json")).json();
        expect(Object.keys(doc.paths["/chat"].get.responses["200"].content)).toEqual(["text/event-stream"]);
    });

    it("sends keep-alive comments while the handler is quiet", async () => {
        async function* slow() {
            await sleep(35);
            yield "done";
        }
        const text = await sseResponse(slow(), { keepAlive: 10 }).text();
        expect(text).toMatch(/^(: keep-alive\n\n)+data: "done"\n\n$/);
    });
});

describe("typed client streaming", () => {
    it("yields typed events", async () => {
        const stream = await api.chat.complete({ query: { prompt: "one two three" } }, { headers: { "x-tenant": "t1" } });
        expectTypeOf(stream).toEqualTypeOf<AsyncIterableIterator<{ token: string; tenant: string }>>();
        const tokens: string[] = [];
        for await (const event of stream) tokens.push(`${event.token}@${event.tenant}`);
        expect(tokens).toEqual(["one@t1", "two@t1", "three@t1"]);
    });

    it("unwraps sse() events to their data", async () => {
        const items: unknown[] = [];
        for await (const item of await api.chat.events()) items.push(item);
        expect(items).toEqual([{ step: "start" }, "multi\nline"]);
    });

    it("throws ClientError for an error event", async () => {
        const stream = await api.chat.complete({ query: { prompt: "a b", fail: "http" } });
        const seen: string[] = [];
        const error = await (async () => {
            for await (const e of stream) seen.push(e.token);
        })().catch((e: unknown) => e);
        expect(seen).toEqual(["a"]);
        expect(error).toBeInstanceOf(ClientError);
        expect((error as ClientError).body).toEqual({ error: "Prompt rejected" });
    });

    it("stops the handler when the client stops reading", async () => {
        cleanup.mockClear();
        const seen: number[] = [];
        for await (const n of await api.chat.forever()) {
            seen.push(n);
            if (n === 2) break;
        }
        await sleep(20);
        expect(seen).toEqual([0, 1, 2]);
        expect(cleanup).toHaveBeenCalledTimes(1);
    });
});
