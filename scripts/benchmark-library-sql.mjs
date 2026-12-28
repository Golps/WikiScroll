// Compare two checkouts locally without downloading dumps or building cards.
// node scripts/benchmark-library-sql.mjs ../before [rows per case] [trials]
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {Readable} from 'node:stream';
import {pathToFileURL} from 'node:url';
import {createGunzip, gzipSync} from 'node:zlib';
import * as current from './build-library.mjs';

const [baseline, size = '250000', repeats = '5'] = process.argv.slice(2);
const rows = Number(size), trials = Number(repeats);
if (!baseline || !Number.isSafeInteger(rows) || rows < 1 || !Number.isSafeInteger(trials) || trials < 1) {
  throw Error('Usage: node scripts/benchmark-library-sql.mjs path-to-baseline-checkout [rows] [trials]');
}
const before = await import(pathToFileURL(resolve(baseline, 'scripts/build-library.mjs')));

// Synthetic page and categorylinks tables. A mix of Unicode, escaped and
// plain titles exercises both the retained and the discarded columns.
function fixture(table, batch) {
  const columns = table === 'page'
    ? ['page_id', 'page_namespace', 'page_title', 'page_is_redirect', 'page_is_new', 'page_random',
       'page_touched', 'page_links_updated', 'page_latest', 'page_len', 'page_content_model', 'page_lang']
    : ['cl_from', 'cl_sortkey', 'cl_timestamp', 'cl_sortkey_prefix', 'cl_collation', 'cl_type', 'cl_target_id'];
  const lines = ['CREATE TABLE ' + table + ' (', ...columns.map(name => '  `' + name + '` int,'), ') ENGINE=InnoDB;'];
  const start = 'INSERT INTO ' + table + ' VALUES';
  if (batch === 1) lines.push(start);
  const group = [];
  for (let i = 1; i <= rows; i++) {
    const name = (i % 13 === 0 ? 'שמורת_הטבע' : i % 37 === 0 ? "King\\'s_cross" : 'Geography_of_the_United_Kingdom') + '_' + i;
    const ns = i % 20 === 0 ? 14 : i % 31 === 0 ? 6 : i % 2;
    const value = table === 'page'
      ? '(' + i + ',' + ns + ",'" + name + "',0,0,0.013575501198756,'20260101000000','20250101000000'," + i*10 + ",1234,'wikitext',NULL)"
      : '(' + i + ",'" + name + "','2026-12-18 15:34:04','','uca-default-u-kn','" + (i%25 ? 'page' : 'subcat') + "'," + i%5000 + ')';
    if (batch === 1) lines.push(value + (i === rows ? ';' : ','));
    else {
      group.push(value);
      if (group.length === batch || i === rows) {
        lines.push(start + ' ' + group.join(',') + ';');
        group.length = 0;
      }
    }
  }
  return gzipSync(lines.join('\n'));
}

const targets = new Map(Array.from({length:5000}, (_, i) => [i, i === 19 ? 'Wikipedia_requested_photographs' : 'Category_' + i]));
const links = {edges:[], photoTalk:new Set([19, 1999])};
for (let i = 20; i <= rows; i += 20) links.edges.push(i, 'Category_' + (i/20)%500);
function median(samples) {
  const sorted = [...samples].sort((a, b) => a - b), mid = Math.floor(sorted.length/2);
  return sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
}
for (const table of ['categorylinks', 'page']) for (const batch of [1, 4096]) {
  const compressed = fixture(table, batch);
  const samples = [[], []], cpu = [[], []];
  let expected;
  // Warm each implementation once, then alternate order. Time decompression,
  // line splitting, parsing and table construction. Check outputs separately.
  for (let trial = 0; trial <= trials; trial++) for (let part = 0; part < 2; part++) {
    const slot = (trial + part) % 2, mod = slot ? current : before;
    const usage = process.cpuUsage(), start = performance.now();
    const lines = createInterface({input:Readable.from([compressed]).pipe(createGunzip()), crlfDelay:Infinity});
    const got = table === 'page' ? await mod.readPages(lines, links) : await mod.readCategoryLinks(lines, targets);
    if (trial) {
      samples[slot].push(Math.round(performance.now() - start));
      const {user, system} = process.cpuUsage(usage);
      cpu[slot].push(Math.round((user + system) / 1000));
    }
    if (expected) assert.deepStrictEqual(got, expected);
    else expected = got;
  }
  const [beforeMs, afterMs] = samples.map(median);
  console.log(JSON.stringify({table, rows, rowsPerLine:batch, trials, beforeMs, afterMs, medianCpuMs:cpu.map(median), samples, cpu}));
}
