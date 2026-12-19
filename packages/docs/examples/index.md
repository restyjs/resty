# Examples

| Example | What it shows |
| --- | --- |
| [Starter: notes API](/examples/starter) | What `npm create @restyjs@next` gives you: a guarded CRUD API with docs, MCP tools and tests |
| [Todos](/examples/todos) | Every feature in one small app: validation, DI, guards, rate limits, OpenAPI, MCP and a typed client script |
| [Bookmarks](/examples/bookmarks) | A production-shaped service: Postgres with Drizzle, password login and JWTs, per-user data, Docker, health checks |

All examples live in the [`examples/`](https://github.com/restyjs/resty/tree/master/examples) folder of the
repository and run in CI.

## Recipes in the guides

- [CORS, security headers, timeouts and caching](/guide/middleware#recipes)
- [JWT auth](/guide/auth#jwts) and [Redis-backed rate limits](/guide/auth#sharing-limits-across-instances)
- [Database connections with lifecycle hooks](/guide/dependency-injection#lifecycle-hooks)
- [AI token streaming](/guide/streaming)
- [Chat rooms over WebSockets](/guide/websockets)
- [Exposing routes to Claude and other agents](/guide/mcp)
