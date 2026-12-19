# Errors

Guide: [Errors](/guide/errors).

## `HttpError`

```ts
class HttpError extends Error {
    constructor(
        status: number,
        message: string,
        details?: Record<string, unknown>, // merged into the error body
        headers?: Record<string, string>,  // added to the response
    );
}
```

## Helpers

| Function | Status | Signature |
| --- | --- | --- |
| `BadRequest` | 400 | `(message = "Bad Request", details?)` |
| `Unauthorized` | 401 | `(message = "Unauthorized")` |
| `Forbidden` | 403 | `(message = "Forbidden")` |
| `NotFound` | 404 | `(message = "Not Found")` |
| `Conflict` | 409 | `(message = "Conflict")` |

Each returns an `HttpError` to throw: `throw NotFound("Todo not found")`.

## `ValidationError`

`HttpError` with status 400, message `Validation failed` and `issues: ValidationIssue[]`.

```ts
interface ValidationIssue {
    in: "params" | "query" | "headers" | "body"; // RequestPart
    path: string;                                 // e.g. "items.0.title"; "" for the whole part
    message: string;
}
```

## Error formats

`ErrorFormat` is `"json" | "problem"`.

| | `"json"` (default) | `"problem"` (RFC 9457) |
| --- | --- | --- |
| Content type | `application/json` | `application/problem+json` |
| Body | `{ error, ...details }` | `{ type: "about:blank", title, status, detail?, ...details }` |

`detail` is left out when the message equals the status title.

## `errorBody(format, status, message, details?)`

Builds an error body in either format.

## `errorResponse(format, status, message, details?, headers?)`

Builds a full `Response` in either format, for custom middleware.
