# Auth and rate limits

## Guards

`bearer()` and `apiKey()` read a credential from the request and pass it to your `verify` function. Return the
user (or client) to let the request through, or a falsy value to answer 401. Any JWT library, session store or
token introspection fits.

```ts
import { bearer, Controller, Delete, Get, Use, type Ctx } from "@restyjs/core";

interface User { id: string; name: string; role: "admin" | "member" }

export const auth = bearer<User>({
    verify: (token) => inject(Sessions).find(token), // User | undefined
    realm: "todos",
});

@Controller("/todos")
@Use(auth)
class TodoController {
    @Get()
    list(ctx: Ctx) {
        return this.todos.listFor(auth.user(ctx)); // typed as User
    }

    @Delete("/:id", byId)
    @Use(auth.where((u) => u.role === "admin", "Admins only")) // 403 otherwise
    remove(ctx: Ctx<typeof byId>) { /* ... */ }
}
```

| | |
| --- | --- |
| `bearer({ verify, realm?, bearerFormat?, name? })` | Reads `Authorization: Bearer <token>`. Answers 401 with an RFC 6750 `WWW-Authenticate` header |
| `apiKey({ verify, header?, name? })` | Reads a header, `x-api-key` by default |
| `auth.user(ctx?)` | The verified user. Throws 401 if there is none |
| `auth.find(ctx?)` | The user, or `undefined` |
| `auth.optional()` | The same guard, but anonymous requests pass. Bad credentials still get 401 |
| `auth.where(check, message?)` | Adds a check on the user; failures get 403. The user is verified only once |

`auth.user()` and `auth.find()` also work with no argument anywhere below the handler, such as in a service,
through [request scope](/guide/dependency-injection#request-scope).

### JWTs

```ts
import { jwtVerify } from "jose";

const key = new TextEncoder().encode(process.env.JWT_SECRET);

export const auth = bearer({
    verify: async (token) => (await jwtVerify(token, key).catch(() => undefined))?.payload,
    bearerFormat: "JWT",
});
```

The [bookmarks example](/examples/bookmarks) has a complete login flow with password hashing and signed tokens.

### Cookies and sessions

For cookie sessions, write a small middleware that reads the cookie with `getCookie()` from `hono/cookie`, looks
up the session and stores the user in a [`RequestValue`](/guide/dependency-injection#requestvalue). Remember that browsers send cookies cross-site: pair cookie auth with CSRF protection such as
`csrf()` from `hono/csrf`.

### Any other auth middleware

Hono's `jwt()`, `bearerAuth()` and `basicAuth()` work with `@Use()` as they are. Wrap them with `documented()` so
the OpenAPI document shows the security scheme:

```ts
import { documented } from "@restyjs/core";
import { jwt } from "hono/jwt";

const auth = documented(jwt({ secret, alg: "HS256" }), {
    security: { name: "jwt", scheme: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
    responses: { "401": { description: "Missing or invalid token" } },
});
```

## Rate limits

```ts
import { rateLimit } from "@restyjs/core";

@Controller("/auth")
@Use(rateLimit({ limit: 10, window: 60 })) // 10 requests a minute per client IP
class AuthController {}

// Per user, after the guard:
@Use(auth, rateLimit({ limit: 100, window: 60, key: (c) => auth.user(c).id }))
```

`rateLimit()` counts fixed windows. It sends the IETF `RateLimit-Policy` and `RateLimit` headers on every
response and answers 429 with `Retry-After` when the limit is reached.

| Option | |
| --- | --- |
| `limit` | Requests allowed per window |
| `window` | Window length in **seconds** |
| `key(c)` | Who is limited. Defaults to the client IP |
| `trustProxy` | `true` for one proxy in front of the app, or the number of proxies |
| `store` | Where counts live. Defaults to an in-memory `MemoryStore` |
| `skip(c)` | Return `true` to skip a request, e.g. health checks |
| `name` | Policy name in the headers |

### Behind a proxy

Without `trustProxy`, the IP is the connection's address. Behind a load balancer that is the balancer's address,
so set `trustProxy: 1` (or how many proxies there are). The IP is read that many entries from the **right** of
`X-Forwarded-For`, because entries further left were sent by the client and can be forged.

On Cloudflare Workers, use `key: (c) => c.req.header("cf-connecting-ip") ?? "unknown"`.

### Sharing limits across instances

The memory store counts per process. Implement `RateLimitStore`, a single `hit()` method, over Redis or another
shared store:

```ts
import type { RateLimitStore } from "@restyjs/core";

class RedisStore implements RateLimitStore {
    constructor(private redis: Redis) {}
    async hit(key: string, windowMs: number) {
        const window = Math.floor(Date.now() / windowMs);
        const k = `rl:${key}:${window}`;
        const count = await this.redis.incr(k);
        if (count === 1) await this.redis.pexpire(k, windowMs);
        return { count, resetAt: (window + 1) * windowMs };
    }
}
```

## Agents and auth

[MCP](/guide/mcp) tool calls run as real requests to your routes and forward the caller's `authorization` and
`cookie` headers, so guards and rate limits apply to agents exactly as they do to HTTP clients.
