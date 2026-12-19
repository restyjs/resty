# Resty v3 roadmap

Goal: the most pleasant way to write a typed HTTP API in TypeScript today. That means Nest-style controllers
built on web standards, the same schemas driving validation, types, docs, a client, and the tools AI agents call.

Each item ships as its own small, mergeable PR with tests. Done items link to their PR.

## Foundations (done)

- [x] Standard TC39 decorators, no `reflect-metadata` ([#472](https://github.com/restyjs/resty/pull/472))
- [x] Web-standard core on Hono: Node, Bun, Deno, edge (#472)
- [x] Validation via Standard Schema: Zod, Valibot, ArkType, ... (#472)
- [x] `inject()` DI with test overrides (#472)
- [x] OpenAPI 3.1 from route schemas (#472)
- [x] Typed client from controllers, no codegen for types ([#473](https://github.com/restyjs/resty/pull/473))

## Next

1. **Zero-config schemas and docs.** Read JSON Schema straight from schemas that implement
   [Standard JSON Schema](https://github.com/standard-schema/standard-schema) (Zod 4 does), so OpenAPI needs no
   converter. Serve an interactive API reference page.
2. **Lifecycle and request scope.** `onInit`/`onDestroy` hooks, graceful shutdown, and request-scoped values
   (current user, request id) that services can read without threading them through.
3. **Streaming.** Server-sent events and streamed responses from handlers (`async *` generators), for
   AI chat and realtime UIs.
4. **MCP.** Expose chosen routes as [Model Context Protocol](https://modelcontextprotocol.io) tools over
   Streamable HTTP, reusing route schemas as tool input schemas, so AI agents can call the API with no
   second server.
5. **Benchmarks.** Requests/sec and latency against v2 (Express), plain Hono, Fastify and NestJS, in CI.
6. **Ecosystem ports.** Auth (JWT/bearer), rate limiting, caching, CORS and security headers as documented
   recipes on Hono middleware, plus Prisma/Drizzle examples.
7. **Testing kit.** `testApp()` helpers: typed client against `app.fetch`, provider overrides, fake clock.
8. **Migration guide from v2** and a `create-resty` starter.
9. **Release.** Promote `@restyjs/v3` to `@restyjs/core@3` on npm under a `next` tag. This needs Satish's
   go-ahead, because publishing can't be undone.

## Ideas to evaluate

- OpenTelemetry tracing middleware with route names as span names.
- Typed WebSockets.
- Contract-first mode: generate controller stubs from an OpenAPI document.
