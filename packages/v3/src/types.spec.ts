/**
 * Compile-time checks. `pnpm typecheck` fails if any @ts-expect-error below
 * stops being an error, so these guard the typed-handler promise.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Controller, Get, Post, type Ctx } from "./index";

const create = { body: z.object({ title: z.string() }) };
const byId = { params: z.object({ id: z.coerce.number() }) };

describe("handler types", () => {
    it("types handler context from the route's schemas", () => {
        @Controller()
        class Ok {
            @Post("", create)
            create({ body }: Ctx<typeof create>) {
                const title: string = body.title;
                return { title };
            }

            @Get("/:id", byId)
            get({ params }: Ctx<typeof byId>) {
                const id: number = params.id;
                return { id };
            }

            @Get()
            noArgs() {
                return [];
            }
        }

        @Controller()
        class Wrong {
            // @ts-expect-error the handler expects a numeric title, the schema gives a string
            @Post("", create)
            create({ body }: { body: { title: number } }) {
                return body;
            }

            @Get("/:id", byId)
            get({ params }: Ctx<typeof byId>) {
                // @ts-expect-error id is a number after coercion, not a string
                const id: string = params.id;
                return { id };
            }
        }

        expect([Ok, Wrong]).toHaveLength(2);
    });
});
