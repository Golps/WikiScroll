# Card library

The card library is a prebuilt set of Wikipedia and Wikivoyage cards, one library for each of the site's 15 languages, stored in Cloudflare R2 and served from `cards.wikiscroll.com`. It lets the feed draw from millions of ready cards without calling the Wikimedia API. This page covers how it is built, how the site reads it, and how to set it up.

## How a build works

`.github/workflows/card-library.yml` runs on GitHub Actions early every Monday, the day after Wikimedia publishes its weekly dump, and on demand. Each Monday it builds English and `PER_WEEK` (5) of the other 14 languages in turn (`ROTATION`, by week number, so each is rebuilt about every three weeks), each in its own job, one language after another; a manual run takes a `languages` list. Every job does the same steps for its own wiki (`<lang>wiki`, `<lang>wikivoyage`); English names are used below:

1. Finds the newest weekly CirrusSearch index dump for `enwiki_content` on dumps.wikimedia.org that Wikimedia has marked complete (the folder's `_SUCCESS` file). If that dump is already live, the run stops, so a rerun never repeats uploads.
2. Downloads the twice-monthly table dumps: `page_props` (lead images, short descriptions, disambiguation flags), `page` and `categorylinks` (plus `linktarget` where the dump uses it) for the category tree and talk-page photo requests, `image` for the files uploaded to that wiki itself (every other photo links to Commons), and the English Wikivoyage search-index dump with its `page_props`.
3. Streams the search-index dump through `scripts/build-library.mjs`, which builds one set of cards for every feed the site offers:
   - **Depth (`wiki-en-1` … `wiki-en-5`):** cards with an image, like the live random feed. Each page's `popularity_score` (its share of the week's views) times English Wikipedia's average daily views gives its readership, grouped with the Worker's `DEPTH_BANDS`; pages with unknown readership never count as Obscure. Popular and Known are the vital articles (Level 3, and Level 4 minus Level 3), matched through redirects.
   - **Topics (`topic-en-<topic>-<depth>`):** pages in a topic's root categories (`roots` in `worker/topics.js`) or up to two levels below them (three for Niche and Obscure), as the live category walk reaches, with the topic feeds' own readership bands.
   - **Help Wikipedia (`help-en-<type>-<depth>`):** pages whose hidden maintenance categories (`NEED_CATEGORIES`) or talk-page photo requests match a Help type. Every card in every set carries its maintenance tags (`needs`), in the live order.
   - **Mature topics:** a Wikipedia card whose categories, title or short description name sex, pornography, nudity or graphic abuse carries `mature: 1` (`worker/mature.js`). It stays in its sets; the reader skips it unless Settings → Mature topics is on (off by default). Live and starter cards get the same flag from their title and description, and the reader checks cards without a flag the same way.
   - **A topic with Help on (`topic-en-<topic>-help-<type>-<depth>`):** the topic cards that need that type of help, so the browser never sifts through topic cards for the few that match.
   - **Wikivoyage (`how-en`):** travel guides with a readable introduction, image optional, without phrasebooks or travel-topic pages.
   - **Trip styles (`how-en-<style>`):** one set per style in `TRAVEL_STYLES` (`worker/travel.js`): big cities, small towns, islands, beaches, mountains, national parks, hiking, diving and World Heritage. `scripts/trip-styles.mjs` tags each guide by what its place is, never by words in its text: Wikidata facts about the place (what it is, through its "instance of" classes and their parents; its population; the sea it lies on; its elevation; World Heritage status), read from the Wikidata Query Service in a few hundred requests, plus what the edition records itself (article-type and UNESCO categories, and section headings such as "Beaches" or "Diving" in that language). States, provinces and countries are never a city, a town or a beach, and travel topics are about no place. Each guide carries its styles (`styles`). The facts are saved in the bucket (`facts/<lang>/place-facts.json.gz`, outside the public `v1/` folder); if Wikidata doesn't answer, the last saved facts (at most six weeks old) stand in, and without them the build tags from the edition's own categories and headings only. Wikidata never stops a build. The manifest's `tripStyles` (2) marks a library tagged this way.
   - **Travel place index (`places/<n>.json`):** every guide is listed under each place above it in Wikivoyage's breadcrumbs (`geocrumb-is-in` in `page_props`), so Japan lists Kyoto through Kansai. A place keeps its own guide first and then a random sample, up to `PLACE_CAP` (300), topped up so each trip style inside it keeps up to `PLACE_STYLE_CAP` (60) of its own guides. A full title keeps its qualifier in parentheses. If the bare name has no guide of its own, a single qualified guide gets a `uniqueAlias` entry. Several possibilities produce a `choices` list of up to three full titles. Older, unmarked aliases are checked live. The keys are spread over `manifest.places` files by an FNV-1a hash (`placeHash`), about `PLACE_KEYS_PER_FILE` (150) per file.
   - Every set is shuffled across all of its cards and packed into gzipped shards of 100. Topic and Help sets keep a random sample of up to `SLICE_CAP` (40,000) cards each and topic-with-Help sets up to `COMBO_CAP` (10,000); the depth and travel sets keep every card.
4. Checks the storage guard: the whole bucket, minus this language's current build, plus the new build must pass the storage check, or nothing is uploaded. Then it uploads the shards under `v1/<lang>/<dump date>/<set>/<n>.json`, writes `v1/<lang>/current.json`, which points readers at the new build, waits five and a half minutes for the edge-cached manifest to expire, and deletes the previous build. Runs share one concurrency group and languages run one at a time, so two uploads never update the write ledger at once.

Korean, Arabic and Hindi have no Wikivoyage, so their builds have no travel sets and their readers browse the English guides, as the live site does. Other languages use the same pipeline: the English vital-article lists and topic root categories are followed through interlanguage links to that wiki's titles, the depth bands are scaled by `VIEW_SCALE`, Help types use that wiki's maintenance categories, and mature topics use `MATURE_CATEGORY_LANG`. `MINIMUM` is scaled per language (`MINIMUM_SCALE`, `GUIDE_MINIMUM`).

A thin build (fewer cards than `MINIMUM`), a misread table, a failed download, a missing upstream list, or more than 5% broken links among the sampled images that answered (rate-limited checks are ignored) fails the job before anything is uploaded, and the current library keeps serving.

## How the site reads it

`public/app.js` (`fetchLibraryBatch`) reads `v1/<lang>/current.json` for each language in `LIBRARY_LANGS`, then one random shard of the set that matches the reader's settings, straight from `cards.wikiscroll.com`. These downloads never pass through the Worker. Every Wikipedia setting and Wikivoyage browsing in those languages come from the library:

- Several topics or Help types: each draw picks one of the matching sets at random, so the feed mixes them.
- A fresh shard at the chosen depth comes first. When settings change, the reader can reuse unread Wikipedia cards from the 24 most recent shards in memory before it borrows from the nearest depth. Each shard can resume once per feed, subject to the current visibility filters. Reloading the page clears this memory. A new library build or *Start over* invalidates the corresponding draws.
- A shard that is gone (the build changed under a reader) makes the reader fetch the manifest again past the browser cache and retry once.
- When every depth of a setting is drawn, the feed ends on a "You're all caught up" card with *Start over* and *Change settings*.

A trip style comes from the library first (`fetchLibraryTravel`): a style alone draws random shards of its own set, and a place with a style reads that place's index file and keeps the guides tagged with the style, alternating between places as the live search does. A place alone searches live; when `/api/travel` fails (a 5xx or 429 answer, a timeout or a Worker pause), the place index stands in the same way. When only some places are indexed, each missing place gets its own live cursor. A known place with no matching guides stays empty. The reader skips duplicates across places and gives a partial result another turn before exhausting the other places. When no place is indexed, the file download fails or the library lacks the current trip styles, the live search handles the whole query using that edition's terms (`TRAVEL_TERMS`). The style sheet hides a style that this edition's library has no guide for.

The Worker and the live API serve only what the library can't: other languages, a library language whose first build isn't uploaded yet (retried after 30 minutes), place search, On this day, an older library without the reader's set, or a failed download (the library is retried a minute later). The offline starter pool stays the last resort.

## Upload safeguards

Every upload is checked before anything is written, so a faulty build can't overwrite or bloat the library. Each deployment sets its own thresholds, and the day its account's R2 month starts, in the `R2_GUARDS` Actions secret (see [One-time setup](#one-time-setup)). Workflow logs show usage as a share of each limit.

- **Writes:** a build is refused at more than `MAX_FILES` shards. Each upload also records its writes in a monthly ledger in the bucket (`usage/writes-<YYYY-MM>.json`: every shard, the manifest and a margin for listings), and an upload that would take the month past the configured threshold is refused. A dump that is already live is never rebuilt unless the run is started with *force*.
- **Storage:** a build is refused at more than `MAX_BYTES`, and an upload that would leave the bucket above the configured threshold is refused, which leaves room for the swap's brief second copy. Only one build per language is kept.
- **Freshness.** Before reserving writes, a scheduled upload compares the selected dump with this language’s live `current.json`. The candidate and any live manifest must identify the requested edition and have a real `source.cirrus` date matching their build paths. A forced build’s numeric suffix has no bearing on freshness. An older or uncertain dump leaves the live library in place. The early same-dump skip, confirmed first builds and manual recovery still work as before. The builder checks each card shard for nonempty content and matching Wikipedia or Wikivoyage URLs before writing it. A set with no matches may have zero shards.
- **Size:** a build much smaller than the live one is refused: the two manifests are compared set by set, and a larger set or the whole library may lose at most 30% of its shards (`scripts/library-size.mjs`). A manual run with *force* skips this, for a change that is meant to shrink the library.
- **Reads:** shards never change and are cached for a year, and the manifest for 5 minutes. With the cache rule below, most downloads never reach R2.
- **Fails closed:** if `R2_GUARDS` is missing or malformed, the job stops before building and nothing is uploaded (`scripts/r2-guards.mjs`).
- **Early warning:** the daily *Usage check* workflow (`scripts/usage-check.mjs`) checks yesterday's Worker requests and this month's R2 storage and operations, and opens an issue for each measure it flags: requests and operations at or above half of an allowance, storage near the top of its own, since one build of every library is a steady share of it. It needs `CF_ANALYTICS_TOKEN`, `R2_ACCOUNT_ID` and `R2_GUARDS` for the billing day. Missing configuration, failed requests or incomplete analytics fail the run with a "Usage not checked" explanation; they never count as measured zero usage or open a threshold-warning issue. Check failed-run notifications in GitHub Actions as well as usage-warning issues.

## One-time setup

1. R2 → **Create bucket**: `wikiscroll-cards`, Standard storage.
2. Bucket → Settings → **Custom Domains**: connect `cards.wikiscroll.com`.
3. Bucket → Settings → **CORS policy**:
   ```json
   [{"AllowedOrigins":["https://wikiscroll.com","https://www.wikiscroll.com"],"AllowedMethods":["GET","HEAD"],"MaxAgeSeconds":86400}]
   ```
4. wikiscroll.com → Caching → **Cache Rules**: when Hostname equals `cards.wikiscroll.com`, mark the request **Eligible for cache**, and set Edge TTL to use the cache-control header. Cloudflare does not cache `.json` by default.
5. R2 → **Manage API tokens**: create an *Object Read & Write* token limited to `wikiscroll-cards`. In the GitHub repository's Actions secrets, add `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ACCOUNT_ID` and `R2_BUCKET`. The account ID is kept as a secret so it stays out of public logs.
6. Add one more Actions secret, `R2_GUARDS`, with the upload guards as JSON:
   ```
   {"writeLimit": <writes>, "storageLimit": <bytes>, "billingDay": <day>}
   ```
   `writeLimit` is the most writes a billing month may record and `storageLimit` the most bytes the bucket may hold after an upload; leave room in storage for one build's brief second copy. `billingDay` (1 to 28) is the day of the month, in UTC, that R2's allowances reset, shown under Billing → Billable Usage. Secrets can't be read back, so keep a private note of the values.
7. For daily usage monitoring, create a separate read-only Cloudflare API token with **Account → Account Analytics → Read**, restricted to the specific account used in `R2_ACCOUNT_ID`. No zone, Worker-edit or R2 object-write permissions are needed. Store it only as the repository's **Settings → Secrets and variables → Actions → Repository secrets → `CF_ANALYTICS_TOKEN`**. See [Cloudflare's analytics token setup](https://developers.cloudflare.com/analytics/graphql-api/getting-started/authentication/api-token-auth/). Do not reuse a deployment credential or put a token in source, logs or an issue.

Without the R2 secrets from step 5, the workflow still builds the library and reports its size, but skips the upload. A manual run with *upload* switched off does the same.

## Licensing

Card text is from Wikipedia under CC BY-SA 4.0, shortened to an excerpt, and every card links to its article. Images are not copied. Cards link to Wikimedia's own thumbnails, which keep their own licenses.
