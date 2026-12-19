# Guards and rate limits

Guide: [Auth and rate limits](../auth.md).

## `bearer<U>(options)`

| Option | Type | Default | |
| --- | --- | --- | --- |
| `verify` | `(token, c) => U \| falsy \| Promise<…>` | required | Returns the user, or a falsy value for 401. Throw an `HttpError` for a custom response |
| `realm` | `string` | none | Realm in `WWW-Authenticate` |
| `bearerFormat` | `string` | none | Docs hint, e.g. `JWT` |
| `name` | `string` | `bearer` | Security scheme name in OpenAPI |

## `apiKey<U>(options)`

| Option | Type | Default | |
| --- | --- | --- | --- |
| `verify` | `(key, c) => U \| falsy \| Promise<…>` | required | Returns the client, or a falsy value for 401 |
| `header` | `string` | `x-api-key` | Header carrying the key |
| `name` | `string` | `apiKey` | Security scheme name in OpenAPI |

## `Guard<U>`

Both return a `Guard<U>`, which is a Hono middleware plus:

| Member | |
| --- | --- |
| `user(ctx?)` | The verified user; throws 401 when there is none. Without `ctx`, reads the current request (needs request scope) |
| `find(ctx?)` | The user or `undefined` |
| `optional()` | A guard that lets anonymous requests through; bad credentials still get 401 |
| `where(check, message?)` | A guard that also requires `check(user, c)`; failures get 403 with `message` |

`ctx` can be a route context or a Hono context (`HasContext`). `Verify<U>` is the `verify` function type.

## `jwt<U>(options)`

A guard for JSON Web Tokens. New in rc.2.

| Option | Type | Default | |
| --- | --- | --- | --- |
| `secret` | `string \| () => string` | | Shared secret, at least 32 bytes. With `alg?: "HS256" \| "HS384" \| "HS512"` |
| `alg`, `publicKey`, `privateKey?` | algorithm, `JwtKey \| () => JwtKey` | | Key pair: RS, PS, ES 256/384/512 or EdDSA. `privateKey` is only needed to sign |
| `jwksUrl`, `algorithms?` | `string`, algorithms | `["RS256"]` | An identity provider's published keys; no `sign()` |
| `issuer` | `string` | none | Required `iss` |
| `audience` | `string \| string[]` | none | Required `aud` |
| `expiresIn` | `number` | 3600 | Lifetime in seconds of tokens from `sign()` |
| `user` | `(claims) => U \| falsy \| Promise<…>` | the claims | Maps claims to your user; falsy rejects |
| `name`, `realm` | `string` | `bearer` | As for `bearer()` |

Returns a `JwtGuard<U>`: a `Guard<U>` plus `sign(claims, { expiresIn? }): Promise<string>` and
`verify(token): Promise<JwtClaims | undefined>`.

## `rateLimit(options)`

| Option | Type | Default | |
| --- | --- | --- | --- |
| `limit` | `number` | required | Requests per window |
| `window` | `number` | required | Window length in **seconds** |
| `key` | `(c) => string \| Promise<string>` | client IP | Who is limited |
| `trustProxy` | `boolean \| number` | `false` | How many proxies' `X-Forwarded-For` entries to trust, read from the right |
| `store` | `RateLimitStore` | `new MemoryRateLimitStore()` | Where counts live |
| `skip` | `(c) => boolean` | none | Skip some requests |
| `name` | `string` | `default` | Policy name in the `RateLimit` headers |

Responses carry `RateLimit-Policy` and `RateLimit` headers; limited requests get 429 with `Retry-After`.

## `RateLimitStore`

```ts
interface RateLimitStore {
    hit(key: string, windowMs: number): Awaitable<{ count: number; resetAt: number /* epoch ms */ }>;
}
```

`MemoryRateLimitStore` is the in-process implementation.

## `clientIp(c, trustProxy?)`

The client's IP, from the runtime's connection info, or from `X-Forwarded-For` when `trustProxy` is set.

## `documented(middleware, docs)` (experimental)

Attaches OpenAPI docs to any middleware and returns it.

```ts
interface MiddlewareDocs {
    security?: { name: string; scheme: SecurityScheme; scopes?: string[]; optional?: boolean };
    responses?: Record<string, { description: string; headers?: Record<string, unknown> }>;
}
```

`SecurityScheme` is an OpenAPI security scheme object: `http`, `apiKey`, `oauth2`, `openIdConnect` or `mutualTLS`.
