import { describe, expect, it } from "vitest";

// The public API, entry point by entry point. A change here is a change to what users
// can import: update API.md with it, and treat a removal or rename as a breaking change.
const API = {
    ".": [
        "BadRequest",
        "Cache",
        "Conflict",
        "Container",
        "Controller",
        "Delete",
        "EnvError",
        "Forbidden",
        "Get",
        "Head",
        "HttpError",
        "InjectionToken",
        "MemoryCache",
        "MCP_LEGACY_VERSIONS",
        "MCP_MODERN_VERSIONS",
        "MemoryRateLimitStore",
        "NotFound",
        "Options",
        "Patch",
        "Post",
        "Put",
        "RedisCache",
        "RequestValue",
        "SseEvent",
        "Unauthorized",
        "Use",
        "ValidationError",
        "Ws",
        "apiKey",
        "bearer",
        "buildOpenAPI",
        "cache",
        "clientIp",
        "currentContext",
        "documented",
        "errorBody",
        "errorResponse",
        "inject",
        "jwt",
        "loadEnv",
        "rateLimit",
        "requestId",
        "resty",
        "sse",
        "sseResponse",
        "toJSONSchema",
    ],
    "./client": ["ClientError", "createClient"],
    "./testing": ["testApp"],
    "./otel": ["otel"],
    "./password": ["hashPassword", "needsRehash", "verifyPassword"],
};

const load = {
    ".": () => import("./index"),
    "./client": () => import("./client"),
    "./testing": () => import("./testing"),
    "./otel": () => import("./otel"),
    "./password": () => import("./password"),
};

describe("public API", () => {
    for (const [entry, names] of Object.entries(API)) {
        it(`${entry} exports exactly what API.md documents`, async () => {
            const mod = await load[entry as keyof typeof load]();
            expect(Object.keys(mod).sort()).toEqual([...names].sort());
        });
    }
});
