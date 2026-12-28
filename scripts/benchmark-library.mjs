// node scripts/benchmark-library.mjs [records=1000000] [trials=3]
// A synthetic English topic from bucket assignment through final gzip shards.
// No dumps, network, credentials or uploads. Each measurement has its own
// process so peak RSS and CPU time are independent of previous trials.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {capFor, createBuckets, packSet, SHARD_SIZE} from './build-library.mjs';

const set = 'topic-en-science-3';
const modes = {
  reference: {maxPendingBytes: 0}, // Write every line, keep every bucket.
  batched: {},
  optimized: {limitFor: capFor},
};

async function measure(root, mode, records, seed) {
  fs.mkdirSync(root);
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const out = path.join(root, 'out');
  const variants = Array.from({length: 1024}, (_, i) =>
    (`The lake sits in the mountains near a coastal town. The regional park opened in ${1800 + i % 200} and includes a walking trail along the western shore. `
      + (i % 11 ? '' : 'גן לאומי. ')).repeat(4));
  const cpu = process.cpuUsage(), start = performance.now();
  const buckets = createBuckets(root, {...modes[mode], random});
  for (let i = 1; i <= records; i++) {
    await buckets.add(set, {
      id: 'w' + i, src: 'wiki', topic: 'science', title: 'Lake ' + i,
      url: 'https://en.wikipedia.org/wiki/Lake_' + i,
      img: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ad/Lake_' + i + '.jpg/960px-Lake_' + i + '.jpg',
      body: variants[i % variants.length],
    });
  }
  await buckets.close();
  assert.equal(buckets.counts[set], records);
  const {count, cards} = await packSet(root, set, out, SHARD_SIZE, capFor(set), random);
  const elapsedMs = performance.now() - start, {user, system} = process.cpuUsage(cpu);
  const folder = path.join(root, set);
  const bytes = fs.readdirSync(folder).reduce((sum, name) => sum + fs.statSync(path.join(folder, name)).size, 0);
  return {count, cards, elapsedMs, cpuMs: (user + system) / 1000, peakMiB: process.resourceUsage().maxRSS / 1024, tempMiB: bytes / 2 ** 20};
}

function compare(records, trials) {
  const names = Object.keys(modes);
  const samples = Object.fromEntries(names.map(name => [name, []]));
  const expected = Math.min(capFor(set), records < SHARD_SIZE ? records : Math.floor(records / SHARD_SIZE) * SHARD_SIZE);
  for (let trial = 0; trial < trials; trial++) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wikiscroll-bench-'));
    try {
      const seed = 12345678 + trial;
      // Rotate the order, but give all modes the same draw and shuffle.
      for (let i = 0; i < names.length; i++) {
        const mode = names[(i + trial) % names.length];
        const result = JSON.parse(execFileSync(process.execPath, [
          import.meta.filename, '--measure', path.join(dir, mode), mode, String(records), String(seed),
        ], {encoding: 'utf8'}));
        assert.equal(result.cards, expected);
        assert.equal(result.count, Math.ceil(expected / SHARD_SIZE));
        samples[mode].push(result);
      }
      const count = samples.reference[trial].count;
      for (let i = 0; i < count; i++) {
        const read = mode => fs.readFileSync(path.join(dir, mode, 'out', set, i + '.json'));
        const reference = read('reference');
        for (const mode of ['batched', 'optimized']) assert.ok(read(mode).equals(reference), `${mode} differs at seed ${seed}, shard ${i}`);
      }
      console.log(`Seed ${seed} matched all ${count} compressed shards byte for byte.`);
    } finally {
      fs.rmSync(dir, {recursive: true, force: true});
    }
  }
  const median = values => {
    values.sort((a, b) => a - b);
    return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
  };
  const metrics = ['elapsedMs', 'cpuMs', 'peakMiB', 'tempMiB'];
  console.log(`${process.version}, ${records} synthetic cards, ${expected} packed, medians of ${trials} trials`);
  console.table(names.map(mode => ({mode, ...Object.fromEntries(metrics.map(key =>
    [key, Number(median(samples[mode].map(row => row[key])).toFixed(2))]))})));
}

const [first, second, mode, count, seed] = process.argv.slice(2);
if (first === '--measure') {
  console.log(JSON.stringify(await measure(second, mode, Number(count), Number(seed))));
} else {
  const records = Number(first ?? 1_000_000), trials = Number(second ?? 3);
  if (mode !== undefined || ![records, trials].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw Error('Use node scripts/benchmark-library.mjs [positive record count] [positive trial count]');
  }
  compare(records, trials);
}
