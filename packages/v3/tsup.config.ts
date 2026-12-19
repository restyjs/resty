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
    // Keep "node:async_hooks" as written: bundlers for Workers and other edge runtimes only
    // recognise built-in modules by the node: prefix.
    removeNodeProtocol: false,
});
