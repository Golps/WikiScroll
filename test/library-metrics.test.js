import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {libraryMetrics} from '../scripts/library-metrics.mjs';

test('builder phases cover elapsed time and processing includes the final checks', () => {
  let ms = 100;
  const m = libraryMetrics('de', '20261220-420001', () => ms);
  m.begin('pageProperties');
  ms += 500;
  m.begin('articlesAndPacking');
  ms += 2000;
  m.begin('checks');
  ms += 500;
  const result = m.finish({pages: 1000, cards: 500, files: 10});
  assert.deepEqual(result.phaseMs, {setup: 100, pageProperties: 500, articlesAndPacking: 2000, checks: 500});
  assert.equal(result.elapsedMs, 3100);
  assert.equal(result.processingMs, 2500);
  assert.equal(result.pagesPerSecond, 400);
  assert.equal(result.builderStatus, 'success');
  assert.ok(result.peakRssKiB > 0);
  assert.ok(result.userCpuMs >= 0 && result.systemCpuMs >= 0);
});

test('the real CLI reports a failed build without changing its exit status or leaking credentials', () => {
  const run = spawnSync(process.execPath, ['scripts/build-library.mjs', '--lang', 'he', '--build', '20261220-420001'], {
    encoding: 'utf8', env: {GITHUB_SHA: 'a'.repeat(40), LIBRARY_DOWNLOAD_SECONDS: '27', AWS_SECRET_ACCESS_KEY: 'test-secret'},
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Missing --page-props/);
  assert.doesNotMatch(run.stdout, /test-secret/);
  const record = JSON.parse(run.stdout.match(/^LIBRARY_METRICS (.+)$/m)[1]);
  assert.equal(record.builderStatus, 'failed');
  assert.equal(record.lang, 'he');
  assert.equal(record.build, '20261220-420001');
  assert.equal(record.commit, 'a'.repeat(40));
  assert.equal(record.downloadSeconds, 27);
  assert.equal(record.elapsedMs, record.phaseMs.setup);
  assert.equal(record.processingMs, undefined);
  assert.equal(record.pagesPerSecond, undefined);
  assert.ok(record.peakRssKiB > 0);
});

test('library pipeline keeps upstream and builder failures fatal and reports the fallback', t => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/card-library.yml', import.meta.url), 'utf8');
  const step = name => workflow.split('      - name: ' + name + '\n')[1].split('\n      - name:')[0];
  const build = step('Build the library'), failed = step('Report a failed library pipeline');
  assert.match(build, /id: library\s+if: steps.live.outputs.skip != 'true'/);
  assert.match(failed, /if: failure\(\) && steps.library.outcome == 'failure'/);
  assert.match(workflow, /apt-get install .*lbzip2 time/);
  assert.match(build, /\/usr\/bin\/time .*%e .*%U .*%S .*%M KiB/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-time-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  fs.writeFileSync(path.join(dir, 'files.txt'), 'part.json.bz2\n');
  // Exercise the real pipeline without a network, the production builder or a bucket.
  const summary = path.join(dir, 'summary');
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.writeFileSync(path.join(dir, 'scripts/build-library.mjs'), `
    import {libraryMetrics, reportMetrics} from '${new URL('../scripts/library-metrics.mjs', import.meta.url).href}';
    for await (const chunk of process.stdin) {}
    if (process.env.MODE === 'builder') process.exit(42);
    const m = libraryMetrics('en', '20261220');
    m.begin('articlesAndPacking');
    m.begin('checks');
    reportMetrics(m.finish({pages: 100, cards: 80, files: 3}));
  `);
  const timer = process.platform === 'linux' && fs.existsSync('/usr/bin/time') ? '/usr/bin/time' : 'measure';
  const run = (block, mode) => {
    const command = block.split('run: |\n')[1].replaceAll('${{ steps.dump.outputs.date }}', '20261220')
      .replaceAll('${{ steps.dump.outputs.build }}', '20261220').replace('/usr/bin/time', timer);
    return spawnSync('bash', ['-c', `
      curl() { if [ "$MODE" = download ]; then return 22; fi; touch "$RUNNER_TEMP/part-0.json.bz2"; }
      lbzip2() { echo input; }
      measure() {
        [ "$1" = -q ] && [ "$2" = -o ] && [ "$4" = -f ] && [ "$6" = node ] || exit 91
        echo 'Builder elapsed 5 s, user 3 s, system 1 s, peak RSS 4096 KiB' > "$3"
        shift 5
        "$@"
      }
      ${command}`], {cwd: dir, encoding: 'utf8', env: {PATH: process.env.PATH, RUNNER_TEMP: dir, GITHUB_STEP_SUMMARY: summary,
        LANG_CODE: 'en', WIKI: 'enwiki', UA: 'test', DUMPS: 'unused', R2_ENDPOINT: '', MODE: mode}});
  };
  const good = run(build, 'ok');
  assert.equal(good.status, 0, good.stderr);
  assert.equal(fs.readFileSync(summary, 'utf8'), good.stdout);
  assert.match(good.stdout, /Peak RSS .*MiB/);
  assert.match(good.stdout, /LIBRARY_METRICS .*"builderStatus":"success".*"pages":100/);
  assert.equal(run(build, 'download').status, 22);
  assert.equal(run(build, 'builder').status, 42);
  const info = run(failed, 'builder');
  assert.equal(info.status, 0, info.stderr);
  assert.match(info.stdout, /pipeline failed for en 20261220/);
  assert.match(fs.readFileSync(summary, 'utf8'), /peak RSS [1-9]\d* KiB/);
});
