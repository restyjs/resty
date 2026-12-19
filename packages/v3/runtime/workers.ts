/**
 * Runs a resty app inside workerd, the Cloudflare Workers runtime, via Miniflare:
 * decorators bundled by esbuild, the `nodejs_compat` flag for AsyncLocalStorage,
 * bindings as c.env, validation, limits, SSE, MCP, request scope, WebSockets and the typed client.
 *
 *   tsx runtime/workers.ts   (after `pnpm build`)
 */
import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { fileURLToPath } from "node:url";
import { createClient } from "../dist/client.js";
import type { app as App } from "./worker.js";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const bundle = await build({
    entryPoints: [here("./worker.ts")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2022", // compiles the TC39 decorators
    conditions: ["workerd", "worker", "browser", "import"],
    mainFields: ["module", "main"],
    external: ["node:*", "cloudflare:*"],
});

const mf = new Miniflare({
    modules: true,
    script: bundle.outputFiles[0]!.text,
    compatibilityDate: "2025-09-01",
    compatibilityFlags: ["nodejs_compat"],
    bindings: { GREETING: "hello from a binding" },
});
const base = "http://worker.test";
const call = (path: string, init?: RequestInit) => mf.dispatchFetch(`${base}${path}`, init as never) as unknown as Promise<Response>;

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
const key = { "x-api-key": "secret" };
console.log("resty v3 smoke test on Cloudflare Workers (workerd via Miniflare)");

await check("GET with a guard", async () => {
    equal((await call("/todos")).status, 401);
    equal(await (await call("/todos", { headers: key })).json(), [{ id: 1, title: "ship v3" }]);
});

await check("POST validation, problem details and the body limit", async () => {
    const post = (body: string) => call("/todos", { method: "POST", body, headers: { ...key, "content-type": "application/json" } });
    const ok = await post(JSON.stringify({ title: "a" }));
    equal([ok.status, await ok.json()], [201, { id: 2, title: "a" }]);
    const bad = await post(JSON.stringify({ title: "" }));
    equal([bad.status, bad.headers.get("content-type")], [400, "application/problem+json"]);
    await bad.arrayBuffer();
    const big = await post(JSON.stringify({ title: "x".repeat(2_000_000) }));
    equal(big.status, 413);
    await big.arrayBuffer();
});

await check("bindings reach handlers as c.env", async () => {
    equal(await (await call("/todos/env", { headers: key })).json(), { greeting: "hello from a binding" });
});

await check("request scope (AsyncLocalStorage under nodejs_compat)", async () => {
    const res = await call("/todos/greeting", { headers: { ...key, "x-request-id": "req-42" } });
    equal([await res.text(), res.headers.get("x-request-id")], ["hi worker (req-42)", "req-42"]);
});

await check("server-sent events", async () => {
    const text = await (await call("/todos/events", { headers: key })).text();
    if (!text.includes('data: {"n":1}') || !text.includes('data: {"n":2}')) throw new Error(text);
});

await check("MCP tools/list", async () => {
    const res = await call("/mcp", {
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
    const manifest = await (await import("./worker.js")).app.manifest();
    const client = createClient<typeof App>({
        baseUrl: base,
        manifest,
        headers: key,
        // Miniflare's dispatchFetch stands in for the network.
        fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
            const request = new Request(input, init);
            const body = request.body ? await request.arrayBuffer() : undefined;
            return mf.dispatchFetch(request.url, { method: request.method, headers: [...request.headers], body } as never);
        }) as typeof fetch,
    });
    equal(await client.todos.create({ body: { title: "typed" } }), { id: 2, title: "typed" });
});

await check("WebSocket", async () => {
    const res = (await call("/todos/rooms/lobby", { headers: { ...key, upgrade: "websocket" } })) as unknown as {
        status: number;
        webSocket: { accept(): void; send(d: string): void; close(): void; addEventListener(t: string, f: (e: { data: unknown }) => void): void } | null;
    };
    equal(res.status, 101);
    const ws = res.webSocket!;
    ws.accept();
    const reply = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("timed out")), 5000);
        ws.addEventListener("message", (e) => {
            clearTimeout(timer);
            resolve(String(e.data));
        });
        ws.send(JSON.stringify({ text: "hi" }));
    });
    ws.close();
    equal(JSON.parse(reply), { echo: "lobby:hi" });
});

await mf.dispose();
if (failures.length > 0) {
    console.error(`${failures.length} check(s) failed on Cloudflare Workers`);
    process.exit(1);
}
console.log("all checks passed on Cloudflare Workers");
