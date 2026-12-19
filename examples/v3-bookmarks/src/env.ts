import { loadEnv as load } from "@restyjs/v3";
import { z } from "zod";

/** Configuration from the environment, checked once at startup so a bad deploy fails fast. */
const Env = z
    .object({
        NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
        PORT: z.coerce.number().int().positive().default(3000),
        /** postgres://... in production. Without it, an embedded Postgres (PGlite) stores data in PGLITE_DIR. */
        DATABASE_URL: z.url().optional(),
        PGLITE_DIR: z.string().default("./.data"),
        /** Signs login tokens. At least 32 characters; required in production. */
        JWT_SECRET: z.string().min(32).optional(),
        /** Comma-separated browser origins allowed by CORS. */
        CORS_ORIGINS: z.string().default(""),
    })
    .refine((env) => env.NODE_ENV !== "production" || (env.JWT_SECRET && env.DATABASE_URL), {
        message: "JWT_SECRET and DATABASE_URL are required when NODE_ENV=production",
    });

export type Env = z.infer<typeof Env>;

/** Reads `process.env`, after loading `.env` if there is one; pass `source` to check other values. */
export function loadEnv(source?: Record<string, string | undefined>): Env {
    return load(Env, source ? { source } : { file: ".env" });
}
