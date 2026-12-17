import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const savedKeys = (src => src.slice(src.indexOf('// Page IDs repeat across editions'), src.indexOf('// Saves from before language-aware keys')))(fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'));

const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const geometry = source.slice(source.indexOf('// ── FEED GEOMETRY'), source.indexOf('// ── BOOT'));
const pull = source.slice(source.indexOf('// ── PULL TO REFRESH'), source.indexOf('// ── RENDER'));
const navigationStart = source.indexOf('(function() {', source.indexOf('// rAF-driven swipe engine'));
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
  function step(time = 1000) {
    now += time;
    const pending = [...raf.values()]; raf.clear();
    for (const callback of pending) callback(now);
  }
  return {
    context, feed, likes, get cards() { return cards; }, get ensureCalls() { return ensureCalls; },
    indicator: namedElement('ptrIndicator'), get refreshes() { return refreshes; },
    tick(ms) {
      now += ms;
      for (const [id, entry] of timers) if (entry.at <= now) { timers.delete(id); entry.fn(); }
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
  assert.match(fly.frames.at(-1).transform, /translate3d\(-1200px,-700px,0\)/);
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

test('small native wheel deltas keep their feel and a large final packet stops at the original neighbour', () => {
  for (const swipe of [true, false]) {
    const h = harness(6);
    h.context.swipeEnabled = swipe;
    for (const deltaY of [42, 172, 246]) {
      assert.equal(h.dispatch('feed','wheel',{deltaY}).prevented, false);
      h.feed.scrollTop += deltaY; // native scroll before the next packet
      h.dispatch('feed','scroll');
      h.tick(20);
    }
    assert.ok(h.dispatch('feed','wheel',{deltaY: 520}).prevented);
    assert.equal(h.feed.scrollTop, 700);
    assert.ok(h.dispatch('feed','wheel',{deltaY: 185}).prevented);
    assert.equal(h.current(), 'w2');
    assert.deepEqual(h.likes, []);
  }
});

test('non-cancelable native touch momentum in either direction cannot run through a second snap point', () => {
  for (const sign of [-1, 1]) {
    const h = harness(8, 616);
    h.feed.scrollTop = 3 * 616;
    const touch = finger(h, h.cards[3], '', true);
    touch('start'); touch('move', 220, 310 - sign * 120);
    h.feed.scrollTop += sign * 550;
    h.dispatch('feed', 'scroll');
    assert.equal(h.feed.scrollTop, 3 * 616 + sign * 550, 'ordinary scrolling stays native');
    touch('end', 220, 310 - sign * 120);
    for (const delta of [590, 604, 835]) {
      h.tick(105);
      h.feed.scrollTop = 3 * 616 + sign * delta;
      h.dispatch('feed', 'scroll');
    }
    assert.equal(h.feed.scrollTop, (3 + sign) * 616);
    assert.ok(h.feed.classList.contains('stopping-fling'));
    h.step(16);
    assert.ok(h.feed.classList.contains('stopping-fling'));
    h.step(16);
    assert.equal(h.feed.classList.contains('stopping-fling'), false);
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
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

test('a short upward flick works after settling, with or without a diagonal start', () => {
  const path = [[25, 17], [60, 29], [98, 39], [151, 57]];
  for (const drift of [0, 13]) {
    assert.equal(settledDrag(drift, path), 1688, 'flick');
    assert.equal(settledDrag(drift, path, 92), 844, 'hold');
    assert.equal(settledDrag(drift, path.map(([t,y]) => [t * 2,y])), 844, 'slow');
    assert.equal(settledDrag(drift, [...path.slice(0,3), [151, 42]]), 844, 'tiny');
  }
});

test('a diagonal start that cancels native scroll still accepts a normal swipe', () => {
  const path = Array.from({length:10}, (_, i) => [(i + 1) * 44, (i + 1) * 15]);
  assert.equal(settledDrag(13, path), 1688);
  assert.equal(settledDrag(13, path, 90), 844, 'a pause before lift stays put');
  const eased = [[50,16],[105,35],[162,52],[230,74],[305,96],[370,120],[440,144],
    [505,165],[553,175],[568,177],[584,179],[600,180]];
  assert.equal(settledDrag(13, eased, 30), 1688, 'the last small samples still belong to the swipe');
});

test('the article touched during a slow snap can become current by the first move', () => {
  const h = harness(5, 844), first = finger(h);
  first('start', 190, 620);
  for (let i = 1; i <= 10; i++) {
    h.step(44); first('move', 190, 620 - i * 15);
    h.feed.scrollTop = i * 14;
  }
  first('end', 190, 470);
  h.step(65); h.feed.scrollTop = 390;
  const next = finger(h, h.cards[1]);
  next('start', 190, 620);
  // The native snap progresses while the browser waits for touch slop.
  h.feed.scrollTop = 495;
  for (let i = 1; i <= 10; i++) {
    h.step(44); next('move', 190, 620 - i * 15);
  }
  assert.equal(h.feed.scrollTop, 630, 'count the native motion only once');
  next('end', 190, 470); h.step(850);
  assert.equal(h.current(), 'w3');
  assert.equal(h.feed.scrollTop, 1688);
  assert.deepEqual(h.likes, []);
  assert.equal(h.refreshes, 0);
});

test('a pause during a settled drag requires a fresh flick, even with thumb jitter', () => {
  for (const drift of [0, 13]) for (const jitter of [[], [[160,106], [220,109]]]) {
    const path = [[25,17], [50,56], [90,108], ...jitter, [280,122]];
    assert.equal(settledDrag(drift, [...path, [334,136]]), 844, 'small adjustment');
    assert.equal(settledDrag(drift, [...path, [334,193]]), 1688, 'new flick');
  }
});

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

test('continuous native travel through sparse touch samples preserves both short swipes', () => {
  for (const sign of [-1, 1]) {
    const h = sparsePan(sign);
    assert.equal(h.feed.style.scrollSnapType, 'none', 'the first stroke committed');
    h.step(112);
    const before = h.feed.scrollTop, next = finger(h, h.cards[3 + sign]);
    const y = sign > 0 ? 611 : 239;
    next('start', 190, y, 2, 384);
    for (let i = 1; i <= 11; i++) {
      next('move', 190, y - sign * i * 9, 2, 384 + i * 24);
      assert.equal(h.feed.scrollTop, before + sign * i * 9);
    }
    next('end', 190, y - sign * 99, 2, 656);
    h.step(900);
    assert.equal(h.feed.scrollTop, (3 + 2 * sign) * 726);
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('a pause, jitter, contrary scroll or cancelled input cannot substitute for native progress', () => {
  for (const sign of [-1, 1]) for (const mode of ['still', 'pause', 'early', 'opposite', 'jitter', 'small', 'cancel', 'hold']) {
    const h = sparsePan(sign, mode);
    assert.notEqual(h.feed.style.scrollSnapType, 'none', mode);
    h.step(900);
    assert.equal(h.current(), 'w4', mode);
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('a fast native flick that starts sliding back can still reach its one adjacent stop', () => {
  for (const again of [false, true]) {
    const h = harness(5, 600);
    nativeRelease(h);
    assert.equal(h.feed.style.scrollSnapType, 'none', 'the qualified flick owns its release immediately');
    for (const top of [239, 233, 215]) {
      h.tick(16);
      h.feed.scrollTop = top; h.dispatch('feed', 'scroll');
      assert.equal(h.feed.scrollTop, 241, 'discard the late backward frame');
    }
    h.step(145);
    assert.equal(h.current(), 'w2');
    if (again) {
      const next = finger(h, h.cards[1]);
      next('start', 200, 500);
      h.step(65); next('move', 200, 473);
      h.step(90); next('move', 200, 443); next('end', 200, 443);
    }
    h.tick(265); h.step(800);
    assert.equal(h.feed.scrollTop, again ? 1200 : 600);
    assert.equal(h.feed.style.scrollSnapType, '');
    assert.equal(h.feed.style.overflowY, '');
    assert.deepEqual(h.likes, []);
  }
});

test('after an animated landing a programmatic previous-article move is immediately available', () => {
  const h = harness(5, 600);
  nativeRelease(h);
  h.tick(16);
  h.feed.scrollTop = 232; h.dispatch('feed', 'scroll');
  h.step(750);
  assert.equal(h.feed.scrollTop, 600);
  assert.equal(h.feed.style.scrollSnapType, '');
  h.feed.scrollTo({top:0, behavior:'instant'}); h.dispatch('feed', 'scroll');
  assert.equal(h.feed.scrollTop, 0);
});

test('reduced motion shows the first stop before another short swipe can advance', () => {
  for (const gap of [24, 120]) {
    const h = harness(5, 844, null, true);
    for (let page = 0; page < 2; page++) {
      const touch = finger(h, h.cards[page]);
      touch('start', 190, 620);
      for (let step = 1; step <= 4; step++) {
        h.step(40);
        touch('move', 190, 620 - step * 15);
        if (!page) {
          h.feed.scrollTop = step * 15 - 10;
          h.dispatch('feed', 'scroll');
        }
      }
      touch('end', 190, 560);
      assert.equal(h.feed.scrollTop, (page + 1) * 844);
      h.step(gap);
    }
    h.step(120);
    assert.equal(h.feed.style.overflowY, '');
    assert.equal(h.feed.style.scrollSnapType, '');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('late momentum cannot undo an instant landing, and a fresh touch immediately owns it', () => {
  for (const mode of ['late', 'down', 'up', 'reset', 'key', 'expired']) {
    const h = harness(6, 600, null, true);
    nativeRelease(h);
    h.tick(16);
    h.feed.scrollTop = 233; h.dispatch('feed', 'scroll');
    assert.equal(h.feed.scrollTop, 600, 'reduced motion lands immediately');
    h.step(95);
    assert.equal(h.feed.style.overflowY, '');
    const touch = finger(h, h.cards[1], '', true);
    if (mode === 'reset') h.reset();
    if (mode === 'key') h.key('Escape');
    if (mode === 'expired') h.tick(280);
    if (mode === 'up' || mode === 'down') {
      touch('start', 210, 500);
      h.step(45); touch('move', 210, mode === 'up' ? 474 : 542);
    }
    if (mode === 'up') {
      h.step(65); touch('move', 210, 432); touch('end', 210, 432);
      assert.equal(h.feed.scrollTop, 1200);
    } else {
      for (const y of [580, 548, 0]) {
        h.feed.scrollTop = y; h.dispatch('feed', 'scroll');
        assert.equal(h.feed.scrollTop, mode === 'late' ? 600 : y, mode);
      }
    }
    assert.equal(h.refreshes, 0);
    assert.deepEqual(h.likes, []);
  }
});

test('a committed stop survives late frames but respects holds, reversals and interruptions', () => {
  for (const mode of ['hold','jitter','reverse','cancel','late','halfway','replaced','key','dialog','new touch']) {
    const h = harness(5, 600);
    nativeRelease(h, mode);
    if (mode === 'late') h.tick(150);
    if (mode === 'halfway') { h.feed.scrollTop = 310; h.dispatch('feed', 'scroll'); }
    if (mode === 'replaced') h.cards[1].remove();
    if (mode === 'key') h.key('Escape');
    if (mode === 'dialog') h.overlay('reader', true, true);
    if (mode === 'new touch') finger(h)('start');
    h.feed.scrollTop = 215; h.dispatch('feed', 'scroll');
    h.step(900);
    const landing = mode === 'halfway' || mode === 'late';
    assert.equal(h.feed.scrollTop, landing ? 600 : mode === 'new touch' ? 241 : 215, mode);
    if (mode !== 'new touch') assert.notEqual(h.feed.style.overflowY, 'hidden', mode);
    assert.deepEqual(h.likes, []);
  }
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

test('browser bar changes preserve an accepted native or interrupted rise, including across a new touch', () => {
  for (const previous of [false, true]) for (const repeat of [false, true]) {
    const h = harness(7, 800);
    startUp(h);
    if (previous) {
      const touch = finger(h, h.cards[1]);
      touch('start', 200, 580);
      for (let i = 1; i <= 7; i++) { h.step(22); touch('move', 200, 580 - 16 * i); }
      touch('end', 200, 468); h.step(90);
    }
    const target = previous ? 2 : 1;
    for (const height of [855, 780, 820]) {
      const ratio = h.feed.scrollTop / h.feed.clientHeight;
      changeFeedHeight(h, height);
      const top = h.feed.scrollTop;
      assert.ok(Math.abs(top - ratio * height) < 1, 'keep fractional progress on the same article');
      for (const badSnap of [0, target * height]) {
        h.feed.scrollTop = badSnap; h.dispatch('feed', 'scroll');
        assert.equal(h.feed.scrollTop, top, 'discard a stale snap in either direction');
      }
      h.step(20);
      assert.ok(h.feed.scrollTop > top && h.feed.scrollTop < target * height);
    }
    if (repeat) {
      const next = finger(h, h.cards[target]);
      next('start', 200, 600);
      for (let i = 1; i <= 8; i++) { h.step(20); next('move', 200, 600 - 7 * i); }
      next('end', 200, 544);
    }
    h.step(!repeat && previous ? 590 : 800);
    assert.equal(h.feed.scrollTop, (target + Number(repeat)) * 820);
    assert.equal(h.feed.style.scrollSnapType, '');
    assert.equal(h.feed.style.overflowY, '');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('the viewport anchor cannot paint a different position during a rise or regrab', () => {
  const atlas = fs.readFileSync(new URL('../public/atlas.js', import.meta.url), 'utf8');
  for (const phase of ['rise', 'contact', 'drag']) {
    const h = harness(7, 800);
    // Install the same two resize listeners in page order. A later scroll
    // can correct the final position while still exposing a bad frame.
    vm.runInContext(atlas.slice(atlas.indexOf('function installViewportContinuity'),
      atlas.lastIndexOf('installViewportContinuity(document')), h.context);
    h.context.installViewportContinuity(h.feed, h.context.window);
    startUp(h);
    const touch = finger(h, h.cards[1]);
    if (phase !== 'rise') {
      touch('start', 195, 600);
      h.feed.scrollTop = 360; h.dispatch('feed', 'scroll');
      if (phase === 'drag') { h.step(32); touch('move', 195, 550); }
    }
    for (const height of [840, 817, 790]) {
      changeFeedHeight(h, height);
      const position = h.feed.scrollTop;
      h.step(16);
      if (phase === 'rise') assert.ok(h.feed.scrollTop > position && h.feed.scrollTop < height, 'no snap to either stop');
      else {
        assert.equal(h.feed.scrollTop, position, 'a resting thumb holds its place');
        if (phase === 'contact') assert.ok(Math.abs(position - height * .45) < .01, 'preserve the latest native position');
      }
      h.dispatch('feed', 'scroll');
    }
    if (phase === 'contact') {
      const position = h.feed.scrollTop;
      touch('move', 195, 570);
      assert.ok(Math.abs(h.feed.scrollTop - position - 30) < .01, 'continue from the visible offset');
    }
    if (phase !== 'rise') touch('cancel', 195, 570);
    h.step(900);
    assert.equal(h.feed.scrollTop, 790);
    assert.equal(h.feed.style.scrollSnapType, '');
  }
});

test('height changes during a drag keep the finger in charge, including deliberate holds and cancellations', () => {
  for (const rising of [false, true]) for (const finish of ['up', 'cancel', 'hold']) {
    const h = harness(5, 800);
    if (rising) startUp(h);
    const contact = finger(h, h.cards[Number(rising)]);
    contact('start', 200, 570);
    h.step(42); contact('move', 200, 540);
    if (!rising) h.feed.scrollTop = 18;
    changeFeedHeight(h, 860);
    const top = h.feed.scrollTop;
    h.step(48); contact('move', 202, 511);
    assert.ok(Math.abs(h.feed.scrollTop - top - 29) < 1, 'new height keeps the next finger delta');
    if (finish === 'hold') h.step(145);
    contact(finish === 'cancel' ? 'cancel' : 'end', 202, 511);
    if (!rising && finish === 'cancel') {
      assert.equal(h.feed.scrollTop, top + 29, 'no snap on cancellation');
      h.step(32);
      assert.ok(h.feed.scrollTop > 0 && h.feed.scrollTop < top + 29, 'ease back to the starting card');
    }
    h.step(900);
    const expected = Number(rising) + Number(finish === 'up');
    assert.equal(h.current(), 'w' + (expected + 1), finish);
    assert.equal(h.feed.scrollTop, expected * 860, finish);
    assert.equal(h.feed.style.scrollSnapType, '');
    assert.equal(h.feed.style.overflowY, '');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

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

test('a light stroke can immediately follow another, even after a cancelled or resting touch', () => {
  for (const pause of ['none', 'rest', 'drift', 'interrupt', 'cancel', 'hold']) {
    const h = harness(5, 844);
    const touch = finger(h);
    touch('start', 190, 620);
    for (let i = 1; i <= 5; i++) {
      h.step(34); touch('move', 190, 620 - 12 * i);
      h.feed.scrollTop = Math.max(0, i * 12 - 17); h.dispatch('feed', 'scroll');
    }
    touch('end', 190, 560);
    h.step(18); h.feed.scrollTop = 58; h.dispatch('feed', 'scroll');
    if (pause !== 'none') {
      touch('start', 190, 600);
      const drag = pause === 'cancel' || pause === 'hold';
      const y = drag ? 544 : pause === 'drift' ? 605 : 600;
      if (drag) { h.step(49); touch('move', 190, 578); }
      if (y !== 600) { h.step(65); touch('move', 190, y); }
      if (pause === 'hold') h.step(145);
      touch(pause === 'cancel' || pause === 'interrupt' ? 'cancel' : 'end', 190, y);
      h.step(28);
    }
    touch('start', 190, 620);
    for (let i = 1; i <= 8; i++) { h.step(20); touch('move', 190, 620 - 7 * i); }
    touch('end', 190, 564);
    h.step(850);
    assert.equal(h.current(), 'w3', pause);
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('a canceled contact before the first move only retains a live, unfinished stop', () => {
  for (const mode of ['coast', 'reset', 'resize', 'key', 'hidden', 'dialog', 'expired']) {
    const h = harness(5, 844);
    startUp(h);
    const contact = finger(h);
    contact('start'); contact('cancel');
    h.step(25);
    assert.equal(h.feed.scrollTop, 280, 'the canceled contact schedules no movement');
    if (mode === 'reset') h.reset();
    if (mode === 'resize') h.dispatch('window', 'resize');
    if (mode === 'key') h.key('Escape');
    if (mode === 'hidden') h.context.document.hidden = true;
    if (mode === 'dialog') h.overlay('reader', true, true);
    if (mode === 'expired') h.tick(300);
    // Only active native motion is allowed to finish the original swipe.
    h.feed.scrollTop = 265;
    h.dispatch('feed', 'scroll');
    if (mode === 'coast') assert.equal(h.feed.scrollTop, 280, 'no backward frame');
    h.step(900);
    assert.equal(h.feed.scrollTop, mode === 'coast' ? 844 : 265, mode);
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('a tap during a rise cannot activate a different control that slides under the thumb', () => {
  for (const same of [false, true]) {
    const h = harness(5, 844);
    startUp(h);
    const photo = {closest: () => photo};
    const target = {closest: s => s === '.card' ? h.cards[1] : same ? photo : null};
    const point = {clientX:190, clientY:620, identifier:3};
    h.dispatch('feed', 'touchstart', {target, touches:[point]});
    h.context.document.elementFromPoint = () => photo;
    h.feed.scrollTop = 546; h.dispatch('feed', 'scroll');
    const lift = h.dispatch('feed', 'touchend', {target, touches:[], changedTouches:[point]});
    assert.equal(lift.prevented, !same);
    h.step(850);
    assert.equal(h.current(), 'w2');
  }
});

test('a held thumb cannot pump an early rise by wobbling back to the same spot', () => {
  const h = harness(7, 844);
  startUp(h); h.feed.scrollTop = 686;
  thumbSwipe(h, 60, 160);
  h.step(31);
  const touch = finger(h, h.cards[1]);
  touch('start', 190, 620);
  // WebKit needs the controls on both visible pages to stay hit-testable.
  assert.deepEqual(h.cards.filter(c => c.style.contentVisibility === 'visible'), h.cards.slice(1, 3));
  h.step(38); touch('move', 190, 590);
  const grabbed = h.feed.scrollTop;
  h.step(167);
  for (const jitter of [3,0,1,0,2,0]) {
    h.step(25); touch('move', 190, 590 + jitter);
    assert.equal(h.feed.scrollTop, grabbed - jitter);
  }
  touch('end', 190, 590);
  h.step(900);
  assert.equal(h.current(), 'w3');
  assert.equal(h.cards.some(c => c.style.contentVisibility), false);
  assert.deepEqual(h.likes, []);
});

test('a fast third contact prepares the incoming card without hiding either visible page', () => {
  const h = harness(7, 844);
  startUp(h);
  const pinned = () => h.cards.filter(card => card.style.contentVisibility === 'visible');
  const second = finger(h, h.cards[1]);
  second('start', 190, 620);
  assert.equal(pinned().length, 0, 'ordinary motion keeps automatic visibility');
  h.step(48); second('move', 190, 584);
  h.step(55); second('move', 190, 524);
  second('end', 190, 524);
  h.step(30);
  assert.ok(h.feed.scrollTop > 0 && h.feed.scrollTop < h.feed.clientHeight);
  const third = finger(h, h.cards[1]);
  third('start', 190, 620);
  assert.deepEqual(pinned(), h.cards.slice(0, 3));
  h.step(42); third('move', 190, 568);
  h.step(96); third('move', 190, 477);
  third('end', 190, 477);
  h.step(220);
  h.context.window.innerWidth = 669;
  h.dispatch('window', 'resize');
  h.step(32); h.tick(16);
  assert.equal(pinned().length, 0);
  assert.equal(h.feed.style.scrollSnapType, '');
  assert.equal(h.feed.style.overflowY, '');
  assert.deepEqual(h.likes, []);
  assert.equal(h.refreshes, 0);
});

test('reversing a rapid burst stays attached even before the next display frame', () => {
  for (const direction of [1, -1]) for (const delay of [0, 8, 17, 32]) {
    const height = 726, h = harness(12, height);
    h.feed.scrollTop = 5 * height;
    for (let i = 0; i < 5; i++) {
      const sign = i < 3 ? direction : -direction;
      if (delay < 16) h.tick(delay);
      else h.step(delay);
      const y = sign > 0 ? 610 : 116, top = h.feed.scrollTop;
      const touch = finger(h, h.cards[Math.floor((top + y) / height)]);
      touch('start', 190, y);
      h.step(10);
      assert.equal(h.feed.scrollTop, top, 'the new contact stops the release');
      for (let j = 1; j <= 12; j++) {
        h.step(15);
        touch('move', 190, y - sign * j * 16);
        h.dispatch('feed', 'scroll');
        if (i >= 3) assert.ok(Math.abs(h.feed.scrollTop - top - sign * j * 16) < 1);
      }
      h.step(10); touch('end', 190, y - sign * 192);
    }
    h.step(880);
    assert.equal(h.feed.scrollTop, (5 + direction) * height, 'three forward, two back');
    assert.equal(h.feed.style.scrollSnapType, '');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('an early reversal respects both physical ends of the feed', () => {
  for (const sign of [1, -1]) {
    const h = harness(5, 720);
    const edge = sign > 0 ? 0 : 4;
    const touch = finger(h, h.cards[edge]);
    h.feed.scrollTop = edge * 720;
    touch('start', 190, 340); h.step(60);
    touch('move', 190, 340 - sign * 75); h.step(40);
    touch('move', 190, 340 - sign * 132); touch('end', 190, 340 - sign * 132);
    h.tick(8);
    touch('start', 190, 340); h.step(50);
    touch('move', 190, 340 + sign * 130); h.step(45);
    touch('move', 190, 340 + sign * 260);
    assert.equal(h.feed.scrollTop, edge * 720);
    touch('end', 190, 340 + sign * 260);
    h.step(900);
    assert.equal(h.feed.scrollTop, edge * 720);
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('each new stroke inherits the last committed destination, including before halfway', () => {
  for (const [distance, duration, gap, samples = 10] of [
    [51,110,0,7], [48,145,0], [56,180,8], [60,160,65], [124,150,35], [132,360,45],
  ]) {
    const height = 844, h = harness(11, height);
    startUp(h); // Only a third of the next article is visible.
    for (let i = 1; i <= 7; i++) {
      const top = h.feed.scrollTop;
      const touch = finger(h, h.cards[Math.floor((top + 590) / height)]);
      touch('start', 190, 620, i);
      assert.equal(h.feed.scrollTop, top);
      for (let n = 1; n <= samples; n++) {
        const before = h.feed.scrollTop;
        h.step(duration / samples);
        touch('move', 190 + n, 620 - distance * n / samples, i);
        h.dispatch('feed', 'scroll');
        assert.ok(h.feed.scrollTop >= before, 'stay under the moving thumb');
      }
      assert.ok(h.feed.scrollTop > (i - 1) * height, 'each destination has to come into view');
      assert.ok(h.feed.scrollTop < (i + 1) * height, 'no skipped article');
      touch('end', 190 + samples, 620 - distance, i);
      h.step(gap);
    }
    h.step(850);
    assert.equal(h.current(), 'w9', distance + 'px in ' + duration + 'ms');
    assert.equal(h.feed.scrollTop, 8 * height);
    assert.equal(h.feed.style.scrollSnapType, '');
    assert.equal(h.feed.style.overflowY, '');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('a second contact pauses an advancing native snap before the first drag sample', () => {
  for (const finish of ['continue', 'back', 'adjust', 'cancel']) {
    const h = harness(6, 844);
    startUp(h);
    h.feed.scrollTop = 602;
    h.dispatch('feed', 'scroll');
    const touch = finger(h, h.cards[1]);
    assert.equal(h.feed.style.scrollSnapType, 'none', 'the first flick owns the release');
    touch('start', 190, 500);
    assert.equal(h.feed.style.scrollSnapType, 'none', 'pause the old snap at contact');
    h.step(28);
    assert.equal(h.feed.scrollTop, 602);
    if (finish === 'cancel') touch('cancel', 190, 500);
    else {
      const distance = finish === 'back' ? -128 : finish === 'adjust' ? 16 : 128;
      for (let i = 1; i <= 4; i++) {
        h.step(33);
        touch('move', 190, 500 - distance * i / 4);
      }
      assert.equal(h.feed.scrollTop, 602 + distance);
      touch('end', 190, 500 - distance);
    }
    h.step(900);
    const expected = finish === 'back' ? 0 : finish === 'continue' ? 1688 : finish === 'adjust' ? 844 : 602;
    assert.equal(h.feed.scrollTop, expected, finish);
    assert.notEqual(h.feed.style.overflowY, 'hidden');
    assert.notEqual(h.feed.style.scrollSnapType, 'none');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('stale native frames cannot drag an interrupted rise backwards before the move or after lift', () => {
  const h = harness(6, 844);
  startUp(h);
  const touch = finger(h, h.cards[0]);
  touch('start', 190, 510);
  h.feed.scrollTop = 290; h.dispatch('feed', 'scroll');
  h.feed.scrollTop = 253; h.dispatch('feed', 'scroll');
  assert.equal(h.feed.scrollTop, 290);
  assert.equal(h.feed.style.scrollSnapType, 'none');
  h.step(55); touch('move', 190, 490);
  h.step(70); touch('move', 190, 450);
  const atLift = h.feed.scrollTop;
  touch('end', 190, 450);
  h.feed.scrollTop -= 33; h.dispatch('feed', 'scroll');
  assert.equal(h.feed.scrollTop, atLift);
  h.step(850);
  assert.equal(h.current(), 'w3');
  assert.equal(h.feed.style.scrollSnapType, '');
  assert.deepEqual(h.likes, []);
});

test('a second upward drag moves the rising card under the finger before release', () => {
  for (const progress of [280, 300, 450, 555, 600]) {
    const h = harness(5, 600);
    startUp(h);
    h.feed.scrollTop = progress;
    const second = finger(h, h.cards[1]);
    second('start', 200, 500, 2);
    assert.equal(h.feed.scrollTop, progress);
    // No native scroll in response to the second touch. A browser may use
    // that touch to stop the old snap instead of starting a new pan.
    h.step(55); second('move', 201, 476, 2);
    assert.equal(h.feed.scrollTop, progress + 24, 'follow the first upward move');
    h.step(55); second('move', 202, 450, 2);
    assert.equal(h.feed.scrollTop, progress + 50);
    h.step(65); second('move', 201, 420, 2);
    assert.equal(h.feed.scrollTop, progress + 80);
    second('end', 201, 420, 2);
    h.step(90);
    assert.ok(h.feed.scrollTop > progress + 80 && h.feed.scrollTop < 1200);
    h.step(850);
    assert.equal(h.current(), 'w3');
    assert.equal(h.feed.scrollTop, 1200);
    assert.equal(h.feed.style.scrollSnapType, '');
    assert.equal(h.feed.style.overflowY, '');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('a curved upward flick can catch a nearly settled card without saving or skipping sideways', () => {
  for (const sign of [-1, 1]) for (const top of [450, 590, 600, 0]) {
    const h = harness(5, 600);
    if (top) { startUp(h); h.feed.scrollTop = top; }
    const touch = finger(h, h.cards[top ? 1 : 0]);
    touch('start', 200, 500);
    h.step(35); touch('move', 200 + sign * 13, 483);
    assert.equal(vm.runInContext('feedMotionLocked', h.context), false);
    h.step(45); touch('move', 200 + sign * 36, 430);
    h.step(60); touch('move', 200 + sign * 97, 320);
    assert.equal(h.feed.scrollTop, top + 180);
    touch('end', 200 + sign * 97, 320);
    h.step(110);
    assert.equal(h.feed.style.scrollSnapType, 'none', 'native snap stays suspended through the glide');
    h.step(850);
    assert.equal(h.current(), top ? 'w3' : 'w2');
    assert.equal(h.feed.style.overflowY, '');
    assert.equal(h.feed.style.scrollSnapType, '');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('a curved start before, across or after alignment stays available to the upward stroke', () => {
  for (const sign of [-1, 1]) for (const phase of ['rising', 'crossing', 'landed', 'resting']) {
    const h = harness(5, 844);
    startUp(h);
    h.feed.scrollTop = phase === 'rising' ? 665 : phase === 'crossing' ? 835 : 844;
    if (phase === 'resting') h.tick(310);
    const contact = h.feed.scrollTop;
    const touch = finger(h, h.cards[1]);
    touch('start', 200, 620);
    if (phase === 'crossing') { h.feed.scrollTop = 844; h.dispatch('feed', 'scroll'); }
    for (const [ms, dx, up] of [[34,19,7],[31,22,20],[33,22,36],[63,24,68],[64,25,100],[50,26,124],[48,27,148],[62,28,180]]) {
      h.step(ms); touch('move', 200 + sign * dx, 620 - up);
      assert.equal(vm.runInContext('feedMotionLocked', h.context), false, phase);
    }
    assert.equal(h.feed.scrollTop, contact + 180, 'do not count the last native frame twice');
    touch('end', 200 + sign * 28, 440); h.step(850);
    assert.equal(h.current(), 'w3', phase);
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('the last small samples of a slowing stroke count until a real pause', () => {
  for (const hold of [55, 95]) {
    const h = harness(5, 844);
    startUp(h); h.feed.scrollTop = 835;
    const touch = finger(h, h.cards[1]);
    touch('start', 200, 600, 2, 500);
    for (const [t,y] of [[31,24],[98,66],[162,99],[225,123],[257,132],[290,138],
        [307,141],[322,143],[339,144],[355,145]]) touch('move', 200, 600 - y, 2, 500 + t);
    touch('end', 200, 455, 2, 855 + hold); h.step(850);
    assert.equal(h.current(), hold === 55 ? 'w3' : 'w2');
    assert.deepEqual(h.likes, []);
  }
});

test('a steady stroke on a settled card survives native snap-back after a gentle finish', () => {
  const path = [[80,17],[97,23],[131,40],[148,49],[196,80],[245,111],[278,129],
    [327,149],[341,154],[360,157],[375,159],[392,160]];
  assert.equal(settledDrag(0, path, 10), 1688);
  assert.equal(settledDrag(0, path, 95), 844);
});

test('a fresh upward stroke can move a settled card even if the browser consumes the pan', () => {
  for (const end of ['end','cancel','hold','reverse']) {
    const h = harness(5, 844);
    startUp(h); h.feed.scrollTop = 844; h.tick(320);
    const touch = finger(h, h.cards[1]);
    touch('start', 190, 620);
    for (let i = 1; i <= 10; i++) { h.step(44); touch('move', 190, 620 - i * 15); }
    assert.equal(h.feed.scrollTop, 994, 'move under the thumb before it lifts');
    if (end === 'hold') h.step(150);
    touch(end === 'cancel' ? 'cancel' : 'end', 190, end === 'reverse' ? 510 : 470);
    h.step(900);
    assert.equal(h.current(), end === 'end' ? 'w3' : 'w2', end);
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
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

test('short and longer continuous flicks work on either side of the old release cutoffs', () => {
  for (const [distance, duration, advance] of [
    [46, 125, true], [57, 190, true], [60, 240, true], [98, 250, true], [152, 310, true],
    [42, 105, false], [58, 330, false], [98, 490, false],
  ]) {
    const h = harness(5, 600);
    startUp(h); h.feed.scrollTop = 585;
    const touch = finger(h, h.cards[1]);
    touch('start', 200, 500);
    for (let i = 1; i <= 5; i++) {
      h.step(duration / 5);
      touch('move', 200, 500 - distance * i / 5);
    }
    touch('end', 200, 500 - distance);
    h.step(850);
    assert.equal(h.feed.scrollTop, advance ? 1200 : 600, distance + 'px in ' + duration + 'ms');
    assert.deepEqual(h.likes, []);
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

test('a fresh contact keeps the glide stable and follows either direction before lift', () => {
  for (const direction of [1, -1]) {
    const h = harness(7, 844);
    startUp(h); h.feed.scrollTop = 814;
    thumbSwipe(h, 156, 210);
    h.step(260);
    const contact = h.feed.scrollTop;
    const touch = finger(h, h.cards[2]);
    const overflow = h.feed.style.overflowY;
    assert.equal(h.feed.style.scrollSnapType, 'none');
    touch('start', 194, 480);
    h.step(40);
    assert.equal(h.feed.scrollTop, contact);
    assert.equal(h.feed.style.overflowY, overflow, 'keep the same scroll layer on contact');
    assert.equal(h.feed.style.scrollSnapType, 'none');
    for (const dy of [22, 65, 140]) {
      h.step(28);
      touch('move', 195, 480 - direction * dy);
      assert.ok(Math.abs(h.feed.scrollTop - contact - direction * dy) < .01);
    }
    touch('end', 195, 480 - direction * 140);
    h.step(800);
    assert.equal(h.feed.scrollTop, (2 + direction) * 844);
    assert.equal(h.feed.style.overflowY, '');
    assert.equal(h.feed.style.scrollSnapType, '');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('flick speed affects the early glide, while refresh rate changes only the frame count', () => {
  function replay(hz, accelerating) {
    const h = harness(5, 844);
    startUp(h);
    h.feed.scrollTop = 844;
    const touch = finger(h, h.cards[1]);
    touch('start', 190, 620);
    // Same travel and duration. Only the speed near lift differs.
    for (let i = 1; i <= 15; i++) {
      const t = i / 15, distance = 380 * (t + (accelerating ? -1 : 1) * .65 * t * (1 - t));
      h.step(16);
      touch('move', 190, 620 - distance);
      assert.ok(Math.abs(h.feed.scrollTop - 844 - distance) < .01);
    }
    h.step(12);
    touch('end', 190, 240);
    const positions = [h.feed.scrollTop];
    for (let i = 1; i <= hz * .75; i++) {
      h.step(1000 / hz);
      const top = h.feed.scrollTop;
      assert.ok(top >= positions.at(-1) && top <= 1688);
      positions.push(top);
    }
    assert.equal(h.feed.scrollTop, 1688);
    assert.equal(h.feed.style.scrollSnapType, '');
    assert.deepEqual(h.likes, []);
    return positions;
  }

  const steady = replay(60, false);
  const fast = replay(60, true);
  assert.ok(fast[6] > steady[6] + 20, 'a faster finish carries farther in the first 100 ms');
  for (const [accelerating, at60] of [[false, steady], [true, fast]]) {
    const at120 = replay(120, accelerating);
    for (let i = 0; i < at60.length; i++) assert.ok(Math.abs(at60[i] - at120[2 * i]) < .01);
  }
});

test('a short flick after a rest works with coalesced moves across the landing', () => {
  for (const delay of [340, 450, 500, 600, 720, 900]) {
    for (const first of [1, 3, 4]) {
      for (const [distance, duration, hold, advance] of [
        [54, 80, 12, true], [54, 160, 12, true], [54, 320, 12, false],
        // A delayed first report at 32px, then two 11px moves 50ms apart.
        [54, 250, 12, true],
        [34, 80, 12, false], [54, 80, 110, false],
      ]) {
        const h = harness(5, 844);
        startUp(h); h.step(delay);
        const top = h.feed.scrollTop;
        assert.ok(top > 844 * .9 && (delay < 720 ? top < 844 : top === 844));
        const touch = finger(h, h.cards[1]);
        touch('start', 190, 620); h.step(155);
        // Same path and timing, but the browser may combine the early samples.
        for (let i = first; i <= 5; i++) {
          h.step(duration * (i === first ? first : 1) / 5);
          touch('move', 190 + i, 620 - Math.round(distance * i / 5));
        }
        assert.equal(h.feed.scrollTop, top + distance);
        h.step(hold); touch('end', 195, 620 - distance); h.step(900);
        assert.equal(h.feed.scrollTop, advance ? 1688 : 844, [delay, first, distance, duration, hold].join('/'));
        assert.deepEqual(h.likes, []);
        assert.equal(h.refreshes, 0);
      }
    }
  }
});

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

test('a short flick after resting on the arriving card advances once', () => {
  for (const top of [675, 760, 827]) {
    for (const [distance, duration, hold, advance] of [
      [54, 80, 12, true], [54, 160, 12, true], [76, 175, 12, true],
      [34, 65, 12, false], [54, 320, 12, false], [75, 95, 125, false],
    ]) {
      const h = harness(5, 844);
      startUp(h); h.feed.scrollTop = top;
      thumbSwipe(h, distance, duration, {rest:155, drift:6, hold});
      h.step(850);
      assert.equal(h.feed.scrollTop, advance ? 1688 : 844, [top, distance, duration, hold].join('/'));
      assert.deepEqual(h.likes, []);
      assert.equal(h.refreshes, 0);
    }
  }
});

test('a steady upward swipe on a settling article advances once at normal thumb speed', () => {
  for (const [top, distance, duration, options, advance] of [
    [700, 150, 440, {}, true],
    [818, 120, 355, {drift:-24}, true],
    [842, 94, 370, {drift:12}, true],
    [844, 198, 540, {}, true],
    [740, 180, 380, {rest:190}, true],
    [740, 208, 720, {drift:25}, true],
    [740, 210, 800, {}, false],
    // A short lift delay is normal. Stopping before lift should cancel
    // both a shorter swipe and a longer one, as in a native pan.
    [740, 95, 295, {hold:75}, true],
    [740, 95, 295, {hold:85}, false],
    [740, 180, 600, {hold:75}, true],
    [740, 180, 600, {hold:85}, false],
    [740, 125, 420, {hold:90}, false],
    [740, 150, 440, {hold:160}, false],
    [740, 58, 330, {rest:190}, false],
  ]) {
    const h = harness(5, 844);
    startUp(h); h.feed.scrollTop = top;
    thumbSwipe(h, distance, duration, options);
    h.step(850);
    assert.equal(h.feed.scrollTop, advance ? 1688 : 844, distance + 'px in ' + duration + 'ms at ' + top);
    assert.equal(h.feed.style.scrollSnapType, '');
    assert.equal(h.feed.style.overflowY, '');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('a fresh swipe can interrupt the return from a held drag on the same article', () => {
  for (const [delay, distance, duration, hold, advance] of [
    [95, 140, 310, 12, true], [310, 140, 310, 12, true], [710, 140, 310, 12, true],
    [225, 57, 190, 12, true], [225, 57, 190, 90, false], [185, 150, 325, 90, false],
  ]) {
    const h = harness(5, 844);
    startUp(h); h.feed.scrollTop = 840;
    thumbSwipe(h, 67, 275, {hold:160});
    h.step(delay);
    assert.equal(h.current(), 'w2');
    assert.ok(h.feed.scrollTop >= 844 && h.feed.scrollTop < 903);
    thumbSwipe(h, distance, duration, {hold});
    h.step(850);
    assert.equal(h.feed.scrollTop, advance ? 1688 : 844, 'swipe after ' + delay + 'ms with ' + hold + 'ms hold');
    assert.equal(h.current(), advance ? 'w3' : 'w2');
    assert.equal(h.feed.style.scrollSnapType, '');
    assert.equal(h.feed.style.overflowY, '');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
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

test('holding with slight jitter, dragging slowly or touching the departing card never earns another stop', () => {
  for (const [top, path] of [
    [585, [[35,25],[65,60],[90,83],[175,82],[255,83],[330,83]]],
    // The initial fast drag must not outweigh the small adjustment after a hold.
    [585, [[25,17],[50,89],[90,178],[280,192],[334,208]]],
    [585, [[20,60],[205,70],[230,85]]],
    [585, [[20,55],[75,54],[155,55],[215,54]]],
    [585, Array.from({length:20}, (_, i) => [(i+1)*40, (i+1)*10.5])],
    [275, [[50,15],[95,30],[145,45]]],
  ]) {
    const h = harness(5, 600);
    startUp(h); h.feed.scrollTop = top;
    const touch = finger(h, h.cards[top < 300 ? 0 : 1]);
    touch('start', 200, 295);
    let last = 0;
    for (const [time, up] of path) {
      h.step(time - last); touch('move', 200 + time % 2, 295 - up);
      last = time;
    }
    touch('end', 200, 295 - path.at(-1)[1]);
    h.step(900);
    assert.equal(h.feed.scrollTop, 600, JSON.stringify(path.at(-1)));
    assert.deepEqual(h.likes, []);
  }
});

test('a held regrab owns the offset until the finger moves again', () => {
  const h = harness(8, 600);
  startUp(h);
  h.feed.scrollTop = 460;
  const second = finger(h, h.cards[1]);
  second('start', 200, 520); h.step(40); second('move', 200, 390); second('end', 200, 390);
  h.step(195);
  const top = h.feed.scrollTop;
  assert.ok(top > 900 && top < 1200);
  const third = finger(h, h.cards[2]);
  third('start', 200, 510); h.step(65);
  assert.equal(h.feed.scrollTop, top, 'contact stops the prior scripted rise');
  third('move', 200, 468);
  const grabbed = h.feed.scrollTop;
  assert.equal(grabbed, top + 42);
  h.step(900);
  assert.equal(h.feed.scrollTop, grabbed, 'no late animation can take back the drag');
  third('move', 200, 435);
  assert.equal(h.feed.scrollTop, grabbed + 33);
  third('end', 200, 435);
  h.step(900);
  assert.equal(h.feed.scrollTop, 1200, 'a long hold does not become another flick');
  assert.deepEqual(h.likes, []);
});

test('a deliberate new flick after pausing mid-drag continues the rise only once', () => {
  for (const [tail, delay, expected] of [[43, 48, 1200], [36, 48, 600], [43, 110, 600]]) {
    const h = harness(5, 600);
    startUp(h); h.feed.scrollTop = 430;
    const second = finger(h, h.cards[1]);
    second('start', 200, 500); h.step(35); second('move', 200, 453);
    h.step(218);
    assert.equal(h.feed.scrollTop, 477, 'no movement while held');
    second('move', 200, 399); h.step(delay);
    second('move', 200, 399 - tail); second('end', 200, 399 - tail);
    h.step(900);
    assert.equal(h.feed.scrollTop, expected);
    assert.equal(h.feed.style.scrollSnapType, '');
    assert.equal(h.feed.style.overflowY, '');
    assert.deepEqual(h.likes, []);
  }
});

test('a slow pan is eligible only once the next page is visibly moving forward', () => {
  for (const [position, expected] of [[450,1200], [600,1200], [310,600]]) {
    const h = harness(5, 600), first = finger(h, h.cards[0], '', true);
    first('start', 210, 550); h.step(950);
    first('move', 210, 200); h.feed.scrollTop = 340; first('end', 210, 200);
    h.step(50); h.feed.scrollTop = position;
    const next = finger(h, h.cards[1]);
    next('start', 210, 500); h.step(50);
    next('move', 210, 420); next('end', 210, 420);
    h.step(900);
    assert.equal(h.current(), expected === 1200 ? 'w3' : 'w2');
    assert.deepEqual(h.likes, []);
  }
});

test('late native scroll cannot displace a regrab or count as another flick', () => {
  const h = harness(5, 600);
  startUp(h); h.feed.scrollTop = 600;
  const second = finger(h, h.cards[1]);
  second('start', 200, 510);
  h.feed.scrollTop = 745; h.dispatch('feed', 'scroll');
  assert.equal(h.feed.scrollTop, 600, 'the old fling cannot run ahead of the stationary finger');
  h.feed.scrollTop = 735; // compositor ahead of the scroll event
  h.step(85); second('move', 201, 470);
  for (const residual of [548, 702]) {
    h.feed.scrollTop = residual; h.dispatch('feed', 'scroll');
    assert.equal(h.feed.scrollTop, 640);
  }
  h.step(90); second('move', 202, 430);
  h.step(50); second('end', 202, 430);
  h.step(850);
  assert.equal(h.feed.scrollTop, 1200);
  assert.equal(h.current(), 'w3');
  assert.deepEqual(h.likes, []);
});

test('a short landscape regrab and a flick after resting the thumb both work', () => {
  for (const pause of [0, 250]) {
    const h = harness(5, 368);
    const a = finger(h), b = finger(h, h.cards[1]);
    a('start', 200, 300); h.step(70); a('move', 200, 130);
    h.feed.scrollTop = 150; a('end', 200, 130);
    h.step(40); h.feed.scrollTop = 245;
    b('start', 200, 300); h.step(50 + pause);
    b('move', 200, 280); h.step(pause ? 80 : 155);
    const y = pause ? 200 : 241;
    b('move', 200, y); b('end', 200, y);
    h.step(800);
    assert.equal(h.feed.scrollTop, 736);
    assert.deepEqual(h.likes, []);
  }
});

test('each fresh upward flick can take over a moving card before the snap finishes', () => {
  const h = harness(9, 600);
  startUp(h);
  for (let i = 1; i < 5; i++) {
    const touch = finger(h, h.cards[i]);
    const top = h.feed.scrollTop;
    touch('start', 200, 500, i);
    assert.equal(h.feed.scrollTop, top, 'contact must not jump to a snap point');
    h.step(20); touch('move', 200, 434, i);
    h.feed.scrollTop = 600 * i - 65; h.dispatch('feed', 'scroll');
    h.step(55); touch('move', 200, 275, i); touch('end', 200, 275, i);
    h.step(120);
    assert.ok(h.feed.scrollTop > 600 * i && h.feed.scrollTop < 600 * (i + 1));
  }
  h.step(800);
  assert.equal(h.current(), 'w6');
  assert.equal(h.feed.scrollTop, 3000);
  assert.equal(h.feed.style.scrollSnapType, '');
  assert.equal(h.feed.style.overflowY, '');
  assert.deepEqual(h.likes, []);
  assert.equal(h.refreshes, 0);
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

test('a fresh flick back interrupts the rise, even after a delayed animation frame', () => {
  const h = harness(6, 600);
  startUp(h);
  const up = finger(h, h.cards[1]);
  up('start', 200, 500); h.step(55); up('move', 200, 300);
  h.feed.scrollTop = 495; h.dispatch('feed', 'scroll');
  up('end', 200, 300); h.step(120);
  const top = h.feed.scrollTop;
  h.tick(270); h.step(16);
  assert.ok(h.feed.scrollTop > top && h.feed.scrollTop < 1200, 'a slow frame must not release the stop');
  const back = finger(h, h.cards[2]);
  back('start', 200, 200); h.step(55); back('move', 200, 340);
  h.feed.scrollTop = 1030; h.dispatch('feed', 'scroll');
  back('end', 200, 340); h.step(360);
  assert.equal(h.current(), 'w2');
  assert.ok(h.feed.scrollTop > 600 && h.feed.scrollTop < 700);
  // Back on the second card, a new forward flick need not wait either.
  up('start', 200, 500); h.step(50); up('move', 200, 365);
  h.feed.scrollTop = 780; h.dispatch('feed', 'scroll');
  up('end', 200, 365); h.step(800);
  assert.equal(h.current(), 'w3');
  assert.equal(h.feed.scrollTop, 1200);
  assert.deepEqual(h.likes, []);
  assert.equal(h.refreshes, 0);
});

test('trimming old cards during a paused rise preserves its exact destination', () => {
  const h = harness(24, 600);
  const origin = 14 * 600;
  h.feed.scrollTop = origin;
  const first = finger(h, h.cards[14]), next = finger(h, h.cards[15]);
  first('start', 200, 500); h.step(70); first('move', 200, 310);
  h.feed.scrollTop = origin + 180; first('end', 200, 310);
  h.step(55); h.feed.scrollTop = origin + 390;
  next('start', 200, 500); h.step(55); next('move', 200, 300);
  h.feed.scrollTop = origin + 545; next('end', 200, 300);
  h.step(180); h.dispatch('feed', 'scroll');
  h.tick(450); // The old-card timer can fire while animation frames are paused.
  assert.ok(h.cards.length < 24);
  h.step(400);
  assert.equal(h.current(), 'w17');
  assert.equal(h.feed.scrollTop, 12 * 600);
});

test('a cancelled vertical handoff cannot move a resized or replaced feed', () => {
  for (const mode of ['reset', 'resize', 'cancel', 'key']) {
    const h = harness(6, 600);
    startUp(h);
    const next = finger(h, h.cards[1]);
    next('start', 200, 500); h.step(55); next('move', 200, 300);
    h.feed.scrollTop = 495; h.dispatch('feed', 'scroll');
    next('end', 200, 300); h.step(90);
    assert.ok(h.feed.scrollTop > 600);
    if (mode === 'reset') h.reset();
    if (mode === 'resize') h.dispatch('window', 'resize');
    if (mode === 'cancel') { next('start'); next('cancel'); }
    if (mode === 'key') h.key('ArrowUp');
    const top = h.feed.scrollTop;
    h.step(900);
    assert.equal(h.feed.scrollTop, top, mode);
    assert.equal(h.feed.style.scrollSnapType, '', mode);
    assert.equal(h.feed.style.overflowY, '', mode);
  }
});

test('after a slow drag only the neighbour current by the first move can take over', () => {
  for (const sign of [-1, 1]) {
    for (const mode of ['handoff','original','late','single']) {
      const h = harness(8, 600);
      const at = px => { h.feed.scrollTop = 1800 + sign * px; h.dispatch('feed','scroll'); };
      at(0);
      if (mode !== 'single') {
        const first = finger(h, h.cards[3]);
        first('start'); h.step(380); first('move', 220, 310 - sign * 160);
        at(240);
        first('end', 220, 310 - sign * 160);
        at(294);
      }
      const next = finger(h, h.cards[mode === 'original' ? 3 : 3 + sign]);
      next('start');
      if (mode !== 'late') at(320);
      next('move', 220, 310 - sign * 40);
      at(410);
      next('move', 220, 310 - sign * 120); next('end', 220, 310 - sign * 120);
      at(1430);
      assert.equal(h.feed.scrollTop, 1800 + sign * (mode === 'handoff' ? 1200 : 600), mode);
      assert.deepEqual(h.likes, []);
    }
  }
});

test('a new finger, keyboard action, resize or source change immediately releases a native stop', () => {
  for (const next of ['touch', 'cancel', 'keyboard', 'reset', 'resize']) {
    const h = harness(6);
    const touch = finger(h);
    touch('start'); touch('move', 220, 50); touch('end', 220, 50);
    h.feed.scrollTop = 950; h.dispatch('feed', 'scroll');
    assert.equal(h.feed.scrollTop, 700);
    h.step(16);
    if (next === 'touch' || next === 'cancel') {
      const second = finger(h, h.cards[1]);
      second('start');
      if (next === 'cancel') second('cancel');
      else { second('move', 220, 50); second('end', 220, 50); }
    } else if (next === 'keyboard') h.key('ArrowDown');
    else if (next === 'reset') h.reset();
    else h.dispatch('window', 'resize');
    assert.equal(h.feed.classList.contains('stopping-fling'), false, next);
    h.step(32);
    if (next !== 'reset' && next !== 'keyboard') h.feed.scrollTop = next === 'touch' ? 1400 : 2100;
    h.dispatch('feed', 'scroll');
    assert.equal(h.feed.scrollTop, next === 'reset' ? 0 : ['cancel', 'resize'].includes(next) ? 2100 : 1400, next);
    assert.deepEqual(h.likes, []);
  }
});

test('non-cancelable wheel momentum is bounded and modified input remains native', () => {
  const h = harness(6);
  const e = h.dispatch('feed', 'wheel', {deltaY: 2450, cancelable: false});
  assert.equal(e.prevented, false);
  h.feed.scrollTop = 2450;
  h.dispatch('feed', 'scroll');
  assert.equal(h.feed.scrollTop, 700);
  for (const key of ['ctrlKey','metaKey','altKey','shiftKey']) {
    assert.equal(h.dispatch('feed', 'wheel', {deltaY: 3000, [key]: true}).prevented, false);
  }
  assert.equal(h.current(), 'w2');
  assert.deepEqual(h.likes, []);
});

test('rightward natural trackpad swipe likes once despite a long momentum tail',()=>{
 const h=harness(5);
 for(let i=0;i<40;i++) {h.dispatch('feed','wheel',{deltaX:-12,deltaY:1});h.step(40);}
 assert.equal(h.current(),'w2');assert.deepEqual(h.likes,['w1']);
 h.step(300);h.dispatch('feed','wheel',{deltaX:100,deltaY:0});h.step();h.step();
 assert.equal(h.current(),'w3');assert.deepEqual(h.likes,['w1']);
});
test('vertical scrolling, pinch zoom, small gestures and disabled swiping do not act',()=>{
 for(const event of [{deltaX:2,deltaY:100},{deltaX:120,ctrlKey:true},{deltaX:20,deltaY:0}]){
 const h=harness(3);const e=h.dispatch('feed','wheel',event);h.step();
 assert.equal(h.current(),'w1');assert.equal(h.likes.length,0);
 if(event.ctrlKey||event.deltaY===100)assert.equal(e.prevented,false);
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

for (const sign of [1, -1]) {
  const label = sign > 0 ? 'up' : 'down';
  test(label + ' flick survives a native retreat immediately after lift', () => {
    const h = verticalFromRest(sign, null);
    h.step(16);
    h.feed.scrollTop -= sign * 7;
    h.dispatch('feed', 'scroll');
    expectVerticalStop(h, 3 + sign);
  });

  test(label + ' repeat takes over a partly visible card without a second native pan', () => {
    for (const phase of [.42, .73, .97]) {
      const h = verticalFromRest(sign, phase);
      const travel = verticalRegrab(h, 3 + sign, sign, 156, 144);
      if (phase > .5) assert.ok(Math.abs(travel - 156) <= 1, 'follow the thumb');
      expectVerticalStop(h, 3 + 2 * sign);
    }
  });

  test(label + ' gentle regrab moves with the finger and keeps one stop', () => {
    const h = verticalFromRest(sign, .82);
    const travel = verticalRegrab(h, 3 + sign, sign, 150, 440);
    assert.ok(Math.abs(travel - 150) <= 1, 'follow the whole gentle drag');
    expectVerticalStop(h, 3 + 2 * sign);
  });

  test(label + ' cancel, pause or small adjustment cannot spend another stop', () => {
    for (const [phase, distance, finish] of [[.42, 32, 'cancel'], [.74, 96, 'cancel'], [.74, 115, 'hold'], [.74, 19, 'end']]) {
      const h = verticalFromRest(sign, phase);
      verticalRegrab(h, 3 + sign, sign, distance, 150, finish);
      expectVerticalStop(h, 3 + sign);
    }
  });

  test(label + ' flick, immediate reversal, and another flick each own their stop', () => {
    const h = verticalFromRest(sign, .8);
    verticalRegrab(h, 3 + sign, -sign, 140, 142);
    for (let i = 0; i < 50 && Math.abs(h.feed.scrollTop - h.cards[3].offsetTop) > .27 * h.feed.clientHeight; i++) h.step(16);
    assert.equal(h.current(), 'w4', 'reversal returns to the original article');
    assert.notEqual(h.feed.scrollTop, h.cards[3].offsetTop, 'return still in flight');
    verticalRegrab(h, 3, sign, 116, 160);
    expectVerticalStop(h, 3 + sign);
  });

  test(label + ' curved flick never becomes a horizontal save or skip', () => {
    for (const side of [-1, 1]) {
      const h = harness(7, 844), y = sign > 0 ? 620 : 200;
      h.feed.scrollTop = 3 * 844;
      const touch = finger(h, h.cards[3]);
      touch('start', 200, y);
      h.step(35); touch('move', 200 + side * 13, y - sign * 17);
      h.step(45); touch('move', 200 + side * 36, y - sign * 70);
      h.step(60); touch('move', 200 + side * 97, y - sign * 180);
      touch('end', 200 + side * 97, y - sign * 180);
      assert.deepEqual(h.likes, [], 'never save a curved vertical stroke');
      expectVerticalStop(h, 3 + sign);
    }
  });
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
for (const sign of [1, -1]) {
  const label = sign > 0 ? 'up' : 'down';
  for (const [kind, distance, duration, lift, moves] of [
    ['short flick', 57, 151, 8, true],
    ['gentle stroke', 150, 440, 12, true],
    ['slow adjustment', 57, 302, 8, false],
    ['release after hold', 150, 440, 92, false],
    ['subthreshold drift', 42, 130, 8, false],
    ['touch cancellation', 150, 250, 12, false],
    ['native overrun', 330, 132, 8, true],
  ]) test(label + ' from rest: ' + kind, () => {
    const h = harness(9, 844), top = h.feed.scrollTop = 4 * 844;
    const touch = finger(h, h.cards[4]), y = sign > 0 ? 610 : 210;
    touch('start', 190, y);
    for (let i = 1; i <= 10; i++) {
      const travel = distance * i / 10;
      h.step(duration / 10);
      touch('move', 190, y - sign * travel);
      if (h.feed.style.overflowY !== 'hidden') {
        h.feed.scrollTop = top + sign * Math.max(0, travel - 15);
        h.dispatch('feed', 'scroll');
      }
    }
    h.step(lift);
    touch(kind === 'touch cancellation' ? 'cancel' : 'end', 190, y - sign * distance);
    if (kind === 'native overrun') {
      for (const travel of [650, 1110, 1600, 980]) {
        h.step(16);
        h.feed.scrollTop = top + sign * travel;
        h.dispatch('feed', 'scroll');
        assert.ok(sign * (h.feed.scrollTop - top) <= 845, 'inertia cannot take another article');
      }
    } else if (h.feed.style.overflowY !== 'hidden') {
      // The browser begins snapping back immediately after lift.
      h.step(16);
      h.feed.scrollTop -= sign * 6;
      h.dispatch('feed', 'scroll');
      if (h.feed.style.scrollSnapType !== 'none') h.feed.scrollTop = top;
    }
    h.step(900); h.step(16); h.tick(700);
    assert.equal(h.feed.scrollTop, top + (moves ? sign * 844 : 0));
    assert.notEqual(h.feed.style.overflowY, 'hidden');
    assert.notEqual(h.feed.style.scrollSnapType, 'none');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  });
}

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

test('a vertical stroke can take over the visible arrival of either sideways action without moving the wrong card', () => {
  for (const sign of [-1, 1]) for (const top of [260, 90]) for (const action of ['up', 'back', 'cancel']) {
    const h = harness(4, 844, []), [a, b] = h.cards;
    h.feed.clientWidth = 390;
    const first = finger(h, a), next = finger(h, b, top === 90 ? '[data-image-inspect]' : '');
    first('start', 195, 550);
    h.step(140); first('move', 195 + sign * 155, 550);
    first('end', 195 + sign * 155, 550);
    h.step(130); b.visualTop = top;
    next('start', 200, 520);
    const dy = action === 'back' ? 1 : -1;
    h.step(32); next('move', 201, 520 + dy * 27);
    assert.equal(h.feed.scrollTop, 844 - top - dy * 27);
    h.step(55); next('move', 203, 520 + dy * 87);
    assert.equal(h.feed.scrollTop, 844 - top - dy * 87);
    next(action === 'cancel' ? 'cancel' : 'end', 203, 520 + dy * 87);
    h.step(1300); h.step(20);
    assert.equal(h.current(), action === 'up' ? 'w3' : action === 'back' ? 'w1' : 'w2');
    assert.deepEqual(h.likes, sign > 0 ? ['w1'] : []);
    assert.equal(h.pendingFrames, 0);
    assert.equal(h.refreshes, 0);
    assert.equal(vm.runInContext('feedMotionLocked', h.context), false);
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


test('the departing card stays offscreen on a grab until a reversal or cleanup', () => {
  for (const mode of ['back', 'commit', 'cancel', 'tap', 'reset']) {
    const h = harness(4, 844, []), [a, b] = h.cards;
    const first = finger(h, a), next = finger(h, b);
    first('start'); first('move', 55); first('end', 55);
    h.step(90); b.visualTop = 260;
    next('start', 205, 520); h.step(50); next('move', 205, 468);
    assert.equal(a.style.visibility, 'hidden');
    if (mode === 'back') {
      h.step(80); next('move', 205, 657);
      assert.equal(a.style.visibility, '');
      next('end', 205, 657);
    } else if (mode === 'reset') h.reset();
    else {
      next(mode === 'commit' ? 'end' : 'cancel', 205, 468);
      if (mode === 'tap') {
        h.step(15); next('start', 203, 510, 2); next('end', 203, 510, 2);
      }
    }
    h.step(1300); h.step(20);
    assert.equal(a.style.visibility, '', mode);
    assert.notEqual(h.cards[0].style.visibility, 'hidden');
    assert.equal(h.current(), ({back:'w1', commit:'w3', reset:'w1000'})[mode] || 'w2', mode);
    assert.deepEqual(h.likes, []);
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

test('an early sideways grab cannot undo a vertical flick or save the wrong card', () => {
  for (const sign of [1,-1]) for (const side of [-1,1]) for (const incoming of [true,false]) {
    const h = verticalFromRest(sign, incoming ? .35 : .67);
    const contact = finger(h, h.cards[incoming ? 3 + sign : 3]);
    const y = (incoming ? sign > 0 : sign < 0) ? 690 : 180;
    contact('start', 195, y, 2);
    h.step(30); contact('move', 195 + side * 67, y, 2);
    h.step(42); contact('move', 195 + side * 158, y, 2);
    contact('end', 195 + side * 158, y, 2);
    expectVerticalStop(h, 3 + sign);
  }
});

test('a third swipe on a newly visible card tracks one to one even before halfway', () => {
  for (const sign of [1,-1]) {
    const h = verticalFromRest(sign, .61), height = h.feed.clientHeight;
    verticalRegrab(h, 3 + sign, sign, 108, 150);
    const index = 3 + 2 * sign;
    for (let i=0; i<50 && sign * (h.feed.scrollTop - h.cards[index].offsetTop) < -.58 * height; i++) h.step(10);
    assert.ok(sign * (h.feed.scrollTop - h.cards[index].offsetTop) < -.5 * height);
    const before = h.feed.scrollTop, y = sign > 0 ? 625 : 200;
    const touch = finger(h, h.cards[index]);
    touch('start', 190, y, 3);
    for (const delta of [24,55,92,115,80,125,162]) {
      h.step(23); touch('move', 190, y - sign * delta, 3);
      assert.ok(Math.abs(h.feed.scrollTop - before - sign * delta) < 1);
    }
    touch('end', 190, y - sign * 162, 3);
    expectVerticalStop(h, index + sign);
  }
});

test('a quick reversal with one large sample cannot pass the original stop', () => {
  for (const sign of [1,-1]) {
    const h = verticalFromRest(sign, .26);
    const touch = finger(h, h.cards[3]), before = h.feed.scrollTop;
    touch('start', 195, 440, 2);
    h.step(69); touch('move', 195, 440 + sign * 340, 2);
    assert.ok(sign * (before - h.feed.scrollTop) > 0, 'move immediately back');
    touch('end', 195, 440 + sign * 340, 2);
    expectVerticalStop(h, 3);
  }
});

test('a steady pan can resume after a toolbar change without counting pre-hold travel', () => {
  for (const sign of [-1,1]) for (const distance of [36,76]) {
    const h = harness(7,726), y = sign > 0 ? 630 : 258;
    h.feed.scrollTop = 3 * 726;
    const touch = finger(h, h.cards[3]);
    touch('start', 192, y);
    for (let i=1;i<=10;i++) { h.step(50); touch('move', 192, y - sign * 19 * i); }
    h.step(75); changeFeedHeight(h,702); h.step(100);
    assert.equal(h.feed.scrollTop, 3 * 702 + sign * 190);
    for (let i=0;i<=4;i++) { h.step(50); touch('move', 192, y - sign * (209 + i * distance / 4)); }
    touch('end', 192, y - sign * (209 + distance));
    expectVerticalStop(h, 3 + (distance > 60 ? sign : 0));
  }
});

test('a canceled drag eases back and can be reclaimed before it settles', () => {
  for (const sign of [1,-1]) for (const direction of [1,-1]) {
    const h = harness(8,726), index = 4, top = h.feed.scrollTop = index * 726;
    const first = finger(h,h.cards[index]);
    first('start', 191, 445); h.step(54);
    first('move', 191, 445 - sign * 210);
    first('cancel', 191, 445 - sign * 210);
    assert.equal(h.feed.scrollTop, top + sign * 210);
    h.step(48);
    const offset = sign * (h.feed.scrollTop - top);
    assert.ok(offset > 0 && offset < 210);
    const travel = verticalRegrab(h,index,direction,94,200);
    assert.ok(Math.abs(travel - 94) <= 1);
    expectVerticalStop(h,index + direction);
  }
});

test('reversing a rapid pair follows the visible cards even before the last destination appears', () => {
  for (const sign of [1,-1]) for (const resize of [false,true]) for (const cancel of [false,true]) {
    const h = verticalFromRest(sign, null);
    h.step(14);
    const next = 3 + sign, target = next + sign, height = h.feed.clientHeight;
    // The second stroke begins before the first destination becomes current.
    verticalRegrab(h, 3, sign, 112, 165);
    h.step(12);
    let before = h.feed.scrollTop;
    assert.ok(sign * (h.cards[target].offsetTop - before) > height);
    const y = sign > 0 ? 240 : 630;
    const contact = finger(h, h.cards[3]);
    contact('start', 190, y, 3);
    for (let i = 1; i <= 8; i++) {
      h.step(20);
      contact('move', 190, y + sign * i * 16, 3);
      h.dispatch('feed', 'scroll');
      assert.ok(Math.abs(h.feed.scrollTop - before + sign * 16) < 1, 'no frozen reversal');
      if (resize && i === 2) {
        const origin = h.feed.scrollTop + sign * 32;
        changeFeedHeight(h, height - 24);
        assert.ok(Math.abs(h.feed.scrollTop + sign * 32 - origin * (height - 24) / height) < 1);
      }
      before = h.feed.scrollTop;
    }
    contact(cancel ? 'cancel' : 'end', 190, y + sign * 128, 3);
    h.dispatch('feed', 'scroll');
    assert.ok(Math.abs(h.feed.scrollTop - before) < 1, 'no sudden snap on release');
    expectVerticalStop(h, cancel ? target : next);
  }
});

test('a swipe beginning on the first-use hint still drags the visible article', () => {
  const h = harness(4), coach = h.context.document.querySelector('#coach');
  const contact = (type, y) => {
    const point = {identifier: 1, clientX: 195, clientY: y};
    return h.dispatch('coach', 'touch' + type, {currentTarget: coach,
      touches: type === 'end' ? [] : [point], changedTouches: [point]});
  };
  contact('start', 575); h.step(60);
  assert.equal(contact('move', 525).prevented, true);
  assert.equal(h.feed.scrollTop, 50);
  h.step(84); contact('move', 463);
  contact('end', 463);
  expectVerticalStop(h, 1);
});

test('a vertical stroke can catch the feed just above a visible arrival without retargeting a save', () => {
  for (const mode of ['up', 'down', 'early', 'horizontal', 'tap']) {
    const h = harness(5, 726, []), first = finger(h);
    first('start'); first('move', 55); first('end', 55);
    h.step(103);
    h.cards[1].visualTop = mode === 'early' ? 390 : 236;
    h.feed.closest = () => null;
    const drag = (type, x, y) => {
      const point = {identifier: 7, clientX:x, clientY:y};
      const ev = {target: h.feed, touches: type === 'end' ? [] : [point], changedTouches:[point]};
      h.dispatch('feed', 'touch' + type, ev);
      h.dispatch('document', 'touch' + type, ev);
    };
    drag('start', 180, 258);
    const dx = mode === 'horizontal' ? 143 : 0;
    const dy = mode === 'up' ? -118 : ['down','early'].includes(mode) ? 118 : 0;
    h.step(63);
    if (dx || dy) drag('move', 180 + dx, 258 + dy);
    drag('end', 180 + dx, 258 + dy);
    h.step(1330); h.step(16);
    assert.equal(h.current(), mode === 'down' ? 'w1' : mode === 'up' ? 'w3' : 'w2', mode);
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('a gentle native pan stays native from rest but immediately catches a moving card', () => {
  for (const sign of [1, -1]) for (const finish of ['end', 'cancel']) {
    const height = 726, h = harness(7, height), feed = h.feed;
    const y = sign > 0 ? 611 : 198;
    const origin = feed.scrollTop = 3 * height;
    const start = (card, id) => {
      finger(h, card)('start', 190, y, id);
      h.step(16);
      const pt = {clientX:191, clientY:y - sign * 4, identifier:id};
      const tiny = h.dispatch('feed', 'touchmove', {touches:[pt], changedTouches:[pt]});
      assert.equal(tiny.defaultPrevented, false);
      h.step(18);
      const native = finger(h, card, '', true);
      native('move', 191, y - sign * 15, id);
      return native;
    };

    // The browser took the pan before its direction was clear. It can
    // report its first scroll after the corresponding move event.
    const pan = start(h.cards[3], 1);
    assert.equal(feed.scrollTop, origin);
    assert.notEqual(feed.style.overflowY, 'hidden');
    feed.scrollTop = origin + sign * 78;
    h.dispatch('feed', 'scroll');
    h.step(93);
    pan('move', 192, y - sign * 98, 1);
    h.step(12);
    pan('end', 192, y - sign * 98, 1);
    h.step(128);
    const at = feed.scrollTop;
    assert.ok(sign * (at - origin) > 78 && sign * (at - origin) < height);

    // The same input during a glide must track from the point of contact.
    const grab = start(h.cards[3 + sign], 2);
    assert.equal(feed.scrollTop, at + sign * 15);
    h.step(90);
    grab('move', 192, y - sign * 98, 2);
    assert.equal(feed.scrollTop, at + sign * 98);
    h.step(12);
    grab(finish, 192, y - sign * 98, 2);
    h.step(900);
    assert.equal(feed.scrollTop, origin + sign * height * (finish === 'end' ? 2 : 1));
    assert.notEqual(feed.style.overflowY, 'hidden');
    assert.notEqual(feed.style.scrollSnapType, 'none');
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('only an unfinished vertical glide reserves the next drag and always releases it', () => {
  for (const sign of [-1, 1]) for (const finish of ['settle', 'cancel', 'reset', 'pinch', 'keyboard']) {
    const h = harness(7, 726), feed = h.feed;
    const y = sign > 0 ? 611 : 213;
    feed.scrollTop = 3 * feed.clientHeight;
    const first = finger(h, h.cards[3]);
    first('start', 190, y, 1);
    h.step(48);
    first('move', 190, y - sign * 64, 1);
    h.step(78);
    first('move', 190, y - sign * 125, 1);
    assert.ok(!feed.style.touchAction);
    first('end', 190, y - sign * 125, 1);
    h.step(130);
    assert.equal(feed.style.touchAction, 'none');

    if (finish === 'cancel') {
      const next = finger(h, h.cards[3 + sign]);
      next('start', 190, y, 2);
      const at = feed.scrollTop;
      h.step(41);
      next('move', 190, y - sign * 28, 2);
      assert.equal(feed.scrollTop, at + sign * 28);
      next('cancel', 190, y - sign * 28, 2);
    }
    if (finish === 'pinch') h.dispatch('feed', 'touchstart', {touches:[{}, {}]});
    if (finish === 'reset') h.reset();
    if (finish === 'keyboard') h.dispatch('document', 'keydown', {key:'Tab'});
    if (['pinch', 'reset', 'keyboard'].includes(finish)) assert.ok(!feed.style.touchAction);
    h.step(850);
    h.step(32);
    assert.ok(!feed.style.touchAction);
    assert.notEqual(feed.style.scrollSnapType, 'none');
    if (finish === 'settle' || finish === 'cancel')
      assert.equal(feed.scrollTop, (3 + sign) * feed.clientHeight);
    assert.deepEqual(h.likes, []);
    assert.equal(h.refreshes, 0);
  }
});

test('instant landings and magnified pages keep the default touch policy', () => {
  for (const reduced of [true, false]) {
    const h = harness(6, 726, null, reduced);
    if (!reduced) h.context.window.visualViewport = {scale:1.5};
    const touch = finger(h);
    touch('start', 190, 611);
    h.step(40);
    touch('move', 190, 550);
    h.step(65);
    touch('move', 190, 482);
    touch('end', 190, 482);
    assert.ok(!h.feed.style.touchAction);
    expectVerticalStop(h, 1);
    assert.ok(!h.feed.style.touchAction);
  }
});

test('keep the scrolling layer only while the browser honours pan cancellation', () => {
  for (const mode of ['direct', 'native', 'lost']) {
    const h = harness(5, 800), touch = finger(h), native = finger(h, h.cards[0], '', true);
    if (mode === 'native') nativeRelease(h);
    else {
      touch('start', 190, 620);
      h.step(39);
      touch('move', 190, 573);
      assert.equal(h.feed.scrollTop, 47);
      assert.notEqual(h.feed.style.overflowY, 'hidden');
      h.step(60);
      (mode === 'lost' ? native : touch)('move', 190, 468);
      touch('end', 190, 468);
    }
    assert.equal(h.feed.style.scrollSnapType, 'none');
    assert.equal(h.feed.style.overflowY === 'hidden', mode !== 'direct');
    expectVerticalStop(h, 1);
  }
});

test('a non-cancelable first drag tracks only when the article already excludes native panning', () => {
  for (const action of ['auto', 'pan-y', 'pinch-zoom']) for (const sign of [-1, 1]) {
    const h = harness(5, 726), card = h.cards[2], feed = h.feed;
    const top = feed.scrollTop = card.offsetTop;
    h.context.window.getComputedStyle = el => ({touchAction:el === card ? action : 'auto'});
    const move = dy => {
      const point = {clientX:190, clientY:371 - sign * dy, identifier:1};
      h.dispatch('feed', 'touchmove', {currentTarget:feed, cancelable:false, touches:[point]});
    };
    const touch = finger(h, card);
    touch('start', 190, 371);
    h.step(15); move(4);
    assert.equal(feed.scrollTop, top);
    for (const dy of [13, 45, 105]) {
      h.step(40); move(dy);
      assert.equal(feed.scrollTop, top + (action === 'pinch-zoom' ? sign * dy : 0));
    }
    touch('cancel', 190, 371 - sign * 105);
    expectVerticalStop(h, 2);
  }
});

test('short consecutive releases leave the next visible drag attached in either direction', () => {
  for (const sign of [-1, 1]) {
    const height = 726, h = harness(11, height);
    h.feed.scrollTop = 5 * height;
    for (let i = 1; i <= 3; i++) {
      const top = h.feed.scrollTop, y = sign > 0 ? 620 : 106;
      const touch = finger(h, h.cards[Math.floor((top + y) / height)]);
      touch('start', 180, y, i);
      for (let d = 7; d <= 63; d += 7) {
        h.step(16);
        touch('move', 180, y - sign * d, i);
        h.dispatch('feed', 'scroll');
        if (d > 8) assert.ok(Math.abs(h.feed.scrollTop - top - sign * d) <= 1);
      }
      h.step(7);
      touch('end', 180, y - sign * 63, i);
      h.step(52);
    }
    expectVerticalStop(h, 5 + 3 * sign);
  }
});

test('a long reversal can cross the previous stop under the thumb without spending a second card', () => {
  for (const sign of [-1, 1]) for (const pair of [false, true]) {
    const height = pair ? 726 : 476, h = harness(11, height);
    h.feed.scrollTop = 5 * height;
    function stroke(direction, length, duration, id) {
      const top = h.feed.scrollTop, y = direction > 0 ? height - 80 : 80;
      const touch = finger(h, h.cards[Math.floor((top + y) / height)]);
      touch('start', 180, y, id);
      for (let i = 1; i <= 10; i++) {
        const d = direction * length * i / 10;
        h.step(duration / 10);
        touch('move', 180, y - d, id);
        h.dispatch('feed', 'scroll');
        if (Math.abs(d) > 8) assert.ok(Math.abs(h.feed.scrollTop - top - d) <= 1, 'follow each sample');
      }
      h.step(7);
      touch('end', 180, y - direction * length, id);
      assert.ok(Math.abs(h.feed.scrollTop - top - direction * length) <= 1, 'no jump on release');
    }
    if (pair) {
      stroke(sign, 63, 130, 1);
      stroke(sign, 67, 136, 2);
    } else {
      stroke(sign, 195, 173, 1);
      h.step(53);
    }
    stroke(-sign, pair ? 222 : 275, 228, 3);
    expectVerticalStop(h, pair ? 5 + sign : 5);
  }
});

test('a primary touch can show early movement without double-counting the same touch sample', () => {
  for (const sign of [-1, 1]) for (const interrupt of [false, true]) {
    const h = harness(7, 726, null, false, true), feed = h.feed;
    h.context.window.getComputedStyle = () => ({touchAction:'pinch-zoom'});
    feed.scrollTop = h.cards[3].offsetTop;
    if (interrupt) {
      const first = finger(h, h.cards[3]);
      first('start', 180, 400);
      for (const dy of [40, 95, 140]) { h.step(40); first('move', 180, 400 - sign * dy); }
      first('end', 180, 400 - sign * 140);
      h.step(210);
    }
    const card = h.cards[3 + (interrupt ? sign : 0)], top = feed.scrollTop;
    const touch = finger(h, card), target = {closest:s => s === '.card' ? card : null};
    const early = (dy, extra = {}) => h.dispatch('feed', 'pointermove', {
      target, pointerType:'touch', isPrimary:true, clientX:180, clientY:400 - sign * dy,
      timeStamp:h.context.performance.now(), ...extra,
    });
    touch('start', 180, 400, 2);
    early(10); early(14, {isPrimary:false}); early(14, {pointerType:'pen'});
    early(14, {clientX:211}); early(14, {target:{closest:() => h.cards[0]}});
    assert.equal(feed.scrollTop, top);
    h.step(20); early(12);
    assert.ok(Math.abs(feed.scrollTop - top - sign * 12) <= 1);
    h.step(18); early(22);
    touch('move', 180, 400 - sign * 22, 2);
    assert.ok(Math.abs(feed.scrollTop - top - sign * 22) <= 1);
    early(43);
    assert.ok(Math.abs(feed.scrollTop - top - sign * 22) <= 1, 'touchmove now owns the drag');
    h.step(52); touch('move', 180, 400 - sign * 90, 2);
    touch('end', 180, 400 - sign * 90, 2);
    expectVerticalStop(h, 3 + sign * (interrupt ? 2 : 1));
  }
});

test('an early position alone cannot take a native pan, qualify a flick or keep the feed locked', () => {
  for (const action of ['auto', 'pan-y', 'pinch-zoom']) for (const end of ['end', 'cancel']) {
    const h = harness(5, 726, null, false, true), card = h.cards[2];
    h.context.window.getComputedStyle = () => ({touchAction:action});
    const top = h.feed.scrollTop = card.offsetTop, touch = finger(h, card);
    touch('start', 170, 430);
    h.step(30);
    h.dispatch('feed', 'pointermove', {target:{closest:() => card}, pointerType:'touch', isPrimary:true,
      clientX:170, clientY:372, timeStamp:30});
    assert.equal(h.feed.scrollTop, top + (action === 'pinch-zoom' ? 58 : 0));
    touch(end, 170, 372);
    expectVerticalStop(h, 2);
  }
});

test('a toolbar change between touchdown and the first touchmove retains the aligned article', () => {
  const atlas = fs.readFileSync(new URL('../public/atlas.js', import.meta.url), 'utf8');
  for (const sign of [-1, 1]) for (const preview of [false, true]) for (const cancel of [false, true]) {
    const h = harness(7, 726, null, false, true), card = h.cards[3], touch = finger(h, card);
    h.context.window.getComputedStyle = () => ({touchAction:'pinch-zoom'});
    h.feed.scrollTop = card.offsetTop;
    vm.runInContext(atlas.slice(atlas.indexOf('function installViewportContinuity'),
      atlas.lastIndexOf('installViewportContinuity(document')), h.context);
    h.context.installViewportContinuity(h.feed, h.context.window);
    touch('start', 180, 400);
    if (preview) {
      h.step(17);
      h.dispatch('feed', 'pointermove', {target:{closest:() => card}, pointerType:'touch',
        isPrimary:true, clientX:180, clientY:400 - sign * 12, timeStamp:17});
    }
    for (const height of [670, 712]) {
      changeFeedHeight(h, height); h.step(16);
      assert.equal(h.feed.scrollTop, card.offsetTop + (preview ? sign * 12 : 0));
    }
    for (const dy of [32, 60, 94, 128]) {
      h.step(33); touch('move', 180, 400 - sign * dy);
      assert.equal(h.feed.scrollTop, card.offsetTop + sign * dy);
    }
    touch(cancel ? 'cancel' : 'end', 180, 400 - sign * 128);
    expectVerticalStop(h, cancel ? 3 : 3 + sign);
  }
});

test('canceling a reversal returns from the held position even after a burst', () => {
  for (const sign of [1, -1]) {
    const h = harness(14, 648), feed = h.feed, end = 6 + 4 * sign;
    feed.scrollTop = h.cards[6].offsetTop;
    const at = direction => h.cards.findLastIndex(card =>
      card.getBoundingClientRect().top <= (direction > 0 ? 540 : 300));
    for (const gap of [0, 16, 22, 16]) {
      if (gap) h.step(gap);
      verticalRegrab(h, at(sign), sign, 63, 144);
    }
    verticalRegrab(h, at(-sign), -sign, 205, 160, 'cancel');
    const from = feed.scrollTop, target = h.cards[end].offsetTop;
    const extra = sign * (target - from) - 2 * feed.clientHeight;
    assert.ok(extra > 0, 'the last accepted stop is still more than two cards away');
    h.dispatch('feed', 'scroll');
    assert.equal(feed.scrollTop, from, 'no snap before the first frame');
    h.step(5);
    const first = feed.scrollTop;
    assert.ok((first - from) * sign > 0 && (first - from) * sign < extra);
    feed.scrollTop = from;
    h.dispatch('feed', 'scroll');
    assert.equal(feed.scrollTop, first, 'reject stale momentum');
    feed.scrollTop = target + sign * 80;
    h.dispatch('feed', 'scroll');
    assert.equal(feed.scrollTop, target, 'keep the destination limit');
    expectVerticalStop(h, end);
  }
});
