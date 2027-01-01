// Builds the Did you know cards in public/data/facts/ (English only).
//
// scripts/fact-picks.json lists the facts, each read and chosen by hand from
// Wikipedia's "Did you know" hooks. The weekly build refreshes those cards:
// 1. The article must have a free, large enough photo and whole sentences that
//    explain the hook (scripts/fact-text.mjs).
// 2. Cards are filed by page ID into a fixed number of small files, so a
//    refresh changes only the files whose cards changed.
// The site serves them as static files: no Worker request and no storage.
//   node scripts/build-facts.mjs [output folder]
//
// To find more facts, list candidates from Wikipedia's statistics pages, which
// record the readers per hour of every hook since July 2015. They are written
// to a file for reading and never join the site by themselves:
//   node scripts/build-facts.mjs --candidates candidates.json [--months N]
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {isMature} from '../worker/mature.js';
import {thumbURL} from './build-library.mjs';
import {GRIM, explain, goodHook, goodPhoto, readLeaders, unkind} from './fact-text.mjs';

export const FILES = 64, KEEP_SHARE = .75, MAX_LOSS = .2;
const UA = 'WikiScroll-did-you-know/1.0 (https://wikiscroll.com; contact@wikiscroll.com)';
const API = 'https://en.wikipedia.org/w/api.php', LEADERS = 'Did you know/Statistics/Monthly DYK pageview leaders/';
const THUMB = 960;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function api(params) {
  const body = new URLSearchParams({format: 'json', formatversion: '2', maxlag: '5', ...params});
  for (let attempt = 0; attempt < 6; attempt++) {
    let pause = 2 ** attempt * 2;
    try {
      const response = await fetch(API, {method: 'POST', body, headers: {'User-Agent': UA}, signal: AbortSignal.timeout(60000)});
      pause = Number(response.headers.get('Retry-After')) || pause;
      if (response.ok) {
        const data = await response.json();
        if (!data.error) return data;
        if (data.error.code !== 'maxlag') throw Error(data.error.info);
      }
    } catch (error) { if (attempt === 5) throw error; }
    await wait(Math.min(60, pause) * 1000);
  }
  throw Error('Wikipedia kept refusing requests');
}
// Runs a few at a time, in order of the list.
async function each(list, size, run, workers = 3) {
  const parts = []; for (let i = 0; i < list.length; i += size) parts.push(list.slice(i, i + size));
  let next = 0;
  await Promise.all(Array.from({length: workers}, async () => { while (next < parts.length) await run(parts[next++]); }));
}

async function leaderRows(months) {
  const titles = [];
  let more = {};
  do {
    const data = await api({action: 'query', list: 'allpages', apnamespace: '4', apprefix: LEADERS, aplimit: '500', ...more});
    for (const page of data.query.allpages) if (/\/\d{4}\/[A-Z][a-z]+$/.test(page.title)) titles.push(page.title);
    more = data.continue;
  } while (more);
  const time = title => Date.parse('1 ' + title.split('/').slice(-2).reverse().join(' '));
  titles.sort((a, b) => time(b) - time(a));
  const rows = [];
  await each(titles.slice(0, months), 5, async part => {
    const data = await api({action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: part.join('|')});
    if (data.continue) throw Error('A statistics batch came back incomplete');
    for (const page of data.query.pages) rows.push(...readLeaders(page.revisions?.[0]?.slots.main.content || ''));
  });
  return rows;
}

// The most opened share of the hooks. The hook beside the day's picture always
// draws more readers, so those are ranked among themselves.
export function popularHooks(rows, share = KEEP_SHARE) {
  const kept = [];
  for (const pictured of [true, false]) {
    const group = rows.filter(row => row.pictured === pictured).sort((a, b) => b.rate - a.rate);
    group.slice(0, Math.ceil(group.length * share)).forEach((row, i) => kept.push({...row, rank: i / group.length}));
  }
  const best = new Map();
  for (const row of kept.sort((a, b) => a.rank - b.rank)) if (goodHook(row) && !best.has(row.title)) best.set(row.title, row);
  return [...best.values()];
}

// One card, or the reason there is none.
export function factCard(row, page, files = new Map()) {
  const doc = page.cirrusdoc?.[0]?.source, props = page.pageprops || {}, lead = {name: page.pageimage || '', ...page.original}, front = {name: row.file, ...files.get(row.file)};
  // The article's own photo, or else the one the hook had on the front page.
  const photo = [lead, front].find(each => each.source?.startsWith('https://upload.wikimedia.org/wikipedia/commons/') && goodPhoto(each));
  if (page.missing || page.ns !== 0 || !doc?.text || 'disambiguation' in props) return 'no article';
  if (!photo) return 'no good photo';
  const img = photo.width > THUMB ? thumbURL(photo.name, 'commons', THUMB) : photo.source.split('?')[0];
  if (!img) return 'no good photo';
  const description = props['wikibase-shortdesc'] || '';
  if (isMature({title: page.title, description, categories: doc.category})) return 'mature';
  if (unkind(row.hook) && (doc.category || []).includes('Living people')) return 'unkind';
  const found = explain(row.hook, page.title, doc.text, (doc.category || []).some(category => /^Living people$|\b(?:births|deaths)$/.test(category)));
  if (!found) return 'not explained';
  if (GRIM.test(found.text)) return 'grim';
  return {id: 'w' + page.pageid, src: 'wiki', title: page.title, body: found.text, img,
    url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(page.title.replace(/ /g, '_')), ...(description ? {desc: description.slice(0, 160)} : {}), fact: row.hook};
}

async function frontPhotos(names) {
  if (!names.length) return new Map();
  const data = await api({action: 'query', prop: 'imageinfo', iiprop: 'url|size', titles: [...new Set(names)].map(name => 'File:' + name).join('|')});
  const from = new Map((data.query.normalized || []).map(move => [move.from, move.to])), info = new Map(data.query.pages.map(page => [page.title, page.imageinfo?.[0]]));
  return new Map(names.map(name => { const found = info.get(from.get('File:' + name) || 'File:' + name); return [name, found && {source: found.url, width: found.width, height: found.height}]; }));
}
async function factCards(rows) {
  const byTitle = new Map(rows.map(row => [row.title[0].toUpperCase() + row.title.slice(1), row])), cards = new Map(), reasons = {};
  await each([...byTitle.keys()], 20, async titles => {
    const data = await api({action: 'query', redirects: '1', prop: 'cirrusdoc|pageimages|pageprops', piprop: 'name|original', pilicense: 'free', pilimit: '50',
      ppprop: 'disambiguation|wikibase-shortdesc', cdincludes: 'text|category', titles: titles.join('|')});
    if (data.continue) throw Error('An article batch came back incomplete');
    const files = await frontPhotos(titles.map(title => byTitle.get(title).file).filter(Boolean));
    const pages = new Map(data.query.pages.map(page => [page.title, page])), moved = new Map([...(data.query.normalized || []), ...(data.query.redirects || [])].map(move => [move.from, move.to]));
    for (const title of titles) {
      let to = title; for (let i = 0; i < 3 && moved.has(to); i++) to = moved.get(to);
      const card = pages.has(to) ? factCard(byTitle.get(title), pages.get(to), files) : 'no article';
      if (typeof card === 'string') reasons[card] = (reasons[card] || 0) + 1;
      else if (!cards.has(card.id)) cards.set(card.id, card);
    }
  });
  return {cards: [...cards.values()], reasons};
}

export const fileOf = id => Number(id.slice(1)) % FILES;
// An article can lose its photo or the sentences that explained the hook. Many
// at once means something is wrong, so the current cards stay.
export async function writeFacts(cards, dir, picked) {
  if (!cards.length || cards.length < picked * (1 - MAX_LOSS)) throw Error(`Only ${cards.length} of ${picked} facts, keeping the current ones.`);
  const files = Array.from({length: FILES}, () => []);
  for (const card of cards) files[fileOf(card.id)].push(card);
  await fs.mkdir(dir, {recursive: true});
  for (const [i, list] of files.entries()) {
    list.sort((a, b) => a.id.slice(1) - b.id.slice(1));
    await fs.writeFile(path.join(dir, String(i).padStart(2, '0') + '.json'), '[\n' + list.map(card => JSON.stringify(card)).join(',\n') + '\n]\n');
  }
  await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify({files: FILES, facts: cards.length}) + '\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2), option = name => { const at = args.indexOf(name); return at < 0 ? undefined : args[at + 1]; };
  const picks = JSON.parse(await fs.readFile(new URL('fact-picks.json', import.meta.url), 'utf8')), list = option('--candidates');
  let rows = picks;
  if (list) {
    const known = new Set(picks.map(pick => pick.hook)), all = await leaderRows(Number(option('--months')) || Infinity);
    rows = popularHooks(all).filter(row => !known.has(row.hook));
    console.log(`${all.length} hooks, ${rows.length} popular, usable and not picked yet`);
  }
  let {cards, reasons} = await factCards(rows);
  // Wikipedia sometimes sends an article without its text; asking again helps.
  if (!list && cards.length < rows.length) {
    const made = new Set(cards.map(card => card.fact)), again = await factCards(rows.filter(row => !made.has(row.hook)));
    cards.push(...again.cards); reasons = again.reasons;
  }
  console.log(`${cards.length} facts; left out:`, JSON.stringify(reasons));
  if (list) await fs.writeFile(list, JSON.stringify(cards, null, 1) + '\n');
  else {
    const made = new Set(cards.map(card => card.fact)), lost = picks.filter(pick => !made.has(pick.hook));
    if (lost.length) console.log('Picked, but without a card now:', lost.map(pick => pick.title).join(' | '));
    await writeFacts(cards, args[0] || new URL('../public/data/facts/', import.meta.url).pathname, picks.length);
  }
}
