# @restyjs/core/otel <Badge type="warning" text="experimental" />

Guide: [Tracing](/guide/tracing).

## `otel(options?)`

Returns a Hono middleware that wraps each request in an OpenTelemetry server span. Needs the optional peer
dependency `@opentelemetry/api`.

| Option | Type | Default | |
| --- | --- | --- | --- |
| `tracer` | `Tracer` | `trace.getTracer("@restyjs/v3")` | Tracer from the global provider |
| `skip` | `(c) => boolean` | none | Skip tracing for some requests |
| `attributes` | `(c) => Attributes` | none | Extra span attributes |

Span name: `METHOD /route/:template`. Attributes: `http.request.method`, `http.route`, `url.path`, `url.scheme`,
`url.query`, `server.address`, `server.port`, `http.response.status_code`, and `error.type` on 5xx.
