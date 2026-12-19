# Changelog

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
