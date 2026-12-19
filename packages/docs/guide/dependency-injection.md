# Dependency injection

Any class can be a service. Ask for one with `inject()` in a field initializer: no `@Injectable()`, no
constructor parameter types, no `reflect-metadata`.

```ts
import { inject } from "@restyjs/core";

class Database { /* ... */ }

class TodoRepo {
    private db = inject(Database);
    list() { return this.db.query("select * from todos"); }
}

@Controller("/todos")
class TodoController {
    private repo = inject(TodoRepo);
}
```

Every service is a singleton for the app, created the first time something asks for it. `inject()` works in
field initializers and constructors of classes the container creates, and also during a request anywhere below
a handler, so plain functions, guards and middleware can use services too:

```ts
const auth = bearer({ verify: (token) => inject(Sessions).find(token) });
```

## Providers

`providers` replaces a class with a value, a factory or another class. That's how you configure services and
swap them in tests:

```ts
const app = resty({
    controllers: { todos: TodoController },
    providers: [
        { provide: Mailer, useClass: SmtpMailer },
        { provide: Clock, useValue: { now: () => new Date() } },
        { provide: Database, useFactory: () => new Database(process.env.DATABASE_URL!) },
    ],
});
```

## Tokens for non-class values

Use an `InjectionToken` for config objects, interfaces and other values without a class:

```ts
import { InjectionToken, inject } from "@restyjs/core";

interface Config { databaseUrl: string; jwtSecret: string }
export const CONFIG = new InjectionToken<Config>("config");

class Database {
    private config = inject(CONFIG); // typed as Config
}

resty({ controllers, providers: [{ provide: CONFIG, useValue: loadConfig() }] });
```

## Lifecycle hooks

Implement `OnInit` and `OnDestroy` to connect and disconnect resources:

```ts
import type { OnDestroy, OnInit } from "@restyjs/core";

class Database implements OnInit, OnDestroy {
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    async onInit() { await this.pool.query("select 1"); } // before the first request, dependencies first
    async onDestroy() { await this.pool.end(); }          // on app.close(), in reverse order
}
```

- `onInit()` hooks run before the first request is handled. Call `await app.init()` at startup to run them
  right away, so a bad connection string fails the deploy instead of the first request.
- `app.close()` runs every `onDestroy()` hook in reverse creation order, even if one fails. Requests that
  arrive after `close()` starts get 503, so wire it to your shutdown signal:

```ts
await app.init();
const server = serve({ fetch: app.fetch, port: 3000 });

process.once("SIGTERM", async () => {
    await app.close();
    server.close(() => process.exit(0));
});
```

## Request scope

Services are app-wide singletons, so per-request data doesn't belong in their fields. Resty tracks each request
with `AsyncLocalStorage` instead, so a service deep in the call stack can read request data without it being
passed through every call.

### `RequestValue`

A typed slot that holds one value per request. Middleware sets it, anything below reads it:

```ts
import { RequestValue, requestId } from "@restyjs/core";

export const CurrentUser = new RequestValue<User>("CurrentUser");

const auth: MiddlewareHandler = async (c, next) => {
    CurrentUser.set(await verify(c));
    await next();
};

class AuditLog {
    record(action: string) {
        log({ action, user: CurrentUser.get().id, requestId: requestId() });
    }
}
```

`get()` throws if the value wasn't set; `find()` returns `undefined` instead. The [auth guards](/guide/auth)
use the same mechanism, so `auth.user()` works in services without a `ctx`.

### Request ids

Every request gets an id: a valid incoming `X-Request-Id` header, or a new UUID. It is echoed in the response
header and available from `requestId()` anywhere below the handler. Change the header with
`requestId: { headerName: "X-Correlation-Id" }`, or turn it off with `requestId: false`.

### `currentContext()`

Returns the current request's Hono context from anywhere below a handler, for the rare case you need it.

### Turning request scope off

Request scope works on Node, Bun, Deno and Cloudflare Workers (with `nodejs_compat`). On Node 22 it is the main
per-request cost. If you don't use `RequestValue`, `currentContext()`, `requestId()` or `auth.user()` without a
`ctx`, set `requestScope: false` for about 60% more throughput on Node 22. Node 24 makes it much cheaper.
See [Performance](/guide/performance).

## Reaching the container

`app.container.resolve(Token)` returns the instance the app uses, which is handy in scripts. In tests, prefer
`testApp()`'s `t.get(Token)`. See [Testing](/guide/testing).
