/**
 * A resty app as a Cloudflare Worker, for runtime/workers.ts. It is bundled with esbuild (which
 * compiles the decorators) and run in workerd, the Workers runtime, through Miniflare.
 */
import { upgradeWebSocket } from "@hono/cloudflare-workers";
import { z } from "zod";
import { Controller, Get, Post, RequestValue, Use, Ws, apiKey, inject, requestId, resty, sse, type Ctx, type WsCtx } from "../dist/index.js";

const Caller = new RequestValue<string>("Caller");

class Greeter {
    greet() {
        return `hi ${Caller.get()} (${requestId()})`;
    }
}

const create = { body: z.object({ title: z.string().min(1) }), status: 201, mcp: true };
const room = { params: z.object({ room: z.string() }), message: z.object({ text: z.string() }), send: z.object({ echo: z.string() }) };

@Controller("/todos")
@Use(apiKey({ verify: (key) => key === "secret" && { client: "worker" } }))
@Use(async (_c, next) => {
    Caller.set("worker");
    await next();
})
class Todos {
    greeter = inject(Greeter);

    @Get("/")
    list() {
        return [{ id: 1, title: "ship v3" }];
    }

    @Post("/", create)
    create({ body }: Ctx<typeof create>) {
        return { id: 2, ...body };
    }

    @Get("/greeting")
    greeting() {
        return this.greeter.greet();
    }

    /** Workers bindings reach handlers as c.env. */
    @Get("/env")
    env(ctx: Ctx) {
        return { greeting: (ctx.c.env as { GREETING: string }).GREETING };
    }

    @Get("/events")
    async *events() {
        yield sse({ n: 1 });
        yield sse({ n: 2 });
    }

    @Ws("/rooms/:room", room)
    join(ctx: WsCtx<typeof room>) {
        return ctx.accept({ message: (msg, socket) => socket.send({ echo: `${ctx.params.room}:${msg.text}` }) });
    }
}

export const app = resty({
    controllers: { todos: Todos },
    websocket: upgradeWebSocket as never,
    mcp: { name: "worker", version: "1.0.0" },
    errorFormat: "problem",
});

export default { fetch: app.fetch };
