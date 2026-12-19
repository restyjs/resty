# Configuration

`loadEnv()` reads configuration from environment variables once at startup and checks it against a schema, so
a misconfigured deploy fails immediately with a list of everything that is wrong.

```ts
// src/env.ts
import { loadEnv } from "@restyjs/core";
import { z } from "zod";

export const env = loadEnv(
    z.object({
        NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
        PORT: z.coerce.number().default(3000),
        DATABASE_URL: z.url(),
        JWT_SECRET: z.string().min(32),
        CORS_ORIGINS: z.string().default("").transform((s) => s.split(",").filter(Boolean)),
    }),
    { file: ".env" },
);
```

`env` is typed from the schema's output: `env.PORT` is a `number` and `env.CORS_ORIGINS` a `string[]`.

## How it works

- **`.env` files.** With `file`, the file is loaded first with the runtime's own `process.loadEnvFile()` (Node
  20.12+, Bun, Deno 2), so there is no dotenv dependency. Variables already set in the environment win over the
  file, and a missing file is fine.
- **Any schema library.** Any Standard Schema works, as long as it validates synchronously. Use its coercion for
  numbers and booleans, since environment variables are strings.
- **Every problem at once.** A failure throws an `EnvError` with one line per problem:

```text
EnvError: Invalid environment:
  DATABASE_URL: Invalid URL
  JWT_SECRET: Too small: expected string to have >=32 characters
```

## Production-only requirements

Defaults keep local development easy. Refuse to start without real secrets in production:

```ts
const Env = z
    .object({ NODE_ENV: z.string().default("development"), JWT_SECRET: z.string().min(32).optional() })
    .refine((e) => e.NODE_ENV !== "production" || e.JWT_SECRET, { message: "JWT_SECRET is required in production" });
```

## Giving config to services

Provide the parsed config with an `InjectionToken`, so services can ask for it and tests can replace it:

```ts
export const CONFIG = new InjectionToken<typeof env>("config");

resty({ controllers, providers: [{ provide: CONFIG, useValue: env }] });

class Mailer {
    private config = inject(CONFIG);
}
```

## Cloudflare Workers

Workers have no `process.env` by default. Pass the bindings as the source:

```ts
import { env as bindings } from "cloudflare:workers";

export const env = loadEnv(Env, { source: bindings });
```

## Options

| Option | Default | |
| --- | --- | --- |
| `file` | none | A dotenv file to load first, if it exists |
| `source` | `process.env` | The variables to read |
