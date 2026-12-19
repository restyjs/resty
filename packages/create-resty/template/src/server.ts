import { serve } from "@hono/node-server";
import { app } from "./app";

// On Bun: `export default { fetch: app.fetch }`. On Deno: `Deno.serve(app.fetch)`.
await app.init();
const port = Number(process.env.PORT ?? 3000);
const server = serve({ fetch: app.fetch, port }, () => {
    console.log(`API on http://localhost:${port}, docs at http://localhost:${port}/docs`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, async () => {
        await app.close();
        server.close(() => process.exit(0));
    });
}
