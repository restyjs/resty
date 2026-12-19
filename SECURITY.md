# Security policy

## Supported versions

| Package                                         | Status                                           |
| ----------------------------------------------- | ------------------------------------------------ |
| `@restyjs/core` 3.x and `@restyjs/create`       | Supported. Security fixes ship as patch releases. |
| `@restyjs/core` 2.x and the v2 plugin packages  | Maintenance only: security fixes on request.      |
| Older than 2.0                                  | Not supported.                                    |

`@restyjs/core` 3.x has no runtime dependencies of its own: `hono` is a peer dependency, and `@opentelemetry/api`
an optional one. Releases are published from GitHub Actions with npm trusted publishing and carry provenance
statements, so `npm audit signatures` can check that a tarball was built from this repository.

## Reporting a vulnerability

Please don't open a public issue. Use GitHub's private vulnerability reporting instead:
the **Security** tab of this repository, then **Report a vulnerability**. You should get a first
answer within a week. Once a fix ships, the advisory is published with credit to you unless you
ask otherwise.

## What v3 does by default

- Request bodies are capped at 1 MiB (`bodyLimit`), for JSON routes and the MCP endpoint, whether or
  not the client sends `Content-Length`.
- Every route input (params, query, headers, body, WebSocket messages) passes through its schema
  before the handler sees it. Unvalidated parts are still available, but only when you ask for them.
- Errors from handlers answer `500 {"error":"Internal Server Error"}`. Stack traces and messages are
  never sent to the client.
- The `/docs` page loads a pinned Scalar build with a Subresource Integrity hash.
- Streaming MCP tools stop after `maxItems` and `maxDurationMs`.
- The MCP endpoint refuses browser origins that aren't listed, except same-origin calls to a loopback host,
  which blocks DNS rebinding.
- WebSocket upgrades from another origin are refused, which blocks cross-site WebSocket hijacking.
- `rateLimit({ trustProxy })` reads `X-Forwarded-For` from the right, so clients can't choose their own key.
- The typed client refuses `.` and `..` path params, which would otherwise point a call at another route.

Things v3 leaves to you, with recipes in packages/v3/README.md: CORS, security headers
(`hono/secure-headers`), request timeouts (`hono/timeout`), and TLS.

## Dependency alerts we accept

These open Dependabot alerts don't reach code that runs in a v3 app. They were reviewed again on
2026-12-19, before 3.0.0.

- `css-what` 7 (through `svgo`) and `fflate` 0.7.3 (through `satori`) in `website/`, which only run when the
  docs site is built from our own Markdown and fonts. css-what 8 needs a `css-select` major that svgo doesn't
  support yet.
- `glob` 10 and `minimatch` 9, through `typeorm`, which is a dev dependency of the v2 typeorm plugin.
- `@faker-js/faker` 5, pinned by `postman-collection` (v2 postman plugin). The issue is in
  `helpers.fake`, which the plugin doesn't call.
- `vitest` 3 in the `@restyjs/create` template: a path traversal in `@vitest/mocker` redirects, fixed in 4.1.11.
  Vitest 4 crashes `npm install` on npm 10 (Node 22's default), and Vitest 5's compiler can't build standard
  decorators yet, so new projects get Vitest 3 until one of those is fixed. It only affects running tests.
- `zod` 3 in the v2 packages and the v2 crud example. They declare zod 3 as a peer dependency, and
  the fix exists only in zod 4. v3 requires zod 4.6.6 or later in its own examples and template.
