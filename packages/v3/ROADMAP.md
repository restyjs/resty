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
- [x] Zero-config JSON Schema (Standard JSON Schema) and an API reference page ([#474](https://github.com/restyjs/resty/pull/474))
- [x] Lifecycle hooks, graceful shutdown, request-scoped values and request ids

## Next

1. **Streaming.** Server-sent events and streamed responses from handlers (`async *` generators), for
   AI chat and realtime UIs.
2. **MCP.** Expose chosen routes as [Model Context Protocol](https://modelcontextprotocol.io) tools over
   Streamable HTTP, reusing route schemas as tool input schemas, so AI agents can call the API with no
   second server.
3. **Benchmarks.** Requests/sec and latency against v2 (Express), plain Hono, Fastify and NestJS, in CI.
4. **Ecosystem ports.** Auth (JWT/bearer), rate limiting, caching, CORS and security headers as documented
   recipes on Hono middleware, plus Prisma/Drizzle examples.
5. **Testing kit.** `testApp()` helpers: typed client against `app.fetch`, provider overrides, fake clock.
6. **Migration guide from v2** and a `create-resty` starter.
7. **Release.** Promote `@restyjs/v3` to `@restyjs/core@3` on npm under a `next` tag. This needs Satish's
   go-ahead, because publishing can't be undone.

## Ideas to evaluate

- OpenTelemetry tracing middleware with route names as span names.
- Typed WebSockets.
- Contract-first mode: generate controller stubs from an OpenAPI document.
