// The old address, restyjs.github.io/resty, as redirects: one small page for every page in dist/ that sends
// the reader to the same page on https://restyjs.github.io, plus a 404 page that does the same for any
// other path. Usage: node scripts/redirects.mjs <out-dir> (after a root build into dist/).
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const ORIGIN = 'https://restyjs.github.io';
const dist = new URL('../dist/', import.meta.url).pathname;
const out = process.argv[2];
if (!out) throw new Error('usage: node scripts/redirects.mjs <out-dir>');

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const page = (to) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Moved to ${to}</title>
<link rel="canonical" href="${to}">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=${to}">
<script>location.replace(${JSON.stringify(to)} + location.search + location.hash)</script>
</head>
<body><p>The Resty.js docs moved to <a href="${to}">${to}</a>.</p></body>
</html>
`;

let n = 0;
for (const file of walk(dist).filter((f) => f.endsWith('.html') && !f.endsWith('404.html'))) {
  const rel = relative(dist, file);
  const route = '/' + rel.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '');
  const target = join(out, rel);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, page(ORIGIN + (route.replace(/\/$/, '') || '/')));
  n++;
}
// Any other path under /resty: the same path on the new site.
writeFileSync(join(out, '404.html'), page(ORIGIN + '/').replace(
  /<script>.*<\/script>/,
  `<script>location.replace(${JSON.stringify(ORIGIN)} + (location.pathname.replace(/^\\/resty(?=\\/|$)/, '') || '/') + location.search + location.hash)</script>`,
));
console.log(`${n} redirects to ${ORIGIN}`);
