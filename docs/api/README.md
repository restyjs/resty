# API overview and stability

This is everything `@restyjs/core` (v3) lets you import, and what each stability level promises. A test checks
the list of runtime exports, so nothing joins or leaves the API by accident.

| Entry point | Reference |
| --- | --- |
| `@restyjs/core` | [resty() and the app](app.md), [decorators and routes](routes.md), [DI](di.md), [errors](errors.md), [guards and rate limits](auth.md), [caching](cache.md), [streaming and request scope](streaming.md) |
| `@restyjs/core/client` | [Typed client](client.md) |
| `@restyjs/core/testing` | [Testing](testing.md) |
| `@restyjs/core/otel` | [Tracing](otel.md) |
| `@restyjs/core/password` | [Passwords](password.md) |

## Versioning policy

v3 follows [Semantic Versioning](https://semver.org) from its first stable release.

- **Stable** APIs change in a breaking way only in a major release. Before something is removed, it is
  marked `@deprecated` in its JSDoc for at least one minor release, with the replacement named.
- **Experimental** APIs carry `@experimental` in their JSDoc. They may change in a minor release when
  the standard under them moves (MCP, WebSockets in OpenAPI tooling, OpenTelemetry conventions).
  The changelog calls out every such change.
- **Wire formats are part of the API**: error bodies in both `errorFormat`s, `app.manifest()` JSON, SSE
  event shapes, and response headers resty sets (`X-Request-Id`, `RateLimit`). New fields can appear in
  a minor release; removed or renamed fields wait for a major.
- **Security fixes** may change behaviour in a patch release when the old behaviour is the vulnerability,
  for example reading `X-Forwarded-For` from the right instead of the left. The release notes say so.
- **Pre-releases** (`next`, `-rc`) may break anything between versions.

### Supported runtimes

| Runtime | Supported versions | Tested in CI |
| --- | --- | --- |
| Node.js | 22 and 24 (active and maintenance LTS) | build, benchmarks, smoke test |
| Bun | latest 1.x | smoke test |
| Deno | 2.x | smoke test |
| Cloudflare Workers | current, with `nodejs_compat` | smoke test in workerd |
| Other fetch runtimes | current | not yet |

Dropping a Node version happens only in a major release, and only after it reaches end of life.
`hono` ^5 is a peer of the package; a new Hono major is a new resty major.

## Stable

### `@restyjs/core`

| Export | What it is |
| --- | --- |
| `resty(options)` | Creates the app. Options: `controllers`, `providers`, `middleware`, `openapi`, `requestId`, `requestScope`, `bodyLimit`, `errorFormat`, `onError`; `mcp` and `websocket` are experimental |
| `RestyApp`, `RestyOptions` | Types of the app and its options |
| `Controller`, `Get`, `Post`, `Put`, `Patch`, `Delete`, `Head`, `Options`, `Use` | Decorators |
| `Ctx`, `RouteContext`, `RouteOptions`, `RouteSchemas`, `HttpMethod` | Handler context and route option types |
| `inject`, `Container`, `InjectionToken`, `Provider`, `Token`, `Constructor`, `OnInit`, `OnDestroy` | Dependency injection |
| `HttpError`, `ValidationError`, `BadRequest`, `Unauthorized`, `Forbidden`, `NotFound`, `Conflict` | Errors that become responses |
| `ValidationIssue`, `RequestPart`, `ErrorFormat`, `errorBody`, `errorResponse` | Error shapes, for custom middleware that answers like resty does |
| `bearer`, `apiKey`, `Guard`, `BearerOptions`, `ApiKeyOptions`, `Verify`, `HasContext` | Auth guards |
| `rateLimit`, `clientIp`, `MemoryRateLimitStore`, `RateLimitOptions`, `RateLimitStore` | Rate limiting |
| `jwt`, `JwtGuard`, `JwtOptions`, `JwtSecretOptions`, `JwtKeyPairOptions`, `JwtJwksOptions`, `JwtClaims`, `JwtKey` | JWT guard and signing |
| `loadEnv`, `EnvError`, `LoadEnvOptions` | Configuration from the environment |
| `sse`, `SseEvent`, `SseOptions`, `sseResponse` | Server-sent events |
| `RequestValue`, `currentContext`, `requestId` | Request scope |
| `toJSONSchema`, `JSONSchema`, `JSONSchemaConverter`, `OpenAPIOptions`, `StandardSchemaV1` | Schemas and docs options |

### `@restyjs/core/client`

`createClient`, `ClientError`, `Client`, `ClientOptions`, `ControllerClient`, `RouteInput`, `Jsonified`.

### `@restyjs/core/testing`

`testApp`, `TestApp`, `TestAppOptions`.

### `@restyjs/core/password`

`hashPassword`, `verifyPassword`, `needsRehash`, `PasswordOptions`. The hash string format is part of the API:
hashes made by any 3.x release verify in every later one.

## Experimental

| Export | Why it may change |
| --- | --- |
| `resty({ mcp })`, `McpOptions`, `McpToolOptions`, route option `mcp`, `MCP_MODERN_VERSIONS`, `MCP_LEGACY_VERSIONS` | MCP releases a new protocol version every few months |
| `Ws`, `WsCtx`, `WsOptions`, `WsHandlers`, `WsSocket`, `resty({ websocket })`, client `ClientSocket` | Young API; may gain AsyncAPI docs and backpressure |
| `otel` (`@restyjs/core/otel`), `OtelOptions` | Follows OpenTelemetry's HTTP semantic conventions |
| `cache`, `Cache`, `MemoryCache`, `RedisCache`, `CacheStore`, `CacheOptions`, `ResponseCache`, `ResponseCacheOptions`, `RedisLike` | New in 3.0; key and store options may change with feedback |
| `documented`, `MiddlewareDocs`, `SecurityScheme` | May merge into a broader middleware metadata API |
| `buildOpenAPI`, `ResolvedRoute`, `app.routes` | Exposes internals; `app.openapi()` is the stable way to get the document |

## Internal

Anything not listed here, including files under `dist/` other than the five entry points, can change in any release.
