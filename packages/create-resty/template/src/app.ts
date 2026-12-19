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
    // Record form: the keys name the controllers on the typed client (`client.notes`).
    controllers: { notes: NotesController },
    middleware: [cors()],
    openapi: { info: { title: "Notes API", version: "0.1.0" } }, // /openapi.json and /docs
    mcp: { name: "notes", version: "0.1.0" }, // routes marked `mcp` are AI agent tools at POST /mcp
    onError: (error: unknown) => console.error(error),
} satisfies RestyOptions;

export const app = resty(options);
