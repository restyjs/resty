import { SpanKind, SpanStatusCode, context, propagation, trace, type Attributes, type Tracer } from "@opentelemetry/api";
import type { Context as HonoContext, MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";

export interface OtelOptions {
    /** Defaults to `trace.getTracer("@restyjs/v3")` from the globally registered provider. */
    tracer?: Tracer;
    /** Skip tracing for some requests, e.g. health checks. */
    skip?: (c: HonoContext) => boolean;
    /** Extra attributes for each request's span. */
    attributes?: (c: HonoContext) => Attributes;
}

const getter = {
    keys: (carrier: Headers) => {
        const keys: string[] = [];
        carrier.forEach((_v, k) => keys.push(k));
        return keys;
    },
    get: (carrier: Headers, key: string) => carrier.get(key) ?? undefined,
};

/** The route template that handled the request, e.g. `/todos/:id`. Middleware registers as ALL, routes by method. */
function routeOf(c: HonoContext): string | undefined {
    const routes = matchedRoutes(c);
    for (let i = routes.length - 1; i >= 0; i--) if (routes[i]!.method !== "ALL") return routes[i]!.path;
    return undefined;
}

/**
 * Traces every request with an OpenTelemetry server span that follows the HTTP
 * semantic conventions: named `GET /todos/:id`, with `http.route`, the status
 * code, and errors recorded. Continues incoming W3C `traceparent` traces, and
 * spans started in handlers and services (database calls, fetches, MCP tool
 * calls) nest under it.
 *
 * ```ts
 * import { otel } from "@restyjs/v3/otel";
 * resty({ controllers, middleware: [otel()] });
 * ```
 *
 * Register an SDK (e.g. `@opentelemetry/sdk-node`) at startup to export spans;
 * without one, this costs next to nothing.
 * @experimental May change in a minor release; see API.md.
 */
export function otel(options: OtelOptions = {}): MiddlewareHandler {
    const tracer = options.tracer ?? trace.getTracer("@restyjs/v3");

    return async (c, next) => {
        if (options.skip?.(c)) return next();
        const request = c.req.raw;
        const url = new URL(request.url);
        const method = request.method;
        const parent = propagation.extract(context.active(), request.headers, getter);

        const span = tracer.startSpan(
            method,
            {
                kind: SpanKind.SERVER,
                attributes: {
                    "http.request.method": method,
                    "url.path": url.pathname,
                    "url.scheme": url.protocol.slice(0, -1),
                    "server.address": url.hostname,
                    ...(url.port && { "server.port": Number(url.port) }),
                    ...(url.search && { "url.query": url.search.slice(1) }),
                    ...(request.headers.has("user-agent") && { "user_agent.original": request.headers.get("user-agent")! }),
                    ...options.attributes?.(c),
                },
            },
            parent,
        );

        try {
            await context.with(trace.setSpan(parent, span), next);
        } finally {
            const route = routeOf(c);
            if (route) {
                span.updateName(`${method} ${route}`);
                span.setAttribute("http.route", route);
            }
            const status = c.res.status;
            span.setAttribute("http.response.status_code", status);
            // Hono records a thrown error on the context even when onError turned it into a response.
            const error = c.error;
            if (error) {
                span.recordException(error);
                if (status >= 500) span.setAttribute("error.type", error.name || "Error");
            }
            if (status >= 500) {
                span.setStatus({ code: SpanStatusCode.ERROR });
                if (!error) span.setAttribute("error.type", String(status));
            }
            span.end();
        }
    };
}
