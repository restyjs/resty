import { serve } from "@hono/node-server";
import { Controller, Get, Post, resty, type Ctx } from "@restyjs/v3";
import { CreateUser, port, ready } from "./schema";

const create = { body: CreateUser, status: 201 };

@Controller()
class Api {
    @Get("/hello")
    hello() {
        return { message: "hello" };
    }

    @Post("/users", create)
    create({ body }: Ctx<typeof create>) {
        return { id: 1, ...body };
    }
}

const app = resty({ controllers: [Api], requestScope: process.env.REQUEST_SCOPE !== "off" });
await app.init();
serve({ fetch: app.fetch, port }, ready);
