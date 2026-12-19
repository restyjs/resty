# Resty.js documentation

Resty is a TypeScript framework for HTTP APIs: controllers with standard decorators, on a web-standard core
that runs on Node, Bun, Deno and the edge. One set of schemas validates requests, types your handlers, writes
your OpenAPI document, powers a typed client and describes tools for AI agents.

These pages are the guide for **Resty v3**, published as `@restyjs/core@next`. Version 2 is in maintenance
mode; see [Resty v2](v2.md) and the [migration guide](migration.md).

## Start here

- [Why Resty](why.md): what it is for, and how it compares with NestJS, Hono and Express.
- [Getting started](getting-started.md): `npm create @restyjs@next`, or add Resty to a project by hand.
- [Runtimes and deployment](runtimes.md): Node, Bun, Deno, Workers and containers.

## Essentials

- [Controllers and routes](controllers.md): paths, the context object, responses and route order.
- [Validation](validation.md): Standard Schema for params, query, headers and body.
- [Dependency injection](dependency-injection.md): `inject()`, providers, lifecycle hooks and request scope.
- [Errors](errors.md): `HttpError`, one error shape everywhere, RFC 9457 problem details.
- [Middleware](middleware.md): any Hono middleware, and recipes.
- [Configuration](configuration.md): environment variables checked against a schema at startup.

## Features

- [OpenAPI and API docs](openapi.md), [the typed client](client.md), [auth and rate limits](auth.md),
  [caching](caching.md), [streaming](streaming.md), [WebSockets](websockets.md), [MCP for AI agents](mcp.md),
  [testing](testing.md) and [tracing](tracing.md).

## Reference

- [API reference](api/README.md): every export, with its stability level and the versioning policy.
- [Examples](examples/README.md): the starter, a todo API and a production-shaped bookmarks service.
