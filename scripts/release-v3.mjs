#!/usr/bin/env node
// Stages and publishes resty v3. The workspace keeps the name @restyjs/v3 because v2 still lives in
// packages/core as @restyjs/core; this script publishes v3 under @restyjs/core with the given version.
//
//   node scripts/release-v3.mjs 3.0.0-rc.1            stage into .release/ and show what would be published
//   node scripts/release-v3.mjs 3.0.0-rc.1 --publish  publish (CI uses npm trusted publishing, no token)
//   ... --only create                                 stage/publish just one package (core or create)
//
// A package whose version is already on the registry is skipped, so a failed release can be re-run.
// npm trusted publishing can only be set up for a package that already exists, so the first version of
// a new package is published by hand once (see packages/v3/RELEASING.md).
//
// Pre-releases go to the `next` dist-tag, so `npm install @restyjs/core` keeps getting v2 until 3.0.0.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [version, ...flags] = process.argv.slice(2);
const publish = flags.includes("--publish");
const onlyIndex = flags.indexOf("--only");
const only = onlyIndex === -1 ? undefined : flags[onlyIndex + 1];
if (only !== undefined && only !== "core" && only !== "create") {
    console.error("--only takes core or create");
    process.exit(1);
}

if (!version || !/^3\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    console.error("Usage: node scripts/release-v3.mjs <3.x.y[-pre.n]> [--publish]");
    process.exit(1);
}
const tag = version.includes("-") ? "next" : "latest";
const out = join(root, ".release");
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: "inherit" });
const published = (name) => {
    try {
        return (
            execFileSync("npm", ["view", `${name}@${version}`, "version"], {
                encoding: "utf8",
                stdio: ["ignore", "pipe", "ignore"],
            }).trim() === version
        );
    } catch {
        return false; // E404: the package or this version does not exist yet
    }
};

const shared = {
    license: "MIT",
    author: "Satish Babariya",
    homepage: "https://github.com/restyjs/resty/tree/master/packages/v3#readme",
    bugs: "https://github.com/restyjs/resty/issues",
    publishConfig: { access: "public", tag },
};

function stage(dir, pkg, files) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const [from, to] of files) cpSync(join(root, from), join(dir, to), { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
    return dir;
}

// @restyjs/core 3.x, from packages/v3.
const v3 = readJson(join(root, "packages/v3/package.json"));
if (only !== "create" && !existsSync(join(root, "packages/v3/dist/index.js"))) {
    console.error("packages/v3/dist is missing: run `pnpm --filter @restyjs/v3 build` first.");
    process.exit(1);
}
const { private: _p, devDependencies: _d, scripts: _s, ...v3rest } = v3;
const core =
    only === "create"
        ? undefined
        : stage(
              join(out, "core"),
              {
                  ...v3rest,
                  name: "@restyjs/core",
                  version,
                  ...shared,
                  repository: {
                      type: "git",
                      url: "git+https://github.com/restyjs/resty.git",
                      directory: "packages/v3",
                  },
                  keywords: ["api", "rest", "decorators", "openapi", "mcp", "hono", "typescript", "standard-schema"],
              },
              [
                  ["packages/v3/dist", "dist"],
                  ["packages/v3/README.md", "README.md"],
                  ["packages/v3/API.md", "API.md"],
                  ["packages/v3/MIGRATION.md", "MIGRATION.md"],
                  ["packages/v3/CHANGELOG.md", "CHANGELOG.md"],
                  ["LICENSE", "LICENSE"],
              ],
          );

// @restyjs/create, the starter: `npm create @restyjs@next my-api`.
const starter = readJson(join(root, "packages/create-resty/package.json"));
const { private: _sp, scripts: _ss, ...starterRest } = starter;
const create =
    only === "core"
        ? undefined
        : stage(
              join(out, "create"),
              {
                  ...starterRest,
                  name: "@restyjs/create",
                  version,
                  ...shared,
                  repository: {
                      type: "git",
                      url: "git+https://github.com/restyjs/resty.git",
                      directory: "packages/create-resty",
                  },
              },
              [
                  ["packages/create-resty/bin", "bin"],
                  ["packages/create-resty/template", "template"],
                  ["LICENSE", "LICENSE"],
              ],
          );
// New projects depend on the version being released.
if (create) {
    const binPath = join(create, "bin/create-resty.js");
    writeFileSync(binPath, readFileSync(binPath, "utf8").replace('default: "next"', `default: "^${version}"`));
}

const targets = [core, create].filter(Boolean);

for (const dir of targets) {
    console.log(`\n== ${readJson(join(dir, "package.json")).name}@${version} (dist-tag ${tag})`);
    run("npm", ["pack", "--dry-run"], dir);
}

if (!publish) {
    console.log("\nStaged in .release/. Re-run with --publish to publish.");
} else {
    // --provenance links each tarball to the CI run that built it (needs GitHub Actions' id-token).
    const provenance = process.env.GITHUB_ACTIONS ? ["--provenance"] : [];
    for (const dir of targets) {
        const { name } = readJson(join(dir, "package.json"));
        if (published(name)) {
            console.log(`\n${name}@${version} is already on npm, skipping.`);
            continue;
        }
        run("npm", ["publish", "--tag", tag, "--access", "public", ...provenance], dir);
        console.log(`\nPublished ${name}@${version} on ${tag}.`);
    }
}
