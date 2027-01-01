import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Two open copies of WikiScroll on one device (two tabs, or the installed app
// beside a browser tab) share localStorage. Each change must start from what
// is stored now, so neither copy writes over the other's saves or collections.
const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const section = (from, to) => {
  const start = app.indexOf(from), end = app.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `Missing source section: ${from}`);
  return app.slice(start, end);
};
const en = (id, title = id) => ({id, src: 'wiki', title, body: 'A body long enough to read.', url: `https://en.wikipedia.org/?curid=${id.slice(1)}`});

// One copy of the app over a shared store. Each copy has its own memory.
function copyOfApp(store, idb = new Map()) {
  const toasts = [], renders = {saved: 0, history: 0};
  const context = vm.createContext({
    localStorage: {
      getItem: key => store.get(key) ?? null,
      setItem: (key, value) => { store.set(key, value); },
      removeItem: key => { store.delete(key); },
    },
    IDB: {
      put: a => { idb.set(a.id, a); return true; },
      delete: id => { idb.delete(id); return true; },
      getAll: async () => [...idb.values()],
    },
    toast: message => toasts.push(message), updateBadge() {}, renderHistory: () => renders.history++,
    requestAnimationFrame: fn => fn(), setTimeout: () => 1, clearTimeout() {},
    atlasIcon: {bookmark: ''}, uiIcon: () => '', esc: s => String(s),
    document: {getElementById: id => id === 'lp' || id === 'hp' ? {classList: {contains: () => true}} : null},
  });
  vm.runInContext(`
    let liked = new Map(), collections = [], history = [], activeCollection = null, articles = [];
    let readingTextSize = 'standard', dimImages = false, showMature = false, showImageless = false, mixFacts = true, ambientEnabled = true,
      swipeEnabled = true, kbBarEnabled = true, helpMode = 'off', helpTypes = ['sources'], lightMode = false, depthLevel = 3,
      curLang = 'en', curTopics = new Set();
    const TOPIC_MAP = {science: {}, history: {}, food: {}, arts: {}};
    ${section('function lsGet(', '// Page IDs repeat')}
    ${section('// Page IDs repeat across editions', 'function loadPersistedState(')}
    ${section('// Saves, collections and history are shared by every open copy', 'function saveTopics(')}
    ${section('function saveTopics(', 'function saveHistory()')}
    ${section('function saveHistory()', '// ── INDEXEDDB')}
    ${section('function trackHistory(', 'function renderHistory(')}
    ${section('function collectionSaveFailed(', '// ── DEPTH ENGINE')}
    ${section('function toggleLike(', 'function updateBadge(')}
    function renderLikedList() {}
    // As loadPersistedState opens the page.
    SHARED_KEYS.forEach(rememberShared);
    liked = new Map((lsGet('ws_liked') || []).map(a => [a.id, a]));
    collections = lsGet('ws_collections') || [];
    history = lsGet('ws_history') || [];
  `, context);
  const run = code => vm.runInContext(code, context);
  return {context, run, toasts, renders};
}
const stored = (store, key) => JSON.parse(store.get(key));

test('a collection made in another open copy survives a change made here', () => {
  const store = new Map([['ws_collections', JSON.stringify([{name: 'Sea life', ids: []}])]]);
  const tab1 = copyOfApp(store), tab2 = copyOfApp(store);
  assert.equal(tab1.run('createCollection("Mountains")'), true);
  assert.equal(tab2.run('createCollection("Rivers")'), true);
  assert.deepEqual(stored(store, 'ws_collections').map(c => c.name), ['Sea life', 'Mountains', 'Rivers']);
  // The other copy shows it too, and still refuses a duplicate name.
  assert.equal(tab1.run('createCollection("rivers")'), false);
  assert.deepEqual(tab1.toasts.at(-1), 'A collection with this name already exists');
});

test('collection changes find their collection by name after another copy reordered the list', () => {
  const store = new Map([['ws_collections', JSON.stringify([{name: 'Sea life', ids: []}, {name: 'Mountains', ids: []}])]]);
  const tab1 = copyOfApp(store), tab2 = copyOfApp(store);
  tab2.run('deleteCollection(0)');
  // Tab 1 still shows the old list, where Mountains is at position 1.
  assert.equal(tab1.run('addToCollection(1, "w7")'), true);
  assert.deepEqual(stored(store, 'ws_collections'), [{name: 'Mountains', ids: ['w7']}]);
  tab1.run('removeFromCollection(0, "w7")');
  assert.deepEqual(stored(store, 'ws_collections'), [{name: 'Mountains', ids: []}]);
  // A collection that another copy deleted is not brought back or replaced.
  assert.equal(tab1.run('addToCollection(5, "w8")'), false);
  tab1.run('deleteCollection(3)');
  assert.deepEqual(stored(store, 'ws_collections'), [{name: 'Mountains', ids: []}]);
});

test('saves from another copy are kept, and its removals are not undone', async () => {
  const store = new Map([['ws_liked', JSON.stringify([en('w1')])]]);
  const tab1 = copyOfApp(store), tab2 = copyOfApp(store);
  tab2.run(`articles.push(${JSON.stringify(en('w2'))})`);
  assert.equal(await tab2.run('toggleLike("w2")'), true);
  assert.equal(await tab2.run('removeLike("w1")'), true);
  tab1.run(`articles.push(${JSON.stringify(en('w3'))})`);
  assert.equal(await tab1.run('toggleLike("w3")'), true);
  assert.deepEqual(stored(store, 'ws_liked').map(a => a.id), ['w2', 'w3']);
  assert.deepEqual(JSON.parse(tab1.run('JSON.stringify([...liked.keys()])')), ['w2', 'w3']);
  // The stored format is unchanged: an array of article copies keyed by id.
  assert.deepEqual(stored(store, 'ws_liked')[0], en('w2'));
});

test('a pending removal keeps saves and removals made in another tab before the storage event', async () => {
  const store = new Map([['ws_liked', JSON.stringify([en('w1'), en('w2')])]]);
  const tab1 = copyOfApp(store), tab2 = copyOfApp(store);
  const pending = Promise.withResolvers();
  tab1.context.IDB.delete = () => pending.promise;
  const removed = tab1.run('removeLike("w1")');
  assert.equal(await tab2.run('removeLike("w2")'), true);
  assert.equal(await tab2.run(`saveArticle(${JSON.stringify(en('w3'))})`), true);
  pending.resolve(true);
  assert.equal(await removed, true);
  assert.deepEqual(stored(store, 'ws_liked').map(a => a.id), ['w3']);
  assert.deepEqual(JSON.parse(tab1.run('JSON.stringify([...liked.keys()])')), ['w3']);
});

test('saving an article that another copy already saved stores it once', async () => {
  const store = new Map([['ws_liked', '[]']]);
  const tab1 = copyOfApp(store), tab2 = copyOfApp(store);
  for (const tab of [tab1, tab2]) tab.run(`articles.push(${JSON.stringify(en('w4'))})`);
  assert.equal(await tab2.run('toggleLike("w4")'), true);
  assert.equal(await tab1.run('saveArticle(articles[0])'), true);
  assert.deepEqual(stored(store, 'ws_liked').map(a => a.id), ['w4']);
});

test('a save kept only in IndexedDB survives another copy writing the list', () => {
  const store = new Map([['ws_liked', JSON.stringify([en('w1')])]]);
  const tab1 = copyOfApp(store), tab2 = copyOfApp(store);
  // Tab 1 could store w9 only in IndexedDB when its local copy was full.
  tab1.run(`liked.set('w9', ${JSON.stringify(en('w9'))})`);
  tab2.run(`articles.push(${JSON.stringify(en('w2'))})`);
  tab2.run('toggleLike("w2")');
  tab1.run('refreshSavedState()');
  assert.deepEqual(JSON.parse(tab1.run('JSON.stringify([...liked.keys()])')).sort(), ['w1', 'w2', 'w9']);
});

test('reading history from another copy is kept when this copy records a view', () => {
  const store = new Map([['ws_history', '[]']]);
  const tab1 = copyOfApp(store), tab2 = copyOfApp(store);
  tab2.run(`trackHistory(${JSON.stringify(en('w2'))})`);
  tab1.run(`trackHistory(${JSON.stringify(en('w1'))})`);
  assert.deepEqual(stored(store, 'ws_history').map(h => h.id), ['w1', 'w2']);
});

test('the page takes up changes from other copies when they happen or when it returns', () => {
  assert.match(app, /window\.addEventListener\('storage', ev => \{ if \(ev\.key === null \|\| SHARED_KEYS\.includes\(ev\.key\)\) refreshSavedState\(\); \}\);/);
  assert.match(app, /window\.addEventListener\('pageshow', ev => \{ if \(ev\.persisted\) refreshSavedState\(\); \}\);/);
  const store = new Map([['ws_collections', '[]']]);
  const tab1 = copyOfApp(store), tab2 = copyOfApp(store);
  tab2.run('createCollection("Rivers")');
  assert.equal(tab1.run('refreshSavedState()'), true);
  assert.deepEqual(JSON.parse(tab1.run('JSON.stringify(collections.map(c => c.name))')), ['Rivers']);
  assert.equal(tab1.run('refreshSavedState()'), false, 'nothing new the second time');
});

test('settings and topics changed in two open copies are both kept', () => {
  const store = new Map([
    ['ws_settings', JSON.stringify({lightMode: false, depth: 3, lang: 'en', swipe: true})],
    ['ws_topics', JSON.stringify(['science', 'arts'])],
  ]);
  const tab1 = copyOfApp(store), tab2 = copyOfApp(store);
  // As loadPersistedState opens the page.
  for (const tab of [tab1, tab2]) tab.run(`settingsBase = lsGet('ws_settings'); topicsBase = lsGet('ws_topics');
    curTopics = new Set(topicsBase); swipeEnabled = settingsBase.swipe; depthLevel = settingsBase.depth;`);
  tab1.run('lightMode = true; saveSettings()');
  tab2.run('depthLevel = 5; saveSettings()');
  tab1.run('swipeEnabled = false; saveSettings()');
  const settings = stored(store, 'ws_settings');
  assert.equal(settings.lightMode, true, 'the first tab\'s theme survives the second tab\'s change');
  assert.equal(settings.depth, 5, 'and the second tab\'s depth survives the first tab\'s next change');
  assert.equal(settings.swipe, false);
  tab1.run("curTopics.add('history'); saveTopics()");
  tab2.run("curTopics.delete('arts'); curTopics.add('food'); saveTopics()");
  tab1.run("curTopics.delete('science'); saveTopics()");
  assert.deepEqual(stored(store, 'ws_topics'), ['history', 'food']);
});

function settingsTab(store, search = '') {
  const c = vm.createContext({
    HELP_TYPE_IDS: ['sources'], HELP_MODES: ['off', 'tags', 'only'], READING_TEXT_SIZES: ['standard', 'large', 'larger'],
    lsGet: key => store[key] === undefined ? null : JSON.parse(store[key]), lsSet: (key, value) => { store[key] = JSON.stringify(value); return true; },
    liked: new Map(), updateBadge() {}, IDB: {getAll: async () => []}, TOPIC_MAP: {science: {}, history: {}}, curTopics: new Set(),
    syncTopicUI() {}, LANGS: [{c: 'en'}, {c: 'es'}], window: {location: {search}}, URLSearchParams, localStorage: {},
    location: {href: 'https://wikiscroll.com/' + search}, URL, DEPTH_LABELS: {}, toast() {},
    warmStarterPool() {}, loadToday() {}, syncActivityDisplay() {}, resetFeed() { c.resets++; }, resets: 0,
    applyLangUI() {}, applyTheme() {}, applyReadingPreferences() {}, syncAllToggles() {}, curLang: 'en',
  });
  vm.runInContext(section('// Page IDs repeat across editions', 'function saveHistory('), c);
  vm.runInContext(section('function setLang(c)', "document.getElementById('langBtn')"), c);
  vm.runInContext(section('function setDepth(', 'document.querySelectorAll('), c);
  vm.runInContext('loadPersistedState()', c);
  return code => vm.runInContext(code, c);
}

test("two tabs opened before any setting was stored keep each other's first changes", () => {
  const store = {};
  const tab1 = settingsTab(store), tab2 = settingsTab(store);
  tab1("lightMode = true; setLang('es')");
  tab2('setDepth(5)');
  const settings = JSON.parse(store.ws_settings);
  assert.equal(settings.lightMode, true);
  assert.equal(settings.lang, 'es', 'an unchanged default must not overwrite another tab');
  assert.equal(settings.depth, 5);
  tab1("curTopics.add('science'); saveTopics()");
  tab2("curTopics.add('history'); saveTopics()");
  assert.deepEqual(JSON.parse(store.ws_topics), ['science', 'history']);
});

test('an explicit language or depth choice in a stale tab is saved without resetting its feed', () => {
  const store = {ws_settings: JSON.stringify({lang: 'en', depth: 3})};
  const first = settingsTab(store), second = settingsTab(store);
  first("setLang('es'); setDepth(5)");
  second("setLang('en')");
  assert.equal(JSON.parse(store.ws_settings).lang, 'en');
  assert.equal(JSON.parse(store.ws_settings).depth, 5, 'keep the other change until explicitly edited');
  second('setDepth(3)');
  assert.equal(JSON.parse(store.ws_settings).depth, 3);
  assert.equal(second('resets'), 0);
});

test('a shared link applies its language for the visit and persists it on the next save', () => {
  const store = {ws_settings: JSON.stringify({lang: 'en', lightMode: true})};
  const linked = settingsTab(store, '?lang=es');
  assert.equal(linked('curLang'), 'es');
  assert.equal(JSON.parse(store.ws_settings).lang, 'en');
  linked('setDepth(4)');
  assert.equal(JSON.parse(store.ws_settings).lang, 'es');
  assert.equal(JSON.parse(store.ws_settings).lightMode, true);
});
