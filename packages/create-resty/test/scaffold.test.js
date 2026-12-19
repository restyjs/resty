import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const bin = new URL("../bin/create-resty.js", import.meta.url).pathname;
const run = (args, cwd) => execFileSync(process.execPath, [bin, ...args], { cwd, encoding: "utf8" });

test("scaffolds a project", () => {
    const cwd = mkdtempSync(join(tmpdir(), "create-resty-"));
    try {
        const out = run(["My API"], cwd);
        assert.match(out, /npm run dev/);
        const dir = join(cwd, "My API");
        for (const f of [".gitignore", "tsconfig.json", "README.md", "src/app.ts", "src/server.ts", "src/app.test.ts", "src/notes.ts"]) {
            assert.ok(existsSync(join(dir, f)), `missing ${f}`);
        }
        assert.ok(!existsSync(join(dir, "_gitignore")));
        const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
        assert.equal(pkg.name, "my-api");
        assert.equal(pkg.dependencies["@restyjs/core"], "next");
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
});

test("uses --resty for the dependency and refuses non-empty directories", () => {
    const cwd = mkdtempSync(join(tmpdir(), "create-resty-"));
    try {
        run(["api", "--resty", "file:../resty/packages/v3"], cwd);
        const pkg = JSON.parse(readFileSync(join(cwd, "api", "package.json"), "utf8"));
        assert.equal(pkg.dependencies["@restyjs/core"], "file:../resty/packages/v3");

        mkdirSync(join(cwd, "taken"));
        writeFileSync(join(cwd, "taken", "x"), "");
        assert.throws(() => execFileSync(process.execPath, [bin, "taken"], { cwd, stdio: "pipe" }));
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
});
