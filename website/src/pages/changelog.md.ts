import type { APIRoute } from 'astro';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../lib/site';

/** packages/v3/CHANGELOG.md, as it is in the repository. */
export const GET: APIRoute = () =>
  new Response(readFileSync(join(repoRoot(), 'packages/v3/CHANGELOG.md')), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
