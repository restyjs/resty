import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Parse the `:root` block of a tokens stylesheet into name → value (literal values only). */
export function parseTokens(css: string): Record<string, string> {
  const block = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

/** The site's colour tokens, read at build time from the single source, src/styles/tokens.css. */
export function readTokens(): Record<string, string> {
  return parseTokens(readFileSync(join(process.cwd(), 'src/styles/tokens.css'), 'utf8'));
}

export type PlateColour = 'vermilion' | 'cobalt' | 'carbon' | 'moss';
export const PLATES: readonly PlateColour[] = ['vermilion', 'cobalt', 'carbon', 'moss'];

/** A drawing and the plate it is printed on. */
export interface Figure { scene: import('./iso').SceneName; plate: PlateColour }
