# OpenAPI and API docs

Turn on `openapi` and Resty serves an OpenAPI 3.1 document and an interactive API reference, generated from the
same schemas that validate requests:

```ts
const app = resty({
    controllers: { todos: TodoController },
    openapi: {
        info: { title: "Todos API", version: "1.0.0", description: "Everything about todos." },
        servers: [{ url: "https://api.example.com" }],
    },
});
```

- `GET /openapi.json` is the document.
- `GET /docs` is a [Scalar](https://scalar.com) API reference page.

Move them with `openapi: { path: "/spec.json", docs: "/reference" }`, or serve only the JSON with `docs: false`.

## What gets documented

| From | In the document |
| --- | --- |
| `params`, `query`, `headers` schemas | Parameters, using each schema's **input** type |
| `body` schema | Request body |
| `response` schema and `status` | Success response, using the **output** type |
| `summary`, `description`, `tags`, controller `tags` | Operation metadata |
| Validation | A 400 response with the error schema |
| `bearer()`, `apiKey()`, `rateLimit()`, `documented()` | `security`, `securitySchemes`, and 401, 403 and 429 responses |
| `errorFormat` | The error schema (plain JSON or problem details) |
| `async *` handlers | `text/event-stream` responses |

```ts
const routes = {
    get: {
        params: z.object({ id: z.coerce.number().int().positive() }),
        response: Todo,
        summary: "Get a todo",
        description: "Returns a single todo by id.",
        tags: ["todos"],
    },
};
```

Add `.describe()` or `.meta()` to Zod fields and the descriptions show up in the document.

## Schema libraries

Zod 4 implements [Standard JSON Schema](https://github.com/standard-schema/standard-schema), so it needs no
setup. For other libraries, pass a converter:

```ts
import { toJsonSchema } from "@valibot/to-json-schema";

resty({
    controllers,
    openapi: {
        info: { title: "Todos", version: "1.0.0" },
        toJSONSchema: (schema) => toJsonSchema(schema as never),
    },
});
```

The converter receives each schema and whether its `"input"` or `"output"` type is wanted. Return `undefined`
to fall back to Standard JSON Schema.

## Getting the document in code

```ts
const doc = app.openapi({ info: { title: "Todos", version: "1.0.0" } });
await writeFile("openapi.json", JSON.stringify(doc, null, 2));
```

Use this to commit the document, diff it in CI, or feed client generators for other languages.

## The docs page

`/docs` loads a pinned version of the Scalar reference with a
[Subresource Integrity](https://developer.mozilla.org/docs/Web/Security/Subresource_Integrity) hash, so the browser
refuses a changed CDN file. To host the script yourself:

```ts
openapi: {
    info,
    docsScript: { src: "/static/scalar.js", integrity: "sha384-..." },
}
```
