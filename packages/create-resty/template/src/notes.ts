import { NotFound } from "@restyjs/core";
import { z } from "zod";

export const Note = z.object({ id: z.number().int(), text: z.string().min(1), createdAt: z.iso.datetime() });
export type Note = z.infer<typeof Note>;
export const NewNote = Note.pick({ text: true });

/** In-memory store. Swap it for a database by overriding it with a provider. */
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
