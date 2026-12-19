import { NotFound } from "@restyjs/v3";
import { z } from "zod";

export const Todo = z.object({
    id: z.number().int(),
    title: z.string().min(1).max(200),
    done: z.boolean(),
});
export type Todo = z.infer<typeof Todo>;

export const NewTodo = Todo.pick({ title: true }).extend({ done: z.boolean().default(false) });
export const TodoPatch = Todo.pick({ title: true, done: true }).partial();

/** In-memory store. Swap it for a database-backed class with a provider. */
export class TodoService {
    private todos = new Map<number, Todo>();
    private nextId = 1;

    list(done?: boolean): Todo[] {
        const all = [...this.todos.values()];
        return done === undefined ? all : all.filter((t) => t.done === done);
    }

    get(id: number): Todo {
        const todo = this.todos.get(id);
        if (!todo) throw NotFound(`Todo ${id} not found`);
        return todo;
    }

    create(input: z.infer<typeof NewTodo>): Todo {
        const todo = { id: this.nextId++, ...input };
        this.todos.set(todo.id, todo);
        return todo;
    }

    update(id: number, patch: z.infer<typeof TodoPatch>): Todo {
        const todo = { ...this.get(id), ...patch };
        this.todos.set(id, todo);
        return todo;
    }

    remove(id: number): void {
        this.get(id);
        this.todos.delete(id);
    }
}
