import { serve } from "@hono/node-server";
import { app } from "./app";

// On Bun: `export default { fetch: app.fetch }`. On Deno: `Deno.serve(app.fetch)`.
await app.init(); // fail fast if a service can't start
const port = Number(process.env.PORT ?? 3000);
const server = serve({ fetch: app.fetch, port }, () => {
    console.log(`Todos API on http://localhost:${port} (docs at /docs)`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, async () => {
        await app.close(); // runs onDestroy hooks; new requests get 503
        server.close(() => process.exit(0));
    });
}
