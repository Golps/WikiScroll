import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {inventory} from '../scripts/r2-inventory.mjs';

const ledger = 'usage/writes-2026-12.json';
const current = 'v1/en/current.json';
const entry = (Key, Size = 10) => ({Key, Size});
const page = (...Contents) => ({Contents, KeyCount: Contents.length, IsTruncated: false});

test('upload inventory counts only objects outside the replacing language and reads the ledger once', () => {
  let reads = 0;
  const result = inventory('v1/en', ledger, token => {
    if (!token) return {...page(entry('v1/en/old/0.json'), entry('v1/es/current.json')), IsTruncated: true, NextContinuationToken: 'more'};
    assert.equal(token, 'more');
    return page(entry(current), entry(ledger), entry('facts/en/place-facts.json.gz', 42));
  }, key => { reads++; assert.equal(key, ledger); return '{"writes":42}'; });
  assert.equal(reads, 1);
  assert.deepEqual(result, {other: 62, writes: 42, live: true});
  const first = inventory('v1/en', ledger, () => ({KeyCount: 0, IsTruncated: false}), assert.fail);
  assert.deepEqual(first, {other: 0, writes: 0, live: false});
});

test('malformed or incomplete listings and invalid ledger counts never default to zero', () => {
  for (const bad of [{}, {KeyCount: 1, IsTruncated: false}, page(entry(current, -1)),
    {...page(), IsTruncated: true}, {...page(), IsTruncated: true, NextContinuationToken: 'repeated'}]) {
    assert.throws(() => inventory('v1/en', ledger, () => bad, assert.fail));
  }
  for (const bad of ['', '{', '{}', 'null', '{"writes":"0"}', '{"writes":-1}', '{"writes":0.5}']) {
    assert.throws(() => inventory('v1/en', ledger, () => page(entry(ledger)), () => bad));
  }
});

test('the upload step stops before writing to R2 when any guard cannot be verified', t => {
  // Run only the checks through the ledger reservation, against a local CLI stub.
  const workflow = fs.readFileSync(new URL('../.github/workflows/card-library.yml', import.meta.url), 'utf8');
  const block = workflow.slice(workflow.indexOf('share() {'), workflow.indexOf('aws configure set'));
  assert.match(block, /node scripts\/r2-inventory\.mjs/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r2-inventory-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  fs.mkdirSync(path.join(dir, 'library'));
  fs.writeFileSync(path.join(dir, 'library/current.json'), '{"build":"20261210","sets":{"wiki-en-3":55}}');
  fs.writeFileSync(path.join(dir, 'aws'), `#!/bin/bash
set -eu
if [[ "$1 $2" = "s3api list-objects-v2" ]]; then
  if [[ "$MODE" = unavailable ]]; then exit 1; fi
  if [[ "$MODE" = first ]]; then echo '{"KeyCount":0,"IsTruncated":false}'; exit; fi
  echo '${JSON.stringify(page(entry(current), entry(ledger)))}'
elif [[ "$3" = "-" ]]; then
  cat > "$RUNNER_TEMP/reservation"
elif [[ "$3" = */current.json ]]; then
  if [[ "$MODE" = denied ]]; then exit 1; fi
  if [[ "$MODE" = corrupt ]]; then echo '{' > "$4"; exit; fi
  if [[ "$MODE" = live ]]; then echo '{"build":"20261210","sets":{"wiki-en-3":60}}' > "$4"; exit; fi
  if [[ "$MODE" = rebuilt ]]; then echo '{"build":"20261210-42","source":{"cirrus":"20261210"},"sets":{"wiki-en-3":60}}' > "$4"; exit; fi
  echo '{"build":"20261203","sets":{"wiki-en-3":60}}' > "$4"
elif [[ "$3" = */writes-2026-12.json ]]; then
  if [[ "$MODE" = timeout ]]; then exit 1; fi
  echo '{"writes":12}'
else exit 1
fi
`, {mode: 0o700});
  const reserved = path.join(dir, 'reservation');
  const run = (mode, writeLimit = '3000', storageLimit = '1000000') => {
    fs.rmSync(reserved, {force: true});
    const check = block.replaceAll('${{ inputs.force }}', 'false');
    const result = spawnSync('bash', ['-c', 'set -euo pipefail\nprefix=v1/en\n' + check], {
      encoding: 'utf8', env: {MODE: mode, PATH: dir + path.delimiter + process.env.PATH, RUNNER_TEMP: dir,
        R2_ENDPOINT: 'http://127.0.0.1:1', R2_BUCKET: 'test', GITHUB_STEP_SUMMARY: path.join(dir, 'summary'),
        LEDGER_MONTH: '2026-12', WRITE_LIMIT: writeLimit, STORAGE_LIMIT: storageLimit},
    });
    return {status: result.status, writes: fs.existsSync(reserved) ? JSON.parse(fs.readFileSync(reserved)).writes : null};
  };
  assert.deepEqual(run('first'), {status: 0, writes: 2001});
  assert.deepEqual(run('existing'), {status: 0, writes: 2013});
  for (const args of [['live'], ['rebuilt'], ['unavailable'], ['timeout'], ['denied'], ['corrupt'], ['existing', '2012'], ['existing', '3000', '1']]) {
    assert.deepEqual(run(...args), {status: 1, writes: null}, args.join(' '));
  }
});

test('a rerun of a forced build uses another immutable path with a valid numeric suffix', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/card-library.yml', import.meta.url), 'utf8');
  const format = workflow.split('\n').find(line => line.includes('printf \'build='));
  const forced = attempt => {
    const command = format.replace('${{ github.run_id }}','42').replace('${{ github.run_attempt }}',String(attempt)).replace(' >> "$GITHUB_OUTPUT"','');
    const result = spawnSync('bash',['-c', 'set -eu\ndate=20261210\n'+command], {encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout.trim(),/^build=20261210-\d+$/);
    return result.stdout.trim();
  };
  assert.notEqual(forced(1),forced(2));
});
