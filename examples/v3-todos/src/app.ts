import { Controller, Delete, Get, Patch, Post, Use, inject, resty, type Ctx } from "@restyjs/v3";
import { bearerAuth } from "hono/bearer-auth";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { z } from "zod";
import { NewTodo, Todo, TodoPatch, TodoService } from "./todos";

const byId = { params: z.object({ id: z.coerce.number().int().positive() }) };

const routes = {
    list: {
        query: z.object({ done: z.enum(["true", "false"]).transform((v) => v === "true").optional() }),
        response: z.array(Todo),
        summary: "List todos",
    },
    get: { ...byId, response: Todo, summary: "Get a todo" },
    create: { body: NewTodo, response: Todo, status: 201, summary: "Create a todo" },
    update: { ...byId, body: TodoPatch, response: Todo, summary: "Update a todo" },
    remove: { ...byId, summary: "Delete a todo" },
};

@Controller("/todos", { tags: ["todos"] })
export class TodoController {
    private todos = inject(TodoService);

    @Get("", routes.list)
    list({ query }: Ctx<typeof routes.list>) {
        return this.todos.list(query.done);
    }

    @Get("/:id", routes.get)
    get({ params }: Ctx<typeof routes.get>) {
        return this.todos.get(params.id);
    }

    @Post("", routes.create)
    @Use(bearerAuth({ token: process.env.API_TOKEN ?? "dev-token" }))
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

export const app = resty({
    // Record form: the keys name the controllers on the typed client (`api.todos`).
    controllers: { todos: TodoController },
    middleware: [logger(), cors()],
    openapi: {
        info: { title: "Todos", version: "1.0.0" },
        toJSONSchema: (schema) => z.toJSONSchema(schema as z.ZodType, { io: "input" }) as Record<string, unknown>,
    },
    onError: (error) => console.error(error),
});
