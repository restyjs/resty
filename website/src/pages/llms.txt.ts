import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { NAV, descriptionOf, mdPath, titleOf } from '../lib/docs';
import { ORIGIN, REPO, url } from '../lib/site';

/** llms.txt (llmstxt.org): the docs pages, grouped as in the sidebar, then the changelog, each with its Markdown URL. */
export const GET: APIRoute = async () => {
  const pages = new Map(
    [...(await getCollection('guide')), ...(await getCollection('extra'))].map((e) => [e.id, e.rendered?.html ?? '']),
  );
  const abs = (p: string) => new URL(url(p), ORIGIN).href;
  const lines = [
    '# Resty.js',
    '',
    '> Typed HTTP APIs on web standards: TC39 decorators, Standard Schema validation, OpenAPI, a typed client and MCP tools. Runs on Node, Bun, Deno and the edge.',
    '',
    `Every page below is a Markdown file from ${REPO}: the docs (docs/), the migration guide and the changelog (packages/v3/).`,
    '',
  ];
  for (const g of NAV) {
    lines.push(`## ${g.label}`, '');
    for (const it of g.items) {
      const html = pages.get(it.slug)!;
      lines.push(`- [${titleOf(html)}](${abs(mdPath(it.slug))}): ${descriptionOf(html)}`);
    }
    lines.push('');
  }
  lines.push('## Releases', '', `- [Changelog](${abs('/changelog.md')}): every v3 release, newest first.`, '');
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
