import { AsyncResource } from "node:async_hooks";
import { HttpError, errorBody, type ErrorFormat } from "./errors";

/** One server-sent event with a name, id or retry hint. Yield it from a streaming handler. */
export class SseEvent<T = unknown> {
    constructor(
        public readonly data: T,
        public readonly options: { event?: string; id?: string; retry?: number } = {},
    ) {}
}

/** Wraps a value to send it as a named SSE event: `yield sse(token, { event: "token" })`. */
export const sse = <T>(data: T, options?: { event?: string; id?: string; retry?: number }) => new SseEvent(data, options);

export function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
    return value != null && typeof (value as AsyncIterable<unknown>)[Symbol.asyncIterator] === "function";
}

/** True for `async *method()` handlers, which resty serves as server-sent events. */
export function isAsyncGeneratorFunction(fn: unknown): boolean {
    return typeof fn === "function" && Object.getPrototypeOf(fn)?.constructor?.name === "AsyncGeneratorFunction";
}

function assertSingleLine(name: string, value: string | number | undefined): void {
    if (value !== undefined && /[\r\n]/.test(String(value))) throw new TypeError(`SSE ${name} must be a single line`);
}

function encodeEvent(value: unknown): string {
    const event = value instanceof SseEvent ? value : new SseEvent(value);
    const { event: name, id, retry } = event.options;
    assertSingleLine("event", name);
    assertSingleLine("id", id);
    assertSingleLine("retry", retry);
    // Data is always JSON, so a JSON string never contains a raw newline and fits one data line.
    const lines = [
        name && `event: ${name}`,
        `data: ${JSON.stringify(event.data ?? null)}`,
        id !== undefined && `id: ${id}`,
        retry !== undefined && `retry: ${retry}`,
    ];
    return lines.filter(Boolean).join("\n") + "\n\n";
}

export interface SseOptions {
    status?: number;
    headers?: Headers;
    /** Sends a comment line this often (ms) so proxies keep the connection open. Default 15000; 0 turns it off. */
    keepAlive?: number;
    /** Called with errors that are not HttpErrors, before the error event is sent. */
    onError?: (error: unknown) => void;
    /** The shape of the final `error` event's data. Default `"json"`. */
    errorFormat?: ErrorFormat;
}

/**
 * Streams an async iterable as server-sent events. Each item becomes a `data:`
 * line holding JSON. A thrown error ends the stream with an `error` event.
 * When the client disconnects, the iterator's `return()` runs, so `finally`
 * blocks in the handler can clean up.
 */
export function sseResponse(source: AsyncIterable<unknown>, options: SseOptions = {}): Response {
    const iterator = source[Symbol.asyncIterator]();
    // Run each step in the request's async context, so request-scoped values work after a yield.
    const next = AsyncResource.bind(() => iterator.next());
    const stop = AsyncResource.bind(async () => {
        await iterator.return?.();
    });
    const encoder = new TextEncoder();
    let timer: ReturnType<typeof setInterval> | undefined;

    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            const every = options.keepAlive ?? 15_000;
            if (every > 0) {
                timer = setInterval(() => {
                    try {
                        controller.enqueue(encoder.encode(": keep-alive\n\n"));
                    } catch {
                        clearInterval(timer);
                    }
                }, every);
            }
        },
        async pull(controller) {
            try {
                const { value, done } = await next();
                if (done) {
                    clearInterval(timer);
                    controller.close();
                    return;
                }
                controller.enqueue(encoder.encode(encodeEvent(value)));
            } catch (error) {
                clearInterval(timer);
                if (!(error instanceof HttpError)) options.onError?.(error);
                const body =
                    error instanceof HttpError
                        ? errorBody(options.errorFormat, error.status, error.message, error.details)
                        : errorBody(options.errorFormat, 500, "Internal Server Error");
                controller.enqueue(encoder.encode(encodeEvent(sse(body, { event: "error" }))));
                controller.close();
            }
        },
        async cancel() {
            clearInterval(timer);
            await stop();
        },
    });

    const headers = new Headers(options.headers);
    headers.set("content-type", "text/event-stream; charset=utf-8");
    headers.set("cache-control", "no-cache");
    headers.set("x-accel-buffering", "no");
    return new Response(stream, { status: options.status ?? 200, headers });
}
