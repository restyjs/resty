# @restyjs/core/client

Guide: [Typed client](/guide/client).

## `createClient<typeof app>(options)`

| Option | Type | |
| --- | --- | --- |
| `baseUrl` | `string` | Where the API lives |
| `manifest` | `Manifest` | From `app.manifest()` |
| `headers` | `HeadersInit \| () => HeadersInit \| Promise<HeadersInit>` | Sent with every request |
| `fetch` | `(request: Request) => Response \| Promise<Response>` | Defaults to the global `fetch`; pass `app.fetch` for in-memory calls |
| `webSocket` | `(url: string) => WebSocket` | Opens sockets for `@Ws` routes; defaults to the global `WebSocket` |

Returns a `Client<typeof app>`: one `ControllerClient` per controller key, with one method per route.

| Route kind | Method returns |
| --- | --- |
| Normal | `Promise<Jsonified<ReturnType>>` |
| `async *` (SSE) | `Promise<AsyncIterableIterator<Jsonified<Yielded>>>` |
| `@Ws` | `ClientSocket<Send, Receive>` |

## `ClientError`

Thrown for any non-2xx response.

| Field | |
| --- | --- |
| `status` | HTTP status |
| `body` | Parsed JSON error body, in either error format |
| `response` | The raw `Response` |

## `ClientSocket<Send, Receive>` <Badge type="warning" text="experimental" />

| Member | |
| --- | --- |
| `send(message)` | Sends a message typed by the route's `message` schema input |
| `close(code?, reason?)` | Closes the socket |
| `for await (const msg of socket)` | Receives messages typed by the route's `send` schema |

## Types

| Type | |
| --- | --- |
| `RouteInput<S>` | `{ params?, query?, headers?, body? }` for route schemas `S`, using input types |
| `Jsonified<T>` | `T` after `JSON.stringify` and `JSON.parse` (`Date` becomes `string`) |
| `Client<A>`, `ControllerClient<T>`, `ClientOptions` | As above |
