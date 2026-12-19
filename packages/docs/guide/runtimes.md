# Runtimes and deployment

`app.fetch` is a standard `(Request) => Response` handler, so a Resty app runs wherever fetch handlers do.

| Runtime | Supported | Tested in CI |
| --- | --- | --- |
| Node.js | 22 and 24 | build, tests, benchmarks, smoke test |
| Bun | latest 1.x | smoke test |
| Deno | 2.x | smoke test |
| Cloudflare Workers and other fetch runtimes | current | not yet |

Every pull request runs a smoke test on Node 22, Node 24, Bun and Deno against a real server: decorators
compiled by each runtime, guards, validation, body limits, SSE, MCP, WebSockets and the typed client.

## Starting a server

::: code-group

```ts [Node]
import { serve } from "@hono/node-server";

await app.init();
const server = serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000) });

process.once("SIGTERM", async () => {
    await app.close();
    server.close(() => process.exit(0));
});
```

```ts [Bun]
await app.init();
Bun.serve({ port: 3000, fetch: app.fetch });
```

```ts [Deno]
await app.init();
Deno.serve({ port: 3000 }, app.fetch);
```

```ts [Cloudflare Workers]
// wrangler.toml: compatibility_flags = ["nodejs_compat"] for request scope
export default { fetch: app.fetch };
```

:::

The runtime's extra arguments (Node's connection info, Workers' `env` and execution context) reach middleware as
`c.env` and `c.executionCtx`.

## TypeScript and decorators

Node can strip TypeScript types but can't compile decorators, so either run sources with
[tsx](https://tsx.is) or build first with `tsc`, tsup or esbuild. Bun and Deno compile standard decorators
themselves.

```json
{
    "scripts": {
        "dev": "tsx watch src/server.ts",
        "build": "tsc -p tsconfig.build.json",
        "start": "node dist/server.js"
    }
}
```

`swc` needs `jsc.transform.decoratorVersion: "2022-03"`.

## Containers

The [bookmarks example](/examples/bookmarks) has a production Dockerfile: a multi-stage build that runs as the
`node` user, applies migrations before accepting traffic, reports readiness on `/ready` and drains requests on
SIGTERM. It works on Fly.io, Railway, Render, Cloud Run and Kubernetes.

Checklist for any platform:

- Call `await app.init()` before listening, so bad config fails the deploy.
- Wire `SIGTERM` to `app.close()`.
- Add a liveness route (`/health`) and a readiness route that checks the database (`/ready`).
- Behind a load balancer, set `trustProxy` on `rateLimit()`.
- Set `NODE_ENV=production` and keep secrets in the platform's secret store.

## Running inside an existing server

An app is a fetch handler, so it can mount inside Express, Fastify or any Node server:

```ts
import { getRequestListener } from "@hono/node-server";

expressApp.use("/v3", getRequestListener(app.fetch)); // before express.json()
```

The [migration guide](/guide/migration#moving-gradually) uses this to port a v2 app one controller at a time.
