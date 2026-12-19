# Streaming (server-sent events)

Write a handler as an async generator and each `yield` becomes a
[server-sent event](https://developer.mozilla.org/docs/Web/API/Server-sent_events). It's a good fit for AI token
streams, progress updates and live feeds.

```ts
import { sse, type Ctx } from "@restyjs/core";
import { z } from "zod";

const chat = { query: z.object({ prompt: z.string().min(1) }) };

@Controller("/ai")
class AiController {
    private llm = inject(Llm);

    @Get("/chat", chat)
    async *chat({ query }: Ctx<typeof chat>) {
        for await (const token of this.llm.stream(query.prompt)) {
            yield { token };                            // data: {"token":"Hel"}
        }
        yield sse({ done: true }, { event: "end" });    // event: end
    }
}
```

## How it behaves

- **Event data is always JSON.** Wrap a value with `sse(data, { event, id, retry })` to name the event, set its
  id or send a reconnection hint.
- **Validation and guards run first.** Input is checked before the stream starts, so bad requests still get a
  normal 400.
- **Errors end the stream with an `error` event.** `HttpError` messages are passed through; anything else
  becomes `Internal Server Error` and goes to `onError`. The event's data uses the app's `errorFormat`.
- **Disconnects stop the generator,** so `finally` blocks run and you can release resources.
- **Keep-alive comments** go out every 15 seconds, so proxies don't close an idle stream.
- **Request scope survives `yield`:** `RequestValue`, `auth.user()` and `requestId()` keep working.

```ts
@Get("/jobs/:id/progress", byId)
async *progress({ params }: Ctx<typeof byId>) {
    const sub = this.jobs.subscribe(params.id);
    try {
        for await (const update of sub) yield sse(update, { id: String(update.seq) });
    } finally {
        sub.close(); // runs when the client goes away
    }
}
```

## Consuming a stream

### With the typed client

Streaming routes return an `AsyncIterableIterator` of the yielded type:

```ts
for await (const event of await api.ai.chat({ query: { prompt: "Hello" } })) {
    if ("token" in event) process.stdout.write(event.token);
}
```

### In the browser

```ts
const source = new EventSource("/ai/chat?prompt=Hello");
source.onmessage = (e) => console.log(JSON.parse(e.data).token);
source.addEventListener("end", () => source.close());
```

## Streaming outside a handler

`sseResponse(iterable, options)` turns any async iterable into an SSE `Response`, for use in custom middleware or
plain Hono routes.

## As an MCP tool

A streaming route marked `mcp` is also an agent tool: its items are collected into one result, with progress
notifications along the way. See [MCP](/guide/mcp#streaming-tools).
