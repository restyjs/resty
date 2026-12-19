import type { APIRoute } from 'astro';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ORDER, sourceFile } from '../../lib/docs';
import { repoRoot } from '../../lib/site';

/** Each docs page's Markdown, byte for byte as it is in the repository, at /docs/<slug>.md. */
export function getStaticPaths() {
  return ORDER.map((o) => ({ params: { md: o.slug }, props: { file: sourceFile(o.slug) } }));
}

export const GET: APIRoute = ({ props }) =>
  new Response(readFileSync(join(repoRoot(), props.file as string)), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
