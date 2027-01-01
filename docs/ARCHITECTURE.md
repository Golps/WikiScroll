# Architecture

This page describes how WikiScroll is organized: where things live and which rules hold across the codebase. For the reasoning behind the reliability work, see [ENGINEERING.md](ENGINEERING.md). For setup and deployment, see [DEVELOPMENT.md](DEVELOPMENT.md).

## Bird's-eye view

WikiScroll has two parts, deployed together as a single Cloudflare Worker with static assets:

1. **An Astro-built static front end** (`src/` + `public/` → `dist/`). Astro components generate HTML at build time; ordered CSS modules are bundled into one content-hashed stylesheet and classic browser scripts are copied as static files. No Astro client router, hydration runtime or server adapter is added. The existing Worker continues to own APIs and request handling. The browser holds all user data (saved articles, collections, history, settings) in `localStorage`, with IndexedDB as a second copy of saved articles.
2. **A Worker** (`worker/`). It answers a few JSON endpoints that turn Wikimedia's APIs into ready-to-read cards. It verifies metadata for shared links and collections, and serves prebuilt preview artwork. It has no database: its only state is Cloudflare's edge cache, in-memory maps for coalescing requests, and rate-limit bindings.

Feeds in all 15 languages read first from a third, static part: the prebuilt card library in R2 at `cards.wikiscroll.com`, which the browser downloads directly (rebuilt from Wikimedia's weekly dumps: English every week, the other languages in rotation about every three weeks). The Worker path below is its fallback, and also serves live travel search and "On this day". See [CARD-LIBRARY.md](CARD-LIBRARY.md).

The diagram below shows ordinary preloading. Online Wikipedia and unfiltered Wikivoyage openings include a per-draw random key and bypass completed shared batches; they reuse source metadata and coalesce retries of that exact draw. Topic and Help openings follow the same rule. Offline openings use an exact-settings local reserve or eligible starter content.

```mermaid
sequenceDiagram
  participant R as Reader (browser)
  participant W as Worker
  participant C as Edge cache
  participant M as Wikimedia APIs
  R->>W: GET /api/articles?mode=wiki&lang=en&depth=3&batch=17
  W->>C: look up batch slot
  alt fresh or stale hit
    C-->>W: cached cards
    W-->>R: cards (stale ones trigger a background refresh)
  else miss
    W->>M: random candidates (no introductions yet)
    W->>M: complete candidate pageviews, chunks of 5
    W->>W: select candidates by requested depth
    W->>M: introductions for selected candidates, chunks of 5
    W-->>R: cards that are ready within the answer budget
    W->>C: store the completed batch
  end
```

The browser asks the Worker for batches and keeps a reserve queued ahead of the card on screen. If the Worker can't be reached, the browser calls the Wikimedia API directly, with its own deadlines and request budget.

## Code map

### Frontend templates and styles

`src/pages/index.astro` composes the reader shell. Shared reading preferences, discovery controls and travel forms live in `src/components/settings/`; `collections/CollectionDialogs.astro` renders inert dialog templates that browser code clones with instance-specific IDs. AboutContent.astro is shared by the public About page and its dialog.

`src/styles/reader.css` imports the existing cascade in order. Vite emits one stylesheet; `scripts/astro-offline.mjs` minifies the browser scripts, adds the stylesheet's generated URL to the service-worker precache and hashes the generated HTML/CSS into the shell cache identity. `scripts/build.mjs` serializes builds sharing `dist/`.

### `public/`: the browser app

| File | Responsibility |
|---|---|
| `app.js` | The core: constants, state and persistence, the supply queue, card rendering, likes and collections, settings, gestures (touch, mouse, trackpad, keyboard), maps and "On this day". |
| `atlas.js` | Presentation only: fitting excerpts to the space available, making closed drawers `inert`, keeping the current card in place across resizes, dialog dismissal, theme metadata. |
| `features.js` | Wikivoyage travel filters (including the end-of-results card), and sharing and importing collection snapshots. |
| `discovery.js` | The dismissible "follow your curiosity" hint for first-time readers. |
| `lang.js`, `i18n.js` + `translations/<lang>.js` | Interface localization. `lang.js` loads the reader's dictionary (one small file per language) as early as possible; `i18n.js` applies it through a `MutationObserver`. Article text is excluded. |
| `sw.js` | Service worker: offline app shell (one complete release, checked against digests from the build), network-first page loads with a 2.5-second fallback to cache, and a cache of up to 80 Wikimedia images. Of the 14 dictionaries it keeps only those of the languages the reader uses: the page names the current one, and an update carries over the ones used before. |
| `data/starter/` | The bundled card pool for offline openings and Wikimedia outages in all 15 library languages, grouped by language, depth and travel and split into shards of 60. Each reader loads one random shard; the service worker keeps one per set of the reader's language. Sampled from the card library by `scripts/build-starter.mjs` each Monday, for each language whose library was rebuilt. Online openings still wait for an independent live draw. See [STARTER-SOURCES.md](STARTER-SOURCES.md). |
| `data/facts/` | The Did you know cards (English), filed by page ID into 64 small files. The reader loads one at random and mixes its cards into the unfiltered feed (`withFacts` in `app.js`). Refreshed from the list in `scripts/fact-picks.json` by `scripts/build-facts.mjs` in the same weekly job. See [ENGINEERING.md](ENGINEERING.md). |

### `worker/`: the Cloudflare Worker

| File | Responsibility |
|---|---|
| `index.js` | Entry point and routing. Builds `/api/articles` and `/api/travel` batches, bounds upstream calls (`upstream`), serves link-preview HTML to bots, serves static assets, and optionally injects the analytics beacon. |
| `topics.js` | `/api/topics`: samples articles for a topic by walking random branches of Wikipedia's category tree, then filters them by depth. |
| `vital.js` | *Popular* and *Known* depths: builds and caches Wikipedia's Level 3 and Level 4 vital-article lists, and maps them to other languages through interlanguage links. |
| `pageviews.js` | Completes pageview data 5 pages at a time, averages views while ignoring publication lag, and scales depth ranges per language. |
| `extracts.js` | Fetches introductions separately, in parallel chunks of 5. |
| `needs.js` | Help Wikipedia: finds maintenance needs through hidden tracking categories, and samples articles that need work. |
| `today.js` | `/api/today`: parses Wikipedia's "On this day" feed into exact page-ID matches and occasional surprise cards. |
| `collections.js` | Decodes and validates shared collections, renders the verified collection page, and serves prebuilt PNG preview artwork. |
| `verified.js` | Fetches article metadata again from Wikimedia by page ID, for shared links and collections. |
| `runtime.js` | One invocation budget for fetch and cache operations, a shared upstream scheduler, deadlines and cooldowns. |
| `supply.js` | Bounded reusable source records for readership, introductions and maintenance tags, isolated by edition/source; a separate bounded, short-lived cache for retries of individual opening draws. |
| `security.js` | Rate-limit checks that fail closed, the `429` response, security headers on every response, and the page's Content Security Policy (`PAGE_CSP`). |
| `languages.js` | The 15 supported languages, shared by the router and shared collections. |
| `travel.js` | Travel search rules: reading one or more places, matching guides to a place, alternating between places, and the per-place pagination cursor. |

### Everything else

| Path | Purpose |
|---|---|
| `test/` | `node --test` suites for the Worker modules, plus browser logic extracted from `public/*.js` and run in `node:vm` sandboxes. |
| `scripts/` | `deploy.sh` (token-scoped deployment), `build.mjs` + `astro-offline.mjs` (static build and offline stylesheet integration), `build-branding.mjs` (regenerates icons and renders the outlined share image), `build-starter.mjs` (the bundled starter pool), `fact-picks.json` + `build-facts.mjs` + `fact-text.mjs` (the Did you know cards), `build-library.mjs` (the prebuilt card libraries for all 15 languages in R2; see [CARD-LIBRARY.md](CARD-LIBRARY.md)), `article-text.mjs` (where each library card's text starts). |
| `branding/` | Logo sources and the approved raster social artwork. |
| `wrangler.jsonc` | Worker configuration: static assets, rate-limit bindings and observability. |
| `docs/` | This documentation and the images used in the README. |

## Data model

Articles move through the system in one small shape:

```js
{ id: 'w12345',            // 'w' = Wikipedia, 'v' = Wikivoyage, then the page ID
  src: 'wiki',             // 'wiki' | 'how' (Wikivoyage)
  title, body,             // plain text, stripped of HTML
  img: 'https://upload.wikimedia.org/…',
  url: 'https://en.wikipedia.org/wiki/…',
  desc?, topic?, needs? }  // short description, requested topic, maintenance needs
```

The browser stores data under stable keys: `ws_liked`, `ws_collections`, `ws_history`, `ws_settings`, `ws_topics`, `ws_travel_filters`, `ws_stats_*`, `ws_weekly_*`, `ws_read` and `ws_feed_reserves`, plus the `wikiscroll` IndexedDB database. These keys are part of the app's compatibility contract: changing them would erase readers' libraries.

## Invariants

These rules hold across the codebase, and many are enforced by tests. Changes should preserve them.

- **No personalization from behavior.** Feed requests contain explicit choices (source, language, depth, topics, Help Wikipedia mode and travel filters), a batch slot, and an ephemeral opening draw when needed. Likes and previous cards never personalize live selection; history stays on-device and can order offline reserves. The record of read articles (`ws_read`) also stays on-device and only puts unread articles before read ones.
- **Depth means readership, not length.** Excerpt length is never used as a stand-in for depth. Pages with unknown readership never qualify as *Obscure*. The only exception is a reported Wikimedia outage, when an empty feed may show saved or starter cards from another depth under the "Waiting for Wikipedia" notice.
- **One feed generation at a time.** Changing source, language or filters increments `fillGeneration`, aborts in-flight requests and cancels animations. Any reply or animation frame from an older generation is discarded.
- **Open copies never overwrite each other.** Saves, collections and history are shared by every tab (and the installed app) on a device. Each change first takes up what another copy stored (`refreshSavedState`), and collections are found by name rather than by position, including in the collection chooser. Settings and topics are merged the same way when written: a copy writes over what is stored only the settings and topics it changed itself (`saveSettings`, `saveTopics`), while each copy keeps showing its own until it reloads.
- **The visible card is never lost.** Clean-up, resizes, supply gaps and gestures keep the reader on the article they are reading.
- **Swipe right only saves.** Double-tapping a card toggles its saved state, just like the Save button and <kbd>L</kbd>. A minus on the bookmark confirms removal.
- **Shared content is re-verified.** Collection links carry IDs. Displayed titles, excerpts and images come from Wikimedia, not from the link.
- **Rate limits fail closed.** If a rate-limit binding is missing or errors, the Worker refuses expensive work instead of doing it without a limit.
- **Mirrored tables stay identical.** `app.js` keeps copies of `VIEW_SCALE`, the list of Wikivoyage languages, `HELP_LANGS` and the 15 languages (`worker/languages.js`) from the Worker. Tests fail if they drift.
- **No inline scripts.** Pages run under a Content Security Policy without `'unsafe-inline'` for scripts, so behavior is attached with listeners, never with `on…=""` attributes or inline `<script>` blocks (JSON-LD data is fine). The API sends no CORS headers; it serves only WikiScroll's own pages.
- **No dead CSS.** `test/unused-css.test.js` fails when a style rule targets a class or ID that no page or script uses.

## Cross-cutting concerns

- **Request isolation:** each invocation owns its upstream queue, timers and abort controllers, with at most three active upstream calls and 48 combined fetch/cache operations (44 fetch maximum). Plain host cooldown data is shared across invocations. Pending batch entries expire at their original work deadline; late cleanup cannot remove a newer replacement job. Browser refills retry topic/Help partial results and recover random remainders in at most two background lanes without blocking fresh foreground work. During an upstream cooldown, a continuing feed may read complete matching batches from eight edge-cache slots per recovery request. This path never starts upstream work and uses at most eight windows per pause. The browser never uses it for a new opening (an outage on an empty feed shows its local reserve or starter set instead); the Worker itself answers an uncached article request from the same eight slots only when Wikimedia is failing or paused, not when it is merely slow.
- **Caching layers:** browser (queued cards in memory, saved reserves in `localStorage`, service-worker cache), then Worker (in-flight request maps, per-isolate memory for the vital-article lists), then the Cloudflare edge cache (article batches and topic batches for 24 hours, complete travel search pages for 1 hour, vital-article lists for 7 days, "On this day" data for 6 hours, verified metadata for 24 hours).
- **Cache versioning:** cache keys include a version (`version=8` for articles, `v=8` for topics). Front-end assets use `?v=` query strings that must match the `SHELL` and `DICTIONARIES` lists and the `CACHE` name in `sw.js`.
- **While a release goes out:** Cloudflare's servers switch one after another, so for some seconds a page and its files can come from two releases ([version skew](https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/)). A server that is asked for a stylesheet of another release sends its own one, so a page is never bare, and no answer for a missing file under `/_astro/` may be kept: `_headers` would give the 404 a year's lifetime (`fromAnotherRelease()` in `worker/index.js`). The service worker keeps a release as a whole or not at all: every file has to match the digest that `scripts/astro-offline.mjs` compiles into `sw.js`, and the pages may name only files in `SHELL`. Otherwise the install fails and the browser tries again on a later visit. A script can still be one release off until the new service worker is in charge, which takes a visit or two.
- **Security headers:** `secure()` in `worker/security.js` adds `nosniff`, `DENY` framing, a strict referrer policy, a permissions policy and HSTS to every response, and the app's Content Security Policy (`PAGE_CSP`) to its pages. `public/_headers` sends the same policy for files served without the Worker. Generated pages (link previews, collection pages) set their own stricter CSP.
- **Localization:** interface strings are translated by text match in `i18n.js`, with templates for messages that contain a collection name or a count (`Added to "{name}"`). New labels need entries in every `translations/<lang>.js`; `test/i18n.test.js` checks the core controls and every toast message.
