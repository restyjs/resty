# Middleware

Resty runs on Hono, so every [Hono middleware](https://hono.dev/docs/middleware/builtin/basic-auth) works:
built-in ones, third-party ones and your own.

## Where middleware goes

```ts
import { cors } from "hono/cors";
import { logger } from "hono/logger";

// Every request, in order:
resty({ controllers, middleware: [logger(), cors()] });

// A whole controller, or one route:
@Controller("/admin")
@Use(auth)
class AdminController {
    @Post("/reindex")
    @Use(rateLimit({ limit: 1, window: 60 }))
    reindex() {}
}
```

Order: app `middleware`, then the controller's `@Use()`, then the route's `@Use()`, then validation, then your
handler.

## Writing middleware

A middleware is a Hono `MiddlewareHandler`. Call `await next()` to continue; return a `Response` or throw an
`HttpError` to stop.

```ts
import type { MiddlewareHandler } from "hono";
import { Forbidden } from "@restyjs/core";

export const onlyFromOffice: MiddlewareHandler = async (c, next) => {
    if (!c.req.header("x-office")) throw Forbidden("Office network only");
    await next();
    c.header("x-served-by", "office");
};
```

Middleware runs inside the request's scope, so `inject()`, `RequestValue` and `requestId()` work in it.

## Recipes

### CORS, security headers and timeouts

```ts
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { timeout } from "hono/timeout";

resty({
    controllers,
    middleware: [
        cors({ origin: ["https://app.example.com"], credentials: true }),
        secureHeaders(),
        timeout(10_000),
    ],
});
```

### Caching

To cache responses on the server, use [`cache()`](/guide/caching). For clients and CDNs, `etag()` gives
conditional GETs (304 Not Modified), and you can set `Cache-Control` per route:

```ts
import { etag } from "hono/etag";

resty({ controllers, middleware: [etag()] });

@Get("/catalog")
catalog({ set }: Ctx) {
    set.headers.set("cache-control", "public, max-age=60");
    return this.catalog.all();
}
```

### Compression

Most deployments compress at the proxy or CDN. To do it in the app, use `compress()` from `hono/compress`.

### Logging

`logger()` from `hono/logger` prints one line per request. For structured logs, write a small middleware that
logs `c.req.method`, `c.req.path`, `c.res.status` and `requestId()` after `await next()`.

### Documenting middleware

If a middleware enforces auth or can answer with its own status codes, wrap it with `documented()` so the OpenAPI
document shows it. See [Auth](/guide/auth#any-other-auth-middleware).
