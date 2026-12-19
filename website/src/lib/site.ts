import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Everything about the site that is not copy. The repository is the source of truth for both. */
export const REPO = 'https://github.com/restyjs/resty';
/** The site is served at the root of restyjs.github.io (see the restyjs/restyjs.github.io repository). */
export const ORIGIN = 'https://restyjs.github.io';
export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
export const SITE_URL = ORIGIN + BASE;
export const INSTALL = 'npm create @restyjs@next my-api';

/** A site path with the base in front: url('/docs') is '/docs', or '/preview/docs' with DOCS_BASE=/preview. Leaves full URLs and #fragments alone. */
export const url = (path: string) => (/^(https?:|mailto:|#)/.test(path) ? path : BASE + (path === '/' ? '/' : path));

/** The repository root, one level above website/. */
export const repoRoot = () => join(process.cwd(), '..');

export interface Release {
  version: string;
  /** The first paragraph of the entry: what the release does. */
  summary: string;
  /** The entry's bullet points. */
  items: string[];
  /** GitHub's anchor for the entry's heading in CHANGELOG.md. */
  anchor: string;
}

/** Every entry in packages/v3/CHANGELOG.md (`## 3.0.0-rc.2`), newest first. */
export function releases(): Release[] {
  const md = readFileSync(join(repoRoot(), 'packages/v3/CHANGELOG.md'), 'utf8');
  return md.split(/^## /m).slice(1).map((chunk) => {
    const [head = '', ...rest] = chunk.split('\n');
    const version = head.trim();
    const body = rest.join('\n').trim();
    const summary = body.split(/\n\s*\n/)[0]!.replace(/\s+/g, ' ').trim();
    const items = [...body.matchAll(/^- ([\s\S]*?)(?=\n- |\n\n|$)/gm)].map((m) => m[1]!.replace(/\s+/g, ' ').trim());
    return { version, summary, items, anchor: version.toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/ /g, '-') };
  });
}

/** The newest release. */
export const latestRelease = (): Release => releases()[0]!;
