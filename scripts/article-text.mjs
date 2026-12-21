// Where a card's text starts.
//
// The dumps give each page's opening text as the search index sees it. The
// live introductions leave out what isn't the article itself; the index keeps
// it: editors' notices ("Cet article est une ébauche…"), pointers to other
// pages with the same name, infobox captions, a repeated title. Most French
// and many Italian, Korean and Portuguese cards opened with them, and some
// showed nothing else. The page's wikitext, which comes with it, tells where
// the prose begins: this finds the first paragraph there and starts the text
// at the same words. That needs no list of notices, so it works alike in
// every language. When the two can't be matched with confidence, the opening
// text stays whole.

const LETTER = /[\p{L}\p{Nd}]/u, CJK = /[\u3040-\u30ff\u3400-\u9fff]/;
// Direction marks, soft hyphens and joiners: ignored when comparing, kept in the card.
const INVISIBLE = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
const oneLine = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const plain = s => oneLine(String(s ?? '').replace(new RegExp(INVISIBLE, 'g'), ''));
const bareTitle = title => plain(title).replace(/\s*[(（].*$/, '');
const escaped = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Markup that becomes no text, or text this can't know: \uE000<n>\uE001 stands
// for template n, GAP for anything else unknown and BOLD for a bold mark.
const GAP = '\uE000\uE001', BOLD = '\uE002';
const BLOCKS = /<(gallery|timeline|imagemap|score|templatestyles|noinclude|includeonly|indicator|div|center|table|math|chem|syntaxhighlight|hiero)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const FILE_LINK = /^:?[^[\]|\n]{1,40}:[^[\]|]*\.(?:jpe?g|png|gif|svg|webp|tiff?|xcf|og[agv]|webm|mp[34]|wav|flac|midi?|pdf|djvu|stl)\s*(?:\||$)/i;
const ENTITIES = {nbsp: ' ', '#160': ' ', thinsp: ' ', ensp: ' ', emsp: ' ', ndash: '–', mdash: '—', amp: '&', quot: '"', '#39': "'", lt: '<', gt: '>', laquo: '«', raquo: '»', middot: '·', hellip: '…', shy: '', zwj: '', zwnj: '', lrm: '', rlm: ''};
// Introductions are short; this only bounds the work on a page without headings.
const MARKUP_CHARS = 60_000;

// Replaces every outermost open…close pair. An unclosed one drops the rest,
// which leaves the page without a paragraph to match.
function replacePairs(text, open, close, replace) {
  const pair = new RegExp(escaped(open) + '|' + escaped(close), 'g');
  let out = '', depth = 0, from = 0;
  for (let m; (m = pair.exec(text));) {
    if (m[0] === open) { if (!depth++) { out += text.slice(from, m.index); from = pair.lastIndex; } }
    else if (depth && !--depth) { out += replace(text.slice(from, m.index)); from = pair.lastIndex; }
  }
  return depth ? out : out + text.slice(from);
}

// The first paragraph of prose in a page's wikitext:
// - runs: its text between templates, in order;
// - opener: the template right before its first words, null without one;
// - openerWrites: whether that template writes the paragraph's first words
//   ("{{lang|en|Apollo 11}} est une mission") or only stands before them;
// - bold: whether the paragraph names its subject in bold, as most do;
// - bio: Italian Wikipedia's biography template, which writes a whole sentence.
export function firstParagraph(source, name = '') {
  const heading = source.search(/^==/m), templates = [];
  let t = source.slice(0, Math.min(heading < 0 ? Infinity : heading, MARKUP_CHARS)).replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref\b[^>]*\/>/gi, '').replace(/<ref\b[^>]*>[\s\S]*?<\/ref\s*>/gi, '')
    .replace(/<\/?(?:nowiki|onlyinclude)\s*\/?>/gi, '').replace(BLOCKS, GAP);
  t = replacePairs(t, '{|', '|}', () => '\n');
  t = replacePairs(t, '{{', '}}', inner => /^\s*PAGENAME\s*$/i.test(inner) ? name : `\uE000${templates.push(inner) - 1}\uE001`);
  t = replacePairs(t, '[[', ']]', inner => FILE_LINK.test(inner.trim()) ? '' : inner.slice(inner.lastIndexOf('|') + 1).replace(/^:/, ''));
  t = t.replace(/-\{[^{}]*\}-/g, GAP).replace(/\[(?:https?:)?\/\/[^\s\]]+[ \t]*([^\]]*)\]/gi, (m, label) => label || GAP)
    .replace(/'{5}|'{3}/g, BOLD).replace(/''/g, '').replace(/__[^\s_]{3,40}__/g, '')
    .replace(/<br\s*\/?>/gi, ' ').replace(/<\/?[a-z][^>]*>/gi, '').replace(/&(#?\w+);/g, (m, entity) => ENTITIES[entity.toLowerCase()] ?? GAP);
  const bio = templates.find(inner => /^\s*Bio\s*\|/i.test(inner)) ?? null;
  for (const line of t.split('\n')) {
    // Text and template numbers in turn.
    const parts = plain(line).split(/\uE000(\d*)\uE001/), text = parts.filter((_, i) => i % 2 === 0);
    const words = text.join('').replaceAll(BOLD, '').trim();
    // Indented notes, lists and leftover table or template rows aren't prose.
    if (!LETTER.test(words) || /^[:*#;|!=]/.test(words)) continue;
    const first = text.findIndex(s => LETTER.test(s)), number = first ? parts[first * 2 - 1] : '';
    const opener = first ? templates[number] ?? '' : null, before = text.slice(0, first).join('');
    return {
      runs: text.slice(first).map(s => plain(s.replaceAll(BOLD, ''))).filter(s => LETTER.test(s)), opener, bio,
      openerWrites: opener !== null && opener.length < 600 && !/\n\s*\|/.test(opener)
        && (before.split(BOLD).length % 2 === 0 || names(opener, name) || !/^\s*(?:\uE002|["«“„「『《(（]|\p{Lu}|\p{Nd})/u.test(text[first])),
      bold: line.includes(BOLD) || parts.some((part, i) => i % 2 && templates[part]?.includes("'''")),
    };
  }
  return {runs: [], opener: null, openerWrites: false, bold: false, bio};
}
const names = (template, name) => template.split('|').slice(1).some(field => field.includes("'''") || (name && plain(field).toLowerCase().includes(name.toLowerCase().slice(0, 12))));

// How unlikely a paragraph is to start at p: nothing at the start of the text,
// little after a sentence, a lot inside a word.
function interruption(text, p) {
  if (p <= 0) return 0;
  if (/[.!?…:»”"）)\]。！？।؟] ?$/.test(text.slice(Math.max(0, p - 2), p))) return 2;
  return LETTER.test(text[p - 1]) && LETTER.test(text[p]) && !CJK.test(text[p - 1]) ? 400 : 12;
}
// Inside parentheses that open before p: the name again, in another script.
function inParentheses(text, p) {
  let closed = 0;
  for (let i = p - 1; i >= Math.max(0, p - 300); i--) {
    if (/[)）]/.test(text[i])) closed++;
    else if (/[(（]/.test(text[i]) && --closed < 0) return true;
  }
  return false;
}
function* places(text, words) { for (let p = text.indexOf(words), n = 0; p >= 0 && n < 60; p = text.indexOf(words, p + 1), n++) yield p; }

// The place where the paragraph's runs follow each other most closely. An
// infobox or a caption can repeat its first words, but not what comes next.
function findRuns(text, runs) {
  for (let first = 0; first < Math.min(runs.length, 3); first++) {
    const head = runs[first].slice(0, 40).trim();
    let best = null;
    for (const at of places(text, head)) {
      if (text.startsWith(`${head} ${head}`, at)) continue;   // the title, then the paragraph
      let end = at + (text.startsWith(runs[first], at) ? runs[first].length : head.length), found = 0;
      let cost = interruption(text, at) + (inParentheses(text, at) ? 100 : 0);
      for (const run of runs.slice(first + 1, first + 4)) {
        const next = text.indexOf(run.slice(0, 24).trim(), end);
        if (next < 0 || next - end > 600) { cost += 150; continue; }
        cost += next - end; found++;
        end = next + (text.startsWith(run, next) ? run.length : Math.min(run.length, 24));
      }
      if (head.length < 16 && !found) cost += 500;
      if (!best || cost < best.cost) best = {at, cost, first};
    }
    if (best) return best.cost < 900 ? best : null;
  }
  return null;
}

// Italian biographies: {{Bio}} writes "Enzo Maresca (Pontecagnano Faiano, 10
// febbraio 1980) è un allenatore…" from its fields.
function bioStart(text, bio, limit) {
  const field = key => plain((new RegExp(`\\|\\s*${key}\\s*=((?:\\[\\[[^\\]]*\\]\\]|[^|\\n{])*)`).exec(bio) || [])[1])
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/'{2,}/g, '').trim();
  const name = [field('Nome'), field('Cognome')].filter(Boolean);
  let best = -1, near = 200;
  for (const words of name.length ? [name.join(' '), name.reverse().join(' ')] : []) {
    for (const p of places(text, words)) {
      const dates = text.indexOf('(', p + words.length), cost = dates - p - words.length + interruption(text, p);
      if (p <= limit && dates >= 0 && cost < near) { best = p; near = cost; }
    }
    if (best >= 0) break;
  }
  // "Sir Michael John Gambon", "Fedez, pseudonimo di Federico Leonardo Lucia"
  const title = field('Titolo'), alias = field('Pseudonimo');
  for (const words of [title && title + ' ', alias && alias + ', pseudonimo di ']) if (words && best > 0 && text.slice(0, best).endsWith(words)) best -= words.length;
  return best;
}

// Where a template that writes the first words starts: at its bold words, its
// last field when that stands right before the paragraph's text, or the title.
function openerStart(text, opener, name, at) {
  const bold = plain((/'''+([^'|{}[\]]+)/.exec(opener) || [])[1]);
  const before = text.slice(0, at).replace(/[\s"'«»“”„()（）]+$/, '');
  const field = bold ? '' : opener.split('|').slice(1).map(v => plain(v.replace(/[[\]']/g, ' '))).find(v => v.length > 2 && before.endsWith(v));
  if (field) { const p = before.length - field.length; if (interruption(text, p) <= 12 && !inParentheses(text, p)) return p; }
  const lower = text.toLowerCase();
  for (const words of new Set([bold, name, name.split(' ')[0]].map(s => s.toLowerCase()))) {
    if (words.length < 2) continue;
    let p = lower.lastIndexOf(words, at);
    while (p > 0 && (interruption(text, p) > 12 || inParentheses(text, p))) p = lower.lastIndexOf(words, p - 1);
    if (p >= 0 && at - p < 400) return p;
  }
  return -1;
}

// Where the article's own text starts; 0 keeps all of it.
function proseStart(text, {runs, opener, openerWrites, bold, bio}, name) {
  const spot = findRuns(text, runs);
  if (bio) return Math.max(0, bioStart(text, bio, spot ? spot.at : Infinity));
  // A page written by a template alone can still repeat its title first.
  if (!runs.length) return name && text.startsWith(`${name} ${name}`) ? name.length + 1 : 0;
  if (!spot) return 0;
  let start = spot.at;
  const midSentence = p => /^[\p{Ll},;:.)\]、，。；：）]/u.test(text.slice(p, p + 2));
  if (openerWrites || spot.first || (opener !== null && midSentence(start))) {
    start = openerStart(text, opener ?? '', name, start);
    return start < 0 || (/^[^\p{L}]/u.test(text.slice(start)) && midSentence(start)) ? 0 : start;
  }
  // Without bold words, a template on a line of its own may have written the
  // first sentence, which then starts with the title ("1999年は…").
  if (!bold && name.length > 1 && !text.slice(start, start + name.length + 12).includes(name)) {
    let p = text.lastIndexOf(name, start - 1);
    while (p > 0 && (interruption(text, p) > 2 || inParentheses(text, p))) p = text.lastIndexOf(name, p - 1);
    if (p >= 0 && p < start && !/^\s*\p{Lu}/u.test(text.slice(p + name.length)) && /[.!?。！？]/.test(text.slice(p, start))) return p;
  }
  return start;
}

// The text without invisible characters, and where each of its characters is.
function comparable(text) {
  if (!INVISIBLE.test(text)) return {text, at: i => i};
  let out = '';
  const positions = [];
  for (let i = 0; i < text.length; i++) {
    if (INVISIBLE.test(text[i]) || (text[i] === ' ' && (!out || out.endsWith(' ')))) continue;
    out += text[i]; positions.push(i);
  }
  return {text: out, at: i => positions[i]};
}

// Marks that mean nothing on a card: requests for sources and questions in
// brackets ("[citation needed]", "[Quand ?]"), numbered links ("[1]"), sound
// buttons and links to another language's article ("[англ.]", "（英語版）").
const NOTE = [
  '[^[\\]]{0,40}[?？؟]', '\\*', 'update',
  '[^[\\]]{0,30}(?:needed|verification|dead link|unreliable source|self-published source|dubious)[^[\\]]{0,12}',
  '[^[\\]]{0,24}(?:nécessaire|souhaitée|insuffisante|contestée|douteuse)|pas clair|évasif|à vérifier|réf\\. à confirmer|Pas dans la source',
  'cita requerida|aclaración requerida|fuente cuestionable', 'senza fonte|non chiaro|link non funzionante',
  'carece de fontes|necessário esclarecer|desambiguação necessária|ligação inativa|não consta na fonte citada|falta página',
  'potrzebny przypis|brak potwierdzenia w źródle', 'источник не указан[^[\\]]{0,12}|уточнить|прояснить|неавторитетный источник|нет в источнике|вд|[а-яё]{2,6}\\.',
  'דרוש מקור|דרושה הבהרה', 'بحاجة لمصدر|تحديث|غير محدد', 'उद्धरण चाहिए|उद्धरण वांछित|तथ्य वांछित|मृत कड़ियाँ|प्रशस्ति पत्र की जरूरत',
  '要出典[^[\\]]{0,12}|要説明|リンク切れ|出典無効|信頼性要検証|訳語疑問点|読み疑問点|(?:要検証|疑問点) – ノート', '출처 필요|깨진 링크[^[\\]]{0,16}|모호한 표현|미지원 입력',
  '來源請求|来源请求|需要解釋|需要解释|失效連結|失效链接',
].join('|');
const MARKS = new RegExp([
  String.raw`\s*(?:\[\[(?:${NOTE})\s*\]\]|\[(?:${NOTE})\s*\])`,
  // Not the second date in "3 [15] апреля 1894", nor "[60]fullerene".
  String.raw`(?<!(?<!\d)\d{1,2}\s?)\s*(?:\[\[\d{1,3}\]\]|\[\d{1,3}\])(?![a-z\d-])`,
  String.raw`(?<![.!?:»] |^)\s*Écouter(?=[ ,;)])`, String.raw`\s*\((?:escuchar|escutar|uitspraak|inne języki|אנג'|استمع|\s*듣기)\)`, String.raw`(?<=[\]/]),? ascolta(?=[;,)])`,
  String.raw`[\s\u200e\u200f]*(?:האזנה[\u200e\u200f]*)?Ⓘ`, '➤', '（(?!日本)[^（）]{1,12}語版）',
].join('|'), 'gu');
// A guide's coordinates run together ("59.950030.3167"), then its map buttons.
// The middle digits tell them from numbers such as "1.904.569".
const MAP_LINKS = /\s*-?\d{1,3}\.(?:\d{5,}|\d{4,}-\d{1,3})\.\d{2,}|(?:\s*-?\d{1,3}\.[\d.-]+)?(?: Открыть карту(?: Карта Координаты)?| Карта Координаты)/gu;

// A page's introduction as the live feeds show it. prose is false when the
// page has no paragraph of its own before the first heading: only templates,
// so the text is a menu or a notice.
export function articleText({title, opening_text: opening, source_text: source}, guide = false) {
  const text = oneLine(String(opening ?? '').replace(/<[^>]*>/g, ''));
  if (typeof source !== 'string' || !source) return {text, prose: true};
  const name = bareTitle(title), lead = firstParagraph(source, name), index = comparable(text), start = proseStart(index.text, lead, name);
  const body = (start > 0 ? text.slice(index.at(start)) : text).replace(MARKS, '');
  return {
    text: oneLine(guide ? body.replace(MAP_LINKS, '') : body),
    prose: lead.runs.length > 0 || lead.bio !== null || (name !== '' && index.text.startsWith(name)),
  };
}
