import { bearerAuth } from "hono/bearer-auth";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Controller, Delete, Get, NotFound, Post, Use, inject, resty, type Ctx } from "./index";

const Todo = z.object({ id: z.number(), title: z.string(), done: z.boolean() });

class Store {
    todos = [{ id: 1, title: "write docs", done: false }];
}

const list = {
    query: z.object({ done: z.enum(["true", "false"]).optional() }),
    response: z.array(Todo),
    summary: "List todos",
    mcp: true,
};
const get = {
    params: z.object({ id: z.coerce.number() }),
    response: Todo,
    description: "Get one todo by id",
    mcp: { name: "get_todo", title: "Get todo" },
};
const create = { body: z.object({ title: z.string().min(1) }), status: 201, mcp: true };
const remove = { params: z.object({ id: z.coerce.number() }), mcp: true };

@Controller("/todos")
@Use(bearerAuth({ token: "secret" }))
class TodoController {
    private store = inject(Store);

    @Get("", list)
    list({ query }: Ctx<typeof list>) {
        return this.store.todos.filter((t) => query.done === undefined || String(t.done) === query.done);
    }

    @Get("/:id", get)
    get({ params }: Ctx<typeof get>) {
        const todo = this.store.todos.find((t) => t.id === params.id);
        if (!todo) throw NotFound(`Todo ${params.id} not found`);
        return todo;
    }

    @Post("", create)
    create({ body }: Ctx<typeof create>) {
        const todo = { id: this.store.todos.length + 1, title: body.title, done: false };
        this.store.todos.push(todo);
        return todo;
    }

    @Delete("/:id", remove)
    remove() {}

    @Get("/internal")
    internal() {
        return "not a tool";
    }
}

function makeApp() {
    return resty({
        controllers: { todos: TodoController },
        mcp: { name: "todos", version: "1.0.0", instructions: "Manage a todo list." },
    });
}

const MODERN = "2026-07-28";
const meta = { "io.modelcontextprotocol/protocolVersion": MODERN, "io.modelcontextprotocol/clientInfo": { name: "t", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };

function modern(app: ReturnType<typeof makeApp>, method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
    return app.request("/mcp", {
        method: "POST",
        headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "mcp-protocol-version": MODERN,
            "mcp-method": method,
            ...(typeof params.name === "string" && { "mcp-name": params.name }),
            authorization: "Bearer secret",
            ...headers,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: meta } }),
    });
}

function legacy(app: ReturnType<typeof makeApp>, body: unknown, headers: Record<string, string> = {}) {
    return app.request("/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer secret", ...headers },
        body: JSON.stringify(body),
    });
}

describe("MCP (2026-07-28, stateless)", () => {
    it("answers server/discover", async () => {
        const res = await modern(makeApp(), "server/discover");
        expect(res.status).toBe(200);
        const { result } = await res.json();
        expect(result).toMatchObject({
            resultType: "complete",
            supportedVersions: ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"],
            capabilities: { tools: {} },
            _meta: { "io.modelcontextprotocol/serverInfo": { name: "todos", version: "1.0.0" } },
            instructions: "Manage a todo list.",
        });
        expect(res.headers.get("mcp-session-id")).toBeNull();
    });

    it("lists only routes marked as tools, with schemas from the routes", async () => {
        const { result } = await (await modern(makeApp(), "tools/list")).json();
        expect(result.tools.map((t: { name: string }) => t.name)).toEqual(["todos_list", "get_todo", "todos_create", "todos_remove"]);
        const [listTool, getTool, createTool, removeTool] = result.tools;
        expect(listTool).toMatchObject({
            description: "List todos",
            inputSchema: { type: "object", properties: { done: { enum: ["true", "false"] } } },
            annotations: { readOnlyHint: true, destructiveHint: false },
        });
        expect(listTool.outputSchema).toBeUndefined(); // arrays aren't valid tool output schemas everywhere
        expect(getTool).toMatchObject({
            title: "Get todo",
            description: "Get one todo by id",
            inputSchema: { required: ["id"] },
            outputSchema: { type: "object", required: ["id", "title", "done"] },
        });
        expect(createTool.inputSchema).toEqual({
            type: "object",
            properties: { title: { type: "string", minLength: 1 } },
            required: ["title"],
        });
        expect(removeTool.annotations).toMatchObject({ destructiveHint: true, idempotentHint: true, readOnlyHint: false });
    });

    it("calls tools through the real route, with its middleware and validation", async () => {
        const app = makeApp();
        const created = await (await modern(app, "tools/call", { name: "todos_create", arguments: { title: "ship MCP" } })).json();
        expect(created.result).toMatchObject({
            resultType: "complete",
            isError: false,
            structuredContent: { id: 2, title: "ship MCP", done: false },
        });
        expect(JSON.parse(created.result.content[0].text)).toEqual({ id: 2, title: "ship MCP", done: false });

        const got = await (await modern(app, "tools/call", { name: "get_todo", arguments: { id: 2 } })).json();
        expect(got.result.structuredContent.title).toBe("ship MCP");

        const listed = await (await modern(app, "tools/call", { name: "todos_list", arguments: { done: "false" } })).json();
        expect(listed.result.structuredContent).toHaveLength(2);

        const removed = await (await modern(app, "tools/call", { name: "todos_remove", arguments: { id: 1 } })).json();
        expect(removed.result).toMatchObject({ isError: false, content: [{ text: "Done (no content)" }] });
    });

    it("reports route errors as tool errors the model can act on", async () => {
        const app = makeApp();
        const invalid = await (await modern(app, "tools/call", { name: "todos_create", arguments: { title: "" } })).json();
        expect(invalid.result.isError).toBe(true);
        expect(JSON.parse(invalid.result.content[0].text).issues[0]).toMatchObject({ in: "body", path: "title" });

        const missing = await (await modern(app, "tools/call", { name: "get_todo", arguments: { id: 99 } })).json();
        expect(missing.result).toMatchObject({ isError: true, content: [{ text: '{"error":"Todo 99 not found"}' }] });

        const unauthorized = await (
            await modern(app, "tools/call", { name: "get_todo", arguments: { id: 1 } }, { authorization: "Bearer wrong" })
        ).json();
        expect(unauthorized.result.isError).toBe(true);
    });

    it("rejects unknown tools and methods as protocol errors", async () => {
        const app = makeApp();
        const unknownTool = await (await modern(app, "tools/call", { name: "nope", arguments: {} })).json();
        expect(unknownTool.error).toEqual({ code: -32602, message: "Unknown tool: nope" });
        const unknownMethod = await modern(app, "prompts/list");
        expect(unknownMethod.status).toBe(404);
        expect((await unknownMethod.json()).error.code).toBe(-32601);
    });

    it("validates protocol headers", async () => {
        const app = makeApp();
        const wrongVersion = await modern(app, "tools/list", {}, { "mcp-protocol-version": "2025-11-25" });
        expect(wrongVersion.status).toBe(400);
        expect((await wrongVersion.json()).error.code).toBe(-32020);

        const wrongMethod = await modern(app, "tools/list", {}, { "mcp-method": "tools/call" });
        expect((await wrongMethod.json()).error.code).toBe(-32020);

        const wrongName = await modern(app, "tools/call", { name: "get_todo", arguments: { id: 1 } }, { "mcp-name": "todos_list" });
        expect((await wrongName.json()).error.code).toBe(-32020);

        const encoded = await modern(app, "tools/call", { name: "get_todo", arguments: { id: 1 } }, { "mcp-name": `=?base64?${btoa("get_todo")}?=` });
        expect((await encoded.json()).result.isError).toBe(false);
    });

    it("answers an unsupported version with the supported list", async () => {
        const res = await makeApp().request("/mcp", {
            method: "POST",
            headers: { "content-type": "application/json", "mcp-protocol-version": "2099-01-01", "mcp-method": "tools/list", authorization: "Bearer secret" },
            body: JSON.stringify({
                jsonrpc: "2.0",
                id: 7,
                method: "tools/list",
                params: { _meta: { ...meta, "io.modelcontextprotocol/protocolVersion": "2099-01-01" } },
            }),
        });
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatchObject({ code: -32022, data: { requested: "2099-01-01", supported: expect.arrayContaining([MODERN]) } });
    });
});

describe("MCP legacy clients (initialize handshake)", () => {
    it("negotiates a legacy version and serves tools without sessions", async () => {
        const app = makeApp();
        const init = await legacy(app, {
            jsonrpc: "2.0",
            id: 0,
            method: "initialize",
            params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "old", version: "1" } },
        });
        expect((await init.json()).result).toEqual({
            protocolVersion: "2025-06-18",
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "todos", version: "1.0.0" },
            instructions: "Manage a todo list.",
        });
        expect(init.headers.get("mcp-session-id")).toBeNull();

        expect((await legacy(app, { jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);

        const headers = { "mcp-protocol-version": "2025-06-18" };
        const tools = await (await legacy(app, { jsonrpc: "2.0", id: 1, method: "tools/list" }, headers)).json();
        expect(tools.result.resultType).toBeUndefined();
        expect(tools.result.tools).toHaveLength(4);

        const call = await (
            await legacy(app, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "todos_list", arguments: {} } }, headers)
        ).json();
        // Legacy revisions require structuredContent to be an object, so array results go as text only.
        expect(call.result.structuredContent).toBeUndefined();
        expect(JSON.parse(call.result.content[0].text)).toHaveLength(1);
    });

    it("offers the newest legacy version to clients asking for an unknown one", async () => {
        const init = await legacy(makeApp(), { jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2024-11-05" } });
        expect((await init.json()).result.protocolVersion).toBe("2025-11-25");
    });
});

describe("MCP transport rules", () => {
    it("answers GET and DELETE with 405", async () => {
        const app = makeApp();
        expect((await app.request("/mcp")).status).toBe(405);
        expect((await app.request("/mcp", { method: "DELETE" })).status).toBe(405);
    });

    it("blocks cross-origin browsers unless allowed", async () => {
        const app = makeApp();
        const blocked = await modern(app, "tools/list", {}, { origin: "https://evil.example" });
        expect(blocked.status).toBe(403);
        const sameOrigin = await modern(app, "tools/list", {}, { origin: "http://localhost" });
        expect(sameOrigin.status).toBe(200);
    });

    it("blocks DNS rebinding: same-origin browser calls need a loopback host or an allow list", async () => {
        const app = makeApp();
        // A rebinding page at evil.example sends a matching Origin and Host.
        const rebound = await app.request("http://evil.example/mcp", {
            method: "POST",
            headers: {
                origin: "http://evil.example",
                "content-type": "application/json",
                accept: "application/json, text/event-stream",
                "mcp-protocol-version": "2026-07-28",
            },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
        });
        expect(rebound.status).toBe(403);
    });

    it("rejects batches and malformed JSON", async () => {
        const app = makeApp();
        expect((await legacy(app, [{ jsonrpc: "2.0", id: 1, method: "ping" }])).status).toBe(400);
        const bad = await app.request("/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer secret" }, body: "{" });
        expect((await bad.json()).error.code).toBe(-32700);
    });

    it("refuses invalid tool setups at startup", () => {
        const dup = { mcp: { name: "same" } };
        @Controller()
        class Dup {
            @Get("/a", dup)
            a() {}
            @Get("/b", dup)
            b() {}
        }
        expect(() => resty({ controllers: [Dup], mcp: { name: "x", version: "1" } })).toThrow('Duplicate MCP tool name "same"');

        const badLimit = { mcp: { maxItems: 0 } };
        @Controller()
        class Streamer {
            @Get("/s", badLimit)
            async *s() {
                yield 1;
            }
        }
        expect(() => resty({ controllers: [Streamer], mcp: { name: "x", version: "1" } })).toThrow("maxItems and maxDurationMs must be positive");
    });
});


describe("MCP streaming tools, caching and trace context", () => {
    const search = { query: z.object({ q: z.string() }), mcp: { maxItems: 3 } };
    const feed = { mcp: { maxDurationMs: 50 } };
    let cancelled = 0;

    @Controller("/s")
    class Streams {
        @Get("/search", search)
        async *search({ query }: Ctx<typeof search>) {
            try {
                for (let i = 1; i <= 5; i++) yield { hit: `${query.q}-${i}` };
            } finally {
                cancelled++;
            }
        }

        @Get("/feed", feed)
        async *feed() {
            yield { tick: 1 };
            await new Promise(() => {}); // never ends on its own
        }

        @Get("/broken", { mcp: true })
        async *broken() {
            yield 1;
            throw NotFound("gone");
        }

        @Get("/trace", { mcp: true })
        trace(ctx: Ctx) {
            return { traceparent: ctx.headers.traceparent ?? null };
        }
    }

    const app = resty({ controllers: { s: Streams }, mcp: { name: "s", version: "1", listTtlMs: 1000 } });
    const call = (name: string, args: object, extraMeta: object = {}, accept = "application/json, text/event-stream") =>
        app.request("/mcp", {
            method: "POST",
            headers: { "content-type": "application/json", accept, "mcp-protocol-version": MODERN, "mcp-method": "tools/call", "mcp-name": name },
            body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name, arguments: args, _meta: { ...meta, ...extraMeta } } }),
        });

    it("collects a streaming route into one result, capped at maxItems", async () => {
        const res = await call("s_search", { q: "x" });
        expect(res.headers.get("content-type")).toContain("application/json");
        const { result } = await res.json();
        expect(result.structuredContent).toEqual([{ hit: "x-1" }, { hit: "x-2" }, { hit: "x-3" }]);
        expect(result.content[1].text).toBe("Stopped reading after 3 items (the tool's limit).");
        expect(result.isError).toBe(false);
        expect(cancelled).toBeGreaterThan(0); // the generator's finally ran
    });

    it("streams progress notifications when the client sends a progressToken", async () => {
        const res = await call("s_search", { q: "y" }, { progressToken: "p1" });
        expect(res.headers.get("content-type")).toBe("text/event-stream");
        const messages = (await res.text())
            .split("\n\n")
            .filter(Boolean)
            .map((block) => JSON.parse(block.split("\n").find((l) => l.startsWith("data: "))!.slice(6)));
        expect(messages.slice(0, 3).map((m) => m.params)).toEqual([
            { progressToken: "p1", progress: 1, message: '{"hit":"y-1"}' },
            { progressToken: "p1", progress: 2, message: '{"hit":"y-2"}' },
            { progressToken: "p1", progress: 3, message: '{"hit":"y-3"}' },
        ]);
        expect(messages[3]).toMatchObject({ id: 7, result: { resultType: "complete", structuredContent: [{ hit: "y-1" }, { hit: "y-2" }, { hit: "y-3" }] } });
    });

    it("stops endless streams after maxDurationMs and reports stream errors", async () => {
        const feedResult = (await (await call("s_feed", {})).json()).result;
        expect(feedResult.structuredContent).toEqual([{ tick: 1 }]);
        expect(feedResult.content[1].text).toBe("Stopped reading after 50 ms (the tool's limit).");

        const broken = (await (await call("s_broken", {})).json()).result;
        expect(broken.isError).toBe(true);
        expect(broken.content[1].text).toContain("gone");
    });

    it("hands _meta trace context to the route", async () => {
        const traceparent = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
        const { result } = await (await call("s_trace", {}, { traceparent })).json();
        expect(result.structuredContent).toEqual({ traceparent });
    });

    it("marks tools/list cacheable and drops ping for modern clients", async () => {
        const list = await app.request("/mcp", {
            method: "POST",
            headers: { "content-type": "application/json", "mcp-protocol-version": MODERN, "mcp-method": "tools/list" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: meta } }),
        });
        const { result } = await list.json();
        expect(result).toMatchObject({ ttlMs: 1000, cacheScope: "public", _meta: { "io.modelcontextprotocol/serverInfo": { name: "s" } } });
        expect(result.tools.find((t: { name: string }) => t.name === "s_search").outputSchema).toBeUndefined();

        const ping = await app.request("/mcp", {
            method: "POST",
            headers: { "content-type": "application/json", "mcp-protocol-version": MODERN, "mcp-method": "ping" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping", params: { _meta: meta } }),
        });
        expect(ping.status).toBe(404);
    });
});
