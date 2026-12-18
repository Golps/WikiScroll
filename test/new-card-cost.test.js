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
  vm.runInContext(section('function backdropImage(', '// Fetch and decode'), context);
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

test('once a card lands, the next card\'s photos are fetched and decoded ahead of the next swipe', async () => {
  const decoded = [], img = {loading: 'lazy', decode: () => { decoded.push(1); return Promise.resolve(); }};
  const context = vm.createContext({});
  vm.runInContext(section('function warmNextCard(', 'function renderCard('), context);
  context.warmNextCard({nextElementSibling: {querySelectorAll: () => [img]}});
  context.warmNextCard(null);
  assert.equal(img.loading, 'eager');
  assert.equal(decoded.length, 1);
  assert.match(section('function afterLanding(', 'function cancelPager('), /warmNextCard\(/);
});
