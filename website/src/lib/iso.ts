/**
 * Isometric drawings, generated at build time as plain SVG. Pure, so it is unit-testable.
 *
 * World axes: x runs down-right, y runs down-left, z runs up. One unit is `u` pixels.
 * A scene is a list of boxes (and optional ground lines); the painter sorts and projects them.
 */

export type Vec3 = readonly [number, number, number];
export type Tone = 'base' | 'hi' | 'ink' | 'accent';

export interface Box {
  x: number; y: number; z: number;
  w: number; d: number; h: number;
  tone?: Tone;
  /** Hatch the shaded (right) face, like a section cut. */
  hatch?: boolean;
  /** Animation group; the hero uses it to assemble blocks in order. */
  step?: number;
}

export interface Scene {
  boxes: Box[];
  /** Polylines on the drawing, in world coordinates (connections, dimension lines). */
  lines?: { points: Vec3[]; dashed?: boolean }[];
  /** Small mono labels pinned to a world point. */
  labels?: { at: Vec3; text: string }[];
}

const COS30 = Math.cos(Math.PI / 6);

export function project([x, y, z]: Vec3, u: number): [number, number] {
  return [(x - y) * COS30 * u, (x + y) * 0.5 * u - z * u];
}

const pts = (corners: Vec3[], u: number) =>
  corners.map((c) => project(c, u).map((n) => Math.round(n * 100) / 100).join(',')).join(' ');

export interface Faces { top: string; left: string; right: string }

export function faces(b: Box, u: number): Faces {
  const { x, y, z, w, d, h } = b;
  const t = z + h;
  return {
    top: pts([[x, y, t], [x + w, y, t], [x + w, y + d, t], [x, y + d, t]], u),
    // Faces the viewer on the left: the y = y + d plane.
    left: pts([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, t], [x, y + d, t]], u),
    // Faces the viewer on the right: the x = x + w plane.
    right: pts([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, t], [x + w, y, t]], u),
  };
}

/**
 * Back-to-front order for non-intersecting boxes: a box is drawn after every box it could cover.
 * Box A is behind B when A ends before B begins on some axis that points toward the viewer.
 */
export function paintOrder(boxes: readonly Box[]): Box[] {
  const behind = (a: Box, b: Box) =>
    a.x + a.w <= b.x || a.y + a.d <= b.y || a.z + a.h <= b.z;
  const out: Box[] = [];
  const left = [...boxes];
  while (left.length) {
    // Draw next a box that no remaining box must be drawn before (b is strictly behind a).
    const i = left.findIndex((a) => left.every((b) => a === b || !behind(b, a) || behind(a, b)));
    out.push(...left.splice(i < 0 ? 0 : i, 1));
  }
  return out;
}

export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

export function bounds(scene: Scene, u: number): Bounds {
  const all: [number, number][] = [];
  for (const b of scene.boxes) {
    for (const dx of [0, b.w]) for (const dy of [0, b.d]) for (const dz of [0, b.h]) {
      all.push(project([b.x + dx, b.y + dy, b.z + dz], u));
    }
  }
  for (const l of scene.lines ?? []) for (const p of l.points) all.push(project(p, u));
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/* ------------------------------------------------------------------ colour */

const hex = (c: string) => {
  const n = c.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16));
};
const toHex = (rgb: number[]) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
/** Mix `a` toward `b` by `t` (0 = a, 1 = b). */
export const mix = (a: string, b: string, t: number) => {
  const A = hex(a), B = hex(b);
  return toHex(A.map((v, i) => v + (B[i]! - v) * t));
};

export interface Palette { top: string; left: string; right: string; edge: string }

/** Face colours for a tone printed on a plate of colour `plate` (or on the page, when plate is null). */
export function palette(tone: Tone, plate: string | null, accent: string): Palette {
  if (plate === null) {
    // Drawn on the page: ink outlines, paper-white faces.
    if (tone === 'accent') return { top: mix(accent, '#ffffff', 0.25), left: accent, right: mix(accent, '#000000', 0.22), edge: mix(accent, '#000000', 0.45) };
    if (tone === 'ink') return { top: '#3d3c37', left: '#22211e', right: '#141412', edge: '#000000' };
    return { top: '#ffffff', left: '#efeee9', right: '#dcdad2', edge: '#1a1916' };
  }
  const dark = hex(plate).reduce((s, v) => s + v, 0) < 150;
  if (tone === 'hi') return { top: '#ffffff', left: '#f1efe9', right: '#d9d6cd', edge: mix(plate, '#000000', dark ? 0 : 0.35) };
  if (tone === 'ink') return { top: mix(plate, '#000000', 0.35), left: mix(plate, '#000000', 0.55), right: mix(plate, '#000000', 0.7), edge: mix(plate, '#000000', 0.8) };
  if (tone === 'accent') return { top: mix(accent, '#ffffff', 0.3), left: accent, right: mix(accent, '#000000', 0.25), edge: mix(accent, '#000000', 0.5) };
  if (dark) return { top: '#5c5b55', left: '#3a3935', right: '#2a2926', edge: '#0b0b0a' };
  return { top: mix(plate, '#ffffff', 0.62), left: mix(plate, '#ffffff', 0.28), right: mix(plate, '#000000', 0.12), edge: mix(plate, '#000000', 0.42) };
}

/* ------------------------------------------------------------------ scenes */

/** A label under a block's nearest bottom corner. */
const under = (b: Box, text: string) => ({ at: [b.x + b.w, b.y + b.d, 0] as Vec3, text });

/** Named drawings. Each one draws a Resty concept, labelled with the names you write in code. */
export const SCENES = {
  /**
   * FIG.00: a request through a Resty route. The schema and the request meet at the controller (the lit
   * block), and the same schema comes out the other side as the OpenAPI document, the typed client and MCP tools.
   */
  request: (): Scene => {
    const schema: Box = { x: 0, y: 0, z: 0, w: 2, d: 2, h: 1, tone: 'base', hatch: true, step: 0 };
    const req: Box = { x: 0, y: 4.6, z: 0, w: 2, d: 2, h: 1, tone: 'base', hatch: true, step: 1 };
    const route: Box = { x: 6, y: 2.1, z: 0, w: 2.4, d: 2.4, h: 2.4, tone: 'accent', step: 2 };
    const openapi: Box = { x: 11.6, y: -0.4, z: 0, w: 1.5, d: 1.5, h: 0.9, tone: 'base', hatch: true, step: 3 };
    const client: Box = { x: 11.6, y: 2.55, z: 0, w: 1.5, d: 1.5, h: 1.3, tone: 'base', hatch: true, step: 4 };
    const mcp: Box = { x: 11.6, y: 5.5, z: 0, w: 1.5, d: 1.5, h: 0.9, tone: 'base', hatch: true, step: 5 };
    return {
      boxes: [schema, req, route, openapi, client, mcp],
      lines: [
        { points: [[2, 1, 0], [6, 2.9, 0]] },
        { points: [[2, 5.6, 0], [6, 3.7, 0]] },
        { points: [[8.4, 2.9, 0], [11.6, 0.35, 0]], dashed: true },
        { points: [[8.4, 3.3, 0], [11.6, 3.3, 0]], dashed: true },
        { points: [[8.4, 3.7, 0], [11.6, 6.25, 0]], dashed: true },
      ],
      labels: [under(schema, 'schema'), under(req, 'request'), under(route, 'controller'), under(openapi, 'openapi'), under(client, 'client'), under(mcp, 'mcp')],
    };
  },
  /** A controller class (the lit block) and the decorated methods that become its routes. */
  controller: (): Scene => {
    const cls: Box = { x: 0, y: 0, z: 0, w: 3, d: 6.6, h: 2.8, tone: 'hi', hatch: true };
    const routes = ['@Get', '@Post', '@Delete'].map((text, i) => ({
      box: { x: 5.2, y: i * 2.4, z: 0, w: 1.6, d: 1.6, h: 0.7 + (2 - i) * 0.35, tone: 'base', hatch: true } as Box,
      text,
    }));
    return {
      boxes: [cls, ...routes.map((r) => r.box)],
      lines: routes.map((r) => ({ points: [[3, r.box.y + 0.8, 0], [5.2, r.box.y + 0.8, 0]] as Vec3[], dashed: true })),
      labels: [{ at: [3, 6.6, 0], text: '@Controller' }, ...routes.map((r) => under(r.box, r.text))],
    };
  },
  /** One fetch handler (the lit block) served by four runtimes. */
  runtimes: (): Scene => {
    const app: Box = { x: 3, y: 3, z: 0, w: 2.2, d: 2.2, h: 2.4, tone: 'hi', hatch: true };
    const rt = (x: number, y: number, text: string) => ({ box: { x, y, z: 0, w: 1.6, d: 1.6, h: 0.9, tone: 'base', hatch: true } as Box, text });
    const runtimes = [rt(3.3, -0.4, 'deno'), rt(-0.4, 3.3, 'node'), rt(6.8, 3.3, 'bun'), rt(3.3, 7, 'workers')];
    return {
      boxes: [app, ...runtimes.map((r) => r.box)],
      lines: [
        { points: [[4.1, 1.2, 0], [4.1, 3, 0]], dashed: true }, { points: [[1.2, 4.1, 0], [3, 4.1, 0]], dashed: true },
        { points: [[5.2, 4.1, 0], [6.8, 4.1, 0]], dashed: true }, { points: [[4.1, 5.2, 0], [4.1, 7, 0]], dashed: true },
      ],
      labels: [under(app, 'app.fetch'), ...runtimes.map((r) => under(r.box, r.text))],
    };
  },
  /** A request on its way to the handler (the lit block) through the middleware and guards in front of it. */
  guards: (): Scene => {
    const track: Box = { x: 0, y: 0, z: 0, w: 15.6, d: 2.4, h: 0.3, tone: 'base', hatch: true };
    const req: Box = { x: 0.4, y: 0.7, z: 0.3, w: 1, d: 1, h: 0.8, tone: 'base' };
    const gates = ['cors()', 'jwt()', 'rateLimit()'].map((text, i) => ({
      box: { x: 3.2 + i * 3.4, y: 0, z: 0.3, w: 0.35, d: 2.4, h: 2.2, tone: 'base', hatch: true } as Box,
      text,
    }));
    const handler: Box = { x: 13.2, y: 0.4, z: 0.3, w: 1.8, d: 1.6, h: 1.8, tone: 'hi', hatch: true };
    return {
      boxes: [track, req, ...gates.map((g) => g.box), handler],
      labels: [under({ ...req, y: 0, d: 2.4 }, 'request'), ...gates.map((g) => under(g.box, g.text)), under({ ...handler, y: 0, d: 2.4 }, 'handler')],
    };
  },
  /** The handler (the lit block) behind its limits: a small body gets in, an oversized one is stopped at the wall. */
  limits: (): Scene => {
    const wall = (x: number, y: number, w: number, d: number): Box => ({ x, y, z: 0, w, d, h: 2.2, tone: 'base', hatch: true });
    const small: Box = { x: 7.1, y: 3.6, z: 0, w: 0.8, d: 0.8, h: 0.7, tone: 'base' };
    const big: Box = { x: 9.6, y: 3, z: 0, w: 2.2, d: 2.2, h: 2.2, tone: 'base', hatch: true };
    return {
      boxes: [
        wall(0, 0, 8, 1), wall(0, 1, 1, 6), wall(7, 1, 1, 2.4), wall(7, 4.6, 1, 2.4), wall(0, 7, 8, 1),
        { x: 3, y: 3, z: 0, w: 2, d: 2, h: 1.6, tone: 'hi', hatch: true },
        small, big,
      ],
      lines: [{ points: [[9.6, 4.1, 0], [8.2, 4.1, 0]], dashed: true }],
      labels: [under(small, '1 KiB'), under(big, '2 MiB → 413')],
    };
  },
  /** An `async *` handler (the lit block) sending events down to a client, one after another. */
  stream: (): Scene => {
    const server: Box = { x: 0, y: 0, z: 0, w: 2.4, d: 2.4, h: 2.4, tone: 'hi', hatch: true };
    const client: Box = { x: 12, y: 0.4, z: 0, w: 1.6, d: 1.6, h: 1.2, tone: 'base', hatch: true };
    const events = [0, 1, 2, 3].map((i): Box => ({ x: 3.6 + i * 2, y: 0.85, z: 0, w: 0.7, d: 0.7, h: 0.7, tone: 'base' }));
    return {
      boxes: [server, ...events, client],
      lines: [{ points: [[2.4, 1.2, 0], [12, 1.2, 0]], dashed: true }],
      labels: [under(server, 'async *'), under({ ...events[1]!, y: 0, d: 2.4 }, 'event'), under(client, 'client')],
    };
  },
  /** One schema (the lit block) and the four things made from it. */
  schema: (): Scene => {
    const schema: Box = { x: 3, y: 3, z: 0, w: 2.2, d: 2.2, h: 2.4, tone: 'hi', hatch: true };
    const out = (x: number, y: number, text: string) => ({ box: { x, y, z: 0, w: 1.6, d: 1.6, h: 0.9, tone: 'base', hatch: true } as Box, text });
    const outs = [out(3.3, -0.4, 'types'), out(-0.4, 3.3, '400'), out(6.8, 3.3, 'openapi'), out(3.3, 7, 'client')];
    return {
      boxes: [schema, ...outs.map((o) => o.box)],
      lines: [
        { points: [[4.1, 1.2, 0], [4.1, 3, 0]], dashed: true }, { points: [[1.2, 4.1, 0], [3, 4.1, 0]], dashed: true },
        { points: [[5.2, 4.1, 0], [6.8, 4.1, 0]], dashed: true }, { points: [[4.1, 5.2, 0], [4.1, 7, 0]], dashed: true },
      ],
      labels: [under(schema, 'schema'), ...outs.map((o) => under(o.box, o.text))],
    };
  },
  /** A controller (the lit block) with the services `inject()` hands it. */
  inject: (): Scene => {
    const ctrl: Box = { x: 5.4, y: 1.6, z: 0, w: 2.4, d: 2.4, h: 2.4, tone: 'hi', hatch: true };
    const svc = (y: number, h: number, text: string) => ({ box: { x: 0, y, z: 0, w: 1.8, d: 1.8, h, tone: 'base', hatch: true } as Box, text });
    const services = [svc(0, 1.4, 'TodoStore'), svc(3.8, 0.9, 'Db')];
    return {
      boxes: [ctrl, ...services.map((s) => s.box)],
      lines: services.map((s) => ({ points: [[1.8, s.box.y + 0.9, 0], [5.4, s.box.y < 1 ? 2.4 : 3.2, 0]] as Vec3[], dashed: true })),
      labels: [under(ctrl, 'inject()'), ...services.map((s) => under(s.box, s.text))],
    };
  },
  /** Steps toward a goal. */
  steps: (): Scene => ({
    boxes: [0, 1, 2, 3, 4].map((i) => ({ x: i * 1.5, y: 0, z: 0, w: 1.5, d: 4, h: 0.6 + i * 0.6, tone: i === 4 ? 'hi' : 'base', hatch: true })),
  }),
} satisfies Record<string, () => Scene>;

export type SceneName = keyof typeof SCENES;
export const SCENE_NAMES = Object.keys(SCENES) as SceneName[];

let seq = 0;
/** Unique, deterministic ids for SVG patterns within one build. */
export const nextId = () => `iso${(seq++).toString(36)}`;

/* ------------------------------------------------------------------ render */

export interface RenderOptions {
  unit: number;
  /** Plate colour the drawing is printed on, or null for ink on the page. */
  plate: string | null;
  accent: string;
  /** Colour of ground lines and labels when drawn on the page. */
  muted: string;
  className?: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const r2 = (n: number) => Math.round(n * 100) / 100;

/** The scene as one self-contained `<svg>` string (decorative: aria-hidden). */
export function renderScene(scene: Scene, o: RenderOptions): string {
  const { unit } = o;
  const id = nextId();
  const b = bounds(scene, unit);
  const pad = 14;
  const labelRoom = scene.labels?.length ? 18 : 0;
  const vb = [b.minX - pad, b.minY - pad, b.maxX - b.minX + pad * 2, b.maxY - b.minY + pad * 2 + labelRoom].map(r2);
  const tones: Tone[] = ['base', 'hi', 'ink', 'accent'];
  const pal = Object.fromEntries(tones.map((t) => [t, palette(t, o.plate, o.accent)])) as Record<Tone, Palette>;
  const lineColour = o.plate ? 'rgba(255,255,255,0.7)' : o.muted;
  const pt = (p: Vec3) => project(p, unit).map(r2).join(',');
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}" width="${vb[2]}" height="${vb[3]}" aria-hidden="true" focusable="false"${o.className ? ` class="${esc(o.className)}"` : ''}>`,
    '<defs>',
    ...tones.map(
      (t) =>
        `<pattern id="${id}-${t}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(60)"><line x1="0" y1="0" x2="0" y2="4" stroke="${pal[t].edge}" stroke-opacity="0.28" stroke-width="0.8"/></pattern>`,
    ),
    '</defs>',
  );
  for (const l of scene.lines ?? []) {
    out.push(`<polyline points="${l.points.map(pt).join(' ')}" fill="none" stroke="${lineColour}" stroke-width="1"${l.dashed ? ' stroke-dasharray="3 3"' : ''}/>`);
  }
  for (const [n, box] of paintOrder(scene.boxes).entries()) {
    const f = faces(box, unit);
    const tone = box.tone ?? 'base';
    const p = pal[tone];
    // --i orders the build-up: a scene's own step when it has one, else back to front.
    out.push(
      `<g class="blk${tone === 'hi' || tone === 'accent' ? ' hi' : ''}" style="--i:${box.step ?? n}" stroke="${p.edge}" stroke-width="0.75" stroke-linejoin="round">`,
      `<polygon points="${f.left}" fill="${p.left}"/>`,
      `<polygon points="${f.right}" fill="${p.right}"/>`,
      box.hatch ? `<polygon points="${f.right}" fill="url(#${id}-${tone})" stroke="none"/>` : '',
      `<polygon points="${f.top}" fill="${p.top}"/>`,
      '</g>',
    );
  }
  // Labels last, so no block hides one.
  for (const l of scene.labels ?? []) {
    const [x, y] = project(l.at, unit);
    out.push(
      `<text x="${r2(x)}" y="${r2(y + 16)}" text-anchor="middle" fill="${lineColour}" font-family="Geist Mono, ui-monospace, monospace" font-size="9" letter-spacing="0.4">${esc(l.text)}</text>`,
    );
  }
  out.push('</svg>');
  return out.join('');
}

export function sceneByName(name: SceneName): Scene {
  return SCENES[name]();
}
