// Every internal link in dist/ goes to a page that exists, and every #fragment to an id on that page.
// linkinator checks the pages; this checks the fragments it does not. Usage: node scripts/check-anchors.mjs
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const pages = new Map();
for (const file of walk(dist).filter((f) => f.endsWith('.html'))) {
  const route = '/' + relative(dist, file).replace(/\.html$/, '').replace(/(^|\/)index$/, '');
  pages.set(route.replace(/\/$/, '') || '/', readFileSync(file, 'utf8'));
}
const ids = new Map([...pages].map(([r, html]) => [r, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]));
// Links carry the site's base (DOCS_BASE, if any); dist/ does not.
const BASE = (process.env.DOCS_BASE ?? '/').replace(/\/$/, '');
const unbase = (p) => (BASE && (p === BASE || p.startsWith(BASE + '/')) ? p.slice(BASE.length) || '/' : p);
const problems = [];
let checked = 0;
for (const [route, html] of pages) {
  for (const [, href] of html.matchAll(/<a\b[^>]*\shref="([^"]+)"/g)) {
    if (/^(https?:|mailto:)/.test(href)) continue;
    const [path, frag] = href.replace(/&amp;/g, '&').split('#');
    const target = path === '' ? route : unbase(path).replace(/\/$/, '') || '/';
    checked++;
    // Files that are not pages (/docs/x.md, /llms.txt, images) only have to exist.
    if (/\.[a-z0-9]+$/i.test(target) && !frag) { if (!existsSync(join(dist, target))) problems.push(`${route}: ${href} (no file)`); continue; }
    if (!pages.has(target)) { problems.push(`${route}: ${href} (no page)`); continue; }
    if (frag && !ids.get(target).has(decodeURIComponent(frag))) problems.push(`${route}: ${href} (no #${frag})`);
  }
}
console.log(`${checked} internal links across ${pages.size} pages`);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('all pages and fragments resolve');
