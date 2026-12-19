# Resty.js website

The site at <https://restyjs.github.io/resty/>: a landing page, the v3 documentation, the changelog, and the
same pages as Markdown for agents (`/docs/<page>.md`, `/llms.txt`).

## Where the content lives

Nothing here is copy that also exists elsewhere. The site renders the repository's own files:

| Page | Source |
| --- | --- |
| `/docs/...` | `docs/**/*.md` (`docs/README.md` is `/docs`, `docs/api/README.md` is `/docs/api`) |
| `/docs/migration` | `packages/v3/MIGRATION.md` |
| `/changelog` | `packages/v3/CHANGELOG.md` |
| version stamp, "What's new" | the newest entry in `packages/v3/CHANGELOG.md` |

The docs are plain Markdown that also reads well on GitHub: link between pages with relative `.md` links
(`[guards](auth.md#guards)`); `src/lib/docs.ts` turns them into site routes and sends links to other
repository files to GitHub. A link to a page that does not exist fails the build.

To add a page: write `docs/<name>.md` and add it to `NAV` in `src/lib/docs.ts`. The build fails if a page
is missing from the sidebar or the sidebar names a page that does not exist.

## Develop

Needs Node 22.23.4+ (Astro 7's minimum) and pnpm. The site is its own pnpm project, outside the repository's workspace.

```bash
cd website
pnpm install
pnpm dev          # http://localhost:4321/resty
pnpm build        # dist/, then the Pagefind search index
pnpm preview
pnpm anchors      # every internal link and #fragment in dist/ resolves
pnpm pages        # with pnpm preview running: axe and overflow checks on every page
```

The site is served under `/resty`. `DOCS_BASE` overrides the base path (`DOCS_BASE=/ pnpm build`).

## Deploy

`.github/workflows/docs.yml` builds the site on pull requests that touch it, `docs/` or the v3 Markdown, and
deploys `website/dist` to GitHub Pages on every push to master.

## Design

The design language is the one cmod's site uses, after nomuq.com: one framed column ruled by hairlines,
Instrument Sans and Geist Mono, square black buttons with a drawn chevron, colour only on plates, and
isometric drawings generated at build time (`src/lib/iso.ts`). Resty's accent is vermilion. Colours live in
`src/styles/tokens.css` only, and code is highlighted with a Shiki theme built from them
(`src/lib/code-theme.mjs`). Open Graph images are drawn at build time with satori (`src/lib/og.ts`).
