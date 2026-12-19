/**
 * The docs are docs/**\/*.md (plus packages/v3/MIGRATION.md), rendered as they are. This module orders them
 * into the sidebar and adapts the rendered HTML to the site: links between docs pages become site routes,
 * links to other files go to GitHub, tables scroll inside their own region, and every heading links to itself.
 */
import { REPO, url } from './site';

export interface NavGroup { label: string; items: { slug: string; label: string }[] }

/**
 * Sidebar order and grouping. A slug is the file's path under docs/ without .md, lower-cased:
 * `readme` is docs/README.md (the docs home), `api/app` is docs/api/app.md. `migration` is packages/v3/MIGRATION.md.
 */
export const NAV: NavGroup[] = [
  {
    label: 'Introduction',
    items: [
      { slug: 'readme', label: 'Overview' },
      { slug: 'why', label: 'Why Resty' },
      { slug: 'getting-started', label: 'Getting started' },
      { slug: 'runtimes', label: 'Runtimes and deployment' },
    ],
  },
  {
    label: 'Essentials',
    items: [
      { slug: 'controllers', label: 'Controllers and routes' },
      { slug: 'validation', label: 'Validation' },
      { slug: 'dependency-injection', label: 'Dependency injection' },
      { slug: 'errors', label: 'Errors' },
      { slug: 'middleware', label: 'Middleware' },
      { slug: 'configuration', label: 'Configuration' },
    ],
  },
  {
    label: 'Features',
    items: [
      { slug: 'openapi', label: 'OpenAPI and API docs' },
      { slug: 'client', label: 'Typed client' },
      { slug: 'auth', label: 'Auth, passwords and rate limits' },
      { slug: 'caching', label: 'Caching' },
      { slug: 'streaming', label: 'Streaming (SSE)' },
      { slug: 'websockets', label: 'WebSockets' },
      { slug: 'mcp', label: 'MCP for AI agents' },
      { slug: 'testing', label: 'Testing' },
      { slug: 'tracing', label: 'Tracing' },
    ],
  },
  {
    label: 'Production',
    items: [
      { slug: 'security', label: 'Limits and security' },
      { slug: 'performance', label: 'Performance' },
      { slug: 'migration', label: 'Migrating from v2' },
      { slug: 'v2', label: 'Resty v2' },
    ],
  },
  {
    label: 'API reference',
    items: [
      { slug: 'api/readme', label: 'Overview and stability' },
      { slug: 'api/app', label: 'resty() and the app' },
      { slug: 'api/routes', label: 'Decorators and routes' },
      { slug: 'api/di', label: 'Dependency injection' },
      { slug: 'api/errors', label: 'Errors' },
      { slug: 'api/auth', label: 'Guards and rate limits' },
      { slug: 'api/cache', label: 'Caching' },
      { slug: 'api/streaming', label: 'Streaming and request scope' },
      { slug: 'api/client', label: '@restyjs/core/client' },
      { slug: 'api/testing', label: '@restyjs/core/testing' },
      { slug: 'api/otel', label: '@restyjs/core/otel' },
      { slug: 'api/password', label: '@restyjs/core/password' },
    ],
  },
  {
    label: 'Examples',
    items: [
      { slug: 'examples/readme', label: 'Overview' },
      { slug: 'examples/starter', label: 'Starter: notes API' },
      { slug: 'examples/todos', label: 'Todos' },
      { slug: 'examples/bookmarks', label: 'Bookmarks' },
    ],
  },
];

export const ORDER = NAV.flatMap((g) => g.items);

/** The route of a page, without the base: `readme` is /docs, `api/readme` is /docs/api. */
export const docPath = (slug: string) => (slug === 'readme' ? '/docs' : `/docs/${slug.replace(/(^|\/)readme$/, '')}`.replace(/\/$/, ''));
export const docHref = (slug: string) => url(docPath(slug));
/** The route params for [...slug]: everything after /docs/. */
export const routeParam = (slug: string) => docPath(slug).replace(/^\/docs\/?/, '') || undefined;

/** The file a page is rendered from, relative to the repository root. */
export function sourceFile(slug: string): string {
  if (slug === 'migration') return 'packages/v3/MIGRATION.md';
  if (slug === 'changelog') return 'packages/v3/CHANGELOG.md';
  return 'docs/' + slug.replace(/(^|\/)readme$/, '$1README') + '.md';
}
export const editUrl = (slug: string) => `${REPO}/edit/master/${sourceFile(slug)}`;
/** The page's Markdown on the site: /docs/<slug>.md, with the docs home at /docs/readme.md. */
export const mdPath = (slug: string) => `/docs/${slug}.md`;

const decode = (s: string) =>
  s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** The page's title: its Markdown `# ` heading. */
export function titleOf(html: string): string {
  const m = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html);
  if (!m) throw new Error('A docs page has no # title');
  return decode(m[1]!).trim();
}

/** The page's description: the first paragraph under the title, as plain text. */
export function descriptionOf(html: string): string {
  const m = /<\/h1>\s*<p>([\s\S]*?)<\/p>/.exec(html);
  const text = decode(m?.[1] ?? '').replace(/\s+/g, ' ').trim();
  return text.length > 200 ? text.slice(0, 197).replace(/\s+\S*$/, '') + '…' : text;
}

/** Slug for a repository path under docs/, or undefined if it isn't a docs page. */
function slugOfPath(path: string): string | undefined {
  if (path === 'packages/v3/MIGRATION.md') return 'migration';
  const m = /^docs\/(.+)\.md$/i.exec(path);
  return m ? m[1]!.toLowerCase() : undefined;
}

/**
 * Where a link in a docs page goes on the site. Docs pages (`x.md#f`, `../auth.md`) become /docs/x#f;
 * anything else in the repository (`../examples/v3-todos/`) goes to the file on GitHub.
 */
export function rewriteHref(href: string, fromSlug: string, known: ReadonlySet<string>): string {
  if (/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(href)) return href;
  const from = 'https://repo.invalid/' + sourceFile(fromSlug);
  const u = new URL(href, from);
  const path = decodeURIComponent(u.pathname.replace(/^\//, ''));
  const slug = slugOfPath(path);
  if (slug) {
    if (!known.has(slug)) throw new Error(`${sourceFile(fromSlug)} links to a page that does not exist: ${href}`);
    return docHref(slug) + u.hash;
  }
  const kind = path.endsWith('/') || !/\.[a-z0-9]+$/i.test(path) ? 'tree' : 'blob';
  return `${REPO}/${kind}/master/${path}${u.hash}`;
}

/** Adapt a rendered docs page to the site. Its h1 is dropped: the page head sets the title. */
export function adaptHtml(html: string, slug: string, known: ReadonlySet<string>): string {
  let tables = 0;
  return html
    .replace(/<h1[^>]*>[\s\S]*?<\/h1>\s*/, '')
    .replace(/(<a\b[^>]*?\bhref=")([^"]+)(")/g, (_, a: string, href: string, b: string) => {
      const out = rewriteHref(href.replace(/&amp;/g, '&'), slug, known);
      const external = /^https?:/.test(out);
      return `${a}${out.replace(/&/g, '&amp;')}${b}${external && !a.includes('rel=') ? ' rel="noopener"' : ''}`;
    })
    .replace(/<h([2-4]) id="([^"]+)">([\s\S]*?)<\/h\1>/g, (_, n: string, id: string, inner: string) =>
      `<h${n} id="${id}"><a class="anchor" href="#${id}">${inner}</a></h${n}>`,
    )
    .replace(/<table>/g, () => `<div class="table-wrap" role="region" tabindex="0" aria-label="Table ${++tables}"><table>`)
    .replace(/<\/table>/g, '</table></div>');
}
