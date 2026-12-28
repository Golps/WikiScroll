import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

// When the card library can't serve (slow, blocked or failing), topic feeds
// come from the Worker, which answers one topic per request. Selected topics
// must still arrive mixed, as they do from the library.
const app = fs.readFileSync(process.env.WS_TEST_APP || new URL('../public/app.js', import.meta.url), 'utf8');
const section = (from, to) => {
  const start = app.indexOf(from), end = app.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `Missing source section: ${from}`);
  return app.slice(start, end);
};

function harness({topics = ['arts', 'history', 'food'], empty = [], size = 40} = {}) {
  const asked = [];
  let next = 1;
  const context = vm.createContext({
    crypto: webcrypto, URLSearchParams, AbortController, Date, Promise, setTimeout: () => 1, clearTimeout() {},
    fetch: async url => {
      const topic = new URL(url, 'https://wikiscroll.com').searchParams.get('topic');
      asked.push(topic);
      const articles = empty.includes(topic) ? [] : Array.from({length: size}, () => ({id: 'w' + next++, src: 'wiki', topic}));
      return Response.json({articles});
    },
  });
  vm.runInContext(`
    let curMode = 'wiki', curLang = 'es', curTopics = new Set(${JSON.stringify(topics)}), depthLevel = 3, travelFilters = {};
    let workerBatch = 7, workerCooldownUntil = 0, apiCooldownUntil = 0, pendingWorkerBatch = null, fillGeneration = 1;
    let articles = [], queue = [], refillAttempts = 0, supplyTask = null, fillBudget = null, libraryExhausted = false;
    const feedSeen = new Set(), supplyControllers = new Set(), lateSupplyTasks = new Set(), QUEUE_MIN = 60, QUEUE_TARGET = 100;
    const helpTypeQuery = () => '', helpOnly = () => false, feedContextKey = () => 'es|3', voyageLang = () => curLang;
    const libraryFamilies = () => null, libraryFamilyGroups = () => null, libraryFor = () => ({failedUntil: 0});
    const validReserveArticle = a => Boolean(a?.id), hiddenMature = () => false, hiddenImageless = () => false, matchesHelpTypes = () => true;
    const shuffled = xs => [...xs], preloadQueueImages = () => {}, persistFeedReserve = () => {}, scheduleRefill = () => {};
    const syncTravelEnd = () => {}, ensureFeedAhead = () => {}, startStartupFallback = () => {}, fetchWikiRandom = async () => [], fetchVoyage = async () => [];
    ${section('function acceptSupply(', '// The Worker answers one topic per request')}
    ${section('// The Worker answers one topic per request', '// The starter pool')}
    ${section('function retryAfterMillis(', 'function fillQueue(')}
    ${section('function fillQueue()', 'let refillTimer=')}
  `, context);
  const run = code => vm.runInContext(code, context);
  return {run, asked, topicsQueued: () => JSON.parse(run('JSON.stringify(queue.map(a => a.topic))'))};
}
const longestRun = list => list.reduce((best, topic, i) => {
  const run = i && list[i - 1] === topic ? best.run + 1 : 1;
  return {run, max: Math.max(best.max, run)};
}, {run: 0, max: 0}).max;

test('a Worker-served feed mixes three selected topics from the first cards', async () => {
  const h = harness();
  await h.run('fillQueue()');
  const queued = h.topicsQueued();
  assert.deepEqual(new Set(queued.slice(0, 6)), new Set(['arts', 'history', 'food']));
  assert.ok(longestRun(queued.slice(0, 30)) <= 2, queued.slice(0, 30).join(','));
  // Each request asks for the topic with the fewest cards so far.
  assert.equal(new Set(h.asked.slice(0, 3)).size, 3);
  const counts = queued.reduce((n, t) => ({...n, [t]: (n[t] || 0) + 1}), {});
  assert.ok(Math.max(...Object.values(counts)) - Math.min(...Object.values(counts)) <= 2, JSON.stringify(counts));
});

test('a topic that answers with nothing does not hold the other topics back', async () => {
  const h = harness({empty: ['food']});
  await h.run('fillQueue()');
  const queued = h.topicsQueued();
  assert.ok(queued.length >= 40, String(queued.length));
  assert.ok(queued.every(t => t !== 'food'));
  assert.ok(longestRun(queued.slice(0, 20)) <= 2, queued.slice(0, 20).join(','));
});

test('a single topic keeps its whole Worker batch, as before', async () => {
  const h = harness({topics: ['arts']});
  await h.run('fillQueue()');
  assert.ok(h.topicsQueued().length >= 40);
  assert.equal(h.asked[0], 'arts');
});

test('a new feed starts its topic pools again', async () => {
  const h = harness();
  await h.run('fillQueue()');
  h.run("fillGeneration++; queue = []; curTopics = new Set(['science', 'music']); pendingWorkerBatch = null;");
  await h.run('fillQueue()');
  assert.deepEqual(new Set(h.topicsQueued()), new Set(['science', 'music']));
});

test('a returning Worker topic rejoins the current mix without replaying missed turns', async () => {
  const empty = ['food'], h = harness({empty, size: 12});
  h.run('let clock = 0; Date = class extends Date { static now() { return clock; } };');
  await h.run('fillQueue()');
  h.run('articles.push(...queue.splice(0, 17))'); // Current card and the next 16.
  await h.run('fillQueue()');
  assert.ok(h.topicsQueued().length >= 60);
  assert.ok(!h.topicsQueued().includes('food'));

  for (const returning of ['food', 'arts']) {
    empty.length = 0;
    h.run('clock += 60001; articles.push(...queue.splice(0, queue.length - 59))');
    await h.run('fillQueue()');
    const added = h.topicsQueued().slice(59);
    assert.deepEqual(new Set(added.slice(0, 9)), new Set(['arts', 'history', 'food']), returning);
    assert.ok(longestRun(added) <= 4, added.join(','));

    if (returning === 'food') {
      empty.push('arts');
      h.run('articles.push(...queue.splice(0, queue.length - 59))');
      await h.run('fillQueue()');
      assert.ok(!h.topicsQueued().slice(59).includes('arts'));
    }
  }
  // Each nonempty answer contributes 12 distinct cards, including held ones.
  const ids = h.run('[...articles, ...queue, ...[...workerMixPools().values()].flatMap(p => p.cards)].map(a => a.id)');
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, (h.asked.length - 2) * 12);
});
