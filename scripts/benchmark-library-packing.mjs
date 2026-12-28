// Run from a checkout with a second checkout of the serial packer.
// node scripts/benchmark-library-packing.mjs ../before [cards] [trials]
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import zlib from 'node:zlib';
import {bucketsFor, packSet as concurrent} from './build-library.mjs';

const [before, size = '80000', repeats = '3'] = process.argv.slice(2);
const cardCount = Number(size), trials = Number(repeats);
if (!before || !Number.isSafeInteger(cardCount) || cardCount < 1 || !Number.isSafeInteger(trials) || trials < 1) {
  throw Error('Usage: node scripts/benchmark-library-packing.mjs PATH_TO_BASELINE [cards] [trials]');
}
const {packSet: serial} = await import(pathToFileURL(path.resolve(before, 'scripts/build-library.mjs')));
const vocabulary = ('Background research ancient current history account regions science wildlife mountains technologies historian musical progression population climates architecture independently sustained expansion distribution publishing communication resources support registered neighboring founded archives protected community office transportation economies local economic policy translations arrangements migration seasons process structure business European Russian French Netherlands river years language visual territory sites education museums settlement described systematic differences includes structure published reviewers').split(' ');
const seeded = () => {
  let state = 23913;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
};

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'library-packing-'));
try {
  const rows = path.join(temp, 'rows'), set = 'wiki-en-3', width = bucketsFor(set), random = seeded();
  const phrase = length => Array.from({length}, () => vocabulary[Math.floor(vocabulary.length * random())]).join(' ');
  await fs.mkdir(path.join(rows, set), {recursive: true});
  for (let bucket = 0; bucket < width; bucket++) {
    const lines = [];
    for (let id = bucket; id < cardCount; id += width) {
      lines.push(JSON.stringify({
        id: 'w' + id, src: 'wiki', title: phrase(4), body: phrase(75 + id % 110),
        url: 'https://en.wikipedia.org/wiki/' + phrase(4).replaceAll(' ', '_'),
        img: 'https://upload.wikimedia.org/wikipedia/commons/thumb/f/f9/' + phrase(5).replaceAll(' ', '_') + '.jpg/400px.jpg',
        desc: phrase(12),
        ...(id % 6 === 0 ? {needs: ['images']} : {}),
        ...(id % 4 === 0 ? {topic: 'history'} : {}),
      }));
    }
    await fs.writeFile(path.join(rows, set, bucket + '.ndjson.gz'), zlib.gzipSync(lines.join('\n') + '\n', {level: 1}));
  }

  const outputs = ['serial', 'concurrent'].map(name => path.join(temp, name));
  for (let trial = 0; trial < trials; trial++) {
    const ms = [], result = [];
    for (const variant of trial % 2 ? [1, 0] : [0, 1]) {
      await fs.rm(outputs[variant], {recursive: true, force: true});
      const pack = variant ? concurrent : serial, start = performance.now();
      result[variant] = await pack(rows, set, outputs[variant], 100, Infinity, seeded());
      ms[variant] = Math.round(performance.now() - start);
    }
    assert.deepEqual(result[1], result[0]);
    const [left, right] = outputs.map(out => path.join(out, set));
    const names = (await fs.readdir(left)).sort();
    assert.deepEqual((await fs.readdir(right)).sort(), names);
    for (const name of names) {
      assert.deepEqual(await fs.readFile(path.join(left, name)), await fs.readFile(path.join(right, name)), name);
    }
    console.log({trial: trial + 1, serialMs: ms[0], concurrentMs: ms[1], shards: result[1].count, bytes: result[1].bytes});
  }
} finally {
  await fs.rm(temp, {recursive: true, force: true});
}
