import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../src/styles/base.css', import.meta.url), 'utf8');
function section(from, to) {
  const start = app.indexOf(from), end = app.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return app.slice(start, end);
}

test('the blurred backdrop uses the 250px standard width and keeps other links as they are', () => {
  const context = vm.createContext({});
  vm.runInContext(section('function backdropImage(', 'function renderCard('), context);
  assert.equal(context.backdropImage('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Lake.jpg/960px-Lake.jpg'),
    'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Lake.jpg/250px-Lake.jpg');
  assert.equal(context.backdropImage('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Map.svg/langfr-960px-Map.svg.png?x=1'),
    'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Map.svg/langfr-250px-Map.svg.png?x=1');
  assert.equal(context.backdropImage('https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d9/File.tif/lossy-page1-960px-File.tif.jpg?x=1'),
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d9/File.tif/lossy-page1-250px-File.tif.jpg?x=1');
  assert.equal(context.backdropImage('https://upload.wikimedia.org/wikipedia/commons/a/ab/Lake.jpg'),
    'https://upload.wikimedia.org/wikipedia/commons/a/ab/Lake.jpg');
});

test('cards carry no hidden background photo and are not each forced onto a GPU layer', () => {
  const render = section('function renderCard(', '// Native dialog');
  assert.doesNotMatch(render, /class="cbg"/);
  const card = css.slice(css.indexOf('\n.card {'), css.indexOf('}', css.indexOf('\n.card {')));
  assert.doesNotMatch(card, /translateZ|will-change/);
});

test('a swipe records the article once the card has landed, not while it is still moving', () => {
  const timers = [], idle = [], views = [], decoded = [];
  const img = {loading: 'lazy', decode: () => { decoded.push(1); return Promise.resolve(); }};
  const next = {querySelectorAll: () => [img]};
  const card = {dataset: {id: 'w1'}, nextElementSibling: next};
  const context = vm.createContext({
    articles: [{id: 'w1'}, {id: 'w2'}], savedKey: a => a.id,
    bumpStat() {}, rememberRead() {}, trackHistory: a => views.push(a.id), revealToday() {}, lightFact() {},
    getCurrentFeedCard: () => card, feedGliding: false, feedMotionLocked: false,
    document: {addEventListener() {}, hidden: false, body: {classList: {contains: () => false}}},
    requestAnimationFrame() {}, updateKbHints() {},
    setTimeout: fn => timers.push(fn) && timers.length, clearTimeout() {},
    requestIdleCallback: fn => idle.push(fn),
  });
  vm.runInContext(section('const _viewedIds', 'let _scrollTick'), context);
  context.trackScrollView(true);
  context.trackScrollView(true);
  assert.deepEqual(views, [], 'nothing is written mid-swipe');
  for (const moving of ['feedGliding', 'feedMotionLocked']) {
    context[moving] = true;
    timers.at(-1)();
    assert.equal(idle.length, 0, 'a card under a finger or still sliding into place has not landed');
    context[moving] = false;
  }
  assert.equal(timers.length, 4, 'it looks again after another quiet moment');
  timers.at(-1)();
  assert.deepEqual(views, [], 'the write waits for an idle moment');
  idle.shift()();
  assert.deepEqual(views, ['w1']);
  assert.equal(img.loading, 'eager');
  assert.equal(decoded.length, 1, 'the next card\'s photo is decoded ahead of the next swipe');
  context.trackScrollView(true);
  assert.equal(timers.length, 4, 'a seen article is not queued again');
  card.dataset.id = 'w2';
  context.trackScrollView(true);
  context.flushViews();
  assert.deepEqual(views, ['w1', 'w2'], 'leaving the page writes what is still waiting');
});

function viewSession() {
  const timers = [], idle = [], writes = [], events = {}, stored = new Map();
  let renders = 0;
  const context = vm.createContext({
    URL, curMode:'wiki', history:[], articles:[], feedGliding:false, feedMotionLocked:false,
    localStorage: {
      getItem:key => stored.get(key) ?? null,
      setItem(key, value) { writes.push(key); stored.set(key, value); },
    },
    setTimeout:fn => timers.push(fn), clearTimeout() {}, requestIdleCallback:fn => idle.push(fn),
    window:{addEventListener:(name, fn) => { events[name] = fn; }},
    document:{addEventListener:(name, fn) => { events[name] = fn; }, getElementById:() => null},
    rememberRead() {}, syncActivityDisplay() { renders++; }, getCurrentFeedCard:() => null,
  });
  vm.runInContext(
    section('function lsGet(', '// Page IDs repeat') +
    section('function articleLang(', '// The saved copy') +
    section('const SHARED_KEYS', 'function freshCollectionIndex(') +
    section('function saveHistory()', 'function saveCollections(') +
    section('function todayKey(', 'function renderWeekHeatmap(') +
    section('function trackHistory(', 'function renderHistory(') +
    section('const _viewedIds', "document.getElementById('feed').addEventListener('scroll'") +
    'SHARED_KEYS.forEach(rememberShared);', context);
  const visit = (id, lang = 'en', defer = true) => {
    const src = id[0] === 'w' ? 'wiki' : 'how';
    context.articles = [{id,src,title:lang + id,url:'https://' + lang + (src === 'wiki' ? '.wikipedia.org' : '.wikivoyage.org') + '/?curid=' + id.slice(1)}];
    context.markViewed({dataset:{id}}, defer);
  };
  return {context, visit, timers, idle, stored, writes, events, read:key => JSON.parse(stored.get(key)), renders:() => renders};
}

test('an old idle callback cannot flush a new swipe, even after the timer has fired', () => {
  const {context, visit, timers, idle, writes, read} = viewSession();
  visit('w1'); timers.at(-1)();
  context.feedGliding = true;
  idle.shift()();
  assert.equal(writes.length, 0);
  context.feedGliding = false;
  timers.at(-1)();
  visit('w2');
  idle.shift()();
  assert.equal(writes.length, 0, 'the new card must get its own quiet period');
  timers.at(-1)(); idle.shift()();
  assert.deepEqual(read('ws_history').map(a => a.id), ['w2', 'w1']);
});

test('a burst writes history once, keeps the last 50, and counts every distinct card', () => {
  const {visit, context, read, writes, renders} = viewSession();
  for (let i = 1; i <= 60; i++) { visit('w' + i); visit('w' + i); }
  context.flushViews();
  assert.equal(renders(), 1);
  assert.equal(writes.filter(k => k === 'ws_history').length, 1);
  assert.equal(read('ws_stats_wiki').count, 60);
  assert.deepEqual(Object.values(read('ws_weekly_wiki')), [60]);
  assert.deepEqual(read('ws_history').map(a => a.id), Array.from({length:50}, (_, i) => 'w' + (60 - i)));
  visit('w1', 'en', false);
  assert.equal(read('ws_stats_wiki').count, 60, 'a previously counted card beyond the history cap');
});

test('page exit preserves other tabs, both editions and guides without double counting', () => {
  const {visit, context, timers, idle, stored, events, writes, read} = viewSession();
  visit('w8'); visit('w8', 'he'); visit('v8', 'de'); timers.at(-1)();
  stored.set('ws_history', JSON.stringify([{id:'w9',title:'Other tab',url:'https://en.wikipedia.org/?curid=9'}]));
  events.pagehide();
  const before = writes.length;
  context.document.hidden = true;
  events.visibilitychange(); idle.shift()();
  assert.equal(writes.length, before);
  assert.deepEqual(read('ws_history').map(a => a.title), ['dev8', 'hew8', 'enw8', 'Other tab']);
  assert.equal(read('ws_stats_wiki').count, 2);
  assert.equal(read('ws_stats_how').count, 1);
  visit('w7'); visit('w6', 'en', false);
  assert.deepEqual(read('ws_history').slice(0, 2).map(a => a.id), ['w6', 'w7']);
});

test('History opens with the latest swipe even before its idle callback runs', () => {
  const {context, visit, timers, idle, writes} = viewSession();
  const snapshots = [];
  context.document.getElementById = () => ({classList:{add() {}}});
  context.closeBurger = context.closeSettings = () => {};
  context.renderHistory = () => snapshots.push(context.history.map(a => a.id).join());
  vm.runInContext(section('function openHistoryPanel(', "document.getElementById('burgerHistoryBtn')"), context);
  visit('w7'); timers.at(-1)();
  context.openHistoryPanel();
  idle.shift()();
  assert.deepEqual(snapshots, ['w7']);
  assert.equal(writes.filter(k => k === 'ws_history').length, 1);
});
