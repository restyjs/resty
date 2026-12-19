import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import { ClientError, createClient } from "./client";
import { Controller, Delete, Get, NotFound, Patch, Post, inject, resty, type Ctx } from "./index";

const Todo = z.object({ id: z.number(), title: z.string(), done: z.boolean(), createdAt: z.date() });
type Todo = z.infer<typeof Todo>;

const byId = { params: z.object({ id: z.coerce.number().int().positive() }) };
const routes = {
    list: { query: z.object({ done: z.enum(["true", "false"]).optional(), limit: z.coerce.number().default(10) }) },
    create: { body: z.object({ title: z.string().min(1), done: z.boolean().default(false) }), status: 201 },
    update: { ...byId, body: z.object({ title: z.string().optional(), done: z.boolean().optional() }) },
    tagged: { headers: z.object({ "x-tenant": z.string() }) },
};

class Store {
    todos = new Map<number, Todo>();
    next = 1;
}

@Controller("/todos")
class TodoController {
    private store = inject(Store);

    @Get("", routes.list)
    list({ query }: Ctx<typeof routes.list>) {
        const all = [...this.store.todos.values()];
        const filtered = query.done === undefined ? all : all.filter((t) => String(t.done) === query.done);
        return filtered.slice(0, query.limit);
    }

    // Static paths before "/:id": routes match in declaration order.
    @Get("/tenant", routes.tagged)
    tenant({ headers }: Ctx<typeof routes.tagged>) {
        return { tenant: headers["x-tenant"] };
    }

    @Get("/ping")
    ping() {
        return "pong";
    }

    @Get("/:id", byId)
    get({ params }: Ctx<typeof byId>): Todo {
        const todo = this.store.todos.get(params.id);
        if (!todo) throw NotFound(`Todo ${params.id} not found`);
        return todo;
    }

    @Post("", routes.create)
    create({ body }: Ctx<typeof routes.create>): Todo {
        const todo = { id: this.store.next++, ...body, createdAt: new Date(0) };
        this.store.todos.set(todo.id, todo);
        return todo;
    }

    @Patch("/:id", routes.update)
    update({ params, body }: Ctx<typeof routes.update>) {
        const todo = { ...this.get({ params } as Ctx<typeof byId>), ...body };
        this.store.todos.set(todo.id, todo);
        return todo;
    }

    @Delete("/:id", byId)
    remove({ params }: Ctx<typeof byId>) {
        this.store.todos.delete(params.id);
    }

}

function setup() {
    const app = resty({ controllers: { todos: TodoController } });
    const api = createClient<typeof app>({
        baseUrl: "http://test.local/",
        manifest: app.manifest(),
        fetch: (req) => app.fetch(req),
    });
    return { app, api };
}

describe("typed client", () => {
    it("builds a JSON-safe manifest keyed by controller and method", () => {
        const { app } = setup();
        const manifest = app.manifest();
        expect(JSON.parse(JSON.stringify(manifest))).toEqual(manifest);
        expect(manifest.todos!.get).toEqual({ method: "GET", path: "/todos/:id" });
        expect(manifest.todos!.create).toEqual({ method: "POST", path: "/todos" });
    });

    it("round-trips create, get, update, list and delete", async () => {
        const { api } = setup();
        const created = await api.todos.create({ body: { title: "write the client" } });
        expect(created).toEqual({ id: 1, title: "write the client", done: false, createdAt: new Date(0).toISOString() });

        expect((await api.todos.get({ params: { id: created.id } })).title).toBe("write the client");
        expect(await api.todos.update({ params: { id: 1 }, body: { done: true } })).toMatchObject({ done: true });

        await api.todos.create({ body: { title: "second" } });
        expect(await api.todos.list({ query: { done: "true" } })).toHaveLength(1);
        expect(await api.todos.list()).toHaveLength(2);
        expect(await api.todos.list({ query: { limit: 1 } })).toHaveLength(1);

        expect(await api.todos.remove({ params: { id: 1 } })).toBeUndefined();
        expect(await api.todos.list()).toHaveLength(1);
    });

    it("sends schema headers and reads text responses", async () => {
        const { api } = setup();
        expect(await api.todos.tenant({ headers: { "x-tenant": "acme" } })).toEqual({ tenant: "acme" });
        expect(await api.todos.ping()).toBe("pong");
    });

    it("throws ClientError with the server's error body", async () => {
        const { api } = setup();
        const missing = await api.todos.get({ params: { id: 99 } }).catch((e: unknown) => e);
        expect(missing).toBeInstanceOf(ClientError);
        expect(missing).toMatchObject({ status: 404, body: { error: "Todo 99 not found" }, message: "404 Todo 99 not found" });

        const invalid = (await api.todos.create({ body: { title: "" } }).catch((e: unknown) => e)) as ClientError;
        expect(invalid.status).toBe(400);
        expect(invalid.body).toMatchObject({ issues: [{ in: "body", path: "title" }] });
    });

    it("adds default headers and per-call RequestInit", async () => {
        const seen: Request[] = [];
        const app = resty({ controllers: { todos: TodoController } });
        const api = createClient<typeof app>({
            baseUrl: "http://test.local/api",
            manifest: app.manifest(),
            headers: () => ({ authorization: "Bearer t0ken" }),
            fetch: (req) => {
                seen.push(req);
                return app.fetch(new Request(req.url.replace("/api", ""), req));
            },
        });
        await api.todos.list(undefined, { headers: { "x-trace": "1" } });
        expect(seen[0]!.url).toBe("http://test.local/api/todos");
        expect(seen[0]!.headers.get("authorization")).toBe("Bearer t0ken");
        expect(seen[0]!.headers.get("x-trace")).toBe("1");
    });

    it("encodes path params and rejects calls that are not routes", async () => {
        const { api, app } = setup();
        const seen: string[] = [];
        const spy = createClient<typeof app>({
            baseUrl: "http://test.local",
            manifest: app.manifest(),
            fetch: (req) => {
                seen.push(req.url);
                return new Response(null, { status: 204 });
            },
        });
        await spy.todos.remove({ params: { id: "a/b" as unknown as number } });
        expect(seen).toEqual(["http://test.local/todos/a%2Fb"]);

        // `store` is private so it is not on the client; a public non-route method would be, and fails clearly.
        const untyped = api.todos as unknown as Record<string, () => Promise<unknown>>;
        await expect(untyped.nope!()).rejects.toThrow("todos.nope is not a route in the manifest");
    });

    it("types inputs and outputs from the controllers", () => {
        const { api } = setup();

        expectTypeOf(api.todos.get).parameter(0).toEqualTypeOf<{ params: { id: number } }>();
        expectTypeOf(api.todos.create).parameter(0).toEqualTypeOf<{ body: { title: string; done?: boolean | undefined } }>();
        expectTypeOf(api.todos.get).returns.resolves.toEqualTypeOf<{ id: number; title: string; done: boolean; createdAt: string }>();
        expectTypeOf(api.todos.remove).returns.resolves.toEqualTypeOf<undefined>();
        expectTypeOf(api.todos.ping).returns.resolves.toEqualTypeOf<string>();

        // Compile-time only: these calls are never made.
        const compileOnly = (): void => {
            // @ts-expect-error params are required for this route
            void api.todos.get();
            // @ts-expect-error title must be a string
            void api.todos.create({ body: { title: 1 } });
            // @ts-expect-error there is no such controller
            void api.users;
            // @ts-expect-error private members are not routes
            void api.todos.store;
        };
        expect(compileOnly).toBeTypeOf("function");
    });
});
