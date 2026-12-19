import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';

import { codeTheme } from './src/lib/code-theme.mjs';

// GitHub Pages serves the site at https://restyjs.github.io/resty. The deploy workflow passes the base path
// it gets from actions/configure-pages as DOCS_BASE; locally it defaults to /resty too.
const base = (process.env.DOCS_BASE ?? '/resty').replace(/\/$/, '') || '/';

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
