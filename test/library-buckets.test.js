import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {bucketsFor, capFor, createBuckets, packSet, COMBO_CAP, SLICE_CAP} from '../scripts/build-library.mjs';

const topic = 'topic-en-geo-3', combo = 'topic-en-geo-help-sources-3';
function temporaryDirectory(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-buckets-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  return dir;
}
function contents(dir, set, bucket = 0) {
  return zlib.gunzipSync(fs.readFileSync(path.join(dir, set, bucket + '.ndjson.gz'))).toString();
}

test('only topic and Help samples have a limit during the library build', () => {
  assert.equal(capFor(topic), SLICE_CAP);
  assert.equal(capFor('help-en-sources-3'), SLICE_CAP);
  assert.equal(capFor(combo), COMBO_CAP);
  for (const set of ['wiki-en-3', 'how-en', 'how-en-city']) assert.equal(capFor(set), Infinity);
});

test('a shrinking bucket range preserves the entire boundary bucket and the published shuffle', async t => {
  const dir = temporaryDirectory(t);
  // Four cards fit. First buckets 0–2 suffice, then 0–1. Later arrivals in
  // bucket 1 still participate when the packer shuffles in the carry from 0.
  const draws = [2, 0, 2, 0, 15, 2, 1, 0, 2, 1, 14];
  const pack = async (name, limitFor) => {
    const root = path.join(dir, name), out = path.join(root, 'out');
    let n = 0;
    const buckets = createBuckets(root, {limitFor, random: () => draws[n++] / bucketsFor(topic)});
    const serialized = [];
    for (let i = 0; i < draws.length; i++) {
      await buckets.add(topic, {toJSON() {
        serialized.push(i);
        return {id:'w' + i, src:'wiki', url:'https://en.wikipedia.org/wiki/Page_' + i};
      }});
    }
    await buckets.close();
    assert.equal(n, draws.length, 'skipped cards still consume one draw each');
    assert.equal(buckets.counts[topic], draws.length);
    const result = await packSet(root, topic, out, 2, 4, () => 0);
    assert.equal(result.count, 2);
    const files = [0, 1].map(i => fs.readFileSync(path.join(out, topic, i + '.json')));
    return {serialized, files};
  };
  const full = await pack('full');
  const sample = await pack('sample', () => 4);
  assert.equal(full.serialized.length, draws.length);
  assert.deepEqual(sample.serialized, [0, 1, 2, 3, 5, 6, 7, 9]);
  assert.deepEqual(sample.files, full.files);
});

test('batched writes keep sets separate and flush the final Unicode lines on close', async t => {
  const dir = temporaryDirectory(t);
  const writes = t.mock.method(zlib.Gzip.prototype, 'write');
  let draw = 0;
  const buckets = createBuckets(dir, {limitFor: set => set === combo ? 1 : Infinity, random: () => draw});
  const card = {body:'東京 🌊\nחוף'.repeat(80)};
  const lines = [];
  for (let i = 0; i < 120; i++) {
    card.id = 'w' + i;
    await buckets.add(combo, card);
    lines.push(JSON.stringify(card));
  }
  draw = 0.5;
  await buckets.add('how-en-city', {id:'v1'});
  draw = 0;
  await buckets.add(combo, {id:'w120'});
  await buckets.close();
  assert.ok(writes.mock.callCount() < lines.length, 'combine multiple lines per gzip write');
  assert.equal(contents(dir, combo), [...lines, '{"id":"w120"}', ''].join('\n'));
  assert.equal(contents(dir, 'how-en-city', bucketsFor('how-en-city') / 2), '{"id":"v1"}\n');
});

test('streams share a byte budget and release space before oversized direct writes', async t => {
  const dir = temporaryDirectory(t);
  const card = {id:'東京'}, line = JSON.stringify(card) + '\n';
  const large = {id:'🌊'.repeat(30)};
  const writes = t.mock.method(zlib.Gzip.prototype, 'write');
  const buckets = createBuckets(dir, {random: () => 0, maxPendingBytes: 2 * Buffer.byteLength(line)});
  await buckets.add(topic, card);
  await buckets.add(topic, card);
  assert.equal(writes.mock.callCount(), 0, 'two whole UTF-8 lines fit exactly');
  await buckets.add(combo, card);
  assert.equal(writes.mock.callCount(), 1, 'a second stream writes directly while the budget is full');
  await buckets.add(topic, large);
  assert.equal(writes.mock.callCount(), 3, 'flush the prefix before the oversized line');
  await buckets.add(combo, card);
  assert.equal(writes.mock.callCount(), 3, 'the second stream can now buffer');
  await buckets.close();
  assert.equal(contents(dir, topic), line.repeat(2) + JSON.stringify(large) + '\n');
  assert.equal(contents(dir, combo), line.repeat(2));
});

test('concurrent shard writes retain shuffle order and level-9 bytes across a cap and carry', async t => {
  const dir = temporaryDirectory(t);
  fs.mkdirSync(path.join(dir, topic));
  const cards = Array.from({length: 19}, (_, i) => ({
    id: 'w' + i, src: 'wiki', url: 'https://en.wikipedia.org/wiki/Page_' + i, body: '東京 🌊 חוף ' + i,
  }));
  for (const [i, group] of [cards.slice(0, 9), cards.slice(9)].entries()) {
    fs.writeFileSync(path.join(dir, topic, i + '.ndjson.gz'), zlib.gzipSync(group.map(card => JSON.stringify(card)).join('\n') + '\n'));
  }

  const writeFile = fsp.writeFile;
  const writes = [];
  // Delay completion of shard 0 until another shard finishes. The fallback
  // keeps the negative control finite when tested against a serial packer.
  const later = Promise.withResolvers();
  t.mock.method(fsp, 'writeFile', async (file, body) => {
    const name = path.basename(file);
    if (name === '0.json') {
      const timeout = setTimeout(later.resolve, 1000);
      try { await later.promise; } finally { clearTimeout(timeout); }
    }
    await writeFile(file, body);
    writes.push(name);
    if (name === '1.json') later.resolve();
  });

  const out = path.join(dir, 'out');
  const result = await packSet(dir, topic, out, 2, 13, () => 0.999999);
  assert.ok(writes.indexOf('1.json') < writes.indexOf('0.json'));
  assert.deepEqual(fs.readdirSync(path.join(out, topic)).sort(), ['0.json','1.json','2.json','3.json','4.json','5.json']);
  let bytes = 0;
  for (let i = 0; i < 6; i++) {
    const file = fs.readFileSync(path.join(out, topic, i + '.json'));
    assert.deepEqual(file, zlib.gzipSync(JSON.stringify(cards.slice(2 * i, 2 * i + 2)) + '\n', {level: 9}));
    bytes += file.length;
  }
  assert.deepEqual(result, {count: 6, cards: 12, bytes});
});

test('a failed shard write settles the current batch before rejecting the pack', async t => {
  const dir = temporaryDirectory(t), out = path.join(dir, 'out');
  fs.mkdirSync(path.join(dir, topic));
  const card = {id: 'w1', src: 'wiki', url: 'https://en.wikipedia.org/wiki/Example'};
  fs.writeFileSync(path.join(dir, topic, '0.ndjson.gz'), zlib.gzipSync((JSON.stringify(card) + '\n').repeat(8)));

  const finished = [], failure = new Error('fixture disk write failure');
  t.mock.method(fsp, 'writeFile', async file => {
    const index = Number(path.basename(file, '.json'));
    if (index === 1) throw failure;
    await new Promise(resolve => setImmediate(resolve));
    finished.push(index);
  });
  await assert.rejects(packSet(dir, topic, out, 1, Infinity, () => 0.5), failure);
  assert.deepEqual(finished.sort(), [0, 2, 3]);
});
