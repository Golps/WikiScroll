// Refuses a card-library build that is much smaller than the one it would
// replace. A build's own minimums (build-library.mjs MINIMUM) only catch a
// nearly empty library; a build from part of a dump can pass them and still
// drop most of a language's cards. Compared set by set, so a short topic or
// travel set can't hide behind the large depth sets.
//
//   node scripts/library-size.mjs <live current.json> <new current.json> [--scheduled <lang> <dump date>]
//
// Both files may be gzipped. Use "-" for a confirmed first build only.
// Exit 1 on unverifiable input, a stale scheduled dump or a build that shrank.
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

// An article's depth follows that week's readership, so between two complete
// dumps many articles of a topic change depth while the topic stays as large
// (Dutch Space kept 45% at one depth). Topic and Help sets are compared over
// all their depths together.
const compared = set => /^(?:topic|help)-/.test(set) ? set.replace(/-[1-5]$/, '') : set;

const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0;
const total = sets => Object.values(sets).reduce((sum, n) => sum + count(n), 0);
function groups(sets) {
  const sums = new Map();
  for (const [set, n] of Object.entries(sets)) if (!VOLATILE.test(set)) sums.set(compared(set), (sums.get(compared(set)) || 0) + count(n));
  return sums;
}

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
  const current = groups(after);
  for (const [set, old] of groups(before)) {
    const now = current.get(set) || 0;
    // A missing Wikivoyage dump also omits guideRules. Allow new selection
    // rules to change the counts, but never silently drop all of an edition's guides.
    const lostGuides = /^how-[a-z]{2,3}$/.test(set) && old > 0 && now === 0;
    if (!lostGuides && set.startsWith('how-') && live.guideRules !== next.guideRules) continue;
    if (lostGuides || (old >= minShards && now < old * keep)) reasons.push(`${set} has ${share(now, old)} of the live build's files (${now} of ${old}).`);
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

// Forced rebuilds have a unique path for the same dump. Order only the
// Cirrus dates, and only when the manifest, path and edition agree.
function sourceDate(manifest, lang) {
  const date = manifest.source?.cirrus;
  if (typeof date !== 'string' || !/^[1-9]\d{7}$/.test(date)) return null;
  const iso = date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6);
  const time = Date.parse(iso);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== iso) return null;
  if (manifest.v !== 1 || typeof manifest.build !== 'string' || !/^\d{8}(?:-\d+)?$/.test(manifest.build) ||
      manifest.build.slice(0, 8) !== date || manifest.base !== manifest.build + '/') return null;
  if (!/^[a-z]{2,3}$/.test(lang) || Object.keys(manifest.sets).some(set => set.split('-')[1] !== lang) ||
      ![1, 2, 3, 4, 5].some(depth => count(manifest.sets[`wiki-${lang}-${depth}`]))) return null;
  return date;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [liveFile, nextFile, mode, lang, build] = process.argv.slice(2);
  let live, next;
  try {
    live = liveFile === '-' ? null : readManifest(liveFile);
    next = readManifest(nextFile);
  } catch {
    console.error('Not uploading: could not read a valid live or new manifest.');
    process.exit(1);
  }
  if (mode !== undefined) {
    const candidate = sourceDate(next, lang), current = live && sourceDate(live, lang);
    if (mode !== '--scheduled' || !candidate || candidate !== build || next.build !== build || (live && !current)) {
      console.error('Not uploading: cannot verify the scheduled edition and dump dates. Keeping the current library.');
      process.exit(1);
    }
    if (live && candidate < current) {
      console.error(`Not uploading: scheduled dump ${candidate} is older than live dump ${current}. Keeping the current library.`);
      process.exit(1);
    }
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
