# resty() and the app

```ts
import { resty } from "@restyjs/core";

const app = resty(options);
```

## `RestyOptions`

| Option | Type | Default | |
| --- | --- | --- | --- |
| `controllers` | `Record<string, Class>` or `Class[]` | required | Use a record for the typed client; the keys name the controllers |
| `providers` | `Provider[]` | `[]` | Values, factories or classes that replace injected tokens. See [DI](di.md) |
| `middleware` | `MiddlewareHandler[]` | `[]` | Hono middleware that runs before every route |
| `openapi` | `OpenAPIOptions & { path?, docs?, docsScript? }` | off | Serves `/openapi.json` and `/docs`. See below |
| `errorFormat` | `"json"` or `"problem"` | `"json"` | Shape of every error response. See [Errors](errors.md) |
| `onError` | `(error, c) => void` | none | Called with every error that is not an `HttpError`, before the 500 |
| `bodyLimit` | `number` or `false` | 1 MiB | Largest request body in bytes; larger bodies get 413 |
| `requestId` | `false` or `{ headerName? }` | `X-Request-Id` | Request id header, echoed in responses |
| `requestScope` | `boolean` | `true` | Track each request in `AsyncLocalStorage` for `RequestValue`, `requestId()` and `auth.user()` without a ctx |
| `mcp` | `McpOptions` | off | **Experimental.** Serves an MCP endpoint. See [MCP](../mcp.md#options) |
| `websocket` | `UpgradeWebSocket` | none | **Experimental.** Your runtime's `upgradeWebSocket`, needed for `@Ws()` routes |

### `openapi`

| Field | Type | Default | |
| --- | --- | --- | --- |
| `info` | `{ title, version, description? }` | required | Document info |
| `servers` | `{ url, description? }[]` | none | Server list |
| `toJSONSchema` | `(schema, io) => JSONSchema \| undefined` | Standard JSON Schema | Converter for libraries other than Zod 4 |
| `path` | `string` | `/openapi.json` | Where the document is served |
| `docs` | `string` or `false` | `/docs` | Where the reference page is served |
| `docsScript` | `{ src, integrity? }` | pinned CDN copy with SRI | Self-host the reference page script |

## `RestyApp`

| Member | |
| --- | --- |
| `fetch(request, env?, executionCtx?)` | The web-standard handler. Pass it to your runtime |
| `request(input, init?)` | Sends a request straight to the app, no server. Returns `Promise<Response>` |
| `init()` | Runs every `onInit()` hook. Called for you before the first request; call it at startup to fail fast. Safe to call twice |
| `close()` | Runs every `onDestroy()` hook in reverse order. Later requests get 503 |
| `openapi(options?)` | The OpenAPI document, from the `openapi` options given to `resty()`; options passed here override them |
| `manifest()` | The route manifest the [typed client](client.md) needs |
| `container` | The DI `Container`. `app.container.resolve(Token)` |
| `hono` | The underlying Hono app, for anything Resty doesn't wrap |
| `routes` | **Experimental.** Every registered route, as `ResolvedRoute[]` |

## Experimental helpers

| Export | |
| --- | --- |
| `buildOpenAPI(routes, options)` | Builds a document from `app.routes`. `app.openapi()` is the stable way |
| `MCP_MODERN_VERSIONS`, `MCP_LEGACY_VERSIONS` | MCP protocol versions the endpoint accepts |
| `McpOptions`, `McpToolOptions` | MCP option types |

## `loadEnv(schema, options?)`

Validates environment variables against a synchronous Standard Schema and returns its output. Options: `file`
(a dotenv file to load first) and `source` (default `process.env`). Throws `EnvError`, whose `issues` are
`{ path, message }[]`. Guide: [Configuration](../configuration.md).
