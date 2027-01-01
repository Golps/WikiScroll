import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const slice = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const copy = {id:'es:w123', src:'wiki', title:'Copia', url:'https://es.wikipedia.org/wiki/Copia', body:'Saved introduction to the original page.'};
const live = (changes = {}) => Response.json({query:{pages:{123:{ns:0, pageid:123, title:'Live', extract:copy.body, ...changes}}}});

function reader(search, {stored = {}, database = [], fetch} = {}) {
  const location = {search, pathname:'/'}, buttons = {}, feed = {appendChild(el) { feed.card = el; }};
  const c = vm.createContext({
    location, window:{location, history:{replaceState() { location.search = ''; }}},
    document:{getElementById:id => id === 'feed' ? feed : null,
      createElement:() => ({querySelector:key => buttons[key] ??= {}, remove() { feed.card = null; }})},
    URL, URLSearchParams, AbortController, setTimeout, clearTimeout, navigator:{onLine:!!fetch},
    supplyControllers:new Set(), fillGeneration:0, pendingDeepGeneration:-1, supplyUnreachable:false, fetch, buttons, feed,
    liked:new Map(), articles:[], queue:[{id:'w999'}], feedSeen:new Set(), notices:[],
    toast:msg => c.notices.push(msg), renderCard() {}, warmStarterPool() {},
    fillQueue:async () => c.ensureFeedAhead(), startStartupFallback:async () => {},
    ensureFeedAhead() { if (c.pendingDeepGeneration !== c.fillGeneration) c.articles.push(...c.queue.splice(0)); },
    resetFeed() { c.fillGeneration++; c.pendingDeepGeneration = -1; c.supplyControllers.forEach(ac => ac.abort()); feed.card = null; return c.boot(); },
    lsGet:k => stored[k], lsSet() {}, IDB:{getAll:async () => database, delete:async () => false},
    localStorage:{}, updateBadge() {}, HELP_TYPE_IDS:[], READING_TEXT_SIZES:[], curLang:'fr',
    LANGS:['en','es','fr','ar'].map(c => ({c})), VOYAGE_LANGS:new Set(['en','es','fr']),
    applyLangUI() {}, applyTheme() {}, applyReadingPreferences() {}, syncAllToggles() {},
  });
  vm.runInContext([slice('const HELP_MODES', '\n'), slice('function articleLang(', '// ── INDEXEDDB'),
    slice('function stripHtml(', '\n'), slice('const LEAD_HEADING', 'function resetFeed()'),
    slice('const workerMix=', '\n'), slice('function dropWaiting(', 'function workerMixLevel('),
    slice('const savedReady = loadPersistedState();', '\n')].join('\n'), c);
  return c;
}

test('offline shared links await IndexedDB hydration and use the plain feed ID without changing the save', async () => {
  const db = Promise.withResolvers();
  const c = reader('?a=w123&lang=es', {database:db.promise});
  const pending = c.boot();
  assert.equal(c.articles.length, 0);
  db.resolve([copy]);
  await pending;
  assert.equal(c.articles[0].title, 'Copia');
  assert.equal(c.articles[0].id, 'w123');
  assert.equal(c.liked.get('es:w123').id, 'es:w123');
  assert.deepEqual(c.notices, ['Opened saved copy']);
});

test('failed links hold ordinary cards until explicit retry, even after reconnect and URL cleanup', async () => {
  const c = reader('?a=w123&lang=es');
  await c.boot();
  assert.equal(c.location.search, '');
  assert.equal(c.feed.card.className, 'card shared-error');
  c.navigator.onLine = true;
  c.ensureFeedAhead();
  assert.equal(c.articles.length, 0);
  const urls = [];
  c.fetch = async url => { urls.push(new URL(url)); return urls.length === 1 ? live({ns:1}) : live(); };
  await c.buttons['.shared-retry'].onclick();
  assert.equal(c.buttons['.shared-retry'].disabled, false);
  assert.equal(c.articles.length, 0);
  await c.buttons['.shared-retry'].onclick();
  assert.equal(urls.length, 2);
  assert.ok(urls.every(u => u.hostname === 'es.wikipedia.org' && u.searchParams.get('pageids') === '123'));
  assert.equal(c.articles[0].title, 'Live');
  assert.deepEqual(c.notices, ['Opened shared article']);
});

test('invalid, removed, wrong-source and wrong-edition copies never silently substitute another page', async () => {
  for (const [search, stored, database] of [
    ['?a=w123', {ws_liked:[copy]}],
    ['?a=w123&lang=es', {ws_liked:[{...copy, src:'how'}]}],
    ['?a=w123&lang=es', {ws_liked:[{...copy, url:'https://es.wikivoyage.org/wiki/Copia'}]}],
    ['?a=w123&lang=es', {'ws_unliked:es:w123':true}, [copy]],
  ]) {
    const c = reader(search, {stored, database});
    await c.boot();
    assert.equal(c.articles.length, 0);
    c.buttons['.shared-continue'].onclick();
    assert.equal(c.articles[0].id, 'w999');
  }
  for (const search of ['?a=w123&lang=','?a=v123&lang=','?a=w123&lang=invalid','?a=v123&lang=ar','?a=w0','?a=bad']) {
    let requests = 0;
    const c = reader(search, {fetch:async () => { requests++; return live(); }});
    await c.boot();
    assert.equal(requests, 0);
    assert.equal(c.articles.length, 0);
  }
});

test('a short Japanese guide that fits a travel card opens through its shared link', async () => {
  const extract='京都は日本の古都で、美しい寺院と庭園で知られています。';
  let requests=0;
  const c=reader('?a=v123&lang=ja',{fetch:async()=>{requests++;return live({extract});}});
  c.LANGS.push({c:'ja'});c.VOYAGE_LANGS.add('ja');
  await c.boot();
  assert.equal(c.articles[0]?.body,extract);
  assert.equal(requests,1,'no second request for an already readable introduction');
});

test('a verified banner fills a missing shared guide image without replacing the current photo', async () => {
  const photo='https://thumb.wikimedia.org/wikipedia/commons/thumb/7/71/Kyoto-Arashiyama-Nonomiya-banner.jpg/960px-Kyoto-Arashiyama-Nonomiya-banner.jpg';
  const direct='https://upload.wikimedia.org/wikipedia/commons/c/c1/Arashiyama_(8741759830).jpg';
  for(const [key,cached,current,expected] of [
    ['ja-v3977',photo,undefined,photo], ['ja-v3977',photo,direct,direct],
    ['en-v3977',photo,undefined,''], ['ja-v3978',photo,undefined,''], ['ja-v3977','https://example.org/test.jpg',undefined,''],
  ]){
    let calls=0;
    const c=reader('?a=v3977&lang=ja',{fetch:async()=>{
      calls++;
      return Response.json({query:{pages:{3977:{ns:0,pageid:3977,title:'嵐山',
        extract:'嵐山（あらしやま）は、京都市西部にある標高382メートルの山。',thumbnail:current?{source:current}:undefined}}}});
    }});
    c.LANGS.push({c:'ja'});c.VOYAGE_LANGS.add('ja');
    c.document.head={getAttribute:name=>name==='data-guide-photo-'+key?cached:null};
    await c.boot();
    assert.equal(c.articles[0].img,expected);assert.equal(calls,1);
  }
});

test('network failure falls back to the exact guide, omitted language means English', async () => {
  const guide = {...copy, id:'v123', src:'how', url:'https://en.wikivoyage.org/wiki/Copia'};
  let requested;
  const c = reader('?a=v123', {stored:{ws_liked:[copy, guide]}, fetch:async url => { requested = new URL(url); throw Error('Unavailable'); }});
  await c.boot();
  assert.equal(requested.hostname, 'en.wikivoyage.org');
  assert.equal(c.articles[0].id, guide.id);
  assert.deepEqual(c.notices, ['Opened saved copy']);
});

test('switching feeds aborts the request and suppresses stale cards and notifications', async () => {
  const response = Promise.withResolvers();
  let signal;
  const c = reader('?a=v123', {fetch:async (_, options) => { signal = options.signal; return response.promise; }});
  const pending = c.boot();
  await c.resetFeed();
  assert.ok(signal.aborted);
  response.resolve(live());
  await pending;
  assert.deepEqual(c.notices, []);
  assert.deepEqual(c.articles.map(a => a.id), ['w999']);
  assert.equal(c.feed.card, null);
});
