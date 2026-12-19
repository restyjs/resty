# Why Resty

Resty is for people who like Nest-style controllers and services but want them on today's standards: TC39
decorators, web `Request` and `Response`, and schemas that do more than one job.

## One schema, five jobs

A route's schemas are written once with any [Standard Schema](https://standardschema.dev) library (Zod,
Valibot, ArkType and others). From them, Resty:

1. **validates and coerces** the request before your handler runs, answering 400 with a list of what failed;
2. **types the handler**, so `params.id` is a `number` after `z.coerce.number()`, and a handler whose
   parameter doesn't match its route fails to compile;
3. **documents the API** as OpenAPI 3.1, with an interactive reference page at `/docs`;
4. **types a client** with `createClient<typeof app>()`, with no code generation for types;
5. **describes tools for AI agents** over MCP, for the routes you mark with `mcp`.

## Built on web standards

- **Standard decorators.** No `experimentalDecorators`, no `emitDecoratorMetadata`, no `reflect-metadata`.
  TypeScript 5+, esbuild, tsx, Bun and Deno compile them as they are.
- **A fetch handler at the core.** Resty sits on [Hono](https://hono.dev). `app.fetch` takes a `Request` and
  returns a `Response`, so one app runs on Node, Bun, Deno and Cloudflare Workers. Every pull request runs a
  smoke test on Node 22, Node 24, Bun and Deno.
- **Every Hono middleware works**, through `@Use()` or the app's `middleware` list.

## Batteries that fit together

| | |
| --- | --- |
| Dependency injection | `inject(Service)` in a field initializer, `providers` to swap anything in tests, `onInit` and `onDestroy` hooks |
| Auth | `bearer()` and `apiKey()` guards around your own verify function, documented in OpenAPI |
| Rate limits | `rateLimit()` with IETF `RateLimit` headers and pluggable stores |
| Streaming | `async *` handlers become server-sent events, and the client gets an async iterator |
| WebSockets | `@Ws()` routes with validated messages in both directions |
| Testing | `testApp()` builds the app in memory and hands you a typed client |
| Observability | request ids, request-scoped values, OpenTelemetry server spans |
| Safe defaults | 1 MiB body limit, RFC 9457 problem details, no internals in 500s, DNS-rebinding and cross-site WebSocket protection |

## How it compares

| | Resty v3 | NestJS | Hono | Express |
| --- | --- | --- | --- | --- |
| Controllers and DI | ✓ | ✓ | | |
| Standard decorators | ✓ | legacy | n/a | n/a |
| Runs on Bun, Deno, edge | ✓ | | ✓ | |
| Validation, docs and client from one schema | ✓ | partly, with extra packages | with extra packages | |
| MCP tools from routes | built in | | | |
| GET JSON throughput ([benchmarks](/guide/performance)) | 39k to 61k req/s | 13k req/s | 77k req/s | 15k req/s |

If you want the smallest possible router, use Hono directly; Resty is Hono plus structure. If you want
controllers, services and tests that read like a Nest app without its decorators and reflection, Resty is for you.

## Status

Version 3 is a release candidate, published as `@restyjs/core@next`. Its [stable APIs](/api/) only change in a
major release; experimental ones (MCP, WebSockets, `otel()`, `documented()`) can still move in a minor release.
Version 2, the Express-based framework, is in maintenance mode. See the [migration guide](/guide/migration).
