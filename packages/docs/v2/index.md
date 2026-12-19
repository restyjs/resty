# Resty v2 (maintenance mode)

::: warning
Version 2 receives security and dependency updates only. New projects should use [v3](/guide/getting-started),
and existing apps can follow the [migration guide](/guide/migration).
:::

Version 2 is an Express-based framework with TypeScript legacy decorators and typedi. It is published as
`@restyjs/core@2` (the `latest` tag) plus plugin packages such as `@restyjs/jwt`, `@restyjs/validation` and
`@restyjs/openapi`.

```sh
npm install @restyjs/core@2 reflect-metadata
```

```ts
import "reflect-metadata";
import { resty, Controller, Get } from "@restyjs/core";

@Controller("/hello")
class HelloController {
    @Get("/")
    index() {
        return { message: "Hello World" };
    }
}

const app = resty({ controllers: [HelloController] });
app.listen(3000);
```

v2 needs `"experimentalDecorators": true` and `"emitDecoratorMetadata": true` in `tsconfig.json`.

The v2 source, examples and package READMEs are in the
[repository](https://github.com/restyjs/resty/tree/master/packages/core).
