import { Controller, Delete, Get, NotFound, Patch, Post, Use, inject, type Ctx } from "@restyjs/v3";
import { and, arrayContains, desc, eq, ilike, lt, or } from "drizzle-orm";
import { z } from "zod";
import { auth } from "./auth";
import { Database } from "./db/database";
import { bookmarks } from "./db/schema";

const Tag = z.string().trim().toLowerCase().min(1).max(32).regex(/^[a-z0-9-]+$/, "letters, digits and dashes");

export const Bookmark = z.object({
    id: z.number().int(),
    url: z.string(),
    title: z.string(),
    tags: z.array(z.string()),
    createdAt: z.date(),
});

const NewBookmark = z.object({
    url: z.url({ protocol: /^https?$/ }).max(2048),
    title: z.string().trim().min(1).max(200),
    tags: z.array(Tag).max(10).default([]),
});

const byId = { params: z.object({ id: z.coerce.number().int().positive() }) };

const routes = {
    list: {
        query: z.object({
            tag: Tag.optional(),
            q: z.string().trim().min(1).max(100).optional(),
            /** The `nextCursor` of the previous page. */
            cursor: z.coerce.number().int().positive().optional(),
            limit: z.coerce.number().int().min(1).max(100).default(20),
        }),
        response: z.object({ items: z.array(Bookmark), nextCursor: z.number().int().nullable() }),
        summary: "List your bookmarks, newest first",
        mcp: { description: "Search the user's bookmarks by tag or text. Returns newest first, paged by nextCursor." },
    },
    get: { ...byId, response: Bookmark, summary: "Get a bookmark" },
    create: {
        body: NewBookmark,
        response: Bookmark,
        status: 201,
        summary: "Save a bookmark",
        mcp: { description: "Save a link to the user's bookmarks." },
    },
    update: { ...byId, body: NewBookmark.partial(), response: Bookmark, summary: "Edit a bookmark" },
    remove: { ...byId, summary: "Delete a bookmark" },
};

/** Escapes LIKE wildcards so a search for "100%" matches literally. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (ch) => `\\${ch}`);

@Controller("/bookmarks", { tags: ["bookmarks"] })
@Use(auth)
export class BookmarksController {
    private readonly database = inject(Database);

    private get db() {
        return this.database.db;
    }

    /** Every query is scoped to the signed-in user, so one user can never read another's bookmarks. */
    private mine(ctx: Ctx) {
        return eq(bookmarks.userId, auth.user(ctx).id);
    }

    @Get("", routes.list)
    async list(ctx: Ctx<typeof routes.list>) {
        const { tag, q, cursor, limit } = ctx.query;
        const items = await this.db
            .select({ id: bookmarks.id, url: bookmarks.url, title: bookmarks.title, tags: bookmarks.tags, createdAt: bookmarks.createdAt })
            .from(bookmarks)
            .where(
                and(
                    this.mine(ctx),
                    tag ? arrayContains(bookmarks.tags, [tag]) : undefined,
                    q ? or(ilike(bookmarks.title, `%${likeEscape(q)}%`), ilike(bookmarks.url, `%${likeEscape(q)}%`)) : undefined,
                    // Keyset pagination: stable under inserts, and fast at any depth thanks to the (user_id, id) index.
                    cursor ? lt(bookmarks.id, cursor) : undefined,
                ),
            )
            .orderBy(desc(bookmarks.id))
            .limit(limit + 1);
        const page = items.slice(0, limit);
        return { items: page, nextCursor: items.length > limit ? page[page.length - 1]!.id : null };
    }

    @Get("/:id", routes.get)
    async get(ctx: Ctx<typeof routes.get>) {
        const [row] = await this.db.select().from(bookmarks).where(and(this.mine(ctx), eq(bookmarks.id, ctx.params.id)));
        if (!row) throw NotFound("Bookmark not found");
        return toBookmark(row);
    }

    @Post("", routes.create)
    async create(ctx: Ctx<typeof routes.create>) {
        const [row] = await this.db
            .insert(bookmarks)
            .values({ ...ctx.body, userId: auth.user(ctx).id })
            .returning();
        return toBookmark(row!);
    }

    @Patch("/:id", routes.update)
    async update(ctx: Ctx<typeof routes.update>) {
        const [row] = await this.db
            .update(bookmarks)
            .set(ctx.body)
            .where(and(this.mine(ctx), eq(bookmarks.id, ctx.params.id)))
            .returning();
        if (!row) throw NotFound("Bookmark not found");
        return toBookmark(row);
    }

    @Delete("/:id", routes.remove)
    async remove(ctx: Ctx<typeof routes.remove>) {
        const deleted = await this.db
            .delete(bookmarks)
            .where(and(this.mine(ctx), eq(bookmarks.id, ctx.params.id)))
            .returning({ id: bookmarks.id });
        if (deleted.length === 0) throw NotFound("Bookmark not found");
    }
}

function toBookmark(row: typeof bookmarks.$inferSelect) {
    const { userId: _userId, ...bookmark } = row;
    return bookmark;
}
