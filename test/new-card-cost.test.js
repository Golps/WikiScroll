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
  assert.equal(context.backdropImage('https://upload.wikimedia.org/wikipedia/commons/a/ab/Lake.jpg'),
    'https://upload.wikimedia.org/wikipedia/commons/a/ab/Lake.jpg');
});

test('cards carry no hidden background photo and are not each forced onto a GPU layer', () => {
  const render = section('function renderCard(', '// Native dialog');
  assert.doesNotMatch(render, /class="cbg"/);
  const card = css.slice(css.indexOf('\n.card {'), css.indexOf('}', css.indexOf('\n.card {')));
  assert.doesNotMatch(card, /translateZ|will-change/);
});

test('a swipe records the article once the card has landed, not while it is still moving', async () => {
  const timers = [], idle = [], views = [], decoded = [];
  const img = {loading: 'lazy', decode: () => { decoded.push(1); return Promise.resolve(); }};
  const next = {querySelectorAll: () => [img]};
  const card = {dataset: {id: 'w1'}, nextElementSibling: next};
  const context = vm.createContext({
    articles: [{id: 'w1'}, {id: 'w2'}], savedKey: a => a.id,
    bumpStat() {}, trackHistory: a => views.push(a.id), revealToday() {},
    getCurrentFeedCard: () => card,
    document: {addEventListener() {}, hidden: false, body: {classList: {contains: () => false}}},
    requestAnimationFrame() {}, updateKbHints() {},
    setTimeout: fn => timers.push(fn) && timers.length, clearTimeout() {},
    requestIdleCallback: fn => idle.push(fn),
  });
  vm.runInContext(section('const _viewedIds', 'let _scrollTick'), context);
  context.trackScrollView(true);
  context.trackScrollView(true);
  assert.deepEqual(views, [], 'nothing is written mid-swipe');
  let finish;
  const landing = {playState: 'running', effect: {target: {closest: () => ({})}},
    finished: new Promise(resolve => { finish = resolve; })};
  context.document.getAnimations = () => [landing];
  timers.at(-1)();
  assert.equal(idle.length, 0, 'a card still sliding into place has not landed');
  landing.playState = 'finished'; finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(timers.length, 3, 'the landing restarts the wait');
  timers.at(-1)();
  assert.deepEqual(views, [], 'the write waits for an idle moment');
  idle.shift()();
  assert.deepEqual(views, ['w1']);
  assert.equal(img.loading, 'eager');
  assert.equal(decoded.length, 1, 'the next card\'s photo is decoded ahead of the next swipe');
  context.trackScrollView(true);
  assert.equal(timers.length, 3, 'a seen article is not queued again');
  card.dataset.id = 'w2';
  context.trackScrollView(true);
  context.flushViews();
  assert.deepEqual(views, ['w1', 'w2'], 'leaving the page writes what is still waiting');
});
