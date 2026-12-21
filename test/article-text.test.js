import test from 'node:test';
import assert from 'node:assert/strict';
import {articleText, firstParagraph} from '../scripts/article-text.mjs';

// Shortened from real pages in the weekly dumps: the opening text as the
// search index has it, and the page's own wikitext.
const text = (title, opening_text, source_text, guide) => articleText({title, opening_text, source_text}, guide).text;

test('a card starts at the article, not at the notices and captions above it', () => {
  assert.equal(text('Rajella annandalei',
    'Cet article est une ébauche concernant les poissons. Vous pouvez partager vos connaissances en l’améliorant (comment ?) selon les recommandations du projet zoologie. Rajella annandalei Espèce Rajella annandalei (Weber, 1913) Statut de conservation UICN LC : Préoccupation mineure Rajella annandalei est une espèce de raies de la famille des Rajidae.',
    "{{ébauche|poisson}}\n{{Taxobox début | animal | ''Rajella annandalei''}}\n{{Taxobox | embranchement | Chordata }}\n{{Taxobox fin}}\n\n'''''Rajella annandalei''''' est une [[espèce]] de [[raie (poisson)|raies]] de la famille des [[Rajidae]].\n\n== Description ==\nLongue."),
  'Rajella annandalei est une espèce de raies de la famille des Rajidae.');
  assert.equal(text('Tour Eiffel',
    'Pour les articles homonymes, voir Tour Eiffel (homonymie). Tour Eiffel Le Champ-de-Mars au premier plan, la tour Eiffel au deuxième, puis le palais de Chaillot au troisième plan. Localisation sur la carte de France La tour Eiffel [tuʁɛfɛl] Écouter est une tour autoportante de fer puddlé de 330 m de hauteur.',
    "{{Voir homonymes|Tour Eiffel (homonymie)}}\n{{Infobox Monument\n | nom = Tour Eiffel\n | légende = Le [[Champ-de-Mars (Paris)|Champ-de-Mars]] au premier plan, la tour Eiffel au deuxième.\n}}\n<!-- Merci de lire la page de discussion. -->\nLa '''tour Eiffel''' {{MSAPI|[tuʁɛfɛl]}} est une [[tour autoportante]] de [[fer puddlé]] de {{unité|330|m}} de hauteur."),
  'La tour Eiffel [tuʁɛfɛl] est une tour autoportante de fer puddlé de 330 m de hauteur.');
  assert.equal(text('Boston',
    'Disambiguazione – Per toponimi di identico nome, vedi Boston (disambigua). Boston è la capitale del Massachusetts.',
    "{{QuickbarCity\n| Banner = Boston banner.jpg\n}}\n{{Avviso|Per toponimi di identico nome, vedi [[Boston (disambigua)]].}}\n'''Boston''' è la capitale del [[Massachusetts]].", true),
  'Boston è la capitale del Massachusetts.');
});

test('a title repeated above the text is dropped, also where words have no spaces', () => {
  assert.equal(text('中央区 (東京)', '中央区 同名のその他の場所については「中央区」をご覧ください。 中央区（ちゅうおうく）は東京都区部中央に位置する区です。',
    "{{pagebanner|Chuo banner.jpg|pgname=中央区}}\n{{Other uses|中央区}}\n'''[https://www.chuo-kanko.or.jp/ 中央区]'''（ちゅうおうく）は[[東京都]]区部中央に位置する[[w:ja:特別区|区]]です。", true),
  '中央区（ちゅうおうく）は東京都区部中央に位置する区です。');
  assert.equal(text('Barcelona/Barceloneta', 'Barcelona/Barceloneta Barceloneta é um distrito de Barcelona.', "{{pagebanner|Barceloneta.jpg}}\n'''Barceloneta''' é um distrito de [[Barcelona]].", true), 'Barceloneta é um distrito de Barcelona.');
});

test('a sentence that templates start keeps its first words', () => {
  // Italian biographies: {{Bio}} writes the whole sentence from its fields.
  assert.equal(text('Jim Erickson',
    'Questa voce sull\'argomento scenografi statunitensi è solo un abbozzo. Contribuisci a migliorarla secondo le convenzioni di Wikipedia. Oscar alla migliore scenografia 2013 James Erickson, detto Jim (...), è uno scenografo statunitense.',
    "{{S|scenografi statunitensi}}\n\n{{Bio\n|Nome = James\n|Cognome = Erickson\n|PostCognomeVirgola = detto '''Jim'''\n|Sesso = M\n|Attività = scenografo\n|Nazionalità = statunitense\n}}\n\n== Filmografia ==\n"),
  'James Erickson, detto Jim (...), è uno scenografo statunitense.');
  assert.equal(text('Akira (film)',
    'Akira Una scena del film Titolo originale アキラ Akira Paese di produzione Giappone Akira (アキラ?) è un film d\'animazione del 1988 diretto da Katsuhiro Ōtomo.',
    "{{Film\n|titolo italiano = Akira\n|didascalia = Una scena del film\n}}\n{{nihongo|'''''Akira'''''|アキラ}} è un [[film d'animazione]] del [[1988]] diretto da [[Katsuhiro Ōtomo]]."),
  'Akira (アキラ?) è un film d\'animazione del 1988 diretto da Katsuhiro Ōtomo.');
  // Without bold words, a template of its own line wrote the first sentence.
  assert.equal(text('1999年', '日本ローカルの事柄については「1999年の日本」をご覧ください。 1999年（1999 ねん）は、金曜日から始まる平年。平成11年。 西暦1000年代、1900年代、1990年代最後の年である。',
    '{{Otheruses||日本ローカルの事柄|1999年の日本}}\n{{年代ナビ|1999}}\n{{year-definition|1999}}\n\n西暦[[1000年代]]、[[1900年代]]、[[1990年代]]最後の年である。'),
  '1999年（1999 ねん）は、金曜日から始まる平年。平成11年。 西暦1000年代、1900年代、1990年代最後の年である。');
});

test('the opening text stays whole when the paragraph cannot be placed', () => {
  const opening = 'Something else entirely stands here, as the dump and the page disagree about this article.';
  assert.equal(text('Lake Example', opening, "'''Lake Example''' is a lake in the north."), opening);
  assert.equal(text('Lake Example', opening, '{{Unclosed infobox\n| name = Lake'), opening, 'broken markup');
  assert.equal(text('Lake Example', '<b>Lake</b>  Example\nis a lake.', undefined), 'Lake Example is a lake.', 'no wikitext to compare with');
  assert.equal(text('Lake Example', undefined, ''), '');
});

test('editors’ marks go, and the numbers and brackets of the article stay', () => {
  const same = (title, words, guide) => assert.equal(text(title, words, `'''${words}'''`, guide), words);
  assert.equal(text('Rom', 'Rom is old.[citation needed] It is big [by whom?], as of 2026[update].', "'''Rom''' is old.{{cn}} It is big {{who}}, as of 2026{{update}}."), 'Rom is old. It is big, as of 2026.');
  assert.equal(text('Moody', 'Moody is a company.[1] It rates bonds[[2]] and more [3].', "'''Moody''' is a company.[https://a.example] It rates bonds[[https://b.example]] and more [https://c.example]."), 'Moody is a company. It rates bonds and more.');
  assert.equal(text('Хрущёв', 'Хрущёв (3 [15] апреля 1894, Калиновка[англ.]) — деятель[источник не указан 42 дня].', "'''Хрущёв''' (3 [15] апреля 1894, Калиновка) — деятель."), 'Хрущёв (3 [15] апреля 1894, Калиновка) — деятель.', 'the second date of an old-style birthday is no note');
  assert.equal(text('山田', '山田は、フォルサム（英語版）出身の選手[要出典]。右投右打。日本語版（日本語版）もある。', "'''山田'''は、フォルサム出身の選手。右投右打。"), '山田は、フォルサム出身の選手。右投右打。日本語版（日本語版）もある。');
  for (const guide of [false, true]) {
    same('Polen', 'Polen heeft 38.282.325 inwoners en een oppervlakte van 312.696 km² in 1.904 gemeenten.', guide);
    same('Buckminsterfullerene', 'Buckminsterfullerene, or [60]fullerene, is a molecule; [10]annulene is another.', guide);
    same('Reta', 'Reta aberta no intervalo [0, 1] tem 1.481.346 pontos.', guide);
  }
  // A guide's coordinates and map buttons.
  assert.equal(text('Рыбинск', 'Рыбинск — город на Волге. 58.0477138.83791 Открыть карту Карта Координаты', "'''Рыбинск''' — город на Волге.\n{{Карта|58.04771|38.83791}}", true), 'Рыбинск — город на Волге.');
  assert.equal(text('Чад', 'Чад — страна в Африке. 15.4519.13 Карта Координаты', "'''Чад''' — страна в Африке.", true), 'Чад — страна в Африке.');
  assert.equal(text('Austevoll', 'Austevoll est une île ; le bourg est 60.09475.22521 Storebø.', "'''Austevoll''' est une île ; le bourg est {{marker|lat=60.0947|long=5.22521}} Storebø.", true), 'Austevoll est une île ; le bourg est Storebø.');
  assert.match(text('Города', 'Города по СП 42.13330.2016 делятся на группы.', "'''Города''' по СП 42.13330.2016 делятся на группы."), /42\.13330\.2016/, 'only guides have coordinates in their text');
});

test('joiners and direction marks inside words survive the cut', () => {
  const words = 'श्रीलंका\u200d दक्षिण एशिया का एक द्वीप देश है।';
  assert.equal(text('श्रीलंका', 'यह लेख अधूरा है। श्रीलंका\u200d का ध्वज ' + words, `{{आधार}}\n'''श्रीलंका\u200d''' [[दक्षिण एशिया]] का एक [[द्वीप]] देश है।`), words);
});

test('a page without a paragraph of its own is told apart', () => {
  const list = articleText({title: 'Культурное наследие России/Чувашия/Чебоксары', opening_text: 'Развернуть список регионов Республики: Адыгея • Алтай • Башкортостан • Бурятия', source_text: '{{monument-title|region=ru-cu|district=Чебоксары}}\n{{monument|name=Дом}}\n{{footer}}'}, true);
  assert.equal(list.prose, false);
  assert.equal(articleText({title: 'Burgos', opening_text: 'Artículo sin formato adecuado Este artículo sobre una ciudad necesita ser wikificado.', source_text: '{{pagebanner}}\n{{wikificar|ciudad}}\n\n== Llegar ==\nEn tren.'}, true).prose, false);
  assert.equal(articleText({title: 'Burgos', opening_text: 'Burgos es una ciudad de Castilla y León.', source_text: "'''Burgos''' es una ciudad de [[Castilla y León]]."}, true).prose, true);
  assert.deepEqual(firstParagraph('{{Infobox}}\n* A list\n: An indented note\n| a leftover row\n[[File:A.jpg|thumb|A photo of [[Lake]] X]]\n\n== First ==\nText.').runs, []);
});

test('a long page is read once, without slowing the build', () => {
  const source = '{{Infobox\n| a = {{b|{{c}}}}\n}}\n'.repeat(3000) + "'''Lake''' is a lake.", started = performance.now();
  assert.equal(text('Lake', 'Lake is a lake. '.repeat(60), source).slice(0, 15), 'Lake is a lake.');
  text('Lake', '('.repeat(4000) + ' Lake is a lake.', "'''Lake''' is " + '['.repeat(4000));
  text('Lake', 'Lake '.repeat(400), "'''Lake''' " + "'''".repeat(4000));
  assert.ok(performance.now() - started < 1000, 'malformed pages stay cheap');
});
