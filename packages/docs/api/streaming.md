# Streaming and request scope

Guides: [Streaming](/guide/streaming), [Request scope](/guide/dependency-injection#request-scope).

## `sse(data, options?)`

Wraps a value yielded from an `async *` handler to set SSE fields. Returns an `SseEvent`.

| Option | |
| --- | --- |
| `event` | Event name |
| `id` | Event id, sent back by browsers as `Last-Event-ID` on reconnect |
| `retry` | Reconnection delay hint, in ms |

## `sseResponse(source, options?)`

Streams any `AsyncIterable` as a server-sent events `Response`.

| Option | Default | |
| --- | --- | --- |
| `status` | 200 | |
| `headers` | none | Extra headers |
| `keepAlive` | 15000 | Comment line interval in ms; `0` turns it off |
| `onError` | none | Called with errors that aren't `HttpError`s |
| `errorFormat` | `"json"` | Shape of the final `error` event's data |

## `RequestValue<T>`

```ts
const CurrentUser = new RequestValue<User>("CurrentUser");
```

| Member | |
| --- | --- |
| `set(value)` | Stores the value for the current request |
| `get()` | The value; throws if unset or outside a request |
| `find()` | The value or `undefined` |

## `requestId()`

The current request's id, or `undefined` with `requestId: false`.

## `currentContext()`

The current request's Hono context. Throws outside a request.
