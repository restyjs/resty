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
