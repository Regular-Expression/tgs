# AGENTS.md

Guidance for any AI coding agent (Claude Code, Codex, etc.) working in this repo.
This file is the **single canonical guide** — `CLAUDE.md` just imports it. It's an
**index + gotchas**, not a manual: it points you to the file to read when a task
actually needs it.

## Project Overview

ThatGoodSht (TGS) is an independent music curation platform. Monorepo, three packages
(no root workspace — each has its own `pnpm-lock.yaml`):

- **`next-js/`** — Next.js 16 frontend (App Router, React 19, TypeScript, Tailwind)
- **`thatgoodsht/`** — Sanity v3 CMS (content studio)
- **`scripts/`** — Standalone media/video tooling + SOTD bulk import (Node / bash + ffmpeg). See [scripts/ tooling](#scripts-tooling).

## Commands

All **pnpm**. Run inside the relevant package.

- **`next-js/`**: `pnpm dev` (port 3000) · `pnpm build` · `pnpm start` · `pnpm lint`
- **`thatgoodsht/`**: `pnpm dev` (Studio) · `pnpm build` · `pnpm deploy` (to Sanity.io)

## Architecture

### Data flow
- **Sanity** content is fetched at request time via GROQ through the `sanityFetch()` helper in `src/app/client.tsx` (wraps `next-sanity` with ISR revalidation — 30s dev, 60s prod). Project `fnvy29id`, dataset `tgs`.
- **Shopify** Storefront API powers the shop. Shared client: `src/lib/shopify.ts` (creds via `NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN` / `NEXT_PUBLIC_SHOPIFY_ACCESS_TOKEN` in `.env.local`). Product data via the `getProduct(handle)` helper.

### Gotchas / non-obvious patterns
- **Persistent audio**: root `layout.tsx` fetches the current SOTD and renders one persistent `<audio>`; metadata is shared via `SotDataContext` so children don't re-fetch.
- **Server-first**: pages are server components by default; `"use client"` only for interactivity (p5 visualizer, audio controls, animations, shop carousel/variant selector). Heavy libs (p5.js, react-konva) load via `next/dynamic` with `ssr: false`.
- **Shop cart flow**: cart ID lives in a cookie. Server Components *can't* set cookies, so the cart page redirects to `/shop` (a Route Handler) with a `returnTo` param when a cart must be created or is stale. All GraphQL uses **parameterized variables — never string interpolation**.
- **Shop product pages**: server components fetch variants from Shopify, pass them to shared client components (`HorizontalCarousel`, `VariantSelector`) in `shop/product/components/`. Sold-out variants render greyed/disabled. Images are hardcoded (Sanity CDN). Route→handle map below.
- **Catch-all routes**: blog posts (`blog/[...slug]`) and feature albums (`feature/2024|2025/[...slug]`).

### Year-end album wheel (`(wheel)/`)
One long scroll drives everything: read a review, the wheel turns, read the next. Sits in its own
route group so it skips the `feature/` nav layout. Shared code is in `(wheel)/_wheel/`; each route is
just a query passed to `wheelPage()`:
- `/feature/2026` — live `yearEndAlbum` entries; a 404 until the first is published.
- `/feature/2026/flat` and `/feature/2026/flat-black` — the same entries on flat wheels, unlinked and noindexed.
- `/feature/2025/wheel` — the 2025 `albums`, unlinked and noindexed. `/feature/2025` is still the real page.

- **`wheel.ts`** — all motion, layout and canvas drawing (no React state). Scroll position maps to an
  album + how far through its text or turn (`at()`); throwing the wheel or shuffling takes over
  (`spin`) and hands back on landing. The page colour comes from the cover, darkened until white text
  clears 5.4:1 (`pageColor`). It's painted on `<body>` too: Safari tints its bars (and the iPhone Duo's
  surround) from there, and samples `position: fixed` layers only once, so the root must not be fixed.
  Two layouts, picked in `layout()`: `stack` (phone, wheel on top) and `side` (landscape windows, text left,
  wheel side-on at the right). The list loops: each end holds a copy of the other, swapped for the
  real one on landing. Going back takes a firmer pull (`NUDGE_BACK`) and lands at the top of the review.
  A swipe that starts mid-review stops at its end (`fromEnd`), so the last lines can be read; the next one turns.
  A thumb that stays down and keeps pulling (`PUSH`) turns it without lifting.
  **Never set `scrollTop` while native scrolling is live**: iOS keeps its momentum and writes it back over
  ours. Once the finger lifts inside a turn, `takeOver()` switches native scroll off, plays the turn by
  moving `v`, and `land()` sets the real position before switching it back on.
  **Order is random**: `mixed()` reorders `reviews` in the browser on every visit and every shuffle press, so
  DOM order isn't wheel order; go through `layers`. The bare path opens on a random album, a slug on its own.
- **`look.ts`** — what a look has to draw; `glass.ts` and `flat.ts` are the two files, picked by `look` in `wheelPage()`.
  `glass.ts` (the default) lights the wheel and its iPod-style click wheel in one WebGL fragment shader on its own
  canvas, with names and covers on a 2D canvas above. With no WebGL, or while the context is lost, `plain()` draws it
  flat. Brand purple is only on the centre button and pointer; the light in the picked wedge is the page colour, brightened.
  `flat.ts` is the same wheel unlit, in two paints: `flat` (brand colours, rim lights) and `flat-black`.
- **`card.ts` + `CardMaker.tsx`** — the Instagram card maker at `/feature/2026/export`, unlinked and noindexed.
  Draws 1080x1440 cards on a canvas with the same wheel, picks a text size per review (47px down to
  28px, then fades out with a read-more line) and exports PNGs as posts or 1080x1920 stories (the share sheet on phones, so they save to Photos). Settings per album live in localStorage.
- **`video.ts` + `VideoMaker.tsx`** — the carousel opener videos at `/feature/2026/export/video`, unlinked and noindexed.
  Three 1080x1440 films (wheel left, bottom, right), each the glass wheel ticking through its albums over a VHS
  background, one album per 0.8s; every frame is a function of time, so it loops. Which albums go in which video,
  and their order, is set in the page and kept in localStorage. Download records the canvas in real time with
  `MediaRecorder` (MP4 where the browser can, else WebM), so the tab has to stay in front.
- **`WheelReviews.tsx`** — renders every review once as a layer, plus the click wheel's buttons (previous, next, shuffle).

### Blog byline + reader background switch (`blog/[...slug]`)
Each post can carry a custom `bgColor` (Sanity, `@sanity/color-input`). On the post page:
- **`BlogBg.tsx`** — `PersistentBlogBackdrop` (the `#blog-bg` full-bleed div) lives in
  `blog/[...slug]/layout.tsx` so it **survives navigation between posts** — that's what
  lets its `background-color` cross-fade from one article to the next (a fresh element per
  page would hard-cut). The live color is pushed in by `BlogBgSync` (a render-nothing
  client cmp in `page.tsx`) via a layout-effect store; the layout resolves the first-paint
  color server-side so a hard load doesn't flash. `BlogBgSwitch` is the reader control in
  the byline — "dots" shows two circles (post color + default), tap to pick; persisted in
  localStorage (`tgs-blog-bg-mode`), mirrors `PlatformSwitcher`'s external-store pattern.
- The default (non-custom) background and switch shape are constants in **`bgStyle.ts`**.
  Byline alignment values (switch stroke `1.5px`, Spotify switcher `-7px` margin, byline
  text `translateY(2.5px)`) are hardcoded inline in the components.

**Blog byline tuner (removed).** Those alignment/sizing numbers were originally dialed in
with a dev-only live "tuner" — a draggable, ⌥B-toggled panel (`BgColorTuner.tsx`) that
hot-swapped a `<style id="blog-bg-styles">` (`BgStyles.tsx` + `generateBgCss()` emitting
`--blog-*` CSS vars) for instant preview and saved to `bgStyle.json` via a dev-only
`POST /api/bg-style` (403 in prod). Each component read `var(--blog-…, fallback)`. It's all
been ripped out and the values inlined. **To rebuild:** re-add a CSS-var layer + a stylesheet
injector + a dev-only fetch-to-disk endpoint, and a hidden panel that hot-swaps the
stylesheet and POSTs the JSON. Knobs it had: bg color, switch shape (pill/dots), switch
width + stroke, switch/Spotify bottom padding, Spotify bottom margin (±), byline text
translateY (±) + line-height, and a debug-border toggle outlining the three byline pieces.

### Sanity schema types (`thatgoodsht/schemaTypes/`)
`posts.ts` (blog; also YouTube interviews via conditional fields) · `sotd.ts` (Song of the Day: audio + datetime) · `albums.ts` (Top 50 features, 2024 and 2025) · `yearEndAlbum.ts` (Top 50 of 2026) · `event.ts` · `playlists.ts` · `blockContent.ts` (rich text + Spotify/Apple embeds) · `writer.ts`

### Shopify product handles
| Route | Handle |
|-------|--------|
| `shop/product/tgs-hoodie` | `tgs-hoodie` |
| `shop/product/tgs-pants` | `tgs-sweatpants` |
| `shop/product/tgs-ring` | `thatgoodsh-t-ring` |
| `shop/product/quintaro` | `quintaro-dvd` + `quintaro-cd` (two separate products) |

### p5.js backgrounds (`next-js/src/app/ui/`)
Homepage backgrounds are p5 sketches loaded via `next/dynamic` (`ssr: false`), each wrapping the shared `P5Background.tsx` (handles p5 lifecycle; takes a `sketch: (s: p5) => void` prop). The active one rotates — check the import in `Home.tsx` (the homepage's client half; `page.tsx` is the server half that fetches the Top 50 albums for it). To swap, change that line:
```tsx
const DynamicComponentWithNoSSR = dynamic(() => import("./ui/FireworksBackground"), { ssr: false });
```
Sketch files in that dir: `Backround.tsx` (grid), `FireworksBackground`, `CheckerboardBackground`, `SpiralBackground`, `GlitchBackground` (halftone pixel-sort), `HalftoneBackground`, `used_PixelWarpBackground` (square starfield warp), `used_VHSBackground` (tape-tracking bars), `BeatRingsBackground` (pixel rings per beat), `LavaBackground` (banded metaballs, ambient), `MarqueeBackground` (bitcount tickers), … — each exports a default component + named sketch fn. Read the file for the specifics.

Filename prefixes track rotation history: **`used_`** = already had a turn as the live
homepage background (don't re-pick it until the rest have run), **`unused_`** = built but
never shipped / retired, no prefix = still waiting for its turn. Rename the file when you
rotate one in, and update the import in `Home.tsx` to match.

Most of these are audio-reactive: each file carries its own copy of the `getAudioTap()` /
`sampleLevel()` pair that RMS-samples the persistent `#myAudio` element (see
`unused_FlowFieldBackground.tsx` for the canonical version). Sketches that want per-beat
behavior derive it locally — a transient above a slow EMA of the level, rate-limited by a
frame cooldown. Canvas text can't name a `next/font` family (the names are hashed), so
`MarqueeBackground` registers `public/fonts/bitcount-prop-single.ttf` (byte-identical to
`font_title.ttf`) via `FontFace` under a stable name, same as `playlists/export/artistCardCanvas.ts`.

**Top 50 wheel on the homepage.** While the year-end list is the thing to push, `ui/HomeWheel.tsx` (the glass wheel from
`(wheel)/_wheel/glass.ts`, whole and at rest, twenty random albums as covers round the rim, the list's title on the hub) is
the whole page: no CD, no song title, no corner links. Tap it and it spins (to the album tapped, or at random from the hub), or drag it round and let go and it carries on;
it lands, then travels to exactly where the feature keeps its own wheel (up on a phone, right and side-on on a wide window; the
sums in `Home.tsx` mirror `layout()` in `wheel.ts`, so change them together) and routes to `/feature/2026/<that album>`.
`?capture=1` and `?disc=0` still give the CD page, so `pnpm capture` is unchanged; with no 2026 albums the CD comes back.

### Shared components (`next-js/src/app/components/`)
- `ChevronDots` — pixel-art dotted chevron SVG (matches bitcount-filled font). Props: `color`, `direction` (`left`/`right`), `className`. Nav arrows site-wide.
- `PlatformSwitcher` — Spotify/Apple Music toggle pill; also exports `usePlatform()`. Used on `/playlists` and `/blog`.

### Styling & conventions
- Brand tokens in `next-js/tailwind.config.ts`: `tgs-pink` #ed9df9, `tgs-purple` #6c5cbe, `tgs-dark-purple` #3D3564, `tgs-gray` #DBDBDB. Font utility classes: `font-bit` (bitcount display), `font-roc` / `font-roc-variable` (body), `font-title` (bitcount-filled titles) — backed by CSS vars over local TTFs in `next-js/` root.
- Path alias: `@/*` → `./src/*` (`tsconfig.json`).
- Sanity package Prettier: no semicolons, single quotes, 100 char width, no bracket spacing.

## scripts/ tooling

Standalone tools in `scripts/`. They're independent — chaining them (e.g. greenscreen a clip, then put a song behind it) means running the tool, then a separate `ffmpeg` step. **Read the linked skill/header/README before driving any of them**; this table is only a router.

| Plain-English ask | Tool | Read first |
|---|---|---|
| Greenscreen a video into a picture | `scripts/greenscreen/render.sh` | render.sh header — pairs `N.png` (Figma frame w/ green rect) + `N.mov\|.mp4` → `N_output.mp4`; **audio comes from the source video**, so "add a song behind it" is a separate ffmpeg mux |
| Carousel of 30s IG videos from images + mp3s | `/bg-audio` → `scripts/make-bg-audio.js` | your agent's `skills/bg-audio/SKILL.md` (`.claude/` or `.codex/`) |
| Add endcards/outros to vertical clips | `/endcards` → `scripts/endcards/make-endcard-clip.sh` | your agent's `skills/endcards/SKILL.md` (`.claude/` or `.codex/`) |
| Screen-record the homepage SOTD background | `pnpm capture` → `scripts/homepage-capture/capture-homepage.js` | file header |
| Bulk-import / unschedule SOTD songs | `scripts/sotd-import/*` | `scripts/sotd-import/README.md` |
| (retired) YouTube interview import | `scripts/retired/import-youtube.js` | parked — not in active use |
