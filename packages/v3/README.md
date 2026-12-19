# @restyjs/v3 (prototype)

> Status: **prototype**, private, not published. It exists so we can judge whether a v3 of
> resty is worth building. Resty v2 (`@restyjs/core`) is in maintenance mode.

Nest-style controllers, done the modern way:

- **Standard TC39 decorators.** No `experimentalDecorators`, no `emitDecoratorMetadata`, no `reflect-metadata`.
- **Web-standard core.** Built on [Hono](https://hono.dev); `app.fetch` takes a `Request` and returns a `Response`,
  so the same app runs on Node, Bun, Deno, Cloudflare Workers and other edge runtimes.
- **Any validator.** Route schemas use [Standard Schema](https://standardschema.dev), so Zod, Valibot, ArkType
  and others all work. Inputs are validated and coerced before your handler runs, with a 400 that says what failed.
- **Type-checked handlers.** The handler's context is typed from the route's schemas, and the compiler rejects a
  handler whose parameter does not match its route.
- **DI without reflection.** `inject(Service)` in a field initializer. Swap anything in tests with `providers`.
- **OpenAPI 3.1 from the same schemas.**
- **All Hono middleware works** via `@Use()` or the app's `middleware` list.

```ts
import { Controller, Get, Post, inject, resty, type Ctx } from "@restyjs/v3";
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

## Compared with v2

| | v2 (`@restyjs/core`) | v3 prototype |
| --- | --- | --- |
| Decorators | legacy `experimentalDecorators` | standard TC39 |
| Runtime | Express on Node | Hono: Node, Bun, Deno, edge |
| DI | typedi + `reflect-metadata` | `inject()`, no reflection |
| Validation | class-validator style | any Standard Schema library |
| Handler args | `@Body()`, `@Param()`, ... | one typed context object |
| OpenAPI | separate package | built in, from the same schemas |

## Not done yet

- A typed client generated from controllers (the next big differentiator to test).
- Request-scoped providers (today every provider is an app-wide singleton).
- Porting the v2 plugin packages (jwt, rate-limit, cache): most map to existing Hono middleware.
- Benchmarks against v2, NestJS and plain Hono.
- A migration guide from v2.
