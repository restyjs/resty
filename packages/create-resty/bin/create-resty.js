#!/usr/bin/env node
// Scaffolds a Resty.js v3 API. Usage: npm create @restyjs@next my-api
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        // Which @restyjs/core to depend on, e.g. a local `file:` path while developing resty itself.
        resty: { type: "string", default: "next" },
        help: { type: "boolean", short: "h" },
    },
});

if (values.help || positionals.length === 0) {
    console.log("Usage: npm create @restyjs@next <directory>\n\nCreates a Resty.js v3 API with docs, a typed client and tests.");
    process.exit(values.help ? 0 : 1);
}

const target = resolve(positionals[0]);
const name = basename(target).toLowerCase().replace(/[^a-z0-9-_.]/g, "-");
if (existsSync(target) && readdirSync(target).length > 0) {
    console.error(`${target} is not empty. Pick a new directory.`);
    process.exit(1);
}

const template = join(dirname(fileURLToPath(import.meta.url)), "..", "template");
cpSync(template, target, { recursive: true });
// npm drops .gitignore files from published packages, so the template ships it as _gitignore.
renameSync(join(target, "_gitignore"), join(target, ".gitignore"));

const pkgPath = join(target, "package.json");
const pkg = readFileSync(pkgPath, "utf8").replaceAll("{{name}}", name).replaceAll("{{resty}}", values.resty);
writeFileSync(pkgPath, pkg);

const dir = relative(process.cwd(), target) || ".";
console.log(`Created ${name} in ${dir}

Next:
  cd ${dir}
  npm install
  npm run dev     # http://localhost:3000, API docs at /docs
  npm test`);
