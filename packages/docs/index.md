---
layout: home

hero:
  name: Resty.js
  text: Typed HTTP APIs on web standards
  tagline: Controllers with standard decorators. One set of schemas validates requests, types your handlers, writes your OpenAPI docs, powers a typed client and turns routes into tools for AI agents.
  image:
    src: /logo.svg
    alt: Resty.js
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Why Resty
      link: /guide/why
    - theme: alt
      text: GitHub
      link: https://github.com/restyjs/resty

features:
  - icon: 🧩
    title: Standard decorators
    details: TC39 decorators that TypeScript 5, Bun, Deno and esbuild compile as they are. No experimentalDecorators, no reflect-metadata.
  - icon: 🌐
    title: Runs everywhere
    details: Built on Hono. app.fetch takes a Request and returns a Response, so the same app runs on Node, Bun, Deno and Cloudflare Workers.
  - icon: ✅
    title: Any validator
    details: Route schemas use Standard Schema, so Zod, Valibot and ArkType all work. Bad input gets a 400 that says what failed.
  - icon: 📖
    title: OpenAPI for free
    details: OpenAPI 3.1 and an interactive reference at /docs, generated from the same schemas that validate requests.
  - icon: 🔗
    title: Typed client
    details: createClient<typeof app>() mirrors your controllers. Inputs and outputs come from the handlers, with no codegen step for types.
  - icon: 🤖
    title: MCP built in
    details: Mark a route with mcp and AI agents can call it as a tool, with validation, guards and tracing still in the path.
---

<div class="vp-doc" style="max-width: 960px; margin: 64px auto 0; padding: 0 24px;">

## A route, its types and its docs, in one place

```ts
import { Controller, Get, Post, inject, resty, type Ctx } from "@restyjs/core";
import { z } from "zod";

const byId = { params: z.object({ id: z.coerce.number() }) };
const create = { body: z.object({ title: z.string().min(1) }), status: 201 };

@Controller("/todos")
class TodoController {
    private todos = inject(TodoService);

    @Get("/:id", byId)
    get({ params }: Ctx<typeof byId>) {
        return this.todos.get(params.id); // params.id is a number
    }

    @Post("", create)
    create({ body }: Ctx<typeof create>) {
        return this.todos.create(body.title); // body is validated and typed
    }
}

const app = resty({
    controllers: { todos: TodoController },
    openapi: { info: { title: "Todos", version: "1.0.0" } }, // /openapi.json and /docs
});

export default { fetch: app.fetch }; // Bun, Deno, Workers; or serve(app) on Node
```

Start a new project in one command:

```sh
npm create @restyjs@next my-api
```

::: tip Release candidate
Resty v3 is published as `@restyjs/core@next` (3.0.0-rc.1). Version 2 stays on `latest` and is in maintenance
mode. See the [migration guide](/guide/migration) to move a v2 app.
:::

</div>
