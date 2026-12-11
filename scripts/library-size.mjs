// Refuses a card-library build that is much smaller than the one it would
// replace. A build's own minimums (build-library.mjs MINIMUM) only catch a
// nearly empty library; a build from part of a dump can pass them and still
// drop most of a language's cards. Compared set by set, so a short topic or
// Help set can't hide behind the large depth sets.
//
//   node scripts/library-size.mjs <live current.json> <new current.json>
//
// Both files may be gzipped. Use "-" for a confirmed first build only.
// Exit 1 for an unreadable manifest or a build that shrank.
import fs from 'node:fs';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';

// A set (or the whole library) may lose up to 30% of its shards between builds.
export const KEEP = 0.7;
// Small sets move by whole shards from week to week; only larger ones are compared.
export const MIN_SHARDS = 50;
// The Obscure depth (wiki-<lang>-5) holds articles read about twice a day or
// less. Their readership is counted in whole views, so a small change in
// Wikimedia's weekly figures moves large groups of them in or out of the set
// (Hindi went from 117 to 24 shards between two complete dumps). That set is
// left out of the set-by-set comparison; the whole-library comparison and the
// builder's own minimum still cover it, and a partial dump shrinks every set.
export const VOLATILE = /^wiki-[a-z]{2,3}-5$/;

const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0;
const total = sets => Object.values(sets).reduce((sum, n) => sum + count(n), 0);

// Returns the reasons the new build is too small ([] when it may be published).
export function shrunk(live, next, keep = KEEP, minShards = MIN_SHARDS) {
  const before = live?.sets, after = next?.sets;
  if (!after || typeof after !== 'object') return ['The new build has no manifest of sets.'];
  if (live === null) return []; // Confirmed first build.
  if (!before || typeof before !== 'object') return ['The live build has no manifest of sets.'];
  const share = (a, b) => Math.round(a * 100 / b) + '%';
  const reasons = [];
  const was = total(before), is = total(after);
  if (was >= minShards && is < was * keep) reasons.push(`The library has ${share(is, was)} of the live build's files (${is} of ${was}).`);
  for (const [set, n] of Object.entries(before)) {
    if (VOLATILE.test(set)) continue;
    const old = count(n), now = count(after[set]);
    if (old >= minShards && now < old * keep) reasons.push(`${set} has ${share(now, old)} of the live build's files (${now} of ${old}).`);
  }
  return reasons;
}

export function readManifest(file) {
  const bytes = fs.readFileSync(file);
  const manifest = JSON.parse(bytes[0] === 0x1f && bytes[1] === 0x8b ? zlib.gunzipSync(bytes) : bytes);
  const sets = manifest?.sets;
  if (!sets || typeof sets !== 'object' || Array.isArray(sets) || !total(sets)
    || Object.values(sets).some(n => !Number.isSafeInteger(n) || n < 0)) throw Error('Invalid manifest of sets');
  return manifest;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [liveFile, nextFile] = process.argv.slice(2);
  let live, next;
  try {
    live = liveFile === '-' ? null : readManifest(liveFile);
    next = readManifest(nextFile);
  } catch {
    console.error('Not uploading: could not read a valid live or new manifest.');
    process.exit(1);
  }
  // A transient failure in the early HEAD check may have let an already
  // published dump reach this point. Shuffling it again would change the
  // contents of immutable shard URLs, even if the file count is unchanged.
  const published = live?.source?.cirrus || live?.build;
  if (published && (published === (next.source?.cirrus || next.build) || (live.build && live.build === next.build))) {
    console.error('Not uploading: this dump is already live. A forced rebuild needs a fresh path.');
    process.exit(1);
  }
  const reasons = shrunk(live, next);
  if (reasons.length) {
    console.error('Not uploading: the new build is much smaller than the live one, keeping the current library.\n' + reasons.join('\n') + '\nIf the smaller library is intended, run the workflow by hand with "force".');
    process.exitCode = 1;
  } else console.log(live ? 'The new build is as large as the live one, within the allowed change.' : 'No live build to compare with.');
}
