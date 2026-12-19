import { InjectionToken, inject, type OnDestroy, type OnInit } from "@restyjs/v3";
import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DatabaseOptions {
    /** A postgres:// URL. Without one, an embedded Postgres (PGlite) is used. */
    url?: string;
    /** Where PGlite keeps its files; "memory://" for a throwaway database. */
    pgliteDir?: string;
    /** Folder of SQL migrations written by drizzle-kit. */
    migrationsFolder?: string;
}

export const DatabaseOptions = new InjectionToken<DatabaseOptions>("DatabaseOptions");

/**
 * The connection, opened and migrated before the first request (onInit) and closed on
 * shutdown (onDestroy). The same Drizzle API runs on real Postgres and on PGlite.
 */
export class Database implements OnInit, OnDestroy {
    private readonly options = inject(DatabaseOptions);
    private connection?: { db: Db; close: () => Promise<void> };

    get db(): Db {
        if (!this.connection) throw new Error("Database used before onInit()");
        return this.connection.db;
    }

    async onInit(): Promise<void> {
        const migrationsFolder = this.options.migrationsFolder ?? "./drizzle";
        if (this.options.url) {
            // Loaded only when used, so production images don't load PGlite and tests don't need a server.
            const { default: postgres } = await import("postgres");
            const { drizzle } = await import("drizzle-orm/postgres-js");
            const { migrate } = await import("drizzle-orm/postgres-js/migrator");
            const client = postgres(this.options.url, { max: 10, onnotice: () => {} });
            const db = drizzle(client, { schema });
            await migrate(db, { migrationsFolder });
            this.connection = { db: db as unknown as Db, close: () => client.end({ timeout: 5 }) };
        } else {
            const { PGlite } = await import("@electric-sql/pglite");
            const { drizzle } = await import("drizzle-orm/pglite");
            const { migrate } = await import("drizzle-orm/pglite/migrator");
            const client = new PGlite(this.options.pgliteDir ?? "memory://");
            const db = drizzle(client, { schema });
            await migrate(db, { migrationsFolder });
            this.connection = { db: db as unknown as Db, close: () => client.close() };
        }
    }

    async onDestroy(): Promise<void> {
        await this.connection?.close();
        this.connection = undefined;
    }

    /** For readiness checks: throws if the database can't answer. */
    async ping(): Promise<void> {
        await this.db.execute(sql`select 1`);
    }
}
