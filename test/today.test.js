import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseToday, todayResponse} from '../worker/today.js';

const page = (pageid, extra = {}) => ({pageid, type: 'standard', namespace: {id: 0}, title: 'Page_' + pageid, titles: {normalized: 'Page ' + pageid},
  extract: 'A subject with a long enough introduction to make a real discovery card for the reader. '.repeat(2),
  thumbnail: {source: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/P${pageid}.jpg/320px-P${pageid}.jpg`}, originalimage: {source: `https://upload.wikimedia.org/wikipedia/commons/a/ab/P${pageid}.jpg`, width: 3000},
  content_urls: {desktop: {page: 'https://en.wikipedia.org/wiki/Page_' + pageid}}, ...extra});
const feed = {
  births: [{year: 1889, pages: [page(1), page(900)]}],
  deaths: [{year: 1939, pages: [page(2)]}],
  events: [{year: 1969, pages: [page(3), page(901)]}, {year: 1970, pages: [page(4, {type: 'disambiguation'})]}],
  selected: [{year: 1846, pages: [page(5, {thumbnail: undefined})]}],
  holidays: [{pages: [page(6)]}],
};

test('only each entry\'s subject is matched, with its kind and year', () => {
  const {matches} = parseToday(feed, 'en');
  assert.deepEqual(matches, {w1: {k: 'born', y: 1889}, w2: {k: 'died', y: 1939}, w3: {k: 'event', y: 1969}, w5: {k: 'event', y: 1846}, w6: {k: 'holiday'}});
  assert.equal(matches.w900, undefined, 'pages merely mentioned in an entry are not labelled');
  assert.equal(matches.w4, undefined, 'disambiguation pages are skipped');
});

test('surprise candidates need a photo and an introduction, and never come from deaths', () => {
  const {seeds} = parseToday(feed, 'en');
  assert.deepEqual(seeds.map(a => a.id).sort(), ['w1', 'w3', 'w6']);
  assert.equal(seeds.find(a => a.id === 'w1').img, 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/P1.jpg/960px-P1.jpg', 'card-size photo (a standard Wikimedia width)');
  assert.equal(seeds.find(a => a.id === 'w1').title, 'Page 1');
});

test('a death repeated as an event keeps its badge but stays out of the surprise sample', () => {
  // June 29, 1967. Wikipedia lists the same subject under selected and deaths.
  const actor = page(409842);
  const {matches, seeds} = parseToday({
    selected: [{year: 1967, text: 'Selected explanation', pages: [actor, page(1)]}],
    events: [
      {year: 1967, pages: [page(2)]},
      {year: 1945, pages: [page(3)]},
      {year: 1967, pages: [page(4)]},
      {year: 1967, pages: [page(5)]},
      {year: 1967, pages: [page(6)]},
    ],
    deaths: [
      {year: 1967, pages: [actor, page(4)]},
      {year: 1967, pages: [page(2)]},
      {year: 1969, pages: [page(3)]},
      {year: 1967, pages: [page(5, {namespace: {id: 1}})]},
      {year: 1967, pages: [page(6, {type: 'disambiguation'})]},
    ],
  }, 'en');
  assert.deepEqual(matches.w409842, {k: 'event', y: 1967, text: 'Selected explanation'});
  assert.equal(matches.w1, undefined);
  assert.deepEqual(seeds.map(a => a.id), ['w3', 'w4', 'w5', 'w6']);
});

test('an overlapping death cannot consume a reservoir slot or suppress another anniversary', () => {
  const p = page(37190);
  const events = Array.from({length: 119}, (_, i) => ({year: 1170, pages: [page(i + 1)]}));
  const deaths = [{year: 1170, pages: [page(37190, {thumbnail: undefined})]}, {year: 2025, pages: [page(120)]}];
  const {seeds} = parseToday({
    selected: [{year: 1170, pages: [p]}], events, births: [{year: 1934, pages: [page(120)]}], deaths,
  }, 'en', () => assert.fail('120 eligible subjects fit without a replacement draw'));
  assert.equal(seeds.length, 120);
  assert.equal(seeds.at(-1).id, 'w120');
  assert.deepEqual(parseToday({events: [{year: 1170, pages: [p]}]}, 'es').seeds.map(a => a.id), ['w37190']);
});

test('a missing or broken feed yields nothing rather than an error', () => {
  for (const value of [null, {}, {births: 'x'}, {events: [{pages: [{pageid: -1}]}]}]) assert.deepEqual(parseToday(value, 'en').matches, {});
});

function cacheStore() { const m = new Map(); return {m, async match(k) { return m.get(k.url)?.clone(); }, async put(k, r) { m.set(k.url, r.clone()); }}; }
const options = (source, calls) => ({langs: new Set(['en', 'ja', 'es']), permit: async () => true, limited: () => new Response('', {status: 429}), env: {},
  feed: async url => { calls.push(url); return source(url); }});

test('anniversary explanations come only from the first matching entry, never from the article', () => {
  const {matches, seeds} = parseToday({
    selected: [{year: 1958, text: '  <b>東京</b>タワーが<br> 完成。 ', pages: [page(1), page(2)]}],
    events: [{year: 1990, text: '別の出来事', pages: [page(1)]}, {text: '🌸'.repeat(241), pages: [page(3)]}],
    deaths: [{year: 2012, text: '作家が死去。', pages: [page(4)]}],
    holidays: [{text: '文化の日', pages: [page(5)]}],
  }, 'ja');
  assert.deepEqual(matches.w1, {k: 'event', y: 1958, text: '東京タワーが 完成。'});
  assert.equal(matches.w2, undefined);
  assert.equal(matches.w3.text, '🌸'.repeat(239) + '…');
  assert.deepEqual(matches.w4, {k: 'died', y: 2012, text: '作家が死去。'});
  assert.deepEqual(matches.w5, {k: 'holiday', text: '文化の日'});
  assert.deepEqual(seeds.map(s => s.id), ['w1', 'w3', 'w5']);
  assert.equal(seeds[0].body, page(1).extract.trim());
  assert.equal(seeds[0].text, undefined, 'the explanation is shared through matches');
  for (const text of [null, false, {}, '  ', '<br>', '<style>body {}</style>', '<unfinished']) {
    assert.deepEqual(parseToday({events: [{text, pages: [page(1)]}]}, 'en').matches.w1, {k: 'event'});
  }
});

test('all 121 eligible pages can be the one omitted by the 120-page cap', () => {
  const events = Array.from({length: 120}, (_, i) => ({pages: [page(i + 1)]}));
  const omitted = new Set();
  // Exercise every equally likely interval of the final draw without relying on chance.
  for (let i = 0; i <= 120; i++) {
    const {matches, seeds} = parseToday({events, holidays: [{pages: [page(121)]}]}, 'en', () => (i + 0.5) / 121);
    const ids = new Set(seeds.map(s => s.id));
    assert.equal(seeds.length, 120);
    assert.equal(ids.size, 120);
    assert.equal(Object.keys(matches).length, 121);
    omitted.add(Object.keys(matches).find(id => !ids.has(id)));
  }
  assert.equal(omitted.size, 121);
});

test('only unique eligible candidates count toward the sample, even after the cap', () => {
  const events = Array.from({length: 120}, (_, i) => ({pages: [page(i + 1)]}));
  const draws = [0, 0.5];
  const {matches, seeds} = parseToday({
    events, births: [{pages: [page(1)]}, {pages: [page(121, {thumbnail: null})]}, {pages: [page(122)]}],
    deaths: [{pages: [page(123)]}], holidays: [{pages: [page(124)]}],
  }, 'en', () => draws.shift());
  assert.equal(draws.length, 0);
  assert.equal(seeds.length, 120);
  assert.equal(seeds[0].id, 'w122');
  assert.equal(seeds[61].id, 'w124');
  assert.equal(matches.w1.k, 'event');
  assert.equal(matches.w123.k, 'died');
  assert.ok(!seeds.some(s => ['w121', 'w123'].includes(s.id)));
});

test('a cached surprise list from before the death filter is rebuilt and then reused', async () => {
  const calls = [], cache = cacheStore(), url = new URL('https://w.test/api/today?lang=en&md=12-29');
  const entry = {year: 1170, pages: [page(37190)]};
  cache.m.set('https://wikiscroll.com/__today/v4/en/12-29', Response.json({seeds: [{id: 'w37190'}]}));
  const opts = {...options(() => ({events: [entry], deaths: [entry]}), calls),
    work: {cache, timeLeft: () => 10000}};
  const fresh = await (await todayResponse(url, {}, opts)).json();
  assert.deepEqual(fresh.seeds, []);
  assert.deepEqual(fresh.matches.w37190, {k: 'event', y: 1170});
  const hit = await todayResponse(url, {}, opts);
  assert.equal(hit.headers.get('X-Cache'), 'HIT');
  assert.deepEqual(await hit.json(), fresh);
  assert.equal(calls.length, 1);
});

test('explanations use the same feed and cache as badges, including older badge-only responses', async () => {
  const calls = [], cache = cacheStore();
  const opts = {...options(() => ({events: [{text: 'Se inaugura el museo.', pages: [page(1)]}]}), calls),
    work: {cache, timeLeft: () => 10000}};
  const get = async md => (await todayResponse(new URL('https://w.test/api/today?lang=es&md=' + md), {}, opts)).json();
  const fresh = await get('09-23');
  assert.equal(fresh.matches.w1.text, 'Se inaugura el museo.');
  assert.deepEqual(await get('09-23'), fresh);
  const old = {lang: 'es', matches: {w1: {k: 'event', y: 1999}}, seeds: []};
  cache.m.set('https://wikiscroll.com/__today/v5/es/09-22', Response.json(old));
  assert.deepEqual(await get('09-22'), old);
  assert.deepEqual(calls, ['https://es.wikipedia.org/api/rest_v1/feed/onthisday/all/09/23']);
});

test('the endpoint validates input and caches each language and date', async () => {
  const original = globalThis.caches, cache = cacheStore(); globalThis.caches = {default: cache};
  try {
    const calls = [];
    for (const q of ['lang=xx&md=09-23', 'lang=en&md=13-01', 'lang=en&md=9-23', 'lang=en']) assert.equal((await todayResponse(new URL('https://w.test/api/today?' + q), {}, options(() => feed, calls))).status, 400);
    assert.equal(calls.length, 0);
    const first = await (await todayResponse(new URL('https://w.test/api/today?lang=en&md=09-23'), {}, options(() => feed, calls))).json();
    assert.equal(calls[0], 'https://en.wikipedia.org/api/rest_v1/feed/onthisday/all/09/23');
    assert.equal(Object.keys(first.matches).length, 5);
    const again = await todayResponse(new URL('https://w.test/api/today?lang=en&md=09-23'), {}, options(() => feed, calls));
    assert.equal(calls.length, 1); assert.equal(again.headers.get('X-Cache'), 'HIT');
    const unsupported = await todayResponse(new URL('https://w.test/api/today?lang=ja&md=09-23'), {}, options(() => ({}), calls));
    assert.deepEqual((await unsupported.json()).matches, {});
    assert.match(cache.m.get('https://wikiscroll.com/__today/v5/ja/09-23').headers.get('Cache-Control'), /max-age=21600/, 'editions without the list are settled for the day');
  } finally { globalThis.caches = original; }
});

test('a failed feed is a temporary error, never a cached empty day', async () => {
  const original = globalThis.caches, cache = cacheStore(); globalThis.caches = {default: cache};
  try {
    const calls = [], url = new URL('https://w.test/api/today?lang=es&md=09-23');
    const failed = await todayResponse(url, {}, options(() => null, calls));
    assert.equal(failed.status, 503, 'the browser must not accept a timeout as a day without anniversaries');
    assert.equal(failed.headers.get('Retry-After'), '120');
    assert.equal(failed.headers.get('Cache-Control'), 'no-store', 'browsers never keep the failure');
    assert.match(cache.m.get('https://wikiscroll.com/__today/v5/es/09-23').headers.get('Cache-Control'), /max-age=120/, 'the edge retries after two minutes');
    const during = await todayResponse(url, {}, options(() => feed, calls));
    assert.equal(during.status, 503, 'the short failure marker is served as an error too');
    assert.equal(calls.length, 1, 'no extra upstream request while the marker lasts');
    cache.m.clear();
    const recovered = await todayResponse(url, {}, options(() => feed, calls));
    assert.equal(recovered.status, 200);
    assert.equal(Object.keys((await recovered.json()).matches).length, 5);
    assert.match(recovered.headers.get('Cache-Control'), /max-age=3600/);
  } finally { globalThis.caches = original; }
});

const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const todaySection = app.slice(app.indexOf('// ── ON THIS DAY'), app.indexOf('// ── SCROLL-BASED VIEW TRACKING'));
function client({random, topics = [], depth = 3, mode = 'wiki', help = false}) {
  const store = {};
  const c = vm.createContext({curMode: mode, curLang: 'en', depthLevel: depth, curTopics: new Set(topics), helpOnly: () => help,
    articles: [{id: 'w90'}, {id: 'w91'}, {id: 'w92'}], feedSeen: new Set(), hiddenMature: a => a.mature === 1, shuffled: a => [...a], lsGet: k => store[k] ?? null, lsSet: (k, v) => { store[k] = v; },
    Math: Object.assign(Object.create(Math), {random}), Date, fetch: () => new Promise(() => {}), setTimeout, validReserveArticle: () => true});
  vm.runInContext(todaySection + `;todayInfo={md:monthDay(),lang:'en',matches:{w7:{k:'born',y:1900}},seeds:[{id:'w7',title:'Seed'},{id:'w8',title:'Seed two'}]};`, c);
  const run = n => vm.runInContext(`withTodaySurprises(Array.from({length:${n}},(_,i)=>({id:'w'+(1000+i)})))`, c).map(a => a.id);
  return {c, run, store};
}

function anniversaryBadge(lang, match, current = true) {
  const {c} = client({random: () => 1});
  const article = {id: 'w7', title: 'Example', url: 'https://' + lang + '.wikipedia.org/wiki/Example'};
  const parts = {};
  const dialog = {querySelector: key => parts[key] ??= {}, showModal() { this.open = true; }};
  let badge;
  const card = {dataset: {id: 'w7'}, classList: {contains: () => false, add() {}},
    querySelector: key => key === '.chip' ? {append(el) { badge = el; }} : null};
  Object.assign(c, {articles: [article], match, URL, uiIcon: () => '', getCurrentFeedCard: () => current ? card : null,
    document: {getElementById: id => id === 'todayDialog' ? dialog : null,
      createElement: tag => ({tag, querySelector: () => ({append() {}}),
        setAttribute(key, value) { this[key] = value; }, addEventListener(key, fn) { this[key] = fn; }})}});
  vm.runInContext(app.slice(app.indexOf('function articleLang('), app.indexOf('function wireId(')) +
    'todayInfo.matches.w7 = match;', c);
  c.decorateToday(card);
  return {badge, dialog, parts};
}

test('a shared article from another edition never gets a same-ID anniversary badge', () => {
  assert.equal(anniversaryBadge('es', {k: 'event', text: 'English anniversary'}).badge, undefined);
});

test('older and blank anniversaries stay readable without an empty explanation action', () => {
  for (const text of [undefined, '', '   ']) {
    const {badge} = anniversaryBadge('en', {k: 'born', y: 1900, text});
    assert.equal(badge.tag, 'span');
    assert.equal(badge.click, undefined);
  }
});

test('a late anniversary cannot pull keyboard focus onto an upcoming card', () => {
  const match = {k: 'event', text: 'Anniversary'};
  assert.equal(anniversaryBadge('en', match, false).badge.tabIndex, -1);
  assert.notEqual(anniversaryBadge('en', match).badge.tabIndex, -1);
});

test('the anniversary button opens a plain-text explanation for the matched article', () => {
  const text = 'A & B <test>';
  const {badge, dialog, parts} = anniversaryBadge('en', {k: 'event', y: 1969, text});
  assert.equal(badge.tag, 'button');
  assert.equal(badge['aria-haspopup'], 'dialog');
  badge.click();
  assert.equal(dialog.open, true);
  assert.equal(parts['.today-explanation'].textContent, text);
  assert.equal(parts['.today-year'].textContent, '1969');
  assert.equal(parts['.today-source'].href, 'https://en.wikipedia.org/?curid=7');
});

test('a new local day clears stale badges and explanations before refreshing the visible feed', async () => {
  let day = 26, badge, resume;
  const requests = [], classes = new Set(), parts = {};
  const dialog = {querySelector: key => parts[key] ??= {}, showModal() { this.open = true; }, close() { this.open = false; }};
  const card = {dataset: {id: 'w7'}, classList: {
    contains: key => classes.has(key), add: key => classes.add(key), remove: (...keys) => keys.forEach(key => classes.delete(key)),
  }, querySelector: key => key === '.chip' ? {append(el) { badge = el; }} : key === '.today-badge' ? badge : null};
  const c = vm.createContext({
    curLang: 'en', Date: class extends Date { constructor() { super(2026, 11, day); } },
    articles: [{id: 'w7', title: 'Example'}], articleLang: () => 'en', getCurrentFeedCard: () => card,
    uiIcon: () => '', requestAnimationFrame() {},
    fetch: async url => {
      requests.push(url);
      const matches = day === 26 ? {w7: {k: 'born', text: 'December 26'}} : day === 27 ? {w7: {k: 'event', text: 'December 27'}} : {};
      return Response.json({matches, seeds: []});
    },
    document: {
      addEventListener(type, fn) { if (type === 'visibilitychange') resume = fn; },
      getElementById: () => dialog, querySelectorAll: () => [card],
      createElement: () => ({querySelector: () => ({}), setAttribute() {}, remove() { badge = undefined; },
        addEventListener(key, fn) { this[key] = fn; }}),
    },
  });
  const visibility = app.indexOf("document.addEventListener('visibilitychange'", app.indexOf('// ── SCROLL-BASED VIEW TRACKING'));
  vm.runInContext(todaySection + app.slice(visibility, app.indexOf('let _scrollTick', visibility)), c);
  c.loadToday(); await new Promise(setImmediate);
  badge.click();
  assert.equal(parts['.today-explanation'].textContent, 'December 26');
  day++;
  resume(); resume();
  assert.equal(badge, undefined);
  assert.equal(classes.size, 0);
  assert.equal(dialog.open, false);
  await new Promise(setImmediate);
  badge.click();
  assert.equal(parts['.today-explanation'].textContent, 'December 27');
  dialog.close();
  day++;
  badge.click(); // The tab stayed open across midnight.
  await new Promise(setImmediate);
  assert.equal(dialog.open, false);
  assert.equal(badge, undefined);
  assert.deepEqual(requests, [26, 27, 28].map(d => '/api/today?lang=en&md=12-' + d));
});

test('after a failed load the browser asks again instead of settling on no data', async () => {
  const timers = [], responses = [{ok: false, status: 503}, {ok: true, json: async () => ({matches: {w7: {k: 'born', y: 1900}}, seeds: []})}];
  const c = vm.createContext({curLang: 'en', Date, fetch: async () => responses.shift(), setTimeout: fn => timers.push(fn), validReserveArticle: () => true,
    document: {querySelectorAll: () => []}});
  vm.runInContext(todaySection, c);
  vm.runInContext('loadToday()', c); await new Promise(setImmediate); await new Promise(setImmediate);
  assert.equal(vm.runInContext('todayInfo', c), null, 'a 503 is not stored as today\'s data');
  assert.equal(timers.length, 1, 'a retry is allowed after a minute');
  timers.shift()();
  assert.equal(vm.runInContext('todayData()', c), null, 'the next card asks again');
  await new Promise(setImmediate); await new Promise(setImmediate);
  assert.deepEqual(vm.runInContext('todayData()', c).matches, {w7: {k: 'born', y: 1900}});
});

test('surprises roll per card: never before the minimum gap, never twice in a row', () => {
  const {run} = client({random: () => 0});
  const ids = run(40);
  const positions = ids.map((id, i) => ['w7', 'w8'].includes(id) ? i : -1).filter(i => i >= 0);
  assert.deepEqual([...positions], [9, 20], 'with a guaranteed roll, surprises land exactly at the minimum gap');
});

test('a surprise rechecks eligibility when a preference changed after loading', () => {
  const {c, run, store} = client({random: () => 0});
  vm.runInContext('todayInfo.seeds[0].mature = 1', c);
  assert.equal(run(10)[9], 'w8');
  assert.deepEqual([...store.ws_today_shown.ids], ['w8']);
});

test('a failed roll inserts nothing, and each surprise appears once per day', () => {
  assert.ok(client({random: () => 0.99}).run(200).every(id => !['w7', 'w8'].includes(id)));
  const {run, store} = client({random: () => 0});
  run(200);
  assert.deepEqual([...store.ws_today_shown.ids].sort(), ['w7', 'w8'], 'only two candidates, so only two surprises');
});

test('surprise history survives a reload but expires on the same date next year', () => {
  let saved;
  function visit(year, lang = 'en') {
    const {c, store, run} = client({random: () => 0});
    c.Date = class extends Date { constructor() { super(year, 0, 1, 0, 30); } };
    c.curLang = lang;
    vm.runInContext('todayInfo.md = monthDay(); todayInfo.lang = curLang', c);
    store.ws_today_shown = saved;
    const pick = run(10)[9];
    saved = store.ws_today_shown;
    return pick;
  }
  assert.equal(visit(2025), 'w7');
  assert.equal(visit(2025), 'w8', 'a reload keeps the current local day');
  assert.equal(visit(2026), 'w7', 'a new year starts a fresh set');
  assert.equal(saved.year, 2026, 'use the local year at midnight');
  assert.equal(visit(2026, 'fr'), 'w7', 'the edition still matters');
  saved = {md: '01-01', lang: 'en', ids: ['w7', 'w8']};
  assert.equal(visit(2026), 'w7', 'an older record without a year cannot identify today');
});

test('surprises stay out of filtered, deep, help-only and travel feeds', () => {
  for (const options of [{topics: ['science']}, {depth: 4}, {depth: 5}, {help: true}, {mode: 'how'}])
    assert.ok(client({random: () => 0, ...options}).run(60).every(id => !['w7', 'w8'].includes(id)), JSON.stringify(options));
});

test('average spacing is about one in forty', () => {
  let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const gaps = [];
  for (let trial = 0; trial < 400; trial++) {
    const {c} = client({random});
    vm.runInContext("todayInfo.seeds=Array.from({length:500},(_,i)=>({id:'w'+(5000+i)}))", c);
    const ids = vm.runInContext(`withTodaySurprises(Array.from({length:400},(_,i)=>({id:'w'+(1000+i)})))`, c).map(a => a.id);
    let last = -1; ids.forEach((id, i) => { if (+id.slice(1) >= 5000) { if (last >= 0) gaps.push(i - last); last = i; } });
  }
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  assert.ok(mean > 34 && mean < 46, 'mean gap ' + mean.toFixed(1));
  assert.ok(Math.min(...gaps) >= 10 && Math.max(...gaps) > 100, 'irregular: short and long gaps both occur');
});


test('TIFF photos use the 960px JPEG rendition even when the original is small', async () => {
  const {cardImage} = await import('../worker/today.js');
  const {imageURL} = await import('../worker/supply.js');
  const url = width => 'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d9/Edward_Christopher_Williams.tif/lossy-page1-' + width + 'px-Edward_Christopher_Williams.tif.jpg?utm_content=thumbnail';
  const thumbnail = {source: url(330)};
  const originalimage = {source: 'https://upload.wikimedia.org/wikipedia/commons/d/d9/Edward_Christopher_Williams.tif?utm_source=en.wikipedia.org', width: 640};
  assert.equal(imageURL(thumbnail.source), url(960));
  assert.equal(cardImage({thumbnail}), url(960));
  assert.equal(cardImage({thumbnail, originalimage}), url(960));
});

test('anniversary photos from either Wikimedia host qualify, in a width Wikimedia serves', async () => {
  const {cardImage} = await import('../worker/today.js');
  const q = '?utm_source=en.wikipedia.org&utm_campaign=api&utm_content=thumbnail';
  assert.equal(cardImage({thumbnail: {source: `https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b2/Shinjuku.jpg/330px-Shinjuku.jpg${q}`}, originalimage: {source: 'https://upload.wikimedia.org/wikipedia/commons/b/b2/Shinjuku.jpg', width: 2560}}),
    `https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b2/Shinjuku.jpg/960px-Shinjuku.jpg${q}`);
  assert.equal(cardImage({thumbnail: {source: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c3/Flag.svg/langes-330px-Flag.svg.png?utm_source=es.wikipedia.org'}}),
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c3/Flag.svg/langes-960px-Flag.svg.png?utm_source=es.wikipedia.org');
  assert.equal(cardImage({thumbnail: {source: 'https://thumb.wikimedia.org/x/330px-a.jpg'}, originalimage: {source: 'https://upload.wikimedia.org/a.jpg?utm_source=x', width: 600}}), 'https://upload.wikimedia.org/a.jpg?utm_source=x', 'a small original is used as is');
  assert.equal(cardImage({thumbnail: {source: 'https://example.org/330px-a.jpg'}}), '', 'other hosts are refused');
});
