# CLAUDE.md — apps/trust

The Trust Center, **trust.hellofugu.xyz**: what protects a HelloFugu user's data and funds, with a link to check each claim. Its own Next.js app since 13 Nov 2026 (before that it lived inside `apps/docs`). Owner: Axel. Root rules in `/CLAUDE.md` also apply.

**Update this file in the same PR whenever you change setup, commands, routes, content rules or where it is deployed.**

## How it works

- **One source:** each tab is a Markdown file in `content/` (frontmatter `title`, `description`): `index.md` (Overview), `resources.md`, `subprocessors.md`, `faq.md`, `updates.md`. `scripts/build-content.mjs` turns them into `lib/generated/pages.json` (gitignored, the folder is made on a fresh checkout; runs before `dev`, `build`, `typecheck` and `test`). The build fails on an en or em dash.
- **Routes:** `/` (Overview: intro, scope and controls table, controls cards, subprocessors and the 3 newest updates), `/resources`, `/subprocessors`, `/faq`, `/updates` (`app/[section]`), each built from its Markdown by heading: `###` sections become cards, FAQ `##` categories and `###` questions become `<details>` with Expand all / Collapse all. Tabs are `lib/tabs.ts`; a test fails if a page is missing from them or listed twice.
- **For agents:** `/llms.txt`, and every page as Markdown at `/<path>.md` (or with `Accept: text/markdown`), served from `app/md` through `proxy.ts` (Next 16's middleware). `next.config.ts` adds `Link: </llms.txt>; rel="llms-txt"`.
- **Links:** product pages point at the docs, `https://docs.hellofugu.xyz/<page>` (Mintlify, `apps/docs`); keep those slugs in step with `apps/docs/docs.json`. Proof links go to GitHub, NearBlocks, SourceScan or the TEE Explorer. A test fails on any link that is neither a full URL nor a trust page.
- **Rules (Axel, 13 Nov):** no compliance badges or certifications (HelloFugu has none), no "audit" as a claim, no team members' names, no emoji. Every "Yes" in the scope table links to its proof (a test checks it); "N/A" where a control does not apply. Updates only for what git log or the README proves. The repo is public but all rights reserved, so the column says "Source public", never "open source".
- **Look (Ancung, 13 Nov, "it reads like a template"):** the hero is formal and plain (Ancung: a slogan headline and a glow read too casual): the title "HelloFugu Trust Center", one sentence, and Privacy, Security model and Transaction receipts as text links (no "·"), on the page's own background with a fine grid on the right that fades out before the text (`.hero::before`). The Overview opens with a strip of four numbers counted from the content itself (parts in scope, claims with a proof link, controls, subprocessors), so they can't drift. The scope table is drawn from the Markdown by `parseTable` (`lib/markdown.ts`): a "Yes" is a green check pill that opens its proof, "N/A" is quiet; under 700 px it becomes one card per part, the controls that apply first. Stat labels are formal ("Components in scope", "Claims with a verifiable reference"). Control cards get a small neutral line icon (`_components/ControlIcon.tsx`, lucide's shapes inline, picked by title). FAQ categories are sentence case, and an answer slides open and shut (`::details-content` with `interpolate-size`; at once in browsers without it, and with reduced motion), its "+" turning to "×". Subprocessor cards show the service's logo above its name (`_components/SubLogo.tsx`, files in `public/brands/` from `design/brands` and `docs/readme`); NEAR Intents (docs.near-intents.org favicon), FastNear (fastnear.com favicon, cropped to its wordmark, black and white), Phala (phala.com icon), Vercel and Cloudflare (thesvg.org) were downloaded 13 Nov with Ancung's permission. A service added later with no logo file gets a quiet tile with its initials. Update cards (`_components/UpdateCard.tsx`) show the category as a soft lime pill beside the date; on the Overview they are even in height, with three lines of the update and "Read update". Phones get a fade at the right of the tab bar. Scrollbars match apps/fe. Tab titles read "Trust | HelloFugu" and "FAQ | HelloFugu Trust" (one "|" each; Ancung: two read cluttered). A theme button in the header (`_components/ThemeToggle.tsx`) switches light and dark: without a choice the page follows the OS; the choice is `data-theme` on `<html>`, kept in `localStorage` `hellofugu.trust.theme` and set before paint by `themeScript` (`lib/theme.ts`, a plain module because a client module's exports reach the server as references). Every dark rule is written twice, under `:root[data-theme="dark"]` and under the OS query with `:root:not([data-theme="light"])`. Below 440 px the Docs button gives way to it. `app/opengraph-image.jpg` is the hero at 1200 x 630 (rendered from the page; rebuild it if the hero changes).
- **Windows:** `scripts/build-content.mjs` reads CRLF line ends (git autocrlf) as LF, or the frontmatter isn't found.
- Styles: plain CSS (`app/globals.css`) with the web app's Stone & Lime tokens, light and dark by `prefers-color-scheme`, 16px gutters, no horizontal scroll at phone width.

## Commands

```sh
bun install
bun run dev          # http://localhost:3400
bun run typecheck
bun run test         # node:test: tabs, content rules, links, Yes has proof, llms.txt, markdown, proxy
bun run build
```

## Deploy

On **Vercel**, project `hellofugu-trust` (created 13 Nov; `vercel.json` sets the Next.js framework, since a project made with `vercel project add` has no preset and the build looks for `public/`), deployed by Axel with the Vercel CLI from this folder: `vercel build --prod`, then `vercel deploy --prebuilt --prod`. Domain on the project: `trust.hellofugu.xyz`, a `CNAME trust → 0d1d4df456d2b41a.vercel-dns-017.com` in the `hellofugu.xyz` Cloudflare zone (DNS only, not proxied); the DNS change is on the box owner's side (James), with Axel's approval. No env vars. CI: `.github/workflows/trust.yml`.
