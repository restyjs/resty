# Typed client

`@restyjs/core/client` gives you a client whose methods mirror your controllers. Inputs are typed from each route's
schemas and outputs from each handler's return type. There is no code generation for types: the client imports
only the app's **type**.

## Set up

Pass controllers as a record on the server. The keys become the client's namespaces:

```ts
// server/app.ts
export const app = resty({ controllers: { todos: TodoController, users: UserController } });
```

Types can't carry decorator paths, so the client also needs a small JSON **manifest** that maps each
`controller.method` to its HTTP method and path. Write it at build time:

```ts
// scripts/manifest.ts
import { writeFileSync } from "node:fs";
import { app } from "../server/app";

writeFileSync("client/manifest.gen.json", JSON.stringify(app.manifest(), null, 2));
```

Or serve it from the API (`@Get("/manifest.json") manifest() { return app.manifest() }`) and fetch it at startup.

## Use it

```ts
// client/api.ts
import { createClient, ClientError } from "@restyjs/core/client";
import type { app } from "../server/app"; // type-only: no server code is bundled
import manifest from "./manifest.gen.json";

export const api = createClient<typeof app>({
    baseUrl: "https://api.example.com",
    manifest,
    headers: async () => ({ authorization: `Bearer ${await getToken()}` }),
});

const todo = await api.todos.get({ params: { id: 1 } });
//    ^? { id: number; title: string; done: boolean; createdAt: string }

const page = await api.todos.list({ query: { limit: 20 } });
await api.todos.create({ body: { title: "Ship v3" } });
```

- **Inputs.** Each method takes `{ params, query, headers, body }` as its route declares them. Parts whose
  fields are all optional can be left out, and coerced fields take the wire type (`z.coerce.number()` takes a
  `number`).
- **Outputs.** The handler's return type, as it looks after JSON: `Date` becomes `string`, and a route that
  returns nothing resolves to `undefined`.
- **Streaming routes** (`async *`) return an async iterator. See [Streaming](/guide/streaming).
- **WebSocket routes** (`@Ws`) return a typed socket. See [WebSockets](/guide/websockets).

## Errors

Any non-2xx response throws a `ClientError` with the `status`, the parsed `body` and the raw `response`:

```ts
try {
    await api.todos.create({ body: { title: "" } });
} catch (error) {
    if (error instanceof ClientError && error.status === 400) {
        console.log(error.body); // { error: "Validation failed", issues: [...] }
    }
}
```

It reads both the default error format and RFC 9457 problem details.

## Options

| Option | |
| --- | --- |
| `baseUrl` | Where the API lives |
| `manifest` | From `app.manifest()` |
| `headers` | Sent with every request; a function is called per request |
| `fetch` | Your own fetch. Pass `app.fetch` to call the app in memory, with no server |
| `webSocket` | Opens sockets for `@Ws` routes; defaults to the global `WebSocket` |

## In tests

`testApp()` from `@restyjs/core/testing` gives you this client already wired to the app in memory, with no
manifest file needed. See [Testing](/guide/testing).

## Caveat

Decorators can't change types, so every public method of a controller appears on the client type, route or
not. Calling one that isn't a route throws a clear error. Mark helpers `private` (or `#private`) to keep them off.
