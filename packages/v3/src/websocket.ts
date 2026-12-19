import type { Context as HonoContext, MiddlewareHandler } from "hono";
import type { UpgradeWebSocket, WSContext } from "hono/ws";
import type { RouteContext } from "./context";
import { HttpError } from "./errors";
import type { RouteSchemas } from "./metadata";
import { currentStore, runInRequest } from "./request-scope";
import type { StandardSchemaV1 } from "./standard-schema";

/** Options for a `@Ws()` route. `params`, `query` and `headers` validate the upgrade request. */
export interface WsOptions extends Omit<RouteSchemas, "body"> {
    /** Schema for messages from the client. Each message is JSON-parsed and validated before your handler sees it. */
    message?: StandardSchemaV1;
    /** Schema for messages to the client. Types `socket.send()` and the typed client. */
    send?: StandardSchemaV1;
    summary?: string;
    description?: string;
    /**
     * Browser origins allowed to open this socket. Browsers attach cookies to WebSocket
     * upgrades from any site, so without this check another site could open an authenticated
     * socket (cross-site WebSocket hijacking). Default: the same origin as the request.
     * Clients that send no Origin header, such as servers and CLIs, are always allowed.
     */
    origins?: string[];
}

type Out<S, K extends "message" | "send", Fallback> = S extends { [P in K]: infer X }
    ? X extends StandardSchemaV1
        ? StandardSchemaV1.InferOutput<X>
        : Fallback
    : Fallback;
type In<S, K extends "message" | "send", Fallback> = S extends { [P in K]: infer X }
    ? X extends StandardSchemaV1
        ? StandardSchemaV1.InferInput<X>
        : Fallback
    : Fallback;

/** One connected client, from the server's side. */
export interface WsSocket<Send> {
    /** Sends a message as JSON. */
    send(message: Send): void;
    close(code?: number, reason?: string): void;
    /** The runtime's socket context, for binary frames and anything else. */
    readonly raw: WSContext;
}

/**
 * What a `@Ws()` handler returns: callbacks for the connection's life. The
 * type parameters carry the message types to the typed client.
 */
export interface WsHandlers<Receive, Send, ClientSend = Receive> {
    open?(socket: WsSocket<Send>): void | Promise<void>;
    message?(message: Receive, socket: WsSocket<Send>): void | Promise<void>;
    close?(info: { code: number; reason: string }, socket: WsSocket<Send>): void | Promise<void>;
    /** Type-only marker for the typed client. Never set at runtime. */
    readonly __ws?: { receive: Receive; send: Send; clientSend: ClientSend };
}

/** The context of a `@Ws()` handler: the upgrade request, plus `accept()` to type the callbacks. */
export interface WsCtx<S extends WsOptions = Record<never, never>> extends RouteContext<S> {
    /** Accepts the connection. Messages and `socket.send()` are typed from the route's schemas. */
    accept(
        handlers: WsHandlers<Out<S, "message", unknown>, Out<S, "send", unknown>>,
    ): WsHandlers<Out<S, "message", unknown>, Out<S, "send", unknown>, In<S, "message", unknown>>;
}

/** Close codes from RFC 6455. */
const INVALID_PAYLOAD = 1007;
const INTERNAL_ERROR = 1011;

/**
 * Builds the Hono handler for a WebSocket route: checks the upgrade, lets the
 * controller method accept it, then validates every incoming message.
 */
export function webSocketHandler(
    upgrade: UpgradeWebSocket,
    options: WsOptions,
    makeContext: (c: HonoContext) => Promise<RouteContext>,
    handle: (ctx: WsCtx) => WsHandlers<unknown, unknown> | Promise<WsHandlers<unknown, unknown>>,
    onError: (error: unknown, c: HonoContext) => void,
): MiddlewareHandler {
    return async (c) => {
        if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
            throw new HttpError(426, "Upgrade Required", undefined, { Upgrade: "websocket" });
        }
        const origin = c.req.header("origin");
        if (origin && !(options.origins ?? [new URL(c.req.url).origin]).includes(origin)) {
            throw new HttpError(403, "Origin not allowed");
        }
        const ctx = (await makeContext(c)) as WsCtx;
        ctx.accept = (h) => h;
        const handlers = await handle(ctx);
        // Callbacks run later, outside the upgrade request's async context; re-enter it so
        // RequestValue, guards' user() and requestId() keep working.
        const store = currentStore();
        const scoped = <T>(fn: () => T): T => (store ? runInRequest(store, fn) : fn());
        const wrap = (raw: WSContext): WsSocket<unknown> => ({
            send: (message) => raw.send(JSON.stringify(message)),
            close: (code, reason) => raw.close(code, reason),
            raw,
        });
        const run = async (raw: WSContext, fn: () => void | Promise<void>) => {
            try {
                await scoped(fn);
            } catch (error) {
                onError(error, c);
                raw.close(INTERNAL_ERROR, "Internal error");
            }
        };

        return upgrade(c, {
            onOpen: (_evt, raw) => void run(raw, () => handlers.open?.(wrap(raw))),
            onMessage: (evt, raw) =>
                void run(raw, async () => {
                    let data: unknown = evt.data;
                    if (typeof data !== "string") {
                        raw.close(INVALID_PAYLOAD, "Expected a text message");
                        return;
                    }
                    try {
                        data = JSON.parse(data);
                    } catch {
                        raw.close(INVALID_PAYLOAD, "Expected JSON");
                        return;
                    }
                    if (options.message) {
                        const result = await options.message["~standard"].validate(data);
                        if (result.issues) {
                            raw.close(INVALID_PAYLOAD, `Invalid message: ${result.issues[0]?.message ?? "rejected"}`.slice(0, 120));
                            return;
                        }
                        data = result.value;
                    }
                    await handlers.message?.(data, wrap(raw));
                }),
            onClose: (evt, raw) => void run(raw, () => handlers.close?.({ code: evt.code, reason: evt.reason }, wrap(raw))),
        });
    };
}
