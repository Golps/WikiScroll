import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const features = fs.readFileSync(new URL('../public/features.js', import.meta.url), 'utf8');
const section = (source, from, to) => {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `Missing source section: ${from}`);
  return source.slice(start, end);
};
const copy = value => JSON.parse(JSON.stringify(value));
const error = 'Could not save collection changes. Device storage is full or unavailable. Try again.';
const article = {id: 'w12', lang: 'en', title: 'Example', body: 'Verified example', img: ''};

function harness(initial = [{name: 'First', ids: ['w1']}]) {
  const stored = new Map([
    ['ws_collections', JSON.stringify(initial)],
    ['ws_liked', JSON.stringify([{id: 'w1', title: 'Already saved'}])],
    ['ws_feed_reserves', 'cache'],
  ]);
  const messages = [], writes = [], removed = [], offline = [], nodes = new Map();
  let reject = () => false, renders = 0, badges = 0;
  const node = () => ({value: '', listeners: {}, children: [], hidden: false, style: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    append(child) { this.children.push(child); },
    replaceChildren(...children) { this.children = children; },
    querySelector(selector) { return this.nodes[selector] ||= node(); }, nodes: {},
    setCustomValidity() {}, reportValidity() {}, focus() {}, remove() {},
    showModal() { this.open = true; }, close() { this.open = false; this.closed = (this.closed || 0) + 1; },
  });
  const dialog = node();
  const context = vm.createContext({
    localStorage: {
      getItem: key => stored.get(key) ?? null,
      setItem: (key, value) => { writes.push(key); if (reject(key, value)) throw Error('QuotaExceededError'); stored.set(key, value); },
      removeItem: key => { removed.push(key); stored.delete(key); },
    },
    collections: copy(initial), liked: new Map([['w1', {id: 'w1', title: 'Already saved'}]]), activeCollection: 0,
    articles: [], atlasIcon: {bookmark: ''},
    toast: message => messages.push(message), renderLikedList: () => renders++, updateBadge: () => badges++,
    setTimeout: () => 1, clearTimeout() {}, IDB: {put: value => offline.push(copy(value))},
    cloneUiTemplate: () => dialog, window: {},
    document: {activeElement: null, body: node(), createElement: node,
      querySelector: () => dialog.open ? dialog.querySelector('.collection-save-error') : null,
      getElementById: id => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); }},
  });
  const run = code => vm.runInContext(code, context);
  run(section(app, 'function lsGet(', '// Page IDs repeat'));
  run(section(app, '// Page IDs repeat', 'function loadPersistedState('));
  run(section(app, '// Saves, collections and history are shared', 'function saveLiked('));
  run(section(app, 'function saveLiked(', '\n'));
  run(section(app, 'function saveCollections(', '\n'));
  run(section(app, 'function clearRemoval(', 'function showLike('));
  run(section(app, 'function collectionSaveFailed(', '// ── DEPTH ENGINE'));
  run(section(features, 'function saveImportedCollection(', 'const importCode='));
  return {context, run, stored, messages, writes, removed, offline, nodes, dialog,
    read: key => JSON.parse(stored.get(key)), fail: fn => { reject = fn; },
    get renders() { return renders; }, get badges() { return badges; },
  };
}

function unchanged(h, action) {
  const before = copy(h.context.collections), stored = h.stored.get('ws_collections');
  h.fail(key => key === 'ws_collections');
  h.run(action);
  assert.deepEqual(copy(h.context.collections), before);
  assert.equal(h.stored.get('ws_collections'), stored);
  assert.deepEqual(h.messages, [error]);
  assert.equal(h.renders, 0);
}

test('storage reports success only after a write, recovering cache space once', () => {
  const h = harness();
  let attempts = 0;
  h.fail(key => key === 'ws_collections' && ++attempts === 1);
  assert.equal(h.run('saveCollections()'), true);
  assert.equal(attempts, 2);
  assert.deepEqual(h.removed, ['ws_feed_reserves']);
  h.fail(() => true);
  assert.equal(h.run('saveCollections()'), false);
  const removed = h.removed.length;
  assert.equal(h.run('lsSet("ws_feed_reserves", [])'), false);
  assert.equal(h.removed.length, removed, 'cache writes do not discard themselves to retry');
});

test('failed creation leaves no phantom collection; retry persists all initial members once', () => {
  const h = harness();
  unchanged(h, 'createCollection("Trip", ["w12"])');
  h.fail(() => false);
  assert.equal(h.run('createCollection("Trip", ["w12"])'), true);
  assert.deepEqual(h.read('ws_collections'), [{name: 'First', ids: ['w1']}, {name: 'Trip', ids: ['w12']}]);
  assert.deepEqual(copy(h.context.collections), h.read('ws_collections'));
  assert.equal(h.run('createCollection("trip")'), false);
  assert.equal(h.context.collections.length, 2);
});

test('failed add leaves existing membership unchanged, and retry adds only once', () => {
  const h = harness();
  unchanged(h, 'addToCollection(0, "w12")');
  h.fail(() => false);
  assert.equal(h.run('addToCollection(0, "w12")'), true);
  const writes = h.writes.length;
  assert.equal(h.run('addToCollection(0, "w12")'), true);
  assert.equal(h.writes.length, writes);
  assert.deepEqual(h.read('ws_collections')[0].ids, ['w1', 'w12']);
});

test('failed remove does not hide an article from the collection', () => {
  const h = harness();
  unchanged(h, 'removeFromCollection(0, "w1")');
  h.fail(() => false);
  h.run('removeFromCollection(0, "w1")');
  assert.deepEqual(h.read('ws_collections')[0].ids, []);
  assert.equal(h.context.liked.has('w1'), true, 'removing membership never unsaves the article');
});

test('failed delete preserves the collection, active tab and undo state', () => {
  const h = harness();
  unchanged(h, 'deleteCollection(0)');
  assert.equal(h.context.activeCollection, 0);
  assert.equal(h.run('deletedCollection'), null);
});

test('failed undo remains retryable and only restores a collection after storage succeeds', () => {
  const h = harness();
  h.run('deleteCollection(0)');
  assert.deepEqual(h.read('ws_collections'), []);
  h.fail(key => key === 'ws_collections');
  h.run('undoDeleteCollection()');
  assert.deepEqual(copy(h.context.collections), []);
  assert.deepEqual(h.read('ws_collections'), []);
  assert.equal(h.run('deletedCollection.col.name'), 'First');
  assert.deepEqual(h.messages, [error]);
  h.fail(() => false);
  h.run('undoDeleteCollection()');
  assert.deepEqual(h.read('ws_collections'), [{name: 'First', ids: ['w1']}]);
  assert.equal(h.run('deletedCollection'), null);
});

test('new-collection button and Enter retain the typed name on failure', () => {
  for (const event of ['click', 'keydown']) {
    const h = harness();
    h.run(section(app, "document.getElementById('collNewBtn').addEventListener", '// ── SHARE'));
    const input = h.nodes.get('collNewInput'); input.value = 'Trip';
    const submit = event === 'click' ? h.nodes.get('collNewBtn').listeners.click : () => input.listeners.keydown({key: 'Enter', target: input});
    h.fail(key => key === 'ws_collections'); submit();
    assert.equal(input.value, 'Trip');
    assert.deepEqual(h.messages, [error]);
    h.fail(() => false); submit();
    assert.equal(input.value, '');
    assert.equal(h.read('ws_collections')[1].name, 'Trip');
  }
});

test('chooser keeps new name and dialog open after failure, then closes after durable retry', () => {
  const h = harness();
  h.run(app.slice(app.indexOf('function openCollectionChooser(')));
  h.run('openCollectionChooser("w1")');
  const input = h.dialog.querySelector('input'), form = h.dialog.querySelector('form');
  input.value = 'Trip'; h.fail(key => key === 'ws_collections');
  form.onsubmit({preventDefault() {}});
  assert.equal(h.dialog.open, true); assert.equal(input.value, 'Trip');
  assert.equal(h.dialog.querySelector('.collection-save-error').textContent, error);
  assert.deepEqual(h.messages, [], 'modal failures do not use an inert body toast');
  assert.equal(h.context.collections.length, 1);
  h.fail(() => false); form.onsubmit({preventDefault() {}});
  assert.equal(h.dialog.open, false);
  assert.deepEqual(h.read('ws_collections')[1], {name: 'Trip', ids: ['w1']});
});

test('chooser existing-collection button stays open if persistence fails', () => {
  const h = harness([{name: 'First', ids: []}]);
  h.run(app.slice(app.indexOf('function openCollectionChooser(')));
  h.run('openCollectionChooser("w1")');
  const button = h.dialog.querySelector('.collection-options').children[0];
  h.fail(key => key === 'ws_collections'); button.onclick();
  assert.equal(h.dialog.open, true);
  assert.equal(h.dialog.querySelector('.collection-save-error').textContent, error);
  assert.deepEqual(h.messages, []);
  h.fail(() => false); button.onclick();
  assert.equal(h.dialog.open, false); assert.deepEqual(h.read('ws_collections')[0].ids, ['w1']);
});

test('the chooser adds to the collection picked, even after another tab deletes one', () => {
  const lists = [{name: 'X', ids: []}, {name: 'Y', ids: []}, {name: 'Z', ids: []}];
  for (const pick of ['Y', 'X']) {
    const h = harness(lists);
    h.run('SHARED_KEYS.forEach(rememberShared)');
    for (const panel of ['lp', 'hp']) h.nodes.set(panel, {classList: {contains: () => false}});
    h.run(app.slice(app.indexOf('function openCollectionChooser(')));
    h.run('openCollectionChooser("w1")');
    const options = h.dialog.querySelector('.collection-options');
    const button = options.children[lists.findIndex(list => list.name === pick)];
    // Another tab deletes X while this chooser is open, and this tab hears of it.
    h.stored.set('ws_collections', JSON.stringify(lists.slice(1)));
    h.run('refreshSavedState()');
    button.onclick();
    if (pick === 'Y') {
      assert.equal(h.dialog.open, false);
      assert.deepEqual(h.read('ws_collections'), [{name: 'Y', ids: ['w1']}, {name: 'Z', ids: []}]);
    } else {
      assert.equal(h.dialog.open, true, 'a deleted collection adds nowhere');
      assert.deepEqual(options.children.map(choice => choice.textContent), ['Y · Add here', 'Z · Add here']);
      assert.deepEqual(h.read('ws_collections'), lists.slice(1));
    }
  }
});

test('import fails without mutation or success when the article snapshot cannot be stored', () => {
  const h = harness(); h.context.data = {name: 'Shared', items: [article]};
  h.fail(key => key === 'ws_liked');
  assert.equal(h.run('saveImportedCollection(data)'), false);
  assert.deepEqual([...h.context.liked.keys()], ['w1']);
  assert.equal(h.context.collections.length, 1); assert.equal(h.offline.length, 0);
  assert.deepEqual(h.messages, [error]); assert.equal(h.renders, 0);
  assert.deepEqual(h.read('ws_liked'), [{id: 'w1', title: 'Already saved'}]);
});

function mountCard(h, lang = 'en') {
  h.context.articles.push({id: article.id, url: `https://${lang}.wikipedia.org/wiki/Example`});
  const button = {className: 'act', innerHTML: '<span>Save</span>'};
  button.classList = {contains: name => button.className.split(' ').includes(name)};
  h.nodes.set('lb-' + article.id, button);
  return button;
}

test('import rolls back article storage if collection write fails, then retries without duplicates', () => {
  const h = harness(); h.context.data = {name: 'Shared', items: [article]};
  const button = mountCard(h);
  h.stored.set('ws_unliked:w12', 'true');
  h.fail(key => key === 'ws_collections');
  assert.equal(h.run('saveImportedCollection(data)'), false);
  assert.equal(button.innerHTML, '<span>Save</span>');
  assert.ok(h.stored.has('ws_unliked:w12'));
  assert.deepEqual(h.read('ws_liked'), [{id: 'w1', title: 'Already saved'}]);
  assert.deepEqual([...h.context.liked.keys()], ['w1']);
  assert.equal(h.context.collections.length, 1); assert.equal(h.offline.length, 0);
  assert.deepEqual(h.messages, [error]);
  h.fail(() => false);
  assert.equal(h.run('saveImportedCollection(data)'), true);
  assert.equal(button.innerHTML, '<span>Saved</span>');
  assert.ok(button.classList.contains('liked'));
  assert.equal(h.stored.has('ws_unliked:w12'), false);
  assert.deepEqual(h.read('ws_collections')[1], {name: 'Shared', ids: ['w12']});
  assert.deepEqual(h.read('ws_liked').map(a => a.id), ['w1', 'w12']);
  assert.equal(h.offline.length, 1); assert.equal(h.context.activeCollection, 1);
  assert.deepEqual(h.messages, [error, 'Collection saved']);
});

test('if rollback is also refused, imported articles remain visible but no collection success is claimed', () => {
  const h = harness(); h.context.data = {name: 'Shared', items: [article]};
  const button = mountCard(h);
  h.stored.set('ws_unliked:w12', 'true');
  h.fail((key, value) => key === 'ws_collections' || (key === 'ws_liked' && JSON.parse(value).length === 1));
  assert.equal(h.run('saveImportedCollection(data)'), false);
  assert.equal(button.innerHTML, '<span>Saved</span>');
  assert.equal(h.stored.has('ws_unliked:w12'), false);
  assert.deepEqual([...h.context.liked.keys()], ['w1', 'w12']);
  assert.deepEqual(h.read('ws_liked').map(a => a.id), ['w1', 'w12']);
  assert.equal(h.context.collections.length, 1); assert.deepEqual(h.messages, [error]);
  assert.equal(h.renders, 1); assert.equal(h.badges, 1); assert.equal(h.offline.length, 1);
  h.fail(() => false);
  assert.equal(h.run('saveImportedCollection(data)'), true);
  assert.deepEqual(h.read('ws_liked').map(a => a.id), ['w1', 'w12']);
  assert.deepEqual(h.read('ws_collections')[1], {name: 'Shared', ids: ['w12']});
  assert.equal(h.offline.length, 1, 'retained article already has its offline mirror');
  assert.deepEqual(h.messages, [error, 'Collection saved']);
});

test('a reimport clears only its own removal marker and leaves another edition’s card untouched', () => {
  const h = harness(), button = mountCard(h);
  h.stored.set('ws_unliked:w12', 'true');
  h.stored.set('ws_unliked:es:w12', 'true');
  h.context.data = {name: 'Shared', items: [{...article, lang: 'es'}]};
  assert.equal(h.run('saveImportedCollection(data)'), true);
  assert.equal(h.stored.has('ws_unliked:es:w12'), false);
  assert.ok(h.stored.has('ws_unliked:w12'));
  assert.equal(button.innerHTML, '<span>Save</span>');
  assert.equal(button.classList.contains('liked'), false);
});

test('successful import keeps language-specific keys, old saves, and unique collection names', () => {
  const h = harness(); h.context.data = {name: 'First', items: [article, {...article, lang: 'es'}, {...article, id: 'v15', lang: 'he'}]};
  assert.equal(h.run('saveImportedCollection(data)'), true);
  assert.deepEqual(h.read('ws_collections')[1], {name: 'First (copy)', ids: ['w12', 'es:w12', 'he:v15']});
  assert.deepEqual(h.read('ws_liked').map(a => a.id), ['w1', 'w12', 'es:w12', 'he:v15']);
  assert.equal(h.context.liked.get('he:v15').url, 'https://he.wikivoyage.org/?curid=15');
  assert.equal(h.context.liked.get('es:w12').url, 'https://es.wikipedia.org/?curid=12');
  assert.equal(h.offline.length, 3); assert.deepEqual(h.messages, ['Collection saved']);
});

test('import dialog closes only after saveImportedCollection reports success', () => {
  const handler = features.match(/save\.onclick=\(\)=>\{if\(saveImportedCollection\(data\)\)dlg\.close\(\);\};/);
  assert.ok(handler);
  for (const succeeds of [false, true]) {
    let closed = false;
    const context = vm.createContext({save: {}, data: {}, dlg: {close: () => { closed = true; }}, saveImportedCollection: () => succeeds});
    vm.runInContext(handler[0] + 'save.onclick()', context);
    assert.equal(closed, succeeds);
  }
});


test('both collection dialogs keep an alert region inside the modal for persistence errors', () => {
  const templates = fs.readFileSync(new URL('../src/components/collections/CollectionDialogs.astro', import.meta.url), 'utf8');
  const dialogs = [...templates.matchAll(/<dialog\b[^>]*>([\s\S]*?)<\/dialog>/g)];
  assert.equal(dialogs.length, 2);
  for (const [, content] of dialogs) assert.match(content, /<div class="collection-save-error" role="alert" aria-atomic="true"><\/div>/);
  const h = harness(); h.dialog.open = true;
  h.context.window.WSI18n = {translate: message => 'Translated: ' + message};
  assert.equal(h.run('collectionSaveFailed()'), false);
  assert.equal(h.dialog.querySelector('.collection-save-error').textContent, 'Translated: ' + error);
  assert.deepEqual(h.messages, []);
});

test('the storage failure explanation is translated in every supported non-English language', () => {
  const context = vm.createContext({window: {}});
  const directory = new URL('../public/translations/', import.meta.url);
  for (const file of fs.readdirSync(directory)) vm.runInContext(fs.readFileSync(new URL(file, directory), 'utf8'), context);
  const dictionaries = Object.entries(context.window.WS_TRANSLATIONS);
  assert.equal(dictionaries.length, 14);
  for (const [lang, dictionary] of dictionaries) assert.ok(dictionary[error] && dictionary[error] !== error, lang);
});

function savedDrawer() {
  const {run, context: c} = harness([]);
  const list = c.document.getElementById('likedList'), timers = [], opened = [];
  list.insertAdjacentHTML = (_, html) => { list.innerHTML += html; };
  Object.defineProperty(list, 'childElementCount', {get: () => list.innerHTML ? 1 : 0});
  c.document.getElementById('lp').classList = {contains: () => false};
  c.IDB.delete = () => true;
  c.liked.clear();
  Object.assign(c, {
    URL, navigator: {onLine: false}, esc: String, uiIcon: () => '', renderCollTabs() {}, renderCollectionShare() {},
    requestAnimationFrame: fn => fn(), setTimeout: fn => timers.push(fn), openAmbient: ({article}) => opened.push(article),
  });
  run(section(app, 'function toggleLike(', 'function updateBadge('));
  run(section(app, 'const drawerListRest =', '// ── COLLECTIONS'));
  run(section(app, 'let likedListKey =', "document.getElementById('collTabs').addEventListener"));
  return {c, list, timers, opened};
}

test('reopening Saved after replacing an imported copy shows and reads the current article offline', () => {
  const {c, list, opened} = savedDrawer();
  const spanish = {...article, lang: 'es'};
  assert.equal(c.saveImportedCollection({name: 'Trip', items: [spanish]}), true);
  const read = () => {
    const [, value] = list.innerHTML.match(/data-read="([^"]+)"/);
    list.listeners.click({target: {closest: () => ({dataset: {read: value}})}});
  };
  read();
  assert.equal(opened.pop().url, 'https://es.wikipedia.org/?curid=12');
  // The drawer is closed. The feed card has the same ID, title and image.
  const feed = {...spanish, src: 'wiki', body: 'New introduction', url: 'https://es.wikipedia.org/wiki/Example'};
  c.articles.push(feed);
  assert.equal(c.toggleLike(feed.id), true);
  assert.equal(c.toggleLike(feed.id), true);
  c.renderLikedList(true);
  read();
  assert.equal(opened.pop(), c.liked.get('es:w12'));
  assert.match(list.innerHTML, /New introduction/);
  assert.ok(list.innerHTML.includes(feed.url), 'Share also has the current URL');
  c.window.open = url => opened.push(url);
  c.navigator.onLine = true;
  read();
  assert.equal(opened.pop(), feed.url);
});

test('Saved only formats rows as their batch is inserted and reuses unchanged rows', () => {
  const {c, list, timers} = savedDrawer();
  c.activeCollection = null;
  let formatted = 0;
  for (let i = 0; i < 21; i++) {
    const id = 'w' + i;
    c.liked.set(id, {...article, id, url: 'https://en.wikipedia.org/?curid=' + i, get body() { formatted++; return id; }});
  }
  c.renderLikedList(true);
  assert.equal(formatted, 8);
  timers.shift()();
  assert.equal(formatted, 20);
  timers.shift()();
  assert.equal(formatted, 21);
  assert.equal(list.innerHTML.match(/data-read=/g).length, 21);
  c.renderLikedList(true);
  assert.equal(formatted, 21, 'reopening an unchanged list builds nothing');
});
