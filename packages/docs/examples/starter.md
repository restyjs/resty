# Starter: notes API

```sh
npm create @restyjs@next my-api
cd my-api && npm install
npm run dev   # http://localhost:3000, API docs at /docs
npm test
```

The [template](https://github.com/restyjs/resty/tree/master/packages/create-resty/template) is four files:

| File | |
| --- | --- |
| `src/notes.ts` | Zod schemas and an in-memory `NoteStore` service |
| `src/app.ts` | The controller, the `bearer()` guard and the app options |
| `src/server.ts` | Starts the server on Node, with graceful shutdown |
| `src/app.test.ts` | Tests through the typed client, in memory |

## The service

```ts
// src/notes.ts
import { NotFound } from "@restyjs/core";
import { z } from "zod";

export const Note = z.object({ id: z.number().int(), text: z.string().min(1), createdAt: z.iso.datetime() });
export type Note = z.infer<typeof Note>;
export const NewNote = Note.pick({ text: true });

export class NoteStore {
    private notes = new Map<number, Note>();
    private nextId = 1;

    list(): Note[] {
        return [...this.notes.values()];
    }

    get(id: number): Note {
        const note = this.notes.get(id);
        if (!note) throw NotFound(`Note ${id} not found`);
        return note;
    }

    create(input: z.infer<typeof NewNote>): Note {
        const note = { id: this.nextId++, text: input.text, createdAt: new Date().toISOString() };
        this.notes.set(note.id, note);
        return note;
    }

    remove(id: number): void {
        this.get(id);
        this.notes.delete(id);
    }
}
```

## The controller and app

```ts
// src/app.ts
import { Controller, Delete, Get, Post, Use, bearer, inject, resty, type Ctx, type RestyOptions } from "@restyjs/core";
import { cors } from "hono/cors";
import { z } from "zod";
import { NewNote, Note, NoteStore } from "./notes";

const token = process.env.API_TOKEN ?? "dev-token";
/** Writes need `Authorization: Bearer <API_TOKEN>`. Swap `verify` for your JWT or session check. */
export const auth = bearer({ verify: (t) => (t === token ? { name: "admin" } : undefined) });

const byId = { params: z.object({ id: z.coerce.number().int().positive() }) };
const routes = {
    list: { response: z.array(Note), summary: "List notes", mcp: true },
    get: { ...byId, response: Note, summary: "Get a note", mcp: true },
    create: { body: NewNote, response: Note, status: 201, summary: "Create a note" },
    remove: { ...byId, summary: "Delete a note" },
};

@Controller("/notes", { tags: ["notes"] })
export class NotesController {
    private store = inject(NoteStore);

    @Get("", routes.list)
    list() {
        return this.store.list();
    }

    @Get("/:id", routes.get)
    get({ params }: Ctx<typeof routes.get>) {
        return this.store.get(params.id);
    }

    @Post("", routes.create)
    @Use(auth)
    create({ body }: Ctx<typeof routes.create>) {
        return this.store.create(body);
    }

    @Delete("/:id", routes.remove)
    @Use(auth)
    remove({ params }: Ctx<typeof routes.remove>) {
        this.store.remove(params.id);
    }
}

export const options = {
    controllers: { notes: NotesController },
    middleware: [cors()],
    openapi: { info: { title: "Notes API", version: "0.1.0" } }, // /openapi.json and /docs
    mcp: { name: "notes", version: "0.1.0" }, // routes marked `mcp` are AI agent tools at POST /mcp
    onError: (error: unknown) => console.error(error),
} satisfies RestyOptions;

export const app = resty(options);
```

## The tests

```ts
// src/app.test.ts
import { ClientError } from "@restyjs/core/client";
import { testApp } from "@restyjs/core/testing";
import { expect, it } from "vitest";
import { options } from "./app";

const setup = () => testApp(options, { headers: { authorization: "Bearer dev-token" } });

it("creates, reads and deletes a note", async () => {
    await using t = await setup();
    const note = await t.client.notes.create({ body: { text: "Hello" } });
    expect(await t.client.notes.get({ params: { id: note.id } })).toEqual(note);
    await t.client.notes.remove({ params: { id: note.id } });
    expect(await t.client.notes.list({})).toEqual([]);
});

it("rejects invalid input and unknown ids", async () => {
    await using t = await setup();
    const invalid = await t.client.notes.create({ body: { text: "" } }).catch((e: unknown) => e);
    expect((invalid as ClientError).status).toBe(400);
    expect((await t.request("/notes/99")).status).toBe(404);
});

it("needs a token to write", async () => {
    await using t = await testApp(options);
    expect((await t.request("/notes", { method: "POST", body: "{}" })).status).toBe(401);
});
```

## Where to go from here

- Replace `NoteStore` with a database: see [lifecycle hooks](/guide/dependency-injection#lifecycle-hooks) and the
  [bookmarks example](/examples/bookmarks).
- Replace the static token with real users: see [JWTs](/guide/auth#jwts).
- Connect an agent to `/mcp`: see [MCP](/guide/mcp#trying-it).
