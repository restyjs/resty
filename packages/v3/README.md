# Resty.js v3

> Status: **release candidate**. Install it with `npm install @restyjs/core@next`. Version 2 stays on
> `latest` (`@restyjs/core@2`) and is in maintenance mode. See [API.md](./API.md) for what is stable.
>
> Documentation: [restyjs.github.io](https://restyjs.github.io/) (source in [docs/](../../docs)).

Nest-style controllers, done the modern way:

- **Standard TC39 decorators.** No `experimentalDecorators`, no `emitDecoratorMetadata`, no `reflect-metadata`.
- **Web-standard core.** Built on [Hono](https://hono.dev); `app.fetch` takes a `Request` and returns a `Response`,
  so the same app runs on Node, Bun, Deno, Cloudflare Workers and other edge runtimes.
- **Any validator.** Route schemas use [Standard Schema](https://standardschema.dev), so Zod, Valibot, ArkType
  and others all work. Inputs are validated and coerced before your handler runs, with a 400 that says what failed.
- **Type-checked handlers.** The handler's context is typed from the route's schemas, and the compiler rejects a
  handler whose parameter does not match its route.
- **DI without reflection.** `inject(Service)` in a field initializer. Swap anything in tests with `providers`.
- **OpenAPI 3.1 and an API reference page from the same schemas.** Zero config for libraries that implement
  [Standard JSON Schema](https://github.com/standard-schema/standard-schema) (Zod 4); pass `toJSONSchema` for others.
- **All Hono middleware works** via `@Use()` or the app's `middleware` list.
- **Typed client.** `createClient<typeof app>()` mirrors your controllers. Inputs and return types come straight
  from the handlers, with no codegen step for types.

```ts
import { Controller, Get, Post, inject, resty, type Ctx } from "@restyjs/core";
import { z } from "zod";

const create = { body: z.object({ title: z.string().min(1) }), status: 201 };
const byId = { params: z.object({ id: z.coerce.number() }) };

@Controller("/todos")
class TodoController {
    private todos = inject(TodoService);

    @Get("/:id", byId)
    get({ params }: Ctx<typeof byId>) {
        return this.todos.get(params.id); // params.id is a number
    }

    @Post("", create)
    create({ body }: Ctx<typeof create>) {
        return this.todos.create(body.title);
    }
}

const app = resty({ controllers: [TodoController] });
export default { fetch: app.fetch }; // Bun, Workers; or serve(app) from @hono/node-server
```


## Start a project

```sh
npm create @restyjs@next my-api
# or by hand: npm install @restyjs/core@next hono zod
```

The starter is a small notes API with a `bearer()` guard, OpenAPI docs at `/docs`, MCP tools and tests through
the typed client.

## Runtimes

Supported: Node 22 and 24, Bun, Deno 2, and fetch-based edge runtimes. See [API.md](./API.md) for the support and
versioning policy, and which APIs are stable or experimental.

`app.fetch` is a standard `(Request) => Response` handler. Every pull request runs
[runtime/smoke.ts](./runtime/smoke.ts) on Node 22, Node 24, Bun and Deno against a real server: decorators compiled
by each runtime, guards, validation, body limits, SSE, MCP, WebSockets and the typed client. The same checks run on
Cloudflare Workers in workerd through Miniflare ([runtime/workers.ts](./runtime/workers.ts)).

```ts
// Node
import { serve } from "@hono/node-server";
serve({ fetch: app.fetch, port: 3000 });

// Bun (WebSockets: upgradeWebSocket and websocket from @hono/bun)
Bun.serve({ port: 3000, fetch: app.fetch, websocket });

// Deno (WebSockets: upgradeWebSocket from @hono/deno)
Deno.serve({ port: 3000 }, app.fetch);

// Cloudflare Workers (nodejs_compat; WebSockets: upgradeWebSocket from @hono/cloudflare-workers)
export default { fetch: app.fetch };
```

Node can strip TypeScript types but can't compile decorators, so run TypeScript sources with `tsx`, or build first.
Bun and Deno compile standard decorators themselves. Vitest 3 and 4 work out of the box; Vitest 5 runs on Vite 8,
whose compiler (Oxc) only supports TypeScript's legacy decorators so far, so stay on Vitest 4 until that changes. Run the smoke test locally with `pnpm test:runtime`,
`bun runtime/smoke.ts`, `deno run -A runtime/smoke.ts` or `pnpm test:workers` after `pnpm build`.

## Lifecycle and request scope

```ts
class Database implements OnInit, OnDestroy {
    async onInit() { await this.pool.connect(); }   // before the first request, dependencies first
    async onDestroy() { await this.pool.end(); }     // on app.close(), in reverse order
}

process.on("SIGTERM", () => app.close());          // later requests get 503 while hooks run
```

`inject()` also works during a request, outside any class, so guards and middleware can use your services:

```ts
const auth = bearer({ verify: (token) => inject(Sessions).find(token) });
```

Request-scoped values let middleware hand things to services without threading them through every call:

```ts
const CurrentUser = new RequestValue<User>("CurrentUser");

const auth: MiddlewareHandler = async (c, next) => { CurrentUser.set(await verify(c)); await next(); };

class AuditLog {
    record(action: string) {
        log({ action, user: CurrentUser.get().id, requestId: requestId() });
    }
}
```

Every request gets an id (a valid incoming `X-Request-Id`, or a new UUID) echoed in the response. This relies on
`AsyncLocalStorage`, which Node, Bun, Deno and Cloudflare Workers (`nodejs_compat`) provide.

## Streaming (server-sent events)

Write a handler as an async generator and each `yield` becomes an event, which is handy for AI token streams,
progress updates and live feeds:

```ts
@Get("/chat", chatRoute)
async *chat({ query }: Ctx<typeof chatRoute>) {
    for await (const token of llm.stream(query.prompt)) yield { token };
    yield sse({ done: true }, { event: "end" });            // named events, ids, retry hints
}
```

- Event data is always JSON. A thrown error ends the stream with an `error` event (`HttpError` messages are
  passed through, anything else becomes `Internal Server Error` and goes to `onError`).
- When the client disconnects, the generator is stopped, so `finally` blocks run.
- Keep-alive comments go out every 15s. Request-scoped values and `requestId()` keep working after a `yield`.
- The typed client returns an `AsyncIterableIterator` of the yielded type:
  `for await (const { token } of await api.ai.chat({ query: { prompt } })) …`

## MCP: your routes as AI agent tools

Mark routes with `mcp` and turn on the endpoint. Agents (Claude, IDEs, any MCP client) can then list and call them
as tools over Streamable HTTP at `POST /mcp`:

```ts
const create = { body: NewTodo, summary: "Create a todo", mcp: true };
const remove = { params: ById, mcp: { name: "delete_todo", description: "Delete a todo. Cannot be undone." } };

resty({
    controllers: { todos: TodoController },
    mcp: { name: "todos", version: "1.0.0", instructions: "A todo list." },
});
```

- **One source of truth.** Tool input schemas come from the route schemas, with params, query and body flattened
  into one object when names don't clash. Output schemas come from `response`, and annotations (read-only,
  destructive, idempotent) from the HTTP method.
- **A tool call is a real request to the route,** so validation, middleware and auth all apply. `authorization`
  and `cookie` are forwarded, and validation errors come back as tool errors the model can correct.
- **Streaming routes are tools too.** An `async *` route's items are collected into one result. If the client
  sends a `progressToken`, each item also arrives as a `notifications/progress` message on the response stream.
  Agents need results that end, so collection stops at `maxItems` (default 100) or `maxDurationMs` (default 30s),
  and the route's generator is cancelled.
- **Current spec, with backward compatibility.** Stateless MCP `2026-07-28` (`server/discover`, header validation,
  no sessions, cacheable `tools/list` with `ttlMs`, `serverInfo` on every result) plus `initialize`-based clients
  on `2025-03-26` to `2025-11-25`. Tested against the official TypeScript SDK client.
- **Traces connect.** `traceparent`, `tracestate` and `baggage` from a request's `_meta` reach the route as W3C
  headers, so with `otel()` an agent's trace continues into your handlers.
- **Safety:** browser calls are refused unless their `Origin` is in `allowedOrigins`. Without a list, only
  same-origin calls to a loopback host (`localhost`, `127.0.0.1`, `[::1]`) pass, which blocks DNS rebinding
  against a local server. Agents send no `Origin` and are always allowed. Routes with header schemas can't be tools.

## Auth, rate limits and other middleware

Any Hono middleware works with `@Use()` on a controller or route, or in the app's `middleware`. resty adds a
few that know about your API docs and the current user.

```ts
import { apiKey, bearer, rateLimit, Use } from "@restyjs/core";

const auth = bearer<User>({ verify: (token) => sessions.find(token), realm: "todos" });

@Controller("/todos")
@Use(auth, rateLimit({ limit: 100, window: 60, key: (c) => auth.user(c).id }))
class TodoController {
    @Get()
    list(ctx: Ctx) {
        return this.todos.listFor(auth.user(ctx)); // typed as User
    }

    @Delete("/:id")
    @Use(auth.where((u) => u.role === "admin", "Admins only")) // 403 otherwise
    remove(ctx: Ctx) { /* ... */ }
}
```

- **Guards.** `bearer()` (RFC 6750 `WWW-Authenticate` on 401) and `apiKey()` take a `verify` function that
  returns the user or a falsy value, so any JWT library, session store or token introspection fits.
  `auth.user()` works in handlers and, through request scope, in any service below them. `auth.optional()`
  lets anonymous requests through, and `auth.where(check)` adds a 403 check without verifying twice.
- **Rate limits.** `rateLimit()` counts fixed windows per client IP, user or any key, sends the IETF
  `RateLimit-Policy` and `RateLimit` headers, and answers 429 with `Retry-After`. The default store is in
  memory; implement `RateLimitStore` over Redis to share limits across instances. Behind a proxy, set
  `trustProxy: true` (one proxy) or the number of proxies, and the IP is read that many entries from the right of
  `X-Forwarded-For`, so a client can't forge it. On Cloudflare Workers, pass `key: (c) => c.req.header("cf-connecting-ip")`.
- **Docs for free.** Guards add `security` and `components.securitySchemes` to the OpenAPI document, plus
  401/403/429 responses. Wrap any other middleware with `documented()` to do the same:

  ```ts
  import { jwt } from "hono/jwt";
  const auth = documented(jwt({ secret, alg: "HS256" }), {
      security: { name: "jwt", scheme: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
  });
  ```
- **JWT.** `jwt()` is a `bearer()` guard for JSON Web Tokens that can also sign them. It checks the signature,
  expiry and, when set, `issuer` and `audience`. It takes a shared `secret` (at least 32 bytes), a key pair
  (`alg: "ES256"`, `publicKey`, `privateKey`), or an identity provider's `jwksUrl` (Auth0, Clerk, Cognito, Entra
  ID). A key can be a function, such as `() => inject(AuthConfig).secret`, so it is read from the container when
  first used.

  ```ts
  export const auth = jwt<User>({ secret: env.JWT_SECRET, user: (claims) => users.find(claims.sub) });
  const token = await auth.sign({ sub: user.id }); // at login; expires after an hour by default
  ```
- **Passwords.** `hashPassword()`, `verifyPassword()` and `needsRehash()` from `@restyjs/core/password` use scrypt
  from `node:crypto` with OWASP's cost, so there is no native addon to build (Node, Bun, Deno). `needsRehash()` is
  also true for hashes it didn't make, such as old argon2 or bcrypt ones, so you can migrate users as they log in.
- **MCP.** Tool calls run as real requests and forward the caller's `authorization` header, so guards apply
  to agents exactly as they do to HTTP clients.

### Recipes

```ts
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { etag } from "hono/etag";

resty({
    controllers,
    middleware: [cors({ origin: "https://app.example.com" }), secureHeaders(), etag()],
});
```

- **Caching.** `cache({ ttl })` keeps successful GET responses on the server, so the handler runs once per
  path and query per `ttl`; call `.invalidate(path)` after a write. It skips requests with `Authorization` or
  `Cookie` unless you give it a `key` that includes the user, and never stores errors, `Set-Cookie`, `private`
  or `no-store` responses. For values rather than responses, provide a `Cache` and use `wrap()`, which also
  merges concurrent loads of the same key. Both use an in-memory LRU by default; pass
  `store: new RedisCache(redis)` (ioredis, Bun's `RedisClient`, Valkey) to share it across instances.

  ```ts
  import { Cache, RedisCache, cache } from "@restyjs/core";

  const list = cache({ ttl: 30, cacheControl: "public, max-age=30" });

  @Get("/") @Use(list) all() { return this.todos.all(); }
  @Post("/") async add(ctx: Ctx) { await this.todos.add(ctx.body); await list.invalidate("/todos"); }

  // In a service:
  user = (id: string) => inject(Cache).wrap(`user:${id}`, () => this.db.findUser(id), 60);
  ```

  `etag()` adds conditional GETs (304s) on top.
- **Configuration.** `loadEnv(schema, { file: ".env" })` loads `.env` with the runtime's own
  `process.loadEnvFile()` (real environment variables win), checks the variables against any Standard Schema,
  and throws an `EnvError` that lists every problem at once, so a bad deploy stops at startup:

  ```ts
  export const env = loadEnv(z.object({ PORT: z.coerce.number().default(3000), DATABASE_URL: z.url() }), { file: ".env" });
  ```
- **Databases.** Wrap the client in a provider and let lifecycle hooks connect and disconnect it:

  ```ts
  class Db implements OnInit, OnDestroy {
      client = new PrismaClient(); // or drizzle(pool)
      onInit() { return this.client.$connect(); }
      onDestroy() { return this.client.$disconnect(); }
  }
  class TodoRepo { db = inject(Db); list() { return this.db.client.todo.findMany(); } }
  ```

## Errors

Throw `HttpError` (or `BadRequest`, `NotFound`, `Forbidden`, ...) from a handler or a service. Validation,
guards, rate limits, body limits and unknown routes all answer in the same shape. Unknown errors answer 500
with no message or stack, and go to your `onError` callback.

By default an error body is `{ "error": "Not Found" }`, plus any details such as validation `issues`.
Set `errorFormat: "problem"` to send [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) problem details instead:

```ts
resty({ controllers, errorFormat: "problem" });
// 400 application/problem+json
// { "type": "about:blank", "title": "Bad Request", "status": 400, "detail": "Validation failed", "issues": [...] }
```

OpenAPI documents the error schemas for the format you chose, and the typed client reads either one.

## Testing

`@restyjs/core/testing` builds the app in memory with fakes swapped in and hands you the typed client:

```ts
import { testApp } from "@restyjs/core/testing";

it("creates a todo and sends mail", async () => {
    const mailer = new FakeMailer();
    await using t = await testApp(
        { controllers: { todos: TodoController } },
        { overrides: [{ provide: Mailer, useValue: mailer }] },
    );

    const todo = await t.client.todos.create({ body: { title: "Ship v3" } }); // typed
    expect(mailer.sent).toHaveLength(1);
    expect(t.get(TodoRepo).count()).toBe(1);

    await t.as({ authorization: "Bearer admin" }).todos.remove({ params: { id: todo.id } });
    expect((await t.request("/todos/missing")).status).toBe(404);
});
```

`testApp()` runs `onInit()` hooks first, `await using` (or `t.close()`) runs `onDestroy()`, and no port is
opened, so tests run in parallel. For time, use your test runner's fake timers.

## WebSockets

```ts
import { upgradeWebSocket } from "@hono/node-server"; // or @hono/bun, @hono/deno, @hono/cloudflare-workers

const room = { params: z.object({ room: z.string() }), message: ChatIn, send: ChatOut };

@Controller("/chat")
@Use(auth)
class ChatController {
    @Ws("/rooms/:room", room)
    join(ctx: WsCtx<typeof room>) {
        const user = auth.user(ctx);
        return ctx.accept({
            open: (socket) => this.rooms.join(ctx.params.room, socket),
            message: (msg, socket) => this.rooms.broadcast(ctx.params.room, { from: user.name, text: msg.text }),
            close: (_info, socket) => this.rooms.leave(ctx.params.room, socket),
        });
    }
}

resty({ controllers: { chat: ChatController }, websocket: upgradeWebSocket });
// Node: serve({ fetch: app.fetch, websocket: { server: new WebSocketServer({ noServer: true }) } })
```

- **The upgrade is a normal request.** Middleware and guards run first, and `params`, `query` and `headers` are
  validated before the connection opens. A plain GET gets 426.
- **Typed messages both ways.** Incoming messages are JSON, validated against `message`; `socket.send()` is typed
  by `send`. A message that fails validation closes the socket with 1007, and a handler that throws closes it with
  1011 after `onError`.
- **Request scope carries over.** Callbacks run inside the upgrade request's context, so `RequestValue`,
  `auth.user()` and `requestId()` work in them.
- **Typed client:** `const chat = api.chat.join({ params: { room: "general" } })` returns a socket whose `send()`
  takes the message schema's input and which you `for await` to receive `send` messages. Browsers can't set
  headers on a WebSocket, so authenticate with a cookie or query parameter.
- **Origin check.** Browsers send cookies with WebSocket upgrades from any site, so upgrades from another origin are
  refused with 403. List extra origins with the `origins` option. Clients that send no `Origin` (servers, CLIs) pass.

## Limits and security defaults

Request bodies are capped at 1 MiB by default. A larger body gets `413 {"error":"Content Too Large","limit":...}`,
whether it declares a `Content-Length` or streams without one. Raise or lift the cap per app or per route:

```ts
resty({ controllers, bodyLimit: 5 * 1024 * 1024 }); // or false for no cap
@Post("/upload", { bodyLimit: 50 * 1024 * 1024 })
```

The MCP endpoint has its own `mcp: { bodyLimit }` (default 1 MiB). Streaming tools stop after `maxItems` (100)
or `maxDurationMs` (30 s) and say so in their result.

The `/docs` page loads a pinned version of the Scalar API reference with a Subresource Integrity hash, so a
changed CDN file is refused by the browser. To self-host it, pass `openapi: { docsScript: { src, integrity } }`.

For request timeouts, use Hono's middleware: `middleware: [timeout(10_000)]` from `hono/timeout`.

## Tracing (OpenTelemetry)

```ts
import { otel } from "@restyjs/core/otel";

resty({ controllers, middleware: [otel()] });
```

Each request gets a server span that follows the OpenTelemetry HTTP conventions: named after the route template
(`GET /todos/:id`), with `http.route`, `http.response.status_code`, and `error.type` plus the exception on 5xx.
Incoming W3C `traceparent` headers are continued, and spans your services start (database calls, outgoing
fetches, MCP tool calls) nest under the request. `@opentelemetry/api` is an optional peer dependency; register an
SDK such as `@opentelemetry/sdk-node` at startup to export spans.

## API docs

```ts
const app = resty({
    controllers: { todos: TodoController },
    openapi: { info: { title: "Todos", version: "1.0.0" } }, // /openapi.json and /docs
});
```

Request bodies, params and query are documented with each schema's input type, and responses with its output type.
Set `docs: false` to serve only the JSON, or `path`/`docs` to move them.

## Typed client

Pass the controllers as a record, so the keys name them on the client:

```ts
// server
export const app = resty({ controllers: { todos: TodoController } });
```

```ts
// client: only types come from the server code
import { createClient, ClientError } from "@restyjs/core/client";
import type { app } from "../server/app";
import manifest from "./manifest.gen.json"; // app.manifest(), written at build time

const api = createClient<typeof app>({ baseUrl: "https://api.example.com", manifest });

const todo = await api.todos.get({ params: { id: 1 } }); // { id: number; title: string; ... }
await api.todos.create({ body: { title: "" } });         // throws ClientError(400) with the issues
```

- **Inputs** are typed from each route's schemas. Parts whose fields are all optional can be left out, and
  `z.coerce` fields take the coerced type (`id: number`).
- **Outputs** are the handler's return type as JSON (`Date` becomes `string`). A route returning nothing
  resolves to `undefined`.
- **Errors**: any non-2xx response throws `ClientError` with `status` and the parsed `body`.
- **The manifest** (`app.manifest()`) maps each `controller.method` to its HTTP method and path. Types can't
  carry decorator paths, so the client needs this small JSON at runtime.
- **Pass `fetch`** to point the client at `app.fetch` in tests, with no server.

See [examples/v3-todos](../../examples/v3-todos) for a runnable CRUD API.

## Design notes

**Why handlers take one context object instead of `@Body()`/`@Param()`.** Standard decorators cannot decorate
parameters; that is a separate TC39 proposal that is still early. A single typed context object works today,
and the types come straight from the schemas instead of from `design:paramtypes` reflection.

**Typing.** TypeScript does not let a decorator infer a method's parameter type, so the handler annotates it
with `Ctx<typeof route>`. The route decorator then checks that annotation against the schemas, so a mismatch
fails to compile (see `src/types.spec.ts`).

**Route order.** Routes match in the order they are declared (Hono's behaviour), so put static paths like
`/me` before `/:id`.

**`Symbol.metadata`.** Node does not define it yet. Importing resty installs the standard polyfill, which must
happen before decorated classes are defined; a normal `import` at the top of the file does that.

## Performance

From [benchmarks](../../benchmarks) on a 4-core machine (50 connections, Node 22):

| | GET JSON req/s | POST validated req/s |
| --- | ---: | ---: |
| Hono | 76,943 | 33,472 |
| Fastify | 73,737 | 39,911 |
| resty v3, `requestScope: false` | 61,283 | 32,201 |
| resty v3 | 38,614 | 27,666 |
| Express 5 | 14,936 | 12,461 |
| resty v2 (Express) | 14,239 | 11,133 |
| NestJS (Express) | 12,812 | 10,793 |

On Node 22, request scope (`AsyncLocalStorage`) is the main cost. Node 24 makes it much cheaper: running the same
benchmark with `--experimental-async-context-frame`, which is the default on Node 24, gave about 17% more on GET
and 30% more on POST. Turn it off with `requestScope: false` if you don't use `RequestValue`, `currentContext()`,
`requestId()` or `auth.user()` without a `ctx`.

The [Benchmarks workflow](../../.github/workflows/bench.yml) runs v3 against Hono on Node 22 and 24 for every PR
that touches `packages/v3/src`, and fails if v3 drops below 35% of Hono's throughput in either scenario.

## Compared with v2

| | v2 (`@restyjs/core`) | v3 prototype |
| --- | --- | --- |
| Decorators | legacy `experimentalDecorators` | standard TC39 |
| Runtime | Express on Node | Hono: Node, Bun, Deno, edge |
| DI | typedi + `reflect-metadata` | `inject()`, no reflection |
| Validation | class-validator style | any Standard Schema library |
| Handler args | `@Body()`, `@Param()`, ... | one typed context object |
| OpenAPI | separate package | built in, from the same schemas |

Porting a v2 app? Follow the [migration guide](./MIGRATION.md). See the [roadmap](./ROADMAP.md) for what's next.

## Not done yet

- Client caveat: every public method of a controller shows up on the client type, because decorators can't
  change types. Calling one that isn't a route throws a clear error.
- Request-scoped providers (today every provider is an app-wide singleton).
