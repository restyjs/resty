# Resty.js

Typed HTTP APIs in TypeScript with Nest-style controllers, built on web standards.

> **Status:** v3 is a **release candidate**: `npm install @restyjs/core@next`. Version 2 stays on `latest`
> (`@restyjs/core@2`) and is in maintenance mode until 3.0.0 ships. Docs: [restyjs.github.io](https://restyjs.github.io/).

- **Standard TC39 decorators.** No `experimentalDecorators`, no `reflect-metadata`.
- **Runs anywhere `fetch` does.** Built on [Hono](https://hono.dev): Node 22+, Bun, Deno and Cloudflare Workers,
  each tested in CI.
- **One schema, many uses.** [Standard Schema](https://standardschema.dev) validators (Zod, Valibot, ArkType) drive
  validation, handler types, OpenAPI 3.1, an API reference page, a typed client and MCP tools for AI agents.
- **Batteries for production.** `inject()` DI with test overrides, guards (bearer, API key, JWT), rate limiting,
  caching, body limits, RFC 9457 errors, SSE, WebSockets, OpenTelemetry and graceful shutdown.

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
export default { fetch: app.fetch }; // Bun, Workers; or serve(app) from @hono/node-server on Node
```

## Get started

```sh
npm create @restyjs@next my-api
```

The starter is a small notes API with auth, OpenAPI docs at `/docs`, MCP tools and tests through the typed client.
To add Resty to an existing project: `npm install @restyjs/core@next hono zod`.

## Learn more

- [Documentation](https://restyjs.github.io/): guides and API reference (Markdown source in [`docs/`](./docs)).
- [`packages/v3`](./packages/v3): the package README, [API stability policy](./packages/v3/API.md),
  [changelog](./packages/v3/CHANGELOG.md) and [roadmap](./packages/v3/ROADMAP.md).
- [Migrating from v2](./packages/v3/MIGRATION.md), including running v3 inside an existing Express app.
- Examples: [v3-bookmarks](./examples/v3-bookmarks) (Postgres, JWT login, Docker) and
  [v3-todos](./examples/v3-todos) (the smallest app).

## Version 2

`@restyjs/core@2` (Express, legacy decorators and `typedi`) gets security fixes only. Its sources are in
[`packages/`](./packages) and its examples in [`examples/basic`](./examples/basic) and
[`examples/crud`](./examples/crud). New projects should start on v3.

## Contributing

`pnpm install`, then `pnpm test`. The docs site lives in [`website/`](./website)
(`cd website && pnpm install && pnpm dev`). Report security issues as described in [SECURITY.md](./SECURITY.md).

## License

MIT
