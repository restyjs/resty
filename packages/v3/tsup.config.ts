import { defineConfig } from "tsup";

export default defineConfig({
    entry: ["src/index.ts", "src/client.ts", "src/testing.ts", "src/otel.ts", "src/password.ts"],
    format: ["esm"],
    dts: true,
    // Entries share one copy of the metadata keys and request storage.
    splitting: true,
    sourcemap: true,
    clean: true,
    target: "es2022",
});
