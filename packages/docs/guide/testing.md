# Testing

`testApp()` from `@restyjs/core/testing` builds your app in memory with fakes swapped in and hands you the
[typed client](/guide/client). No port is opened, so tests run in parallel and fast.

```ts
import { testApp } from "@restyjs/core/testing";
import { expect, it } from "vitest";
import { options } from "./app";

it("creates a todo and sends mail", async () => {
    const mailer = new FakeMailer();
    await using t = await testApp(options, {
        overrides: [{ provide: Mailer, useValue: mailer }],
        headers: { authorization: "Bearer test-token" },
    });

    const todo = await t.client.todos.create({ body: { title: "Ship v3" } }); // typed
    expect(todo.title).toBe("Ship v3");
    expect(mailer.sent).toHaveLength(1);
    expect(t.get(TodoRepo).count()).toBe(1);
});
```

Export your app's options (not only the app) so tests can build a fresh app each time:

```ts
// app.ts
export const options = { controllers: { todos: TodoController }, /* ... */ } satisfies RestyOptions;
export const app = resty(options);
```

## What you get

| | |
| --- | --- |
| `t.client` | Typed client calling the app in memory |
| `t.as(headers)` | A client that also sends these headers, e.g. another user's token |
| `t.request(path, init?)` | A raw request, for status codes and headers |
| `t.get(Token)` | The instance the app uses, to assert on fakes or seed data |
| `t.app` | The app itself |
| `t.close()` | Runs `onDestroy()` hooks; `await using` calls it for you |

`testApp()` runs `onInit()` hooks before returning.

## Status codes and errors

```ts
it("rejects bad input", async () => {
    await using t = await testApp(options);

    const error = await t.client.todos.create({ body: { title: "" } }).catch((e) => e);
    expect(error).toBeInstanceOf(ClientError);
    expect(error.status).toBe(400);

    const res = await t.request("/todos/999");
    expect(res.status).toBe(404);
    expect(res.headers.get("x-request-id")).toBeTruthy();
});
```

## Acting as different users

```ts
const admin = t.as({ authorization: "Bearer admin-token" });
const member = t.as({ authorization: "Bearer member-token" });

await expect(member.todos.remove({ params: { id: 1 } })).rejects.toMatchObject({ status: 403 });
await admin.todos.remove({ params: { id: 1 } });
```

## Databases

Override the database provider with an in-memory one. The [bookmarks example](/examples/bookmarks) gives every
test a fresh [PGlite](https://pglite.dev) Postgres, so tests run real SQL with no database server.

## Test runners

Vitest 3 and 4 compile standard decorators out of the box. Vitest 5 runs on Vite 8, whose compiler (Oxc) only
supports TypeScript's legacy decorators so far, so stay on Vitest 4 for now. `node --test` with `tsx`, Bun's
test runner and Deno's test runner all work too.

For time-dependent code, use your runner's fake timers or inject a clock service.

## Without testApp

`app.request(path, init)` sends a request straight to any app with no server, and returns a `Response`:

```ts
const res = await app.request("/todos", { method: "POST", body: JSON.stringify({ title: "x" }), headers: { "content-type": "application/json" } });
```
