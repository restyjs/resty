import { ClientError } from "@restyjs/v3/client";
import { testApp } from "@restyjs/v3/testing";
import { expect, it } from "vitest";
import { options } from "./app";
import { TodoService } from "./todos";

const app = () => testApp({ ...options, middleware: [] });

it("creates and lists todos through the typed client", async () => {
    await using t = await app();
    const admin = t.as({ authorization: "Bearer dev-token" });

    const todo = await admin.todos.create({ body: { title: "Ship v3" } });
    expect(todo).toMatchObject({ title: "Ship v3", done: false });
    expect(await t.client.todos.list({ query: {} })).toEqual([todo]);
    expect(t.get(TodoService).list()).toHaveLength(1);
});

it("needs a token to create", async () => {
    await using t = await app();
    const error = await t.client.todos.create({ body: { title: "nope" } }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ClientError);
    expect((error as ClientError).status).toBe(401);
});

it("documents the guard in OpenAPI", async () => {
    await using t = await app();
    const doc = (await (await t.request("/openapi.json")).json()) as { components: { securitySchemes: object } };
    expect(doc.components.securitySchemes).toEqual({ bearer: { type: "http", scheme: "bearer" } });
});
