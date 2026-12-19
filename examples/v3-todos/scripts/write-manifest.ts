// Writes the route manifest the typed client needs. Run it after changing routes.
import { writeFileSync } from "node:fs";
import { app } from "../src/app";

const out = new URL("../src/manifest.gen.json", import.meta.url);
writeFileSync(out, JSON.stringify(app.manifest(), null, 2) + "\n");
console.log(`Wrote ${out.pathname}`);
