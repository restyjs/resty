# Performance

From the [benchmarks](https://github.com/restyjs/resty/tree/master/benchmarks) on a 4-core machine, 50
connections, Node 22:

| | GET JSON req/s | POST validated req/s |
| --- | ---: | ---: |
| Hono | 76,943 | 33,472 |
| Fastify | 73,737 | 39,911 |
| Resty v3, `requestScope: false` | 61,283 | 32,201 |
| Resty v3 | 38,614 | 27,666 |
| Express 5 | 14,936 | 12,461 |
| Resty v2 (Express) | 14,239 | 11,133 |
| NestJS (Express) | 12,812 | 10,793 |

Resty v3 is about 2.5 to 4 times faster than v2 and NestJS on Express, and close to Hono, which it is built on.

## Request scope

On Node 22, [request scope](/guide/dependency-injection#request-scope) (`AsyncLocalStorage`) is the main
per-request cost. Node 24 makes it much cheaper: running the same benchmark with
`--experimental-async-context-frame`, which is the default on Node 24, gave about 17% more on GET and 30% more
on POST.

If you don't use `RequestValue`, `currentContext()`, `requestId()` or `auth.user()` without a `ctx`, turn it off:

```ts
resty({ controllers, requestScope: false });
```

## Other tips

- Apps with no middleware at all skip Hono's middleware chain, which is worth about 20%. Prefer `@Use()` on the
  routes that need a middleware over app-wide `middleware` when only a few routes need it.
- Validation costs what your schema library costs. Valibot and ArkType are faster than Zod for hot routes.
- Bun usually serves the same app faster than Node.

## Regressions

The [Benchmarks workflow](https://github.com/restyjs/resty/blob/master/.github/workflows/bench.yml) runs v3
against Hono on Node 22 and 24 for every pull request that touches the framework, and fails if v3 drops below
35% of Hono's throughput.
