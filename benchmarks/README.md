# Benchmarks

Throughput and tail latency for the same two endpoints on resty v3, resty v2, Hono, Fastify, Express and NestJS:

- `GET /hello`: returns a small JSON object.
- `POST /users`: parses a JSON body, validates it with the same Zod schema, and answers 201.

```bash
pnpm --filter @restyjs/v3 build && pnpm --filter @restyjs/core build
pnpm --filter resty-benchmarks bench                 # writes RESULTS.md
DURATION=5 ONLY=v3,hono pnpm --filter resty-benchmarks bench
```

Each server runs in its own Node process, and autocannon drives it with 50 connections after a 2s warm-up.
The load generator shares the machine, so compare rows within one run rather than absolute numbers.

See [RESULTS.md](./RESULTS.md) for the latest run.

## What we learned

- **v3 is 2.5x to 4x faster than v2 and NestJS**, which both run on Express.
- **Request scope is the main cost on Node 22.** `AsyncLocalStorage` uses async hooks there, and that costs about
  a third of the throughput on tiny handlers. `requestScope: false` brings v3 to within about 20% of plain Hono, and
  level with it on validated POSTs. Node 24 switches `AsyncLocalStorage` to a much cheaper implementation.
- Optimizations that came out of this (all in `packages/v3`):
  - Run the per-request core inside the route handler when the app has no middleware, so Hono skips its
    middleware chain.
  - Create request ids lazily, using `node:crypto`'s `randomUUID`, which is several times faster than the global
    `crypto.randomUUID`.
  - Read params, query and headers lazily, and skip validation and body parsing on schema-less GETs.

## In CI

`.github/workflows/bench.yml` runs v3, v3 without request scope, and Hono on Node 22 and 24. It runs weekly, on
demand, and on PRs that touch `packages/v3/src` or this folder. Results go to the job summary. The job fails if
resty v3 falls below 35% of Hono's req/s (`MIN_RATIO_VS_HONO`). Comparing against Hono on the same runner keeps
the check stable even though shared runners are noisy.
