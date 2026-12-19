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
- [x] Lifecycle hooks, graceful shutdown, request-scoped values and request ids ([#475](https://github.com/restyjs/resty/pull/475))
- [x] Server-sent events from `async *` handlers, with a typed streaming client ([#476](https://github.com/restyjs/resty/pull/476))
- [x] MCP endpoint exposing routes as AI agent tools (2026-07-28 stateless plus legacy clients) ([#477](https://github.com/restyjs/resty/pull/477))
- [x] Benchmarks against v2, Hono, Fastify, Express and NestJS, plus the speed-ups they found ([#478](https://github.com/restyjs/resty/pull/478))
- [x] Auth guards (`bearer`, `apiKey`), rate limiting with IETF RateLimit headers, OpenAPI security docs,
      and recipes for CORS, security headers, caching and databases ([#479](https://github.com/restyjs/resty/pull/479))
- [x] Testing kit: `testApp()` with a typed in-memory client, provider overrides and `await using` ([#480](https://github.com/restyjs/resty/pull/480))
- [x] [Migration guide](./MIGRATION.md) from v2, including running v3 inside an existing Express app ([#481](https://github.com/restyjs/resty/pull/481))
- [x] Project starter (`npm create @restyjs`): a notes API with auth, docs, MCP and typed-client tests ([#482](https://github.com/restyjs/resty/pull/482))
- [x] OpenTelemetry tracing: `otel()` server spans named by route, with W3C trace context ([#483](https://github.com/restyjs/resty/pull/483))
- [x] Benchmarks in CI on Node 22 and 24, failing on regressions relative to Hono ([#484](https://github.com/restyjs/resty/pull/484))
- [x] MCP: streaming routes as tools with progress notifications, cacheable `tools/list`, `_meta` trace context ([#485](https://github.com/restyjs/resty/pull/485))
- [x] Typed WebSockets: `@Ws()` routes with validated messages both ways and a typed client socket ([#486](https://github.com/restyjs/resty/pull/486))

## Production grade (in progress)

Goal: nothing in v3 should be a prototype shortcut. Each item is its own PR.

- [x] Limits: 1 MiB default body cap per app and route, MCP body cap, SRI-pinned docs script ([#487](https://github.com/restyjs/resty/pull/487))
- [x] Dependency alerts fixed or documented in SECURITY.md ([#488](https://github.com/restyjs/resty/pull/488))
- [x] Security review of the v3 code ([#490](https://github.com/restyjs/resty/pull/490)): rate-limit IP spoofing, MCP DNS rebinding, WebSocket origin check, client dot segments
- [x] Error format: RFC 9457 problem details as an option, one shape across validation, guards, limits and streams ([#489](https://github.com/restyjs/resty/pull/489))
- [x] Public API audit: [API.md](./API.md) with stable and experimental exports, a versioning policy, an export snapshot test, Node 22+
- [x] Runtime smoke test on Node, Bun and Deno ([#491](https://github.com/restyjs/resty/pull/491))
- [x] A real-world example: [examples/v3-bookmarks](../../examples/v3-bookmarks) with Postgres (Drizzle, PGlite in tests), JWT login, per-user data, Docker and a CI deploy check. It led to `inject()` working inside guards and middleware during a request

## Road to 3.0.0

- [x] Release candidates on the `next` tag: 3.0.0-rc.1 and rc.2 (v2 plugin ports: cache, JWT, passwords, `loadEnv`)
- [x] Release by npm trusted publishing with provenance ([#495](https://github.com/restyjs/resty/pull/495))
- [x] API review before the freeze: renames, `hono` as a peer, `app.openapi()` defaults ([#505](https://github.com/restyjs/resty/pull/505))
- [x] Cloudflare Workers smoke test in workerd ([#506](https://github.com/restyjs/resty/pull/506))
- [x] Security policy for 3.x ([#507](https://github.com/restyjs/resty/pull/507))
- [x] 3.0.0-rc.3, verified from npm
- [x] Docs lead with v3 (root README, package status lines) ([#508](https://github.com/restyjs/resty/pull/508))
- [x] 3.0.0 on `latest`; v2 stays installable as `@restyjs/core@2`, and the v2-only plugin packages are deprecated

## Ideas to evaluate

- Make request scope cheaper on Node 22, or turn it on automatically only when it is used.
- MCP: `subscriptions/listen`, resources and prompts, the MRTR `input_required` pattern for confirmations.
- Contract-first mode: generate controller stubs from an OpenAPI document.
