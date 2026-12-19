# Validation

Routes validate their input with [Standard Schema](https://standardschema.dev), the shared interface that Zod,
Valibot, ArkType, Effect Schema and others implement. Use whichever library you like, or mix them.

```ts
import { z } from "zod";

const search = {
    query: z.object({
        q: z.string().min(1),
        limit: z.coerce.number().int().max(100).default(20),
    }),
};

@Get("/search", search)
search({ query }: Ctx<typeof search>) {
    query.limit; // number, defaulted to 20
}
```

## What gets validated

| Option | Input | Notes |
| --- | --- | --- |
| `params` | Path parameters | Strings on the wire; use `z.coerce.number()` for numeric ids |
| `query` | Query string | Strings, so coerce numbers and booleans |
| `headers` | Request headers | Keys are lower-case |
| `body` | Request body | Parsed by content type, see below |

Each part is validated before the handler runs, and the handler gets the schema's **output** type, so
coercions, defaults and transforms apply. All parts are checked, and every problem is reported at once.

## Validation errors

Bad input answers 400 with one issue per problem, saying which part of the request it was in:

```json
{
    "error": "Validation failed",
    "issues": [
        { "in": "params", "path": "id", "message": "Invalid input: expected number, received NaN" },
        { "in": "body", "path": "title", "message": "Too small: expected string to have >=1 characters" }
    ]
}
```

With `errorFormat: "problem"` the same issues come inside RFC 9457 problem details. See [Errors](/guide/errors).

## Other libraries

::: code-group

```ts [Valibot]
import * as v from "valibot";

const create = { body: v.object({ title: v.pipe(v.string(), v.minLength(1)) }) };
```

```ts [ArkType]
import { type } from "arktype";

const create = { body: type({ title: "string > 0" }) };
```

:::

Validation and types work with any Standard Schema library. For the [OpenAPI document](/guide/openapi), Zod 4
and other libraries that implement Standard JSON Schema need no setup; for others, pass a `toJSONSchema`
converter.

## Response schemas

`response` documents what a route returns, in OpenAPI and MCP output schemas. It isn't checked at runtime: the
handler's return type already is, by the compiler. The typed client uses the handler's return type too.

## Forms, files and text

The body is parsed by its `Content-Type`: JSON for `application/json`, an object of fields for
`multipart/form-data` and `application/x-www-form-urlencoded` (file fields are `File` objects), and a string for
`text/*`. A `body` schema validates whichever of these arrives:

```ts
const upload = {
    body: z.object({ name: z.string(), avatar: z.instanceof(File) }),
    bodyLimit: 5 * 1024 * 1024,
};

@Post("/avatar", upload)
async upload({ body }: Ctx<typeof upload>) {
    const bytes = await body.avatar.arrayBuffer();
    // ...
}
```

Malformed JSON answers 400, and a body over the [size limit](/guide/security) answers 413 before it is read.
