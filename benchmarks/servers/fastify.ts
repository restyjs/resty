import Fastify from "fastify";
import { CreateUser, port, ready } from "./schema";

const app = Fastify();
app.get("/hello", async () => ({ message: "hello" }));
app.post("/users", async (req, reply) => {
    const result = CreateUser.safeParse(req.body);
    if (!result.success) return reply.code(400).send({ error: "Validation failed" });
    return reply.code(201).send({ id: 1, ...result.data });
});
await app.listen({ port, host: "127.0.0.1" });
ready();
