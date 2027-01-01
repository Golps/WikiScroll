import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {FILES, MAX_LOSS, factCard, fileOf, popularHooks, writeFacts} from '../scripts/build-facts.mjs';
import {GRIM, explain, goodHook, goodPhoto, hookText, readLeaders, sentences} from '../scripts/fact-text.mjs';

const dir = new URL('../public/data/facts/', import.meta.url).pathname;
const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('hooks are read from the statistics tables as plain text', () => {
  const [row] = readLeaders("{{DYK stats table row|Teleseme|Figure 139.jpg|2024-04-03|21,766|1,812.6|... that hotel guests could use a '''[[teleseme]]''' ''(example pictured)'' to order [[Cocktail|cocktails]]?|b=4,290.0}}\n");
  assert.deepEqual(row, {title: 'teleseme', pictured: true, file: 'Figure 139.jpg', date: '2024-04-03', rate: 1812.6, hook: 'hotel guests could use a teleseme to order cocktails'});
  assert.equal(hookText('... that {{unknown|x}} did it?'), null, 'markup that is not understood drops the hook');
});

test('a hook needs the right length and must not lean on its date, a picture or a grim subject', () => {
  const at = {date: '2024-05-01'};
  assert.ok(goodHook({hook: 'the Costco hot dog and soda combo deal has cost $1.50 since its introduction', ...at}));
  for (const hook of ['too short', 'x'.repeat(200), 'the man pictured here built a bridge out of nothing but old doors', 'a murder in the village led to the building of this very large bridge', 'the bridge; built in 1900, was made of nothing but old wooden doors']) assert.ok(!goodHook({hook, ...at}), hook);
  assert.ok(!goodHook({hook: 'the Costco hot dog and soda combo deal has cost $1.50 since its introduction', date: '2024-04-01'}), 'April Fools hooks mislead');
});

test('sentences do not end at initials and abbreviations', () => {
  assert.deepEqual(sentences('It was S. B. Howes of St. Louis. The U.S. Army left c. 1900. "Oh!" he said.'), ['It was S. B. Howes of St. Louis.', 'The U.S. Army left c. 1900.', '"Oh!" he said.']);
});

test('the explanation is whole sentences of the article, without brackets, references or a dangling start', () => {
  const hook = 'the crew ate the Costello hot dog on a melting glacier in Norway', title = 'Costello hot dog';
  const good = 'The whole crew ate a hot dog on a melting glacier in Norway after their boat had sunk nearby.';
  const text = `It was eaten by the crew on a melting glacier in Norway. ${good} Smith, Ann. "Crew ate hot dog on melting glacier in Norway". Retrieved 3 May 2020. Crew ate hot dog on a melting glacier in Norway for the evening news programme.`;
  assert.equal(explain(hook, title, text).text, good);
  assert.equal(explain(hook, title, text.replace('after their boat', '(all 12 of them) after their boat')).text, good, 'an aside in brackets goes, the sentence stays');
  const pronoun = 'He ate the Costello hot dog with the crew on a melting glacier in Norway after their wooden boat had sunk one stormy winter night.';
  assert.equal(explain(hook, title, pronoun, true).text, pronoun);
  assert.equal(explain(hook, title, pronoun), null, 'a pronoun that cannot mean the article');
  assert.equal(explain(hook, title, 'The Costello hot dog is a food made in several countries by many people.'), null);
});

test('a photo must be a large enough picture', () => {
  assert.ok(goodPhoto({name: 'Bridge_in_snow.jpg', width: 3000, height: 2000}));
  for (const photo of [{name: 'Bridge.svg', width: 3000, height: 2000}, {name: 'Location map.png', width: 3000, height: 2000}, {name: 'a.jpg', width: 300, height: 200}, {name: 'a.jpg', width: 4000, height: 900}]) assert.ok(!goodPhoto(photo), JSON.stringify(photo));
});

test('only free photos and everyday articles become cards', () => {
  const text = 'The whole crew ate a hot dog on a melting glacier in Norway after their boat had sunk nearby.';
  const row = {hook: 'the crew ate the Costello hot dog on a melting glacier in Norway'};
  const page = {pageid: 7, ns: 0, title: 'Costello hot dog', pageimage: 'Dog.jpg', original: {source: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Dog.jpg?utm=1', width: 800, height: 600}, pageprops: {}, cirrusdoc: [{source: {text, category: []}}]};
  const card = factCard(row, page);
  assert.equal(card.id, 'w7'); assert.equal(card.body, text); assert.equal(card.img, 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Dog.jpg');
  assert.match(factCard(row, {...page, original: {...page.original, width: 3000, height: 2000}}).img, /\/thumb\/.*\/960px-Dog\.jpg$/);
  assert.equal(factCard(row, {...page, original: undefined}), 'no good photo');
  assert.match(factCard({...row, file: 'Front.jpg'}, {...page, original: undefined}, new Map([['Front.jpg', {source: 'https://upload.wikimedia.org/wikipedia/commons/c/cd/Front.jpg', width: 800, height: 600}]])).img, /Front\.jpg$/);
  assert.equal(factCard(row, {...page, original: {...page.original, source: 'https://upload.wikimedia.org/wikipedia/en/a/ab/Dog.jpg'}}), 'no good photo');
  assert.equal(factCard(row, {...page, cirrusdoc: [{source: {text, category: ['Pornography']}}]}), 'mature');
});

test('hooks with a picture slot are ranked apart from the others', () => {
  const rows = [...Array(10)].flatMap((_, i) => [true, false].map(pictured => ({title: `T${i}${pictured}`, pictured, date: '2024-05-01', rate: (pictured ? 1000 : 10) + i, hook: 'the hot dog and soda combo deal has cost the same since its introduction'})));
  const kept = popularHooks(rows, .2);
  assert.equal(kept.length, 4); assert.equal(kept.filter(row => row.pictured).length, 2);
});

test('a much smaller collection never replaces the current one', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'facts-')), cards = [...Array(100)].map((_, i) => ({id: 'w' + i}));
  await writeFacts(cards, out, 100);
  await assert.rejects(writeFacts(cards.slice(0, 60), out, 100), /keeping the current/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, '01.json'))).length, 2);
  fs.rmSync(out, {recursive: true});
});

test('every shipped card was picked, and has a photo, a hook and a description that fit', () => {
  const ids = new Set(), picks = JSON.parse(fs.readFileSync(new URL('../scripts/fact-picks.json', import.meta.url))), picked = new Set(picks.map(pick => pick.hook));
  assert.equal(picked.size, picks.length);
  for (let i = 0; i < FILES; i++) for (const card of JSON.parse(fs.readFileSync(path.join(dir, String(i).padStart(2, '0') + '.json')))) {
    assert.match(card.img, /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\//);
    assert.ok(picked.has(card.fact), 'only facts somebody chose: ' + card.fact);
    assert.match(card.url, /^https:\/\/en\.wikipedia\.org\/wiki\//);
    assert.ok(card.fact.length >= 40 && card.fact.length <= 125, card.fact);
    assert.ok(card.body.length >= 70 && card.fact.length + card.body.length <= 280, card.body);
    assert.doesNotMatch(card.fact + card.body, /[[\](){}…]|\.\.\./);
    assert.ok(goodHook({hook: card.fact, date: '2024-05-01'}), card.fact); assert.doesNotMatch(card.body, GRIM);
    assert.match(card.body, /[.!?]["”’']?$/);
    assert.equal(fileOf(card.id), i); assert.ok(!ids.has(card.id)); ids.add(card.id);
  }
  assert.ok(ids.size >= picks.length * (1 - MAX_LOSS), String(ids.size));
});

// The reader's own code, run on its own.
function mixer({language = 'en', topics = 0, help = false, on = true, mode = 'wiki', random = Math.random, today = {}} = {}) {
  const source = app.slice(app.indexOf('const FACT_FILES'), app.indexOf('// The light on the card comes')).replace(/^async function prepareFact[\s\S]*?^}/m, 'function prepareFact() { readyFact ||= {id: "f" + ++made, fact: "x"}; }');
  return new Function('mixFacts', 'curLang', 'curMode', 'curTopics', 'helpOnly', 'feedSeen', 'wasRead', 'liked', 'savedKey', 'todayInfo', 'Math',
    `let made = 0; ${source}; return withFacts;`)(on, language, mode, {size: topics}, () => help, new Set(), () => false, new Set(), a => a.id, {matches: today}, Object.assign(Object.create(Math), {floor: Math.floor, random}));
}
const feed = (withFacts, cards = 20000, size = 8) => { const out = []; for (let i = 0; i < cards; i += size) out.push(...withFacts(Array.from({length: size}, (_, j) => ({id: 'w' + (i + j)})))); return out; };

test('facts are spread out at random and never come close together', () => {
  for (const size of [1, 3, 8]) {
    const places = feed(mixer(), 20000, size).flatMap((a, i) => a.fact ? [i] : []), gaps = places.slice(1).map((at, i) => at - places[i]);
    assert.ok(places[0] >= 2 && Math.min(...gaps) >= 8, `closest ${Math.min(...gaps)}`);
    assert.ok(Math.max(...gaps) <= 30 && new Set(gaps).size >= 8);
    const mean = gaps.reduce((a, b) => a + b) / gaps.length;
    assert.ok(mean > 11 && mean < 14.5, `mean ${mean}`);
  }
});

test('facts stay out of other languages, topics, Help Wikipedia, Wikivoyage and a switched-off setting', () => {
  for (const state of [{language: 'de'}, {topics: 1}, {help: true}, {on: false}, {mode: 'how'}]) assert.equal(feed(mixer(state), 400).filter(a => a.fact).length, 0, JSON.stringify(state));
});

test('a fact never stands right before an On this day card', () => {
  const today = Object.fromEntries(Array.from({length: 4000}, (_, i) => i).filter(i => i % 3 === 0).map(i => ['w' + i, {}])), out = feed(mixer({today}), 4000);
  assert.ok(out.some(a => a.fact));
  out.forEach((a, i) => { if (a.fact) assert.ok(!today[out[i + 1].id]); });
});

test('the app and the builder agree on the number of files, and facts stay out of the shuffled reserve', () => {
  assert.equal(Number(app.match(/FACT_FILES = (\d+)/)[1]), FILES);
  assert.match(app, /filter\(a=>!a\.outage&&!a\.sharedOpening&&!a\.fact\)/);
});
