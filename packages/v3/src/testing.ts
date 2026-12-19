import { resty, type Controllers, type RestyApp, type RestyOptions } from "./app";
import { createClient, type Client } from "./client";
import type { Provider, Token } from "./di";

export interface TestAppOptions {
    /** Providers that replace the app's own, e.g. a fake repository or mailer. */
    overrides?: Provider[];
    /** Headers sent with every client request, e.g. an Authorization header. */
    headers?: HeadersInit;
}

/** An app wired for tests: a typed client that calls it in memory, plus access to its services. */
export interface TestApp<C extends Controllers> extends AsyncDisposable {
    app: RestyApp<C>;
    /** Typed client calling the app in memory, no server or port. Needs controllers as a record. */
    client: Client<RestyApp<C>>;
    /** A client that sends these headers too, e.g. `t.as({ authorization: "Bearer t1" })`. */
    as(headers: HeadersInit): Client<RestyApp<C>>;
    /** Raw request, for status codes and headers: `await t.request("/todos")`. */
    request(path: string, init?: RequestInit): Promise<Response>;
    /** The instance the app uses for a token, to assert on fakes or seed data. */
    get<T>(token: Token<T>): T;
    /** Runs every `onDestroy()` hook. `await using t = await testApp(...)` calls it for you. */
    close(): Promise<void>;
}

const BASE = "http://test.local";

/**
 * Builds the app with test overrides, runs its `onInit()` hooks, and returns a
 * typed in-memory client.
 *
 * ```ts
 * await using t = await testApp({ controllers: { todos: TodoController } }, {
 *     overrides: [{ provide: TodoRepo, useValue: new FakeTodoRepo() }],
 * });
 * expect(await t.client.todos.list({})).toEqual([]);
 * ```
 */
export async function testApp<const C extends Controllers>(options: RestyOptions<C>, test: TestAppOptions = {}): Promise<TestApp<C>> {
    // Later providers win, so overrides replace the app's own.
    const app = resty({ ...options, providers: [...(options.providers ?? []), ...(test.overrides ?? [])] });
    await app.init();

    const clientWith = (extra?: HeadersInit): Client<RestyApp<C>> => {
        const headers = new Headers(test.headers);
        new Headers(extra).forEach((v, k) => headers.set(k, v));
        return createClient<RestyApp<C>>({ baseUrl: BASE, manifest: app.manifest(), fetch: (r) => app.fetch(r), headers });
    };
    const close = () => app.close();

    return {
        app,
        client: clientWith(),
        as: clientWith,
        request: async (path, init) => app.fetch(new Request(new URL(path, BASE), init)),
        get: (token) => app.container.resolve(token),
        close,
        [Symbol.asyncDispose]: close,
    };
}
