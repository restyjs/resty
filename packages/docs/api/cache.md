# Caching <Badge type="warning" text="experimental" />

Guide: [Caching](/guide/caching).

## `cache(options)`

Returns a `ResponseCache`: a Hono middleware that caches successful GET responses, plus
`invalidate(pathAndQuery): Promise<void>`.

| Option | Type | Default | |
| --- | --- | --- | --- |
| `ttl` | `number` | required | Seconds to keep a response |
| `store` | `CacheStore` | its own `MemoryCache` | |
| `key` | `(c) => string \| undefined \| Promise<…>` | path and query | `undefined` skips the cache. Setting it also caches requests with `Authorization` or `Cookie` |
| `prefix` | `string` | `res:` | |
| `cacheControl` | `string` | none | `Cache-Control` for responses it serves |
| `maxBodySize` | `number` | 1 MiB | |

Headers: `X-Cache: HIT | MISS | BYPASS`, and `Age` on hits.

## `Cache`

```ts
new Cache({ store?, ttl?, prefix? })
```

| Member | |
| --- | --- |
| `get<T>(key)` | `Promise<T \| undefined>` |
| `set(key, value, ttl?)` | Stores JSON for `ttl` seconds (default: the cache's `ttl`, else no expiry) |
| `delete(key)` | |
| `wrap<T>(key, load, ttl?)` | Cached value, or `load()`'s result, cached. Concurrent loads of one key share a call |
| `store` | The `CacheStore` |

## Stores

| | |
| --- | --- |
| `new MemoryCache({ maxEntries?, now? })` | In-process LRU with expiry |
| `new RedisCache(client: RedisLike)` | Redis or Valkey; `RedisLike` is `{ get, set, del }` as in ioredis |
| `CacheStore` | `{ get(key), set(key, value, ttlMs?), delete(key) }` with string values |
