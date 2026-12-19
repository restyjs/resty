import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readTokens, type Figure } from './tokens';
import { renderScene, sceneByName } from './iso';
import { NAV, ORDER, sourceFile } from './docs';
import { repoRoot } from './site';

export interface OgInput {
  route: string;
  figure: Figure;
  title: string;
  subtitle: string;
  label: string;
}

const firstLine = (md: string, re: RegExp) => (re.exec(md)?.[1] ?? '').replace(/\s+/g, ' ').replace(/`/g, '').replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();

/** Every page's share card: the home page, the docs home, each docs page and the changelog. */
export function ogRoutes(): OgInput[] {
  // Each docs page's card draws what the page is about.
  const figureFor = (slug: string): Figure => {
    const page = slug.replace(/^api\//, '');
    if (/^(controllers|routes|app)$/.test(page)) return { scene: 'controller', plate: 'cobalt' };
    if (/^(validation|openapi|client|mcp)$/.test(page)) return { scene: 'schema', plate: 'vermilion' };
    if (/^(runtimes|performance|v2|migration)$/.test(page)) return { scene: 'runtimes', plate: 'carbon' };
    if (/^(middleware|auth|caching|cache|configuration|password)$/.test(page)) return { scene: 'guards', plate: 'moss' };
    if (/^(security|errors)$/.test(page)) return { scene: 'limits', plate: 'vermilion' };
    if (/^(streaming|websockets|tracing|otel)$/.test(page)) return { scene: 'stream', plate: 'cobalt' };
    if (/^(dependency-injection|di|testing)$/.test(page)) return { scene: 'inject', plate: 'moss' };
    return { scene: 'request', plate: 'carbon' };
  };
  const docs = ORDER.filter((o) => o.slug !== 'readme').map((o): OgInput => {
    const md = readFileSync(join(repoRoot(), sourceFile(o.slug)), 'utf8');
    const group = NAV.find((g) => g.items.includes(o))!.label;
    return {
      route: `docs/${o.slug}`,
      figure: figureFor(o.slug),
      title: firstLine(md, /^# (.+)$/m),
      subtitle: firstLine(md, /^# .+\n+((?:[^\n#>|`-][^\n]*\n?)+)/m),
      label: `DOCS · ${group.toUpperCase()}`,
    };
  });
  return [
    {
      route: 'index',
      figure: { scene: 'request', plate: 'vermilion' },
      title: 'One schema. Five jobs.',
      subtitle: 'Typed HTTP APIs on web standards: validation, types, OpenAPI, a typed client and MCP tools from the same schemas.',
      label: 'TYPESCRIPT API FRAMEWORK',
    },
    {
      route: 'docs',
      figure: { scene: 'steps', plate: 'vermilion' },
      title: 'Resty.js documentation',
      subtitle: 'From a first route to auth, streaming, MCP, testing and production.',
      label: 'DOCS',
    },
    ...docs,
    {
      route: 'changelog',
      figure: { scene: 'steps', plate: 'carbon' },
      title: 'Changelog',
      subtitle: 'Every Resty v3 release, newest first.',
      label: 'CHANGELOG',
    },
  ];
}

const font = (pkg: string, file: string) => readFileSync(join(process.cwd(), 'node_modules/@fontsource', pkg, 'files', file));

type Node = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, children?: unknown): Node => ({
  type,
  props: { style: { display: 'flex', ...style }, children },
});

const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 18"><path d="M8 1 15 5 8 9 1 5z" fill="#e2775a"/><path d="M1 5 8 9v8L1 13z" fill="#c4390a"/><path d="M8 9 15 5v8l-7 4z" fill="#8f2906"/></svg>`;

export async function renderOgPng(input: OgInput): Promise<Uint8Array> {
  const t = readTokens();
  const plate = t[input.figure.plate]!;
  const svg = renderScene(sceneByName(input.figure.scene), { unit: 22, plate, accent: t.vermilion!, muted: t.muted! });
  const art = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  const [, , vw = 1, vh = 1] = /viewBox="([^"]+)"/.exec(svg)![1]!.split(' ').map(Number);
  const scale = Math.min(340 / vw, 340 / vh);
  const mono = { fontFamily: 'Geist Mono', fontSize: 20, fontWeight: 500, color: t.muted, letterSpacing: 0.5 };
  const rule = (style: Record<string, unknown>) => h('div', { position: 'absolute', background: t.line, ...style });
  const grid = (step: number, alpha: number) => [
    ...Array.from({ length: Math.ceil(430 / step) }, (_, i) => h('div', { position: 'absolute', left: i * step, top: 0, width: 1, height: 630, background: `rgba(255,255,255,${alpha})` })),
    ...Array.from({ length: Math.ceil(630 / step) }, (_, i) => h('div', { position: 'absolute', top: i * step, left: 0, height: 1, width: 430, background: `rgba(255,255,255,${alpha})` })),
  ];
  const mark = `data:image/svg+xml;base64,${Buffer.from(MARK).toString('base64')}`;
  const tree = h('div', { width: 1200, height: 630, position: 'relative', background: t.bg, color: t.ink, fontFamily: 'Instrument Sans' }, [
    rule({ left: 56, top: 0, width: 1, height: 630 }),
    rule({ left: 56, top: 84, width: 1144, height: 1 }),
    // header: the mark and wordmark, as on the site
    h('div', { position: 'absolute', left: 88, top: 22, alignItems: 'center', fontSize: 34, fontWeight: 500, letterSpacing: -1 }, [
      { type: 'img', props: { src: mark, width: 30, height: 34, style: { marginRight: 14 } } },
      h('span', {}, 'Resty.js'),
    ]),
    // the plate, bleeding off the right edge
    h('div', { position: 'absolute', left: 770, top: 85, width: 430, height: 545, background: plate, overflow: 'hidden' }, [
      ...grid(64, 0.13),
      { type: 'img', props: { src: art, width: vw * scale, height: vh * scale, style: { position: 'absolute', left: (430 - vw * scale) / 2, top: (545 - vh * scale) / 2 } } },
    ]),
    h('div', { position: 'absolute', left: 88, top: 150, width: 640, flexDirection: 'column' }, [
      h('div', { ...mono, marginBottom: 28 }, input.label),
      h('div', { fontSize: input.title.length > 28 ? 60 : 76, fontWeight: 500, lineHeight: 1.06, letterSpacing: -2.4 }, input.title),
      h('div', { fontSize: 28, color: t.muted, marginTop: 28, lineHeight: 1.35, letterSpacing: -0.4 }, input.subtitle.length > 150 ? input.subtitle.slice(0, 147).replace(/\s+\S*$/, '') + '…' : input.subtitle),
    ]),
  ]);
  const svgOut = await satori(tree as never, {
    width: 1200,
    height: 630,
    fonts: [
      { name: 'Instrument Sans', data: font('instrument-sans', 'instrument-sans-latin-400-normal.woff'), weight: 400, style: 'normal' },
      { name: 'Instrument Sans', data: font('instrument-sans', 'instrument-sans-latin-500-normal.woff'), weight: 500, style: 'normal' },
      { name: 'Geist Mono', data: font('geist-mono', 'geist-mono-latin-500-normal.woff'), weight: 500, style: 'normal' },
    ],
  });
  return new Uint8Array(new Resvg(svgOut).render().asPng());
}

/** The mark as a PNG, for the apple-touch-icon: the block on the page colour. */
export function renderIconPng(size: number): Uint8Array {
  const t = readTokens();
  const pad = size * 0.2;
  const inner = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="${t.bg}"/><g transform="translate(${pad + (size - 2 * pad - (size - 2 * pad) * 16 / 18) / 2} ${pad}) scale(${(size - 2 * pad) / 18})">${MARK.replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g></svg>`;
  return new Uint8Array(new Resvg(inner).render().asPng());
}
