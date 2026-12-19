# Tracing (OpenTelemetry)

::: warning Experimental
`otel()` follows OpenTelemetry's HTTP semantic conventions, which may still change, so it is
[experimental](/api/#experimental).
:::

```sh
npm install @opentelemetry/api @opentelemetry/sdk-node @opentelemetry/exporter-trace-otlp-http
```

```ts
import { otel } from "@restyjs/core/otel";

resty({ controllers, middleware: [otel()] });
```

Each request gets a server span that follows the OpenTelemetry HTTP conventions:

- named after the route template, such as `GET /todos/:id`, with `http.route`;
- `http.request.method`, `url.path`, `http.response.status_code`;
- `error.type` and the recorded exception on 5xx responses.

Incoming W3C `traceparent` headers are continued, and spans your services start (database calls, outgoing
fetches, [MCP](/guide/mcp#tracing) tool calls) nest under the request's span.

## Exporting spans

`@opentelemetry/api` is an optional peer dependency. Without a registered SDK, `otel()` costs next to nothing.
Register one before the app starts:

```ts
// instrumentation.ts, loaded first (e.g. node --import ./instrumentation.ts)
import { NodeSDK } from "@opentelemetry/sdk-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";

new NodeSDK({
    serviceName: "todos-api",
    traceExporter: new OTLPTraceExporter(), // OTEL_EXPORTER_OTLP_ENDPOINT, default http://localhost:4318
}).start();
```

## Options

```ts
otel({
    tracer: trace.getTracer("todos-api"),          // default: the global provider's "@restyjs/v3" tracer
    skip: (c) => c.req.path === "/health",          // don't trace health checks
    attributes: (c) => ({ "tenant.id": c.req.header("x-tenant") ?? "none" }),
});
```

## Request ids and logs

Every request also has an id (`X-Request-Id`, available from `requestId()`). Put it in your logs alongside the
trace id so you can jump from a log line to a trace.
