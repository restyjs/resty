import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { loadEnv } from "./env";

const env = loadEnv();
const app = createApp(env);

// Opens and migrates the database before accepting traffic, so a bad DATABASE_URL fails the deploy.
await app.init();

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
    console.log(`bookmarks API on http://localhost:${info.port} (docs at /docs)`);
});

// Graceful shutdown: stop accepting connections, let in-flight requests finish (new ones get 503),
// then close the database. Orchestrators send SIGTERM; Ctrl+C sends SIGINT.
let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => {
        if (stopping) return;
        stopping = true;
        console.log(`${signal} received, shutting down`);
        const force = setTimeout(() => process.exit(1), 10_000).unref();
        server.close(async () => {
            await app.close();
            clearTimeout(force);
            process.exit(0);
        });
    });
}
