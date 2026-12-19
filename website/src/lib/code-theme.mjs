import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The Shiki theme for every code block, built from src/styles/tokens.css.
 * @returns {import('shiki').ThemeRegistration}
 */
export function codeTheme() {
  // Code is coloured from the same tokens as the page (src/styles/tokens.css), each pair at 4.5:1 or more on --raise.
  const css = readFileSync(join(process.cwd(), 'src/styles/tokens.css'), 'utf8');
  const t = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map((m) => [m[1], m[2]]));
  return {
    name: 'resty-light',
    type: 'light',
    colors: { 'editor.background': t.raise, 'editor.foreground': t.ink },
    tokenColors: [
      { scope: ['comment', 'punctuation.definition.comment'], settings: { foreground: t.muted } },
      { scope: ['string', 'punctuation.definition.string', 'string.unquoted'], settings: { foreground: t.moss } },
      {
        scope: ['constant.numeric', 'constant.language', 'constant.character', 'constant.other', 'support.constant'],
        settings: { foreground: t.vermilion },
      },
      {
        scope: ['keyword', 'storage', 'storage.type', 'storage.modifier', 'keyword.control', 'keyword.other'],
        settings: { foreground: t.cobalt },
      },
      {
        scope: ['entity.name.function', 'support.function', 'support.function.builtin', 'entity.name.command'],
        settings: { foreground: t.cobalt },
      },
      {
        scope: ['support.type.property-name', 'variable.other.key', 'meta.object-literal.key', 'entity.name.tag', 'keyword.other.definition'],
        settings: { foreground: t['ink-2'] },
      },
      { scope: ['entity.name.section', 'entity.other.attribute-name', 'meta.tag.table', 'entity.name.type', 'support.type'], settings: { foreground: t.vermilion } },
      { scope: ['punctuation', 'meta.brace', 'keyword.operator'], settings: { foreground: t['ink-2'] } },
      { scope: ['variable', 'variable.parameter', 'variable.other'], settings: { foreground: t.ink } },
      { scope: ['markup.inserted'], settings: { foreground: t.moss } },
      { scope: ['markup.deleted'], settings: { foreground: t.vermilion } },
    ],
  };
}
