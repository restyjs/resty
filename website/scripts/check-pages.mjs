// Every page, in Playwright's Chromium: no horizontal overflow at 320px and at 200% text, and no axe
// violations (WCAG 2.1 AA). Usage: pnpm preview, then node scripts/check-pages.mjs [origin]
// (sitemap URLs already include the /resty base).
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { readFileSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:4321';
const sitemap = readFileSync(new URL('../dist/sitemap-0.xml', import.meta.url), 'utf8');
const routes = [...sitemap.matchAll(/<loc>https:\/\/[^/]+([^<]*)<\/loc>/g)].map((m) => m[1] || '/');
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let failures = 0;
const overflow = (page) => page.evaluate(() => {
  const d = document.documentElement;
  return d.scrollWidth > d.clientWidth ? `${d.scrollWidth} > ${d.clientWidth}` : null;
});
for (const [label, opts, zoom] of [
  ['320px', { viewport: { width: 320, height: 800 } }, false],
  ['200% text at 640px', { viewport: { width: 640, height: 800 } }, true],
  ['1440px', { viewport: { width: 1440, height: 900 } }, false],
]) {
  const ctx = await browser.newContext({ ...opts, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  for (const r of routes) {
    const res = await page.goto(base + r, { waitUntil: 'load' });
    if (res?.status() !== 200) { failures++; console.error(`status ${res?.status()} ${r}`); continue; }
    if (zoom) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    const o = await overflow(page);
    if (o) { failures++; console.error(`overflow ${label} ${r}: ${o}`); }
  }
  await ctx.close();
}
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
for (const r of routes) {
  await page.goto(base + r, { waitUntil: 'load' });
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  for (const v of res.violations) {
    failures++;
    console.error(`axe ${r}: ${v.id} (${v.nodes.length}) ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  }
}
// The search dialog, open with results, on a docs page.
await page.goto(base + '/resty/docs/controllers', { waitUntil: 'load' });
await page.keyboard.press('Control+k');
await page.locator('dialog.search[open]').waitFor();
await page.keyboard.type('guard');
await page.locator('.s-results li').first().waitFor({ timeout: 5000 });
const dlg = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
for (const v of dlg.violations) {
  failures++;
  console.error(`axe search dialog: ${v.id} (${v.nodes.length}) ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
}
await browser.close();
console.log(`${routes.length} pages checked; ${failures} problem(s)`);
process.exit(failures ? 1 : 0);
