# Changelog

Releases of this repository. Each entry describes what changed in the code; [docs/ENGINEERING.md](docs/ENGINEERING.md#known-issues) has the details and tests behind each change.

## Unreleased

- The README shows the Did you know cards and mentions the changelog in Settings and the smoother map. The daily usage check opens an issue about R2 writes at 80% of the monthly allowance instead of 50%: the weekly library rebuilds alone use 60 to 77% in an ordinary month, so it opened one every month. Uploads still stop on their own at the write limit.
- Did you know cards. In the English feed, one surprising fact joins the articles every 8 to 16 cards, at random, and never sooner. The facts are hooks written by Wikipedia's editors for its front page since 2015. About 420 were picked by hand out of some 42,000, and each comes with a photo and whole sentences from its article that explain it: nothing is cut inside a sentence, reworded or in brackets. A lamp opens the headline and lights up when the card arrives. On by default, with a switch in Settings. The cards are static files refreshed weekly with the backup pool, so they use no Worker requests and no storage; a reader downloads one file of about 3 KB, and a fact only appears once its photo has loaded.
- Settings has a Changelog link beside About. It opens a card that lists the larger changes to WikiScroll with the day each went live, from 1.0 on, in all 15 interface languages. The entries are in `src/data/changelog.js`; this file stays the complete record.
- Coming back to WikiScroll opens on the next unread article from the last visit, without waiting for a download. The device already held those articles, and usually their photos, but an online opening ignored them and drew new ones. In an emulated phone, the first article with its photo took 0.8 s instead of 1.4 s (9 Mbit/s, processor slowed four times) and 1.0 s instead of 3.3 s (1.6 Mbit/s, slowed six times). Shared links, filtered travel and settings without waiting articles open as before.
- Articles already read wait behind unread ones from one visit to the next. Popular has about 800 articles, and each visit used to start over: at 30 articles a visit, about 41% of the 14th visit was repeats. The device now keeps a 22 KB record of the last 5,000 to 10,000 articles shown, which holds no titles and never leaves it. When everything at the chosen depth has been read, it starts again.
- Zooming the Wikivoyage map is smooth. Leaflet turns any wheel movement into a jump of a whole zoom level, so a light trackpad pinch leapt from level to level, 5 to 8 where the fingers asked for less than 7. The map now follows a trackpad pinch or two-finger scroll exactly, holds the place under the pointer still, and rests wherever the fingers stop. The + and - buttons, keys and double-clicks glide too, and quick presses add up instead of being dropped. Pinching works in Safari on a Mac, where it did nothing, and over the place's label. The map also loads about a third as many pictures when it opens on a sharp screen, its labels there are twice as large, and gaps between pictures show the map's own colour instead of light grey.
- Opening WikiScroll downloads less. The browser scripts are minified in the build, which makes them about 40% smaller; `public/` stays readable. An opening preloads 10 photos instead of 30, and every move to a new card adds 5. Preloading now also goes in reading order and continues through a run of quick swipes: before, it passed over the 7th to 16th card, so quick readers reached cards without a photo. The offline copy holds only the reader's own interface language instead of all 14.
- On touch screens, holding a button, an icon or an empty part of the page highlighted the whole page. A hold now selects only what is there to read: card text, Ambient Mode, saved articles and dialogs. With Ambient Mode off, phones can now select a card's text and hold its picture for the phone's own actions, as tablets already could, and stretching the selection doesn't swipe the article.
- Holding an article to open Ambient Mode could also select its text: the phone's own long press was still running when the text appeared under the finger. The text now can't be selected until that finger has lifted. A new hold inside Ambient Mode selects and copies as before. On tablets and phones held sideways, the same hold could select text on the card; it no longer does while Ambient Mode is on.
- The README's demo clips show Save and Skip as they are now, one after the other: the label in the middle of the window on desktop and the panel beside the article on a phone. They still had the tilted green stamp and showed only a save. The photo credits in `THIRD_PARTY_NOTICES.md` named three photos that the README no longer shows; they now name its eleven, with authors and licenses.
- Opening WikiScroll while an update was going out could show the page without its design, and reloading didn't help until the next update. Cloudflare's servers switch to a new release one after another. A page from a server that had switched could ask one that hadn't for the new stylesheet, and the browser kept the "not found" for a year, the lifetime meant for the stylesheet. The logs show this on two visits on 16 December, 17 and 30 seconds after an update. Now a server that doesn't have a stylesheet sends its own one, and nothing keeps such an answer. The offline copy had a quieter form of the same fault: it could keep a script from the release before under its new address until the next update. It now checks every file against the build before it keeps any of them, and tries again on a later visit if one doesn't match. In a replay where either release may answer any request, 21 of 36 visitors got a page without its design and 26 still didn't have the complete new version two visits later. With the fix, every page had its design, and everyone had the complete version by then.
- On computers, Save and Skip now stand in the middle of the window. They used to be in the gap that opens beside the article, which in a wide window is at the very edge: an arrow key showed a 28-pixel strip there, with half an icon in it, for a fifth of a second. Now a large label appears with the key press and stays for most of a second while the article leaves under it. It holds nothing up. The article sets off at once, where it used to wait 220 ms. On a trackpad the article now follows the fingers, as it already followed the mouse, and the label shows what is about to happen while there is still time to go back. A mouse drag that had stopped before the button was released no longer counts as a flick.
- On touch screens a swipe keeps the direction it set off in. A swipe up that moved on to the right turned into a save halfway, and one that moved to the left into a skip, after the article had already scrolled some way. Now it stays a scroll until the finger lifts, and a save or skip stays one. Only bringing the article back to where it started lets the finger go another way. The old switch also rescued saves and skips made toward a corner, which start out steeper than they end, because a thumb moves in an arc. The direction is now read from the second half of the way so far, which allows for that from the start, so they work at least as often as before.
- Scrolling and swiping on touch screens are rewritten. Before, every swipe stood still for a frame when the finger lifted and then leapt ahead, at up to six times the finger's speed. A swipe at about 45° did nothing, two overlapping thumbs or a finger resting on the edge stopped all scrolling, a quick swipe that paused before lifting sprang back, and about one in three quick runs that mixed scrolling, saving and skipping lost a gesture. Now one recogniser follows each finger and every angle does something, with some preference for scrolling. One swipe always moves one article, and a new one can start at any moment, in any direction, while the last is still moving. The article goes on at the finger's speed when it lets go. Pulling it back takes the swipe back, a touch the system interrupts never saves or skips, and pinch zoom stays with the browser. With a mouse, swiping a picture no longer takes the arrow keys away. The page does no other work while an article glides, and the neighbouring articles are painted beforehand, which Safari used to do in the first frames of every drag. Of 400 random runs of three or four quick swipes in Chromium, 399 came out right (before: 94 of 140), and 60 of 60 with the processor slowed four times. Not yet tried on a real iPhone.
- Library cards start at the article itself. The weekly dump's text also holds what stands above an article on its page, so most French cards and many Italian, Korean and Portuguese ones opened with an editors' notice ("Cet article est une ébauche…"), a "not to be confused with" line or a photo caption, and some showed nothing else. The builder now finds the article's first paragraph in the page's own wikitext and starts there. On 11,769 real articles compared with Wikipedia's live introductions, cards that start in the right place went from 75.3% to 98.5%. Pages with only a notice are left out. Each language gets this with its next weekly build.
- Travel guides no longer include the Russian Wikivoyage's monument lists, which were more than half of its cards and all showed the same menu of regions, in the library, the live feed or travel search.
- The weekly card-library check that refuses a much smaller build compared each topic at each depth separately. Articles change depth with every week's readership, so complete Chinese and Dutch builds were refused three times and those libraries stayed at 29 November. Topics and Help types are now compared over all their depths together. Replayed against 91 past builds, none is refused, and builds cut to 69% or less still are, in every language.
- On Wi-Fi without internet, where the browser still reports a connection, the feed stayed on "Waiting for Wikipedia" although the device held unread cards. When nothing answers at all, it now opens on those cards. A slow opening still waits for its own fresh draw.
- Choosing the language or depth already in use, or clearing filters that aren't set, reloaded the feed and lost the reader's place. Now only a real change does.
- The header's Saved button (tablets and desktop) built every saved card before the drawer moved; it now opens like the menu's, first cards first.
- Light theme: older light-theme rules carried their own sizes, which cut off the label of Wikivoyage's Read button and made topic buttons, language buttons, settings rows and the map label larger than in the dark theme. Sizes now come from one rule for both themes.
- Narrow phones: depth names no longer run into each other, "Today" in the reading stats and the place name on the map stay on as few lines as they need.
- Arabic and Hebrew: Read arrows point left, and the source label, the Saved and History rows in Settings and the About page's title sit on the right.
- Touch tablets and landscape phones showed the mouse and keyboard instructions in Settings; they now show the touch ones. Topics, which only filters Wikipedia, no longer appears in the header of the Wikivoyage feed, and the label above a new collection's name is no longer pushed to the right.
- The map kept the theme it was first opened in. Its tiles now follow the theme.
- Screen readers in the 14 translated languages heard the name of the panel ("History", "Map") on its Close button. Close and Done buttons are now named after what they show.
- Opening the map or Ambient Mode left keyboard focus on the covered card, so Tab moved through buttons nobody could see. Focus now moves into them and stays there, as it already did for Saved, History, Topics and Settings, and closing the map returns it to the feed.
- A collection or a day with one article said "1 articles" (and "1 DISCOVERIES" on the shared page). Counts of one are now worded as one, and the weekly squares' labels no longer mix a number with a word in the wrong form in the translated languages.
- Japanese and Chinese travel guides with a one-sentence introduction were dropped by the reader after the server had sent them.
- `/favicon.ico` and `/apple-touch-icon.png`, which browsers and link previews ask for on their own, lead to the site's icons instead of a 404.
- Tapping Saved on a phone was late to respond: before the drawer could start to slide, the app built a card for every saved article (with its picture), and the translation observer then walked every new node, even in English where there is nothing to translate. With 60 saves that was about a quarter of a second of work on a mid-range phone, longer with more. Saved now builds only what changed since it last opened (nothing, usually), and a fresh list shows its first eight cards at once and adds the rest in small batches after the slide. History does the same. In English the translation observer now only labels new feed cards.
- Other taps that did extra work before anything moved: the first tap after loading restyled the whole page (touch screens now start in pointer mode), opening the menu forced a full style and layout pass to reset its scroll position (now read while layout is still clean), and switching between Wikipedia and Wikivoyage reloaded the feed before the switch could slide (it now waits one frame).
- Drawers, sheets and the phone menu open in 380 ms and close in 280 ms (were 460 ms and 340 ms), so they no longer feel slow. They use the same curve as before.
- The About dialog and the About page (`/about/`) were English only. Both are now translated into all 14 interface languages and laid out right to left in Arabic and Hebrew. The About page opens in the language chosen in the reader, or the one given with `?lang=`, and doesn't load the card library. The Privacy Policy text stays in English: in other languages its dialog now says so, in the reader's language, above the policy, and its title and close button are translated. The map's "Exploring…" and "Location" placeholders, which the place's name always replaced before the map showed, are gone. Each non-English dictionary grows by about 3.4 KB compressed.
- A selected topic that ran out of articles in the card library dropped out of the mix without a word, so a reader who chose Arts, say, just stopped seeing Arts. When the reader moves past that topic's last article, a note now says "No more Arts articles right now. Showing your other topics.", once per feed and in the reader's language.
- The end of the feed said "You’ve seen every article in this week’s library", but only English is rebuilt every week; the other languages are rebuilt about every three weeks. It now says "in the current library".
- On desktop and on tablets held sideways, the first-visit hint ("Scroll or press the down arrow…") sat across the top of the article's text and covered its "Wikipedia" label, sometimes the title too (1280×800, 1366×768, 1440×900, iPad landscape). Wherever the picture sits beside the text, the hint now sits in a small box at the top of the picture, centred on it, and moves with the next article if that one lays out differently. Phones held upright keep the hint under the header.
- The Save and Skip labels behind a swiped card sat in a box as wide as their icon, so a long word (German "Überspringen", Russian, French) spilled out to one side. Each label is now centred under its icon whatever its length.
- `?debug=off` turns the swipe log off again without closing the tab.
- The collection chooser in Saved Articles remembered each collection by its position in the list. If another tab deleted a collection while the chooser was open, picking one added the article to the collection after it. Each choice now holds its collection's name, and a choice whose collection has gone refreshes the list instead of adding anywhere.
- Two open tabs could still overwrite each other's Settings and Topics, because each wrote its whole settings object or topic list from memory. Before writing, a tab now takes up what other tabs stored and writes over it only the settings and topics it changed itself. Keys and format are unchanged.
- On a Mac trackpad, a second swipe made while the first one's momentum was still coming in did nothing: everything until the wheel had been still for 240 ms counted as one gesture. A momentum tail only slows down and never turns back, so once a flick has slowed to half its speed, a clear speed-up (two events in a row) or a turn back of a full step now starts a new gesture. Speeds are measured between the events' own times, so events the browser merges or holds back during a busy moment don't look like a new swipe.
- A thumb resting on the screen while an article glided in opened Ambient Mode for the article that had just left. A long press now starts only on an article at rest, and opens only the article still under the finger.
- A quick sideways flick made just after a swipe up, and lifted before the arriving article was close to its place, was dropped: the article arrived but wasn't saved or skipped. The flick is now kept and plays as soon as the article has nearly landed (the moment a stroke still held would take over). A new touch, or a swipe on to another article, drops it.
- A long run of re-flicks never lands, so the articles built ahead ran down from 15 to 1 and then a whole batch was built at once, just before the next glide. A glide heading within four articles of the end now builds up to four more in idle time while it plays.
- A swipe up started while a saved or skipped article was still sliding out (about 0.2 to 0.7 s after letting go) did nothing: the next article settled into place and the swipe was lost. Touching the nearly arrived article finishes the slide-out at once, and the vertical pager then let go of the touch because the slide-out it was waiting to take over had ended. The pager now takes over from the landed article, keeping any rise still under way, so the swipe carries on to the following article.
- On iPhone, a swipe up could skip its glide and show the next article snapped into place, often after a save. The swipe log showed iOS Safari scrolling the feed back a few pixels about 45 ms into a glide (a leftover scroll-snap of its own), which ended the glide early. Scroll snapping is now off while the pager draws the feed on touch screens, and a stray scroll during a glide holds the destination instead of ending it.
- Swipe diagnostics: opening the site with `?debug=swipe` shows a small on-screen log of each glide (launch, landing, and anything that ends one early, such as a resize or an unexpected scroll), kept for the rest of that tab's visit. Off by default; for tracking down the occasional swipe that snaps into place on iPhone.
- A sideways swipe (save or skip) started just after an upward flick was dropped while the next article was still gliding in, so the card didn't move at all. The stroke now goes to the arriving article and follows the finger as soon as the glide has nearly landed.
- Two open copies of WikiScroll on one device (two tabs, or the installed app beside a browser tab) no longer overwrite each other's collections, saves and reading history. Each copy wrote its whole in-memory list back, so a collection made in one tab was lost when the other tab changed anything, and a save removed in one tab could come back. Every change now starts from what is stored, collections are found again by name, and open copies refresh when another one writes. The storage keys and their format are unchanged.
- Selected topics now mix when the feed is served by WikiScroll's own server (when cards.wikiscroll.com is slow, blocked or failing). The server answers one topic per request, so a reader with arts, history and food selected saw a run of one topic, then the next: the same symptom as the Spanish report fixed in #41 for the card library. Each answer now waits in its topic's pool, the pools are dealt in turn, the next request asks for the topic with the fewest cards, and a topic that answers with nothing stops holding the others back for a minute.
- Help Wikipedia now mixes the help types a reader chose. Each library draw used to come from a single type, so about 100 cards in a row needed the same kind of help (all "needs clarification", say) before the next type appeared. Each type is now drawn like a separate topic and the types are dealt in turn.
- Fix an occasional jump straight to the next article on a swipe, most often right after saving one. The glide's animation was dated from the moment of release, so when the page was busy for a moment (saving, preparing the next card) the animation started part-way through and skipped most of the distance. It now starts from the first frame the compositor shows. A glide's launch speed is capped at 4 px/ms and lasts at least 340 ms, so two quick flicks never zip past an article in a blink, and the feed no longer acts as a native scroller on touch screens while the pager draws it.
- Vertical swipes on touch screens no longer scroll the feed from JavaScript frame by frame. The finger moves the articles with a transform, and the glide to the next article is a compositor animation that keeps the release speed and plays at the display's full rate (120 Hz on ProMotion iPhones). A new flick at any point of a glide carries on to the following article instead of catching the arriving one. Arrow keys and mouse wheels use the same glide. Preparing new cards, recording the view and trimming history now wait until the article lands. The old touch heuristics (about 750 lines) and their tests are replaced by the pager and new tests.
- Less work when a new card slides in on a forward swipe. The blurred photo behind each card's image loads Wikimedia's 250px width instead of the full 960px photo (falling back to the full photo if the small one fails) and decodes off the main thread. Cards no longer carry a hidden second background photo, and no longer each get their own GPU layer. Marking a card as viewed (history, stats and the weekly heatmap) now waits until the feed stops scrolling and the browser is idle, instead of running halfway through the swipe; the next card's photos are then fetched and decoded ahead of the next swipe.
- When the server answers a page request with an error (429 or 5xx), the service worker now opens the saved copy of that page instead of the error, so a reader who has visited before keeps reading from the card library. Without a saved copy the server's answer is shown as before.
- A shared collection stays readable after one of its articles is deleted from Wikipedia or Wikivoyage, or moved out of the article namespace: the page shows the remaining articles and says how many are missing. Before, one such article made the link answer "retry shortly" for good. A collection with no articles left answers 404; a lookup Wikimedia didn't answer is still retried.
- The card-library job uses a dump only once Wikimedia has marked it complete (the folder's `_SUCCESS` file), and no longer publishes a build much smaller than the live one (`scripts/library-size.mjs` compares the two manifests set by set). A manual run with *force* skips the size comparison.
- The daily health check opens a separate issue for each measure it flags, and no longer flags the storage the 15 libraries normally use or the short overlap while a rebuild is swapped in.
- The About film's structured data gave `uploadDate` as a bare date, which search engines flag as missing a timezone. It is now a full ISO 8601 datetime with an offset, and a test checks every date in the site's structured data.
- Update Astro to 7.4.5, and add a daily *Astro update* workflow that installs new Astro patch and minor releases three days after they come out, once the tests and build pass. A new major version opens an issue instead.
- Each card-library job ends by reading the language's manifest back from cards.wikiscroll.com and failing if it doesn't name the new build. A scheduled build that was not uploaded now fails too, so a run can't pass while publishing nothing.
- Scheduled card-library runs built every language but never uploaded: the upload step's `inputs.upload != false` check is false when a run has no inputs, because GitHub compares null and false as equal. The step now reads that choice only on a manual run.
- The card library's upload safeguards are configured per deployment through one `R2_GUARDS` Actions setting, shared with the daily health check. A missing or invalid setting stops uploads before the build.
- Rebuild the Wikivoyage trip styles. The old four styles were keyword searches over whole guides, so "City breaks" gave Connecticut and "Coasts & islands" gave South Carolina and the Caribbean, and travel topics such as "Public transportation" slipped in. There are now nine styles (big cities, small towns, islands, beaches, mountains, national parks, hiking, diving, World Heritage), tagged in the weekly card library from what each place is: Wikidata facts (type, population, coast, elevation, World Heritage status) and each edition's own article types and section headings. States, provinces and countries are never a city, a town or a beach. A style is drawn at random from its own library set, so readers no longer all get the same first page; the live keyword search remains as the fallback. The native menu is replaced by one row that opens a sheet of styles with icons. Saved old styles carry over to the closest new one.
- Library photos for Commons files that also have a description page on the reader's own wiki pointed at that wiki's upload folder, where they don't exist, so the card showed the globe instead. In a sample of 23,600 top cards (every Popular card and 800 Known cards per language) this hit 57, in Arabic, Polish, Chinese, Japanese, Hindi, Korean and Spanish. The builder now trusts a wiki's image table at any size when its names match that wiki's File: pages (it required 100,000 files, which only English, German, Italian and Russian reach), and a photo that still fails from any wiki's own folder tries Commons before falling back.
- Readers asking for the same travel search at the same moment could get an error and a one-minute pause of travel search: the Worker shared one Response between their requests, which Cloudflare Workers refuse to read across requests. They now share a plain copy and each get their own response.
- The reading-size buttons' selector also matched the page body (which carries the chosen size for the stylesheet), so Settings made the whole page an extra, invisible Tab stop that screen readers announced as checked. Only the buttons are updated now. The Save and Skip swipe labels are hidden from screen readers, which read them before every card.
- Ask the card library for the reader's manifest from `lang.js`, which runs first, and use that answer for the first draw instead of waiting for `app.js`.
- Card photos that open the image viewer have alt text instead of `alt=""`, since they act as buttons; the first-launch hint is an `aside`, so it sits in a landmark.
- The reader loads the About film's poster only when About opens; the hashed stylesheet under `/_astro/` is cached for a year.
- Turn off the workers.dev and preview addresses, so the site only answers on wikiscroll.com, and keep the starter-pool job's write token out of its install, build and test steps.
- Open the connection to the card library while the page loads, so the first card's manifest and shard requests don't wait for a new connection.
- The About page says that articles are prepared regularly from Wikimedia's public data, so recent edits can take a week or more to appear, and that mature topics are hidden by default.
- Update the README for the card library: a new "How it works" section (weekly build, how the reader draws cards, the fallback chain, upload safeguards), fresh screenshots and swipe demos of the current interface, and notes on mature topics, guides without photos and library freshness.
- Grow the offline backup pool from 1,800 English cards to about 11,500 cards in all 15 languages, with travel guides in each language that has Wikivoyage (Korean, Arabic and Hindi readers get English guides) and the library's mature-topic flags. Each language is resampled only when its library is rebuilt, which keeps the weekly commit small. A device now saves one shard per set of its own language for offline use, instead of every English set at install.
- Build card libraries for all 15 languages: English weekly and five others each week in turn, mature-topic category rules for every language, travel guides only where Wikivoyage exists, and a monthly write ledger checked before every upload.
- Add a travel place index to the card library: each Wikivoyage place lists the guides inside it, with trip-style tags, and stands in for travel search when it fails.
- The first-launch hint drops its pill: the hand and line of text sit on a soft fade from the header, which keeps them readable over any photo.
- Settings hover is consistent: Reading text sizes, Help types, depth labels and the About links brighten on hover like the Help Wikipedia choices (mouse only). Settings now always opens at the top instead of where it was last scrolled.
- The About card shows its gestures as three centred, animated icons (swipe left to skip, swipe right to save, Spacebar or long-press for Ambient Mode) instead of one line of text. "Ambient Mode" is now translated in Settings too.
- Reword the Mature topics setting to "Show articles on adult and sensitive subjects."
- Build card libraries for German, French and Spanish alongside English: one builder for every language, English weekly and the others in turn, each in its own job, with a storage guard before any upload. The reader draws from each language's own library and falls back to the Worker for a language whose library isn't up yet. The "You're all caught up" card is translated.
- Sample the bundled starter pool from the card library instead of hundreds of live API calls; the API remains the fallback when the library can't be read.
- Make the left/right swipe as smooth as the display allows (120 Hz on ProMotion iPhones): the card flight runs as compositor animations instead of per-frame script, and the drag follows each touch directly.
- Share an article as its link alone again, so messages show the link preview with the article photo. The on-device share image is removed.
- Shrink the first-launch gesture coach to one small pill under the header. It shows the scroll tip first and changes in place to the swipe tip after the first scroll, so it no longer covers the card or its Save and Share buttons.
- Replace the bouncing "Scroll to discover" toast with a gesture coach: animated line-art hands show scrolling and swiping (keyboard wording on desktop). Each row stops appearing once the reader has made that gesture.
- On phones, Saved Articles, History and Topics open as full pages with the same heading and Done button as Settings, instead of an inset drawer with a visible left edge. Drawers on wider screens share the Settings close button.
- Wikivoyage mode uses a travel green as its accent (active tab, buttons, links, toggles); saved and visited items keep their own source's colour in either mode. The "Waiting for Wikipedia" notice now sits under the header instead of over the card's Save and Share buttons.
- After a tap or click, buttons and links no longer stay outlined (for example the About links or a panel's close button); keyboard focus rings return on any key press.
- One corner scale across the app: 8 px for small controls, 12 px for buttons and cards, 20 px for sheets, full pills for switches and floating indicators; no square controls remain. Switches are rounded with a white knob in both themes, the waiting screen drops its box, and light mode settings use the same text sizes as dark mode.
- Saved article actions stack each icon over its label so all four buttons line up. Wikivoyage items in Saved and History carry a map icon and their own green, and Remove inside a collection is red like Remove in All.
- Add a daily health check that opens an issue if Worker or R2 usage looks unusual.
- Pin workflow actions to exact commits (checkout v5.1.0, setup-node v5.0.0 on Node 24), drop stored Git credentials from jobs that never push, and let Dependabot propose action updates monthly.
- Pick each library image's upload folder from the image table (files actually uploaded to English Wikipedia) rather than File: pages, many of which describe Commons files; an image that still fails tries the other folder before falling back to text.
- Hide mature topics (sex, pornography, nudity and graphic abuse) by default, with a Mature topics switch in Settings. Library cards are flagged from Wikipedia's categories; live, starter and On this day cards from their title and description.
- Build the reader and About views with Astro static components, shared settings/forms/dialog templates, and one compiled stylesheet with automatic offline precaching. Keep the existing Worker and classic browser runtime.
- Add edition-aware Help Wikipedia filters for citations, photos, copy editing, clarification, updates and more detail, with persisted selections and matching cached/offline contexts.
- Replace decorative interface emoji with custom two-tone SVG icons, balance reading-setting icons, and enable arrow navigation immediately after switching sources.
- Serialize local builds and run the compiled-page checks in CI.
- Keep optional Help Wikipedia tags from delaying cards whose text and image are ready: tag checks run in a low-priority upstream lane, the reader's answer goes out first, and the cached batch still carries the tags.
- Give requests that join an in-flight article or topic job the shared job's failure code and full Retry-After, instead of a default 5-second retry.
- Pause a Wikimedia edition after three consecutive 5xx or connection failures without Retry-After (5 s, doubling to 60 s), and answer an uncached feed request during such an outage from complete batches already in the edge cache.
- When the Worker reports a Wikimedia outage on an empty feed, show the device's exact-settings reserve or the bundled English starter set instead of an empty "Waiting for Wikipedia" screen, and log each upstream failure (host, status, pause) for Workers Observability.
- Extend the outage fallback to every discovery depth and to depth or filter changes made during the pause: use saved cards from another depth or matching topic in the same language before the starter set, keep language, Help-only and travel filters strict, and never save stand-ins as the new feed's reserve.
- Replace the fixed 66-card starter set with a weekly-refreshed pool of up to 300 cards per depth and 300 travel guides, split into shards so each reader gets a random slice for their own depth; the service worker keeps one shard per set for offline use.
- Add a weekly card-library build: millions of English cards made from Wikimedia's search-index dump, grouped by depth, shuffled into 100-card shards and uploaded to R2 for `cards.wikiscroll.com`, with storage and write guards. It builds a set for every depth, topic, Help type, topic with Help type, and Wikivoyage browsing.
- Read every English feed from the card library on `cards.wikiscroll.com`: one random, undrawn 100-card shard per draw, nearer depths from the library when a setting runs thin, and a "You're all caught up" card when every depth is drawn. The Worker and live API serve only other languages, travel search, On this day and library failures.
- When a card's 960px photo still fails after its retry, try Wikimedia's 500px standard width before showing the text-only card.

- Refresh social previews with a two-line serif headline, “Turn doomscrolling into discovery.”, and a new versioned image URL across site and collection previews.

- Recover Wikivoyage banner photos omitted by the thumbnail API, using a bounded, cached batch of guide-linked images. Keep picture lookup failures from blocking navigation, and exclude disambiguation pages from random travel cards.

- Group Settings by priority: library and history, discovery or travel filters, reading preferences, then gestures. Clear image-viewer tap/click highlights while preserving keyboard focus indicators.

- Add persistent Standard, Large and Larger reading text preferences to mobile and desktop Settings. Refit card and Ambient excerpts without changing discovery filters or requesting new articles.
- Add optional dark-mode image dimming, off by default, while keeping inspected images at their original brightness.
- Open card images in an accessible viewer on tap or keyboard activation, preserving swipe and long-press gestures and linking to the original article for image credits. Reuse the existing image URL without additional article/API lookups.

## 2.1.0 (October 8, 2026)

- Prioritize nearby card images with four background loads at a time, and retry temporary image failures once without delaying article fetching or swipe navigation.

- Request the article's selected thumbnail explicitly, including images omitted by Wikipedia's free-only API default. Apply the same policy to topic, random, vital, travel, shared-article and collection metadata. Refresh affected caches without discarding compatible cache-only outage reserves.
- Resume loading at the server's Retry-After deadline rather than adding up to ten seconds of client backoff.

- When Ambient Mode is off, desktop clicks retain native text selection and image dragging; two-finger trackpad swipes still save or skip. Lost mouse releases and preference changes cancel unfinished card drags safely.

- Surface upstream cooldowns in successful partial responses, preserving ready cards while allowing bounded cache recovery. Repeated partial topic batches no longer pin the foreground indefinitely.
- Prepare topic introductions and optional maintenance tags concurrently within the existing upstream budget.
- Label right swipes as Save, and add a persistent Ambient Mode switch, enabled by default, to desktop and mobile Settings.

- Scope upstream cooldowns to the affected Wikimedia edition while keeping Worker/IP limits global; reconnecting does not erase a genuine pause. Ignore stale-generation error bodies.
- Preserve successful article and talk maintenance checks independently through partial retries without extending their expiry. Bound resampled topic metadata and skip already-seen travel guides even after their cards are pruned.

- During a Wikimedia cooldown, continuing readers can recover complete, matching batches from a bounded edge-cache window. This path starts no upstream work and is never used to replace an independent online opening.

- Retire old card elements and payloads after each completed swipe, keeping long sessions bounded even when the idle cleanup timer cannot run between gestures.

- Fix topic and Help refills stopping after partial responses. Expire abandoned batch jobs and bound client retries so stale work cannot pin a feed indefinitely.
- Give each Worker invocation its own bounded upstream queue; share cooldown data across requests without sharing timers or active I/O. Background recovery no longer occupies the foreground refill queue. Preserve depth, Help verification and subrequest budgets.

- Improve random-feed supply by sampling 50 candidate pages per draw and retaining partial batches until their slower sibling finishes. Refills resume existing work instead of abandoning late cards or launching a competing fallback; filtering, independent openings and request budgets remain.

- Refresh all site and collection social artwork with real photographs of Blue dragon, STEVE and Socotra, a solid charcoal background and centered photo credits. Preserve the canonical logo and discovery headline; document photo licenses.

- Replace site and collection social previews with the approved article-card artwork and "Replace doomscrolling with discovery" headline.
- Remove the obsolete globe artwork, geometry, country-highlight instructions and rendering-only font sources. Use versioned preview URLs to refresh messaging-client requests.

### Checks

- 289 automated tests passed. Live checks covered all 12 Wikipedia topics and Wikivoyage, with 156 successful swipe transitions and no stalls or browser script errors in those runs.
- A deliberately failed image recovered on its bounded retry in the live reader.
- Wikimedia cooldowns can still delay cold openings, and image-host restrictions can prevent some photos from loading.

## 2.0.0 (October 7, 2026)

### Discovery

- Each online opening uses an independent fresh draw rather than a completed shared batch or the small bundled starter pool. Slow connections keep waiting for fresh cards; offline readers use saved reserves. Individual articles can still overlap by chance.
- Topic discovery samples multiple category branches and rotates category windows instead of walking a small list of related subjects. Saving or skipping never personalizes the next cards.
- Popular and Known use Wikipedia vital articles; Balanced, Niche and Obscure use complete, language-adjusted readership measurements. Missing readership is never mistaken for obscurity.

### Help Wikipedia

- Off, Show tags and Only these articles have distinct behavior. Only these articles intersects selected topics and depth and rejects cards without verified maintenance needs.
- Unfinished batches retain candidates and successful lookups through temporary failures. Partial verified results can appear while remaining work continues.
- English includes copy-editing, clarification and photograph requests. Photograph requests come from Wikipedia talk-page categories, not a missing thumbnail. English, German, French and Spanish remain supported.

### Travel

- Country and region matching uses Wikivoyage destination and ancestor identifiers, with conservative name matching only when hierarchy is absent.
- Trip-style matching follows the guide's language. Unfinished guide lookups retain their cursor rather than silently skipping destinations.
- Metadata, coordinates and introductions are reused; guides without a lead introduction can use verified opening text.

### Reader and sharing

- Refined typography uses Georgia article headings and system sans controls, with simpler category labels and no trailing category dot.
- Saved articles, history, illustrated collections, multilingual controls and offline/PWA support remain part of the reader.
- Shared collection titles, excerpts and images are verified against Wikimedia. Preview artwork is generated ahead of deployment instead of rendered inside each live request.

### Reliability, security and deployment

- Shared request budgets, bounded concurrency, coalesced requests and source reuse reduce wasted upstream work on Cloudflare Workers. Retry-After and cooldowns are honored without bypassing the Worker.
- Successful source lookups retain their original expiry; failed lookups are retried rather than treated as verified data.
- Production and the public repository now share one codebase. GitHub main is tested and deployed through the native Cloudflare Workers Builds connection.
- Deployment credentials and map configuration are outside tracked source. The source archive contains no local handoff notes or credentials; self-hosting requires your own configuration.

### Validation

- 257 automated tests passed, including independent opening draws, Help recovery, depth selection, source reuse, request budgets and security checks.
- Four clean live visits forced to the same shared slot received independent opening sets containing 23 distinct article IDs in that check, including two delayed responses.
- Headless checks covered phone/desktop startup and Help recovery, plus eight responsive sizes and open-panel rotation.
- Randomness permits chance overlaps. Offline supply is finite, and upstream outages or quotas can delay fresh openings.

## 1.4.1 (September 27, 2026)

- The tagline is now "Turn doomscrolling into discovery" everywhere: the welcome screen in all 15 languages, the About page, the page and app descriptions, and the link-preview image (the preview artwork used in that release).
- The description shown to browsers without JavaScript is shorter and leads with the tagline.

208 tests (1 new).

## 1.4 (September 24, 2026)

### Saved articles

- Saved articles no longer collide across languages. Their identifiers had the page number but not the language, so saving a Spanish article could replace an English save with the same number. English saves keep their current identifiers; other languages are stored as `es:w123`, with the language taken from the article's address.
- The first time 1.4 loads, existing saves in other languages move to the new identifiers, with their collections and offline copies.
- History keeps the same page in two languages as two entries. Shared links, shared collections and the map still use the plain page number.

### On this day

- Photos from `thumb.wikimedia.org` are accepted, like those from `upload.wikimedia.org`. Before, the same anniversary article qualified on one host and was dropped on the other.
- Card photos are requested 960 pixels wide instead of 800. Wikimedia serves thumbnails in standard widths, and 800-pixel requests failed.

### Leaner travel search

- A travel search makes far fewer requests. In the worst case (three places, no guide with an introduction), 1.3 made 53 per answer; 1.4 makes 20.
- The first paragraphs read for a results page are kept at the edge for a day in one entry, so a repeated request continues with the next 8 guides instead of reading the first ones again.
- Searches for several places ask for 30 results in total, split between them (15 each for two places, 10 each for three).
- The browser asks for an unfinished page up to 3 times instead of 2. At 8 guides per answer, 4 answers cover a full page of 30.

### Interface

- Browser tabs show "WikiScroll" and "About WikiScroll". Link previews and the search description keep the full line.

207 tests (7 new). The new tests fail on the 1.3 code.

## 1.3 (September 24, 2026)

### Travel search

- Guides that were still loading when the server answered are no longer skipped. The server says where to resume (`resume`), and the browser asks for the same results again (twice at most) before moving on. Before, it moved past them, so a slow answer could hide guides for the rest of the session and end the feed on "every matching guide" too early.
- Guides with no introduction, common on the Spanish and Japanese Wikivoyage, now show their first paragraphs instead of being left out. Headings, lists and unfinished sentences are skipped. The text is kept at the edge for a week.
- Phrasebooks are left out in every Wikivoyage edition, by the edition's phrasebook category or by how its phrasebooks are really titled ("Sprachführer Englisch", "Guía de húngaro", "英語会話集"). Before, only English titles were recognized. Guides that only look similar, such as "Guía de Madrid", are kept. The random Wikivoyage feed skips them too.

200 tests (8 new). The new tests fail on the 1.2 code.

## 1.2 (September 24, 2026)

### Travel search

- Search several places at once, separated by commas ("Japan, Tuscany"), or by "or". Each place is searched separately and their guides take turns in the feed.
- Only guides whose title or introduction names the place are shown, in relevance order, without phrasebooks.
- A misspelled place that finds nothing offers a correction ("Search for “Japan”").
- When every matching guide has been shown, the feed says so and offers the same place in any trip style, all destinations, or new filters. It no longer stops silently.
- An ⓘ button next to "Country or region" explains how the search works.

### Fixes

- Travel filters kept working after Wikimedia rate-limited the browser's own requests (they come from WikiScroll's server).
- Clear filters and Explore destinations close Settings with the full close animation.

192 tests (8 new). The new tests, and one updated translation test, fail on the 1.1 code.

## 1.1 (September 24, 2026)

### Security

- The app's pages send a strict Content Security Policy. Scripts may come only from WikiScroll, cdnjs (Leaflet, for the map) and Cloudflare Web Analytics, and inline scripts and event handlers are blocked. The few inline handlers were replaced by listeners.
- The API no longer sends `Access-Control-Allow-Origin: *`. It serves only WikiScroll's own pages, so other sites can't spend its Wikimedia budget from their visitors' browsers.

### Reader

- Deleting a collection can be undone for 8 seconds, from a notice at the top of Saved Articles.
- Inside a collection, Remove takes an article out of that collection only. In "All", it still unsaves the article.
- Offline, opening a saved article from History shows its offline copy.

### Performance and languages

- Interface dictionaries are split into one file per language (about 10 KB each) instead of one 139 KB file, so each reader downloads only their own language. English readers download none.
- Non-English readers no longer see the English interface for a moment before their translation is applied.

### Maintenance

- The Worker's router and shared collections read one language list (`worker/languages.js`).
- The web app manifest declares its language, text direction and store categories.
- 184 tests (8 new, 7 updated).

## 1.0 (September 24, 2026)

First public release of the source code behind wikiscroll.com, including the fixes from a full audit of the reader: "On this day" recovery after an upstream failure, Popular and Known answering with their complete cards under a slow request, the Collect dialog, ambient mode on small screens, right-to-left article text, translations for every message, keyboard focus and landmarks, and more. See [Fixed in 1.0](docs/ENGINEERING.md#fixed-in-10).
