# Controllers and routes

A controller is a class with a path prefix. Each decorated method is a route.

```ts
import { Controller, Delete, Get, Patch, Post, type Ctx } from "@restyjs/core";

@Controller("/todos", { tags: ["todos"] }) // tags group the routes in the API docs
export class TodoController {
    @Get()                 // GET /todos
    list() { /* ... */ }

    @Get("/:id", byId)     // GET /todos/:id
    get(ctx: Ctx<typeof byId>) { /* ... */ }

    @Post("", create)      // POST /todos
    create(ctx: Ctx<typeof create>) { /* ... */ }

    @Patch("/:id", update) // PATCH /todos/:id
    update(ctx: Ctx<typeof update>) { /* ... */ }

    @Delete("/:id", byId)  // DELETE /todos/:id
    remove(ctx: Ctx<typeof byId>) { /* ... */ }
}
```

The decorators are `@Get`, `@Post`, `@Put`, `@Patch`, `@Delete`, `@Head` and `@Options`, plus `@Ws` for
[WebSockets](/guide/websockets). Paths use Hono's syntax: `/:id`, optional `/:id?`, regex `/:id{[0-9]+}` and
wildcards `/*`.

## Registering controllers

```ts
const app = resty({
    controllers: { todos: TodoController, users: UserController },
});
```

Pass controllers as a **record**. The keys name them on the [typed client](/guide/client) (`api.todos.list()`)
and in MCP tool names. An array (`controllers: [TodoController]`) also works if you don't need the client.

## The context object

Each handler receives one context object, typed from the route's schemas with `Ctx<typeof route>`:

| Field | What it is |
| --- | --- |
| `params` | Path parameters, validated by `params` |
| `query` | Query string, validated by `query` |
| `headers` | Request headers (lower-case keys), validated by `headers` |
| `body` | Parsed JSON body, validated by `body` |
| `request` | The web-standard `Request` |
| `c` | The underlying Hono context, for anything Resty doesn't wrap |
| `set` | `{ status, headers }` applied to the handler's return value |

Without a schema, each part falls back to an untyped default (`Record<string, string>` for params, `unknown`
for body), so `ctx: Ctx` is fine for routes with no input.

::: tip Why one context object?
Standard decorators can't decorate parameters (that is a separate, early TC39 proposal), so there is no
`@Body()` or `@Param()`. A single typed context works today, and its types come straight from your schemas
instead of from reflection.
:::

### Type-checked handlers

TypeScript can't infer a method's parameter type from its decorator, so you annotate it with
`Ctx<typeof route>`. The decorator then checks the annotation against the route, so this fails to compile:

```ts
const byId = { params: z.object({ id: z.coerce.number() }) };

@Get("/:id", byId)
get({ params }: Ctx<{ params: z.ZodObject<{ slug: z.ZodString }> }>) {} // ✗ type error
```

Keeping route options in a `const` next to the controller (or in a `routes` object) keeps this readable.

## Responses

What a handler returns becomes the response:

| Return value | Response |
| --- | --- |
| An object, array, number or boolean | JSON, status 200 (or the route's `status`) |
| A string | `text/plain` |
| Nothing (`undefined`) | 204 No Content (or the route's `status`, with an empty body) |
| A `Response` | Sent as is |
| An async iterable (`async *` handler) | [Server-sent events](/guide/streaming) |

Handlers can be `async`. Set the success status per route, or per response:

```ts
const create = { body: NewTodo, status: 201 };

@Post("", create)
create({ body, set }: Ctx<typeof create>) {
    const todo = this.store.add(body);
    set.headers.set("location", `/todos/${todo.id}`);
    return todo; // 201 with a Location header
}

@Get("/legacy")
legacy({ c }: Ctx) {
    return c.redirect("/todos", 301); // any Hono helper works
}
```

To send an error, throw an `HttpError`. See [Errors](/guide/errors).

## Route options

The second decorator argument holds the route's schemas and metadata:

```ts
const create = {
    body: NewTodo,                  // validation (also params, query, headers)
    response: Todo,                 // documents the response; not enforced at runtime
    status: 201,
    summary: "Create a todo",
    description: "Adds a todo for the current user.",
    tags: ["todos"],
    bodyLimit: 64 * 1024,           // per-route body cap, in bytes
    mcp: true,                      // expose to AI agents (see MCP)
};
```

All options are listed in the [API reference](/api/routes).

## Route order

Routes match in the order they are declared, which is Hono's behaviour. Put static paths before parameters:

```ts
@Get("/me")   // declared first, so /todos/me doesn't match /:id
me() {}

@Get("/:id", byId)
get() {}
```

## Middleware on routes

`@Use()` adds Hono middleware to a whole controller or to one route. Class middleware runs first.

```ts
@Controller("/admin")
@Use(auth)
class AdminController {
    @Delete("/cache")
    @Use(auth.where((u) => u.role === "admin"))
    clear() {}
}
```

See [Middleware](/guide/middleware) for the app-wide list and recipes.
