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

/** Week one: five day-blocks rising toward the deployed build on day 5. */
export function daysScene(): Scene {
  const boxes: Box[] = [1, 2, 3, 4, 5].map((n, i) => ({
    x: i * 2.6, y: 0, z: 0, w: 1.8, d: 3, h: 0.9 + i * 0.75,
    tone: n === 5 ? 'accent' : 'base', hatch: n !== 5, step: i,
  }));
  return {
    boxes,
    lines: [{ points: [[0, 4.2, 0], [12.2, 4.2, 0]], dashed: true }],
    labels: boxes.map((b, i) => ({ at: [b.x + 0.9, 4.2, 0] as Vec3, text: `D${i + 1}` })),
  };
}

const grid = (nx: number, ny: number, f: (i: number, j: number) => Box | null): Box[] => {
  const out: Box[] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const b = f(i, j);
    if (b) out.push(b);
  }
  return out;
};

/** Named drawings. Each is specific to what it illustrates. */
export const SCENES = {
  /** Product software: a browser sheet, a phone and a watch, one engine under them. */
  devices: (): Scene => ({
    boxes: [
      { x: 0, y: 0, z: 0, w: 9, d: 7, h: 0.5, tone: 'base', hatch: true },
      { x: 0.8, y: 0.8, z: 0.5, w: 4.6, d: 5.4, h: 0.3, tone: 'hi' },
      { x: 6.2, y: 0.9, z: 0.5, w: 1.6, d: 3.2, h: 2.8, tone: 'hi', hatch: true },
      { x: 6.4, y: 4.8, z: 0.5, w: 1.3, d: 1.3, h: 1.1, tone: 'hi' },
    ],
  }),
  /** Systems: a protocol stack, layer on layer. */
  layers: (): Scene => ({
    boxes: [0, 1, 2, 3].map((i) => ({
      x: i * 0.5, y: i * 0.5, z: i * 1.5, w: 7 - i, d: 7 - i, h: 0.45,
      tone: i === 3 ? 'hi' : 'base', hatch: i % 2 === 0,
    })),
    lines: [0, 1, 2].map((i) => ({ points: [[3.5, 3.5, i * 1.5 + 0.45], [3.5, 3.5, (i + 1) * 1.5]] as Vec3[], dashed: true })),
  }),
  /** Cloud: an organization of accounts on one base, the management account standing tall. */
  org: (): Scene => ({
    boxes: [
      { x: 0, y: 0, z: 0, w: 10, d: 10, h: 0.4, tone: 'base', hatch: true },
      ...grid(3, 3, (i, j) => ({
        x: 1 + i * 3, y: 1 + j * 3, z: 0.4, w: 2, d: 2, h: i === 0 && j === 0 ? 3 : 0.9,
        tone: i === 0 && j === 0 ? 'hi' : 'base', hatch: true,
      })),
    ],
  }),
  /** Security: a workload inside walls it cannot climb. */
  vault: (): Scene => ({
    boxes: [
      { x: 0, y: 0, z: 0, w: 8, d: 1, h: 2.2, tone: 'base', hatch: true },
      { x: 0, y: 1, z: 0, w: 1, d: 6, h: 2.2, tone: 'base', hatch: true },
      { x: 3, y: 3, z: 0, w: 2, d: 2, h: 1.6, tone: 'hi', hatch: true },
      { x: 7, y: 1, z: 0, w: 1, d: 6, h: 2.2, tone: 'base', hatch: true },
      { x: 0, y: 7, z: 0, w: 8, d: 1, h: 2.2, tone: 'base', hatch: true },
    ],
  }),
  /** A dependency graph: modules built in order. */
  modules: (): Scene => ({
    boxes: [
      { x: 0, y: 3, z: 0, w: 2, d: 2, h: 1.2, tone: 'base', hatch: true },
      { x: 3.5, y: 0, z: 0, w: 2, d: 2, h: 1.2, tone: 'base', hatch: true },
      { x: 3.5, y: 6, z: 0, w: 2, d: 2, h: 1.2, tone: 'base', hatch: true },
      { x: 7, y: 3, z: 0, w: 2, d: 2, h: 2.2, tone: 'hi', hatch: true },
    ],
    lines: [
      { points: [[2, 4, 0], [3.5, 1, 0]] }, { points: [[2, 4, 0], [3.5, 7, 0]] },
      { points: [[5.5, 1, 0], [7, 4, 0]] }, { points: [[5.5, 7, 0], [7, 4, 0]] },
    ],
  }),
  /**
   * A dependency graph: two dependencies first, then the
   * module interface that imports them (the lit block), then the binary.
   */
  graph: (): Scene => {
    const fmt: Box = { x: 0, y: 0, z: 0, w: 2, d: 2, h: 1, tone: 'base', hatch: true, step: 0 };
    const json: Box = { x: 0, y: 4.6, z: 0, w: 2, d: 2, h: 1, tone: 'base', hatch: true, step: 1 };
    const lib: Box = { x: 6, y: 2.1, z: 0, w: 2.4, d: 2.4, h: 2.4, tone: 'accent', step: 2 };
    const main: Box = { x: 11, y: 2.4, z: 0, w: 1.8, d: 1.8, h: 1.3, tone: 'base', hatch: true, step: 3 };
    // Each label sits under its block's nearest corner.
    const under = (b: Box, text: string) => ({ at: [b.x + b.w, b.y + b.d, 0] as Vec3, text });
    return {
      boxes: [fmt, json, lib, main],
      lines: [
        { points: [[2, 1, 0], [6, 2.9, 0]] },
        { points: [[2, 5.6, 0], [6, 3.7, 0]] },
        { points: [[8.4, 3.3, 0], [11, 3.3, 0]] },
      ],
      labels: [under(fmt, 'fmt'), under(json, 'json'), under(lib, 'lib.cppm'), under(main, 'main.cpp')],
    };
  },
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
    const under = (b: Box, text: string) => ({ at: [b.x + b.w, b.y + b.d, 0] as Vec3, text });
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
  /** One schema in the middle, typed clients around it. */
  hub: (): Scene => ({
    boxes: [
      { x: 3.2, y: 0, z: 0, w: 1.6, d: 1.6, h: 0.9, tone: 'base', hatch: true },
      { x: 0, y: 3.2, z: 0, w: 1.6, d: 1.6, h: 0.9, tone: 'base', hatch: true },
      { x: 3, y: 3, z: 0, w: 2, d: 2, h: 2.4, tone: 'hi', hatch: true },
      { x: 6.4, y: 3.2, z: 0, w: 1.6, d: 1.6, h: 0.9, tone: 'base', hatch: true },
      { x: 3.2, y: 6.4, z: 0, w: 1.6, d: 1.6, h: 0.9, tone: 'base', hatch: true },
    ],
    lines: [
      { points: [[4, 1.6, 0], [4, 3, 0]], dashed: true }, { points: [[1.6, 4, 0], [3, 4, 0]], dashed: true },
      { points: [[5, 4, 0], [6.4, 4, 0]], dashed: true }, { points: [[4, 5, 0], [4, 6.4, 0]], dashed: true },
    ],
  }),
  /** Many small packages, each its own height. */
  packages: (): Scene => ({
    boxes: grid(4, 4, (i, j) => {
      const h = [0.6, 1.4, 0.9, 1.9][(i * 3 + j * 2) % 4]!;
      return { x: i * 2, y: j * 2, z: 0, w: 1.4, d: 1.4, h, tone: i === 1 && j === 2 ? 'hi' : 'base', hatch: true };
    }),
  }),
  /** A transaction moving through declared states. */
  states: (): Scene => ({
    boxes: [0, 1, 2, 3, 4].map((i) => ({
      x: i * 2.2, y: i % 2 === 0 ? 0 : 1.4, z: 0, w: 1.4, d: 1.4, h: i === 4 ? 1.8 : 1,
      tone: i === 4 ? 'hi' : 'base', hatch: true,
    })),
    lines: [0, 1, 2, 3].map((i) => ({
      points: [[i * 2.2 + 1.4, (i % 2 === 0 ? 0 : 1.4) + 0.7, 0], [(i + 1) * 2.2, ((i + 1) % 2 === 0 ? 0 : 1.4) + 0.7, 0]] as Vec3[],
    })),
  }),
  /** Batches on a line; one resumes where it stopped. */
  pipeline: (): Scene => ({
    boxes: [
      { x: 0, y: 1.5, z: 0, w: 11, d: 2, h: 0.35, tone: 'base', hatch: true },
      ...[0, 1, 2, 3].map((i): Box => ({ x: 0.6 + i * 2.7, y: 1.8, z: 0.35, w: 1.4, d: 1.4, h: 1.1, tone: i === 2 ? 'hi' : 'base', hatch: true })),
    ],
  }),
  /** Steps toward a goal. */
  steps: (): Scene => ({
    boxes: [0, 1, 2, 3, 4].map((i) => ({ x: i * 1.5, y: 0, z: 0, w: 1.5, d: 4, h: 0.6 + i * 0.6, tone: i === 4 ? 'hi' : 'base', hatch: true })),
  }),
  /** One engine on a plinth, three ports on top. */
  plinth: (): Scene => ({
    boxes: [
      { x: 0, y: 0, z: 0, w: 7, d: 7, h: 1.6, tone: 'base', hatch: true },
      { x: 0.7, y: 0.7, z: 1.6, w: 1.6, d: 1.6, h: 1.4, tone: 'hi', hatch: true },
      { x: 4.7, y: 0.7, z: 1.6, w: 1.6, d: 1.6, h: 1.4, tone: 'hi', hatch: true },
      { x: 2.7, y: 4.7, z: 1.6, w: 1.6, d: 1.6, h: 1.4, tone: 'hi', hatch: true },
    ],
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
  for (const l of scene.labels ?? []) {
    const [x, y] = project(l.at, unit);
    out.push(
      `<text x="${r2(x)}" y="${r2(y + 16)}" text-anchor="middle" fill="${lineColour}" font-family="Geist Mono, ui-monospace, monospace" font-size="9" letter-spacing="0.4">${esc(l.text)}</text>`,
    );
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
  out.push('</svg>');
  return out.join('');
}

export function sceneByName(name: SceneName | 'days'): Scene {
  return name === 'days' ? daysScene() : SCENES[name]();
}
