# Migrating from resty v2 to v3

v3 keeps the controller-and-service shape of v2. It changes almost everything underneath:

| | v2 (`@restyjs/core`) | v3 |
| --- | --- | --- |
| Decorators | Legacy (`experimentalDecorators`) plus `reflect-metadata` | Standard TC39 decorators, no reflection |
| HTTP layer | Express `req`/`res` | Web `Request`/`Response` on Hono: Node, Bun, Deno and edge |
| DI | typedi: `@Service()`, constructor injection, `@Inject()` | `inject()` in field initializers, `providers` for overrides |
| Handler input | `@Body()`, `@Param()`, `@Query()`, `@Req()`, ... | One typed `ctx` per route |
| Validation | `@restyjs/validation` decorators (Zod 3) | Route schemas from any Standard Schema library |
| Docs | `@restyjs/openapi` | Built in, from the same schemas |
| Plugins | A dozen `@restyjs/*` packages | Built into `@restyjs/core`, plus any Hono middleware (see [Plugins](#5-plugins)) |

There is no compatibility layer. Port one controller at a time, and run both versions side by side while you
do (see [Moving gradually](#moving-gradually)).

## 1. Compiler settings

Remove legacy decorators and reflection:

```diff
 {
   "compilerOptions": {
-    "experimentalDecorators": true,
-    "emitDecoratorMetadata": true,
+    "target": "ES2022",
+    "lib": ["ES2022", "ESNext.Decorators", "DOM"]
   }
 }
```

Delete `import "reflect-metadata"`. TypeScript 5.0 or later, tsx and esbuild all compile standard decorators.
`swc` needs `jsc.transform.decoratorVersion: "2022-03"`.

## 2. Controllers and handler arguments

Parameter decorators don't exist in standard decorators. Each handler gets one context object instead, typed
from the route's schemas.

```ts
// v2
@Service()
@Controller("/items")
export class ItemsController {
    constructor(private items: ItemsService) {}

    @Get("/:id")
    show(@Param("id") id: string) {
        const item = this.items.findOne(id);
        if (!item) throw new Error(`Item ${id} not found`);
        return item;
    }

    @Post("/")
    @ValidateBody(NewItem)
    create(@Body() body: NewItem) {
        return this.items.create(body);
    }
}
```

```ts
// v3
const byId = { params: z.object({ id: z.string() }) };
const create = { body: NewItem, response: Item, status: 201 };

@Controller("/items")
export class ItemsController {
    private items = inject(ItemsService);

    @Get("/:id", byId)
    show({ params }: Ctx<typeof byId>) {
        return this.items.findOne(params.id) ?? throwNotFound(params.id);
    }

    @Post("", create)
    create({ body }: Ctx<typeof create>) {
        return this.items.create(body); // body is typed and validated
    }
}

const throwNotFound = (id: string): never => {
    throw NotFound(`Item ${id} not found`);
};
```

| v2 | v3 |
| --- | --- |
| `@Body() body` | `ctx.body`, with `{ body: schema }` |
| `@Param("id") id` / `@Params()` | `ctx.params.id` / `ctx.params` |
| `@Query("q") q` / `@Queries()` | `ctx.query.q` / `ctx.query` |
| `@Header("x") x` / `@Headers()` | `ctx.headers.x` / `ctx.headers` |
| `@Req() req` | `ctx.request` (web `Request`) or `ctx.c` (Hono context) |
| `@Res() res` + `res.json()` | Return a value, or return a `Response` |
| `@Cookie("sid")` | `getCookie(ctx.c, "sid")` from `hono/cookie` |
| `@File()` / `@Files()` | `await ctx.request.formData()` |
| `@HttpCode(201)` | `{ status: 201 }` route option, or `ctx.set.status = 201` |
| `@SetHeader("x", "y")` | `ctx.set.headers.set("x", "y")` |
| `@Redirect(url)` | `return ctx.c.redirect(url)` |
| `@Get("/x", [mw])` | `@Get("/x")` plus `@Use(mw)` |

Static routes such as `/items/search` must be declared before `/items/:id`, because routes match in order.

## 3. Services and dependency injection

Drop typedi. Any class can be injected, and nothing needs `@Service()`:

```diff
-@Service()
 export class ItemsService {
-    constructor(private db: Database) {}
+    private db = inject(Database);
 }
```

| v2 (typedi) | v3 |
| --- | --- |
| `@Service()` | Nothing |
| `constructor(private x: X)` | `private x = inject(X)` |
| `@Inject("token") x` | `x = inject(token)` with `new InjectionToken<T>("token")` |
| `Container.set(X, value)` | `providers: [{ provide: X, useValue: value }]` |
| Provider `build()` hooks | `OnInit.onInit()` and `OnDestroy.onDestroy()` |
| `Container.get(X)` | `app.container.resolve(X)` |

## 4. Errors

```diff
-throw new Error("Item not found"); // 500
+throw NotFound("Item not found");  // 404 { "error": "Item not found" }
```

`HttpError(status, message, details?, headers?)`, plus `BadRequest`, `Unauthorized`, `Forbidden`,
`NotFound` and `Conflict`. Validation failures answer 400 with an `issues` list saying where and why.
Other errors are logged through `onError` and answer a plain 500.

## 5. Plugins

Every v2 plugin has a v3 replacement, and none of them is a separate package any more:

| v2 package | v3 |
| --- | --- |
| `@restyjs/jwt` | `jwt()` guard, with `sign()` |
| `@restyjs/argon2` | `hashPassword`, `verifyPassword`, `needsRehash` from `@restyjs/core/password` |
| `@restyjs/config` | `loadEnv(schema, { file: ".env" })` |
| `@restyjs/cache` | `cache()` middleware and the `Cache` service |
| `@restyjs/rate-limit` | `rateLimit()` |
| `@restyjs/validation` | Route schemas: `{ body, query, params, headers, response }` |
| `@restyjs/openapi` | Built in: `resty({ openapi })` serves `/openapi.json` and `/docs` |
| `@restyjs/postman` | Import `/openapi.json` into Postman, Insomnia or Bruno, which all read OpenAPI 3.1 |
| `@restyjs/testing` | `testApp()` from `@restyjs/core/testing` |
| `@restyjs/prisma`, `@restyjs/typeorm` | A class with `onInit` and `onDestroy` (see [Databases](#databases) below) |
| `@restyjs/cli` | `npm create @restyjs@next my-api` |

**`@restyjs/jwt`** becomes the `jwt()` guard. `JWTConfiguration({ secret, signOptions })` turns into
`jwt({ secret, expiresIn, issuer, audience })`, `ValidateJWT` into `@Use(auth)`, `req.token` into
`auth.user(ctx)`, and signing into `auth.sign(claims)`. `expiresIn` is in seconds, and the secret must be
at least 32 bytes:

```ts
export const auth = jwt({ secret: process.env.JWT_SECRET!, user: (claims) => ({ id: claims.sub! }) });

@Get("/profile")
@Use(auth)
profile(ctx: Ctx) {
    return auth.user(ctx); // was req.token
}
```

To keep another JWT library, use `bearer()`; `verify` only maps a token to a user:

```ts
import { jwtVerify } from "jose";

const auth = bearer({
    verify: async (token) => (await jwtVerify(token, key).catch(() => undefined))?.payload,
    bearerFormat: "JWT",
});

@Get("/profile")
@Use(auth)
profile(ctx: Ctx) {
    return auth.user(ctx); // was req.token
}
```

`hono/jwt` works too: wrap it with `documented()` so it appears in the OpenAPI document.

**`@restyjs/argon2`**: use `hashPassword` and `verifyPassword` from `@restyjs/core/password` (scrypt, no native
addon). Existing argon2 hashes keep working if you check them with the `argon2` package once and rehash:

```ts
const ok = stored.startsWith("$argon2") ? await argon2.verify(stored, password) : await verifyPassword(password, stored);
if (ok && needsRehash(stored)) await users.setPasswordHash(id, await hashPassword(password));
```

**`@restyjs/config`**: `Configuration()` plus `env("KEY")` becomes one `loadEnv(schema, { file: ".env" })` call
that returns typed, validated values. `envNumber` and `envBoolean` become schema coercions such as
`z.coerce.number()` and `z.stringbool()`. dotenv is no longer needed.

**`@restyjs/rate-limit`**: `rateLimit({ limit, window, key })` replaces `{ max, windowMs, keyGenerator }`.
Note that `window` is in seconds. Write a `RateLimitStore` with one `hit(key, windowMs)` method to keep using Redis.

**`@restyjs/cache`**: `cache({ ttlMs })` becomes `@Use(cache({ ttl }))`, with `ttl` in seconds, and
`keyGenerator` becomes `key`. The `@Cache()` method decorator becomes `inject(Cache).wrap(key, load, ttl)`, and
`invalidateCache(pattern)` becomes `.invalidate(path)` on the middleware. `MemoryCache` and `RedisCache` are now `CacheStore`s you pass as `store`; `RedisCache` takes
the client directly: `new RedisCache(redis)`. For values, provide a `Cache` and call `get`, `set`, `delete` or
`wrap(key, load, ttl)`. Responses to requests with `Authorization` or `Cookie` are no longer cached unless your
`key` includes the user. Add `etag()` from `hono/etag` for conditional GETs.

**`@restyjs/validation`**: move each `@ValidateBody(schema)` into the route's `{ body: schema }`. Zod 4,
Valibot and ArkType all work. Zod 4 also generates the OpenAPI schemas with no extra setup.

**`@restyjs/openapi`**: delete it. Pass `openapi: { info }` to `resty()` to get `/openapi.json` and `/docs`.

### Databases

`@restyjs/prisma` and `@restyjs/typeorm` were providers that connected on startup and disconnected on
shutdown. In v3 any class does that with lifecycle hooks: `onInit` runs before the first request (dependencies
first) and `onDestroy` runs on `app.close()`. Inject it wherever you used `PrismaService` or `Database`.

**Prisma** (`PrismaService` becomes a small class of your own):

```ts
import { PrismaClient } from "@prisma/client";

export class Prisma implements OnInit, OnDestroy {
    readonly client = new PrismaClient(); // pass your adapter or options here
    onInit() { return this.client.$connect(); }
    onDestroy() { return this.client.$disconnect(); }
}

class UserRepo {
    private readonly prisma = inject(Prisma).client;
    find(id: string) { return this.prisma.user.findUnique({ where: { id } }); }
}
```

**TypeORM** (`Database({ ...options })` becomes a `DataSource` behind a token):

```ts
import { DataSource } from "typeorm";

export class Db implements OnInit, OnDestroy {
    readonly source = new DataSource({ type: "postgres", url: env.DATABASE_URL, entities: [User] });
    onInit() { return this.source.initialize().then(() => undefined); }
    onDestroy() { return this.source.destroy(); }
}

class UserRepo {
    private readonly users = inject(Db).source.getRepository(User);
}
```

TypeORM's entity decorators are legacy decorators, so a project that keeps TypeORM entities needs
`experimentalDecorators` for those files. That conflicts with v3 controllers, which need standard decorators.
Keep entities in their own package or tsconfig, or move to an ORM without decorators, such as Drizzle or Prisma.

**Drizzle**, as used in the [bookmarks example](../../examples/v3-bookmarks/src/db/database.ts):

```ts
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

export class Database implements OnDestroy {
    private readonly sql = postgres(env.DATABASE_URL);
    readonly db = drizzle(this.sql);
    onDestroy() { return this.sql.end(); }
}
```

In tests, replace any of them with `providers: [{ provide: Prisma, useValue: fake }]`, or point them at a
throwaway database (the bookmarks example uses PGlite, an in-memory Postgres).

**`@restyjs/testing`**: use `testApp()` from `@restyjs/core/testing`.

## 6. Starting the server

```diff
-const app = resty({ controllers: [ItemsController] });
-app.listen(3000);
+import { serve } from "@hono/node-server";
+
+const app = resty({ controllers: { items: ItemsController } });
+await app.init();
+serve({ fetch: app.fetch, port: 3000 });
```

Bun and Deno take `app.fetch` directly: `Bun.serve({ fetch: app.fetch })`, `Deno.serve(app.fetch)`. Use the
record form for `controllers` if you want the typed client.

## Moving gradually

A v3 app is a fetch handler, so it can run inside your existing Express server while you port:

```ts
import { getRequestListener } from "@hono/node-server";

const v3 = resty({ controllers: { items: ItemsController } });
expressApp.use("/v3", getRequestListener(v3.fetch)); // before express.json()
```

Mount it before any Express body parser, which would read the request body first. Move routes across one
controller at a time, then drop the prefix and Express once everything is ported.
