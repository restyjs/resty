# WebSockets

::: warning Experimental
`@Ws()` is [experimental](/api/#experimental): it may change in a minor release.
:::

`@Ws()` routes accept WebSocket connections with typed, validated messages in both directions.

```ts
import { Controller, Use, Ws, type WsCtx } from "@restyjs/core";
import { z } from "zod";

const ChatIn = z.object({ text: z.string().min(1).max(500) });
const ChatOut = z.object({ from: z.string(), text: z.string() });

const room = { params: z.object({ room: z.string() }), message: ChatIn, send: ChatOut };

@Controller("/chat")
@Use(auth)
export class ChatController {
    private rooms = inject(Rooms);

    @Ws("/rooms/:room", room)
    join(ctx: WsCtx<typeof room>) {
        const user = auth.user(ctx);
        return ctx.accept({
            open: (socket) => this.rooms.join(ctx.params.room, socket),
            message: (msg, socket) => this.rooms.broadcast(ctx.params.room, { from: user.name, text: msg.text }),
            close: (_info, socket) => this.rooms.leave(ctx.params.room, socket),
        });
    }
}
```

## Wiring up your runtime

WebSocket upgrades are runtime-specific, so pass your runtime's `upgradeWebSocket` helper to `resty()`:

::: code-group

```ts [Node]
import { serve, upgradeWebSocket } from "@hono/node-server";
import { WebSocketServer } from "ws";

const app = resty({ controllers: { chat: ChatController }, websocket: upgradeWebSocket });
serve({ fetch: app.fetch, port: 3000, websocket: { server: new WebSocketServer({ noServer: true }) } });
```

```ts [Bun]
import { upgradeWebSocket, websocket } from "@hono/bun";

const app = resty({ controllers: { chat: ChatController }, websocket: upgradeWebSocket });
Bun.serve({ port: 3000, fetch: app.fetch, websocket });
```

```ts [Deno]
import { upgradeWebSocket } from "@hono/deno";

const app = resty({ controllers: { chat: ChatController }, websocket: upgradeWebSocket });
Deno.serve({ port: 3000 }, app.fetch);
```

```ts [Cloudflare Workers]
import { upgradeWebSocket } from "@hono/cloudflare-workers";

const app = resty({ controllers: { chat: ChatController }, websocket: upgradeWebSocket });
export default { fetch: app.fetch };
```

:::

## How it behaves

- **The upgrade is a normal request.** Middleware and guards run first, and `params`, `query` and `headers` are
  validated before the connection opens. A plain GET without an upgrade gets 426.
- **Typed messages both ways.** Incoming messages are parsed as JSON and validated against `message`;
  `socket.send()` is typed by `send`. A message that fails validation closes the socket with code 1007, and a
  callback that throws closes it with 1011 after calling `onError`.
- **Request scope carries over.** Callbacks run inside the upgrade request's context, so `RequestValue`,
  `auth.user()` and `requestId()` work in them.
- **`socket.raw`** is the runtime's socket, for binary frames and anything else.

## Origin check

Browsers send cookies with WebSocket upgrades from any site, so another site could open an authenticated socket
(cross-site WebSocket hijacking). Resty refuses upgrades from other origins with 403. Allow more with the route's
`origins` option:

```ts
const room = { params: RoomParams, message: ChatIn, send: ChatOut, origins: ["https://app.example.com"] };
```

Clients that send no `Origin` header, such as servers and CLIs, always pass.

## Typed client

```ts
const chat = api.chat.join({ params: { room: "general" } });

chat.send({ text: "hi" });              // typed from ChatIn
for await (const msg of chat) {         // typed from ChatOut
    console.log(`${msg.from}: ${msg.text}`);
}
```

Browsers can't set headers on a WebSocket, so authenticate browser sockets with a cookie or a query parameter.

WebSocket routes don't appear in the OpenAPI document, since OpenAPI can't describe them.
