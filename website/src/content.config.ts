import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The docs live in the repository at docs/**\/*.md and are rendered from there, so the docs on the site and
 * on GitHub are the same files. docs/README.md is the docs home (/docs); docs/api/README.md is /docs/api.
 */
const guide = defineCollection({
  loader: glob({ pattern: '**/*.md', base: '../docs' }),
});

/**
 * Files that live next to the code they describe and are rendered as they are: the migration guide
 * (packages/v3/MIGRATION.md, a docs page at /docs/migration) and the changelog (packages/v3/CHANGELOG.md,
 * at /changelog). Read directly, so the dev server does not watch the whole repository.
 */
export const EXTRA = { migration: 'packages/v3/MIGRATION.md', changelog: 'packages/v3/CHANGELOG.md' } as const;
const extra = defineCollection({
  loader: {
    name: 'extra',
    load: async ({ store, renderMarkdown, watcher }) => {
      const paths = Object.entries(EXTRA).map(([id, file]) => [id, join(process.cwd(), '..', file)] as const);
      const sync = async () => {
        store.clear();
        for (const [id, path] of paths) {
          const body = readFileSync(path, 'utf8');
          store.set({ id, data: {}, body, rendered: await renderMarkdown(body) });
        }
      };
      await sync();
      for (const [, path] of paths) watcher?.add(path);
      watcher?.on('change', (changed) => { if (paths.some(([, p]) => p === changed)) void sync(); });
    },
  },
});

export const collections = { guide, extra };
