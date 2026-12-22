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

function harness(count, height = 700, anims = null, reduced = false, touch = false) {
  const handlers = {document: new Map(), window: new Map(), feed: new Map(), coach: new Map()};
  const listen = scope => (type, callback) => {
    const list = handlers[scope].get(type) || [];
    list.push(callback); handlers[scope].set(type, list);
  };
  const classList = () => {
    const names = new Set();
    return {add: (...args) => args.forEach(name => names.add(name)), remove: (...args) => args.forEach(name => names.delete(name)), contains: name => names.has(name)};
  };
  const element = () => ({style: {}, classList: classList(), offsetWidth: 1,
    ...(anims && {animate(frames, options) { const anim = {el: this, frames, options, playState: 'running', cancel() { this.playState = 'idle'; this.cancelled = true; }}; anims.push(anim); return anim; }})});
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
    window: {innerWidth: 1000, innerHeight: 800, addEventListener: listen('window')},
    navigator: {maxTouchPoints: 0},
    performance: {now: () => now}, Date: {now: () => now + 1000},
    requestAnimationFrame: callback => { const id = nextRaf++; raf.set(id, callback); return id; },
    cancelAnimationFrame: id => raf.delete(id),
    setTimeout(fn, ms) { timers.set(++timer, {fn, at:now + ms}); return timer; },
    clearTimeout(id) { timers.delete(id); },
    resetFeed() { refreshes++; dispatch('window', 'feed-reset'); }, toast() {},
    ensureFeedAhead() {
      ensureCalls++;
      while (supply > 0) {
        const card = addCard(cards.length + 1);
        context.articles.push({id: card.dataset.id});
        supply--;
      }
    },
    attachSentinel() {}, saveArticle(a) { return context.liked.has(a.id) || context.toggleLike(a.id); },
    toggleLike(id) { likes.push(id); },
    openAmbient() { namedElement('ambientOverlay').classList.add('open'); },
    closeAmbient() { namedElement('ambientOverlay').classList.remove('open'); },
    articles: cards.map(card => ({id: card.dataset.id, extract: 'An article payload'})),
    liked: new Map(), feedSeen: new Set(cards.map(card => card.dataset.id)),
    fillGeneration: 0, swipeEnabled: true, ambientEnabled: true,
  });
  if (touch) context.window.ontouchstart = null;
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
  return {
    context, feed, likes, get cards() { return cards; }, get ensureCalls() { return ensureCalls; },
    indicator: namedElement('ptrIndicator'), get refreshes() { return refreshes; },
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
    h.dispatch('feed', 'touch' + type, event);
    return h.dispatch('document', 'touch' + type, event);
  };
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
  for (const control of ['button', '.acts', 'a', '.cbg', '[data-image-inspect]']) {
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

test('a sideways lead follows the finger before either action is eligible', () => {
  for (const sign of [-1, 1]) for (const drift of [0, 1, 2, 3]) {
    const h = harness(4, 800, [], false, true), [a, b] = h.cards;
    h.feed.clientWidth = 400;
    const touch = finger(h, a);
    touch('start', 180, 400);
    const check = dx => {
      assert.ok(a.style.transform?.startsWith('translate3d(' + sign * dx + 'px,0,0)'), [sign, drift, dx].join('/'));
      const lift = Number(b.style.transform.match(/,-([\d.]+)px/)[1]);
      assert.ok(Math.abs(lift - 2 * dx) < .01);
      assert.equal(h.feed.scrollTop, 0);
      assert.deepEqual(h.likes, []);
    };
    h.dispatch('feed', 'pointermove', {pointerType:'touch', isPrimary:true,
      target:{closest:() => a}, clientX:180 + sign * 3, clientY:400});
    check(3);
    for (const dx of [6, 9, 12, 20, 29, 30, 31, 36]) {
      h.step(30); touch('move', 180 + sign * dx, 400 + drift);
      check(dx);
      if (dx <= (drift ? 30 : 10)) assert.equal(vm.runInContext('feedMotionLocked', h.context), false);
    }
    touch('cancel', 180 + sign * 36, 400 + drift); h.step(900);
    assert.equal(h.current(), 'w1');
    assert.deepEqual(h.likes, []);
    assert.ok(!b.style.transform);
  }
});

test('a sideways preview yields to a vertical swipe, lift, reset or cancellation', () => {
  for (const sign of [-1, 1]) for (const end of ['up', 'end', 'cancel', 'reset']) {
    const h = harness(5, 800, []), [a, b] = h.cards, touch = finger(h, a);
    touch('start', 180, 400); h.step(18); touch('move', 180 + sign * 24, 402);
    assert.ok(b.style.transform);
    if (end === 'up') {
      h.step(40); touch('move', 180 + sign * 25, 320);
      h.step(42); touch('move', 180 + sign * 25, 250);
      touch('end', 180 + sign * 25, 250);
    } else if (end === 'reset') h.reset();
    else touch(end, 180 + sign * 24, 402);
    h.step(950);
    assert.equal(h.current(), end === 'up' ? 'w2' : end === 'reset' ? 'w1000' : 'w1');
    assert.ok(!b.style.transform && !a.style.zIndex);
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
    assert.equal(vm.runInContext('feedMotionLocked', h.context), false);
  }
});

test('touch saves and skips track the finger and continue at the same position on release', () => {
  for (const sign of [-1, 1]) {
    const anims = [], h = harness(4, 800, anims), [a, b, c] = h.cards;
    h.feed.clientWidth = 400;
    const touch = finger(h, a);
    touch('start'); h.step(95); touch('move', 220 + sign * 80);
    assert.equal(b.style.transform, 'translate3d(0,-160px,0)');
    h.step(95); touch('move', 220 + sign * 170);
    const preview = b.style.transform;
    assert.equal(preview, 'translate3d(0,-340px,0)');
    assert.equal(c.style.transform, undefined);
    assert.equal(h.feed.scrollTop, 0);
    assert.deepEqual(h.likes, []);
    touch('end', 220 + sign * 170);
    assert.equal(anims.length, 2);
    const [out, incoming] = anims;
    assert.equal(incoming.el, b);
    assert.equal(incoming.frames[0].transform, preview);
    assert.equal(incoming.frames[1].transform, 'translate3d(0,-800px,0)');
    assert.equal(incoming.frames[0].easing, 'cubic-bezier(0.18,0.62,0.37,1)');
    assert.equal(incoming.options.duration, 730);
    assert.equal(incoming.startTime, out.startTime);
    assert.equal(b.style.transform, '');
    h.step(); h.step();
    assert.equal(h.current(), 'w2');
    assert.deepEqual(h.likes, sign > 0 ? ['w1'] : []);
    assert.equal(b.style.contentVisibility, '');
  }
});

test('a reversed, cancelled or refused swipe releases its preview before the next drag', () => {
  for (const action of ['reverse', 'cancel', 'refuse']) {
    const anims = [], h = harness(3, 800, anims), [a, b] = h.cards;
    h.feed.clientWidth = 400;
    if (action === 'refuse') h.context.saveArticle = () => false;
    const touch = finger(h, a);
    touch('start'); touch('move', 370);
    if (action === 'reverse') { h.step(120); touch('move', 240); }
    const preview = b.style.transform;
    touch(action === 'cancel' ? 'cancel' : 'end', action === 'reverse' ? 240 : 370);
    assert.equal(h.current(), 'w1');
    assert.deepEqual(h.likes, []);
    assert.equal(b.style.contentVisibility, '');
    assert.equal(b.style.transform, '');
    assert.equal(a.style.zIndex, '');
    assert.equal(anims.at(-1).frames[0].transform, preview);
    assert.equal(anims.at(-1).frames[1].transform, 'none');
    const recoil = anims.at(-1);
    touch('start'); touch('move', 75);
    assert.ok(recoil.cancelled);
    touch('end', 75); h.step(); h.step();
    assert.equal(h.current(), 'w2');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('fast touch flicks hand off after both saves and skips without a stamp delay', () => {
  const anims = [], h = harness(6, 700, anims);
  for (const [i, dir] of [...'RRLLR'].entries()) {
    const card = h.cards[i], touch = finger(h, card);
    if (i) card.visualTop = 70;
    touch('start');
    assert.equal(h.current(), card.dataset.id);
    const x = dir === 'R' ? 270 : 170; // 50 px, fast enough to commit
    h.step(40); touch('move', x); touch('end', x);
    const lift = anims.at(-1);
    assert.equal(lift.el, h.cards[i + 1]);
    assert.equal(lift.frames.length, 2, 'the next card starts rising immediately');
    const fly = anims.at(-2);
    assert.equal(lift.options.duration, 730, 'both directions share the full landing');
    assert.equal(lift.frames[0].easing, 'cubic-bezier(0.075,0.99,0.02,1)', 'short flicks expose the destination early');
    assert.ok(Number.isFinite(lift.startTime));
    assert.equal(lift.startTime, fly.startTime);
    assert.equal(lift.frames[0].easing, fly.frames[0].easing);
    h.step(90);
  }
  h.step(1300); h.step(); // pass the full landing and its 500 ms watchdog
  assert.equal(h.current(), 'w6');
  assert.deepEqual(h.likes, ['w1', 'w2', 'w5']);
  assert.equal(h.refreshes, 0);
  assert.equal(h.pendingFrames, 0);
});

test('the previous landing and its watchdog cannot release a new drag', () => {
  for (const end of ['cancel', 'skip', 'save']) {
    const anims = [], h = harness(4, 700, anims);
    const [a, b, c] = h.cards;
    let rise;
    h.feed.animate = (frames, {duration}) => { rise = {frames, duration}; };
    const first = finger(h, a), second = finger(h, b);
    first('start'); first('move', 70); first('end', 70);
    h.step(80);
    b.visualTop = 75;
    const x = end === 'save' ? 365 : 75;
    second('start'); second('move', x);
    const drag = b.style.transform, preview = c.style.transform;
    assert.ok(drag && preview);
    assert.ok(anims.every(anim => anim.cancelled));
    assert.equal(rise.frames[0].transform, 'translateY(75px)', 'hold the exact visual offset');
    assert.ok(rise.duration > 0 && rise.duration < anims[0].options.duration);
    assert.equal(h.current(), 'w2');
    h.step(1300); h.tick(1300);
    assert.equal(h.current(), 'w2');
    assert.equal(b.style.transform, drag);
    assert.equal(b.style.willChange, 'transform');
    assert.equal(c.style.transform, preview, 'the old landing cannot change the new preview');
    assert.equal(anims.length, 2);
    assert.deepEqual(h.likes, []);
    second(end === 'cancel' ? 'cancel' : 'end', x);
    h.step(1300); h.step();
    assert.equal(h.current(), end === 'cancel' ? 'w2' : 'w3');
    assert.equal(c.style.transform, '');
    if (end === 'cancel') {
      assert.equal(anims.length, 4);
      assert.equal(anims[3].frames.at(-1).transform, 'none');
    }
    assert.deepEqual(anims.filter(anim => anim.options.fill === 'forwards').map(anim => anim.el.dataset.id),
      end === 'cancel' ? ['w1', 'w2'] : ['w1', 'w2', 'w2', 'w3']);
    assert.deepEqual(h.likes, end === 'save' ? ['w2'] : []);
    assert.equal(h.refreshes, 0);
    assert.equal(h.pendingFrames, 0);
  }
});

test('do not transfer a skip to an early, stale, obscured or unrelated touch', () => {
  for (const why of ['early', 'outgoing', 'other', 'changed', 'blocked', 'control', 'disabled', 'keyboard']) {
    const h = harness(4), [a, b, c] = h.cards;
    const first = finger(h, a);
    if (why === 'keyboard') h.key('ArrowLeft');
    else { first('start'); first('move', 60); first('end', 60); }
    h.step(80);
    b.visualTop = why === 'early' ? 141 : 0;
    if (why === 'changed') b.dataset.id = 'w22';
    if (why === 'blocked') h.overlay('burgerMenu');
    if (why === 'disabled') h.context.swipeEnabled = false;
    const target = why === 'other' ? c : why === 'outgoing' ? a : b;
    const again = finger(h, target, why === 'control' ? 'button' : '');
    again('start'); again('move', 380); again('end', 380);
    assert.equal(h.current(), 'w1', why);
    h.step(); h.step();
    assert.equal(h.current(), b.dataset.id, why);
    assert.deepEqual(h.likes, []);
  }
});

test('only movement on a ready card counts when a new finger arrives during a rise', () => {
  for (const action of ['early', 'cancel', 'reverse', 'hold', 'skip', 'save', 'changed']) {
    const anims = [], h = harness(4, 700, anims), [a, b] = h.cards;
    const first = finger(h, a), next = finger(h, b);
    first('start'); first('move', 60); first('end', 60);
    h.step(115);
    b.visualTop = 240;
    next('start', 280); next('move', 195);
    assert.equal(h.current(), 'w1');
    assert.equal(anims.length, 2);
    if (action === 'early') next('end', 195);
    else {
      h.step(90);
      b.visualTop = 100;
      if (action === 'changed') b.dataset.id = 'w9';
      const x = action === 'save' ? 190 : 120;
      next('move', x);
      assert.ok(!b.style.transform);
      h.step(40);
      const end = action === 'hold' ? x : action === 'reverse' ? 280 : action === 'save' ? 390 : 12;
      next('move', end);
      next(action === 'cancel' ? 'cancel' : 'end', end);
    }
    h.step(1300); h.step();
    const advanced = action === 'skip' || action === 'save';
    assert.equal(h.current(), advanced ? 'w3' : b.dataset.id, action);
    assert.deepEqual(h.likes, action === 'save' ? ['w2'] : [], action);
    assert.equal(h.pendingFrames, 0, action);
    assert.equal(h.refreshes, 0, action);
  }
});

test('taking over a second rise keeps the full visible offset, including an unfinished first rise', () => {
  const anims = [], h = harness(4, 700, anims), [a, b, c] = h.cards;
  const offsets = [];
  h.feed.animate = frames => {
    offsets.push(frames[0].transform);
    return {playState: 'running', cancel() { this.playState = 'idle'; }};
  };
  const first = finger(h, a), second = finger(h, b), third = finger(h, c);
  first('start'); first('move', 60); first('end', 60);
  h.step(90); b.visualTop = 80;
  second('start'); second('move', 60); second('end', 60);
  h.step(90); h.feed.getBoundingClientRect = () => ({top: 50});
  c.visualTop = 105;
  third('start');
  assert.equal(h.current(), 'w3');
  assert.deepEqual(offsets, ['translateY(80px)', 'translateY(105px)']);
  third('cancel'); h.step(1300);
  assert.equal(h.current(), 'w3');
  assert.deepEqual(h.likes, []);
});

test('a handoff at the end of the animation respects an empty tail and never replays later', () => {
  const h = harness(2), first = finger(h), second = finger(h, h.cards[1]);
  first('start'); first('move', 60); first('end', 60);
  h.step(500); // landed, but the frame restoring scroll snap has not run yet
  second('start'); second('move', 50); second('end', 50);
  assert.equal(h.current(), 'w2');
  assert.equal(h.pendingFrames, 0);
  h.supply(1);
  h.context.ensureFeedAhead();
  h.step(); h.tick(1200);
  assert.equal(h.current(), 'w2');
  assert.deepEqual(h.likes, []);
  second('start'); second('move', 55); second('end', 55);
  h.step(); h.step();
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

test('a photo tap keeps its target while a swipe starting there can take over', () => {
  for (const gesture of ['tap', 'swipe', 'early']) {
    const h = harness(4), a = finger(h), b = h.cards[1];
    const photo = finger(h, b, '[data-image-inspect]');
    a('start'); a('move', 60); a('end', 60);
    h.step(80); b.visualTop = gesture === 'early' ? 200 : 45;
    photo('start'); photo('move', 214);
    assert.equal(h.feed.scrollTop, 0, 'keep native image activation in place');
    b.visualTop = 15;
    if (gesture !== 'tap') photo('move', 60);
    photo('end', gesture === 'tap' ? 220 : 60);
    h.step(); h.step();
    assert.equal(h.current(), gesture === 'swipe' ? 'w3' : 'w2');
    assert.deepEqual(h.likes, []);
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
  assert.equal(h.cards[0].style.opacity, '');
  assert.equal(h.cards[0].style.visibility, '');
  assert.equal(h.cards[0].style.scrollSnapAlign, '');
  assert.equal(vm.runInContext('feedMotionLocked', h.context), false);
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
  const h = harness(40); h.feed.scrollTop = 29 * 700;
  h.key('ArrowLeft');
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

test('the swipe flight runs as compositor animations and lands in one frame', () => {
  const anims = [], h = harness(3, 700, anims);
  h.key('ArrowLeft'); h.step(10); h.step(10);
  const [fly, lift] = anims;
  assert.equal(fly.el, h.cards[0]); assert.equal(lift.el, h.cards[1]);
  // The card leaves straight to the side; only the next article rises.
  assert.match(fly.frames.at(-1).transform, /translate3d\(-1200px,0px,0\)/);
  assert.match(lift.frames.at(-1).transform, /translate3d\(0,-700px,0\)/);
  assert.equal(h.feed.scrollTop, 0, 'no scroll writes during the flight');
  assert.equal(h.cards[0].style.transform, undefined, 'no per-frame transform writes');
  assert.equal(h.cards[1].style.contentVisibility, 'visible');
  for (const anim of anims) anim.playState = 'finished';
  h.step(10);
  assert.equal(h.feed.scrollTop, 700);
  assert.ok(anims.every(anim => anim.cancelled), 'transforms come off as the scroll lands');
  assert.equal(h.cards[1].style.contentVisibility, '');
  h.step(10);
  assert.equal(h.current(), 'w2');
  assert.equal(vm.runInContext('feedMotionLocked', h.context), false);
});

test('wheel and vertical keyboard input cannot fight a swipe animation', () => {
  const h = harness(3); h.key('ArrowLeft');
  assert.equal(h.dispatch('feed', 'wheel').prevented, true);
  assert.equal(h.key('ArrowDown').prevented, true);
  assert.equal(h.feed.style.overflowY, 'hidden');
  assert.equal(h.feed.scrollTop, 0);
  h.step(); h.step();
  assert.equal(h.feed.style.overflowY, '');
  assert.equal(h.current(), 'w2');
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

// Reproduce a native pan with a 41ms gap between its last two samples.
// The browser can deliver the last move and lift together and snap backward.
function nativeRelease(h, mode = '') {
  const touch = finger(h, h.cards[0], '', true);
  touch('start', 200, 500, 1, 0);
  for (const [time, dy] of [[34,64],[62,128],[94,192],[135,256]]) {
    touch('move', 200, 500 - dy, 1, time);
    h.feed.scrollTop = dy - 15;
    h.dispatch('feed', 'scroll');
  }
  if (mode === 'jitter') touch('move', 202, 245, 1, 211);
  const lift = mode === 'hold' || mode === 'jitter' ? 227 : 156;
  touch(mode === 'cancel' ? 'cancel' : 'end', 200, mode === 'reverse' ? 254 : 244, 1, lift);
}

// A straight drag starts native scrolling. A diagonal start can leave the
// reader in control after it prevents the first ambiguous move.
function settledDrag(drift, path, lift = 8) {
  const h = harness(5, 844), touch = finger(h, h.cards[1]);
  h.feed.scrollTop = 844;
  touch('start', 200, 600, 4, 2000);
  for (const [ms, up] of path) {
    touch('move', 200 + drift, 600 - up, 4, 2000 + ms);
    if (!drift) {
      // Native scrolling can cover less ground than the finger.
      h.feed.scrollTop = 844 + Math.max(0, up - 28);
      h.dispatch('feed', 'scroll');
    }
  }
  const [ms, up] = path.at(-1);
  touch('end', 200 + drift, 600 - up, 4, 2000 + ms + lift);
  if (!drift) {
    h.feed.scrollTop -= 6;
    h.dispatch('feed', 'scroll');
    if (h.feed.style.scrollSnapType !== 'none') h.feed.scrollTop = 844;
  }
  h.step(900);
  assert.deepEqual(h.likes, []);
  assert.equal(h.feed.style.overflowY || '', '');
  return h.feed.scrollTop;
}

// Chromium can keep scrolling every frame while delivering only the start
// and end of a slow stroke as touchmove events. These positions are from a
// 99 px drag in 272 ms, followed 112 ms later by a second drag on the arrival.
function sparsePan(sign, mode = 'steady') {
  const h = harness(7, 726);
  const base = 3 * 726, y = sign > 0 ? 611 : 239;
  h.feed.scrollTop = base;
  const touch = finger(h, h.cards[3], '', true);
  touch('start', 190, y, 1, 0);
  for (const [ms, distance] of [[9,3], [16,6], [25,9], [42,15], [58,21]])
    touch('move', 190, y - sign * distance, 1, ms);
  for (const [ms, distance] of [[59,3], [75,10], [92,17], [109,23], [126,29], [142,35],
                               [159,41], [176,47], [192,53], [209,59], [226,65], [242,71], [259,77]]) {
    if (mode === 'still' || (mode === 'pause' && ms > 92 && ms < 226)) continue;
    if (mode === 'early' && ms > 176) continue;
    const delta = mode === 'opposite' ? -distance : mode === 'jitter' ? distance % 3 : distance;
    h.feed.scrollTop = base + sign * delta;
    h.dispatch('feed', 'scroll', {timeStamp:ms});
  }
  const distance = mode === 'small' ? 43 : 99;
  touch('move', 190, y - sign * distance, 1, 272);
  touch(mode === 'cancel' ? 'cancel' : 'end', 190, y - sign * distance, 1, mode === 'hold' ? 375 : 272);
  return h;
}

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

test('rotation, zoom, dialogs, a cancelled contact and a replaced feed still discard the old rise', () => {
  for (const mode of ['rotate', 'zoom', 'hidden', 'dialog', 'cancel', 'reset']) {
    const h = harness(5, 800);
    startUp(h);
    if (mode === 'rotate') h.context.window.innerWidth = 610;
    if (mode === 'zoom') h.context.window.visualViewport = {scale:2};
    if (mode === 'hidden') h.context.document.hidden = true;
    if (mode === 'dialog') h.overlay('reader', true, true);
    if (mode === 'cancel') { const press = finger(h); press('start'); press('cancel'); }
    if (mode === 'reset') h.reset();
    changeFeedHeight(h, 740);
    const top = h.feed.scrollTop;
    h.step(900);
    assert.equal(h.feed.scrollTop, top, mode);
    assert.equal(h.feed.style.scrollSnapType, '', mode);
    assert.equal(h.feed.style.overflowY, '', mode);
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

function thumbSwipe(h, distance, duration, {rest = 0, hold = 12, drift = 0} = {}) {
  const touch = finger(h, h.cards[1]);
  const top = h.feed.scrollTop;
  touch('start', 190, 620);
  h.step(rest);
  const steps = Math.round(duration / 16);
  for (let i = 1; i <= steps; i++) {
    h.step(duration / steps);
    touch('move', 190 + drift * i / steps, 620 - distance * i / steps);
  }
  assert.equal(h.feed.scrollTop, top + distance, 'the card follows the whole stroke');
  h.step(hold);
  touch('end', 190 + drift, 620 - distance);
}

test('a busy callback before a glide frame cannot change its position on the same timeline', () => {
  function positions(late) {
    const h = harness(5, 844);
    startUp(h);
    const clock = h.context.performance.now;
    const offsets = [];
    for (let i = 0; i < 12; i++) {
      h.context.performance.now = () => clock() + (late && i % 2 ? 8 : 0);
      h.step(1000 / 60);
      offsets.push(h.feed.scrollTop);
    }
    return offsets;
  }
  assert.deepEqual(positions(true), positions(false));
});

test('ambiguous moves still count toward the release speed of a sideways swipe', () => {
  for (const sign of [-1, 1]) for (const fast of [false, true]) {
    const h = harness(4), touch = finger(h);
    const path = fast
      ? [[13,17],[15,19],[16,20],[17,21],[18,22],[19,23],[45,25],[72,27]]
      : [[18,14],[37,30],[44,36],[48,39],[50,41],[55,42]];
    touch('start', 200, 500);
    for (const [dx, up] of path) {
      h.step(fast ? 20 : 16); touch('move', 200 + sign * dx, 500 - up);
    }
    const [dx, up] = path.at(-1);
    touch('end', 200 + sign * dx, 500 - up);
    h.step(900); h.step(20);
    assert.equal(h.current(), fast ? 'w2' : 'w1');
    assert.deepEqual(h.likes, fast && sign > 0 ? ['w1'] : []);
    assert.equal(h.refreshes, 0);
  }
});

test('regrabbing a settling card needs a deliberate second flick and an available destination', () => {
  for (const mode of ['tap', 'small', 'hold', 'reverse', 'cancel', 'pinch', 'tail', 'slow', 'returning']) {
    const h = harness(mode === 'tail' ? 2 : 5, 600);
    startUp(h);
    if (mode === 'returning') h.feed.scrollTop = 123;
    const next = finger(h, h.cards[1]);
    next('start', 200, 500);
    h.step(mode === 'slow' ? 550 : 55);
    const y = mode === 'tap' ? 500 : mode === 'small' ? 484 : 280;
    if (mode !== 'tap') next('move', 200, y);
    h.feed.scrollTop = 435; h.dispatch('feed', 'scroll');
    if (mode === 'hold') h.step(180);
    if (mode === 'pinch') h.dispatch('feed', 'touchstart', {touches: [{}, {}]});
    next(mode === 'cancel' ? 'cancel' : 'end', 200, mode === 'reverse' ? 370 : y);
    h.step(900);
    assert.ok(h.feed.scrollTop <= 600, mode);
    assert.equal(h.current(), 'w2', mode);
    assert.deepEqual(h.likes, [], mode);
  }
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


test('a delayed touch save hands off only after confirmation on the same idle card', async () => {
  for (const state of ['confirmed', 'failed', 'new touch', 'new feed', 'other article']) {
    const anims = [], h = harness(3, 700, anims), [a, b] = h.cards;
    const write = Promise.withResolvers();
    h.context.toggleLike = id => write.promise.then(ok => {
      if (ok) h.context.liked.set(id, {});
      return ok;
    });
    const first = finger(h, a);
    first('start'); first('move', 360); first('end', 360);
    h.step(500);
    // A pending save retracts the preview and must not start a flight.
    assert.equal(anims.length, 2);
    assert.equal(anims[0].frames[1].zIndex, 2);
    assert.equal(anims[1].frames[1].transform, 'none');
    assert.ok(anims.every(anim => !anim.options.fill));
    assert.equal(h.current(), 'w1');
    anims.length = 0;
    if (state === 'new touch') first('start');
    if (state === 'new feed') h.context.fillGeneration++;
    if (state === 'other article') { a.dataset.id = 'w3'; h.context.liked.set('w3', {}); }
    write.resolve(state !== 'failed');
    await new Promise(resolve => setImmediate(resolve));
    if (state !== 'confirmed') {
      assert.equal(anims.length, 0, state);
      continue;
    }
    assert.equal(anims.length, 2);
    assert.equal(anims[1].frames.length, 2);
    h.step(90); b.visualTop = 70;
    const next = finger(h, b);
    next('start'); next('move', 60); next('end', 60);
    h.step(); h.step();
    assert.equal(h.current(), 'w3');
    assert.deepEqual([...h.context.liked.keys()], ['w1']);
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

test('a vertical stroke never replays on the outgoing or barely visible destination of a sideways swipe', () => {
  for (const index of [0, 1]) {
    const h = harness(4, 844, []), first = finger(h), next = finger(h, h.cards[index]);
    first('start'); first('move', 55); first('end', 55);
    h.step(40); h.cards[1].visualTop = 480;
    next('start', 200, 600);
    h.step(60); h.cards[1].visualTop = 260; next('move', 200, 490);
    h.step(40); next('move', 200, 390); next('end', 200, 390);
    h.step(1300); h.step(20);
    assert.equal(h.current(), 'w2');
    assert.deepEqual(h.likes, []);
    assert.equal(h.pendingFrames, 0);
    assert.equal(h.refreshes, 0);
  }
});


test('a sideways stroke during a vertical glide keeps the exact visible position and article', () => {
  for (const sign of [1,-1]) for (const side of [-1,1]) for (const mode of ['commit','cancel','reset','refused']) {
    const h = verticalFromRest(sign, .68), index = 3 + sign;
    const top = h.feed.scrollTop, card = h.cards[index], x = side > 0 ? 100 : 270;
    const touch = finger(h, card);
    touch('start', x, 445, 2);
    if (mode === 'refused') h.context.saveArticle = () => false;
    h.step(28); touch('move', x + side * 46, 445, 2);
    h.step(41); touch('move', x + side * 155, 445, 2);
    assert.equal(h.feed.scrollTop, top, 'no snap as the new drag starts');
    assert.equal(h.current(), card.dataset.id);
    if (mode === 'reset') h.reset();
    else touch(mode === 'cancel' ? 'cancel' : 'end', x + side * 155, 445, 2);
    h.step(1200); h.step(32);
    const commit = mode === 'commit' || (side < 0 && mode === 'refused');
    assert.equal(h.current(), mode === 'reset' ? 'w1000' : 'w' + (index + 1 + Number(commit)), [sign,side,mode].join('/'));
    assert.deepEqual(h.likes, commit && side > 0 ? [card.dataset.id] : []);
    assert.notEqual(h.feed.style.scrollSnapType, 'none');
    assert.notEqual(h.feed.style.overflowY, 'hidden');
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
    const anims = [], h = harness(6, 800, anims, false, true);
    h.feed.scrollTop = 2 * 800;
    flick(h, h.cards[2], sign);
    const target = h.cards[2 + sign];
    assert.equal(h.feed.scrollTop, (2 + sign) * 800, 'the scroll offset moves once, at release');
    assert.equal(h.current(), target.dataset.id);
    const running = liveAnims(anims);
    assert.ok(running.length >= 2, 'both visible articles move together');
    assert.ok(running.every(anim => anim.frames.at(-1).transform === 'translate3d(0,0px,0)'));
    // The first frame continues from where the finger left the feed.
    assert.equal(offsetOf(running[0].frames[0]), sign * (800 - 170));
    assert.equal(vm.runInContext('feedGliding', h.context), true);
    h.step(400);
    assert.equal(liveAnims(anims).length, running.length, 'still gliding');
    h.step(600);
    assert.equal(liveAnims(anims).length, 0);
    assert.ok(h.cards.every(card => !card.style.transform), 'no transform remains after landing');
    assert.equal(vm.runInContext('feedGliding', h.context), false);
    const before = h.ensureCalls;
    h.tick(60);
    assert.ok(h.ensureCalls > before, 'new articles are prepared once the glide has landed');
    assert.deepEqual(h.likes, []);
  }
});

test('a second flick at any point of a glide keeps going to the following article', () => {
  for (const progress of [.1, .2, .3, .5, .8, .9]) for (const sign of [1, -1]) {
    const anims = [], h = harness(8, 800, anims, false, true);
    h.feed.scrollTop = 3 * 800;
    flick(h, h.cards[3], sign);
    const glide = liveAnims(anims)[0], duration = glide.options.duration;
    h.step(progress * duration);
    const elapsed = progress * duration;
    const expected = glideAt(glide, elapsed);
    const arriving = h.cards[3 + sign], touch = finger(h, arriving);
    touch('start', 200, 500);
    // Contact alone never stops the glide.
    assert.equal(liveAnims(anims).length > 0, true, 'a resting thumb does not catch the glide');
    touch('move', 200, 500 - sign * 30);
    // The glide's position at contact, plus the finger's travel since contact.
    assert.ok(Math.abs(offsetOf(arriving.style) - (expected - sign * 30)) < 1,
      `${progress}/${sign}: the takeover keeps the visible position (${offsetOf(arriving.style)} vs ${expected})`);
    h.step(16); touch('move', 200, 500 - sign * 90);
    h.step(16); touch('move', 200, 500 - sign * 160);
    touch('end', 200, 500 - sign * 160);
    assert.equal(h.feed.scrollTop, (3 + 2 * sign) * 800, `${progress}/${sign}: one article past the glide's destination`);
    h.step(1200);
    assert.equal(h.current(), 'w' + (4 + 2 * sign));
    assert.ok(h.cards.every(card => !card.style.transform));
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

test('a sideways swipe waits for an arriving article but acts as soon as it has nearly landed', () => {
  for (const late of [false, true]) {
    const anims = [], h = harness(6, 800, anims, false, true);
    flick(h, h.cards[0], 1);
    const glide = liveAnims(anims)[0], launched = h.context.performance.now();
    h.step(late ? glide.options.duration * .8 : 60);
    const touch = finger(h, h.cards[1]);
    touch('start', 100, 400);
    h.step(20); touch('move', 150, 402);
    h.step(20); touch('move', 260, 404);
    touch('end', 260, 404);
    if (!late) {
      // Lifted while the article is still far away: nothing jumps, and the
      // flick plays once the article has nearly landed.
      assert.deepEqual(h.likes, [], 'no save while far away');
      assert.ok(liveAnims(anims).includes(glide), 'the glide is not cut short');
      for (let i = 0; i < 60 && !h.likes.length; i++) h.step(16);
      const left = glideAt(glide, h.context.performance.now() - launched);
      assert.ok(Math.abs(left) <= 800 * .12 + 1, `the save waits until the article is ${Math.round(left)}px from its place`);
    }
    h.step(1200); h.step(100); h.step(20);
    assert.deepEqual(h.likes, ['w2'], 'the arriving article is saved');
    assert.equal(h.current(), 'w3');
    assert.ok(h.cards.every(card => !card.style.transform || card.style.transform === 'translateZ(0)'));
  }
});

test('a quick flick lifted during a glide is dropped by a new touch or a re-flick', () => {
  for (const next of ['touch', 'reflick']) {
    const anims = [], h = harness(8, 800, anims, false, true);
    flick(h, h.cards[0], 1);
    h.step(60);
    const side = finger(h, h.cards[1]);
    side('start', 100, 400);
    h.step(20); side('move', 150, 402);
    h.step(20); side('move', 260, 404);
    side('end', 260, 404);
    if (next === 'touch') {
      const tap = finger(h, h.cards[1]);
      tap('start', 200, 300); h.step(40); tap('end', 200, 300);
      h.step(1300); h.step(20);
      assert.equal(h.current(), 'w2', 'a new touch cancels the queued flick');
    } else {
      flick(h, h.cards[1], 1);
      h.step(1300); h.step(20);
      assert.equal(h.current(), 'w3', 'the re-flick goes on; the flick was meant for w2');
    }
    assert.deepEqual(h.likes, []);
  }
});

test('a sideways stroke started early is held, not dropped, until the arriving article nearly lands', () => {
  const anims = [], h = harness(6, 800, anims, false, true);
  flick(h, h.cards[0], 1);
  const glide = liveAnims(anims)[0];
  h.step(120);
  // The finger lands on the article leaving the screen; the stroke goes to the one arriving.
  const touch = finger(h, h.cards[0]);
  touch('start', 100, 400);
  h.step(20); touch('move', 150, 402);
  h.step(20); touch('move', 200, 403);
  assert.ok(liveAnims(anims).includes(glide), 'the glide keeps going under the held stroke');
  h.step(glide.options.duration * .7); touch('move', 230, 404);
  h.step(20); touch('move', 260, 404);
  touch('end', 260, 404);
  h.step(1200); h.step(100); h.step(20);
  assert.deepEqual(h.likes, ['w2'], 'the arriving article is saved');
  assert.equal(h.current(), 'w3');
});

test('a swipe up as a save or skip finishes carries on past the arriving article', () => {
  // `touch`: the sideways handler lands the flight when the finger touches the
  // nearly arrived article. `ended`: the flight lands on its own before the
  // finger moves (a photo touch defers the landing).
  for (const sign of [1, -1]) for (const end of ['touch', 'ended']) {
    const anims = [], h = harness(6, 800, anims, false, true), [a, b] = h.cards;
    let rise = null, riseAnim = null;
    h.feed.animate = frames => {
      rise = Number(/translateY\((-?[\d.]+)px\)/.exec(frames[0].transform)[1]);
      return riseAnim = {playState: 'running', cancel() { this.playState = 'idle'; rise = null; }};
    };
    h.feed.getBoundingClientRect = () => ({top: 30 + (rise ?? 0)});
    const side = finger(h, a);
    side('start'); h.step(40); side('move', 220 + sign * 50); side('end', 220 + sign * 50);
    h.step(250);
    // The arriving article is 60 px from its place: within a fifth of the screen.
    b.visualTop = 60;
    const touch = finger(h, b, end === 'ended' ? '[data-image-inspect]' : '');
    touch('start', 200, 600);
    if (end === 'ended') {
      for (const anim of anims) if (!anim.cancelled) anim.playState = 'finished';
      h.step(16); h.step(16);
    }
    assert.equal(vm.runInContext('feedMotionLocked', h.context), false, `${sign}/${end}: the flight has landed`);
    h.step(16); touch('move', 200, 560);
    if (end === 'touch') {
      assert.equal(riseAnim?.playState, 'idle', 'the finger takes over the rest of the rise');
      assert.equal(offsetOf(b.style), 20, 'no jump: 60 px still to rise, less the finger\'s 40 px');
    } else assert.equal(offsetOf(b.style), -40);
    h.step(16); touch('move', 200, 500);
    h.step(16); touch('move', 200, 430);
    touch('end', 200, 430);
    assert.equal(h.feed.scrollTop, 1600, `${sign}/${end}: the swipe goes one past the arriving article`);
    h.step(1300); h.step(20);
    assert.equal(h.current(), 'w3');
    assert.deepEqual(h.likes, sign > 0 ? ['w1'] : []);
    assert.ok(h.cards.every(card => !card.style.transform || card.style.transform === 'translateZ(0)'));
    assert.equal(h.refreshes, 0);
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
