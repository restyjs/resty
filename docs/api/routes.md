# Decorators and routes

## Class decorators

| Decorator | |
| --- | --- |
| `@Controller(prefix?, { tags? })` | Marks a class as a controller. `prefix` is joined to every route path; `tags` group its routes in OpenAPI |
| `@Use(...middleware)` | Hono middleware for every route of the controller. Runs after app middleware |

## Method decorators

| Decorator | |
| --- | --- |
| `@Get(path?, options?)` | GET route |
| `@Post(path?, options?)` | POST route |
| `@Put(path?, options?)` | PUT route |
| `@Patch(path?, options?)` | PATCH route |
| `@Delete(path?, options?)` | DELETE route |
| `@Head(path?, options?)` | HEAD route |
| `@Options(path?, options?)` | OPTIONS route |
| `@Ws(path?, options?)` | **Experimental.** WebSocket route. Options are `WsOptions` |
| `@Use(...middleware)` | Middleware for one route. Runs after the controller's |

Paths use [Hono's syntax](https://hono.dev/docs/api/routing). Routes match in declaration order.

## `RouteOptions`

| Option | Type | |
| --- | --- | --- |
| `params` | `StandardSchemaV1` | Validates path parameters |
| `query` | `StandardSchemaV1` | Validates the query string |
| `headers` | `StandardSchemaV1` | Validates request headers (lower-case keys) |
| `body` | `StandardSchemaV1` | Validates the body (JSON, form or text by content type) |
| `response` | `StandardSchemaV1` | Documents the response in OpenAPI and MCP. Not enforced at runtime |
| `status` | `number` | Success status. Default 200, or 204 when the handler returns nothing |
| `summary` | `string` | OpenAPI summary and MCP tool description fallback |
| `description` | `string` | OpenAPI description and MCP tool description |
| `tags` | `string[]` | OpenAPI tags |
| `bodyLimit` | `number` or `false` | Overrides the app's body limit for this route |
| `mcp` | `boolean` or `McpToolOptions` | **Experimental.** Expose as an MCP tool |

### `McpToolOptions`

| Option | Default | |
| --- | --- | --- |
| `name` | `<controller>_<method>` | Tool name |
| `title` | none | Display name |
| `description` | route description or summary | What the tool does, for the model |
| `annotations` | from the HTTP method | `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint` |
| `maxItems` | 100 | Streaming routes: stop after this many items |
| `maxDurationMs` | 30000 | Streaming routes: stop after this long |

### `WsOptions`

`params`, `query`, `headers`, `summary` and `description` as above, plus:

| Option | |
| --- | --- |
| `message` | Schema for messages from the client |
| `send` | Schema for messages to the client |
| `origins` | Extra browser origins allowed to connect. Default: same origin only |

## Handler context

### `Ctx<S>` / `RouteContext<S>`

| Field | Type | |
| --- | --- | --- |
| `params` | output of `S["params"]`, else `Record<string, string>` | Path parameters |
| `query` | output of `S["query"]`, else `Record<string, string \| undefined>` | Query string |
| `headers` | output of `S["headers"]`, else `Record<string, string>` | Request headers |
| `body` | output of `S["body"]`, else `unknown` | Request body |
| `request` | `Request` | The web-standard request |
| `c` | Hono `Context` | The underlying Hono context |
| `set` | `{ status?: number; headers: Headers }` | Status and headers applied to the return value |

### `WsCtx<S>`

Everything in `Ctx<S>`, plus `accept(handlers)`, which takes `{ open?, message?, close? }` callbacks. Each gets a
`WsSocket<Send>` with `send(message)`, `close(code?, reason?)` and `raw`.

## Types

`RouteSchemas`, `HttpMethod`, `StandardSchemaV1`, `JSONSchema`, `JSONSchemaConverter`, and `toJSONSchema(schema,
io, converter?)`, which converts one schema the way the OpenAPI builder does.
