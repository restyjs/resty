# Bookmarks API: a production-shaped resty v3 app

A multi-user API for saving, tagging and searching links. It shows the parts a real service needs on top of
routes: a database with migrations, accounts with password login, per-user data, config checked at startup,
health checks, graceful shutdown and a container image.

| Concern | How it's done |
| --- | --- |
| Database | Postgres through [Drizzle ORM](https://orm.drizzle.team). SQL migrations in `drizzle/`, applied on startup |
| Local dev and tests | [PGlite](https://pglite.dev), an embedded Postgres: no Docker or database server needed |
| Accounts | `hashPassword()` from `@restyjs/v3/password` (scrypt, OWASP parameters), and a `jwt()` guard that also signs the tokens `/auth/login` returns |
| Brute force | `rateLimit()` on register and login, 10 per minute per client IP |
| Data isolation | Every bookmark query is scoped to the signed-in user; other users' ids answer 404 |
| Pagination | Keyset (`?cursor=`), backed by a `(user_id, id)` index |
| Errors | RFC 9457 problem details (`errorFormat: "problem"`) |
| Config | `src/env.ts` checks the environment (and `.env`, if present) with `loadEnv()` and a Zod schema, and refuses to start in production without secrets |
| Operations | `/health` (liveness), `/ready` (database ping), graceful SIGTERM, security headers, a 15 s request timeout |
| Docs and agents | OpenAPI at `/openapi.json`, a reference at `/docs`, MCP tools at `/mcp` |

## Run it

```sh
pnpm install
pnpm --filter @restyjs/v3 build
pnpm dev                 # http://localhost:3000/docs, data in ./.data (PGlite)
pnpm test                # every test gets a fresh in-memory Postgres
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
  -d '{"url":"https://resty.dev","title":"Resty","tags":["typescript"]}'
curl "localhost:3000/bookmarks?tag=typescript" -H "authorization: Bearer $TOKEN"
```

## Configuration

| Variable | Default | |
| --- | --- | --- |
| `DATABASE_URL` | none (PGlite) | `postgres://...`. Required in production |
| `JWT_SECRET` | a development secret | At least 32 characters. Required in production: `openssl rand -base64 48` |
| `PORT` | 3000 | |
| `PGLITE_DIR` | `./.data` | Where PGlite stores data when `DATABASE_URL` is not set |
| `CORS_ORIGINS` | none | Comma-separated browser origins |
| `TRUSTED_PROXIES` | 0 | How many proxies sit in front of the app, so rate limits see the real client IP |
| `NODE_ENV` | development | `production` enforces the required variables |

## Deploy

The image is built from the repository root, because the app uses the workspace's `@restyjs/v3`:

```sh
docker build -f examples/v3-bookmarks/Dockerfile -t bookmarks .
docker run -e DATABASE_URL=... -e JWT_SECRET=... -p 3000:3000 bookmarks
```

It runs as the `node` user, applies migrations before it accepts traffic, reports health through `/ready`,
and drains in-flight requests on SIGTERM. Any container platform works (Fly.io, Railway, Render, Cloud Run,
Kubernetes). Point its health check at `/ready`, give it a managed Postgres, and set `TRUSTED_PROXIES=1`
behind the platform's load balancer. CI builds the image and runs this smoke test against Postgres on every
change (`.github/workflows/example.yml`).

## Changing the schema

Edit `src/db/schema.ts`, run `pnpm db:generate`, and commit the new file in `drizzle/`. It is applied on the
next start.
