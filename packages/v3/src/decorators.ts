import type { MiddlewareHandler } from "hono";
import type { RouteContext } from "./context";
import type { WsCtx, WsOptions } from "./websocket";
import {
    addClassMiddleware,
    addMethodMiddleware,
    addRoute,
    setController,
    type HttpMethod,
    type NoSchemas,
    type RouteOptions,
} from "./metadata";

/** Marks a class as a controller and sets the path prefix for its routes. */
export function Controller(prefix = "", options: { tags?: string[] } = {}) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return function (_target: abstract new (...args: any[]) => unknown, context: ClassDecoratorContext): void {
        setController(context.metadata, { prefix, tags: options.tags });
    };
}

/**
 * Builds a route decorator. The decorator's type requires the method's context
 * parameter to match the route's schemas, so a handler that reads a body field
 * the schema does not have fails to compile.
 */
function route(method: HttpMethod) {
    return function <const O extends RouteOptions = NoSchemas>(path = "", options?: O) {
        return function <This, R>(
            _target: (this: This, ctx: RouteContext<O>) => R,
            context: ClassMethodDecoratorContext<This, (this: This, ctx: RouteContext<O>) => R>,
        ): void {
            if (context.static || context.private) {
                throw new TypeError(`@${method} can only decorate public instance methods (${String(context.name)})`);
            }
            addRoute(context.metadata, { method, path, handler: context.name, options: (options ?? {}) as RouteOptions });
        };
    };
}

export const Get = route("GET");

/**
 * A WebSocket route. The handler validates the upgrade request like any route,
 * then returns `ctx.accept({ open, message, close })`. Messages are JSON, checked
 * against `message`, and typed on both ends. Needs the app's `websocket` option.
 *
 * ```ts
 * const room = { params: z.object({ room: z.string() }), message: ChatIn, send: ChatOut };
 *
 * @Ws("/rooms/:room", room)
 * join(ctx: WsCtx<typeof room>) {
 *     return ctx.accept({ message: (msg, socket) => socket.send({ echo: msg.text }) });
 * }
 * ```
 * @experimental May change in a minor release; see API.md.
 */
export function Ws<const O extends WsOptions = NoSchemas>(path = "", options?: O) {
    return function <This, R>(
        _target: (this: This, ctx: WsCtx<O>) => R,
        context: ClassMethodDecoratorContext<This, (this: This, ctx: WsCtx<O>) => R>,
    ): void {
        if (context.static || context.private) {
            throw new TypeError(`@Ws can only decorate public instance methods (${String(context.name)})`);
        }
        addRoute(context.metadata, {
            method: "GET",
            path,
            handler: context.name,
            options: (options ?? {}) as RouteOptions,
            websocket: true,
        });
    };
}
export const Post = route("POST");
export const Put = route("PUT");
export const Patch = route("PATCH");
export const Delete = route("DELETE");
export const Head = route("HEAD");
export const Options = route("OPTIONS");

/**
 * Runs Hono middleware before a controller's routes (on a class) or a single
 * route (on a method). Any Hono middleware works: cors, jwt, bearerAuth, etc.
 */
export function Use(...middleware: MiddlewareHandler[]) {
    return function (_target: unknown, context: ClassDecoratorContext | ClassMethodDecoratorContext): void {
        if (context.kind === "class") {
            addClassMiddleware(context.metadata, middleware);
        } else {
            addMethodMiddleware(context.metadata, context.name, middleware);
        }
    };
}
