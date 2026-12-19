# Changelog

## 3.0.0

Resty.js 3.0 is stable and on npm's `latest` tag: `npm install @restyjs/core hono zod`, or `npm create @restyjs my-api`.
Nothing changed in the code since 3.0.0-rc.3. The [stable APIs](./API.md) now follow semantic versioning; the
experimental ones are marked and listed there. Version 2 stays installable as `@restyjs/core@2` and gets security
fixes only. To move a v2 app, see [MIGRATION.md](./MIGRATION.md).

What 3.0 is, across the release candidates:

- Controllers with standard TC39 decorators, no `reflect-metadata`, and `inject()` dependency injection with
  lifecycle hooks, request-scoped values and test overrides.
- Built on Hono 5. Node 22 and 24, Bun, Deno and Cloudflare Workers run the same smoke test in CI.
- One Standard Schema (Zod, Valibot, ArkType) per route validates the request, types the handler, and generates
  OpenAPI 3.1, an API reference page, a typed client and MCP tools for AI agents.
- Production pieces built in: bearer, API key and JWT guards, rate limiting, body limits, RFC 9457 errors,
  password hashing, `loadEnv()`, SSE, WebSockets, OpenTelemetry tracing, caching and graceful shutdown.
- A testing kit, a project starter, and a real-world example with Postgres, JWT login and Docker.
- Published with npm provenance from GitHub Actions.

## 3.0.0-rc.3

The last release candidate before 3.0.0: an API review before the freeze, and Cloudflare Workers in CI.

- **Breaking:** `MemoryStore` (the rate limiter's in-memory store) is renamed `MemoryRateLimitStore`, so it can't
  be confused with the cache stores.
- **Breaking for installs:** `hono` is now a peer dependency (`^5`), as API.md always said, so your app and resty
  share one copy of Hono and its types. Add `hono` to your dependencies if it isn't there already (the starter and
  the guides already include it).
- `app.openapi()` takes its options from `resty({ openapi })` by default; options passed to it override them.
- Cloudflare Workers is tested in CI: the same checks as Node, Bun and Deno run in workerd through Miniflare.
  This found that the build stripped the `node:` prefix from `node:async_hooks`, which bundlers for Workers need
  to recognise a built-in; the published files now keep it.
- `jwt()`, `loadEnv()` and `@restyjs/core/password` are now stable APIs. `cache()` and `Cache` stay experimental for 3.0.

## 3.0.0-rc.2

Every v2 plugin now has a v3 replacement inside `@restyjs/core`; see the plugin table in [MIGRATION.md](./MIGRATION.md#5-plugins).

- `cache()` response caching middleware, a `Cache` service with `wrap()`, and `MemoryCache` (LRU) and
  `RedisCache` stores, replacing v2's `@restyjs/cache` (experimental).
- `jwt()` guard with `sign()`, for shared secrets, key pairs and JWKS (replaces `@restyjs/jwt`).
- `@restyjs/core/password`: scrypt `hashPassword`, `verifyPassword` and `needsRehash` (replaces `@restyjs/argon2`).
- `loadEnv(schema)` checks environment variables and `.env` with any Standard Schema (replaces `@restyjs/config`).
- The bookmarks example uses all three.
- MIGRATION.md maps every v2 plugin to its v3 replacement, with Prisma, TypeORM and Drizzle recipes.

## 3.0.0-rc.1

The first release of Resty.js v3, published as `@restyjs/core@next`. Version 2 stays on `latest`.
A complete rewrite on web standards; see [MIGRATION.md](./MIGRATION.md) to move a v2 app.

- Controllers with standard TC39 decorators, no `reflect-metadata`; `inject()` dependency injection with
  lifecycle hooks and request-scoped values.
- Built on Hono 5: runs on Node 22+, Bun, Deno and fetch-based edge runtimes (smoke-tested in CI).
- Validation with any Standard Schema library; OpenAPI 3.1 and an API reference page generated from the same schemas.
- Typed client (`@restyjs/core/client`) and testing kit (`@restyjs/core/testing`).
- Server-sent events from `async *` handlers; typed WebSockets with `@Ws()` (experimental).
- MCP endpoint that exposes routes as tools for AI agents (experimental).
- `bearer()` and `apiKey()` guards, `rateLimit()` with IETF RateLimit headers, OpenTelemetry tracing (experimental).
- Secure defaults: 1 MiB body limit, RFC 9457 problem details (`errorFormat: "problem"`), DNS-rebinding and
  cross-site WebSocket protection, no internals in 500 responses. See SECURITY.md.

New projects: `npm create @restyjs@next my-api`.
