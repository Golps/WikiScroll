import {readStyles} from './helpers/read-styles.js';
import {HELP_TYPES} from '../worker/needs.js';
const HELP_TYPE_IDS=Object.keys(HELP_TYPES);
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = file => fs.readFileSync(new URL((file.endsWith('.html') ? '../dist/' : '../public/') + file, import.meta.url), 'utf8');
const app = read('app.js'), atlas = read('atlas.js'), css = readStyles(), html = read('index.html');
const slice = (source, start, end) => { const from = source.indexOf(start); return source.slice(from, source.indexOf(end, from + start.length)); };

test('a full storage quota gives up the feed reserve instead of losing saves', () => {
  const store = new Map([['ws_feed_reserves', 'x'.repeat(900)]]);
  const size = () => [...store.values()].reduce((sum, value) => sum + value.length, 0);
  const localStorage = {
    setItem(key, value) { const previous = store.get(key) || ''; if (size() - previous.length + value.length > 1000) throw Error('QuotaExceededError'); store.set(key, value); },
    removeItem(key) { store.delete(key); },
  };
  const c = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],localStorage, JSON});
  store.set('ws_read', 'r'.repeat(50));
  vm.runInContext(slice(app, 'function lsSet(', 'function loadPersistedState('), c);
  vm.runInContext('lsSet("ws_liked", [{id: "w1", title: "' + 'A'.repeat(200) + '"}])', c);
  assert.ok(store.has('ws_liked'), 'the save is kept');
  assert.equal(store.has('ws_feed_reserves'), false, 'the disposable reserve made room');
  assert.ok(store.has('ws_read'), 'the record of read articles stays while the reserve is enough');
  vm.runInContext('lsSet("ws_liked", "' + 'B'.repeat(990) + '")', c);
  assert.equal(store.has('ws_read'), false, 'a save comes before the record of read articles');
  vm.runInContext('lsSet("ws_read", "' + 'r'.repeat(500) + '")', c);
  assert.ok(store.get('ws_liked').length > 900, 'writing that record never evicts a save');
  store.set('ws_feed_reserves', 'y');
  vm.runInContext('lsSet("ws_feed_reserves", "' + 'z'.repeat(2000) + '")', c);
  assert.ok(store.has('ws_liked'), 'writing the reserve never evicts anything else');
});

test('a stored depth outside 1 to 5 falls back to Balanced', () => {
  for (const [stored, expected] of [[9, 3], ['2', 3], [0, 3], [5, 5], [1, 1]]) {
    const values = {ws_settings: {depth: stored}};
    const c = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],
      lsGet: k => values[k] ?? null, lsSet() {}, liked: new Map(), updateBadge() {}, IDB: {getAll: async () => []},
      TOPIC_MAP: {}, curTopics: new Set(), syncTopicUI() {}, LANGS: [{c: 'en'}], window: {location: {search: ''}}, applyLangUI() {},
      READING_TEXT_SIZES: ['standard','large','larger'], applyReadingPreferences() {}, localStorage: {}, applyTheme() {}, syncAllToggles() {}, curLang: 'en', URLSearchParams, saveTopics() {}, saveSettings() {},
    });
    vm.runInContext(slice(app, 'const HELP_MODES', '\n') + slice(app, '// Page IDs repeat across editions', 'function saveHistory('), c);
    vm.runInContext('loadPersistedState()', c);
    assert.equal(c.depthLevel, expected, String(stored));
  }
});

test('article text keeps its own direction inside right-to-left interfaces', () => {
  assert.doesNotMatch(css, /\.rtl-ui \.panel>\.art-(title|body)/, 'no rule forces article text to right-to-left');
  assert.match(css, /\.rtl-ui \.art-title, \.rtl-ui \.art-body \{\s*text-align: start;/);
  assert.match(app, /<h2 class="art-title" dir="auto">/);
  assert.match(app, /<p class="art-body" dir="auto">/);
  for (const cls of ['hi-ttl', 'li-ttl', 'li-body']) assert.match(app, new RegExp(`class="${cls}" dir="auto"`), cls);
  assert.match(html, /id="mapTitle" dir="auto"/);
});

test('collection tabs count only articles that are still saved', () => {
  const tabs = {innerHTML: ''};
  const c = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],
    document: {getElementById: () => tabs}, activeCollection: null, liked: new Map([['w1', {}], ['w2', {}]]),
    collections: [{name: 'Sea life', ids: ['w1', 'w2', 'w3']}], esc: s => String(s),
  });
  vm.runInContext(slice(app, 'function renderCollTabs(', 'function createCollection('), c);
  vm.runInContext('renderCollTabs()', c);
  assert.match(tabs.innerHTML, /Sea life \(2\)/);
});

test('creating a collection that already exists explains why nothing happened', () => {
  const toasts = [];
  const c = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],collections: [{name: 'Sea life', ids: []}], toast: m => toasts.push(m), saveCollections() {}, renderLikedList() {}, refreshSavedState() {}});
  vm.runInContext(slice(app, 'function createCollection(', 'function addToCollection('), c);
  vm.runInContext('createCollection("  sea LIFE ")', c);
  assert.equal(c.collections.length, 1);
  assert.deepEqual(toasts, ['A collection with this name already exists']);
  vm.runInContext('createCollection("Mountains")', c);
  assert.equal(c.collections.length, 2);
});

test('external article pages open without access back to WikiScroll', () => {
  const opens = [...app.matchAll(/window\.open\(([^)]*)\)/g)].map(m => m[1]);
  assert.ok(opens.length >= 4);
  for (const args of opens) assert.match(args, /'_blank',\s*'noopener'/, args);
});

test('only the card on screen is in the keyboard Tab order', () => {
  const control = () => ({tabIndex: 0, removed: false, matches: () => false, removeAttribute(name) { if (name === 'tabindex') { this.removed = true; this.tabIndex = 0; } }});
  const cards = [0, 1, 2].map(() => { const controls = [control(), control(), control()]; return {controls, querySelectorAll: () => controls}; });
  const feed = {querySelectorAll: () => cards};
  const c = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],document: {getElementById: () => feed}, getCurrentFeedCard: () => cards[1]});
  vm.runInContext(slice(atlas, 'function syncCardFocus(', '\n{'), c);
  vm.runInContext('syncCardFocus()', c);
  assert.ok(cards[1].controls.every(x => x.removed));
  assert.ok([cards[0], cards[2]].every(card => card.controls.every(x => x.tabIndex === -1)));
});

test('menu buttons announce whether their panel is open', () => {
  for (const [button, panel] of [['langBtn', 'langDd'], ['burgerBtn', 'burgerMenu'], ['settingsBtn', 'settingsPanel'], ['likesBtn', 'lp'], ['topicsBtn', 'topicSheet']])
    assert.ok(atlas.includes(`['${button}','${panel}']`), button);
  assert.match(atlas, /setAttribute\('aria-expanded'/);
  assert.match(html, /id="feed" role="main"/, 'the feed is the page\'s main landmark');
});

test('screen readers skip the Save and Skip labels that only show mid-swipe', () => {
  const labels = app.match(/<div class="swipe-ind[^>]*>/g);
  assert.equal(labels.length, 2);
  for (const label of labels) assert.match(label, /aria-hidden="true"/, label);
  assert.match(html, /id="swipePlate" aria-hidden="true"/);
});

test('the card library connection opens while the scripts download', () => {
  // The library is fetched without credentials, so only a crossorigin connection can serve it.
  const head = html.slice(0, html.indexOf('/lang.js'));
  assert.match(head, /<link rel="preconnect" href="https:\/\/cards\.wikiscroll\.com" crossorigin>/);
});

test('light theme secondary text and destructive actions meet 4.5:1 contrast', () => {
  const luminance = hex => { const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i + 1, i + 3), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const light = css.match(/body\.light, body\.light\.how \{([^}]*--muted:[^}]+)\}/)[1];
  const token = name => light.match(new RegExp(`--${name}: (#[0-9a-f]{6})`))[1];
  assert.ok(ratio(token('muted'), token('surface-alt')) >= 4.5);
  assert.ok(ratio(token('muted'), '#ffffff') >= 4.5);
  const red = css.match(/body\.light #likedList \.li-btn\[data-unlike\]\{border-color:(#[0-9a-f]{6});color:(#[0-9a-f]{6})\}/);
  assert.ok(red && ratio(red[2], '#ffffff') >= 4.5);
  assert.doesNotMatch(app, /id="deleteCollBtn" style=/, 'the delete button colour comes from the theme');
});

test('no rule names a web font that the site never loads', () => {
  assert.doesNotMatch(css, /Syne/);
  assert.doesNotMatch(css, /@font-face/);
});

test('an open drawer takes keyboard focus, keeps it out of the feed, and gives it back', () => {
  const observers = [], listeners = {};
  const el = (name, parent = null) => ({name, parent, isConnected: true, focus() { doc.activeElement = this; }, closest(sel) { return sel.includes('.hdr') && name.startsWith('header') ? this : sel === '[inert]' ? null : null; }});
  const drawer = name => {
    const d = {name, open: false, children: [], classList: {contains: c => c === 'open' && d.open}};
    d.contains = node => node === d || d.children.includes(node);
    d.querySelector = () => d.children[0];
    return d;
  };
  const settings = drawer('settings'), saved = drawer('saved'), map = Object.assign(drawer('map'), {id: 'mapOverlay'});
  const history = drawer('history'), ambient = Object.assign(drawer('ambient'), {id: 'ambientOverlay'});
  history.children.push(el('history-close')); ambient.children.push(el('ambient-close'));
  settings.children.push(el('settings-close')); saved.children.push(el('saved-close')); map.children.push(el('map-close'));
  const headerButton = el('header-settings'), feed = el('feed');
  const doc = {activeElement: headerButton, body: el('body'), querySelectorAll: () => [settings, saved, history, map, ambient], addEventListener: (type, fn) => { listeners[type] = fn; }};
  const c = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],document: doc, MutationObserver: class { constructor(fn) { observers.push(fn); } observe() {} }});
  vm.runInContext(slice(atlas, '// An open drawer receives keyboard focus', '// Menu buttons tell'), c);
  const notify = () => observers[0]();
  settings.open = true; notify();
  assert.equal(doc.activeElement.name, 'settings-close', 'focus moves into the drawer');
  listeners.focusin({target: feed});
  assert.equal(doc.activeElement.name, 'settings-close', 'focus cannot land on the feed behind the drawer');
  listeners.focusin({target: headerButton});
  assert.equal(doc.activeElement.name, 'settings-close', 'focus changes within the header are not fought');
  doc.activeElement = settings.children[0]; settings.open = false; saved.open = true; notify();
  assert.equal(doc.activeElement.name, 'saved-close', 'moving to another drawer moves focus with it');
  doc.activeElement = doc.body; saved.open = false; notify();
  assert.equal(doc.activeElement.name, 'header-settings', 'closing returns focus to the control that opened the first drawer');
  settings.open = true; notify(); doc.activeElement = feed; settings.open = false; notify();
  assert.equal(doc.activeElement.name, 'feed', 'a deliberate move to the feed (Escape) is kept');
  map.open = true; notify(); doc.activeElement = headerButton; listeners.focusin({target: headerButton});
  assert.equal(doc.activeElement.name, 'map-close', 'the map covers the header, so focus stays in the map');
  map.open = false; notify();
  for (const drawer of [saved, history]) {
    drawer.open = true; notify();
    ambient.open = true; notify();
    assert.equal(doc.activeElement, ambient.children[0], 'offline reading covers ' + drawer.name);
    doc.activeElement = drawer.children[0]; listeners.focusin({target: doc.activeElement});
    assert.equal(doc.activeElement, ambient.children[0], 'focus cannot escape into ' + drawer.name);
    ambient.open = false; notify();
    assert.equal(doc.activeElement, drawer.children[0], 'closing Ambient returns to ' + drawer.name);
    drawer.open = false; notify();
  }
  assert.match(atlas, /'#burgerMenu,#topicSheet,#lp,#hp,#settingsPanel,#mapOverlay,#ambientOverlay'/);
  assert.match(slice(app, 'function closeMap() {', "document.getElementById('mapClose')"), /getElementById\('feed'\)\.focus\(\)/, 'closing the map leaves the arrow keys on the feed');
});

test('a shared Wikivoyage guide opens in Wikivoyage mode without loading the feed twice', () => {
  let resets = 0;
  const node = () => ({className: '', classList: {toggle() {}, remove() {}}});
  const els = {};
  const c = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],
    curMode: 'wiki', curLang: 'en', VOYAGE_LANGS: new Set(['en']), VOYAGE_NOTE: '', toast() {}, closeTopicSheet() {}, syncLangOptions() {}, syncActivityDisplay() {},
    fillGeneration: 0, pausedFeedGeneration: -1, fillBudget: null, resetFeed() { resets++; c.fillGeneration++; }, requestAnimationFrame: f => (f(), 0), setTimeout: f => f(), document: {getElementById: id => (els[id] ||= node()), body: node()},
  });
  vm.runInContext(slice(app, 'function setMode(', "document.getElementById('wBtn').addEventListener"), c);
  vm.runInContext("setMode('how', false)", c);
  assert.equal(c.curMode, 'how'); assert.equal(els.hBtn.className, 'tbtn hon on'); assert.equal(resets, 0);
  vm.runInContext("setMode('wiki')", c);
  assert.equal(resets, 1, 'a normal mode change still reloads the feed');
  assert.match(app, /if \(\/\^v\[1-9\]\\d\{0,11\}\$\/\.test\(new URLSearchParams\(location\.search\)\.get\('a'\) \|\| ''\)\) setMode\('how', false\);/);
});

test('a deleted collection can be restored for a few seconds, from inside the Saved panel', () => {
  const timers = [];
  const c = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],
    collections: [{name: 'Sea life', ids: ['w1']}, {name: 'Mountains', ids: ['w2']}], activeCollection: 0, saveCollections() {},
    renderLikedList() {}, refreshSavedState() {}, freshCollectionIndex: i => i, document: {getElementById: () => ({focus() {}})},
    setTimeout: (fn, ms) => { timers.push({fn, ms}); return timers.length; }, clearTimeout() {},
  });
  vm.runInContext(slice(app, 'let deletedCollection', '// ── DEPTH ENGINE') + slice(app, 'function undoNotice(', '\n}') + '\n}', c);
  vm.runInContext('deleteCollection(0)', c);
  assert.deepEqual(c.collections.map(x => x.name), ['Mountains']);
  assert.match(vm.runInContext('undoNotice()', c), /role="status".*Collection deleted.*id="undoDeleteBtn">Undo</);
  assert.equal(timers[0].ms, 8000);
  vm.runInContext('undoDeleteCollection()', c);
  assert.deepEqual(c.collections.map(x => x.name), ['Sea life', 'Mountains'], 'restored in its old place');
  assert.equal(c.activeCollection, 0, 'and shown again');
  assert.equal(vm.runInContext('undoNotice()', c), '');
  // After the notice expires, the deletion is final.
  vm.runInContext('deleteCollection(1)', c); timers.at(-1).fn();
  vm.runInContext('undoDeleteCollection()', c);
  assert.deepEqual(c.collections.map(x => x.name), ['Sea life']);
  assert.match(app, /if \(btn\.id === 'undoDeleteBtn'\) undoDeleteCollection\(\);/);
});

test('Remove inside a collection takes the article out of that collection only', () => {
  const c = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],collections: [{name: 'Sea life', ids: ['w1', 'w2']}], saveCollections() {}, renderLikedList() {}, freshCollectionIndex: i => i, setTimeout, clearTimeout, document: {}});
  vm.runInContext(slice(app, 'let deletedCollection', '// ── DEPTH ENGINE'), c);
  vm.runInContext('removeFromCollection(0, "w1")', c);
  assert.deepEqual(c.collections[0].ids, ['w2']);
  // The list renders a collection-only Remove inside a collection, and unsaves in "All".
  assert.match(app, /activeCollection !== null \? `data-uncollect="\$\{esc\(a\.id\)\}" aria-label="Remove from this collection"/);
  assert.match(app, /else if \(btn\.dataset\.uncollect\) removeFromCollection\(activeCollection, btn\.dataset\.uncollect\);/);
});

test('History finds the offline copy by edition and page ID even if an import used a different URL', () => {
  const handler = slice(app, "document.getElementById('historyList').addEventListener('click', ev => {", '\n});');
  const url = 'https://es.wikipedia.org/wiki/Historia';
  const run = (online, saved = true) => {
    const calls = [];
    const liked = new Map([['w1', {id: 'w1', url: 'https://en.wikipedia.org/?curid=1'}]]);
    if (saved) liked.set('es:w1', {id: 'es:w1', url: 'https://es.wikipedia.org/?curid=1'});
    const row = {dataset: {url, key: 'es:w1'}};
    const list = {addEventListener: (_, fn) => fn({target: {closest: () => row}})};
    const c = vm.createContext({navigator: {onLine: online}, liked,
      openAmbient: card => calls.push('ambient ' + card.article.id), window: {open: url => calls.push('open ' + url)},
      document: {getElementById: () => list}});
    vm.runInContext(handler + '\n});', c);
    return calls;
  };
  assert.deepEqual(run(false), ['ambient es:w1']);
  assert.deepEqual(run(false, false), ['open ' + url], 'never open another edition with the same page ID');
  assert.deepEqual(run(true), ['open ' + url]);
  assert.ok(slice(app, 'function renderHistory(', 'const drawerListRest').includes('data-key="${esc(key)}"'));
});

test('the installable app describes its language and store categories', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(manifest.lang, 'en');
  assert.equal(manifest.dir, 'auto');
  assert.deepEqual(manifest.categories, ['education', 'books', 'travel']);
});

test('filtered travel sends the place as typed, skips empty pages and keeps the spelling suggestion', async () => {
  const features = read('features.js');
  const requests = [];
  const pages = [{articles: [], next: 30}, {articles: [], next: 60}, {articles: [{id: 'v1'}, {id: 'v2'}], next: null, suggestion: 'Japan'}];
  const c = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],
    workerCooldownUntil:0,fillBudget:null,supplyUnreachable:false,libraryTravel:{key:''},fetchLibraryTravel:async()=>null,feedSeen:new Set(),supplyControllers:new Set(),AbortController,Date,setTimeout:(fn,ms)=>ms===800?fn():1,clearTimeout(){},retryAfterMillis:()=>5000,
    fillGeneration: 1, travelFilters: {place: 'Japan, Tuscany', style: 'coast'}, travelOffset: 0, travelRetries: 0, travelExhausted: false, travelSuggestion: '',
    articles: [{id: 'v2'}], queue: [], voyageLang: () => 'en', URLSearchParams, AbortSignal: {timeout: () => undefined},
    fetch: async url => { requests.push(new URL(url, 'https://wikiscroll.com').searchParams); return {ok: true, json: async () => pages.shift()}; },
  });
  vm.runInContext(slice(features, 'async function fetchFilteredTravel(', '// When a travel filter runs out'), c);
  const result = await vm.runInContext('fetchFilteredTravel()', c);
  assert.deepEqual(result.map(a => a.id), ['v1'], 'already shown guides are skipped');
  assert.equal(requests[0].get('place'), 'Japan, Tuscany', 'commas reach the Worker');
  assert.deepEqual(requests.map(p => p.get('offset')), ['0', '30', '60'], 'empty pages are skipped at once');
  assert.equal(c.travelExhausted, true);
  assert.equal(c.travelSuggestion, 'Japan');
});

test('an incomplete travel page is asked for again before the search moves on or declares the end', async () => {
  const features = read('features.js');
  const requests = [];
  // Last page: two guides' text was late twice, then everything arrives.
  const pages = [{articles: [{id: 'v1'}], next: null, retry: 0}, {articles: [{id: 'v1'}], next: null, retry: 0}, {articles: [{id: 'v1'}, {id: 'v2'}, {id: 'v3'}], next: null}];
  const c = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],
    workerCooldownUntil:0,fillBudget:null,supplyUnreachable:false,libraryTravel:{key:''},fetchLibraryTravel:async()=>null,feedSeen:new Set(),supplyControllers:new Set(),AbortController,Date,setTimeout:(fn,ms)=>ms===800?fn():1,clearTimeout(){},retryAfterMillis:()=>5000,
    fillGeneration: 1, travelFilters: {place: 'Elba', style: ''}, travelOffset: 0, travelExhausted: false, travelSuggestion: '', travelRetries: 0,
    articles: [], queue: [], voyageLang: () => 'en', URLSearchParams, AbortSignal: {timeout: () => undefined},
    fetch: async url => { requests.push(new URL(url, 'https://wikiscroll.com').searchParams.get('offset')); return {ok: true, json: async () => pages.shift()}; },
  });
  vm.runInContext(slice(features, 'async function fetchFilteredTravel(', '// When a travel filter runs out'), c);
  assert.deepEqual((await vm.runInContext('fetchFilteredTravel()', c)).map(a => a.id), ['v1']);
  assert.equal(c.travelExhausted, false, 'an incomplete last page does not end the feed');
  assert.equal(c.travelOffset, 0, 'the same page is asked for again');
  c.articles.push({id: 'v1'});
  assert.deepEqual((await vm.runInContext('fetchFilteredTravel()', c)).map(a => a.id), ['v2', 'v3'], 'late guides arrive; shown ones are skipped');
  assert.deepEqual(requests, ['0', '0', '0']);
  assert.equal(c.travelExhausted, true, 'the end comes only after the page is complete');
  // A page that stays incomplete retains its cursor across bounded refills.
  const stuck = [1, 2, 3, 4, 5, 6].map(() => ({articles: [], next: 30, retry: 0}));
  const c2 = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],...c, travelOffset: 0, travelExhausted: false, travelRetries: 0, articles: [], fetch: async () => ({ok: true, json: async () => stuck.shift()})});
  vm.runInContext(slice(features, 'async function fetchFilteredTravel(', '// When a travel filter runs out'), c2);
  await vm.runInContext('fetchFilteredTravel()', c2);
  assert.equal(c2.travelOffset, 0, 'still retrying after three pages');
  await vm.runInContext('fetchFilteredTravel()', c2);
  assert.equal(c2.travelOffset, 0); assert.equal(c2.travelRetries, 6);
});

test('the end of a travel filter offers the closest next step first', () => {
  const features = read('features.js');
  const el = (tag = 'div') => {
    const node = {tag, children: [], dataset: {}, className: '', textContent: '', append(...items) { this.children.push(...items); }, set innerHTML(html) { this._html = html; this.children = []; }, get innerHTML() { return this._html; },
      querySelector(sel) { return (this._parts ||= {})[sel] ||= el(); }};
    return node;
  };
  const run = (filters, found, suggestion) => {
    const feed = el(), created = [];
    feed.querySelector = sel => sel === '.card[data-id]' ? (found ? {} : null) : null;
    feed.appendChild = card => { feed.card = card; };
    const c = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],uiIcon:name=>'<svg data-ui-icon="'+name+'"></svg>',travelFilters: filters, travelInvalid:false, travelSuggestion: suggestion, openTravelFilters() {}, document: {getElementById: () => feed, createElement: tag => { const n = el(tag); created.push(n); return n; }}});
    vm.runInContext(slice(features, 'const TRAVEL_STYLE_LABELS', 'function setTravelFilters('), c);
    vm.runInContext('showTravelEnd()', c);
    return {buttons: created.filter(n => n.tag === 'button').map(b => b.textContent), html: feed.card._html};
  };
  const end = run({place: 'Japan', style: 'coast'}, true, '');
  assert.deepEqual(end.buttons, ['Try any trip style', 'Explore all destinations', 'Change filters']);
  assert.match(end.html, /No more matching guides/);
  assert.deepEqual(run({place: 'Japn', style: ''}, false, 'Japan').buttons, ['Search for “Japan”', 'Explore all destinations', 'Change filters']);
  assert.match(run({place: 'Japn', style: ''}, false, 'Japan').html, /No matching guides/);
  assert.deepEqual(run({place: '', style: 'city'}, true, '').buttons, ['Explore all destinations', 'Change filters']);
  // The feed shows the end card rather than an error when a filter has no results.
  assert.match(app, /if \(!offline && isHow && travelExhausted && \(travelFilters\.place \|\| travelFilters\.style\)\) \{ showTravelEnd\(\); return; \}/);
});

test('the place field explains, behind an info button, that places can be separated with commas', () => {
  const features = read('features.js'),html=fs.readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
  assert.match(html, /class="travel-info" aria-expanded="false" aria-controls="travelHelp-0" aria-label="How place search works"/);
  assert.match(html, /separate them with commas: Japan, Tuscany/);
  assert.match(html, /<label for="travelPlace-0">Country or region<\/label>/);
  assert.match(features, /info\.setAttribute\('aria-expanded',String\(!help\.hidden\)\)/);
});

test('changing travel filters rebuilds the feed before Settings starts closing, so the close animation plays in full', () => {
  const features = read('features.js'), calls = [], frames = [];
  const c = vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],requestAnimationFrame: fn => frames.push(fn), closeAllPanels: () => calls.push('close panels'), closeBurger: () => calls.push('close menu')});
  vm.runInContext(slice(features, 'function changeFeedThenClose(', 'function installTravelFilters('), c);
  c.changeFeedThenClose(() => calls.push('reset feed'));
  assert.deepEqual(calls, ['reset feed'], 'the drawer is still open while the feed is rebuilt');
  frames.shift()(); assert.equal(calls.length, 1);
  frames.shift()(); assert.deepEqual(calls, ['reset feed', 'close panels', 'close menu']);
  assert.match(features, /travel-clear'\)\.onclick=\(\)=>\{[^\n]*changeFeedThenClose\(resetFeed\)/);
  assert.match(features, /form\.onsubmit=e=>\{[^\n]*changeFeedThenClose\(/);
});

test('search snippets start from the page description, not the About dialog', () => {
  const html = read('index.html');
  const description = html.match(/<meta name="description" content="([^"]+)">/)[1];
  assert.ok(html.includes(`<noscript>\n<div style="max-width:700px;margin:60px auto;padding:20px;font-family:sans-serif;color:#333;line-height:1.8;">\n  <h1>WikiScroll: Turn doomscrolling into discovery</h1>\n  <p>${description}</p>`), 'the fallback text opens with the description');
  assert.match(html, /<dialog class="privacy-dialog" id="aboutDialog" aria-labelledby="aboutTitle" data-nosnippet>/, 'About has its own page to be quoted from');
});

test('travel skips previously seen guides after their DOM cards have been pruned',async()=>{
 const features=read('features.js'),pages=[{articles:[{id:'v1'}],next:30},{articles:[{id:'v2'}],next:null}],requests=[];
 const c=vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],workerCooldownUntil:0,fillBudget:null,supplyUnreachable:false,libraryTravel:{key:''},fetchLibraryTravel:async()=>null,feedSeen:new Set(['v1']),supplyControllers:new Set(),AbortController,Date,setTimeout:()=>1,clearTimeout(){},fillGeneration:0,travelFilters:{place:'Japan'},travelOffset:0,travelExhausted:false,travelRetries:0,articles:[],queue:[],voyageLang:()=> 'en',URLSearchParams,fetch:async url=>{requests.push(url);return {ok:true,json:async()=>pages.shift()};}});
 vm.runInContext(slice(features,'async function fetchFilteredTravel(','// When a travel filter runs out'),c);
 assert.deepEqual((await c.fetchFilteredTravel()).map(a=>a.id),['v2']);assert.equal(requests.length,2);assert.equal(c.travelExhausted,true);
});

test('activating either source returns focus to the feed, including reselecting the current source',()=>{
 let resets=0,focused='hBtn';const elements={};
 const node=id=>elements[id]||=( {className:'',classList:{toggle(){},remove(){}},focus(options){assert.equal(options.preventScroll,true);focused=id;},addEventListener(type,callback){this[type]=callback;}} );
 const c=vm.createContext({curMode:'wiki',curLang:'en',VOYAGE_LANGS:new Set(['en']),VOYAGE_NOTE:'',toast(){},closeTopicSheet(){},syncLangOptions(){},syncActivityDisplay(){},fillGeneration:0,pausedFeedGeneration:-1,fillBudget:null,resetFeed(){resets++;c.fillGeneration++;},requestAnimationFrame:f=>(f(),0),setTimeout:f=>f(),document:{getElementById:node,body:node('body')}});
 vm.runInContext(slice(app,'function setMode(','// ── BURGER'),c);
 c.setMode('how',false);assert.equal(focused,'hBtn');assert.equal(resets,0,'startup source restoration does not steal focus or load twice');
 node('wBtn').click();assert.equal(focused,'feed');assert.equal(c.curMode,'wiki');assert.equal(resets,1);
 focused='hBtn';node('hBtn').click();assert.equal(focused,'feed');assert.equal(c.curMode,'how');assert.equal(resets,2);
 focused='hBtn';node('hBtn').click();assert.equal(focused,'feed');assert.equal(resets,2,'reselecting the source restores navigation without fetching again');
});

test('a failed travel search falls back to the card library and stays there for this filter', async () => {
 const features=read('features.js');let live=0,stand=0;
 const c=vm.createContext({HELP_TYPE_IDS,helpTypes:[...HELP_TYPE_IDS],workerCooldownUntil:0,fillBudget:null,supplyUnreachable:false,libraryTravel:{key:''},feedSeen:new Set(),supplyControllers:new Set(),AbortController,Date,setTimeout:()=>1,clearTimeout(){},fillGeneration:0,travelFilters:{place:'Japan'},travelOffset:0,travelExhausted:false,travelRetries:0,articles:[],queue:[],voyageLang:()=>'en',URLSearchParams,workerSourceKey:()=>'how|en',noteWorkerCooldown:async()=>{},
  fetchLibraryTravel:async()=>{stand++;c.libraryTravel.key='k';return [{id:'v9'}];},
  fetch:async()=>{live++;return {ok:false,status:503};}});
 vm.runInContext(slice(features,'// A trip style is answered by the card library','// When a travel filter runs out'),c);
 assert.deepEqual((await c.fetchFilteredTravel()).map(a=>a.id),['v9']);
 await c.fetchFilteredTravel();
 assert.equal(live,1,'the live search is not asked again for this filter');assert.equal(stand,2);
});

test('every interface language reads its own card library', () => {
 const langs = [...app.slice(app.indexOf('const LANGS = ['), app.indexOf('];', app.indexOf('const LANGS = ['))).matchAll(/c:'([a-z]+)'/g)].map(m => m[1]);
 const library = app.match(/const LIBRARY_LANGS=new Set\((\[[^\]]+\])\)/)[1];
 assert.deepEqual(JSON.parse(library.replace(/'/g, '"')).sort(), langs.sort());
});

test('the first card\'s library manifest is requested while the page loads, and used once', async () => {
  let asked;
  const window = {fetch: true};
  const c = vm.createContext({window, navigator: {onLine: true}, location: {search: '?lang=pl'}, localStorage: {getItem: () => null}, URLSearchParams,
    document: {documentElement: {classList: {add() {}, remove() {}}}, head: {append() {}}, createElement: () => ({})}, setTimeout,
    fetch: url => { asked = url; return Promise.resolve({ok: true, json: () => ({v: 1, build: 'b', base: 'b/', sets: {}})}); }});
  vm.runInContext(read('lang.js'), c);
  assert.equal(asked, 'https://cards.wikiscroll.com/v1/pl/current.json');
  assert.equal(window.WSLibraryPrefetch.lang, 'pl');
  let fetches = 0;
  const app2 = vm.createContext({window, setTimeout, LIBRARY_ROOT: 'https://cards.wikiscroll.com/v1/', libraryJSON: () => { fetches++; return Promise.resolve(null); }});
  vm.runInContext(slice(app, 'function libraryManifest(', '\n// Each family'), app2);
  const library = {lang: 'pl', manifest: null, loadedAt: 0, task: null, failedUntil: 0, drawn: new Map()};
  assert.equal((await app2.libraryManifest(library)).build, 'b');
  assert.equal(fetches, 0, 'the early answer is reused');
  assert.equal(window.WSLibraryPrefetch, null);
});

test('the gesture hint sits in a landmark', () => {
  assert.match(html, /<aside class="coach" id="coach"/);
});

test('hashed stylesheets are cached for a year', () => {
  assert.match(read('_headers'), /\/_astro\/\*\n  Cache-Control: public, max-age=31536000, immutable/);
});

test('the hold that opens Ambient Mode cannot select its text; the next hold can', () => {
  const handlers = {}, timers = new Map(), classes = new Set();
  let timer = 0, cleared = 0;
  const overlay = {classList: {add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c)}};
  const c = vm.createContext({
    window: {getSelection: () => ({removeAllRanges() { cleared++; }})}, openAmbient: () => classes.add('open'),
    document: {getElementById: () => overlay, addEventListener: (type, fn) => { handlers[type] = fn; }},
    setTimeout: fn => { timers.set(++timer, fn); return timer; }, clearTimeout: id => timers.delete(id),
  });
  vm.runInContext(slice(app, 'let ambientPressTimer', '// ── SWIPE GESTURES'), c);
  const lapse = () => { for (const [id, fn] of timers) { timers.delete(id); fn(); } };
  const hold = () => vm.runInContext('openAmbientByPress({})', c);
  hold();
  assert.ok(classes.has('open') && classes.has('pressing'));
  assert.equal(cleared, 1, 'whatever the phone had already selected is let go');
  handlers.touchend({touches: [{}]}); lapse();
  assert.ok(classes.has('pressing'), 'another finger lifting changes nothing');
  handlers.touchend({touches: []});
  assert.ok(classes.has('pressing'), 'the phone may still be finishing its long press');
  lapse();
  assert.ok(!classes.has('pressing'), 'selectable once the finger is up');
  hold();
  handlers.pointerdown({isPrimary: false});
  assert.ok(classes.has('pressing'), 'a second finger is still the same hold');
  handlers.pointerdown({isPrimary: true});
  assert.ok(!classes.has('pressing'), 'a new touch counts even if the lift was never reported');
  assert.match(css, /\.ambient-overlay\.pressing \{\s*-webkit-user-select: none;\s*user-select: none;/);
});
