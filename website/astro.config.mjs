import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';

import { codeTheme } from './src/lib/code-theme.mjs';

// The site is served at the root of https://restyjs.github.io (deployed by the restyjs/restyjs.github.io
// repository). DOCS_BASE serves it under a path instead, e.g. DOCS_BASE=/preview.
const base = (process.env.DOCS_BASE ?? '/').replace(/\/$/, '') || '/';

export default defineConfig({
  site: 'https://restyjs.github.io',
  base,
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'directory' },
  // The docs are plain Markdown on GitHub too: keep their quotes and `--flags` exactly as written.
  markdown: {
    processor: satteri({ features: { smartPunctuation: false } }),
    shikiConfig: { theme: codeTheme() },
  },
  integrations: [sitemap({ filter: (page) => !/\/404$/.test(new URL(page).pathname) })],
});
