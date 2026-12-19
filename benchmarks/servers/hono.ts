import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { CreateUser, port, ready } from "./schema";

const app = new Hono();
app.get("/hello", (c) => c.json({ message: "hello" }));
app.post("/users", async (c) => {
    const result = CreateUser.safeParse(await c.req.json());
    if (!result.success) return c.json({ error: "Validation failed" }, 400);
    return c.json({ id: 1, ...result.data }, 201);
});
serve({ fetch: app.fetch, port }, ready);
