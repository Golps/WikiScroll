import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
function section(from, to) {
  const start = app.indexOf(from), end = app.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return app.slice(start, end);
}

function readingFeed(articles, queue, place = '') {
  const cards = articles.map(({id}) => ({
    dataset: {id},
    get nextElementSibling() { return cards[cards.indexOf(this) + 1]; },
    remove() { cards.splice(cards.indexOf(this), 1); }
  }));
  const current = cards[1], calls = {refills: 0};
  const context = vm.createContext({
    articles, queue, showMature: true, showImageless: true, travelFilters: {place},
    getCurrentFeedCard: () => current, saveSettings() {}, syncAllToggles() {},
    ensureFeedAhead() { calls.refills++; }, preloadQueueImages() {},
  });
  vm.runInContext(
    section('const MATURE_TEXT_RE', '// Data reserve') +
    section('function canQueue(', '// The starter pool') +
    section('function applyReadingPreferences(', 'function setAmbient('), context
  );
  return {cards, current, context, calls};
}

test('tightening mature preferences preserves the current card and clears upcoming cards and data', () => {
  const marked = id => ({id, mature: 1});
  const {cards, current, context, calls} = readingFeed(
    [marked('w1'), marked('w2'), marked('w3'), marked('w4'), {id: 'w5'}],
    [marked('w6'), {id: 'w7'}]
  );
  context.setMature(false);
  assert.equal(cards[1], current);
  assert.deepEqual(cards.map(card => card.dataset.id), ['w1', 'w2', 'w5']);
  assert.deepEqual(Array.from(context.articles, a => a.id), ['w1', 'w2', 'w5']);
  assert.deepEqual(Array.from(context.queue, a => a.id), ['w7']);
  assert.equal(calls.refills, 1);
});

test('a second topic arriving after a preference change cannot deal filtered cards from the first', () => {
  const {context} = readingFeed([], []);
  Object.assign(context, {
    curMode: 'wiki', curTopics: new Set(['food', 'history']), fillGeneration: 1, feedSeen: new Set(),
    refillAttempts: 0, validReserveArticle: () => true, shuffled: xs => xs, helpOnly: () => false, persistFeedReserve() {},
  });
  const batch = Array.from({length: 4}, (_, i) => ({id: 'w' + i, topic: 'food', mature: i === 2 ? 1 : 0}));
  context.acceptWorkerSupply(batch, 1, 'food');
  assert.equal(context.queue.length, 2, 'two more cards are waiting for the other topic');
  context.setMature(false);
  context.acceptWorkerSupply([{id: 'w4', topic: 'history'}], 1, 'history');
  assert.deepEqual(Array.from(context.queue, a => a.id).sort(), ['w0', 'w1', 'w3', 'w4']);
});

test('disabling photoless guides excludes them from the queue and rendered cards except for explicit place searches', () => {
  const guide = (id, img = '') => ({id, src: 'how', img});
  for (const place of ['', 'Japan']) {
    const {cards, current, context} = readingFeed(
      [guide('v1'), guide('v2'), guide('v3'), guide('v4', 'photo')],
      [guide('v5')], place
    );
    context.setImageless(false);
    assert.equal(cards[1], current);
    assert.deepEqual(cards.map(card => card.dataset.id), place ? ['v1','v2','v3','v4'] : ['v1','v2','v4']);
    assert.equal(context.articles.length, cards.length);
    assert.equal(context.queue.length, place ? 1 : 0);
  }
});

test('a slow opening and each new feed count the visible article once per edition, never a stale opening', () => {
  const frames = [], views = [], stats = [], cards = [];
  const button = {addEventListener() {}};
  const classes = new Set();
  const feed = {classList:{remove() {}},appendChild(card) { cards.push(card); }};
  const context = vm.createContext({
    URL, articles: [], liked: new Map(), atlasIcon: {}, TOPIC_MAP: {}, NEED_LABELS: {},
    uiIcon() {}, detectCategory() {}, esc: s => s, setupImageInspection() {},
    decorateToday() {}, revealToday() {}, lightFact() {}, trackHistory: a => views.push(a.url), bumpStat: mode => stats.push(mode), rememberRead() {},
    getCurrentFeedCard: () => cards[0], requestAnimationFrame: fn => frames.push(fn),
    burgerLangGrid: feed, foldList() {},
    document: {
      addEventListener() {}, body: {classList:{contains:c => classes.has(c),remove:c => classes.delete(c)}},
      getElementById: () => feed, querySelector: () => cards[0],
      createElement: () => ({
        dataset: {}, get isConnected() { return cards.includes(this); },
        querySelector: () => ({}), querySelectorAll: () => [button, button, button],
      }),
    },
  });
  vm.runInContext(
    section('function articleLang(', '// The saved copy') +
    section('function renderCard(', '// Native dialog') +
    section('function closeBurger(', 'function openBurger(') +
    section('const _viewedIds', 'let _scrollTick'), context
  );
  const flush = () => { while (frames.length) frames.shift()(); };
  function open(lang) {
    cards.length = 0;
    context.articles = ['w1', 'w2'].map(id => ({id, src: 'wiki', url: 'https://' + lang + '.wikipedia.org/' + id}));
    context.articles.forEach(context.renderCard);
  }
  flush();
  open('en'); flush();
  assert.deepEqual(views, ['https://en.wikipedia.org/w1']);
  context.trackScrollView();
  open('fr'); open('es'); flush();
  open('en'); flush();
  assert.deepEqual(views, ['https://en.wikipedia.org/w1', 'https://es.wikipedia.org/w1']);
  assert.deepEqual(stats, ['wiki', 'wiki']);
  classes.add('settings-open');
  open('de'); flush();
  open('it'); flush();
  assert.equal(views.length, 2, 'the reader has not seen either opening under Settings');
  context.closeBurger(); flush();
  assert.equal(views.length, 3);
  assert.equal(views.at(-1), 'https://it.wikipedia.org/w1');
});
