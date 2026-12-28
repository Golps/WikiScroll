import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const webmcp = fs.readFileSync(new URL('../public/webmcp.js', import.meta.url), 'utf8');
const part = (from,to) => source.slice(source.indexOf(from), source.indexOf(to,source.indexOf(from)));
const saveCode = part('const TRIP_STYLES=', 'let travelFilters =') + part('function lsGet(', '// ── HELPERS') + part('function toggleLike(', 'function updateBadge(');
const page = {id:'w8', src:'wiki', title:'Example', url:'https://en.wikipedia.org/wiki/Example'};

function device() {
  const local = new Map(), db = new Map(), writes = [];
  const settings = {local:true, idb:true};
  const localStorage = {
    getItem(key) { if (settings.blocked) throw Error('unavailable'); return local.get(key) ?? null; },
    setItem(key,value) { if (!settings.local || settings.blocked) throw Error('quota'); local.set(key,value); },
    removeItem(key) { if (settings.blocked) throw Error('unavailable'); local.delete(key); },
  };
  // No write is committed until the test finishes its transaction.
  const indexedDB = {open() {
    if (!settings.idb) throw Error('unavailable');
    const request = {result:{transaction() {
      const tx = {objectStore: () => ({
        getAll() {
          const read = {result:[...db.values()]};
          settings.afterRead?.();
          queueMicrotask(() => read.onsuccess());
          return read;
        },
        get(key) {
          const read = {result:db.get(key)};
          queueMicrotask(() => {
            const count = writes.length;
            read.onsuccess();
            if (writes.length === count) tx.oncomplete?.();
          });
          return read;
        },
        put(item) { writes.push(ok => { if (ok) db.set(item.id,item); ok ? tx.oncomplete?.() : tx.onabort?.(); }); },
        delete(key) { writes.push(ok => { if (ok) db.delete(key); ok ? tx.oncomplete?.() : tx.onabort?.(); }); },
      })};
      return tx;
    }}};
    queueMicrotask(() => request.onsuccess({target:request}));
    return request;
  }};
  async function open() {
    const messages = [], buttons = new Map(), tools = new Map();
    const context = vm.createContext({
      URL, URLSearchParams, AbortController, localStorage, indexedDB, window:{location:{search:''}},
      navigator:{modelContext:{registerTool: t => tools.set(t.name,t)}}, addEventListener(){},
      articles:[page], liked:new Map(), updateBadge(){}, renderLikedList(){}, atlasIcon:{bookmark:'*'},
      getCurrentFeedCard: () => ({dataset:{id:page.id}}), requestAnimationFrame: fn => fn(),
      toast: msg => messages.push(msg), HELP_MODES:['off'], HELP_TYPE_IDS:[],
      READING_TEXT_SIZES:['standard'], curLang:'en', applyLangUI(){}, applyTheme(){}, applyReadingPreferences(){}, syncAllToggles(){},
      document:{getElementById(id) {
        if (!buttons.has(id)) buttons.set(id,{innerHTML:'Save'});
        return buttons.get(id);
      }},
    });
    vm.runInContext(saveCode + '\nloadPersistedState();\n' + webmcp,context);
    await new Promise(resolve => setImmediate(resolve));
    return {context, messages, buttons, tools, saved:() => context.liked.has(page.id), toggle:() => context.toggleLike(page.id)};
  }
  async function finish(ok) {
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(writes.length, 'expected an IndexedDB transaction');
    writes.shift()(ok);
    await new Promise(resolve => setImmediate(resolve));
  }
  return {open,finish,settings,local,db};
}

test('when the primary store is full, only a committed offline copy confirms a save',async()=>{
  const d = device(); d.settings.local = false;
  const h = await d.open();
  const first = h.toggle();
  assert.equal(h.saved(),false);
  assert.equal(h.toggle(),first,'coalesce a repeated tap while the save is pending');
  await d.finish(false);
  assert.equal(await first,false);
  assert.equal(h.saved(),false);
  assert.match(h.messages[0],/Could not save/);
  const retry = h.toggle();
  await d.finish(true);
  assert.equal(await retry,true);
  assert.match(h.buttons.get('lb-w8').innerHTML,/Saved/);
  const reloaded = await d.open();
  assert.ok(reloaded.saved());
  const removal = reloaded.context.removeLike('w8');
  await d.finish(true);
  assert.equal(await removal,true);
  assert.equal((await d.open()).saved(),false);
});

test('a failed local deletion retains the article and allows a retry',async()=>{
  const d = device(), h = await d.open();
  h.toggle(); await d.finish(true);
  d.settings.local = false;
  const failed = h.context.removeLike('w8'); await d.finish(true);
  assert.equal(await failed,false);
  assert.ok(h.saved());
  assert.match(h.messages[0],/Could not save/);
  await d.finish(true); // restore the mirror
  d.settings.local = true;
  const retry = h.toggle(); await d.finish(true);
  assert.equal(await retry,true);
  assert.equal((await d.open()).saved(),false);
});

test('an unavailable IndexedDB mirror cannot undo a local deletion after reload',async()=>{
  const d = device(), h = await d.open();
  h.toggle(); await d.finish(true);
  const removal = h.toggle(); await d.finish(false);
  assert.equal(await removal,true);
  assert.ok(d.db.has('w8'));
  const next = await d.open();
  assert.equal(next.saved(),false);
  await d.finish(true); // retry removing the old mirror
  assert.equal(d.db.has('w8'),false);
  assert.equal(d.local.has('ws_unliked:w8'),false);
  assert.equal(await next.toggle(),true);
  await d.finish(true);
  assert.ok((await d.open()).saved(),'explicitly saving again still works');
});

test('removing a legacy save while IndexedDB is unavailable survives repeated reloads', async()=>{
  const d = device(), spanish = {...page, url:'https://es.wikipedia.org/wiki/Ejemplo'};
  d.local.set('ws_liked',JSON.stringify([spanish]));
  d.db.set('w8',spanish);
  d.settings.idb = false;
  const h = await d.open();
  assert.equal(await h.context.removeLike('es:w8'),true);
  d.settings.idb = true;
  assert.equal((await d.open()).context.liked.has('es:w8'),false);
  await d.finish(false);
  assert.ok(d.local.has('ws_unliked:es:w8'),'keep the marker if cleanup fails');
  await d.open();
  await d.finish(true);
  assert.equal(d.local.has('ws_unliked:es:w8'),false);
  assert.equal(d.db.has('w8'),false);
  assert.equal((await d.open()).context.liked.has('es:w8'),false);
});

test('a legacy Spanish removal never deletes a new English row with the same page ID', async()=>{
  const d = device();
  d.db.set('w8',{...page,url:'https://es.wikipedia.org/wiki/Ejemplo'});
  d.local.set('ws_unliked:es:w8','true');
  d.local.set('ws_liked',JSON.stringify([page]));
  d.local.set('ws_collections',JSON.stringify([{name:'English',ids:['w8']}]));
  d.settings.afterRead = () => { d.db.set('w8',page); };
  await d.open();
  assert.deepEqual(d.db.get('w8'),page);
  assert.deepEqual(JSON.parse(d.local.get('ws_collections'))[0].ids,['w8']);
  assert.equal(d.local.has('ws_unliked:es:w8'),false);
});

test('an interrupted migration keeps the removal marker until both copies are gone', async()=>{
  const d = device(), spanish = {...page,url:'https://es.wikipedia.org/wiki/Ejemplo'};
  d.db.set('w8',spanish);
  d.db.set('es:w8',{...spanish,id:'es:w8'});
  d.local.set('ws_unliked:es:w8','true');
  await d.open();
  await d.finish(true);
  assert.ok(d.local.has('ws_unliked:es:w8'));
  await d.finish(true);
  assert.equal(d.local.has('ws_unliked:es:w8'),false);
  assert.equal(d.db.size,0);
});

test('WebMCP reports failure when both stores are unavailable',async()=>{
  const d = device(); d.settings.local = d.settings.idb = false;
  const h = await d.open();
  const result = await h.tools.get('save_current_article').execute();
  const body = JSON.parse(result.content[0].text);
  assert.equal(body.saved,false);
  assert.match(body.error,/Could not save/);
  assert.equal(h.saved(),false);
  assert.equal(h.messages.length,1);
});

test('a delayed write never changes a new edition’s matching numeric button',async()=>{
  const d = device(); d.settings.local = false;
  const h = await d.open();
  const pending = h.toggle();
  h.context.articles = [{...page,url:'https://es.wikipedia.org/wiki/Example'}];
  await d.finish(true); await pending;
  assert.ok(h.saved());
  assert.equal(h.context.liked.has('es:w8'),false);
  assert.equal(h.buttons.get('lb-w8'),undefined);
});

test('a save requested during a removal waits and restores the original edition', async()=>{
  const d = device(), h = await d.open();
  h.toggle(); await d.finish(true);
  const removal = h.toggle();
  const saving = h.tools.get('save_current_article').execute();
  h.context.articles = [{...page,url:'https://es.wikipedia.org/wiki/Example'}];
  await d.finish(true);
  assert.equal(await removal,true);
  assert.equal(JSON.parse((await saving).content[0].text).saved,true);
  assert.ok(h.saved());
  assert.equal(h.context.liked.has('es:w8'),false);
  await d.finish(true);
  assert.ok((await d.open()).saved());
});

test('a blocked read cannot be mistaken for an absent local save on removal', async()=>{
  const d = device(), h = await d.open();
  h.toggle(); await d.finish(true);
  d.settings.blocked = true;
  const removal = h.toggle(); await d.finish(true);
  assert.equal(await removal,false);
  assert.ok(h.saved());
  await d.finish(true);
  assert.ok(d.db.has('w8'));
  d.settings.blocked = false;
  assert.ok((await d.open()).saved());
});
