# Errors

Throw an `HttpError` from a handler or from any service below it, and Resty turns it into a response:

```ts
import { BadRequest, Conflict, Forbidden, HttpError, NotFound, Unauthorized } from "@restyjs/core";

throw NotFound("Todo 42 not found");                // 404 { "error": "Todo 42 not found" }
throw Conflict("Email already registered");         // 409
throw BadRequest("Pick a date in the future", { field: "due" }); // 400 with extra details
throw new HttpError(402, "Upgrade your plan", { plan: "free" }, { "retry-after": "3600" });
```

| Helper | Status |
| --- | --- |
| `BadRequest(message?, details?)` | 400 |
| `Unauthorized(message?)` | 401 |
| `Forbidden(message?)` | 403 |
| `NotFound(message?)` | 404 |
| `Conflict(message?)` | 409 |
| `new HttpError(status, message, details?, headers?)` | Any |

`details` are merged into the error body, and `headers` are added to the response.

## Unexpected errors

Anything that isn't an `HttpError` answers a plain 500 with no message or stack trace, so internals don't leak.
The error goes to your `onError` callback first:

```ts
resty({
    controllers,
    onError: (error, c) => logger.error({ err: error, path: c.req.path }),
});
```

## One error shape everywhere

Validation failures, guards, rate limits, body limits, unknown routes (404), wrong methods and errors inside
[streams](/guide/streaming) all answer in the same shape. Pick it with `errorFormat`.

### `errorFormat: "json"` (default)

```json
{ "error": "Validation failed", "issues": [{ "in": "body", "path": "title", "message": "Invalid input: expected string, received undefined" }] }
```

### `errorFormat: "problem"`

[RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) problem details, as `application/problem+json`:

```ts
resty({ controllers, errorFormat: "problem" });
```

```json
{
    "type": "about:blank",
    "title": "Bad Request",
    "status": 400,
    "detail": "Validation failed",
    "issues": [{ "in": "body", "path": "title", "message": "Invalid input: expected string, received undefined" }]
}
```

The OpenAPI document describes the error schema for the format you chose, and the typed client's `ClientError`
reads either one.

## Answering like Resty in your own middleware

`errorResponse()` and `errorBody()` build an error in the app's format, for custom middleware that stops a
request:

```ts
import { errorResponse } from "@restyjs/core";

const maintenance: MiddlewareHandler = async (c, next) => {
    if (process.env.MAINTENANCE) return errorResponse("problem", 503, "Back soon");
    await next();
};
```

Throwing an `HttpError` from middleware works too, and is usually simpler.
