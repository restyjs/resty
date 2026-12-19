import { resty, type Provider, type RestyOptions } from "@restyjs/v3";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { timeout } from "hono/timeout";
import { AuthController, HealthController } from "./accounts";
import { AuthOptions } from "./auth";
import { BookmarksController } from "./bookmarks";
import { DatabaseOptions } from "./db/database";
import type { Env } from "./env";

/** Configuration from the environment. Classes such as Database and AuthService need no registration. */
export function providers(env: Env): Provider[] {
    return [
        { provide: DatabaseOptions, useValue: { url: env.DATABASE_URL, pgliteDir: env.PGLITE_DIR } },
        // A fixed development secret keeps local tokens valid across restarts; production must set JWT_SECRET.
        { provide: AuthOptions, useValue: { jwtSecret: env.JWT_SECRET ?? "development-only-secret-change-me-0123456789" } },
    ];
}

export function options(env: Env) {
    return {
        // Record form: the keys name the controllers on the typed client (api.bookmarks.list()).
        controllers: { auth: AuthController, bookmarks: BookmarksController, health: HealthController },
        providers: providers(env),
        middleware: [
            secureHeaders(),
            cors({ origin: env.CORS_ORIGINS.split(",").filter(Boolean), credentials: false }),
            timeout(15_000),
        ],
        // RFC 9457 problem details for every error.
        errorFormat: "problem",
        openapi: { info: { title: "Bookmarks API", version: "1.0.0", description: "Save, tag and search links." } },
        // AI agents can list, search and save bookmarks with the user's token.
        mcp: { name: "bookmarks", version: "1.0.0", instructions: "The user's bookmarks. Pass their bearer token." },
        onError: (error: unknown) => console.error(error),
    } satisfies RestyOptions;
}

export const createApp = (env: Env) => resty(options(env));
export type App = ReturnType<typeof createApp>;
