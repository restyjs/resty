# Limits and security

Resty's defaults are meant to be safe to deploy as they are. This page lists them and how to change them.

## Request body limit

Request bodies are capped at **1 MiB**. A larger body gets
`413 {"error":"Content Too Large","limit":1048576}`, whether it declares a `Content-Length` or streams without
one. The body isn't read past the limit.

```ts
resty({ controllers, bodyLimit: 5 * 1024 * 1024 }); // per app, or false for no cap

@Post("/upload", { bodyLimit: 50 * 1024 * 1024 })  // per route
```

The MCP endpoint has its own `mcp: { bodyLimit }`, 1 MiB by default.

## Errors don't leak

Errors that aren't `HttpError`s answer a plain 500 with no message or stack. Log them with `onError`.

## Timeouts

Use Hono's middleware: `middleware: [timeout(10_000)]` from `hono/timeout`. Streaming MCP tools stop after
`maxItems` (100) or `maxDurationMs` (30 s).

## Client IPs

`rateLimit()` reads `X-Forwarded-For` only when you set `trustProxy`, and then from the **right**, skipping the
entries your own proxies added. Entries further left come from the client and can be forged. See
[Rate limits](/guide/auth#behind-a-proxy).

## MCP and DNS rebinding

The MCP endpoint refuses browser requests from origins not listed in `allowedOrigins`. By default only
same-origin requests to a loopback host pass, so a malicious web page can't use DNS rebinding to call tools on
a server running on your laptop. See [MCP security](/guide/mcp#security).

## Cross-site WebSockets

`@Ws()` routes refuse upgrades from other origins, since browsers attach cookies to cross-site WebSocket
requests. See [WebSockets](/guide/websockets#origin-check).

## API docs script

`/docs` loads a pinned Scalar script with a Subresource Integrity hash. To avoid the CDN entirely, host it
yourself with `openapi.docsScript`, or turn the page off with `openapi.docs: false`.

## Recommended middleware

```ts
import { cors } from "hono/cors";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import { timeout } from "hono/timeout";

resty({
    controllers,
    middleware: [secureHeaders(), cors({ origin: allowedOrigins }), csrf({ origin: allowedOrigins }), timeout(15_000)],
});
```

Use `csrf()` if browsers authenticate with cookies. Token-based APIs don't need it.

## Reporting a vulnerability

See [SECURITY.md](https://github.com/restyjs/resty/blob/master/SECURITY.md).
