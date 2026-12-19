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

type Call<M> = M extends (...args: never[]) => infer R
    ? Record<never, never> extends RouteInput<SchemasOf<M>>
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
}

/** Thrown for any non-2xx response. `body` is the parsed JSON error, e.g. `{ error, issues }`. */
export class ClientError extends Error {
    constructor(
        public readonly status: number,
        public readonly body: unknown,
        public readonly response: Response,
    ) {
        const message =
            typeof body === "object" && body && "error" in body ? String((body as { error: unknown }).error) : response.statusText;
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
        return encodeURIComponent(String(value));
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
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += value;
            let boundary: number;
            while ((boundary = buffer.search(/\r?\n\r?\n/)) !== -1) {
                const block = buffer.slice(0, boundary);
                buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, "");
                let event = "message";
                const data: string[] = [];
                for (const line of block.split(/\r?\n/)) {
                    if (line.startsWith(":")) continue;
                    const colon = line.indexOf(":");
                    const field = colon === -1 ? line : line.slice(0, colon);
                    const val = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
                    if (field === "event") event = val;
                    else if (field === "data") data.push(val);
                }
                if (data.length === 0) continue;
                const raw = data.join("\n");
                let parsed: unknown;
                try {
                    parsed = JSON.parse(raw);
                } catch {
                    parsed = raw;
                }
                if (event === "error") throw new ClientError(500, parsed, response);
                yield parsed;
            }
        }
    } finally {
        await reader.cancel().catch(() => undefined);
    }
}

async function parse(response: Response): Promise<unknown> {
    if (response.status === 204 || response.status === 205) return undefined;
    const type = response.headers.get("content-type") ?? "";
    if (response.ok && type.includes("text/event-stream")) return readEvents(response);
    if (type.includes("application/json")) return response.json();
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
                            return (input?: RawInput, init?: RequestInit) => call(key, name, input, init);
                        },
                    }),
                );
            }
            return controllers.get(key);
        },
    }) as Client<A>;
}
