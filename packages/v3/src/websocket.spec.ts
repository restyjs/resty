import { serve, upgradeWebSocket } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from "vitest";
import { WebSocket as NodeWebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import { createClient, type ClientSocket } from "./client";
import { Controller, RequestValue, Use, Ws, apiKey, inject, resty, type WsCtx, type WsSocket } from "./index";

const ChatIn = z.object({ text: z.string().min(1) });
const ChatOut = z.object({ from: z.string(), text: z.string(), at: z.number() });
const room = { params: z.object({ room: z.string() }), message: ChatIn, send: ChatOut };

const RoomName = new RequestValue<string>("RoomName");

class Rooms {
    members = new Map<string, Set<WsSocket<z.infer<typeof ChatOut>>>>();
    log: string[] = [];
    join(name: string, s: WsSocket<z.infer<typeof ChatOut>>) {
        (this.members.get(name) ?? this.members.set(name, new Set()).get(name)!).add(s);
    }
    leave(name: string, s: WsSocket<z.infer<typeof ChatOut>>) {
        this.members.get(name)?.delete(s);
    }
    broadcast(text: string, from: string) {
        // Reads the room from request scope: callbacks run inside the upgrade request's context.
        for (const s of this.members.get(RoomName.get()) ?? []) s.send({ from, text, at: 1 });
    }
}

const auth = apiKey({ verify: (k) => (k === "secret" ? { name: "ada" } : undefined) });

@Controller("/chat")
@Use(auth)
class Chat {
    rooms = inject(Rooms);

    @Ws("/rooms/:room", room)
    join(ctx: WsCtx<typeof room>) {
        const user = auth.user(ctx);
        RoomName.set(ctx.params.room);
        return ctx.accept({
            open: (socket) => {
                this.rooms.join(ctx.params.room, socket);
                this.rooms.log.push(`open ${ctx.params.room}`);
            },
            message: (msg, socket) => {
                expectTypeOf(msg).toEqualTypeOf<{ text: string }>();
                if (msg.text === "boom") throw new Error("handler failed");
                this.rooms.broadcast(msg.text, user.name);
                void socket;
            },
            close: ({ code }, socket) => {
                this.rooms.leave(ctx.params.room, socket);
                this.rooms.log.push(`close ${code}`);
            },
        });
    }
}

const errors: unknown[] = [];
const app = resty({ controllers: { chat: Chat }, websocket: upgradeWebSocket, onError: (e) => errors.push(e) });
let server: ReturnType<typeof serve>;
let base = "";

beforeAll(async () => {
    const wss = new WebSocketServer({ noServer: true });
    await new Promise<void>((resolve) => {
        server = serve({ fetch: app.fetch, port: 0, websocket: { server: wss } }, () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const next = async <T>(it: AsyncIterator<T>) => (await it.next()).value as T;

// The global WebSocket can't send headers, so these tests use the ws package's client to pass the API key.
const authed = () =>
    createClient<typeof app>({
        baseUrl: base,
        manifest: app.manifest(),
        webSocket: (url) => new NodeWebSocket(url, { headers: { "x-api-key": "secret" } }) as unknown as WebSocket,
    });

describe("@Ws()", () => {
    it("types and validates messages both ways and broadcasts in request scope", async () => {
        const a = authed().chat.join({ params: { room: "r1" } });
        const b = authed().chat.join({ params: { room: "r1" } });
        expectTypeOf(a).toEqualTypeOf<ClientSocket<{ text: string }, { from: string; text: string; at: number }>>();
        await Promise.all([a.opened, b.opened]);
        await new Promise((r) => setTimeout(r, 20));
        const fromB = b[Symbol.asyncIterator]();
        a.send({ text: "hello" });
        expect(await next(fromB)).toEqual({ from: "ada", text: "hello", at: 1 });
        a.close();
        b.close();
        await Promise.all([a.closed, b.closed]);
    });

    it("closes with 1007 on an invalid message and 1011 when the handler throws", async () => {
        const bad = authed().chat.join({ params: { room: "r2" } });
        // @ts-expect-error text must be a string
        bad.send({ text: 42 });
        expect((await bad.closed).code).toBe(1007);

        const boom = authed().chat.join({ params: { room: "r2" } });
        boom.send({ text: "boom" });
        expect((await boom.closed).code).toBe(1011);
        expect(errors.some((e) => (e as Error).message === "handler failed")).toBe(true);
    });

    it("runs middleware and validation on the upgrade, and refuses plain GETs", async () => {
        const anon = createClient<typeof app>({
            baseUrl: base,
            manifest: app.manifest(),
            // Node 20 has no global WebSocket.
            webSocket: (url) => new NodeWebSocket(url) as unknown as WebSocket,
        }).chat.join({ params: { room: "r3" } });
        await expect(anon.opened).rejects.toThrow();
        expect((await fetch(`${base}/chat/rooms/r3`, { headers: { "x-api-key": "secret" } })).status).toBe(426);
        expect(app.manifest().chat!.join).toEqual({ method: "GET", path: "/chat/rooms/:room", ws: true });
    });

    it("refuses upgrades from other origins (cross-site WebSocket hijacking)", async () => {
        const open = (origin: string) =>
            new Promise<number | "open">((resolve) => {
                const ws = new NodeWebSocket(`${base.replace("http", "ws")}/chat/rooms/r4`, {
                    headers: { "x-api-key": "secret", origin },
                });
                ws.on("open", () => {
                    ws.close();
                    resolve("open");
                });
                ws.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
            });
        expect(await open("https://evil.example")).toBe(403);
        expect(await open(base)).toBe("open");
    });

    it("requires the websocket option and stays out of OpenAPI", () => {
        expect(() => resty({ controllers: { chat: Chat } })).toThrow("pass your runtime's upgradeWebSocket");
        const doc = app.openapi({ info: { title: "t", version: "1" } }) as { paths: object };
        expect(doc.paths).toEqual({});
    });
});
