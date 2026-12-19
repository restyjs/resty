# Getting started

## Create a project

You need Node.js 22 or later.

::: code-group

```sh [npm]
npm create @restyjs@next my-api
```

```sh [pnpm]
pnpm create @restyjs@next my-api
```

```sh [bun]
bun create @restyjs@next my-api
```

:::

Then:

```sh
cd my-api
npm install
npm run dev     # http://localhost:3000, API docs at /docs
npm test
```

The starter is a small notes API with a `bearer()` guard, OpenAPI docs at `/docs`, MCP tools at `/mcp` and tests
through the typed client. See [the starter walkthrough](/examples/starter).

## Add Resty to an existing project

```sh
npm install @restyjs/core@next hono zod
npm install -D typescript tsx @hono/node-server
```

Resty uses **standard** decorators, so make sure the legacy ones are off:

```json
// tsconfig.json
{
    "compilerOptions": {
        "target": "ES2022",
        "module": "ESNext",
        "moduleResolution": "bundler",
        "lib": ["ES2022", "ESNext.Decorators", "DOM"],
        "strict": true
        // no "experimentalDecorators", no "emitDecoratorMetadata"
    }
}
```

## Your first API

```ts
// src/app.ts
import { Controller, Get, Post, NotFound, inject, resty, type Ctx } from "@restyjs/core";
import { z } from "zod";

const Todo = z.object({ id: z.number(), title: z.string(), done: z.boolean() });
type Todo = z.infer<typeof Todo>;

class TodoStore {
    private todos: Todo[] = [];
    list() { return this.todos; }
    get(id: number) { return this.todos.find((t) => t.id === id) ?? throwNotFound(id); }
    add(title: string) {
        const todo = { id: this.todos.length + 1, title, done: false };
        this.todos.push(todo);
        return todo;
    }
}

const throwNotFound = (id: number): never => { throw NotFound(`Todo ${id} not found`); };

const routes = {
    list: { response: z.array(Todo), summary: "List todos" },
    get: { params: z.object({ id: z.coerce.number() }), response: Todo },
    create: { body: z.object({ title: z.string().min(1) }), response: Todo, status: 201 },
};

@Controller("/todos")
export class TodoController {
    private store = inject(TodoStore);

    @Get("", routes.list)
    list() {
        return this.store.list();
    }

    @Get("/:id", routes.get)
    get({ params }: Ctx<typeof routes.get>) {
        return this.store.get(params.id); // params.id is a number
    }

    @Post("", routes.create)
    create({ body }: Ctx<typeof routes.create>) {
        return this.store.add(body.title);
    }
}

export const app = resty({
    controllers: { todos: TodoController },
    openapi: { info: { title: "Todos", version: "1.0.0" } },
});
```

```ts
// src/server.ts
import { serve } from "@hono/node-server";
import { app } from "./app";

await app.init(); // runs onInit() hooks now, so startup errors fail fast
serve({ fetch: app.fetch, port: 3000 });

process.on("SIGTERM", () => app.close()); // runs onDestroy() hooks
```

```sh
npx tsx watch src/server.ts
```

Try it:

```sh
curl -X POST localhost:3000/todos -H 'content-type: application/json' -d '{"title":"Try Resty"}'
# 201 {"id":1,"title":"Try Resty","done":false}

curl -X POST localhost:3000/todos -H 'content-type: application/json' -d '{"title":""}'
# 400 {"error":"Validation failed","issues":[{"in":"body","path":"title","message":"Too small: ..."}]}

curl localhost:3000/todos/abc
# 400, because "abc" is not a number
```

Open <http://localhost:3000/docs> for the API reference generated from your schemas.

::: info Why tsx?
Node can strip TypeScript types but can't compile decorators yet, so run sources with `tsx` (or build them with
`tsc`, `tsup` or esbuild first). Bun and Deno run the same files directly.
:::

## What to read next

- [Controllers and routes](/guide/controllers): paths, the context object, status codes and responses.
- [Validation](/guide/validation): schemas for params, query, headers and body.
- [Dependency injection](/guide/dependency-injection): services, providers, lifecycle hooks and request scope.
- [Testing](/guide/testing): `testApp()` and the typed in-memory client.
