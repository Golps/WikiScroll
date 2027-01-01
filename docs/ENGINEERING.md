# Engineering notes

WikiScroll looks simple: one card, then the next. Behind that are public APIs that can be slow, rate-limited or briefly unavailable, readers who swipe faster than articles load, and settings that can change mid-request. This page explains how the code handles those conditions, with short excerpts from the source.

Everything described here is implemented unless it is marked as a known issue. Line numbers change often, so references name files and functions instead.

- [1. Keeping cards ahead of the reader](#1-keeping-cards-ahead-of-the-reader)
- [2. Random discovery without repeats](#2-random-discovery-without-repeats)
- [3. Depth from real readership](#3-depth-from-real-readership)
- [4. The Worker's request pipeline](#4-the-workers-request-pipeline)
- [5. Deadlines, rate limits and retries](#5-deadlines-rate-limits-and-retries)
- [6. Stale responses after a change](#6-stale-responses-after-a-change)
- [7. Protecting the visible card](#7-protecting-the-visible-card)
- [8. Shared links and collections](#8-shared-links-and-collections)
- [9. Performance choices](#9-performance-choices)
- [Testing](#testing)
- [Known issues](#known-issues)

---

## 1. Keeping cards ahead of the reader

*`public/app.js`: `fillQueue`, `ensureFeedAhead`, `scheduleRefill`, `acceptSupply`*

The browser keeps two separate buffers: a data queue of articles and a small window of rendered cards.

```js
// Data reserve is deliberately much larger than the rendered window.
const QUEUE_MIN = 60, QUEUE_TARGET = 100, CARDS_AHEAD = 16;
```

- **Rendering is bounded.** At most 16 cards are rendered ahead of the current one. An opening preloads the photos of the current card and the next 9, nearest first and 4 at a time; every move to a new card adds 5, up to 30, so a short visit downloads less and an active reader stays ahead. The last 100 are remembered.
- **Refills are bounded.** A refill makes at most 5 requests and stops at 100 queued articles. Concurrent refill calls share the same task instead of starting new ones.
- **Retries back off.** When the queue falls below 60, a refill is scheduled with exponential backoff (700 ms × 1.6ⁿ, capped at 10 s). Retries pause while the tab is hidden or offline, and restart when the connection returns.
- **A returning visit goes on where the last one stopped.** When the card library serves the chosen settings, opening the page shows the unread articles this device already drew for them, up to 7 days old (`resumeUnread`). They are its own random draws, and their photos are usually cached. A shared link, filtered travel or a changed setting waits for its own cards.
- **Independent online openings, cached offline openings.** Other online starts wait for their own fresh draw. A slow response never substitutes a shared starter pool or a previously restored batch; only a Wikimedia failure or pause lets the Worker answer from retained shared batches (see *Outage answers* in section 5). If the Worker reports such an outage (`upstream_*`), or nothing answers at all (Wi-Fi without internet, where the browser still reports a connection: `supplyUnreachable`), and the feed is still empty, the browser shows, in order: the exact-settings reserve; real cards this device saved for the same source and language under another depth or filter (a topic feed keeps only cards of a selected topic, and Help-only keeps only tagged cards); then, for a library language's Wikipedia without topic or Help-only filters, or its unfiltered Wikivoyage (English guides for languages without one), a random shard of that language's starter pool for that depth (a depth with no shards borrows that language's Balanced). The same applies when the reader switches depth or filters while that source is still paused. Another language never receives English cards, and filtered travel is never relaxed. These stand-ins are never saved as the new feed's reserve, and a "Waiting for Wikipedia" notice says that new articles aren't arriving. Offline starts immediately use an exact-settings reserve (up to 7 days old) or a shard of the eligible bundled starter pool for that language and depth, which the service worker saved after an earlier online visit. Offline content is reshuffled with recently unviewed cards first; a late fallback never replaces live cards or enters a switched feed. Explicit filters are never replaced by generic English content.

## 2. Random discovery without repeats

*`public/app.js`: `acceptSupply`, `fetchWorkerBatch`. `worker/index.js`: `articles`*

Every article that enters the queue is recorded in a session-wide `feedSeen` set, so a card can't appear twice, whether it arrives from the Worker, the reserve, the starter set or a direct fallback. Batches are shuffled as they arrive.

Between visits, the device remembers what it has shown (`ws_read`, `wasRead`). Popular has about 800 articles, so without this a regular reader soon meets the same ones. The record is two Bloom filters of 8 KB, each for 5,000 articles; the older one is replaced when the newer one is full. It can say "probably read" for an article but can't be listed, and about 1 unread article in 250 is taken for read, which only makes it wait. Library draws put read articles aside (`readAside`). They return when nothing unread is left at the chosen depth, before the nearest depth is borrowed. They also fill up a refill that found too few unread articles in its five files, and an opening whose first file has nothing unread, so neither waits for more downloads. The record takes space only as long as there is some: a save that doesn't fit removes the feed reserve, then the record.

Wikipedia and unfiltered Wikivoyage openings include an ephemeral **128-bit draw key** generated on the device. The Worker bypasses completed shared batches for that key and samples a new opening, even if another visitor picked the same batch slot. Topic and Help openings do the same while preserving their filters. Retries retain the draw key, coalesce pending work, and reuse only that draw's completed response. A bounded memory cache keeps at most 64 such answers for two minutes; these one-off keys never enter the shared edge cache. The key is not stored as a visitor identifier. Articles can still overlap by chance, especially inside a small filtered pool.

Later preloading uses shared supply in **64 batch slots** per source, language and depth. Each browser chooses a random starting slot and advances through them, preserving the speed and upstream savings of cached refills:

```js
let workerBatch = Math.floor(Math.random()*64);
// …
batch: String(workerBatch++ % 64)
```

Topic feeds sample 6 random branches of a topic's category tree, go down 2 or 3 levels, and then interleave the branches so one dense branch can't fill a batch (`diverseDepth` in `worker/topics.js`). Help Wikipedia samples maintenance lists that contain hundreds of thousands of titles, sorted alphabetically. Its standalone feed makes 8 short reads of 8 titles, each starting at a random two-letter prefix, instead of one long run through "A" (`sampleNeedyTitles` in `worker/needs.js`). English also includes verified copy-editing, clarification and photograph requests. Photograph requests are sampled from talk pages and mapped to their actual namespace-0 articles through MediaWiki's subject IDs; missing thumbnails never imply an editing need.

**Help modes stay distinct.** Off and Show tags use the same normal discovery feed; tags only change visibility of verified maintenance labels. Only these articles uses the maintenance feed, or intersects verified needs with the selected subject. Optional `needs` group IDs narrow source sampling and verified needs before depth selection. Group order is canonicalized in cache, opening-job and retry keys; subsets cannot borrow unfiltered cache reserves. Each independent maintenance category window retains its own diversity lane so a single type does not shrink a batch to three cards. The client rejects untagged or nonmatching supply in this mode and never inserts unrelated starter or anniversary cards. Readership bands still apply, with the measured Popular/Known Help fallback described below.

**A failed lookup resumes instead of starting over.** A bounded five-minute progress map retains candidates and successful metadata for a failed topic batch. Failed tags and introductions remain retryable; they are not treated as verified empty results. Slow topic responses expose ready verified cards after nine seconds, or return a short retry interval while the shared job continues. Partial responses retain the browser's batch key. A temporary cooldown on an empty opening keeps the loading state and automatic recovery instead of immediately replacing it with a generic failure card.

Live sampling never uses likes, saves or history, and what has been read only decides whether an article waits, never which topics or articles are chosen. Apart from the ephemeral opening draw and batch slot, the browser sends only the settings it displays; `test/randomness.test.js` checks that reader actions do not personalize live discovery or its requests. The offline startup fallback orders cached cards on the device to avoid reopening a recently read card when an unread one is available; that history is never sent to the server. Filtered travel retains its destination-aware pagination rather than skipping guides to manufacture uniqueness.

**On this day.** The Worker samples up to 120 distinct eligible pages across the full daily list. Each candidate has the same chance of inclusion. Deaths can still receive a badge but never become surprise cards. An event with the same first-linked subject and year as a death keeps its original badge and explanation but is excluded before sampling. Other years and independent birthdays remain eligible. A badge matches the page ID and edition. When present, its explanation comes from the same Wikimedia entry and is limited to 240 Unicode code points. Opening it makes no request. Older responses without text still produce a label.

**Did you know.** Wikipedia's statistics pages record how many readers each front-page hook drew since July 2015 (about 42,000 hooks). `scripts/build-facts.mjs --candidates` ranks hooks that stood beside the day's picture apart from the others, because the picture alone draws readers, and lists the more opened ones that could become a card: the article or the front page showed it with a free photo at least 500 pixels wide, and the article has one to three whole sentences in a row that cover the hook's own words (weighted by how rare they are in the article), stand on their own, and hold no references or leftovers (asides in brackets are taken out). Dated, grim and misleading April Fools' hooks are left out, as are accusations about living people. Popularity doesn't make a fact surprising, so the about 1,700 candidates were read, and only the ones worth telling somebody are in `scripts/fact-picks.json`. Nothing else can become a card. The weekly build refreshes the picked cards from their articles; if more than a fifth of them fail the checks at once, it is refused and the current ones stay. In the feed, one fact follows every 8 to 16 cards, never directly before an "On this day" card, and only once its photo has loaded; topics, Help Wikipedia, Wikivoyage and other languages have none. An explanation that doesn't fit is never cut: the headline steps down a size first. Facts stay out of the stored reserve, which is shuffled and could put two together.

## 3. Depth from real readership

*`worker/pageviews.js`, `worker/vital.js`, `worker/index.js`: `selectArticles`*

The depth control is one of the more carefully built parts of the app. Its five steps are based on how much an article is actually read, not on proxies like excerpt length:

| Step | Source |
|---|---|
| 1 · Popular | Wikipedia's [Level 3 vital articles](https://en.wikipedia.org/wiki/Wikipedia:Vital_articles/Level/3) (~1,000) |
| 2 · Known | Level 4 minus Level 3 (~9,000), read from the eleven Level 4 topic lists |
| 3 · Balanced | ≥ 10 average daily views over 14 days |
| 4 · Niche | 2 to 30 daily views |
| 5 · Obscure | ≤ 2 daily views |

(Topic feeds use similar, slightly different ranges, defined in `worker/topics.js`.)

The Worker handles three quirks of Wikimedia's data:

**Pageviews arrive for only five pages per request.** The random query returns pageviews for the first five pages in alphabetical order and silently leaves out the rest. Without a fix, depth filtering would see a quarter of its candidates and favor titles starting with early letters. `completePageviews` fetches the missing pages in parallel chunks of five.

**Missing data isn't zero.** A day that is `null` for *every* page is publication lag and is excluded. A `null` day for one page is a real zero. A page with no counted day at all stays *unknown*:

```js
// A page with no counted day at all stays unknown: an outage must never
// make a famous article qualify as an obscure discovery.
return known && days ? sum / days : null;
```

**Language editions differ in size.** Readership ranges are set for English and scaled per edition. The factors come from comparing percentiles of daily views for random illustrated articles in each language (September 2026):

```js
export const VIEW_SCALE = {en:1, ja:1, ru:0.6, de:0.5, he:0.4, fr:0.3, it:0.25, pt:0.25,
                           es:0.25, pl:0.2, zh:0.2, ko:0.2, hi:0.15, ar:0.15, nl:0.1};
```

For the unfiltered Balanced feed only, a thin sample can borrow at most three measured candidates within a factor of two of the lower readership bound. Niche and Obscure never borrow out-of-band or unknown candidates. Topic feeds use their own readership bands; Help Wikipedia at Popular/Known can use the closest measured articles that still need work. *Popular* and *Known* used to be based on the daily most-read chart, but that chart is dominated by news, celebrities and automated traffic, so it was replaced with the editor-curated vital-article lists. Those lists are cached for a week, and an incomplete list is never cached.

## 4. The Worker's request pipeline

*`worker/index.js`: `startBatch`, `articles`. `worker/extracts.js`*

**Candidates first, text second.** Introductions (TextExtracts) are the slowest part of a Wikimedia query, because the API renders each page before trimming it. Twenty cold pages in one request could exceed the timeout; the code notes about 4.9 s for Russian Wikipedia and over 12 s for German Wikivoyage. So the random query asks for no text at all, and introductions are fetched afterwards in parallel chunks of five:

```mermaid
flowchart LR
  A["random candidates<br>(titles, images, 5 pageviews)"] --> B["complete pageviews<br>chunks of 5"]
  B --> E["select by depth"]
  E --> C["selected introductions<br>chunks of 5"]
  E --> D["maintenance tags"]
  C & D --> F["deliver ready cards"]
```

**Two samples, first one wins.** For Wikipedia, two random queries run at once (up to 40 candidates). Whichever sample finishes first delivers cards immediately. The merged result is cached after both finish: in short-lived memory for that opening draw, or in the shared edge cache for ordinary refills.

**Request coalescing.** Identical requests share one in-flight task (the `inFlight` map keyed by cache URL). The same pattern appears for topics, filtered travel, vital-article lists, "On this day", verified metadata and collection verification. Collection artwork is served as a static asset.

**Stale data is served while it refreshes.** A cached batch is fresh for 60 seconds and kept for 24 hours:

```js
if (valid && age < RETAIN_SECONDS*1000) {
  const stale = age >= FRESH_MS;
  if (stale && await permit(env,'WORK_LIMIT','feed'))
    ctx.waitUntil(startBatch(key,lang,mode,depth,cache,ctx).complete);
  return json({...stored, articles: stored.articles.slice(0,n), stale}, 200, {'X-Cache': stale ? 'STALE' : 'HIT'});
}
```

During a Wikimedia outage, readers keep getting the last good batch while refresh attempts continue in the background. Empty results are never cached. Each upstream failure or pause is logged with only its host, status and pause length, so Workers Observability shows why a feed was empty.

## 5. Deadlines, rate limits and retries

*`worker/runtime.js`: `createNetwork`, `createWork`, `retryDelay`. `worker/index.js`: `within`. `public/app.js`: `fetchOne`, `fetchWorkerBatch`*

**One deadline covers the whole call.** `upstream()` races the request, *including reading the response body*, against a 6-second timer. That bounds the call even if the upstream server ignores the abort signal.

**An answer budget.** The browser stops waiting after 7.5 seconds. The Worker answers within 6.5 seconds with whatever cards are complete, and lets the rest finish in the background to fill the cache:

```js
let result = await within(pending.ready, RESPONSE_BUDGET_MS);
if (!result) result = {articles: pending.snapshot(), cached_at: new Date().toISOString()};
```

Pages are added to the snapshot before their text arrives, and selection skips pages without an introduction, so a snapshot contains only complete cards.

**Optional tags never hold a card.** Maintenance tags on ordinary Wikipedia, Popular/Known and topic cards are optional labels. Their checks run in a low-priority lane of the shared scheduler, which only gives them a slot when no text, image or readership call is waiting, and the reader's answer is sent once introductions arrive. The batch written to the cache waits for the tags, so later readers get them. In the *Only these articles* Help mode the tags decide which cards qualify, so there they are still required.

**Coalesced requests share the job's status.** A request that joins an in-flight article or topic job answers with that job's failure code and its full retry time (`work.absorb`). Before, a joiner reported its own empty status, so one reader could be told to retry in 180 seconds and another, waiting on the same work, in 5.

**Outage answers.** When an uncached article request ends empty because Wikimedia is failing or paused (not merely slow), the Worker reads up to eight complete batches of the same source, language and depth from the edge cache and answers with those (`X-Cache: RECOVERY`, `cached_only: true`). This never starts upstream work. It also applies to new openings, which otherwise wait for an independent draw: during an outage, cards other readers have seen are better than an empty feed.

**Per-host cooldowns.** A `429` response, or a `503` with `Retry-After`, pauses that one host (for example `de.wikipedia.org`) for the requested time. Three consecutive `5xx` responses or refused connections without `Retry-After` pause the host too, for 5 seconds, doubling to at most 60 seconds while failures continue; one successful answer resets the count. Our own timeouts do not count, so a slow edition is never treated as a failed one. `Retry-After` is read as seconds or as an HTTP date, with a minimum of 1 second and a default of 30. Calls during a cooldown return `null` immediately instead of adding to the load. The browser follows the same rule for its direct fallback calls, and honors the full Worker Retry-After value, including HTTP dates, without bypassing it with direct fallback calls.

**Fail-closed limits.** Two Cloudflare rate-limit bindings meter requests per IP (`REQUEST_LIMIT`) and upstream calls per Wikimedia host (`WORK_LIMIT`, existing allowance of 600 per minute). If a binding is missing or throws, `permit()` returns `false`.

**Combined invocation budget.** Fetches and Cache API operations count together. `runtime.js` caps each invocation at 48 total operations, with at most 44 upstream fetches. Shared calls run three at a time, and queued work expires within the invocation's 24-second deadline. The cap keeps every request predictable without reducing card buffers. Category translations are batched, readership and introductions are reused across batches, and only selected candidates need text rendering.

**Travel containment.** Destination IDs and Wikivoyage's `geocrumb-is-in` parent IDs establish geographic membership. The name/introduction fallback is used when ancestry is unavailable, but an unfinished lookup retains its cursor. Styles use vocabulary from the actual Wikivoyage edition. Identical cold searches coalesce, and successful map coordinates are cached on the client.

## 6. Stale responses after a change

*`public/app.js`: `resetFeed`, `fillGeneration`*

Changing source, language, topics, depth or travel filters resets the feed:

```js
fillGeneration++;
supplyControllers.forEach(controller => controller.abort());
articles = []; queue = []; feedSeen.clear(); …
```

Every asynchronous step records the generation it started in and checks it again before it touches state. A slow reply from before the change is discarded, even if the abort came too late to stop it. Queued articles are only reused for the exact same combination of source, language, depth, topics and filters (`feedContextKey`). Animations follow the same rule: a `feed-reset` event cancels any card flight in progress, so a leftover animation frame can't move the new feed.

## 7. Protecting the visible card

*`public/app.js`: `pruneOldCards`, the swipe gestures section. `public/atlas.js`: `installViewportContinuity`*

- **Clean-up keeps your position.** Cards more than 12 positions behind the current one are removed after scrolling stops or a glide lands. Before removing them, the code records the current card's offset and restores it exactly afterwards, with scroll anchoring and snapping briefly disabled.
- **One recogniser reads every touch.** It follows each finger on its own and decides between up/down and sideways within the first 8 to 48 px, so no angle does nothing. A thumb turns about its joint, so its strokes are arcs: the direction is that of the second half of the way so far, which comes closer to where the stroke will end up than all of it. The line lies at 48° from level on the way up, where a save toward a top corner starts out steeper than it ends, and at 40° on the way down, where a scroll starts out flatter. A stroke that has moved the article keeps its direction until the finger lifts, and movement across that direction counts as rest. It can only go the other way while the article is where it started: in its first moments (150 ms and 24 px), or once the finger has brought it back. A finger that rests on the screen takes no part, two thumbs can overlap, and a pinch is left to the browser. One stroke moves at most one article, and pulling the article back takes the swipe back. If there is no next article yet, a swipe springs back instead of leaving an empty screen.
- **Articles move on the compositor.** On touch screens the feed never pans natively. The scroll offset changes once per swipe, at release, to the destination's exact top. Whatever is still on the move is drawn on top of that with transforms: the feed, an article pulled aside, and saved or skipped articles leaving the screen. Each follows a critically damped spring that starts at the finger's speed. Script draws them once per frame while a finger is down. At release the springs become Web Animations, which play at the display's full rate however busy the page is. A new swipe can start at any point and in any direction: what is still moving carries on under the finger, and a flick goes one article past the destination it finds. Scroll snapping is paused while any article is offset, because Chrome measures snap areas after transforms.
- **The page rests while an article glides.** Building the next articles, recording the view, trimming history and writing the reserve wait until the feed is still. Only a run of quick flicks that comes within four articles of the end gets up to four more while it plays.
- **Neighbours are painted before they are needed.** Safari paints a layer only once some of it is in view, and used to paint the next article in the first frames of every drag. On touch screens the previous and next article now wait one pixel inside the edges of the feed, each on its own layer. Behind a sideways drag a plain cover dims the next article, because fading the article itself would redraw all of it.
- **Resizing and rotation** re-anchor the article you were reading after the card height changes.
- **Positions come from the layout.** They are calculated from the cards' layout offsets, not `window.innerHeight`, because mobile browser toolbars change the viewport height while you scroll.
- **A computer names the action in the middle of the window.** On a phone the Save and Skip labels stand in the gap beside the article. In a wide window that gap is at the edge, far from where the reader is looking, and an arrow key opens none. So for the arrow keys, a trackpad and the mouse a plate in the middle (`#swipePlate`) says Save or Skip, and stays for 0.8 s while the article leaves under it. It holds nothing up: the article sets off with the key press. Another press in the next 0.4 s is ignored, so that no article is saved or skipped before it can be seen. While the article is dragged the plate is outlined, and it fills in once letting go would save or skip.
- **The article follows a trackpad.** Sideways, it moves with the fingers and leaves after 90 px, at their speed. A page can't tell when fingers lift from a trackpad, so an article that stops short of that goes back after 160 ms without a move.
- **Trackpad momentum doesn't repeat.** One trackpad gesture, including its momentum tail, triggers at most one action. A new swipe that cuts into the tail is its own gesture: after a flick has slowed to half its speed, the wheel speeding up again (twice in a row) or turning back by a full step starts one.

## 8. Shared links and collections

*`worker/collections.js`, `worker/verified.js`, `worker/index.js`: `renderUnfurl`*

An article link opens the requested Wikimedia edition and page ID. A missing language means English. When live resolution fails, the reader checks the matching save, allowing up to two seconds for IndexedDB to load. A missing copy leaves the reader on a retry screen until they choose to retry or continue. A shared card stays out of the normal feed reserve, even when it is the only card visible offline.

A shared collection is a base64url snapshot in the link: a name and up to 30 article IDs with language codes. The Worker accepts older links with titles and excerpts, and generates compact links using only the references when a reader saves a copy. Before it's used, the Worker applies these checks:

1. **Strict decoding.** At most 12,000 characters, a name of at most 80 characters, and 1 to 30 unique items. Each ID must match `^[wv][1-9]\d{0,11}$` and use a supported language. Any other properties are dropped.
2. **Verification.** Metadata is fetched in groups of five from each Wikimedia edition. Up to three upstream calls run concurrently; verified progress is cached for the selection. Only articles in the main namespace are accepted, and images only from `upload.wikimedia.org` or `thumb.wikimedia.org`. If Wikimedia doesn't answer for an article, the page returns `503` instead of showing the text from the link. An article Wikimedia answers for but no longer has (deleted, or moved out of the main namespace) is left out, and the page says how many are missing; a collection with none left returns `404`.
3. **Safe rendering.** All text is HTML-escaped. The collection page has a strict CSP (`default-src 'none'`, with images allowed only from Wikimedia). The preview is a prebuilt branded PNG. Collection titles and descriptions are specific to the verified snapshot; rasterization never consumes live Worker CPU.

Article links (`?a=w123&lang=es`) follow the same rules. Readers get the normal app. Link-preview bots such as Slack, Discord and WhatsApp get verified `noindex` metadata. Search crawlers get the canonical app, so article previews never compete with Wikipedia in search results.

## 9. Performance choices

- **Loaded only when needed.** Leaflet (JS and CSS) loads from cdnjs the first time a map opens, with a 10-second timeout and a retry after failure. Social artwork is exported ahead of deployment from `branding/social-preview.svg`; collection previews serve the same static asset, while titles and descriptions stay specific to the shared selection.
- **Map zoom.** `smoothMapZoom` in `public/app.js` replaces Leaflet's wheel handler and its button, key and double-click zoom with one target that the map eases toward each frame. It uses internal methods of Leaflet 1.9.4 (`_move`, `_moveStart`, `_moveEnd`, `_stop`, `_setZoomTransform`), so check it when changing that version. Touch pinches stay with Leaflet.
- **Images.** The first card's photo loads eagerly with `fetchpriority="high"`; all others load lazily. A failed image falls back to a globe illustration instead of an empty box.
- **Fewer requests.** The Wikivoyage fallback makes one request for 20 candidates. It replaced an earlier approach that made up to 80 requests per refill and triggered Wikimedia's per-IP limits.
- **Memory over long sessions.** Removed cards give up their article data and their `ResizeObserver` subscriptions, so long reading sessions don't keep detached nodes around.
- **Static Astro build.** Templates are compiled into `dist/`; browser scripts remain classic static files. Ordered CSS modules compile into one content-hashed stylesheet, whose generated URL is compiled into the service worker. `scripts/astro-offline.mjs` minifies the browser scripts in `dist/`, while `public/` keeps them readable. Browser-script cache-busting uses `?v=` query strings kept in sync with the service worker's `SHELL` list.

### Comparing card library builds

Every run of `node scripts/build-library.mjs` prints a phase table and one `LIBRARY_METRICS` JSON record. In GitHub Actions, open the **Card library** run and the job for the language you want. The job summary and **Build the library** log contain the record. Use the log from a successful build step, including a manual dry run. An already-live dump skips the builder and produces no sample.

- Compare the same language and, when possible, the same dump. The first eight digits of `build` identify the dump. Forced builds also have a suffix. GitHub runs include the commit, Node version and initial table and Wikivoyage download time in `downloadSeconds`.
- `elapsedMs` covers the Node process through the final checks. `phaseMs` splits out setup, page properties, category links, category tree and files, optional travel preparation, article processing and packing, and cleanup and image checks. Streamed Wikipedia downloads overlap processing. Initial downloads and publication are outside the builder timer.
- `processingMs` includes articles, packing and checks to match the earlier interval from “Reading articles” through the image check. `pagesPerSecond` uses this interval. Check pages, cards and shards for changes in workload before attributing a difference to code.
- `peakRssKiB` is peak resident memory of the Node builder, including native allocations. Divide by 1,048,576 for GiB. The downloader and decompressor run separately. `userCpuMs` and `systemCpuMs` measure CPU time, which can differ from elapsed time.

`builderStatus` covers Node alone. An upstream download can fail even when Node exits successfully. Exclude failed steps from comparisons. If Node is killed before it can print its report, the workflow also checks for GNU time's process measurements. A canceled or lost runner may have no final report.

## Testing

The suite runs with `pnpm test`: Astro first builds the pages, then Node runs the tests against the generated HTML and unchanged browser/Worker logic. Locked dependencies are required for the build; tests make no live network calls. Wikimedia, the edge cache, rate-limit bindings and timers are replaced with fakes.

**What it verifies:**

- Worker behavior: parameter validation, caching and stale refreshes, request coalescing, deadlines and partial answers, per-host cooldowns, pageview completion and depth ranges, vital-article sampling, topic sampling, travel search (several places, relevance, pagination, resuming unfinished guides, first-paragraph fallback, the subrequest budget, phrasebooks in every edition, spelling suggestions), "On this day" parsing, Help Wikipedia, collection decoding, verification and escaping, bot previews, security headers, the page's Content Security Policy, and the absence of CORS headers on the API.
- Browser logic, extracted from `public/*.js` and run in `node:vm` sandboxes: supply and duplicate rejection, stale-generation handling, request budgets and cooldowns, gesture and trackpad rules, clean-up and card anchoring, persistence and migrations, statistics, localization coverage, service-worker caching, and map loading.
- Interface rules: right-to-left layout that leaves article text in its own direction, keyboard Tab order, menu-button states, light-theme contrast ratios, storage-quota handling, collection undo and removal, translations for every message in all 14 languages, per-language dictionary loading, and no inline scripts or event handlers.
- Project rules: identical copies of the language tables and language lists, and no unused CSS.

**What it doesn't verify:**

- Rendering, layout or visual appearance in a real browser. There are no automated end-to-end or screenshot tests.
- The live Wikimedia APIs. Behavior against real latency and data is checked by hand.

## Known issues

These are known and not yet fixed. They are listed here so the notes above aren't read as a claim that everything works.

| Area | Issue |
|---|---|
| Privacy Policy text and page description | The Privacy Policy text and the page description that search engines and link previews show are English only, while the rest of the interface, About included, is translated into 14 languages. In other languages the Privacy dialog says, in the reader's language, that the policy is in English. |
| Stylesheets (`src/styles/`) | The CSS retains its existing cascade across ordered modules. It has grown by layering overrides and there are still about 75 `!important` declarations, which makes changes harder to predict. Declarations that a later rule with the same selector always overrode were removed in December 2026. `test/unused-css.test.js` finds dead rules but not overridden ones, so edit the existing rule instead of adding another for the same selector. |
| Travel search, incomplete source hierarchy | Geographic IDs and parent chains reject unrelated destinations. When Wikivoyage has no usable hierarchy for a guide or destination, conservative title/introduction matching is still a fallback and can include a guide that only discusses the destination. Unfinished source lookups remain retryable. |
| *Known* depth, first request | The first time a *Known* list is requested at a given edge location each week, it may be answered from Level 3 while Level 4 is still being assembled. That answer is intentionally not cached. |

The historical notes below describe earlier releases. Their counts, cache layouts and retry policies may differ from the current implementation documented above.

### Changes in 1.4

Each change has a test that fails on the 1.3 code.

- **Saved articles in several languages** (`public/app.js`, `public/features.js`). Saves, collections, offline copies (IndexedDB) and history were keyed by the page number alone (`w123`), which is only unique within one language edition. Saving Spanish `w123` replaced an English save of `w123`, and unsaving one removed the other. They are now keyed by `saveKey(a)`: the plain ID for English, so English saves from earlier versions are unchanged, and `lang:id` (`es:w123`) for other languages, with the language read from the article's address. Cards in the feed keep the plain ID; `isSaved()` translates. On load, `migrateSavedKeys()` moves older non-English saves to their language key, rewrites collection membership and history entries, and moves offline copies to the new key. Running it again changes nothing. Shared links, shared collections and the map still use the plain page number. One limit: an article that was unsaved but still listed in a collection has no stored address, so its membership can't be moved; saving it again adds it back to All but not to that collection.
- **"On this day" photos** (`worker/today.js`). The photo check accepted `upload.wikimedia.org` only, so an article whose thumbnail came from `thumb.wikimedia.org`, which the rest of the app accepts, was dropped from the anniversary pool. Both hosts now qualify. Photos were also resized to 800 pixels by rewriting the thumbnail address; Wikimedia serves thumbnails in standard widths and 800-pixel requests failed, so the card size is now 960 pixels (`CARD_WIDTH`).
- **Leaner travel search** (`worker/index.js`, `worker/extracts.js`). The counts below include edge-cache reads and writes. In 1.3 each guide's fallback text had its own cache entry, and a three-place search read up to 24 of them, so a worst-case answer made 53 subrequests (measured by the new test against the 1.3 code). The text read for a results page is now one cache entry (one read, one write, kept for a day), keyed like the results page; guides already in it cost nothing and don't count toward the 8 per answer, so each repeated request reads the next 8. Several places share 30 results (15 or 10 each) instead of 40, which also means fewer introduction requests. The worst case is now 20 subrequests per answer: 1 cached-page read, 3 searches, 6 introduction requests, 1 stored-text read, 8 guide texts and 1 write. The browser follows `resume` up to 3 times per page, so 4 answers cover a full page of 30 guides.
- **Tab titles** (`src/pages/index.astro`, `src/pages/about/index.astro`). The tabs show "WikiScroll" and "About WikiScroll". The Open Graph and Twitter titles, which messaging apps use for link previews, and the page description keep "Turn doomscrolling into discovery". Search engines often build their result headline from the tab title, so results may now show "WikiScroll" with the tagline in the description underneath.

### Changes in 1.3

Travel search (`worker/index.js`, `worker/extracts.js`, `worker/phrasebooks.js`, `public/features.js`, `public/app.js`). Each change has a test that fails on the 1.2 code.

- **Unfinished guides are asked for again.** Travel search answers within 8.5 seconds with the guides that are ready. Its `next` cursor used to move every place past its whole page of results, so guides whose text had not arrived were skipped for the rest of the session, and the feed could say it had shown every matching guide when it had not. When a place's page has unfinished guides (still loading, failed, or left for a later request), the answer now also carries `resume`, which keeps that place on the same page. The browser follows `resume` at most twice for the same page, then moves on with `next`, so a guide that keeps failing cannot stall the feed. Guides already shown are not shown again. Pages with unfinished guides are still never cached.
- **Guides without an introduction.** Many guides on the Spanish and Japanese Wikivoyage (for example Spanish "Japón") start directly with sections, so their introduction is empty and they were left out. For these, the Worker asks for the guide's opening text (one guide per request, which is how Wikimedia's TextExtracts serves longer text) and keeps its first paragraphs: headings, list items, lines that introduce a list and lines ending in "..." are skipped. Guides whose title names the place go first, then search order. At most 8 are fetched per answer, 4 at a time, to stay within Wikimedia's rate limits; the rest are marked unfinished and come on the next request. Each guide's text is kept at the edge for a week and doesn't count toward the 8 when it is reused.
- **Phrasebooks in every edition.** Only English titles containing "phrasebook" were recognized, so phrasebooks appeared as destinations in other languages. Each edition's phrasebook category was found from the language links of the English "Category:Phrasebooks" (`worker/phrasebooks.js`). Search and the random feed now request that category flag in the same call and skip members, and also skip titles that follow the edition's real naming ("Sprachführer Englisch", "Guía de húngaro", "Японский разговорник", "英語会話集"). Italian titles carry no marker ("Cinese"), so Italian relies on the category. Look-alikes such as "Cina", "Cucina cinese" or "Guía de Madrid" are kept. The browser's direct-request fallback uses an identical copy of the tables, and a test keeps them identical.
- **Edge cache.** Travel result pages are cached under a new key (`v=3`), so pages cached by 1.2 are not reused.

### Changes in 1.2

Travel search (`worker/travel.js`, `worker/index.js`, `public/features.js`, `public/app.js`). Each change has a test that fails on the 1.1 code.

- **Several places.** "Japan, Tuscany" used to find nothing, because the whole text was searched as one phrase, even though the placeholder suggests typing it. Places can now be separated by commas, semicolons, slashes or the word "or" (in English and in the reader's language). "and" is never a separator, so "Trinidad and Tobago" stays one place. Up to 3 places are searched separately, and their guides take turns in the feed.
- **Guides about the place.** Full-text search also returned guides that mention the place only in passing: Korean cities for "Japan", or "Wine" and "Naturism" for "Tuscany". A guide is now kept only when its title or introduction names the place, ignoring case, accents and apostrophes. Results follow the search engine's relevance order instead of page-ID order, and phrasebooks are left out.
- **Spelling.** When a single place finds nothing, the Worker asks Wikivoyage's search for a correction, and the feed offers it ("Search for “Japan”").
- **The end of the results.** The feed used to stop silently at the last matching guide. It now ends on a card that says so and offers the next step, closest first: the same place in any trip style (when a style is set), all destinations, or new filters. Continuing keeps the reader's place in the feed and skips guides already shown. The feed never switches to unrelated guides by itself: the filter was the reader's choice, so broadening it is too.
- **Explaining the field.** An ⓘ button next to "Country or region" explains how place search works, including separating places with commas.
- **Two fixes found while testing.** After Wikimedia rate-limited the browser's direct calls, the pause also blocked filtered travel, which comes from WikiScroll's own server; it no longer does. Clear filters and Explore destinations now change the feed before closing Settings, so the drawer's close animation plays in full instead of jumping shut.

### Changes in 1.1

Each of these has a test that fails on the 1.0 code:

- **Content Security Policy** (`worker/security.js`, `public/_headers`). The app's pages now allow scripts only from WikiScroll itself, cdnjs (Leaflet, for the map) and Cloudflare Web Analytics, and requests only to WikiScroll, Wikimedia, Nominatim and Web Analytics. Inline scripts and inline event handlers are blocked; the few that existed (image fallbacks, the Privacy Policy links, the mobile Done button) were replaced by listeners. The Worker and `_headers` send the same policy, and a test keeps them identical.
- **No CORS on the API** (`worker/index.js`, `worker/today.js`). The API is only called by WikiScroll's own pages, so it no longer sends `Access-Control-Allow-Origin: *`. Other sites can no longer spend its Wikimedia budget from their visitors' browsers. Preflight requests get `405`.
- **One dictionary per reader** (`public/lang.js`, `public/translations/<lang>.js`, `public/i18n.js`). The 14 interface dictionaries were one 139 KB file that every visitor downloaded, English readers included. Each language is now its own file of about 10 KB, loaded only when needed. A small loader in `<head>` starts the reader's saved language while the page is still parsing, and the page stays hidden until the translation is applied (at most 1.5 seconds), so non-English readers no longer see the English interface for a moment first. The service worker still keeps every language for offline use.
- **Undo for deleted collections** (`public/app.js`). Deleting a collection shows a notice with **Undo** at the top of Saved Articles for 8 seconds. It sits inside the panel, so keyboard users can reach it, and it receives focus.
- **Remove from one collection** (`public/app.js`). Inside a collection, Remove now takes the article out of that collection only; it stays saved. In "All", Remove still unsaves.
- **History offline** (`public/app.js`). Offline, opening a saved article from History shows its offline copy, as Saved Articles already did.
- **Smaller changes.** The Worker's router and shared collections read one language list (`worker/languages.js`); the web app manifest declares its language, text direction and store categories.

### Fixed in 1.0

Each of these fixes has a regression test that fails on the code before it:

- **"On this day" recovery** (`worker/today.js`). An upstream failure used to return `200` with empty data, which the browser accepted as a complete day, so badges stopped loading for the rest of the session. A failure now returns `503` with `Retry-After`, is never cached by browsers, and leaves only a two-minute marker at the edge.
- **Popular and Known under a slow request** (`worker/vital.js`, `worker/index.js`). Vital-article batches had no partial snapshot, so if one request was still pending when the answer budget ran out, the Worker returned `503` even with complete cards ready. It now answers with the cards whose introductions have arrived.
- **Ambient mode on small screens** (`public/atlas.js`). A long introduction ran past the bottom of the screen and looked cut off mid-sentence. Ambient mode now fits whole sentences to the available space, like the cards, refits on resize and rotation, and drops a fragment cut off at the source's length limit.
- **Collect button** (`public/app.js`). The collection chooser in Saved Articles was built but never shown, because its last statement had been commented out by accident.
- **Right-to-left article text** (`src/styles/`, `public/app.js`). In Arabic and Hebrew, a late stylesheet rule forced every card's text to right-to-left, so English articles (including the English Wikivoyage guides that Arabic readers receive) showed punctuation on the wrong side. Article text now keeps its own direction (`dir="auto"`), in cards and in the saved, history, collection and map views.
- **Cut-off endings on cards** (`public/atlas.js`). On tall screens a card could end with the source's truncated fragment ("…population 11,084. In..."). Cards now drop it, as ambient mode does.
- **Untranslated messages** (the interface dictionaries and `public/i18n.js`). About 30 notifications, empty states, errors, map messages and collection dialogs appeared in English in every language, and messages containing a collection name could not be translated at all. All are now translated in the 14 languages, with templates for messages that include a name or a count.
- **Keyboard Tab order** (`public/atlas.js`). Tab walked through the buttons of every card rendered ahead (up to 16 cards) and scrolled the feed to each one. Only the card on screen is now in the Tab order.
- **Drawer focus** (`public/atlas.js`). Opening Settings, Topics, Saved Articles or History left focus behind, and Tab could move onto the feed hidden by the backdrop. An open drawer now takes focus, keeps it out of the feed, and returns it to the button that opened it.
- **Escape in collection dialogs** (`public/app.js`, `public/features.js`). Escape also closed the Saved Articles panel underneath and left focus nowhere. It now closes only the dialog, and focus returns to the button that opened it.
- **Collection counts and names** (`public/app.js`, `public/features.js`). Tabs counted unsaved articles that the collection no longer showed; a duplicate name failed silently; imported collections could duplicate a name that differed only in capitalization and were not kept in IndexedDB for offline reading.
- **Storage quota** (`public/app.js`). When local storage was full, saves, collections and settings could fail silently. The disposable feed reserve now gives up its space first.
- **Image caching** (`public/sw.js`). Wikimedia images were cached as opaque responses, which browsers charge at several megabytes each against the site's storage quota. They are now cached as CORS copies at their real size.
- **Accessibility details** (`src/pages/index.astro`, `public/atlas.js`, `src/styles/`). The page had no main landmark; menu buttons did not report whether their panel was open; two light-theme colours (secondary text on grey, the red Remove button) were below 4.5:1 contrast; seventeen rules named a web font that is never loaded.
- **Travel search caching** (`worker/index.js`). Every filtered travel request went to Wikivoyage. Complete result pages are now shared from the edge cache for an hour (the destination is matched regardless of case and spacing), checked before any rate-limit budget is spent; partial pages are never cached.
- **Shared Wikivoyage links** (`public/app.js`). A shared travel guide opened in Wikipedia mode, so the header said Wikipedia and the following cards were Wikipedia articles. It now opens in Wikivoyage mode.
- **Smaller fixes.** External article pages open with `noopener`; a stored depth outside 1 to 5 is ignored; reduced motion is read when each motion starts, so changing the system setting applies without a reload; non-English topic feeds no longer re-translate the same category names on every refill; the description shown to search engines and to browsers without JavaScript now matches the app (it mentioned a heart button and offline caching of every viewed article).
