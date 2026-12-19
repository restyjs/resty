/**
 * Runs the same end-to-end checks on Node, Bun and Deno against the built package:
 * a real server on a free port, decorators compiled by the runtime itself, validation,
 * limits, SSE, MCP, WebSockets and the typed client.
 *
 *   tsx runtime/smoke.ts   (Node can strip types but not compile decorators)
 *   bun runtime/smoke.ts
 *   deno run -A runtime/smoke.ts
 */
import { z } from "zod";
import { Controller, Get, Post, Ws, apiKey, resty, sse, Use, type Ctx, type WsCtx } from "../dist/index.js";
import { createClient } from "../dist/client.js";

declare const Bun: { serve(o: unknown): { port: number; stop(force?: boolean): void } } | undefined;
declare const Deno:
    | { serve(o: unknown, h: unknown): { addr: { port: number }; shutdown(): Promise<void> }; exit(code: number): never }
    | undefined;

const runtime = typeof Bun !== "undefined" ? "bun" : typeof Deno !== "undefined" ? "deno" : "node";

const create = { body: z.object({ title: z.string().min(1) }), status: 201, mcp: true };
const room = { params: z.object({ room: z.string() }), message: z.object({ text: z.string() }), send: z.object({ echo: z.string() }) };

@Controller("/todos")
@Use(apiKey({ verify: (key) => key === "secret" && { client: "smoke" } }))
class Todos {
    @Get("/")
    list() {
        return [{ id: 1, title: "ship v3" }];
    }

    @Post("/", create)
    create({ body }: Ctx<typeof create>) {
        return { id: 2, ...body };
    }

    @Get("/events")
    async *events() {
        yield sse({ n: 1 });
        yield sse({ n: 2 });
    }

    @Ws("/rooms/:room", room)
    join(ctx: WsCtx<typeof room>) {
        return ctx.accept({ message: (msg, socket) => socket.send({ echo: `${ctx.params.room}:${msg.text}` }) });
    }
}

async function upgradeHelper(): Promise<{ upgradeWebSocket: unknown; websocket?: unknown }> {
    if (runtime === "bun") return import("@hono/bun");
    if (runtime === "deno") return import("@hono/deno");
    return import("@hono/node-server");
}

const { upgradeWebSocket, websocket } = await upgradeHelper();
const app = resty({
    controllers: { todos: Todos },
    websocket: upgradeWebSocket as never,
    mcp: { name: "smoke", version: "1.0.0" },
    errorFormat: "problem",
});

async function listen(): Promise<{ port: number; close: () => Promise<void> }> {
    if (runtime === "bun") {
        const server = Bun!.serve({ port: 0, fetch: app.fetch, websocket });
        return { port: server.port, close: async () => server.stop(true) };
    }
    if (runtime === "deno") {
        const server = Deno!.serve({ port: 0, onListen() {} }, app.fetch);
        return { port: server.addr.port, close: () => server.shutdown() };
    }
    const { serve } = await import("@hono/node-server");
    const { WebSocketServer } = await import("ws");
    const wss = new WebSocketServer({ noServer: true });
    return new Promise((resolve) => {
        const server = serve({ fetch: app.fetch, port: 0, websocket: { server: wss } }, (info) =>
            resolve({ port: info.port, close: () => new Promise((r) => server.close(() => r())) }),
        );
    });
}

const failures: string[] = [];
async function check(name: string, fn: () => Promise<void>) {
    try {
        await fn();
        console.log(`ok   ${name}`);
    } catch (error) {
        failures.push(name);
        console.error(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
}
function equal(actual: unknown, expected: unknown) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error(`expected ${e}, got ${a}`);
}

await app.ready?.();
const server = await listen();
const base = `http://127.0.0.1:${server.port}`;
const key = { "x-api-key": "secret" };
console.log(`resty v3 smoke test on ${runtime} at ${base}`);

await check("GET with a guard", async () => {
    equal((await fetch(`${base}/todos`)).status, 401);
    equal(await (await fetch(`${base}/todos`, { headers: key })).json(), [{ id: 1, title: "ship v3" }]);
});

await check("POST validation and problem details", async () => {
    const post = (body: string) => fetch(`${base}/todos`, { method: "POST", body, headers: { ...key, "content-type": "application/json" } });
    const ok = await post(JSON.stringify({ title: "a" }));
    equal([ok.status, await ok.json()], [201, { id: 2, title: "a" }]);
    const bad = await post(JSON.stringify({ title: "" }));
    equal([bad.status, bad.headers.get("content-type")], [400, "application/problem+json"]);
    equal((await post(JSON.stringify({ title: "x".repeat(2_000_000) }))).status, 413);
});

await check("server-sent events", async () => {
    const text = await (await fetch(`${base}/todos/events`, { headers: key })).text();
    if (!text.includes('data: {"n":1}') || !text.includes('data: {"n":2}')) throw new Error(text);
});

await check("MCP tools/list", async () => {
    const res = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: {
            ...key,
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "mcp-protocol-version": "2026-07-28",
            "mcp-method": "tools/list",
        },
        body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/list",
            params: {
                _meta: {
                    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
                    "io.modelcontextprotocol/clientInfo": { name: "smoke", version: "1" },
                    "io.modelcontextprotocol/clientCapabilities": {},
                },
            },
        }),
    });
    const body = (await res.json()) as { result?: { tools: { name: string }[] } };
    if (!body.result?.tools.some((t) => t.name.includes("create"))) throw new Error(JSON.stringify(body));
});

await check("typed client", async () => {
    const client = createClient<typeof app>({ baseUrl: base, manifest: app.manifest(), headers: key });
    equal(await client.todos.create({ body: { title: "typed" } }), { id: 2, title: "typed" });
});

await check("WebSocket", async () => {
    // Browsers can't set headers on a WebSocket, but Node's ws, Bun and Deno can, so the guard's key goes in a header.
    const url = `${base.replace("http", "ws")}/todos/rooms/lobby`;
    const ws: WebSocket =
        runtime === "node"
            ? (new (await import("ws")).WebSocket(url, { headers: key }) as unknown as WebSocket)
            : new (WebSocket as unknown as new (u: string, o: unknown) => WebSocket)(url, { headers: key });
    const reply = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("timed out")), 5000);
        ws.addEventListener("open", () => ws.send(JSON.stringify({ text: "hi" })));
        ws.addEventListener("message", (e) => {
            clearTimeout(timer);
            resolve(String((e as MessageEvent).data));
        });
        ws.addEventListener("error", () => reject(new Error("socket error")));
    });
    ws.close();
    equal(JSON.parse(reply), { echo: "lobby:hi" });
});

await server.close();
await app.close?.();
if (failures.length > 0) {
    console.error(`${failures.length} check(s) failed on ${runtime}`);
    if (runtime === "deno") Deno!.exit(1);
    process.exit(1);
}
console.log(`all checks passed on ${runtime}`);
if (runtime === "deno") Deno!.exit(0);
process.exit(0);
