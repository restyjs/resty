# Bookmarks (production-shaped)

[`examples/v3-bookmarks`](https://github.com/restyjs/resty/tree/master/examples/v3-bookmarks) is a multi-user API
for saving, tagging and searching links. It shows the parts a real service needs on top of routes.

| Concern | How it's done |
| --- | --- |
| Database | Postgres through [Drizzle ORM](https://orm.drizzle.team), with SQL migrations applied on startup |
| Local dev and tests | [PGlite](https://pglite.dev), an embedded Postgres: no Docker or database server needed |
| Accounts | scrypt password hashes (OWASP parameters), HS256 JWTs from `/auth/login`, a `bearer()` guard |
| Brute force | `rateLimit()` on register and login, 10 per minute per client IP |
| Data isolation | Every bookmark query is scoped to the signed-in user; other users' ids answer 404 |
| Pagination | Keyset (`?cursor=`), backed by a `(user_id, id)` index |
| Errors | RFC 9457 problem details (`errorFormat: "problem"`) |
| Config | Environment validated with Zod; refuses to start in production without secrets |
| Operations | `/health` and `/ready`, graceful SIGTERM, security headers, a 15 s request timeout |
| Docs and agents | OpenAPI at `/openapi.json`, a reference at `/docs`, MCP tools at `/mcp` |

## Run it

```sh
git clone https://github.com/restyjs/resty && cd resty
pnpm install
pnpm --filter @restyjs/v3 build
cd examples/v3-bookmarks
pnpm dev     # http://localhost:3000/docs, data in ./.data (PGlite)
pnpm test    # every test gets a fresh in-memory Postgres
```

With Docker, against Postgres 17:

```sh
docker compose up --build
./scripts/smoke.sh http://localhost:3000
```

Try it:

```sh
curl -X POST localhost:3000/auth/register -H 'content-type: application/json' \
  -d '{"email":"ada@example.com","password":"correct horse battery"}'
TOKEN=$(curl -s -X POST localhost:3000/auth/login -H 'content-type: application/json' \
  -d '{"email":"ada@example.com","password":"correct horse battery"}' | jq -r .token)
curl -X POST localhost:3000/bookmarks -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"url":"https://github.com/restyjs/resty","title":"Resty","tags":["typescript"]}'
curl "localhost:3000/bookmarks?tag=typescript" -H "authorization: Bearer $TOKEN"
```

## Configuration

| Variable | Default | |
| --- | --- | --- |
| `DATABASE_URL` | none (PGlite) | `postgres://...`. Required in production |
| `JWT_SECRET` | a development secret | At least 32 characters. Required in production |
| `PORT` | 3000 | |
| `PGLITE_DIR` | `./.data` | Where PGlite stores data without `DATABASE_URL` |
| `CORS_ORIGINS` | none | Comma-separated browser origins |
| `TRUSTED_PROXIES` | 0 | Proxies in front of the app, so rate limits see the real client IP |
| `NODE_ENV` | development | `production` enforces the required variables |

## Deploy

The image is built from the repository root:

```sh
docker build -f examples/v3-bookmarks/Dockerfile -t bookmarks .
docker run -e DATABASE_URL=... -e JWT_SECRET=... -p 3000:3000 bookmarks
```

It runs as the `node` user, applies migrations before accepting traffic, reports readiness on `/ready` and
drains in-flight requests on SIGTERM. Point your platform's health check at `/ready`, give it a managed Postgres,
and set `TRUSTED_PROXIES=1` behind its load balancer.

## Worth reading in the source

- `src/auth.ts`: password hashing, token signing and the guard.
- `src/bookmarks.ts`: per-user queries, keyset pagination and the controller.
- `src/app.test.ts`: tests with a fresh database each, through the typed client.
