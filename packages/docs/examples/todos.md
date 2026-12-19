# Todos

[`examples/v3-todos`](https://github.com/restyjs/resty/tree/master/examples/v3-todos) is a small CRUD API that
uses most of Resty in one place:

- standard decorators and `inject()` for the store;
- Zod schemas that validate requests, type the handlers and feed the OpenAPI document;
- stock Hono middleware (`logger`, `cors`), the `bearer()` guard and `rateLimit()`;
- an MCP endpoint at `/mcp`;
- tests with `testApp()`, and a typed client script that calls the running server.

## Run it

```sh
git clone https://github.com/restyjs/resty && cd resty
pnpm install
pnpm --filter @restyjs/v3 build
pnpm --filter v3-todos-example start
```

```sh
curl -X POST localhost:3000/todos -H 'authorization: Bearer dev-token' \
  -H 'content-type: application/json' -d '{"title":"try resty v3"}'
curl 'localhost:3000/todos?done=false'
curl localhost:3000/openapi.json   # reference UI at http://localhost:3000/docs
```

## Typed client

With the server running:

```sh
pnpm --filter v3-todos-example manifest      # regenerate manifest.gen.json after changing routes
pnpm --filter v3-todos-example client-demo   # runs src/client-demo.ts
```

`src/client-demo.ts` imports only the app's type and the generated manifest. See [Typed client](/guide/client).

::: info
Inside the repository, v3 is the workspace package `@restyjs/v3`. It is published to npm as `@restyjs/core`.
:::
