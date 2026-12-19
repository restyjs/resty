# Examples

| Example | What it shows |
| --- | --- |
| [Starter: notes API](starter.md) | What `npm create @restyjs@next` gives you: a guarded CRUD API with docs, MCP tools and tests |
| [Todos](todos.md) | Every feature in one small app: validation, DI, guards, rate limits, OpenAPI, MCP and a typed client script |
| [Bookmarks](bookmarks.md) | A production-shaped service: Postgres with Drizzle, password login and JWTs, per-user data, Docker, health checks |

All examples live in the [`examples/`](https://github.com/restyjs/resty/tree/master/examples) folder of the
repository and run in CI.

## Recipes in the guides

- [CORS, security headers, timeouts and caching](../middleware.md#recipes)
- [JWT auth](../auth.md#jwts) and [Redis-backed rate limits](../auth.md#sharing-limits-across-instances)
- [Database connections with lifecycle hooks](../dependency-injection.md#lifecycle-hooks)
- [AI token streaming](../streaming.md)
- [Chat rooms over WebSockets](../websockets.md)
- [Exposing routes to Claude and other agents](../mcp.md)
