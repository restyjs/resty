import type { StandardSchemaV1 } from "./standard-schema";

export interface LoadEnvOptions {
    /** Variables to read. Defaults to `process.env` (Node, Bun, Deno 2). On Workers, pass `c.env` or `env` from `cloudflare:workers`. */
    source?: Record<string, unknown>;
    /**
     * A dotenv file to load into `process.env` first, if it exists. Uses the runtime's own
     * `process.loadEnvFile()` (Node 20.12+, Deno 2, Bun), so no dotenv dependency.
     * Variables already set win over the file.
     */
    file?: string;
}

/** Thrown by `loadEnv()` with every problem at once, one per line. */
export class EnvError extends Error {
    constructor(readonly issues: { path: string; message: string }[]) {
        super(`Invalid environment:\n${issues.map((i) => `  ${i.path || "(root)"}: ${i.message}`).join("\n")}`);
        this.name = "EnvError";
    }
}

/**
 * Reads configuration from environment variables and checks it against a schema, once at startup,
 * so a misconfigured deploy fails immediately with a list of what is wrong. Works with any
 * Standard Schema library; use its coercion for numbers and booleans.
 *
 * ```ts
 * export const env = loadEnv(
 *     z.object({
 *         PORT: z.coerce.number().default(3000),
 *         DATABASE_URL: z.url(),
 *         JWT_SECRET: z.string().min(32),
 *     }),
 *     { file: ".env" },
 * );
 * ```
 */
export function loadEnv<S extends StandardSchemaV1>(schema: S, options: LoadEnvOptions = {}): StandardSchemaV1.InferOutput<S> {
    const proc = (globalThis as { process?: { env?: Record<string, unknown>; loadEnvFile?: (path: string) => void } }).process;
    if (options.file !== undefined && typeof proc?.loadEnvFile === "function") {
        try {
            proc.loadEnvFile(options.file);
        } catch (error) {
            if ((error as { code?: string }).code !== "ENOENT") throw error;
        }
    }
    const source = options.source ?? proc?.env ?? {};
    const result = schema["~standard"].validate({ ...source });
    if (result instanceof Promise) throw new TypeError("loadEnv: the schema must validate synchronously");
    if (result.issues) {
        throw new EnvError(
            result.issues.map((issue) => ({
                path: (issue.path ?? []).map((seg) => String(typeof seg === "object" ? seg.key : seg)).join("."),
                message: issue.message,
            })),
        );
    }
    return result.value as StandardSchemaV1.InferOutput<S>;
}
