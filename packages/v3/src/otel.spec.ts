import { SpanKind, SpanStatusCode, context, propagation, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from "@opentelemetry/sdk-trace";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { Controller, Get, NotFound, Post, inject, resty, type Ctx } from "./index";
import { otel } from "./otel";

const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
const contextManager = new AsyncLocalStorageContextManager().enable();
context.setGlobalContextManager(contextManager);
propagation.setGlobalPropagator(new W3CTraceContextPropagator());
const tracer = provider.getTracer("test");

afterAll(() => {
    context.disable();
    propagation.disable();
});

class Repo {
    find(id: number) {
        // A child span, as a database client would create.
        return tracer.startActiveSpan("db.find", (span) => {
            span.end();
            if (id === 0) throw NotFound("no todo");
            return { id };
        });
    }
}

const byId = { params: z.object({ id: z.coerce.number() }) };

@Controller("/todos")
class Todos {
    repo = inject(Repo);

    @Get("/:id", byId)
    get({ params }: Ctx<typeof byId>) {
        return this.repo.find(params.id);
    }

    @Post("/boom")
    boom() {
        throw new TypeError("kaput");
    }
}

const app = resty({ controllers: [Todos], middleware: [otel({ tracer, skip: (c) => c.req.path === "/health" })] });

describe("otel()", () => {
    beforeEach(() => exporter.reset());

    it("names server spans by route and nests child spans", async () => {
        await app.request("/todos/7?x=1", { headers: { "user-agent": "vitest" } });
        const spans = exporter.getFinishedSpans();
        const server = spans.find((s) => s.kind === SpanKind.SERVER)!;
        const child = spans.find((s) => s.name === "db.find")!;
        expect(server.name).toBe("GET /todos/:id");
        expect(server.attributes).toMatchObject({
            "http.request.method": "GET",
            "http.route": "/todos/:id",
            "url.path": "/todos/7",
            "url.query": "x=1",
            "http.response.status_code": 200,
            "user_agent.original": "vitest",
        });
        expect(child.parentSpanContext?.spanId).toBe(server.spanContext().spanId);
    });

    it("continues an incoming traceparent", async () => {
        const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
        await app.request("/todos/1", { headers: { traceparent: `00-${traceId}-00f067aa0ba902b7-01` } });
        const server = exporter.getFinishedSpans().find((s) => s.kind === SpanKind.SERVER)!;
        expect(server.spanContext().traceId).toBe(traceId);
        expect(server.parentSpanContext?.spanId).toBe("00f067aa0ba902b7");
    });

    it("marks 5xx as errors but not 4xx", async () => {
        expect((await app.request("/todos/0")).status).toBe(404);
        expect((await app.request("/todos/boom", { method: "POST" })).status).toBe(500);
        const [notFound, failed] = exporter.getFinishedSpans().filter((s) => s.kind === SpanKind.SERVER);
        expect(notFound!.status.code).toBe(SpanStatusCode.UNSET);
        expect(notFound!.attributes["http.response.status_code"]).toBe(404);
        expect(failed!.name).toBe("POST /todos/boom");
        expect(failed!.status.code).toBe(SpanStatusCode.ERROR);
        expect(failed!.attributes["error.type"]).toBe("TypeError");
        expect(failed!.events.some((e) => e.name === "exception")).toBe(true);
    });

    it("leaves unmatched routes unnamed and honours skip", async () => {
        await app.request("/nope");
        await app.request("/health");
        const spans = exporter.getFinishedSpans();
        expect(spans).toHaveLength(1);
        expect(spans[0]!.name).toBe("GET");
        expect(spans[0]!.attributes["http.route"]).toBeUndefined();
    });

    it("is a no-op without a registered SDK", async () => {
        const plain = resty({ controllers: [Todos], middleware: [otel({ tracer: trace.getTracer("noop") })] });
        expect((await plain.request("/todos/3")).status).toBe(200);
    });
});
