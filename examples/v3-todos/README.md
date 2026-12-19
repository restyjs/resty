# v3 todos example

A small CRUD API on the resty v3 prototype: standard decorators, `inject()` for
dependencies, Zod schemas that type the handlers and feed the OpenAPI document,
stock Hono middleware (`logger`, `cors`), resty's `bearer()` guard and `rateLimit()`, tests with `testApp()` (`pnpm test`), a typed client, and an MCP endpoint (`/mcp`) that
AI agents can use.

```bash
pnpm --filter @restyjs/v3 build
pnpm --filter v3-todos-example start

curl -X POST localhost:3000/todos -H 'authorization: Bearer dev-token' \
  -H 'content-type: application/json' -d '{"title":"try resty v3"}'
curl localhost:3000/todos?done=false
curl localhost:3000/openapi.json   # API reference UI at http://localhost:3000/docs

# typed client (src/client-demo.ts), with the server running
pnpm --filter v3-todos-example manifest     # after changing routes
pnpm --filter v3-todos-example client-demo
```
