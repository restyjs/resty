import { serve } from "@hono/node-server";
import { app } from "./app";

// On Bun: `export default { fetch: app.fetch }`. On Deno: `Deno.serve(app.fetch)`.
const port = Number(process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port }, () => {
    console.log(`Todos API on http://localhost:${port} (OpenAPI at /openapi.json)`);
});
