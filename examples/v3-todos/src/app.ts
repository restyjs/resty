import { Controller, Delete, Get, Patch, Post, Use, bearer, inject, rateLimit, resty, type Ctx, type RestyOptions } from "@restyjs/v3";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { z } from "zod";
import { NewTodo, Todo, TodoPatch, TodoService } from "./todos";

const token = process.env.API_TOKEN ?? "dev-token";
/** Writes need `Authorization: Bearer <API_TOKEN>`. Swap `verify` for a JWT or session lookup. */
export const auth = bearer({ verify: (t) => (t === token ? { name: "admin" } : undefined), realm: "todos" });

const byId = { params: z.object({ id: z.coerce.number().int().positive() }) };

const routes = {
    list: {
        query: z.object({ done: z.enum(["true", "false"]).transform((v) => v === "true").optional() }),
        response: z.array(Todo),
        summary: "List todos",
        mcp: true,
    },
    get: { ...byId, response: Todo, summary: "Get a todo", mcp: true },
    create: { body: NewTodo, response: Todo, status: 201, summary: "Create a todo", mcp: true },
    update: { ...byId, body: TodoPatch, response: Todo, summary: "Update a todo", mcp: true },
    remove: { ...byId, summary: "Delete a todo", mcp: { description: "Delete a todo. This cannot be undone." } },
};

@Controller("/todos", { tags: ["todos"] })
export class TodoController {
    private todos = inject(TodoService);

    @Get("", routes.list)
    list({ query }: Ctx<typeof routes.list>) {
        return this.todos.list(query.done);
    }

    /** Live feed of changes as server-sent events. Declared before "/:id" so it matches first. */
    @Get("/changes", {
        summary: "Stream todo changes",
        // Agents get the changes made during a 10 second window.
        mcp: { name: "watch_todos", description: "Watch for todo changes for 10 seconds", maxDurationMs: 10_000 },
    })
    async *changes() {
        yield* this.todos.changes();
    }

    @Get("/:id", routes.get)
    get({ params }: Ctx<typeof routes.get>) {
        return this.todos.get(params.id);
    }

    @Post("", routes.create)
    @Use(auth, rateLimit({ limit: 30, window: 60 }))
    create({ body }: Ctx<typeof routes.create>) {
        return this.todos.create(body);
    }

    @Patch("/:id", routes.update)
    update({ params, body }: Ctx<typeof routes.update>) {
        return this.todos.update(params.id, body);
    }

    @Delete("/:id", routes.remove)
    remove({ params }: Ctx<typeof routes.remove>) {
        this.todos.remove(params.id);
    }
}

export const options = {
    // Record form: the keys name the controllers on the typed client (`api.todos`).
    controllers: { todos: TodoController },
    middleware: [logger(), cors()],
    // Zod 4 schemas convert to JSON Schema on their own. The API reference is served at /docs.
    openapi: { info: { title: "Todos", version: "1.0.0" } },
    // AI agents can use the routes marked `mcp` as tools at POST /mcp.
    mcp: { name: "todos", version: "1.0.0", instructions: "A todo list. Creating needs a bearer token." },
    onError: (error: unknown) => console.error(error),
} satisfies RestyOptions;

export const app = resty(options);
