import { defineConfig } from "drizzle-kit";

// `pnpm db:generate` writes a new SQL migration to ./drizzle after you change src/db/schema.ts.
export default defineConfig({
    dialect: "postgresql",
    schema: "./src/db/schema.ts",
    out: "./drizzle",
});
