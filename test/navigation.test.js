import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const savedKeys = (src => src.slice(src.indexOf('// Page IDs repeat across editions'), src.indexOf('// Saves from before language-aware keys')))(fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'));

const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const geometry = source.slice(source.indexOf('// ── FEED GEOMETRY'), source.indexOf('// ── BOOT'));
const pull = source.slice(source.indexOf('// ── PULL TO REFRESH'), source.indexOf('// ── RENDER'));
const navigationStart = source.indexOf('(function() {', source.indexOf('// ── SWIPE GESTURES'));
const navigation = source.slice(navigationStart, source.indexOf('// ── MAP EXPLORER', navigationStart));

function harness(count, height = 700, anims = null, reduced = false, touch = false, viewport = false) {
  const handlers = {document: new Map(), window: new Map(), feed: new Map(), coach: new Map(), viewport: new Map()};
  const listen = scope => (type, callback) => {
    const list = handlers[scope].get(type) || [];
    list.push(callback); handlers[scope].set(type, list);
  };
  const classList = () => {
    const names = new Set();
    return {add: (...args) => args.forEach(name => names.add(name)), remove: (...args) => args.forEach(name => names.delete(name)),
      toggle: (name, on = !names.has(name)) => { names[on ? 'add' : 'delete'](name); return on; }, contains: name => names.has(name)};
  };
  const element = () => ({style: {}, dataset: {}, classList: classList(), offsetWidth: 1,
    ...(anims && {animate(frames, options) { const anim = {el: this, frames, options, began: now, playState: 'running', cancel() { this.playState = 'idle'; this.cancelled = true; }}; anims.push(anim); return anim; }})});
  let cards = [], now = 0, nextRaf = 1, ensureCalls = 0, supply = 0;
  const raf = new Map(), likes = [], timers = new Map();
  let timer = 0, refreshes = 0;
  const feed = {
    style: {}, classList: classList(), scrollTop: 0, clientHeight: height, offsetTop: 30, offsetParent: null,
    getBoundingClientRect: () => ({top: 30}),
    querySelectorAll: () => cards,
    addEventListener: listen('feed'),
    contains: card => cards.includes(card),
    scrollTo({top}) { this.scrollTop = top; },
    focus() { doc.activeElement = this; },
  };
  function addCard(id) {
    const card = {
      ...element(), dataset: {id: 'w' + id}, offsetParent: feed,
      get offsetTop() { return cards.indexOf(this) * feed.clientHeight; },
      get previousElementSibling() { return cards[cards.indexOf(this) - 1]; },
      get nextElementSibling() { return cards[cards.indexOf(this) + 1]; },
      getBoundingClientRect() { return {top: 30 + (this.visualTop ?? this.offsetTop - feed.scrollTop)}; },
      get isConnected() { return cards.includes(this); },
      querySelector: () => null,
      appendChild() {},
      remove() { cards = cards.filter(c => c !== this); },
    };
    card.classList.add('card');
    cards.push(card); return card;
  }
  for (let i = 0; i < count; i++) addCard(i + 1);
  const overlays = new Map();
  const namedElement = id => {
    if (!overlays.has(id)) overlays.set(id, element());
    return overlays.get(id);
  };
  const coach = {addEventListener: listen('coach')};
  const doc = {
    getElementById: id => id === 'feed' ? feed : id === 'kbBar' ? null : namedElement(id),
    querySelector: selector => selector === '#coach' ? coach : selector.split(',').map(part => part.trim()).map(part => {
      if (part === 'dialog[open]') return [...overlays.values()].find(el => el.dialog && el.open);
      const match = part.match(/^#([\w-]+)\.open$/);
      const el = match && overlays.get(match[1]);
      return el?.classList.contains('open') ? el : null;
    }).find(Boolean) || null,
    addEventListener: listen('document'), removeEventListener() {},
    createElement: element, body: {classList: classList()},
  };
  const context = vm.createContext({
    console, document: doc, travelExhausted: false,
    window: {innerWidth: 1000, innerHeight: 800, devicePixelRatio: 3, addEventListener: listen('window')},
    navigator: {maxTouchPoints: 0},
    performance: {now: () => now}, Date: {now: () => now + 1000},
    requestAnimationFrame: callback => { const id = nextRaf++; raf.set(id, callback); return id; },
    cancelAnimationFrame: id => raf.delete(id),
    setTimeout(fn, ms) { timers.set(++timer, {fn, at:now + ms}); return timer; },
    clearTimeout(id) { timers.delete(id); },
    resetFeed() { refreshes++; dispatch('window', 'feed-reset'); }, toast() {}, preloadQueueImages() {},
    ensureFeedAhead() {
      ensureCalls++;
      while (supply > 0) {
        const card = addCard(cards.length + 1);
        context.articles.push({id: card.dataset.id});
        supply--;
      }
    },
    saveArticle(a) { return context.liked.has(a.id) || context.toggleLike(a.id); },
    toggleLike(id) { likes.push(id); },
    openAmbientByPress() { namedElement('ambientOverlay').classList.add('open'); },
    closeAmbient() { namedElement('ambientOverlay').classList.remove('open'); },
    articles: cards.map(card => ({id: card.dataset.id, extract: 'An article payload'})),
    liked: new Map(), feedSeen: new Set(cards.map(card => card.dataset.id)),
    fillGeneration: 0, swipeEnabled: true, ambientEnabled: true,
  });
  if (touch) context.window.ontouchstart = null;
  if (viewport) context.window.visualViewport = {scale: 1, addEventListener: listen('viewport')};
  if (reduced) context.window.matchMedia = context.matchMedia = () => ({matches:true});
  vm.runInContext(savedKeys + geometry + pull + navigation, context);
  function dispatch(scope, type, event = {}) {
    const ev = {target: {closest: () => null}, cancelable: true, prevented: false, defaultPrevented: false, preventDefault() { this.prevented = this.defaultPrevented = true; }, ...event};
    for (const handler of handlers[scope].get(type) || []) handler(ev);
    return ev;
  }
  function runTimers() {
    for (const [id, entry] of timers) if (entry.at <= now) { timers.delete(id); entry.fn(); }
  }
  // One frame, `time` ms after the last: timers that are due, then the frame.
  function step(time = 1000) {
    now += time;
    runTimers();
    const pending = [...raf.values()]; raf.clear();
    for (const callback of pending) callback(now);
  }
  // Where an article is drawn: its place in the feed plus its offset, or the
  // one its running animation gives it now. Measured from the top of the feed.
  function spot(card) {
    const read = text => /translate3d\(\s*(-?[\d.e+-]+)(?:px)?\s*,\s*(-?[\d.e+-]+)(?:px)?/.exec(text || '')?.slice(1, 3).map(Number) || [0, 0];
    const anim = (anims || []).findLast(a => a.el === card && !a.cancelled && a.frames[0].transform);
    let [x, y] = read(card.style.transform);
    if (anim) {
      const {frames} = anim, at = Math.min(1, (now - anim.began) / anim.options.duration) * (frames.length - 1);
      const i = Math.min(frames.length - 2, Math.floor(at)), [a, b] = [read(frames[i].transform), read(frames[i + 1].transform)];
      [x, y] = a.map((from, axis) => from + (b[axis] - from) * (at - i));
    }
    return {x, y: card.offsetTop - feed.scrollTop + y};
  }
  return {
    context, feed, likes, spot, get cards() { return cards; }, get ensureCalls() { return ensureCalls; },
    get gliding() { return vm.runInContext('feedGliding', context); },
    get locked() { return vm.runInContext('feedMotionLocked', context); },
    indicator: namedElement('ptrIndicator'), plate: namedElement('swipePlate'), get refreshes() { return refreshes; },
    tick(ms) {
      now += ms;
      runTimers();
    },
    get pendingFrames() { return raf.size; }, step, dispatch,
    overlay(id, open = true, dialog = false) {
      const el = namedElement(id); el.dialog = dialog; el.open = open;
      el.classList[open ? 'add' : 'remove']('open');
      return el;
    },
    key: key => dispatch('document', 'keydown', {key}),
    supply(count) { supply = count; },
    current: () => vm.runInContext('getCurrentFeedCard()?.dataset.id', context),
    reset() { context.fillGeneration++; dispatch('window', 'feed-reset'); cards = []; addCard(1000); feed.scrollTop = 0; },
  };
}

function finger(h, card = h.cards[0], control = '', native = false) {
  const target = {closest: selector => selector === '.card' ? card : selector.split(',').includes(control) ? target : null};
  return (type, x = 220, y = 310, identifier = 1, timeStamp) => {
    const point = {clientX: x, clientY: y, identifier};
    const touches = type === 'end' || type === 'cancel' ? [] : [point];
    const event = {target, touches, changedTouches: [point], timeStamp, cancelable:!native || type !== 'move'};
    return h.dispatch('document', 'touch' + type, h.dispatch('feed', 'touch' + type, event));
  };
}

// A whole stroke with one finger. `path` lists its samples: how many ms after
// the last one, and how far from where the finger landed.
function stroke(h, card, path, {from: [x, y] = [200, 400], rest = 0, lift = 'end', id = 1} = {}) {
  const touch = finger(h, card);
  let dx = 0, dy = 0;
  touch('start', x, y, id);
  for (const [ms, ...to] of path) { h.step(ms); [dx, dy] = to; touch('move', x + dx, y + dy, id); }
  if (rest) h.step(rest);
  touch(lift, x + dx, y + dy, id);
  return touch;
}

test('finding the visible article reads only nearby offsets on a regular feed', () => {
  const h = harness(42, 723);
  let reads = 0;
  for (const card of h.cards) {
    const {get} = Object.getOwnPropertyDescriptor(card, 'offsetTop');
    Object.defineProperty(card, 'offsetTop', {get() { reads++; return get.call(this); }});
  }
  for (const height of [723, 565]) {
    h.feed.clientHeight = height;
    for (const index of [0, 13, 40]) {
      for (const delta of [0, height / 2, height / 2 + .25, height - .25]) {
        h.feed.scrollTop = height * index + delta;
        reads = 0;
        assert.equal(h.current(), h.cards[index + Number(delta > height / 2)].dataset.id);
        assert.ok(reads <= 3, 'read ' + reads + ' positions for one lookup');
      }
    }
  }
  h.reset();
  assert.equal(h.current(), 'w1000');
});

test('visible article selection follows real offsets across gaps, empty feeds and end cards', () => {
  const h = harness(5, 700);
  const tops = [0, 700, 1540, 2050, 2800];
  for (const [i, card] of h.cards.entries())
    Object.defineProperty(card, 'offsetTop', {get: () => tops[i]});
  const terminal = h.cards.at(-1);
  delete terminal.dataset.id;
  h.feed.querySelectorAll = selector => selector === '.card' ? h.cards : h.cards.filter(card => card.dataset.id);
  for (const height of [700, 0, 620]) {
    h.feed.clientHeight = height;
    for (const [offset, expected] of [[-35, 'w1'], [1090, 'w2'], [1120, 'w2'], [1120.5, 'w3'],
                                      [1795, 'w3'], [1796, 'w4'], [2920, 'w4']]) {
      h.feed.scrollTop = offset;
      assert.equal(h.current(), expected);
    }
    assert.equal(h.context.getCurrentFeedCard('.card'), terminal);
  }
  for (const card of h.cards) card.remove();
  assert.equal(h.context.getCurrentFeedCard(), null);
});

test('an end card owns the Tab order and cannot act on the previous article', () => {
  const h = harness(3), end = h.cards.at(-1);
  delete end.dataset.id;
  h.feed.querySelectorAll = selector => selector === '.card' ? h.cards : h.cards.filter(card => card.dataset.id);
  const atlas = fs.readFileSync(new URL('../public/atlas.js', import.meta.url), 'utf8');
  const start = atlas.indexOf('function syncCardFocus(');
  vm.runInContext(atlas.slice(start, atlas.indexOf('\n{', start)), h.context);
  for (const card of h.cards) {
    card.button = {tabIndex: 0, matches: () => false, removeAttribute() { this.tabIndex = 0; }};
    card.querySelectorAll = () => [card.button];
  }
  const actions = [];
  h.context.articles[1].src = 'how';
  h.context.openAmbient = h.context.openMap = h.context.doShare = h.context.window.open = () => actions.push('opened');
  h.feed.scrollTop = end.offsetTop;
  h.context.syncCardFocus();
  assert.deepEqual(h.cards.map(card => card.button.tabIndex), [-1, -1, 0]);
  for (const key of ['l', 'r', 's', 'm', ' ', 'ArrowLeft', 'ArrowRight']) assert.equal(h.key(key).prevented, false, key);
  assert.deepEqual(actions, []);
  assert.deepEqual(h.likes, []);
  h.key('ArrowUp'); h.step();
  assert.equal(h.feed.scrollTop, h.cards[1].offsetTop);
  h.context.syncCardFocus();
  assert.deepEqual(h.cards.map(card => card.button.tabIndex), [-1, 0, -1]);
  h.key('l');
  assert.deepEqual(h.likes, ['w2']);
});

test('a sideways swipe at the top never arms a second, delayed pull to refresh', () => {
  for (const sign of [-1, 1]) {
    const h = harness(4), touch = finger(h);
    touch('start'); touch('move', 220 + sign * 42, 318);
    touch('move', 220 + sign * 148, 404); touch('end', 220 + sign * 148, 404);
    h.step(480); h.step(20);
    assert.equal(h.current(), 'w2');
    assert.deepEqual(h.likes, sign > 0 ? ['w1'] : []);
    h.tick(600);
    assert.equal(h.refreshes, 0);
  }
});

test('a second drag during a flight and an interrupted pull cannot refresh', () => {
  for (const interrupt of ['flight', 'cancel', 'multitouch', 'disabled', 'control']) {
    const h = harness(3), touch = finger(h, h.cards[0], interrupt === 'control' ? 'button' : '');
    if (interrupt === 'flight') {
      touch('start'); touch('move', 70); touch('end', 70); h.step(40);
    }
    if (interrupt === 'disabled') h.context.swipeEnabled = false;
    touch('start');
    if (['disabled', 'control'].includes(interrupt)) touch('move', 172, 315);
    touch('move', interrupt === 'disabled' || interrupt === 'control' ? 80 : 220, 410);
    if (interrupt === 'multitouch') h.dispatch('feed', 'touchstart', {touches: [{}, {}]});
    if (interrupt === 'cancel') touch('cancel');
    else touch('end');
    h.tick(700);
    assert.equal(h.refreshes, 0, interrupt);
    assert.equal(h.indicator.classList.contains('ready'), false, interrupt);
    assert.equal(h.indicator.classList.contains('loading'), false, interrupt);
  }
});

test('panning a magnified page cannot refresh the feed, even if zoom changes during a pull', () => {
  for (const phase of ['pan', 'start', 'move', 'end', 'delay', 'resize']) {
    const h = harness(3, 700, null, false, true, true), touch = finger(h);
    const viewport = h.context.window.visualViewport;
    viewport.scale = phase === 'pan' || phase === 'start' ? 2 : 1;
    touch('start');
    viewport.scale = phase === 'pan' || phase === 'move' ? 2 : 1;
    touch('move', 220, 410);
    viewport.scale = phase === 'pan' || phase === 'end' ? 2 : 1;
    touch('end', 220, 410);
    viewport.scale = ['pan', 'delay', 'resize'].includes(phase) ? 2 : 1;
    if (phase === 'resize') {
      h.dispatch('viewport', 'resize');
      viewport.scale = 1;
      h.dispatch('viewport', 'resize');
    }
    h.step(700);
    assert.equal(h.refreshes, 0, phase);
    assert.equal(h.indicator.classList.contains('loading'), false, phase);
    viewport.scale = 1;
    h.dispatch('viewport', 'resize');
    touch('start'); touch('move', 220, 410); touch('end', 220, 410);
    h.step(600);
    assert.equal(h.refreshes, 1, phase);
  }
});

test('deliberate downward pulls keep the 80 px threshold, top boundary and 600 ms delay', () => {
  for (const [top, dy, expected] of [[0, 79, 0], [0, 80, 1], [5, 95, 1], [6, 95, 0]]) {
    const h = harness(3), touch = finger(h);
    h.feed.scrollTop = top;
    touch('start'); touch('move', 229, 341); touch('move', 236, 310 + dy); touch('end', 236, 310 + dy);
    h.tick(599); assert.equal(h.refreshes, 0);
    h.tick(1); assert.equal(h.refreshes, expected);
    assert.deepEqual(h.likes, []);
  }
});

test('a pending refresh cannot replace a different source or a later interaction', () => {
  for (const next of ['reset', 'save', 'swipe']) {
    const h = harness(4), touch = finger(h);
    touch('start'); touch('move', 220, 410); touch('end', 220, 410);
    assert.equal(h.indicator.classList.contains('loading'), true);
    h.tick(390);
    if (next === 'reset') h.reset();
    if (next === 'save') {
      const button = finger(h, h.cards[0], 'button');
      button('start'); button('end');
    }
    if (next === 'swipe') { touch('start'); touch('move', 70); touch('end', 70); }
    h.tick(300);
    assert.equal(h.refreshes, 0, next);
    assert.equal(h.indicator.classList.contains('loading'), false);
  }
});

test('two left swipes 330 ms apart skip two cards without saving either one', () => {
  const h = harness(4);
  for (let i = 0; i < 2; i++) {
    const touch = finger(h, h.cards[i]);
    touch('start');
    assert.deepEqual(h.likes, [], 'starting another gesture must never save');
    h.step(40); touch('move', 65); touch('end', 65);
    h.step(270); h.step(20);
    assert.equal(h.current(), 'w' + (i + 2));
  }
  assert.deepEqual(h.likes, []);
});

test('two completed taps on the same card save once, even with a little finger jitter', () => {
  const h = harness(3), touch = finger(h);
  touch('start'); h.step(40); touch('move', 223); touch('end', 222);
  h.step(180);
  assert.equal(touch('start', 231).prevented, false);
  assert.deepEqual(h.likes, []);
  h.step(50); assert.equal(touch('end', 234).prevented, true);
  assert.deepEqual(h.likes, ['w1']);
  assert.equal(h.current(), 'w1');
});

test('a delayed double-tap removal only confirms on the original visible card after success', async () => {
  for (const state of ['confirmed', 'failed', 'scrolled', 'replaced', 'overlay']) {
    const h = harness(3), touch = finger(h), write = Promise.withResolvers(), icons = [];
    h.context.liked.set('w1', {});
    h.context.toggleLike = id => write.promise.then(ok => ok && h.context.liked.delete(id));
    h.context.uiIcon = name => name;
    h.context.document.body.appendChild = icon => icons.push(icon.className);
    touch('start'); touch('end'); h.step(100); touch('start'); touch('end');
    assert.deepEqual(icons, []);
    if (state === 'scrolled') h.feed.scrollTop = h.feed.clientHeight;
    if (state === 'replaced') h.cards[0].dataset.id = 'w3';
    if (state === 'overlay') h.overlay('burgerMenu');
    write.resolve(state !== 'failed');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.context.liked.has('w1'), state === 'failed', state);
    assert.deepEqual(icons, state === 'confirmed' ? ['heart unsaved'] : [], state);
  }
});

test('tap timing and distance limits still apply, and a flight ignores touches', () => {
  for (const [delay, x] of [[340, 220], [180, 260]]) {
    const h = harness(3), touch = finger(h);
    touch('start'); touch('end'); h.step(delay); touch('start', x); touch('end', x);
    assert.deepEqual(h.likes, []);
  }
  const h = harness(3), touch = finger(h);
  touch('start'); touch('move', 65); touch('end', 65); h.step(100);
  touch('start'); touch('end'); h.step(); h.step();
  assert.equal(h.current(), 'w2');
  assert.deepEqual(h.likes, []);
});

test('a tap cannot turn a following swipe into a save or double a right-swipe save', () => {
  for (const x of [65, 375]) {
    const h = harness(3), touch = finger(h);
    touch('start'); touch('end'); h.step(150);
    touch('start'); h.step(40); touch('move', x); touch('end', x);
    h.step(); h.step();
    assert.deepEqual(h.likes, x < 220 ? [] : ['w1']);
    assert.equal(h.current(), 'w2');
  }
});

test('discard interrupted taps, scrolls, long presses and drags that return to their start', () => {
  for (const interrupt of [
    (h, touch) => touch('cancel'),
    (h, touch) => touch('move', 220, 280),
    (h, touch) => { touch('move', 198); touch('move'); },
    (h, touch) => touch('end', 185), // No intermediate move event.
    (h, touch) => touch('end', 220, 310, 2),
    h => h.dispatch('feed', 'scroll'),
    h => h.dispatch('window', 'resize'),
    h => h.dispatch('window', 'feed-reset'),
    h => h.dispatch('document', 'touchstart', {touches: [{}, {}]}),
    h => h.step(620),
  ]) {
    const h = harness(3), touch = finger(h);
    touch('start'); touch('end'); h.step(100); touch('start');
    interrupt(h, touch); touch('end');
    assert.deepEqual(h.likes, [], String(interrupt));
  }
});

test('double taps never span cards, controls, an overlay or a cancelled first touch', () => {
  for (const control of ['button', '.acts', 'a', '[data-image-inspect]']) {
    const h = harness(3), tap = finger(h), blocked = finger(h, h.cards[0], control);
    tap('start'); tap('end'); blocked('start'); blocked('end'); tap('start'); tap('end');
    assert.deepEqual(h.likes, [], control);
  }
  const h = harness(3), tap = finger(h), next = finger(h, h.cards[1]);
  tap('start'); tap('cancel'); tap('start'); tap('end');
  h.feed.scrollTop = h.feed.clientHeight;
  next('start'); next('end');
  h.overlay('burgerMenu'); next('start'); next('end');
  assert.deepEqual(h.likes, []);
});

test('fresh swipes can take over the visible destination of a touch skip', () => {
  const anims = [], h = harness(7, 700, anims);
  for (let i = 0; i < 5; i++) {
    const card = h.cards[i], touch = finger(h, card);
    if (i) card.visualTop = 40;
    touch('start');
    assert.equal(h.current(), card.dataset.id, 'this gesture owns the visible card');
    h.step(20); touch('move', 65); touch('end', 65);
    h.step(180);
  }
  for (const anim of anims) if (!anim.cancelled) anim.playState = 'finished';
  h.step(); h.step();
  assert.equal(h.current(), 'w6');
  assert.deepEqual(h.likes, []);
  assert.equal(h.pendingFrames, 0);
  assert.equal(h.refreshes, 0);
});

test('a sideways drag starts without a jump, catches up with the finger and does nothing by itself', () => {
  for (const sign of [-1, 1]) for (const drift of [0, 3, -4]) {
    const h = harness(4, 800, [], false, true), [a, b] = h.cards, touch = finger(h, a);
    h.feed.clientWidth = 400;
    touch('start', 180, 400);
    let last = 0;
    for (const dx of [3, 6, 9, 12, 20, 29, 40, 55, 70, 85, 100]) {
      h.step(30); touch('move', 180 + sign * dx, 400 + drift);
      const {x, y} = h.spot(a), out = sign * x;
      assert.ok(out >= last && out <= dx && out - last <= 25, `${sign}/${drift}/${dx}: from ${last} to ${out}`);
      assert.equal(y, 0);
      assert.ok(Math.abs(h.spot(b).y - (800 - 2 * out)) < .51, 'the next article rises along');
      for (const n of [x, h.spot(b).y]) assert.ok(Math.abs(n * 3 - Math.round(n * 3)) < 1e-6, 'both on whole device pixels (3 to a CSS pixel here)');
      last = out;
    }
    assert.equal(last, 100, 'the article is under the finger');
    assert.equal(h.feed.scrollTop, 0);
    assert.deepEqual(h.likes, []);
    touch('cancel', 180 + sign * 100, 400 + drift); h.step(900);
    assert.equal(h.current(), 'w1');
    assert.deepEqual(h.likes, []);
    assert.ok(!a.style.transform && !b.style.transform && !a.style.zIndex);
  }
});

test('a small sideways drag stays one when the finger moves up, and a lift, reset or cancellation puts it back', () => {
  for (const sign of [-1, 1]) for (const end of ['up', 'end', 'cancel', 'reset']) {
    const h = harness(5, 800, []), [a, b] = h.cards, touch = finger(h, a);
    touch('start', 180, 400);
    for (const dx of [8, 16, 26]) { h.step(45); touch('move', 180 + sign * dx, 402); }
    assert.ok(sign * h.spot(a).x > 5 && h.spot(b).y < 800);
    if (end === 'up') {
      h.step(40); touch('move', 180 + sign * 27, 320);
      h.step(42); touch('move', 180 + sign * 27, 250);
      assert.ok(sign * h.spot(a).x > 5 && h.spot(a).y === 0);
      touch('end', 180 + sign * 27, 250);
    } else if (end === 'reset') h.reset();
    else touch(end, 180 + sign * 26, 402);
    h.step(950);
    assert.equal(h.current(), end === 'reset' ? 'w1000' : 'w1');
    assert.ok(!a.style.transform && !b.style.transform && !a.style.zIndex);
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
    assert.equal(h.locked, false);
  }
});

test('letting go of a save or skip carries straight on from the finger', () => {
  for (const sign of [-1, 1]) {
    const h = harness(4, 800, [], false, true), [a, b, c] = h.cards, touch = finger(h, a);
    h.feed.clientWidth = 400;
    touch('start', 200, 400);
    for (const dx of [30, 70, 120, 170]) { h.step(16); touch('move', 200 + sign * dx, 400); }
    const look = () => ({out: sign * h.spot(a).x, risen: 800 - h.spot(b).y});
    let last = look();
    assert.ok(last.out > 150 && Math.abs(last.risen - 2 * last.out) < .1);
    assert.equal(h.spot(c).y, 1600, 'the article after that stays put');
    assert.equal(h.feed.scrollTop, 0);
    assert.deepEqual(h.likes, []);
    touch('end', 200 + sign * 170, 400);
    assert.equal(h.feed.scrollTop, 800, 'the scroll offset moves once, at release');
    assert.deepEqual(h.likes, sign > 0 ? ['w1'] : []);
    // The finger moved at 3 px/ms. No frame stands still, turns back or leaps.
    for (let i = 0; i < 12; i++) {
      const now = look();
      assert.ok(now.out > last.out && now.out - last.out < (i ? 130 : 75), `frame ${i}: out from ${last.out} to ${now.out}`);
      assert.ok(now.risen > last.risen && now.risen <= 800, `frame ${i}: risen from ${last.risen} to ${now.risen}`);
      assert.equal(h.spot(a).y, 0, 'straight to the side');
      last = now;
      h.step(16);
    }
    h.step(1000); h.step(100);
    assert.equal(h.current(), 'w2');
    assert.ok(h.cards.every(card => !card.style.transform && !card.style.zIndex));
  }
});

test('a reversed, cancelled or refused swipe goes back, and the next drag picks the article up on its way', () => {
  for (const action of ['reverse', 'cancel', 'refuse']) {
    const h = harness(3, 800, [], false, true), a = h.cards[0], touch = finger(h, a);
    h.feed.clientWidth = 400;
    if (action === 'refuse') h.context.saveArticle = () => false;
    const path = [40, 90, 140, 150, ...(action === 'reverse' ? [130, 110] : [])];
    touch('start', 200, 400);
    for (const dx of path) { h.step(24); touch('move', 200 + dx, 400); }
    const held = h.spot(a).x;
    touch(action === 'cancel' ? 'cancel' : 'end', 200 + path.at(-1), 400);
    assert.equal(h.feed.scrollTop, 0);
    assert.deepEqual(h.likes, []);
    assert.ok(Math.abs(h.spot(a).x - held) < 45, 'no more than a frame of the finger\'s own speed');
    h.step(50);
    const back = h.spot(a).x;
    assert.ok(back > 0 && back < held, `${action}: on its way back (${back})`);
    touch('start', 300, 400); h.step(16); touch('move', 280, 400);
    const taken = h.spot(a).x;
    assert.ok(taken > 0 && taken <= back, `${action}: picked up at ${taken}`);
    for (const dx of [70, 140]) { h.step(16); touch('move', 300 - dx, 400); }
    touch('end', 160, 400); h.step(1200); h.step(100);
    assert.equal(h.current(), 'w2');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('quick saves and skips in a row each act at once on the article arriving', () => {
  const h = harness(6, 700, [], false, true);
  for (const [i, dir] of [...'RRLLR'].entries()) {
    const card = h.cards[i], next = h.cards[i + 1], sign = dir === 'R' ? 1 : -1;
    assert.equal(h.current(), card.dataset.id);
    stroke(h, card, [[20, sign * 24, 0], [20, sign * 50, 1]]); // 50 px, fast enough to count
    assert.equal(h.current(), next.dataset.id);
    const {y} = h.spot(next);
    h.step(16);
    assert.ok(h.spot(next).y < y, 'the next article rises without a pause');
    h.step(74);
  }
  h.step(1300); h.step(100);
  assert.equal(h.current(), 'w6');
  assert.deepEqual(h.likes, ['w1', 'w2', 'w5']);
  assert.equal(h.refreshes, 0);
  assert.equal(h.pendingFrames, 0);
});

test('the last landing cannot end a new drag, however long it is held', () => {
  for (const end of ['cancel', 'skip', 'save']) {
    const h = harness(4, 700, [], false, true), [a, b] = h.cards;
    stroke(h, a, [[16, -30, 0], [16, -90, 0], [16, -150, 0]]);
    h.step(80);
    const sign = end === 'save' ? 1 : -1, touch = finger(h, b);
    touch('start', 200, 400);
    for (const dx of [20, 60, 110, 145]) { h.step(16); touch('move', 200 + sign * dx, 400); }
    h.step(1300); h.tick(1300);
    assert.equal(h.current(), 'w2');
    assert.deepEqual(h.spot(b), {x: sign * 145, y: 0}, 'it has arrived under the finger, which still holds it');
    assert.deepEqual(h.likes, []);
    touch(end === 'cancel' ? 'cancel' : 'end', 200 + sign * 145, 400);
    h.step(1300); h.step(100);
    assert.equal(h.current(), end === 'cancel' ? 'w2' : 'w3');
    assert.deepEqual(h.likes, end === 'save' ? ['w2'] : []);
    assert.ok(h.cards.every(card => !card.style.transform && !card.style.zIndex));
    assert.equal(h.refreshes, 0);
    assert.equal(h.pendingFrames, 0);
  }
});

test('a swipe during a skip acts on the article arriving, unless something stands in the way', () => {
  for (const why of ['', 'other', 'outgoing', 'button', 'changed', 'blocked', 'disabled']) {
    const h = harness(5, 700, [], false, true), [a, b, c] = h.cards;
    stroke(h, a, [[16, -30, 0], [16, -90, 0], [16, -150, 0]]);
    h.step(80);
    if (why === 'blocked') h.overlay('burgerMenu');
    if (why === 'disabled') h.context.swipeEnabled = false;
    // Wherever the finger lands: articles are changing places under it.
    const touch = finger(h, {other: c, outgoing: a}[why] || b, why === 'button' ? 'button' : '');
    touch('start', 150, 400);
    for (const dx of [20, 70]) { h.step(16); touch('move', 150 + dx, 400); }
    if (why === 'changed') b.dataset.id = 'w22';
    h.step(16); touch('move', 290, 400);
    touch('end', 290, 400);
    h.step(1300); h.step(100);
    const acts = !['changed', 'blocked', 'disabled'].includes(why);
    assert.equal(h.current(), acts ? 'w3' : b.dataset.id, why);
    assert.deepEqual(h.likes, acts ? ['w2'] : [], why);
  }
});

test('a finger that arrives during a rise needs a whole swipe of its own', () => {
  for (const action of ['tap', 'short', 'cancel', 'reverse', 'skip', 'save']) {
    const h = harness(4, 700, [], false, true), [a, b] = h.cards;
    stroke(h, a, [[16, -30, 0], [16, -90, 0], [16, -150, 0]]);
    h.step(115);
    if (action === 'tap') stroke(h, b, []);
    if (action === 'short') stroke(h, b, [[60, -25, 0], [60, -50, 0], [60, -75, 0]], {rest: 200});
    if (action === 'cancel') stroke(h, b, [[16, -50, 0], [16, -150, 0]], {lift: 'cancel'});
    if (action === 'reverse') stroke(h, b, [[16, 50, 0], [16, 130, 0], [16, 90, 0], [16, 30, 0]]);
    if (action === 'skip') stroke(h, b, [[16, -40, 0], [16, -110, 0]]);
    if (action === 'save') stroke(h, b, [[16, 40, 0], [16, 110, 0]]);
    h.step(1300); h.step(100);
    assert.equal(h.current(), action === 'skip' || action === 'save' ? 'w3' : 'w2', action);
    assert.deepEqual(h.likes, action === 'save' ? ['w2'] : [], action);
    assert.equal(h.pendingFrames, 0, action);
    assert.equal(h.refreshes, 0, action);
  }
});

test('taking hold in the middle of two skips moves nothing on screen by itself', () => {
  for (const [dx, dy] of [[-20, 0], [0, -12]]) {
    const h = harness(5, 700, [], false, true), cards = h.cards.slice(0, 3), look = () => cards.map(h.spot);
    for (const card of cards.slice(0, 2)) { stroke(h, card, [[16, -30, 0], [16, -90, 0], [16, -150, 0]]); h.step(90); }
    const first = look(), touch = finger(h, cards[2]);
    assert.ok(first[2].y > 24, 'the second skip is still under way');
    touch('start', 200, 500);
    assert.deepEqual(look(), first, 'a touch alone changes nothing');
    h.step(16);
    const before = look();
    touch('move', 200 + dx, 500 + dy);
    // Each article goes on by about a frame of the motion it already had.
    for (const [i, now] of look().entries()) for (const axis of ['x', 'y']) {
      const step = before[i][axis] - first[i][axis], taken = now[axis] - before[i][axis];
      assert.ok(taken * step >= 0 && Math.abs(taken) <= Math.abs(step) + 2, `${dx}/${i}/${axis}: ${taken} after ${step}`);
    }
    assert.equal(h.current(), 'w3');
    touch('cancel', 200 + dx, 500 + dy); h.step(1300);
    assert.equal(h.current(), 'w3');
    assert.deepEqual(h.likes, []);
  }
});

test('a skip at the end of the feed keeps its article and never replays when more arrive', () => {
  const h = harness(2, 700, [], false, true), skip = [[16, -40, 0], [16, -120, 0]];
  stroke(h, h.cards[0], skip); h.step(500);
  stroke(h, h.cards[1], skip);
  assert.equal(h.current(), 'w2');
  h.supply(1);
  h.context.ensureFeedAhead();
  h.step(1200); h.tick(1200);
  assert.equal(h.current(), 'w2');
  assert.deepEqual(h.likes, []);
  assert.equal(h.pendingFrames, 0);
  stroke(h, h.cards[1], skip); h.step(1200);
  assert.equal(h.current(), 'w3');
});

test('a different finger or replacement article cannot complete a swipe', () => {
  for (const action of ['move', 'end', 'article', 'resize', 'source']) {
    const h = harness(4), a = finger(h), b = finger(h, h.cards[1]);
    a('start'); a('move', 60); a('end', 60);
    h.step(80); h.cards[1].visualTop = 50;
    b('start'); b('move', 365);
    if (action === 'move') b('move', 370, 310, 2);
    if (action === 'article') h.cards[1].dataset.id = 'w3';
    if (action === 'resize') h.dispatch('window', 'resize');
    if (action === 'source') h.reset();
    b('end', 365, 310, action === 'end' ? 2 : 1);
    h.step(); h.step();
    assert.equal(h.feed.scrollTop, action === 'source' ? 0 : 700);
    assert.deepEqual(h.likes, []);
    assert.equal(vm.runInContext('feedMotionLocked', h.context), false);
  }
});

test('the landing scroll preserves two intentional taps on B, but a user scroll cancels them', () => {
  for (const scroll of [0, 4]) {
    const h = harness(4), a = finger(h), b = finger(h, h.cards[1]);
    a('start'); a('move', 60); a('end', 60);
    h.step(80); h.cards[1].visualTop = 4;
    b('start'); b('end');
    h.feed.scrollTop += scroll;
    h.dispatch('feed', 'scroll');
    h.step(135); b('start'); b('end');
    assert.equal(h.current(), 'w2');
    assert.deepEqual(h.likes, scroll ? [] : ['w2']);
  }
});

test('a photo can be tapped once its article has all but landed, and a swipe can start on it at any time', () => {
  for (const gesture of ['tap', 'early tap', 'swipe', 'early swipe']) {
    const h = harness(4, 700, [], false, true), [a, b] = h.cards;
    stroke(h, a, [[16, -40, 0], [16, -120, 0]]);
    h.step(gesture.startsWith('early') ? 60 : 460);
    const photo = finger(h, b, '[data-image-inspect]'), top = h.feed.scrollTop;
    photo('start', 220, 310); h.step(20);
    photo('move', 216, 310);
    if (gesture.endsWith('swipe')) for (const x of [170, 90]) { h.step(16); photo('move', x, 310); }
    const lift = photo('end', gesture.endsWith('swipe') ? 90 : 216, 310);
    if (gesture.endsWith('tap')) {
      assert.equal(h.feed.scrollTop, top, 'the photo stays under the finger');
      assert.equal(lift.prevented, gesture === 'early tap', gesture + ': opens only what was there to aim at');
    }
    h.step(1200);
    assert.equal(h.current(), gesture.endsWith('swipe') ? 'w3' : 'w2');
    assert.deepEqual(h.likes, []);
  }
});

function finalArticle(kind, reduced = false) {
  const h = harness(2, 700, [], reduced, true), end = h.cards[1];
  h.context.articles.pop();
  delete end.dataset.id;
  end.classList.add(kind === 'library' ? 'library-end' : 'travel-end');
  h.context.travelExhausted = kind === 'travel';
  h.feed.querySelector = selector => selector === '.travel-end' && kind !== 'library' ? end : null;
  h.feed.querySelectorAll = selector => selector === '.card' ? h.cards : [h.cards[0]];
  return h;
}

test('saving the final guide or library article confirms the save before advancing to the end card', () => {
  for (const kind of ['travel', 'library']) for (const reduced of [false, true]) {
    for (const gesture of ['swipe', 'key', 'skip']) {
      const h = finalArticle(kind, reduced);
      if (gesture === 'swipe') stroke(h, h.cards[0], [[20, 40, 0], [20, 90, 0], [20, 140, 0]]);
      else h.key(gesture === 'key' ? 'ArrowRight' : 'ArrowLeft');
      h.step(1500);
      assert.deepEqual(h.likes, gesture === 'skip' ? [] : ['w1'], kind + ' ' + gesture);
      assert.equal(h.context.getCurrentFeedCard('.card'), h.cards[1]);
      assert.equal(h.locked, false);
    }
  }
});

test('the last article stays put during a pending or failed save and while more guides load', async () => {
  for (const kind of ['travel', 'library']) for (const success of [false, true]) {
    const h = finalArticle(kind), write = Promise.withResolvers();
    h.context.toggleLike = id => write.promise.then(ok => {
      if (ok) h.context.liked.set(id, {});
      return ok;
    });
    h.key('ArrowRight');
    h.step(1200);
    assert.equal(h.feed.scrollTop, 0);
    write.resolve(success);
    await new Promise(setImmediate);
    h.step(1200);
    assert.equal(h.feed.scrollTop, success ? 700 : 0);
  }
  const h = finalArticle('loading');
  h.key('ArrowRight');
  h.step(1200);
  assert.deepEqual(h.likes, []);
  assert.equal(h.feed.scrollTop, 0);
});

test('a confirmed IndexedDB-only swipe advances without submitting the same save again', async () => {
  for (const kind of ['article', 'travel', 'library']) {
    const h = kind === 'article' ? harness(2, 700, [], false, true) : finalArticle(kind);
    const write = Promise.withResolvers();
    let puts = 0;
    // Use the real save path. A copy held only in IndexedDB is deliberately
    // eligible for a new explicit save, even though this one just succeeded.
    Object.assign(h.context, {
      refreshSavedState() {}, saveLiked: () => false, clearRemoval: () => true, showLike() {},
      IDB: {put() { return ++puts === 1 ? write.promise : new Promise(() => {}); }},
    });
    vm.runInContext(source.slice(source.indexOf('function saveArticle('), source.indexOf('function likeFailed(')), h.context);
    stroke(h, h.cards[0], [[20, 40, 0], [20, 90, 0], [20, 140, 0]]);
    h.step(1200);
    assert.equal(h.feed.scrollTop, 0);
    write.resolve(true);
    await new Promise(setImmediate);
    h.step(1200);
    assert.equal(puts, 1, kind);
    assert.ok(h.context.liked.has('w1'));
    assert.equal(h.context.getCurrentFeedCard('.card'), h.cards[1]);
  }
});

test('leaving the tab or paging away and back supersedes a pending swipe without cancelling the save', async () => {
  for (const interruption of ['hidden', 'page']) {
    const h = harness(3, 700, [], false, true), write = Promise.withResolvers();
    h.context.toggleLike = id => write.promise.then(ok => {
      if (ok) h.context.liked.set(id, {});
      return ok;
    });
    h.key('ArrowRight');
    h.step(1200);
    if (interruption === 'hidden') {
      h.context.document.hidden = true;
      h.dispatch('document', 'visibilitychange');
      h.context.document.hidden = false;
      h.dispatch('document', 'visibilitychange');
    } else {
      h.key('ArrowDown'); h.step(1200);
      assert.equal(h.feed.scrollTop, 700);
      h.key('ArrowUp'); h.step(1200);
    }
    assert.equal(h.feed.scrollTop, 0);
    write.resolve(true);
    await new Promise(setImmediate);
    h.step(1200);
    assert.ok(h.context.liked.has('w1'));
    assert.equal(h.feed.scrollTop, 0, interruption);
  }
});

test('a swipe at an empty tail retains the current card and asks for supply', () => {
  const h = harness(1);
  h.key('ArrowLeft');
  assert.equal(h.ensureCalls, 1);
  assert.equal(h.pendingFrames, 0);
  assert.equal(h.feed.scrollTop, 0);
  assert.notEqual(h.cards[0].style.visibility, 'hidden');
  assert.equal(vm.runInContext('feedMotionLocked', h.context), false);
});

test('a prepared next card is appended before a swipe and history remains visible', () => {
  const h = harness(1); h.supply(1);
  h.key('ArrowLeft'); h.step(); h.step();
  assert.equal(h.current(), 'w2');
  assert.ok(!h.cards[0].style.opacity && !h.cards[0].style.visibility && !h.cards[0].style.transform);
  assert.equal(h.locked, false);
});

test('rapid duplicate gestures cannot overlap, move backward, or hide the final card', () => {
  const h = harness(40);
  for (let i = 1; i < 40; i++) {
    h.key('ArrowLeft');
    for (let repeat = 0; repeat < 20; repeat++) h.key(repeat % 2 ? 'ArrowLeft' : 'ArrowUp');
    h.step(); h.step();
    assert.equal(h.current(), 'w' + (i + 1));
  }
  h.key('ArrowLeft'); h.step();
  assert.equal(h.current(), 'w40');
  assert.equal(h.cards.length,13,'continuous swipes retire old cards even without an idle pause');
  assert.equal(h.context.articles.length,13);
  assert.ok(h.cards.every(card => card.style.visibility !== 'hidden'));
});

test('pruning retains the visible article and its precise position', () => {
  const h = harness(40);
  h.feed.scrollTop = 29 * 700 + 47;
  const current = h.current();
  vm.runInContext('pruneOldCards()', h.context);
  assert.equal(h.cards.length, 23);
  assert.equal(h.current(), current);
  assert.equal(h.feed.scrollTop, 12 * 700 + 47);
});

test('pruning cannot change flight geometry', () => {
  const h = harness(40, 700, []); h.feed.scrollTop = 29 * 700;
  h.key('ArrowLeft'); h.step(300);
  vm.runInContext('pruneOldCards()', h.context);
  assert.equal(h.cards.length, 40);
  h.step(); h.step();
  assert.equal(h.current(), 'w31');
});

test('a reset cancels old animation frames before they can move a new feed', () => {
  const h = harness(3);
  h.key('ArrowLeft'); h.step(100);
  h.reset(); h.step(); h.step();
  assert.equal(h.current(), 'w1000');
  assert.equal(h.feed.scrollTop, 0);
  assert.equal(h.pendingFrames, 0);
  assert.equal(vm.runInContext('feedMotionLocked', h.context), false);
});

test('a key press plays its whole swipe as compositor animations and lands in one go', () => {
  const anims = [], h = harness(3, 700, anims), [a, b] = h.cards;
  h.key('ArrowLeft');
  const count = anims.length;
  assert.equal(h.feed.scrollTop, 700, 'the scroll offset moves once, as it starts');
  assert.equal(h.pendingFrames, 0, 'no script runs while it plays');
  // The article sets off at once, straight to the side, and the next one with it.
  h.step(50);
  assert.ok(h.spot(a).x < -50 && h.spot(b).y < 660, 'nothing waits for the label');
  h.step(150);
  assert.ok(h.spot(a).x < -400 && h.spot(a).y === 0);
  assert.ok(h.spot(b).x === 0 && h.spot(b).y < 350);
  h.step(1000);
  assert.equal(anims.length, count);
  assert.ok(anims.every(anim => anim.cancelled || anim.el === h.plate), 'nothing is left in place after landing');
  assert.ok(h.cards.every(card => !card.style.transform && !card.style.zIndex));
  assert.equal(h.current(), 'w2');
  assert.equal(h.locked, false);
});

// What the plate in the middle of the window says, once it has a name to show.
const says = ({plate}) => plate.dataset.way && `${plate.dataset.way}${plate.classList.contains('sure') ? '!' : '?'}`;

test('an arrow key names the save or skip in the middle of the window, long enough to read', () => {
  for (const [key, name, likes] of [['ArrowRight', 'save!', ['w1']], ['ArrowLeft', 'skip!', []]]) for (const reduced of [false, true]) {
    const anims = [], h = harness(6, 700, anims, reduced), shown = () => anims.filter(anim => anim.el === h.plate);
    h.key(key);
    assert.equal(says(h), name);
    const [{frames, options: {duration}}] = shown(), full = frames.filter(frame => frame.opacity === 1);
    assert.ok(full[0].offset * duration <= 120, 'it is there right away');
    assert.ok((full.at(-1).offset - full[0].offset) * duration >= 450, 'and stays');
    assert.ok(frames[0].opacity === 0 && frames.at(-1).opacity === 0 && duration <= 900, 'then it is gone');
    assert.equal(frames.some(frame => frame.transform), !reduced, 'with reduced motion it only fades');
    // The same again before it has gone: it stays where it is. The other one replaces it.
    h.step(420); h.key(key);
    assert.equal(shown()[1].frames[0].opacity, 1);
    assert.ok(shown()[0].cancelled);
    h.step(420); h.key(key === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight');
    assert.equal(says(h), key === 'ArrowRight' ? 'skip!' : 'save!');
    assert.equal(shown()[2].frames[0].opacity, 0);
    assert.deepEqual(h.likes.slice(0, 1), likes.length ? likes : ['w3']);
  }
});

test('the article follows a sideways trackpad swipe, and leaves only once it has gone far enough', () => {
  for (const sign of [1, -1]) {
    const h = harness(5, 700, []), [a] = h.cards, name = sign > 0 ? 'save' : 'skip';
    // Fingers moving right scroll to the left.
    const swipe = (...steps) => { for (const px of steps) { h.dispatch('feed', 'wheel', {deltaX: -sign * px, deltaY: 1}); h.step(16); } };
    swipe(2, 3);
    assert.equal(h.spot(a).x, 0, 'too little to tell');
    let last = 0;
    for (let i = 0; i < 7; i++) {
      swipe(10);
      const x = h.spot(a).x * sign;
      assert.ok(x > last && x - last < 13, `it follows without a jump (${last} to ${x})`);
      last = x;
    }
    assert.equal(says(h), name + '?', 'the plate says what will happen');
    assert.ok(h.plate.style.opacity > .5 && h.plate.style.opacity < 1);
    // The fingers lift: it goes back, and nothing is saved or skipped.
    h.step(170); h.step(1000);
    assert.deepEqual(h.spot(a), {x: 0, y: 0});
    assert.equal(h.current(), 'w1');
    assert.equal(+h.plate.style.opacity, 0);
    assert.equal(h.locked, false);
    // There and back is no swipe either, unless it goes on to the other side.
    swipe(30, 40, -30, -35);
    assert.ok(Math.abs(h.spot(a).x) < 5);
    assert.equal(h.current(), 'w1');
    swipe(-40, -45, -40);
    assert.equal(h.current(), 'w2');
    assert.equal(says(h), sign > 0 ? 'skip!' : 'save!');
    assert.deepEqual(h.likes, sign > 0 ? [] : ['w1']);
  }
});

test('a trackpad flick carries the article off at the speed of the fingers', () => {
  const h = harness(4, 700, []), [a] = h.cards;
  for (const px of [6, 20, 34, 40]) { h.dispatch('feed', 'wheel', {deltaX: -px}); h.step(16); }
  const [x1] = [h.spot(a).x]; h.step(16);
  assert.equal(h.current(), 'w2');
  assert.ok(h.spot(a).x - x1 > 25, `no stop on the way (${h.spot(a).x - x1} px in a frame)`);
  for (let i = 0; i < 40; i++) { h.dispatch('feed', 'wheel', {deltaX: -40 * Math.exp(-i / 9)}); h.step(16); }
  h.step(1000);
  assert.equal(h.current(), 'w2', 'the momentum after it moves nothing more');
  assert.deepEqual(h.likes, ['w1']);
});

test('a wheel that tilts saves or skips in one step, and the article sets off from rest', () => {
  for (const sign of [1, -1]) {
    const h = harness(4, 700, []), [a] = h.cards;
    h.dispatch('feed', 'wheel', {deltaX: -sign * 120}); h.step(16);
    assert.ok(Math.abs(h.spot(a).x) < 40, `it does not jump (${h.spot(a).x} px)`);
    assert.equal(says(h), sign > 0 ? 'save!' : 'skip!');
    h.step(1200);
    assert.equal(h.current(), 'w2');
    assert.deepEqual(h.likes, sign > 0 ? ['w1'] : []);
  }
});

test('the plate says what letting go of the mouse will do, and touches leave it alone', () => {
  const h = harness(4, 700, []), card = h.cards[0], target = {closest: selector => selector === '.card' ? card : null};
  const to = x => { h.step(16); h.dispatch('document', 'mousemove', {clientX: 400 + x, clientY: 300, target}); return says(h); };
  h.dispatch('document', 'mousedown', {button: 0, clientX: 400, clientY: 300, target});
  assert.deepEqual([12, 60, 95, 140, 70, -30, -95].map(to), ['save?', 'save?', 'save!', 'save!', 'save?', 'skip?', 'skip!']);
  to(-50); h.step(300); h.dispatch('document', 'mouseup', {target}); h.step(1000);
  assert.equal(h.current(), 'w1');
  assert.equal(+h.plate.style.opacity, 0, 'it goes when the article goes back');
  const anims = [], touch = harness(4, 700, anims, false, true);
  stroke(touch, touch.cards[0], [[16, 40, 0], [16, 90, 0], [16, 150, 0]]);
  touch.step(1200);
  assert.deepEqual(touch.likes, ['w1']);
  assert.equal(says(touch), undefined);
  assert.ok(!anims.some(anim => anim.el === touch.plate));
});

test('wheel and key input cannot fight a swipe animation', () => {
  const h = harness(4, 700, []), b = h.cards[1];
  h.key('ArrowLeft'); h.step(300);
  const before = h.spot(b);
  assert.equal(h.dispatch('feed', 'wheel', {deltaY: 300}).prevented, true);
  for (const key of ['ArrowDown', 'ArrowRight']) assert.equal(h.key(key).prevented, true);
  assert.deepEqual(h.spot(b), before);
  assert.equal(h.feed.scrollTop, 700);
  h.step(); h.step();
  assert.equal(h.current(), 'w2');
  assert.deepEqual(h.likes, []);
});

test('resize does not prune the reading anchor using the previous screen height', () => {
  const h = harness(60, 368);
  const anchor = h.cards[24];
  // Card heights have changed, but the scroll offset still belongs to portrait.
  h.feed.scrollTop = 24 * 867;
  h.dispatch('window', 'resize');
  assert.ok(anchor.isConnected);
  h.feed.scrollTop = anchor.offsetTop;
  vm.runInContext('pruneOldCards()', h.context);
  assert.equal(h.current(), 'w25');
  assert.equal(h.cards.indexOf(anchor), 12);
});

test('navigation uses actual card geometry when mobile viewport height differs', () => {
  const h = harness(30, 640); h.feed.scrollTop = 20 * 640;
  assert.equal(h.current(), 'w21');
  h.key('ArrowDown');
  assert.equal(h.feed.scrollTop, 21 * 640);
  assert.equal(h.current(), 'w22');
});


test('one vertical wheel gesture can move only to the adjacent page, including its momentum', () => {
  for (const sign of [-1, 1]) {
    for (const [deltaMode, amount] of [[0, 3100], [1, 135], [2, 3]]) {
      const h = harness(8);
      h.feed.scrollTop = 3 * 700;
      const scroll = delta => h.dispatch('feed', 'wheel', {deltaMode, deltaY: sign * delta});
      assert.ok(scroll(amount).prevented);
      assert.equal(h.current(), 'w' + (4 + sign));
      for (let i = 0; i < 24; i++) {
        h.tick(35);
        assert.ok(scroll(amount / (i + 1)).prevented);
        assert.equal(h.current(), 'w' + (4 + sign));
      }
      h.tick(260);
      assert.ok(scroll(amount).prevented);
      assert.equal(h.current(), 'w' + (4 + 2 * sign));
      assert.deepEqual(h.likes, []);
    }
  }
});

// A Mac trackpad flick: the fingers' own events speed up, then the momentum
// tail slows down for a second or more (16 ms apart, unless `gaps` says not).
function trackpad(h, sign, {ramp = [2, 8, 20, 40], peak = 60, tail = 45, gaps = {}} = {}) {
  const deltas = [...ramp, ...Array.from({length: tail}, (_, i) => Math.max(1, peak * Math.exp(-i / 18)))];
  for (const [i, delta] of deltas.entries()) {
    h.dispatch('feed', 'wheel', {deltaY: sign * delta});
    h.tick(gaps[i] ?? 16);
  }
}

test('a Mac trackpad swipe inside the last one\'s momentum moves on again', () => {
  for (const sign of [1, -1]) {
    const h = harness(12);
    h.feed.scrollTop = 5 * 700;
    trackpad(h, sign);
    assert.equal(h.current(), 'w' + (6 + sign), 'one flick and its tail move one article');
    trackpad(h, sign);
    assert.equal(h.current(), 'w' + (6 + 2 * sign), 'a second flick inside the tail moves another');
    trackpad(h, sign, {tail: 90});
    assert.equal(h.current(), 'w' + (6 + 3 * sign), 'a long tail still moves just one');
    assert.deepEqual(h.likes, []);
  }
});

test('a momentum tail stays one gesture when its events arrive merged or late', () => {
  const flickTail = [2, 8, 20, 40, 60, 57, 54, 51, 48, 46, 43, 41, 39, 37, 35, 33, 31, 30, 28, 27, 25, 24, 22, 21, 20];
  // A busy main thread merges six momentum events into one, 96 ms after the last.
  const merged = harness(12);
  merged.feed.scrollTop = 5 * 700;
  const sums = [...flickTail.slice(0, 10), flickTail.slice(10, 16).reduce((a, b) => a + b), ...flickTail.slice(16)];
  for (const [i, delta] of sums.entries()) {
    merged.dispatch('feed', 'wheel', {deltaY: delta});
    merged.tick(i === 9 ? 96 : 16);
  }
  assert.equal(merged.current(), 'w7', 'merged momentum');
  // Or holds them back and delivers them together, each with its own time.
  const late = harness(12);
  late.feed.scrollTop = 5 * 700;
  const start = late.context.performance.now();
  for (const [i, delta] of flickTail.entries()) {
    late.dispatch('feed', 'wheel', {deltaY: delta, timeStamp: start + 1 + i * 16});
    late.tick(i >= 9 && i < 15 ? (i === 9 ? 96 : 1) : i === 15 ? 16 + 96 - 5 : 16);
  }
  assert.equal(late.current(), 'w7', 'momentum delivered late');
  // A slow drag that ends in a flick is still one gesture.
  const slow = harness(12);
  slow.feed.scrollTop = 5 * 700;
  trackpad(slow, 1, {ramp: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 12, 20], peak: 24, tail: 40});
  assert.equal(slow.current(), 'w7', 'slow drag, then a flick');
});

test('turning back inside a trackpad flick\'s momentum goes back', () => {
  const h = harness(12);
  h.feed.scrollTop = 5 * 700;
  trackpad(h, 1, {tail: 12});
  assert.equal(h.current(), 'w7');
  // A reversed swipe cuts into the tail with no pause.
  for (const delta of [-3, -9, -18, -30]) { h.dispatch('feed', 'wheel', {deltaY: delta}); h.tick(16); }
  assert.equal(h.current(), 'w6');
  // A few pixels back as the fingers lift do not count.
  const lift = harness(12);
  lift.feed.scrollTop = 5 * 700;
  trackpad(lift, 1, {ramp: [2, 8, 20, 40, -3, -2], tail: 30});
  assert.equal(lift.current(), 'w7');
});

test('a thumb resting on a glide is not a long press; at rest it opens Ambient Mode', () => {
  const anims = [], h = harness(6, 800, anims, false, true);
  const ambient = () => h.context.document.getElementById('ambientOverlay').classList.contains('open');
  flick(h, h.cards[0], 1);
  h.step(100);
  const rest = finger(h, h.cards[0]);
  rest('start', 200, 300);
  h.tick(700);
  assert.equal(ambient(), false, 'no Ambient Mode for the article gliding away');
  h.step(1200);
  rest('end', 200, 300);
  h.tick(100);
  assert.equal(h.current(), 'w2');
  const press = finger(h, h.cards[1]);
  press('start', 200, 300);
  h.tick(700);
  assert.equal(ambient(), true, 'a long press on the article at rest opens it');
});

test('photos keep loading ahead through a run of flicks that never lands', () => {
  const h = harness(12, 800, [], false, true), at = [];
  h.context.preloadQueueImages = () => at.push(h.current());
  for (let i = 0; i < 5; i++) {
    flick(h, h.cards.find(card => card.dataset.id === h.current()), 1);
    h.tick(80); h.step(200);
  }
  assert.ok(new Set(at).size >= 4, `asked again as the run moves on (${at})`);
});

test('a run of re-flicks builds a few articles at a time instead of running out', () => {
  const anims = [], h = harness(6, 800, anims, false, true), build = h.context.ensureFeedAhead, limits = [];
  let left = 40;
  h.context.ensureFeedAhead = (limit = Infinity) => {
    limits.push(limit);
    const n = Math.min(limit, left); left -= n; h.supply(n); build();
  };
  let target = h.cards[0], least = Infinity;
  for (let i = 0; i < 14; i++) {
    flick(h, target, 1);
    target = h.cards.find(card => card.dataset.id === h.current());
    least = Math.min(least, h.cards.length - 1 - h.cards.indexOf(target));
    h.tick(80); h.step(200);
  }
  assert.ok(least >= 1, 'there is always an article after the destination');
  assert.ok(limits.length && limits.every(limit => limit <= 4), `glides build at most 4 at a time (${limits})`);
  h.step(1200); h.tick(100);
  assert.ok(limits.at(-1) > 4, 'the landing fills up the rest');
});

function startUp(h) {
  const first = finger(h);
  first('start', 200, 500); h.step(70);
  first('move', 200, 310);
  h.feed.scrollTop = 180; h.dispatch('feed', 'scroll');
  first('end', 200, 310);
  // The compositor can advance before the first script frame is delivered.
  h.tick(55);
  h.feed.scrollTop = 280; h.dispatch('feed', 'scroll');
}

function changeFeedHeight(h, height) {
  h.feed.clientHeight = height;
  h.dispatch('window', 'resize');
}

test('rotation, zoom, a hidden page, dialogs and a replaced feed leave no motion behind', () => {
  for (const mode of ['rotate', 'zoom', 'hidden', 'dialog', 'cancel', 'reset']) {
    const anims = [], h = harness(5, 800, anims, false, true);
    flick(h, h.cards[0], 1); h.step(60);
    if (mode === 'rotate') h.context.window.innerWidth = 610;
    if (mode === 'zoom') h.context.window.visualViewport = {scale:2};
    if (mode === 'hidden') { h.context.document.hidden = true; h.dispatch('document', 'visibilitychange'); }
    if (mode === 'dialog') h.overlay('reader', true, true);
    if (mode === 'cancel') stroke(h, h.cards[0], [], {lift: 'cancel'});
    if (mode === 'reset') h.reset();
    // Hiding the page lands at once. After that atlas.js looks after resizes.
    if (mode !== 'hidden') changeFeedHeight(h, 740);
    const top = h.feed.scrollTop;
    assert.equal(top, mode === 'reset' ? 0 : h.feed.clientHeight, mode + ': on the article it was heading for');
    assert.ok(anims.every(anim => anim.cancelled), mode);
    h.step(900);
    assert.equal(h.feed.scrollTop, top, mode);
    assert.ok(h.cards.every(card => !card.style.transform), mode);
    assert.ok(!h.feed.style.scrollSnapType && !h.gliding && !h.locked, mode);
  }
});

test('a diagonal start still allows an intentional save or skip', () => {
  for (const sign of [-1, 1]) {
    const h = harness(5, 600);
    startUp(h); h.feed.scrollTop = 600;
    const touch = finger(h, h.cards[1]);
    touch('start', 200, 500);
    h.step(30); touch('move', 200 + sign * 13, 483);
    h.step(45); touch('move', 200 + sign * 70, 479);
    h.step(50); touch('move', 200 + sign * 137, 466);
    touch('end', 200 + sign * 137, 466);
    h.step(900); h.step(20);
    assert.equal(h.current(), 'w3');
    assert.deepEqual(h.likes, sign > 0 ? ['w2'] : []);
    assert.equal(h.refreshes, 0);
  }
});

test('a busy page delays a glide; it never skips ahead to where it should have been', () => {
  const anims = [], h = harness(6, 800, anims, false, true), b = h.cards[1];
  flick(h, h.cards[0], 1);
  // The page is busy, so the browser starts the animations 120 ms late.
  const late = h.context.performance.now() + 120, playing = liveAnims(anims), {duration} = playing[0].options;
  for (const anim of playing) { anim.startTime = null; anim.began = Infinity; }
  h.step(120);
  for (const anim of playing) anim.startTime = anim.began = late;
  h.step(80);
  // A finger finds the feed where the late glide has brought it.
  const touch = finger(h, b), first = h.spot(b).y;
  touch('start', 200, 500); h.step(16);
  const before = h.spot(b).y;
  touch('move', 200, 488);
  const taken = before - h.spot(b).y;
  assert.ok(taken >= -3 && taken <= first - before + 3, `it takes over at ${h.spot(b).y} after ${before}`);
  touch('cancel', 200, 488); h.step(1200);
  // Without a finger the landing waits just as long.
  const again = [], g = harness(6, 800, again, false, true);
  flick(g, g.cards[0], 1);
  const start = g.context.performance.now() + 120;
  for (const anim of liveAnims(again)) anim.startTime = start;
  g.step(duration + 60);
  assert.equal(g.gliding, true);
  g.step(100);
  assert.equal(g.gliding, false);
  assert.equal(g.current(), 'w2');
});

test('a diagonal stroke always does something: it scrolls without saving, or straightens out into a save or skip', () => {
  for (const sign of [-1, 1]) for (const level of [false, true]) {
    const h = harness(4, 700, [], false, true), a = h.cards[0];
    stroke(h, a, level
      ? [[13,17],[15,19],[16,20],[17,21],[18,22],[19,23],[45,25],[72,27]].map(([dx, up]) => [20, sign * dx, -up])
      : [[14,18],[29,37],[35,45],[38,49],[40,51],[44,56]].map(([dx, up]) => [16, sign * dx, -up]));
    h.step(100);
    const {x, y} = h.spot(a);
    assert.ok(level ? sign * x > 100 && Math.abs(y) < 10 : x === 0 && y < -100, `${sign}/${level}: ${x}, ${y}`);
    h.step(900); h.step(100);
    assert.equal(h.current(), 'w2');
    assert.deepEqual(h.likes, level && sign > 0 ? ['w1'] : []);
    assert.equal(h.refreshes, 0);
  }
});

test('a touch during a glide moves on only with a stroke of its own, and never by two articles', () => {
  const up = [[16, 0, -60], [16, 0, -140], [16, 0, -220]];
  for (const [mode, path, article, options] of [
    ['tap', [], 'w2'],
    ['twitch', [[30, 0, -9]], 'w2'],
    ['flick', up, 'w3'],
    ['slow drag of a third of a page', up, 'w3', {rest: 250}],
    ['up and quickly back', [...up, [16, 0, -120], [16, 0, -30]], 'w2'],
    ['quickly down', [[16, 0, 40], [16, 0, 110]], 'w1'],
    ['short and cancelled', [[16, 0, -40], [16, 0, -80]], 'w2', {lift: 'cancel'}],
  ]) for (const wait of [40, 200, 420]) {
    const h = harness(5, 600, [], false, true);
    flick(h, h.cards[0], 1); h.step(wait);
    stroke(h, h.cards[1], path, {from: [200, 550], ...options});
    h.step(1200);
    assert.equal(h.current(), article, `${mode} after ${wait} ms`);
    assert.deepEqual(h.likes, [], mode);
  }
  const tail = harness(2, 600, [], false, true);
  flick(tail, tail.cards[0], 1); tail.step(60); flick(tail, tail.cards[1], 1); tail.step(1200);
  assert.equal(tail.current(), 'w2', 'the last article stays');
});

test('rightward natural trackpad swipe likes once despite a long momentum tail',()=>{
 const h=harness(5);
 for(let i=0;i<40;i++) {h.dispatch('feed','wheel',{deltaX:-12,deltaY:1});h.step(40);}
 assert.equal(h.current(),'w2');assert.deepEqual(h.likes,['w1']);
 h.step(300);h.dispatch('feed','wheel',{deltaX:100,deltaY:0});h.step();h.step();
 assert.equal(h.current(),'w3');assert.deepEqual(h.likes,['w1']);
});
test('vertical wheels page without saving, while pinch zoom, small gestures and disabled swiping do not act',()=>{
 for(const event of [{deltaX:2,deltaY:100},{deltaX:120,ctrlKey:true},{deltaX:20,deltaY:0}]){
 const h=harness(3);const e=h.dispatch('feed','wheel',event);h.step();
 assert.equal(h.current(),event.deltaY===100?'w2':'w1');assert.equal(h.likes.length,0);
 if(event.ctrlKey)assert.equal(e.prevented,false);
 }
 const h=harness(3);h.context.swipeEnabled=false;h.dispatch('feed','wheel',{deltaX:-120});h.step();assert.equal(h.current(),'w1');
});
test('trackpad input at an empty tail retains content without saving or skipping',()=>{
 const h=harness(1);h.dispatch('feed','wheel',{deltaX:-120});h.step();assert.equal(h.current(),'w1');assert.deepEqual(h.likes,[]);
});
test('feed reset discards a partially accumulated trackpad gesture',()=>{
 const h=harness(3);h.dispatch('feed','wheel',{deltaX:-60});h.reset();h.supply(2);
 h.dispatch('feed','wheel',{deltaX:-40});h.step();assert.equal(h.current(),'w1000');assert.deepEqual(h.likes,[]);
});


test('pruning retires old payloads while preserving saves and duplicate protection', () => {
  const h = harness(200);
  const saved = h.context.articles[0];
  h.context.liked.set(saved.id, saved);
  h.feed.scrollTop = 180 * 700 + 23;
  vm.runInContext('pruneOldCards()', h.context);
  assert.equal(h.current(), 'w181');
  assert.equal(h.feed.scrollTop, 12 * 700 + 23);
  assert.equal(h.cards.length, 32);
  assert.deepEqual(Array.from(h.context.articles, article => article.id), h.cards.map(card => card.dataset.id));
  assert.equal(h.context.liked.get('w1'), saved);
  assert.equal(h.context.feedSeen.size, 200);
  assert.ok(h.context.feedSeen.has('w1'));
});

test('settings, panels and dialogs isolate keyboard and trackpad feed actions', () => {
  for (const id of ['spBackdrop', 'burgerMenu', 'topicSheet', 'mapOverlay', 'ambientOverlay', 'langDd', 'aboutDialog']) {
    const h = harness(3);
    h.overlay(id, true, id === 'aboutDialog');
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'l', 'r', 's']) h.key(key);
    h.dispatch('feed', 'wheel', {deltaX: -120});
    h.step(); h.step();
    assert.equal(h.current(), 'w1', id);
    assert.equal(h.pendingFrames, 0, id);
    assert.deepEqual(h.likes, [], id);
    h.overlay(id, false, id === 'aboutDialog');
    h.key('ArrowRight'); h.step(); h.step();
    assert.equal(h.current(), 'w2', id);
  }
});

test('native controls and browser shortcuts keep their keyboard behavior', () => {
  for (const options of [
    {ctrlKey: true}, {metaKey: true}, {altKey: true}, {shiftKey: true},
    {isComposing: true}, {defaultPrevented: true},
    {target: {closest: () => ({tagName: 'BUTTON'})}},
  ]) {
    const h = harness(3);
    const ev = h.dispatch('document', 'keydown', {key: 'ArrowRight', ...options});
    h.step();
    assert.equal(ev.prevented, false);
    assert.equal(h.current(), 'w1');
    assert.deepEqual(h.likes, []);
  }
});

test('holding a save, skip or article shortcut acts once until a fresh press', () => {
  for (const reduced of [false, true]) for (const key of ['l', 's', 'r', 'm', 'ArrowLeft', 'ArrowRight']) {
    const h = harness(8, 700, [], reduced), actions = [];
    for (const article of h.context.articles) article.src = 'how';
    h.context.openMap = h.context.doShare = h.context.window.open = () => actions.push(key);
    h.key(key); h.step(600);
    for (let i = 0; i < 18; i++) {
      const event = h.dispatch('document', 'keydown', {key, repeat: true});
      if (key.startsWith('Arrow')) assert.ok(event.prevented);
      h.step(33);
    }
    h.step(1200);
    const save = key === 'l' || key === 'ArrowRight';
    assert.deepEqual(h.likes, save ? ['w1'] : [], key);
    assert.deepEqual(actions, ['s', 'r', 'm'].includes(key) ? [key] : [], key);
    assert.equal(h.current(), key.startsWith('Arrow') ? 'w2' : 'w1', key);
    h.key(key); h.step(1200);
    if (save) assert.equal(h.likes.length, 2, 'a fresh press still works');
    if (key.startsWith('Arrow')) assert.equal(h.current(), 'w3');
  }
});

test('holding Space neither dismisses nor reopens Ambient Mode', () => {
  const h = harness(3), ambient = h.overlay('ambientOverlay', false);
  h.context.openAmbient = () => h.overlay('ambientOverlay');
  for (const open of [true, false]) {
    assert.ok(h.key(' ').prevented);
    h.step(600);
    const repeat = h.dispatch('document', 'keydown', {key: ' ', repeat: true});
    assert.ok(repeat.prevented);
    assert.equal(ambient.classList.contains('open'), open);
  }
});

test('space dismisses ambient mode without moving or saving the underlying card', () => {
  const h = harness(3);
  const ambient = h.overlay('ambientOverlay');
  assert.equal(h.key(' ').prevented, true);
  assert.equal(ambient.classList.contains('open'), false);
  assert.equal(h.current(), 'w1');
  assert.deepEqual(h.likes, []);
});

test('blocked trackpad input discards its partial gesture before the panel closes', () => {
  const h = harness(3);
  h.dispatch('feed', 'wheel', {deltaX: -60});
  h.overlay('spBackdrop');
  h.dispatch('feed', 'wheel', {deltaX: -120});
  h.overlay('spBackdrop', false);
  h.dispatch('feed', 'wheel', {deltaX: -40});
  h.step();
  assert.equal(h.current(), 'w1');
  assert.deepEqual(h.likes, []);
});

test('swiping right on an already saved article never removes it',()=>{
  const h=harness(3);h.context.liked.set('w1',{id:'w1'});
  h.key('ArrowRight');h.step();h.step();
  assert.equal(h.current(),'w2');assert.deepEqual(h.likes,[]);
  h.key('ArrowRight');h.step();h.step();
  assert.deepEqual(h.likes,['w2']);
});


test('Ambient off preserves desktop selection and native image dragging while wheel swipes still save',()=>{
 const h=harness(4);h.context.ambientEnabled=false;
 const card=h.cards[0],target={closest:selector=>selector==='.card'?card:null};
 h.dispatch('document','mousedown',{button:0,clientX:50,clientY:50,target});
 const move=h.dispatch('document','mousemove',{clientX:220,clientY:50,target});
 assert.equal(move.prevented,false);assert.equal(h.pendingFrames,0);assert.equal(vm.runInContext('feedMotionLocked',h.context),false);
 assert.equal(h.dispatch('document','dragstart',{target}).prevented,false);
 h.dispatch('document','mouseup',{target});assert.equal(h.current(),'w1');assert.deepEqual(h.likes,[]);
 h.dispatch('feed','wheel',{deltaX:-120,deltaY:0});h.step();h.step();assert.equal(h.current(),'w2');assert.deepEqual(h.likes,['w1']);
});
test('a mouse swipe saves to the right and skips to the left, and leaves the arrow keys working', () => {
  // How far the mouse moves in 16 ms, how often, and how long it stops before the button is released.
  for (const [step, times, stop, saved, current] of [
    [20, 10, 0, ['w1'], 'w2'], [-20, 10, 0, [], 'w2'], [30, 3, 0, ['w1'], 'w2'],
    [4, 15, 200, [], 'w1'], [4, 30, 200, ['w1'], 'w2'],
  ]) {
    const h = harness(4, 700, []), card = h.cards[0], doc = h.context.document, picture = {};
    const target = {closest: selector => selector === '.card' ? card : null}, name = `${times} moves of ${step} px`;
    h.dispatch('document', 'mousedown', {button: 0, clientX: 400, clientY: 300, target});
    doc.activeElement = picture; // as pressing the button on a picture does
    for (let i = 1; i <= times; i++) { h.step(16); h.dispatch('document', 'mousemove', {clientX: 400 + step * i, clientY: 300 + i, target}); }
    assert.equal(h.spot(card).x, step * times, `${name}: the article follows the mouse`);
    h.tick(stop); h.dispatch('document', 'mouseup', {target});
    h.step(1200);
    assert.equal(h.current(), current, name);
    assert.deepEqual(h.likes, saved, name);
    assert.equal(doc.activeElement, h.feed, `${name}: the picture under the mouse does not keep the keyboard`);
    assert.deepEqual(h.cards.map(el => h.spot(el).x), [0, 0, 0, 0], name);
  }
});

test('lost mouse release and disabling Ambient cancel the drag without saving or pinning wheel input',()=>{
 for(const event of ['blur','ambient-preference-change']){
  const h=harness(4),card=h.cards[0],target={closest:selector=>selector==='.card'?card:null};
  h.dispatch('document','mousedown',{button:0,clientX:50,clientY:50,target});
  h.dispatch('document','mousemove',{clientX:170,clientY:50,target});h.step(20);
  assert.equal(vm.runInContext('feedMotionLocked',h.context),true);
  if(event==='ambient-preference-change')h.context.ambientEnabled=false;
  h.dispatch('window',event);
  assert.equal(vm.runInContext('feedMotionLocked',h.context),false);assert.equal(card.style.transform,'');assert.deepEqual(h.likes,[]);
  h.dispatch('feed','wheel',{deltaX:120,deltaY:0});h.step();h.step();assert.equal(h.current(),'w2');assert.deepEqual(h.likes,[]);
 }
});


test('a save that has to wait moves on only once it is confirmed, on the same idle article', async () => {
  for (const state of ['confirmed', 'failed', 'new touch', 'new feed', 'other article']) {
    const h = harness(3, 700, [], false, true), a = h.cards[0], write = Promise.withResolvers();
    h.context.toggleLike = id => write.promise.then(ok => {
      if (ok) h.context.liked.set(id, {});
      return ok;
    });
    stroke(h, a, [[20, 40, 0], [20, 90, 0], [20, 140, 0]]);
    // The article goes back to its place until the save is known to have worked.
    assert.ok(h.spot(a).x > 100);
    h.step(800);
    assert.equal(h.current(), 'w1');
    assert.deepEqual(h.spot(a), {x: 0, y: 0});
    if (state === 'new touch') finger(h, a)('start', 200, 400);
    if (state === 'new feed') h.context.fillGeneration++;
    if (state === 'other article') { a.dataset.id = 'w3'; h.context.liked.set('w3', {}); }
    write.resolve(state !== 'failed');
    await new Promise(resolve => setImmediate(resolve));
    h.step(1200); h.step(100);
    assert.equal(h.current(), state === 'confirmed' ? 'w2' : a.dataset.id, state);
  }
});

test('a failed fallback save leaves the current card ready to retry', async()=>{
  const h = harness(3);
  h.context.toggleLike = async () => false;
  h.key('ArrowRight'); await new Promise(resolve => setImmediate(resolve)); h.step();
  assert.equal(h.current(),'w1');
  h.context.toggleLike = async id => { h.context.liked.set(id,{}); return true; };
  h.key('ArrowRight'); await new Promise(resolve => setImmediate(resolve)); h.step();
  assert.equal(h.current(),'w2');
});

// Positive advances the feed (finger up), negative returns (finger down).
// A second touch may stop a native snap without starting a new native pan.
// Only supply native offsets during the first drag. Regrabs get real moves.
function verticalFromRest(sign, progress, origin = 3) {
  const h = harness(8, 844), height = h.feed.clientHeight;
  h.context.window.innerWidth = 390;
  h.context.window.innerHeight = height;
  const start = origin * height, y = sign > 0 ? 610 : 210;
  h.feed.scrollTop = start;
  const touch = finger(h, h.cards[origin]);
  touch('start', 190, y);
  for (const dy of [48, 96, 144, 192]) {
    h.step(32);
    const top = h.feed.scrollTop;
    touch('move', 190, y - sign * dy);
    if (h.feed.scrollTop === top && h.feed.style.overflowY !== 'hidden') {
      h.feed.scrollTop = start + sign * (dy - 15);
      h.dispatch('feed', 'scroll');
    }
  }
  h.step(12);
  touch('end', 190, y - sign * 192);
  if (progress == null) return h;
  // If the reader owns the release, let its own clock reach this phase.
  if (h.feed.style.overflowY === 'hidden') {
    for (let i = 0; i < 60 && sign * (h.feed.scrollTop - start) < progress * height; i++) h.step(16);
  } else {
    h.step(38);
    h.feed.scrollTop = start + sign * Math.round(progress * height);
    h.dispatch('feed', 'scroll');
  }
  const traveled = sign * (h.feed.scrollTop - start);
  assert.ok(traveled > 0 && traveled < height, 'first card is still moving');
  return h;
}

function verticalRegrab(h, index, sign, distance, duration, finish = 'end') {
  const card = h.cards[index], top = h.feed.scrollTop, height = h.feed.clientHeight;
  const y = sign > 0 ? 540 : 300;
  const rect = card.getBoundingClientRect();
  assert.ok(rect.top <= y && y < rect.top + height, 'finger starts on visible article ' + card.dataset.id);
  const touch = finger(h, card);
  touch('start', 190, y, 2);
  assert.equal(h.feed.scrollTop, top, 'new contact cannot snap the feed to a boundary');
  for (let k = 1; k <= 8; k++) {
    h.step(duration / 8);
    touch('move', 190 + k, y - sign * distance * k / 8, 2);
  }
  const travel = sign * (h.feed.scrollTop - top);
  h.step(finish === 'hold' ? 145 : 12);
  touch(finish === 'cancel' ? 'cancel' : 'end', 198, y - sign * distance, 2);
  return travel;
}

function expectVerticalStop(h, index) {
  // The VM has no CSS snap engine. If the browser still owns the feed, let it
  // settle on the nearest stop without carrying a new stroke's momentum.
  if (h.feed.style.overflowY !== 'hidden' && h.feed.style.scrollSnapType !== 'none') {
    h.feed.scrollTop = Math.round(h.feed.scrollTop / h.feed.clientHeight) * h.feed.clientHeight;
    h.dispatch('feed', 'scroll');
  }
  h.step(850); h.step(16); h.tick(700);
  assert.equal(h.current(), h.cards[index].dataset.id, 'one adjacent article per deliberate stroke');
  assert.equal(h.feed.scrollTop, h.cards[index].offsetTop, 'landing is aligned');
  assert.notEqual(h.feed.style.overflowY, 'hidden');
  assert.notEqual(h.feed.style.scrollSnapType, 'none');
  assert.deepEqual(h.likes, []);
  assert.equal(h.refreshes, 0);
}


test('going back onto the first article cannot turn that gesture into a refresh', () => {
  const h = verticalFromRest(-1, .9, 1);
  verticalRegrab(h, 0, -1, 168, 160);
  expectVerticalStop(h, 0);
  const pull = finger(h);
  pull('start', 190, 240);
  h.step(48); pull('move', 192, 270);
  h.step(54); pull('move', 194, 336);
  pull('end', 194, 336);
  h.tick(599); assert.equal(h.refreshes, 0);
  h.tick(1); assert.equal(h.refreshes, 1);
});

// Independent mirrored checks from an aligned article, with native travel.

// Covers both axes from a shared, ambiguous first sample.
test('a diagonal first sample neither saves a vertical pan nor blocks a deliberate sideways swipe', () => {
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const side of [false, true]) {
    const h = harness(7, 844), touch = finger(h, h.cards[3]);
    h.feed.scrollTop = 3 * 844;
    const y = sy > 0 ? 200 : 600;
    touch('start', 200, y);
    h.step(35); touch('move', 200 + sx * 13, y + sy * 17);
    assert.equal(vm.runInContext('feedMotionLocked', h.context), false);
    h.step(45); touch('move', 200 + sx * (side ? 70 : 36), y + sy * (side ? 36 : 70));
    const x = 200 + sx * (side ? 163 : 97), endY = y + sy * (side ? 67 : 180);
    h.step(60); touch('move', x, endY);
    h.step(12); touch('end', x, endY);
    h.step(1300); h.step(20);
    assert.equal(h.current(), side || sy < 0 ? 'w5' : 'w3');
    assert.deepEqual(h.likes, side && sx > 0 ? ['w4'] : []);
    assert.equal(h.refreshes, 0);
    assert.equal(h.pendingFrames, 0);
  }
});

test('a swipe up at any point of a save or skip goes one article further, wherever the finger lands', () => {
  for (const sign of [1, -1]) for (const index of [0, 1]) for (const wait of [0, 40, 120, 300, 600]) {
    const h = harness(5, 844, [], false, true), [a, b] = h.cards;
    stroke(h, a, [[20, sign * 40, 0], [20, sign * 110, 0]]);
    h.step(wait);
    const touch = finger(h, h.cards[index]), first = h.spot(b).y;
    touch('start', 200, 600); h.step(16);
    const before = h.spot(b).y;
    touch('move', 200, 588);
    const taken = h.spot(b).y - before;
    // A keyframe can be 3 px off the exact curve where that bends the most.
    assert.ok(taken <= 3 && taken >= before - first - 3, `${sign}/${wait}: no jump as the finger takes over (${taken})`);
    for (const dy of [60, 140]) { h.step(16); touch('move', 200, 600 - dy); }
    touch('end', 200, 460);
    assert.equal(h.current(), 'w3', `${sign}/${index}/${wait}`);
    h.step(1300); h.step(100);
    assert.equal(h.current(), 'w3');
    assert.deepEqual(h.likes, sign > 0 ? ['w1'] : []);
    assert.ok(h.cards.every(card => !card.style.transform && !card.style.zIndex));
    assert.equal(h.pendingFrames, 0);
    assert.equal(h.refreshes, 0);
  }
});


test('a sideways stroke during a glide takes hold of the arriving article, exactly where it is', () => {
  for (const sign of [1, -1]) for (const side of [-1, 1]) for (const mode of ['commit', 'cancel', 'reset', 'refused']) {
    const h = harness(8, 844, [], false, true), index = 3 + sign, card = h.cards[index];
    h.feed.scrollTop = 3 * 844;
    flick(h, h.cards[3], sign); h.step(140);
    if (mode === 'refused') h.context.saveArticle = () => false;
    const touch = finger(h, card), x = side > 0 ? 100 : 290, first = h.spot(card).y;
    touch('start', x, 445); h.step(16);
    const before = h.spot(card).y, step = Math.abs(before - first);
    assert.ok(Math.abs(before) > 100, 'still far from its place');
    touch('move', x + side * 20, 445);
    const taken = h.spot(card);
    assert.ok(taken.x === 0 && Math.abs(taken.y - before) <= step + 2, `no snap as the new drag starts (${taken.y} after ${before})`);
    for (const dx of [80, 160]) { h.step(16); touch('move', x + side * dx, 445); }
    assert.ok(Math.abs(h.spot(card).x - side * 160) < 1, 'it follows the finger');
    assert.ok(Math.abs(h.spot(card).y) < Math.abs(before), 'the glide carries on beneath it');
    assert.equal(h.current(), card.dataset.id);
    assert.deepEqual(h.likes, []);
    if (mode === 'reset') h.reset();
    else touch(mode === 'cancel' ? 'cancel' : 'end', x + side * 160, 445);
    h.step(1200); h.step(100);
    const commit = mode === 'commit' || (side < 0 && mode === 'refused');
    assert.equal(h.current(), mode === 'reset' ? 'w1000' : 'w' + (index + 1 + Number(commit)), [sign, side, mode].join('/'));
    assert.deepEqual(h.likes, commit && side > 0 ? [card.dataset.id] : []);
    assert.ok(h.cards.every(c => !c.style.transform) && !h.feed.style.scrollSnapType);
    assert.equal(h.refreshes, 0);
  }
});

// ── Vertical pager ──
// Touch paging moves the visible articles with compositor animations. These
// helpers read the offset painted on a card and the animated offset at a time.
const offsetOf = style => Number(/translate3d\(0,\s*(-?[\d.e+-]+)px/.exec(style?.transform || '')?.[1] ?? 0);
function glideAt(anim, elapsed) {
  const frames = anim.frames, last = frames.length - 1;
  const x = Math.min(1, Math.max(0, elapsed / anim.options.duration)) * last, i = Math.min(last - 1, Math.floor(x));
  const a = offsetOf(frames[i]), b = offsetOf(frames[i + 1]);
  return a + (b - a) * (x - i);
}
const liveAnims = anims => anims.filter(anim => anim.playState === 'running' && !anim.cancelled);
// A quick vertical flick: positive `sign` moves to later articles (thumb up).
function flick(h, card, sign = 1, {from = 600, steps = [40, 100, 170], gap = 16, x = 200} = {}) {
  const touch = finger(h, card);
  touch('start', x, from);
  for (const step of steps) { h.step(gap); touch('move', x, from - sign * step); }
  return touch('end', x, from - sign * steps.at(-1));
}

test('a flick glides to the next article on the compositor and lands without leftover offsets', () => {
  for (const sign of [1, -1]) {
    const anims = [], h = harness(9, 800, anims, false, true);
    h.feed.scrollTop = 2 * 800;
    flick(h, h.cards[2], sign);
    const target = h.cards[2 + sign];
    assert.equal(h.feed.scrollTop, (2 + sign) * 800, 'the scroll offset moves once, at release');
    assert.equal(h.current(), target.dataset.id);
    const running = liveAnims(anims), prepared = h.ensureCalls;
    assert.ok(running.length >= 2, 'both visible articles move together');
    assert.ok(running.every(anim => anim.frames.at(-1).transform === 'translate3d(0,0px,0)'));
    // It continues from where the finger, at 4 px/ms, will be in the next frame.
    const ahead = sign * (800 - 170) - offsetOf(running[0].frames[0]);
    assert.ok(sign * ahead >= 0 && sign * ahead <= 24 * 4.4, `starts ${ahead} px on from the last touch`);
    assert.equal(h.gliding, true);
    h.step(16);
    assert.equal(h.pendingFrames, 0, 'no script runs while it plays');
    h.step(384);
    assert.equal(liveAnims(anims).length, running.length, 'still gliding');
    assert.equal(h.ensureCalls, prepared, 'nor does any other work start');
    h.step(600);
    assert.equal(liveAnims(anims).length, 0);
    assert.ok(h.cards.every(card => !card.style.transform), 'no transform remains after landing');
    assert.equal(h.gliding, false);
    h.tick(100);
    assert.ok(h.ensureCalls > prepared, 'new articles are prepared once the glide has landed');
    assert.deepEqual(h.likes, []);
  }
});

test('a second flick at any point of a glide keeps going to the following article', () => {
  for (const progress of [0, .1, .2, .3, .5, .8, .9, 1]) for (const sign of [1, -1]) {
    const anims = [], h = harness(8, 800, anims, false, true), label = `${progress}/${sign}`;
    h.feed.scrollTop = 3 * 800;
    flick(h, h.cards[3], sign);
    const playing = liveAnims(anims);
    h.step(progress * playing[0].options.duration);
    const arriving = h.cards[3 + sign], touch = finger(h, arriving), left = () => sign * h.spot(arriving).y;
    const first = left();
    touch('start', 200, 500); h.step(16);
    // Contact alone never stops the glide.
    assert.ok(progress === 1 || playing.every(anim => !anim.cancelled), label + ': a resting thumb does not catch it');
    const before = left(), step = first - before;
    touch('move', 200, 500 - sign * 12);
    assert.ok(before - left() >= -3 && before - left() <= step + 3, `${label}: no jump as the finger takes over (${left()} after ${before})`);
    for (const dy of [60, 120, 180]) { h.step(16); touch('move', 200, 500 - sign * dy); }
    // The rest of the glide and the finger's whole travel add up.
    assert.ok(left() <= Math.max(0, before) - 175 + 1, `${label}: ${left()} px left after ${before}`);
    touch('end', 200, 500 - sign * 180);
    assert.equal(h.feed.scrollTop, (3 + 2 * sign) * 800, label + ': one article past the destination of the glide');
    h.step(1200);
    assert.equal(h.current(), 'w' + (4 + 2 * sign), label);
    assert.ok(h.cards.every(card => !card.style.transform), label);
  }
});

test('a second flick carries at least the speed of the glide it joins', () => {
  const anims = [], h = harness(8, 800, anims, false, true);
  h.feed.scrollTop = 2 * 800;
  flick(h, h.cards[2], 1, {steps: [60, 160, 300], gap: 12});
  const glide = liveAnims(anims)[0], d = glide.options.duration;
  h.step(60);
  const glideSpeed = (glideAt(glide, 60) - glideAt(glide, 76)) / 16;
  // A gentle second flick, slower than the glide.
  const touch = finger(h, h.cards[3]);
  touch('start', 200, 500);
  h.step(20); touch('move', 200, 485);
  h.step(20); touch('move', 200, 470);
  h.step(20); touch('move', 200, 455);
  touch('end', 200, 455);
  const next = liveAnims(anims)[0], frames = next.frames, slice = next.options.duration / (frames.length - 1);
  const launch = (offsetOf(frames[0]) - offsetOf(frames[1])) / slice;
  assert.ok(launch >= glideSpeed * .9, `launch ${launch} keeps up with glide ${glideSpeed}`);
  assert.equal(h.feed.scrollTop, 4 * 800);
  assert.ok(d > 0);
});

test('reversing during a glide goes back, and a slow drag needs a quarter page to move', () => {
  const anims = [], h = harness(6, 800, anims, false, true);
  h.feed.scrollTop = 2 * 800;
  flick(h, h.cards[2], 1);
  h.step(250);
  flick(h, h.cards[3], -1, {from: 300});
  assert.equal(h.feed.scrollTop, 2 * 800, 'the reversed flick returns to the article it left');
  h.step(1200);
  assert.equal(h.current(), 'w3');
  for (const [distance, moves] of [[150, false], [260, true]]) {
    const h2 = harness(6, 800, [], false, true);
    h2.feed.scrollTop = 800;
    const touch = finger(h2, h2.cards[1]);
    touch('start', 200, 700);
    for (let i = 1; i <= 10; i++) { h2.step(60); touch('move', 200, 700 - distance * i / 10); }
    h2.step(200); touch('end', 200, 700 - distance);
    assert.equal(h2.feed.scrollTop, moves ? 1600 : 800, `slow drag of ${distance}px`);
  }
});

test('a tap on moving content neither stops the glide nor activates what slid under it', () => {
  const anims = [], h = harness(6, 800, anims, false, true);
  flick(h, h.cards[0], 1);
  h.step(120);
  const count = liveAnims(anims).length, touch = finger(h, h.cards[1]);
  touch('start', 200, 400);
  h.step(60);
  const point = {clientX: 200, clientY: 400, identifier: 1};
  const end = h.dispatch('feed', 'touchend', {target: {closest: () => h.cards[1]}, touches: [], changedTouches: [point]});
  assert.equal(end.prevented, true);
  assert.equal(liveAnims(anims).length, count);
  h.step(1200);
  assert.equal(h.current(), 'w2');
  assert.deepEqual(h.likes, []);
});

test('a sideways swipe at any point of a glide acts on the arriving article at once', () => {
  for (const wait of [0, 60, 200, 600]) for (const sign of [1, -1]) for (const next of ['', 'tap', 'flick']) {
    const h = harness(6, 800, [], false, true), [a, b, c] = h.cards;
    flick(h, a, 1); h.step(wait);
    // Early on the finger still lands on the article that is leaving.
    stroke(h, wait < 100 ? a : b, [[20, sign * 50, 2], [20, sign * 160, 4]]);
    const saved = sign > 0 ? ['w2'] : [], label = [wait, sign, next].join('/');
    assert.deepEqual(h.likes, saved, label);
    assert.equal(h.current(), 'w3', label);
    // What comes after it doesn't undo it, and counts for itself.
    if (next) h.step(60);
    if (next === 'tap') stroke(h, b, []);
    if (next === 'flick') flick(h, c, 1);
    h.step(1300); h.step(100);
    assert.equal(h.current(), next === 'flick' ? 'w4' : 'w3', label);
    assert.deepEqual(h.likes, saved, label);
    assert.ok(h.cards.every(card => !card.style.transform && !card.style.zIndex), label);
  }
});

test('on touch screens a stray scroll mid-glide is held, not allowed to end the glide', () => {
  for (const touch of [true, false]) {
    const anims = [], h = harness(6, 800, anims, false, true);
    if (touch) h.feed.classList.add('touch-pages');
    flick(h, h.cards[0], 1);
    const glide = liveAnims(anims)[0];
    h.step(45);
    // iOS Safari playing a leftover scroll back toward the previous article.
    h.feed.scrollTop = 770;
    h.dispatch('feed', 'scroll');
    if (touch) {
      assert.equal(h.feed.scrollTop, 800, 'the destination is held');
      assert.ok(liveAnims(anims).includes(glide), 'the glide carries on');
      h.step(1200);
      assert.equal(h.current(), 'w2');
    } else {
      assert.ok(!liveAnims(anims).includes(glide), 'a scroll by other means still ends the glide');
    }
  }
});

test('arrow keys chain from the destination of the current glide, and reduced motion lands at once', () => {
  const anims = [], h = harness(6, 800, anims, false, true);
  h.key('ArrowDown'); h.step(100); h.key('ArrowDown');
  assert.equal(h.feed.scrollTop, 1600);
  h.step(1200);
  assert.equal(h.current(), 'w3');
  const reduced = [], r = harness(6, 800, reduced, true, true);
  flick(r, r.cards[0], 1);
  assert.equal(r.feed.scrollTop, 800);
  assert.equal(liveAnims(reduced).length, 0);
  assert.ok(r.cards.every(card => !card.style.transform));
});

test('the feed ends hold their article, and new supply extends a flick at the tail', () => {
  const h = harness(3, 800, [], false, true);
  h.feed.scrollTop = 1600;
  flick(h, h.cards[2], 1);
  h.step(1200);
  assert.equal(h.current(), 'w3');
  const top = harness(3, 800, [], false, true);
  flick(top, top.cards[0], -1);
  top.step(1200);
  assert.equal(top.current(), 'w1');
  const more = harness(3, 800, [], false, true);
  more.feed.scrollTop = 1600; more.supply(2);
  flick(more, more.cards[2], 1);
  more.step(1200);
  assert.equal(more.current(), 'w4');
});

test('heavy feed work waits for the landing', () => {
  const anims = [], h = harness(30, 800, anims, false, true);
  h.feed.scrollTop = 20 * 800;
  flick(h, h.cards[20], 1);
  vm.runInContext('pruneOldCards()', h.context);
  assert.equal(h.cards.length, 30, 'no pruning during a glide');
  h.step(1200);
  h.tick(60); h.tick(400);
  assert.ok(h.cards.length < 30, 'old articles are trimmed after landing');
  assert.equal(h.current(), 'w22');
});

test('quick repeated flicks are capped so a glide never zips past in a blink', () => {
  const anims = [], h = harness(8, 800, anims, false, true);
  flick(h, h.cards[0], 1, {steps: [100, 300, 600], gap: 8});
  h.step(40);
  flick(h, h.cards[1], 1, {steps: [100, 300, 600], gap: 8});
  const glide = liveAnims(anims)[0], frames = glide.frames;
  const launch = (offsetOf(frames[0]) - offsetOf(frames[1])) / (glide.options.duration / (frames.length - 1));
  assert.ok(launch <= 4.05, `launch speed ${launch} px/ms`);
  assert.ok(glide.options.duration >= 340);
});

// Several fingers: every event lists all that are down, as in a browser.
function fingers(h, card = h.cards[0]) {
  const down = new Map(), target = {closest: selector => selector === '.card' ? card : null};
  return (type, id, x, y) => {
    const point = {clientX: x, clientY: y, identifier: id};
    if (type === 'end' || type === 'cancel') down.delete(id); else down.set(id, point);
    const event = {target, touches: [...down.values()], changedTouches: [point]};
    return h.dispatch('document', 'touch' + type, h.dispatch('feed', 'touch' + type, event));
  };
}

test('every angle does something, and slanted strokes do what they look like', () => {
  // Degrees from straight up, clockwise. Quick flicks and slower swipes.
  for (const [length, ms] of [[90, 110], [160, 170], [230, 300]]) for (let angle = 0; angle < 360; angle += 5) {
    const h = harness(7, 700, [], false, true), card = h.cards[3], radians = angle * Math.PI / 180;
    h.feed.scrollTop = 3 * 700;
    const path = Array.from({length: Math.round(ms / 16)}, (_, i, list = Math.round(ms / 16)) =>
      [16, Math.sin(radians) * length * (i + 1) / list, -Math.cos(radians) * length * (i + 1) / list]);
    stroke(h, card, path);
    const did = h.locked ? h.likes.length ? 'save' : 'skip' : {w5: 'next', w3: 'previous'}[h.current()];
    const nearest = ['next', 'save', 'previous', 'skip'][Math.round(angle / 90) % 4];
    const slant = Math.abs((angle + 45) % 90 - 45), label = `${length} px in ${ms} ms at ${angle} degrees`;
    assert.ok(did, label + ' did nothing');
    if (slant <= 35) assert.equal(did, nearest, label);
    h.step(1300); h.step(100);
    assert.equal(h.current(), did === 'previous' ? 'w3' : 'w5', label);
    assert.deepEqual(h.likes, did === 'save' ? ['w4'] : [], label);
  }
});

test('a quick stroke counts even if the finger stops for a moment before it lifts; a slow one that stops does not', () => {
  for (const [dx, dy, article] of [[0, -90, 'w3'], [0, 90, 'w1'], [90, 0, 'w3'], [-90, 0, 'w3']]) for (const quick of [true, false]) {
    const h = harness(5, 800, [], false, true);
    h.feed.scrollTop = 800;
    stroke(h, h.cards[1], [.3, .7, 1].map(part => [quick ? 40 : 180, dx * part, dy * part]), {rest: quick ? 100 : 200});
    h.step(1200); h.step(100);
    assert.equal(h.current(), quick ? article : 'w2', `${dx},${dy}/${quick}`);
    assert.deepEqual(h.likes, quick && dx > 0 ? ['w2'] : []);
  }
});

test('one stroke moves one article, however long and fast it is', () => {
  for (const sign of [1, -1]) for (const [length, ms] of [[60, 40], [300, 60], [640, 90], [690, 700]]) for (const lift of ['end', 'cancel']) {
    const h = harness(9, 700, [], false, true);
    h.feed.scrollTop = 4 * 700;
    stroke(h, h.cards[4], Array.from({length: 8}, (_, i) => [ms / 8, 0, -sign * length * (i + 1) / 8]), {from: [200, sign > 0 ? 695 : 5], lift});
    h.step(1300); h.step(100);
    assert.equal(h.current(), 'w' + (5 + (lift === 'cancel' && length === 60 ? 0 : sign)), `${sign * length} px in ${ms} ms, ${lift}`);
  }
});

test('runs of quick flicks move one article each, at any pace and in any mix', () => {
  const moves = {up: [0, -150, 1], down: [0, 150, -1], save: [150, 0, 1], skip: [-150, 0, 1]};
  for (const run of ['up up up up up', 'down down down', 'skip skip skip skip', 'save save save', 'up save up skip up', 'save up down up skip', 'skip down skip up'])
    for (const gap of [70, 150, 300, 700]) {
      const h = harness(16, 700, [], false, true), likes = [];
      h.feed.scrollTop = 6 * 700;
      let place = 7;
      for (const name of run.split(' ')) {
        const [dx, dy, step] = moves[name];
        stroke(h, h.cards[place - 1], [.3, .65, 1].map(part => [16, dx * part, dy * part]), {from: [200, 400 - Math.sign(dy) * 120]});
        if (name === 'save') likes.push('w' + place);
        place += step;
        assert.equal(h.current(), 'w' + place, `${run}, ${gap} ms apart: ${name}`);
        h.step(gap);
      }
      h.step(1300); h.step(100);
      assert.equal(h.current(), 'w' + place, `${run}, ${gap} ms apart`);
      assert.deepEqual(h.likes, likes);
      assert.ok(h.cards.every(card => !card.style.zIndex && Math.abs(h.spot(card).y % 700) < 1e-9));
    }
});

test('two thumbs taking turns move one article each, also when the second lands before the first lifts', () => {
  for (const overlap of [true, false]) {
    const h = harness(9, 700, [], false, true), touch = fingers(h), side = id => id % 2 ? 310 : 90;
    h.feed.scrollTop = 2 * 700;
    touch('start', 1, side(1), 600);
    for (let id = 1; id <= 4; id++) {
      for (const [i, y] of [560, 500, 450, 420].entries()) {
        h.step(16); touch('move', id, side(id), y);
        if (overlap && id > 1 && i === 1) touch('end', id - 1, side(id - 1), 420); // the last thumb lifts only now
      }
      if (!overlap || id === 4) touch('end', id, side(id), 420);
      h.step(75);
      if (id < 4) touch('start', id + 1, side(id + 1), 600);
    }
    h.step(1300); h.step(100);
    assert.equal(h.current(), 'w7', overlap ? 'overlapping' : 'in turn');
    assert.deepEqual(h.likes, []);
  }
});

test('a finger resting on the screen neither stops another one nor lets the browser zoom', () => {
  for (const rest of [[4, 500], [200, 650]]) for (const [dx, dy] of [[0, -150], [150, 0]]) {
    const h = harness(5, 700, [], false, true), touch = fingers(h);
    h.feed.classList.add('touch-pages');
    touch('start', 1, ...rest); h.step(400);
    touch('start', 2, 200, 400);
    for (const part of [.3, .65, 1]) {
      h.step(16);
      const moved = touch('move', 2, 200 + dx * part, 400 + dy * part);
      assert.equal(moved.prevented, true);
    }
    touch('end', 2, 200 + dx, 400 + dy);
    assert.equal(h.current(), 'w2');
    h.step(60); touch('end', 1, ...rest); h.step(1200);
    assert.equal(h.current(), 'w2', 'lifting the resting finger changes nothing');
    assert.deepEqual(h.likes, dx ? ['w1'] : []);
  }
});

test('two fingers that move apart are a pinch, which belongs to the browser', () => {
  const h = harness(5, 700, [], false, true), touch = fingers(h);
  h.feed.classList.add('touch-pages');
  touch('start', 1, 180, 420); touch('start', 2, 220, 380);
  for (const step of [10, 30, 60, 100]) {
    h.step(16);
    assert.equal(touch('move', 1, 180 - step, 420 + step).prevented, false);
    assert.equal(touch('move', 2, 220 + step, 380 - step).prevented, false);
  }
  touch('end', 1, 80, 520); touch('end', 2, 320, 280);
  h.step(1200);
  assert.equal(h.current(), 'w1');
  assert.deepEqual(h.spot(h.cards[0]), {x: 0, y: 0});
  assert.deepEqual(h.likes, []);
});

test('a swipe that loses contact for an instant is still one swipe', () => {
  for (const [dx, dy] of [[0, -1], [0, 1], [1, 0], [-1, 0]]) {
    const h = harness(7, 700, [], false, true), at = far => [200 + dx * far, 400 + dy * far];
    h.feed.scrollTop = 3 * 700;
    stroke(h, h.cards[3], [[16, dx * 30, dy * 30], [16, dx * 80, dy * 80]]);
    h.step(25);
    // It touches down again a little further on, and finishes the movement.
    stroke(h, h.cards[3], [[16, dx * 30, dy * 30], [16, dx * 70, dy * 70]], {from: at(150), id: 2});
    h.step(1300); h.step(100);
    assert.equal(h.current(), dy > 0 ? 'w3' : 'w5', `${dx},${dy}`);
    assert.deepEqual(h.likes, dx > 0 ? ['w4'] : []);
  }
});

test('a touch the system takes away never saves or skips, and a lost lift never holds the feed', () => {
  for (const sign of [1, -1]) for (const how of ['cancel', 'lost']) {
    const h = harness(5, 700, [], false, true), a = h.cards[0];
    const touch = stroke(h, a, [[16, sign * 60, 0], [16, sign * 180, 0], [16, sign * 260, 0]], {lift: how === 'cancel' ? 'cancel' : 'move'});
    if (how === 'lost') { h.step(300); stroke(h, a, [], {id: 2}); }
    h.step(1200); h.step(100);
    assert.deepEqual(h.spot(a), {x: 0, y: 0}, how);
    assert.equal(h.current(), 'w1');
    assert.deepEqual(h.likes, []);
    assert.equal(h.pendingFrames, 0);
    touch('start', 200, 400); touch('end', 200, 400);
  }
});

test('pulling an article back takes the save, the skip or the scroll back', () => {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const last of dx ? [70, 25, -12] : [70, 25]) for (const pace of [16, 60]) {
    const h = harness(5, 800, [], false, true);
    h.feed.scrollTop = 2 * 800;
    stroke(h, h.cards[2], [40, 110, 170, 120, last].map(far => [pace, dx * far, dy * far]));
    h.step(1200); h.step(100);
    assert.equal(h.current(), 'w3', `${dx},${dy} back to ${last} px, ${pace} ms between samples`);
    assert.deepEqual(h.likes, []);
  }
});

test('a thumb that rolls sideways before it moves up scrolls, and one that bends sideways saves', () => {
  const roll = harness(4, 700, [], false, true);
  stroke(roll, roll.cards[0], [[16, 9, -3], [16, 20, -10], [16, 28, -48], [16, 30, -110], [16, 30, -170]]);
  roll.step(1200); roll.step(100);
  assert.equal(roll.current(), 'w2');
  assert.deepEqual(roll.likes, []);
  const bend = harness(4, 700, [], false, true);
  stroke(bend, bend.cards[0], [[16, 2, -9], [16, 14, -20], [16, 50, -26], [16, 110, -28], [16, 170, -28]]);
  bend.step(1200); bend.step(100);
  assert.equal(bend.current(), 'w2');
  assert.deepEqual(bend.likes, ['w1']);
});

test('a swipe keeps the direction it set off in until the finger lifts', () => {
  // First 110 px one way, then 200 px the other, at two speeds.
  for (const along of [-1, 1]) for (const across of [-1, 1]) for (const sideways of [false, true]) for (const pace of [16, 72]) {
    const h = harness(5, 700, [], false, true), b = h.cards[1], touch = finger(h, b);
    h.feed.scrollTop = 700;
    const label = `${along}/${across}/${sideways}/${pace}`, move = (type, first, then) => sideways
      ? touch(type, 200 + along * first, 400 + across * then) : touch(type, 200 + across * then, 400 + along * first);
    move('start', 0, 0);
    for (const [first, then] of [[30, 0], [70, 2], [110, 5], [112, 60], [113, 130], [113, 200]]) {
      h.step(pace); move('move', first, then);
      const {x, y} = h.spot(b);
      assert.ok(sideways ? y === 0 && along * x >= 0 : x === 0 && along * y >= 0, `${label}: ${x}, ${y}`);
    }
    assert.ok(Math.abs(sideways ? h.spot(b).x : h.spot(b).y) > 100, label);
    assert.deepEqual(h.likes, []);
    move('end', 113, 200);
    h.step(1300); h.step(100);
    assert.equal(h.current(), sideways || along < 0 ? 'w3' : 'w1', label);
    assert.deepEqual(h.likes, sideways && along > 0 ? ['w2'] : [], label);
  }
});

test('a finger that brings the article back to where it started can go on the other way', () => {
  for (const sideways of [false, true]) for (const sign of [-1, 1]) {
    const h = harness(5, 700, [], false, true), b = h.cards[1], touch = finger(h, b);
    h.feed.scrollTop = 700;
    touch('start', 200, 400);
    const go = (dx, dy) => { h.step(30); touch('move', 200 + dx, 400 + dy); return h.spot(b); };
    if (sideways) {
      for (const x of [40, 110, 60, 20, 3]) go(sign * x, 0);
      assert.ok(Math.abs(h.spot(b).x) < 8);
      for (const up of [30, 80, 150]) go(sign * 3, -up);
      assert.ok(h.spot(b).y < -100 && Math.abs(h.spot(b).x) < 8);
      touch('end', 200 + sign * 3, 250);
    } else {
      for (const up of [40, 110, 60, 20, 3]) go(0, -up);
      assert.ok(Math.abs(h.spot(b).y) < 8);
      for (const x of [30, 80, 150]) go(sign * x, -3);
      assert.ok(sign * h.spot(b).x > 100 && Math.abs(h.spot(b).y) < 8);
      touch('end', 200 + sign * 150, 397);
    }
    h.step(1300); h.step(100);
    assert.equal(h.current(), 'w3');
    assert.deepEqual(h.likes, !sideways && sign > 0 ? ['w2'] : []);
  }
});

test('a save or skip toward a top corner never starts out as a scroll', () => {
  // The arc a thumb makes: steep at first, then flatter.
  for (const sign of [-1, 1]) for (const pace of [16, 40]) {
    const h = harness(4, 700, [], false, true), a = h.cards[0], touch = finger(h, a), arc = [[3, 4], [10, 12], [23, 25], [42, 42], [64, 58], [88, 71], [108, 80], [120, 84]];
    touch('start', 200, 500);
    for (const [dx, up] of arc) { h.step(pace); touch('move', 200 + sign * dx, 500 - up); assert.equal(h.spot(a).y, 0); }
    touch('end', 200 + sign * 120, 416);
    h.step(1300); h.step(100);
    assert.equal(h.current(), 'w2');
    assert.deepEqual(h.likes, sign > 0 ? ['w1'] : []);
  }
});

test('a swipe can start on a button or a link', () => {
  for (const control of ['button', '.acts', 'a']) for (const [dx, dy] of [[0, -150], [150, 0]]) {
    const h = harness(4, 700, [], false, true), touch = finger(h, h.cards[0], control);
    touch('start', 200, 400);
    for (const part of [.3, .65, 1]) { h.step(16); touch('move', 200 + dx * part, 400 + dy * part); }
    touch('end', 200 + dx, 400 + dy);
    h.step(1200); h.step(100);
    assert.equal(h.current(), 'w2', control);
    assert.deepEqual(h.likes, dx ? ['w1'] : []);
  }
});

test('a held arrow key pages at a pace the eye can follow', () => {
  const h = harness(40, 700, [], false, true);
  const press = repeat => h.dispatch('document', 'keydown', {key: 'ArrowDown', repeat});
  press(false); h.step(500);
  for (let i = 0; i < 60; i++) { press(true); h.step(33); }
  const pages = Number(h.current().slice(1)) - 1;
  assert.ok(pages >= 8 && pages <= 20, pages + ' articles in 2.5 seconds');
  h.step(1300);
  assert.equal(h.current(), 'w' + (pages + 1), 'and stops with the key');
});

test('the articles next to the current one wait on screen, so that a swipe repaints nothing', () => {
  const h = harness(8, 800, [], false, true);
  h.feed.classList.add('touch-pages');
  h.feed.scrollTop = 2 * 800;
  flick(h, h.cards[2], 1); h.step(1000); h.tick(300);
  const ready = h.cards.map(card => [card.style.transform || '', card.style.contentVisibility || '', card.style.willChange || ''].join('|'));
  const waiting = y => `translate3d(0,${y}px,0)|visible|transform`;
  assert.deepEqual(ready, ['||', '||', waiting(1), waiting(0), waiting(-1), '|visible|transform', '||', '||']);
  // A drag starts and ends with every article on the layer it already had.
  const touch = finger(h, h.cards[3]);
  touch('start', 200, 500);
  for (const dy of [12, 40, 60]) { h.step(160); touch('move', 200, 500 - dy); }
  assert.ok(h.spot(h.cards[4]).y < 780 && h.cards[4].style.willChange === 'transform');
  h.step(200); touch('end', 200, 440); h.step(1000); h.tick(300);
  assert.deepEqual(h.cards.map(card => [card.style.transform || '', card.style.contentVisibility || '', card.style.willChange || ''].join('|')), ready);
});

test('stretching a text selection is not a swipe; swiping elsewhere still is', () => {
  const run = (path, options, picked) => {
    const h = harness(6, 800, [], false, true);
    h.context.ambientEnabled = false;
    h.context.window.getSelection = () => picked;
    stroke(h, h.cards[0], path, options);
    h.step(1200);
    return [h.current(), h.likes.length];
  };
  const box = {left: 100, right: 180, top: 380, bottom: 400};
  const some = {rangeCount: 1, isCollapsed: false, getRangeAt: () => ({getClientRects: () => [box]})};
  const none = {rangeCount: 1, isCollapsed: true};
  const up = [[16, 0, -30], [16, 0, -70], [16, 0, -120], [16, 0, -170]];
  assert.deepEqual(run([[600, 0, -4], ...up], {from: [330, 600]}, some), ['w1', 0], 'the hold that selected goes on to stretch');
  assert.deepEqual(run(up, {from: [185, 405]}, some), ['w1', 0], 'a handle of the selection');
  assert.deepEqual(run(up, {from: [330, 600]}, some), ['w2', 0], 'a swipe away from it');
  assert.deepEqual(run([[600, 0, -4], ...up], {}, none), ['w2', 0], 'a hold that selected nothing');
});
