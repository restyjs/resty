import "./metadata";

export { resty, type RestyApp, type RestyOptions, type ResolvedRoute } from "./app";
export { Controller, Get, Post, Put, Patch, Delete, Head, Options, Use, Ws } from "./decorators";
export type { WsCtx, WsHandlers, WsOptions, WsSocket } from "./websocket";
export type { RouteContext, Ctx } from "./context";
export { Container, InjectionToken, inject, type OnInit, type OnDestroy, type Provider, type Token, type Constructor } from "./di";
export {
    HttpError,
    ValidationError,
    BadRequest,
    Unauthorized,
    Forbidden,
    NotFound,
    Conflict,
    errorBody,
    errorResponse,
    type ErrorFormat,
    type ValidationIssue,
    type RequestPart,
} from "./errors";
export type { RouteOptions, RouteSchemas, HttpMethod, McpToolOptions } from "./metadata";
export { type McpOptions, MODERN_VERSIONS as MCP_MODERN_VERSIONS, LEGACY_VERSIONS as MCP_LEGACY_VERSIONS } from "./mcp";
export { buildOpenAPI, type OpenAPIOptions } from "./openapi";
export { toJSONSchema, type JSONSchema, type JSONSchemaConverter } from "./json-schema";
export type { StandardSchemaV1 } from "./standard-schema";
export { RequestValue, currentContext, requestId } from "./request-scope";
export { bearer, apiKey, type Guard, type BearerOptions, type ApiKeyOptions, type Verify, type HasContext } from "./auth";
export { rateLimit, clientIp, MemoryRateLimitStore, type RateLimitOptions, type RateLimitStore } from "./rate-limit";
export {
    cache,
    Cache,
    MemoryCache,
    RedisCache,
    type CacheStore,
    type CacheOptions,
    type ResponseCache,
    type ResponseCacheOptions,
    type RedisLike,
} from "./cache";
export {
    jwt,
    type JwtGuard,
    type JwtOptions,
    type JwtSecretOptions,
    type JwtKeyPairOptions,
    type JwtJwksOptions,
    type JwtClaims,
    type JwtKey,
} from "./jwt";
export { loadEnv, EnvError, type LoadEnvOptions } from "./config";
export { documented, type MiddlewareDocs, type SecurityScheme } from "./documented";
export { sse, SseEvent, sseResponse, type SseOptions } from "./streaming";
