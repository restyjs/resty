// Legacy decorators: run with tsconfig.legacy.json.
import "reflect-metadata";
import { BadRequestException, Body, Controller, Get, HttpCode, Module, Post } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { CreateUser, port, ready } from "./schema";

@Controller()
class Api {
    @Get("hello")
    hello() {
        return { message: "hello" };
    }

    @Post("users")
    @HttpCode(201)
    create(@Body() body: unknown) {
        const result = CreateUser.safeParse(body);
        if (!result.success) throw new BadRequestException("Validation failed");
        return { id: 1, ...result.data };
    }
}

@Module({ controllers: [Api] })
class AppModule {}

const app = await NestFactory.create(AppModule, { logger: false });
await app.listen(port, "127.0.0.1");
ready();
