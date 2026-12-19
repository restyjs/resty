import { defineConfig } from "tsup";

// Node can't run decorators from TypeScript sources, so production runs the compiled server.
export default defineConfig({
    entry: ["src/server.ts"],
    format: ["esm"],
    target: "node22",
    sourcemap: true,
    clean: true,
});
