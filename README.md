# Resty.js

> **Status:** v2 (`@restyjs/core`) is in **maintenance mode**: security and dependency updates only, no new
> features. A v3 prototype built on standard decorators and a web-standard core lives in
> [`packages/v3`](./packages/v3). Feedback welcome in the issues.

> A modern, lightweight, and type-safe framework for building server-side applications with Node.js and TypeScript.

Resty.js provides a robust set of decorators and tools to build scalable APIs quickly. It integrates seamlessly with Express.js while offering a superior developer experience with Dependency Injection, declarative routing, and built-in production best practices.

## Features

- **Type-Safe**: Built with TypeScript for TypeScript.
- **Declarative Routing**: Use decorators like `@Controller`, `@Get`, `@Post` to define your API.
- **Dependency Injection**: Built-in DI container powered by `typedi`.
- **Developer Experience**:
  - 🚀 **CLI**: `resty dev` for instant hot-reloading.
  - 🛠 **VS Code Extension**: Snippets for faster coding.
  - 📦 **Modular**: Core is lightweight; optional packages for CLI, specific integrations.
- **Production Ready**:
  - Security headers (Helmet)
  - CORS support
  - Compression
  - Graceful Shutdown
  - Context-aware Request ID

## Installation

```bash
npm install @restyjs/core reflect-metadata
npm install -D @restyjs/cli typescript
```

## Quick Start

Create a `src/index.ts` file:

```typescript
import "reflect-metadata";
import { resty, Controller, Get } from "@restyjs/core";

@Controller("/hello")
class HelloController {
  @Get("/")
  index() {
    return { message: "Hello World" };
  }
}

const app = resty({
  controllers: [HelloController],
});

app.listen(3000, () => {
  console.log("Server started on http://localhost:3000");
});
```

Run it with hot reload:

```bash
npx resty dev
```

## Documentation

The v3 docs live at [restyjs.github.io/resty](https://restyjs.github.io/resty/). The pages are plain Markdown in [`docs/`](./docs); the site is built from them by
[`website/`](./website) (`cd website && pnpm install && pnpm dev`).

## Examples

Check out the [examples](./examples) directory:
- [Basic](./examples/basic): Minimal setup.
- [CRUD](./examples/crud): Full CRUD with Service layer and Dependency Injection.

## License

MIT
