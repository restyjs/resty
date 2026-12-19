/**
 * Typed client for a resty app. Import it from `@restyjs/v3/client`: it has no
 * runtime dependency on the server code or Hono, only on types.
 *
 * ```ts
 * import type { app } from "../server/app";
 * const api = createClient<typeof app>({ baseUrl: "https://api.example.com", manifest });
 * const todo = await api.todos.get({ params: { id: 1 } }); // typed as the handler's return
 * ```
 */
import type { Controllers, Manifest, RestyApp } from "./app";
import type { RouteContext } from "./context";
import type { RouteSchemas } from "./metadata";
import type { StandardSchemaV1 } from "./standard-schema";
import type { SseEvent } from "./streaming";
import { parseSse } from "./sse-parse";
import type { WsHandlers } from "./websocket";

/**
 * The schema's input type, with any `unknown` in it (e.g. from `z.coerce.number()`)
 * replaced by the matching output type, so optional fields stay optional but
 * coerced ones are still typed.
 */
type Prefer<In, Out> = unknown extends In
    ? Out
    : In extends readonly unknown[]
      ? In
      : In extends object
        ? Out extends object
            ? { [K in keyof In]: K extends keyof Out ? Prefer<In[K], Out[K]> : In[K] }
            : In
        : In;

type SchemaInput<X> = X extends StandardSchemaV1
    ? Prefer<StandardSchemaV1.InferInput<X>, StandardSchemaV1.InferOutput<X>>
    : never;

type SchemasOf<M> = M extends (ctx: infer Ctx) => unknown
    ? Ctx extends RouteContext<infer S>
        ? S
        : Record<never, never>
    : Record<never, never>;

type Simplify<T> = { [K in keyof T]: T[K] } & {};

type Parts<S> = Extract<keyof RouteSchemas, keyof S>;
/** A part the caller may leave out: every field in it is optional (e.g. a query of optional filters). */
type OptionalPart<S, K extends keyof S> = Record<never, never> extends SchemaInput<S[K]>
    ? true
    : undefined extends SchemaInput<S[K]>
      ? true
      : false;

/** `{ params, query, headers, body }`, holding only the parts the route has schemas for. */
export type RouteInput<S> = Simplify<
    { [K in Parts<S> as OptionalPart<S, K> extends true ? never : K]: SchemaInput<S[K]> } & {
        [K in Parts<S> as OptionalPart<S, K> extends true ? K : never]?: SchemaInput<S[K]>;
    }
>;

/** The JSON a handler's return value becomes on the wire. Streaming handlers become async iterables. */
export type Jsonified<T> = T extends Response
    ? unknown
    : T extends AsyncIterable<infer Item>
      ? AsyncIterableIterator<Jsonified<Item extends SseEvent<infer D> ? D : Item>>
      : T extends void | undefined
      ? undefined
      : T extends Date
        ? string
        : T extends (infer U)[]
          ? Jsonified<U>[]
          : T extends object
            ? { [K in keyof T as T[K] extends (...args: never[]) => unknown ? never : K]: Jsonified<T[K]> }
            : T;

/** A WebSocket from the client's side: send `Send`, iterate to receive `Receive`. */
export interface ClientSocket<Send, Receive> extends AsyncIterable<Receive> {
    /** Sends a message as JSON. Messages sent before the socket opens are queued. */
    send(message: Send): void;
    close(code?: number, reason?: string): void;
    /** Resolves when the socket opens; rejects if it fails to. */
    readonly opened: Promise<void>;
    /** Resolves when the socket closes, with the close code and reason. */
    readonly closed: Promise<{ code: number; reason: string }>;
    readonly raw: WebSocket;
}

type SocketOf<R> =
    R extends WsHandlers<infer _Receive, infer Send, infer ClientSend> ? ClientSocket<ClientSend, Jsonified<Send>> : never;

type Call<M> = M extends (...args: never[]) => infer R
    ? "__ws" extends keyof Awaited<R>
        ? Record<never, never> extends RouteInput<SchemasOf<M>>
            ? (input?: RouteInput<SchemasOf<M>>) => SocketOf<Awaited<R>>
            : (input: RouteInput<SchemasOf<M>>) => SocketOf<Awaited<R>>
        : Record<never, never> extends RouteInput<SchemasOf<M>>
        ? (input?: RouteInput<SchemasOf<M>>, init?: RequestInit) => Promise<Jsonified<Awaited<R>>>
        : (input: RouteInput<SchemasOf<M>>, init?: RequestInit) => Promise<Jsonified<Awaited<R>>>
    : never;

/** One controller's routes as client calls. Every public method is listed; only routed ones can be called. */
export type ControllerClient<T> = {
    [K in keyof T as T[K] extends (...args: never[]) => unknown ? K : never]: Call<T[K]>;
};

export type Client<A> =
    A extends RestyApp<infer C>
        ? C extends Record<string, abstract new (...args: never[]) => unknown>
            ? C extends Controllers
                ? { [K in keyof C]: ControllerClient<InstanceType<C[K]>> }
                : never
            : never
        : never;

export interface ClientOptions {
    /** Where the API lives, e.g. `https://api.example.com`. */
    baseUrl: string;
    /** From `app.manifest()`: serve it, or write it to a JSON file at build time and import that. */
    manifest: Manifest | Record<string, Record<string, { method: string; path: string }>>;
    /** Swap in your own fetch, e.g. `app.fetch`-backed in tests. Defaults to the global fetch. */
    fetch?: (request: Request) => Promise<Response> | Response;
    /** Sent with every request, e.g. an Authorization header. A function is called per request. */
    headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
    /**
     * Opens WebSockets for `@Ws()` routes. Defaults to the global `WebSocket` (browsers, Node 22+, Bun, Deno).
     * Browsers can't send headers on a WebSocket, so authenticate with a cookie or a query parameter.
     */
    webSocket?: (url: string) => WebSocket;
}

/**
 * Thrown for any non-2xx response. `body` is the parsed JSON error: `{ error, issues }` by default,
 * or RFC 9457 problem details (`{ type, title, status, detail, issues }`) with `errorFormat: "problem"`.
 */
export class ClientError extends Error {
    constructor(
        public readonly status: number,
        public readonly body: unknown,
        public readonly response: Response,
    ) {
        const b = (typeof body === "object" && body ? body : {}) as { error?: unknown; detail?: unknown; title?: unknown };
        const message = String(b.error ?? b.detail ?? b.title ?? response.statusText);
        super(`${status} ${message}`);
        this.name = "ClientError";
    }
}

interface RawInput {
    params?: Record<string, unknown>;
    query?: Record<string, unknown>;
    headers?: Record<string, unknown>;
    body?: unknown;
}

function buildUrl(baseUrl: string, path: string, input: RawInput): string {
    const filled = path.replace(/:([A-Za-z0-9_]+)/g, (_, name: string) => {
        const value = input.params?.[name];
        if (value === undefined) throw new TypeError(`Missing path param "${name}" for ${path}`);
        const encoded = encodeURIComponent(String(value));
        // "." and ".." survive encoding (URLs treat %2E%2E as ".." too) and would point the call at another route.
        if (encoded === "." || encoded === "..") throw new TypeError(`Path param "${name}" can't be "${encoded}"`);
        return encoded;
    });
    const url = new URL(filled.replace(/^\//, ""), baseUrl.endsWith("/") ? baseUrl : baseUrl + "/");
    for (const [key, value] of Object.entries(input.query ?? {})) {
        if (value === undefined || value === null) continue;
        for (const v of Array.isArray(value) ? value : [value]) url.searchParams.append(key, String(v));
    }
    return url.toString();
}

/** Parses a server-sent event stream into each event's JSON data. An `error` event throws ClientError. */
async function* readEvents(response: Response): AsyncIterableIterator<unknown> {
    if (!response.body) return;
    for await (const { event, data } of parseSse(response.body)) {
        if (event === "error") throw new ClientError(500, data, response);
        yield data;
    }
}

function openSocket(ws: WebSocket): ClientSocket<unknown, unknown> {
    const queue: unknown[] = [];
    const waiting: ((r: IteratorResult<unknown>) => void)[] = [];
    let done = false;
    let resolveClosed!: (info: { code: number; reason: string }) => void;
    const closed = new Promise<{ code: number; reason: string }>((r) => (resolveClosed = r));
    const opened = new Promise<void>((resolve, reject) => {
        ws.addEventListener("open", () => resolve(), { once: true });
        ws.addEventListener("error", () => reject(new Error("WebSocket failed to open")), { once: true });
    });
    opened.catch(() => undefined); // surfaced through `opened` and iteration, not as unhandled
    const pending: string[] = [];
    ws.addEventListener("open", () => {
        for (const m of pending.splice(0)) ws.send(m);
    });
    ws.addEventListener("message", (evt: MessageEvent) => {
        let data: unknown = evt.data;
        if (typeof data === "string") {
            try {
                data = JSON.parse(data);
            } catch {
                // leave as text
            }
        }
        const next = waiting.shift();
        if (next) next({ value: data, done: false });
        else queue.push(data);
    });
    ws.addEventListener("close", (evt: CloseEvent) => {
        done = true;
        resolveClosed({ code: evt.code, reason: evt.reason });
        for (const next of waiting.splice(0)) next({ value: undefined, done: true });
    });
    return {
        send(message) {
            const text = JSON.stringify(message);
            if (ws.readyState === 1) ws.send(text);
            else pending.push(text);
        },
        close: (code, reason) => ws.close(code, reason),
        opened,
        closed,
        raw: ws,
        [Symbol.asyncIterator]() {
            return {
                next: () =>
                    queue.length > 0
                        ? Promise.resolve({ value: queue.shift(), done: false })
                        : done
                          ? Promise.resolve({ value: undefined, done: true })
                          : new Promise<IteratorResult<unknown>>((r) => waiting.push(r)),
                return: () => {
                    ws.close();
                    return Promise.resolve({ value: undefined, done: true });
                },
            };
        },
    };
}

async function parse(response: Response): Promise<unknown> {
    if (response.status === 204 || response.status === 205) return undefined;
    const type = response.headers.get("content-type") ?? "";
    if (response.ok && type.includes("text/event-stream")) return readEvents(response);
    if (type.includes("application/json") || type.includes("+json")) return response.json();
    const text = await response.text();
    return text === "" ? undefined : text;
}

/**
 * Creates a client whose shape and types come from the app's controllers.
 * Needs the app's controllers in record form: `resty({ controllers: { todos: TodoController } })`.
 */
export function createClient<A extends RestyApp>(options: ClientOptions): Client<A> {
    const doFetch = options.fetch ?? ((request: Request) => fetch(request));

    const call = async (key: string, name: string, input: RawInput = {}, init: RequestInit = {}) => {
        const route = options.manifest[key]?.[name];
        if (!route) throw new TypeError(`${key}.${name} is not a route in the manifest`);

        const headers = new Headers(
            typeof options.headers === "function" ? await options.headers() : options.headers,
        );
        for (const [k, v] of Object.entries(input.headers ?? {})) {
            if (v !== undefined) headers.set(k, String(v));
        }
        new Headers(init.headers).forEach((v, k) => headers.set(k, v));

        let body: BodyInit | undefined;
        if (input.body !== undefined) {
            if (input.body instanceof FormData || typeof input.body === "string") {
                body = input.body;
            } else {
                body = JSON.stringify(input.body);
                if (!headers.has("content-type")) headers.set("content-type", "application/json");
            }
        }

        const request = new Request(buildUrl(options.baseUrl, route.path, input), {
            ...init,
            method: route.method,
            headers,
            body,
        });
        const response = await doFetch(request);
        const parsed = await parse(response);
        if (!response.ok) throw new ClientError(response.status, parsed, response);
        return parsed;
    };

    const controllers = new Map<string, unknown>();
    return new Proxy({} as Record<string, unknown>, {
        get(_, key) {
            if (typeof key !== "string" || key === "then") return undefined;
            if (!controllers.has(key)) {
                controllers.set(
                    key,
                    new Proxy({} as Record<string, unknown>, {
                        get(__, name) {
                            if (typeof name !== "string" || name === "then") return undefined;
                            const route = options.manifest[key]?.[name] as { path: string; ws?: boolean } | undefined;
                            if (route?.ws) {
                                return (input: RawInput = {}) => {
                                    const url = buildUrl(options.baseUrl, route.path, input).replace(/^http/, "ws");
                                    return openSocket(options.webSocket ? options.webSocket(url) : new WebSocket(url));
                                };
                            }
                            return (input?: RawInput, init?: RequestInit) => call(key, name, input, init);
                        },
                    }),
                );
            }
            return controllers.get(key);
        },
    }) as Client<A>;
}
