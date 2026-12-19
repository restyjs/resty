import { bearerAuth } from "hono/bearer-auth";
import * as v from "valibot";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
    Controller,
    Delete,
    Get,
    HttpError,
    InjectionToken,
    NotFound,
    Post,
    Use,
    inject,
    resty,
    type Ctx,
} from "./index";

const json = (body: unknown) => ({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
});

describe("routing", () => {
    @Controller("/users")
    class UserController {
        @Get()
        list() {
            return [{ id: 1 }];
        }

        // Routes match in the order they are declared, so static paths go before "/:id".
        @Get("/text")
        text() {
            return "plain";
        }

        @Get("/raw")
        raw() {
            return new Response("raw", { status: 418 });
        }

        @Get("/:id")
        get({ params }: Ctx) {
            return { id: params.id };
        }

        @Delete("/:id")
        remove() {}
    }

    const app = resty({ controllers: [UserController] });

    it("joins the controller prefix with route paths", async () => {
        const res = await app.request("/users");
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual([{ id: 1 }]);
    });

    it("passes path params", async () => {
        const res = await app.request("/users/42");
        expect(await res.json()).toEqual({ id: "42" });
    });

    it("answers 204 when a handler returns nothing", async () => {
        const res = await app.request("/users/1", { method: "DELETE" });
        expect(res.status).toBe(204);
        expect(await res.text()).toBe("");
    });

    it("sends strings as text and passes Responses through", async () => {
        const text = await app.request("/users/text");
        expect(text.headers.get("content-type")).toMatch(/text\/plain/);
        expect(await text.text()).toBe("plain");
        const raw = await app.request("/users/raw");
        expect(raw.status).toBe(418);
    });

    it("answers unknown paths with a JSON 404", async () => {
        const res = await app.request("/nope");
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: "Not Found" });
    });

    it("lists resolved routes", () => {
        expect(app.routes.map((r) => `${r.method} ${r.path}`)).toEqual([
            "GET /users",
            "GET /users/text",
            "GET /users/raw",
            "GET /users/:id",
            "DELETE /users/:id",
        ]);
    });

    it("works through the web-standard fetch handler", async () => {
        const res = await app.fetch(new Request("http://localhost/users/7"));
        expect(await res.json()).toEqual({ id: "7" });
    });
});

describe("validation", () => {
    const getTodo = { params: z.object({ id: z.coerce.number().int().positive() }) };
    const listTodos = { query: z.object({ limit: z.coerce.number().max(100).default(10) }) };
    const createTodo = {
        body: z.object({ title: z.string().min(1), done: z.boolean().default(false) }),
        status: 201,
    };

    @Controller("/todos")
    class TodoController {
        @Get("/:id", getTodo)
        get({ params }: Ctx<typeof getTodo>) {
            return { id: params.id, type: typeof params.id };
        }

        @Get("", listTodos)
        list({ query }: Ctx<typeof listTodos>) {
            return { limit: query.limit };
        }

        @Post("", createTodo)
        create({ body }: Ctx<typeof createTodo>) {
            return { title: body.title.toUpperCase(), done: body.done };
        }
    }

    const app = resty({ controllers: [TodoController] });

    it("hands the handler parsed, coerced values", async () => {
        const res = await app.request("/todos/5");
        expect(await res.json()).toEqual({ id: 5, type: "number" });
    });

    it("applies schema defaults to the query", async () => {
        expect(await (await app.request("/todos")).json()).toEqual({ limit: 10 });
        expect(await (await app.request("/todos?limit=3")).json()).toEqual({ limit: 3 });
    });

    it("uses the route's success status", async () => {
        const res = await app.request("/todos", json({ title: "ship v3" }));
        expect(res.status).toBe(201);
        expect(await res.json()).toEqual({ title: "SHIP V3", done: false });
    });

    it("rejects bad input with 400 and says where", async () => {
        const res = await app.request("/todos", json({ title: "" }));
        expect(res.status).toBe(400);
        const body = await res.json();
        expect(body.error).toBe("Validation failed");
        expect(body.issues).toEqual([expect.objectContaining({ in: "body", path: "title" })]);

        const bad = await app.request("/todos/-1");
        expect((await bad.json()).issues[0]).toMatchObject({ in: "params", path: "id" });
    });

    it("rejects malformed JSON with 400", async () => {
        const res = await app.request("/todos", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{nope",
        });
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: "Malformed JSON body" });
    });

    it("works with any Standard Schema library, not just Zod", async () => {
        const route = { body: v.object({ name: v.pipe(v.string(), v.minLength(2)) }) };
        @Controller("/v")
        class ValibotController {
            @Post("", route)
            create({ body }: Ctx<typeof route>) {
                return { hello: body.name };
            }
        }
        const vapp = resty({ controllers: [ValibotController] });
        expect(await (await vapp.request("/v", json({ name: "Ada" }))).json()).toEqual({ hello: "Ada" });
        expect((await vapp.request("/v", json({ name: "A" }))).status).toBe(400);
    });
});

describe("responses and errors", () => {
    const onError = vi.fn();

    @Controller()
    class ErrorController {
        @Get("/missing")
        missing() {
            throw NotFound("No such todo");
        }

        @Get("/teapot")
        teapot() {
            throw new HttpError(418, "I'm a teapot", { hint: "try coffee" });
        }

        @Get("/boom")
        boom() {
            throw new Error("secret details");
        }

        @Get("/custom")
        custom({ set }: Ctx) {
            set.status = 202;
            set.headers.set("x-request-id", "abc");
            return { accepted: true };
        }
    }

    const app = resty({ controllers: [ErrorController], onError });

    it("turns HttpError into a JSON response", async () => {
        const res = await app.request("/missing");
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: "No such todo" });
        const teapot = await app.request("/teapot");
        expect(teapot.status).toBe(418);
        expect(await teapot.json()).toEqual({ error: "I'm a teapot", hint: "try coffee" });
    });

    it("hides unexpected errors behind a 500 and reports them", async () => {
        const res = await app.request("/boom");
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: "Internal Server Error" });
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "secret details" }), expect.anything());
    });

    it("lets handlers set status and headers", async () => {
        const res = await app.request("/custom");
        expect(res.status).toBe(202);
        expect(res.headers.get("x-request-id")).toBe("abc");
    });
});

describe("dependency injection", () => {
    const Config = new InjectionToken<{ greeting: string }>("Config");

    class Clock {
        now() {
            return "real time";
        }
    }

    class GreetingService {
        private config = inject(Config);
        private clock = inject(Clock);
        greet(name: string) {
            return `${this.config.greeting}, ${name} (${this.clock.now()})`;
        }
    }

    @Controller("/greet")
    class GreetingController {
        private greetings = inject(GreetingService);

        @Get("/:name")
        greet({ params }: Ctx) {
            return { message: this.greetings.greet(params.name) };
        }
    }

    it("builds the dependency graph with inject()", async () => {
        const app = resty({
            controllers: [GreetingController],
            providers: [{ provide: Config, useValue: { greeting: "Hello" } }],
        });
        expect(await (await app.request("/greet/Ada")).json()).toEqual({ message: "Hello, Ada (real time)" });
        expect(app.container.resolve(Clock)).toBe(app.container.resolve(Clock));
    });

    it("lets tests swap any dependency", async () => {
        const app = resty({
            controllers: [GreetingController],
            providers: [
                { provide: Config, useValue: { greeting: "Hi" } },
                { provide: Clock, useValue: { now: () => "frozen" } },
            ],
        });
        expect(await (await app.request("/greet/Bo")).json()).toEqual({ message: "Hi, Bo (frozen)" });
    });

    it("fails clearly on a missing token or a cycle", () => {
        expect(() => resty({ controllers: [GreetingController] })).toThrow("No provider for InjectionToken(Config)");

        class A {
            b: unknown = inject(B);
        }
        class B {
            a: unknown = inject(A);
        }
        @Controller()
        class Cyclic {
            a = inject(A);
        }
        expect(() => resty({ controllers: [Cyclic] })).toThrow("Circular dependency: Cyclic -> A -> B -> A");
    });

    it("refuses inject() outside the container", () => {
        expect(() => inject(Clock)).toThrow(/outside of resty's container/);
    });
});

describe("middleware", () => {
    const calls: string[] = [];
    const tag = (name: string) => async (_c: unknown, next: () => Promise<void>) => {
        calls.push(name);
        await next();
    };

    @Controller("/secure")
    @Use(tag("class-1"))
    @Use(tag("class-2"))
    class SecureController {
        @Get("/open")
        open() {
            return { ok: true };
        }

        @Get("/admin")
        @Use(tag("method-1"))
        @Use(bearerAuth({ token: "s3cret" }))
        admin() {
            return { admin: true };
        }
    }

    const app = resty({ controllers: [SecureController], middleware: [tag("global")] });

    it("runs global, class and method middleware in written order", async () => {
        calls.length = 0;
        await app.request("/secure/admin", { headers: { authorization: "Bearer s3cret" } });
        expect(calls).toEqual(["global", "class-1", "class-2", "method-1"]);
        calls.length = 0;
        await app.request("/secure/open");
        expect(calls).toEqual(["global", "class-1", "class-2"]);
    });

    it("works with stock Hono middleware like bearerAuth", async () => {
        expect((await app.request("/secure/admin")).status).toBe(401);
        const ok = await app.request("/secure/admin", { headers: { authorization: "Bearer s3cret" } });
        expect(await ok.json()).toEqual({ admin: true });
    });
});

describe("controllers", () => {
    it("inherits routes from a base controller", async () => {
        @Controller()
        class Base {
            @Get("/health")
            health() {
                return { ok: true };
            }
        }
        @Controller("/v1")
        class Api extends Base {
            @Get("/me")
            me() {
                return { me: true };
            }
        }
        const app = resty({ controllers: [Api] });
        expect(app.routes.map((r) => r.path)).toEqual(["/v1/health", "/v1/me"]);
        expect((await app.request("/v1/health")).status).toBe(200);
    });

    it("refuses a class without @Controller", () => {
        class Plain {}
        expect(() => resty({ controllers: [Plain] })).toThrow("Plain is missing the @Controller() decorator");
    });
});

/** Reads a nested value from a JSON document by keys. */
const at = (doc: unknown, ...keys: string[]): unknown =>
    keys.reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], doc);

describe("openapi", () => {
    const route = {
        params: z.object({ id: z.coerce.number() }),
        query: z.object({ expand: z.string().optional() }),
        response: z.object({ id: z.number(), title: z.string() }),
        summary: "Get a todo",
    };
    const create = { body: z.object({ title: z.string() }), status: 201 };

    @Controller("/todos", { tags: ["todos"] })
    class TodoController {
        @Get("/:id", route)
        get({ params }: Ctx<typeof route>) {
            return { id: params.id, title: "x" };
        }

        @Post("", create)
        create({ body }: Ctx<typeof create>) {
            return body;
        }
    }

    const app = resty({
        controllers: [TodoController],
        // No converter: Zod 4 implements Standard JSON Schema.
        openapi: { info: { title: "Todos <&>", version: "1.0.0" } },
    });

    it("serves an OpenAPI 3.1 document built from the routes", async () => {
        const doc = await (await app.request("/openapi.json")).json();
        expect(doc.openapi).toBe("3.1.0");
        const get = doc.paths["/todos/{id}"].get;
        expect(get).toMatchObject({ operationId: "TodoController.get", summary: "Get a todo", tags: ["todos"] });
        expect(get.parameters).toEqual([
            { name: "id", in: "path", required: true, schema: expect.objectContaining({ type: "number" }) },
            { name: "expand", in: "query", required: false, schema: { type: "string" } },
        ]);
        expect(get.responses["200"].content["application/json"].schema).toMatchObject({ type: "object" });
        const post = doc.paths["/todos"].post;
        expect(post.requestBody.content["application/json"].schema.required).toEqual(["title"]);
        expect(Object.keys(post.responses)).toEqual(["201", "400"]);
        expect(JSON.stringify(doc)).not.toContain("$schema");
    });

    it("serves an API reference page that points at the document", async () => {
        const res = await app.request("/docs");
        expect(res.headers.get("content-type")).toMatch(/text\/html/);
        const html = await res.text();
        expect(html).toContain('data-url="/openapi.json"');
        expect(html).toContain("<title>Todos &lt;&amp;&gt;</title>");
    });

    it("documents request bodies as input and responses as output", () => {
        const withDefault = z.object({ done: z.boolean().default(false) });
        const route = { body: withDefault, response: withDefault };
        @Controller()
        class C {
            @Post("/x", route)
            x({ body }: Ctx<typeof route>) {
                return body;
            }
        }
        const doc = resty({ controllers: [C] }).openapi({ info: { title: "t", version: "1" } });
        const op = at(doc, "paths", "/x", "post");
        expect(at(op, "requestBody", "content", "application/json", "schema", "required")).toBeUndefined();
        expect(at(op, "responses", "200", "content", "application/json", "schema", "required")).toEqual(["done"]);
    });

    it("uses a custom converter first, and {} when a schema has no JSON Schema", () => {
        const route = { body: v.object({ name: v.string() }) };
        @Controller()
        class C {
            @Post("/v", route)
            create() {}
        }
        const app2 = resty({ controllers: [C], openapi: { info: { title: "t", version: "1" }, docs: false } });
        const bodySchema = (doc: unknown) =>
            at(doc, "paths", "/v", "post", "requestBody", "content", "application/json", "schema");
        expect(bodySchema(app2.openapi({ info: { title: "t", version: "1" } }))).toEqual({});
        const custom = app2.openapi({
            info: { title: "t", version: "1" },
            toJSONSchema: (_s, io) => ({ type: "object", description: io }),
        });
        expect(bodySchema(custom)).toEqual({
            type: "object",
            description: "input",
        });
    });

    it("can turn the docs page off", async () => {
        @Controller()
        class C {}
        const app2 = resty({ controllers: [C], openapi: { info: { title: "t", version: "1" }, docs: false } });
        expect((await app2.request("/docs")).status).toBe(404);
        expect((await app2.request("/openapi.json")).status).toBe(200);
    });
});

describe("app.fetch", () => {
    it("passes the runtime's env and execution context to middleware", async () => {
        @Controller()
        class Env {
            @Get("/env")
            env(ctx: Ctx) {
                return { region: (ctx.c.env as { REGION: string }).REGION };
            }
        }
        const app = resty({ controllers: [Env] });
        const res = await app.fetch(new Request("http://x/env"), { REGION: "eu" });
        expect(await res.json()).toEqual({ region: "eu" });
    });
});

describe("app.openapi()", () => {
    @Controller("/x")
    class X {
        @Get()
        get() {
            return 1;
        }
    }

    it("defaults to the app's openapi options and needs info otherwise", () => {
        const served = resty({ controllers: [X], openapi: { info: { title: "Served", version: "2" } } });
        expect((served.openapi() as { info: { title: string } }).info.title).toBe("Served");
        expect((served.openapi({ info: { title: "Other", version: "3" } }) as { info: { title: string } }).info.title).toBe("Other");
        expect(() => resty({ controllers: [X] }).openapi()).toThrow(/info/);
    });
});
