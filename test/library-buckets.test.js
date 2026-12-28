import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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

test('all bucket streams share the pending text budget and reuse it after a flush', async t => {
  const dir = temporaryDirectory(t);
  const card = {id:'w1'}, line = JSON.stringify(card) + '\n';
  const writes = t.mock.method(zlib.Gzip.prototype, 'write');
  const buckets = createBuckets(dir, {random: () => 0, maxPendingChars: 2 * line.length});
  const calls = [];
  for (const set of [topic, combo, combo, topic]) {
    await buckets.add(set, card);
    calls.push(writes.mock.callCount());
  }
  await buckets.close();
  assert.deepEqual(calls, [0, 0, 1, 1], 'line three forces a flush and frees space for line four');
  for (const set of [topic, combo]) assert.equal(contents(dir, set), line.repeat(2));
});
