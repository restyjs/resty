// A frontend or another service would do this. Only types come from the server
// code; the runtime client is the small `@restyjs/v3/client` entry.
import { ClientError, createClient } from "@restyjs/v3/client";
import type { app } from "./app";
import manifest from "./manifest.gen.json";

const api = createClient<typeof app>({
    baseUrl: process.env.API_URL ?? "http://localhost:3000",
    manifest,
    headers: { authorization: `Bearer ${process.env.API_TOKEN ?? "dev-token"}` },
});

// Watch changes in the background: a typed async iterable over server-sent events.
const feed = await api.todos.changes();
void (async () => {
    for await (const change of feed) console.log("change:", change.type, change.todo.title);
})();

const todo = await api.todos.create({ body: { title: "try the typed client" } });
console.log("created", todo); // { id: number; title: string; done: boolean }

const open = await api.todos.list({ query: { done: "false" } });
console.log("open todos", open.length);

await api.todos.update({ params: { id: todo.id }, body: { done: true } });

try {
    await api.todos.get({ params: { id: 9999 } });
} catch (error) {
    if (error instanceof ClientError) console.log("expected error:", error.status, error.body);
    else throw error;
}

await new Promise((r) => setTimeout(r, 100));
await feed.return?.(undefined);
