# Caching

::: warning Experimental
Caching is new in 3.0.0-rc.2 and [experimental](/api/#experimental): its options may change with feedback.
:::

Resty has two caches: `cache()` keeps whole responses, and `Cache` keeps values inside your services. Both use an
in-memory LRU by default and can share a Redis or Valkey store across instances.

## Response caching

`cache({ ttl })` is a middleware that stores successful GET responses, so the handler runs once per path and query
string per `ttl` seconds.

```ts
import { cache, Use } from "@restyjs/core";

const listCache = cache({ ttl: 30, cacheControl: "public, max-age=30" });

@Controller("/todos")
class TodoController {
    @Get("", { response: z.array(Todo) })
    @Use(listCache)
    list() {
        return this.todos.all();
    }

    @Post("", create)
    async add({ body }: Ctx<typeof create>) {
        const todo = await this.todos.add(body);
        await listCache.invalidate("/todos"); // drop the stale list
        return todo;
    }
}
```

Responses say `X-Cache: HIT`, `MISS` or `BYPASS`, and hits carry an `Age` header. If the store fails, requests are
served as misses, so a Redis outage slows the API down instead of breaking it.

### What is never cached

- Responses other than 200, and anything but GET requests.
- Responses with `Set-Cookie`, `Cache-Control: private` or `no-store`, or a `Vary` other than `Accept-Encoding`.
- Streams (`text/event-stream`) and bodies over `maxBodySize` (1 MiB by default).
- Requests with `Authorization` or `Cookie`, because their responses may differ per user. To cache those, give a
  `key` that includes the user:

```ts
const mine = cache({ ttl: 60, key: (c) => `${auth.user(c).id}:${c.req.path}` });

@Get("/mine")
@Use(auth, mine) // the guard runs first, so the user is known
mine(ctx: Ctx) { /* ... */ }
```

Return `undefined` from `key` to skip the cache for a request.

### Options

| Option | Default | |
| --- | --- | --- |
| `ttl` | required | Seconds to keep a response |
| `store` | its own `MemoryCache` | Where responses live |
| `key(c)` | path and query | Cache key; `undefined` skips |
| `prefix` | `res:` | Prepended to every key |
| `cacheControl` | none | `Cache-Control` header for responses this middleware serves |
| `maxBodySize` | 1 MiB | Larger bodies are not cached |

## Caching values in services

`Cache` stores JSON values. Inject it anywhere:

```ts
import { Cache, inject } from "@restyjs/core";

class UserService {
    private cache = inject(Cache);
    private db = inject(Database);

    find(id: string) {
        return this.cache.wrap(`user:${id}`, () => this.db.findUser(id), 60); // 60 s
    }

    async rename(id: string, name: string) {
        await this.db.renameUser(id, name);
        await this.cache.delete(`user:${id}`);
    }
}
```

`wrap(key, load, ttl?)` returns the cached value or calls `load` and caches the result. Concurrent calls for the
same key in one process share a single `load`, so a cold key doesn't stampede your database. `get`, `set` and
`delete` are there for everything else. `undefined` is never stored.

Without a provider, `inject(Cache)` gives an in-memory cache with no default expiry. Configure it with a provider:

```ts
resty({
    controllers,
    providers: [{ provide: Cache, useValue: new Cache({ store: new RedisCache(redis), ttl: 300, prefix: "app:" }) }],
});
```

## Stores

| Store | |
| --- | --- |
| `MemoryCache({ maxEntries? })` | In-process LRU with expiry. The default |
| `RedisCache(client)` | Redis or Valkey. ioredis, Bun's `RedisClient` and iovalkey fit as they are |

```ts
import { Redis } from "ioredis";
import { cache, RedisCache } from "@restyjs/core";

const store = new RedisCache(new Redis(process.env.REDIS_URL!));
const listCache = cache({ ttl: 30, store });
```

For node-redis, adapt the client:

```ts
new RedisCache({
    get: (k) => client.get(k),
    set: (k, v, _px, ms) => client.set(k, v, ms ? { PX: Number(ms) } : {}),
    del: (k) => client.del(k),
});
```

Anything else (Memcached, a KV service, a database table) works through the `CacheStore` interface:

```ts
interface CacheStore {
    get(key: string): Awaitable<string | null | undefined>;
    set(key: string, value: string, ttlMs?: number): Awaitable<unknown>;
    delete(key: string): Awaitable<unknown>;
}
```

## HTTP caching

Server-side caching pairs well with caching in clients and CDNs. `cacheControl` sets the header on cached routes,
and `etag()` from `hono/etag` adds conditional GETs (304 Not Modified). See [Middleware](/guide/middleware#caching).
