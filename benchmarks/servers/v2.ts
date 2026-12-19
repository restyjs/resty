// Legacy decorators: run with tsconfig.legacy.json.
import "reflect-metadata";
import { Body, Controller, Get, Post, resty } from "@restyjs/core";
import { CreateUser, port, ready } from "./schema";

@Controller("/")
class Api {
    @Get("/hello")
    hello() {
        return { message: "hello" };
    }

    @Post("/users")
    create(@Body() body: unknown) {
        return { id: 1, ...CreateUser.parse(body) };
    }
}

resty({ controllers: [Api] }).listen(port, ready);
