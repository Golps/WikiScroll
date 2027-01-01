// Did you know cards: which hooks qualify, and which sentences explain them.
//
// Wikipedia's editors write the hooks and its statistics pages record how many
// readers opened each one. A hook becomes a card only when its own article has
// whole sentences that explain it; nothing is cut inside a sentence or reworded.

const STOP = new Set('a an the and or but nor of on in to for from by with at as is are was were be been being it its he she his her him they their them this that these those there here who whom whose which what when where while after before during until since than then so such not no only also once more most some any all both each other another own same very can could may might must shall should will would do does did done has have had having into onto over under about between through against despite even just still yet because if though although up down out off one two first'.split(' '));
const stem = word => word.length < 4 ? word : word.replace(/(?:'s|’s)$/, '').replace(/ies$/, 'y').replace(/(?:ing|edly|ed|ly|es|s|er|ers|or|ion|ions|e)$/, '').replace(/([b-df-hj-np-tv-z])\1$/, '$1');
const NUMBERS = new Map('two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ').map((word, i) => [word, String(i + 2)]));
export const contentWords = text => (String(text).normalize('NFKC').toLowerCase().match(/\d[\d,.]*\d|\d|[\p{L}][\p{L}\p{M}'’]*/gu) || [])
  .map(word => word.replace(/['’]s?$/, '').replace(/,/g, '')).map(word => NUMBERS.get(word) || word).filter(word => word && !STOP.has(word)).map(stem);

// Rows of "Monthly DYK pageview leaders": {title, pictured, date, rate, hook}.
export function readLeaders(wikitext) {
  const rows = [];
  for (const [, body] of String(wikitext).matchAll(/\{\{DYK ?stats table row([\s\S]*?)(?=\n\{\{DYK|\n\}\}|\n==|$)/gi)) {
    const row = body.match(/^\s*\|([^|]*)\|([^|]*)\|\s*(\d{4}-\d\d-\d\d)[^|]*\|[^|]*\|\s*([\d,.]+)\s*\|([\s\S]*)$/);
    if (!row) continue;
    const hook = hookText(row[5]), article = row[5].match(/'''[^']*?\[\[([^\]|#]+)/);
    if (hook) rows.push({title: (article?.[1] || row[1]).trim().replace(/_/g, ' '), pictured: !!row[2].trim(), file: row[2].trim().replace(/^(?:File|Image):/i, ''), date: row[3], rate: Number(row[4].replace(/,/g, '')), hook});
  }
  return rows;
}

// Conversions, dates and names in brackets go; the sentence around them stays
// as it was written.
export const withoutAsides = text => text.replace(/\s*\([^()]*\)/g, '').replace(/ ([,.;])/g, '$1');

// The hook as plain text, without "... that" and its question mark, or null
// when markup this doesn't know is left in it.
export function hookText(source) {
  let text = String(source).replace(/<ref[\s\S]*?(?:<\/ref>|\/>)/gi, '').replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\|\s*b\s*=[\d,.\s]*(?=\}\}\s*$)/i, '').replace(/\}\}\s*$/, '')
    .replace(/\{\{\s*(?:nbsp|spaces|snd|spnd)\s*\}\}/gi, ' ').replace(/\{\{\s*(?:'|apostrophe)\s*\}\}/gi, '’').replace(/\{\{\s*'s\s*\}\}/gi, '’s').replace(/\{\{\s*-\s*\}\}/g, '')
    .replace(/\{\{\s*shy\s*\|([^{}]*)\}\}/gi, (_, parts) => parts.replace(/\|/g, ''))
    .replace(/\{\{\s*(?:nowrap|nobr|lang\|[a-z-]+|em|small|abbr)\s*\|([^{}|]*)(?:\|[^{}]*)?\}\}/gi, '$1')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/''+/g, '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&ndash;/g, '–').replace(/&mdash;/g, '—').replace(/&amp;/g, '&').replace(/&shy;|\u00ad/g, '')
    .replace(/\s*\([^()]*\b(?:pictured|shown|depicted|illustrated|audio|video|featured|example|impression|pictures?|photo(?:graph)?)\b[^()]*\)/gi, '');
  text = withoutAsides(text).replace(/\s+/g, ' ').trim().replace(/^(?:\.\.\.|…)\s*/, '').replace(/^that\b\s*,?\s*/i, '').replace(/\s*\?\s*$/, '').trim();
  return text && !/[{}[\]|<>]|&\w+;/.test(text) ? text : null;
}

// Hooks that lean on the day they ran, on a picture, or on a shocking subject.
const DATED = /\b(?:today|tomorrow|yesterday|tonight|this (?:week|month|year|season)|(?:last|next) (?:week|month|year)|currently|recently|upcoming|forthcoming|newly|as of|so far|to date|pictured)\b/i;
export const GRIM = /\b(?:rap(?:e|ed|es|ist)|suicid\w*|molest\w*|paedophil\w*|pedophil\w*|genocid\w*|holocaust|lynch\w*|massacr\w*|tortur\w*|incest\w*|necrophil\w*|terroris\w*|nazis?|hitler|behead\w*|decapitat\w*|mutilat\w*|sexual\w*|sex|penis\w*|vagina\w*|vulva\w*|testic\w*|genital\w*|erotic\w*|porn\w*|nude\w*|naked|topless|masturbat\w*|orgasm\w*|prostitut\w*|brothels?|dildo\w*|condoms?|fuck\w*|shit\w*|cunt\w*|nigg\w*|faggot\w*|slurs?|stillb\w*|miscarr\w*|abortion\w*|child abuse|kidnapp\w*|anus|anal|feces|faeces|semen|corpses?|cannibal\w*|stabb\w*|strangl\w*|murder\w*|slaughter\w*|kill(?:ed|ing|s)?|shot (?:himself|herself|dead)|shootings?|execut(?:ed|ions?)|concentration camps?|ghettos?|slaves?|slavery|enslaved|bomb(?:ed|ings?)|brutality|abduct\w*|drown\w*|slut|bitch|islamophobia|gaza|hamas|mourning|people for £|hanged|died (?:after|attempting|from|while))\b/i;
export const HOOK_CHARS = [40, 125];
export function goodHook({hook, date}) {
  // April Fools' hooks mislead on purpose.
  return hook.length >= HOOK_CHARS[0] && hook.length <= HOOK_CHARS[1] && !date.endsWith('-04-01') && !DATED.test(hook) && !GRIM.test(hook) && !/[;:()]|\.\.\.|…/.test(hook);
}

// Wikipedia may report these about living people; a feed card shouldn't repeat them.
export const unkind = hook => /\b(?:arrest\w*|convict\w*|accus\w*|charged|guilty|prison\w*|jail\w*|fraud\w*|affairs?|divorc\w*|scandal\w*|alleg\w*|drugs?|drunk\w*|addict\w*|sued|lawsuit|cancer|died|killed|assault\w*|fired|worst)\b/i.test(hook);

// A period after one of these doesn't end a sentence.
const ABBREVIATION = /(?:^|[\s("“'‘[])(?:[A-Z]|[A-Z](?:\.[A-Z])+|Mr|Mrs|Ms|Dr|Prof|St|Ste|Sr|Jr|Lt|Col|Gen|Capt|Sgt|Maj|Cmdr|Adm|Rev|Hon|Gov|Sen|Rep|Pres|Mt|Ft|No|Nos|Vol|vol|pp?|vs|v|c|ca|cf|approx|est|fl|b|d|e\.g|i\.e|etc|al|Inc|Co|Corp|Ltd|Bros|Ave|Blvd|Rd|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|op|ed|eds|trans|sq|in|ft|lb|oz|mi|km|U\.S|U\.K|D\.C|Ph\.D|a\.m|p\.m)\.$/;
export function sentences(text) {
  const out = [];
  let from = 0;
  for (const match of String(text).matchAll(/[.!?]["”’')\]]*(?=\s+["“‘'(]?[\p{Lu}\p{Nd}])/gu)) {
    const end = match.index + match[0].length;
    if (match[0][0] === '.' && ABBREVIATION.test(text.slice(from, match.index + 1))) continue;
    out.push(text.slice(from, end).trim()); from = end;
  }
  const rest = text.slice(from).trim();
  if (/[.!?]["”’')\]]*$/.test(rest)) out.push(rest);
  return out;
}

// A sentence that can't open a passage, because it points back at the one before.
// "He", "she" and "it" can when they mean the article, whose name stands right
// above: see `about` in explain().
const LEANS = /^["“(]?(?:They|Their|This|These|Those|That|Such|However|Also|Another|Other|Others|Later|Meanwhile|Instead|Additionally|Furthermore|Moreover|Nevertheless|Nonetheless|Therefore|Thus|Hence|Consequently|Similarly|Likewise|Conversely|Then|Afterwards?|Subsequently|Finally|Eventually|Here|There,|But|And|Or|So|Yet|Both|Neither|Either|Again|Still|Despite this|As a result|In (?:addition|contrast|response|turn|this|that|these|particular)|For (?:example|instance|this)|At (?:this|that)|On the other hand|After (?:this|that)|Because of (?:this|that)|Due to (?:this|that)|The (?:former|latter|other|second|third|same|two|three|pair|following|above))\b/;
// Leftovers of tables, captions, formulas and templates, the titles in a list
// of references, and anything in brackets.
const BROKEN = /[()]|^["“][^"”]+["”]\.?$|\bdoi\b|\bISSN\b|\bpp?\. ?\d|\[|\]|\{|\}|\||…|\.\.\.|\s[,;.](?:\s|$)|\bISBN\b|https?:|\bdisplaystyle\b|\^|[•→]|\b(?:Retrieved|Archived from|See also|Main article)\b/;
const count = (text, chars) => [...text].filter(c => chars.includes(c)).length;
const whole = sentence => !BROKEN.test(sentence) && sentence.split(' ').length > 4 && !/^\p{Lu}[\p{L}'’-]+, \p{Lu}[\p{L}.]*\.? /u.test(sentence) && /^["“‘'(]?[\p{Lu}\p{Nd}]/u.test(sentence)
  && count(sentence, '“') === count(sentence, '”') && count(sentence, '"') % 2 === 0;

export const PASSAGE_CHARS = [70, 240];
// A phone shows about this much of hook and explanation together.
export const CARD_CHARS = 280;
// The one to three whole sentences in a row that explain the hook best, or
// null when none does well enough.
export function explain(hook, title, text, person = false) {
  const about = person ? /^(?:He|She|His|Her)\b/ : /^Its?\b/, other = person ? /^Its?\b/ : /^(?:He|She|His|Her)\b/;
  // The reference list follows the article; its first dated link gives it away.
  const all = sentences(withoutAsides(String(text).replace(/\u00ad/g, '').replace(/\s+/g, ' '))), refs = all.findIndex(s => /^(?:Retrieved|Archived from the original|Accessed)\b|\bISBN\b|\bdoi:/.test(s));
  const list = refs < 0 ? all : all.slice(0, refs), bags = list.map(s => new Set(contentWords(s)));
  const wanted = [...new Set(contentWords(hook))], name = new Set(contentWords(title));
  if (wanted.filter(word => !name.has(word)).length < 3) return null;
  const weight = new Map(wanted.map(word => [word, (Math.log(1 + list.length / (1 + bags.filter(bag => bag.has(word)).length)) + .2) * (name.has(word) ? .15 : 1)]));
  const total = [...weight.values()].reduce((a, b) => a + b, 0), numbers = wanted.filter(word => /^\d/.test(word));
  let best = null;
  for (let i = 0; i < list.length; i++) {
    if (!whole(list[i]) || LEANS.test(list[i]) || other.test(list[i])) continue;
    // Less certain of its subject, so it has to say more of the hook.
    const least = about.test(list[i]) ? .75 : .65;
    for (let n = 1; n <= 3 && i + n <= list.length; n++) {
      if (n > 1 && !whole(list[i + n - 1])) break;
      const passage = list.slice(i, i + n).join(' ');
      if (passage.length > Math.min(PASSAGE_CHARS[1], CARD_CHARS - hook.length)) break;
      if (passage.length < PASSAGE_CHARS[0]) continue;
      const bag = new Set(bags.slice(i, i + n).flatMap(s => [...s]));
      if (numbers.some(word => !bag.has(word))) continue;
      const covered = wanted.reduce((sum, word) => sum + (bag.has(word) ? weight.get(word) : 0), 0) / total;
      const adds = [...bag].filter(word => !weight.has(word) && !name.has(word)).length;
      // Something to learn beyond the hook, but no long detour.
      const score = covered + Math.min(adds, 8) * .006 - n * .02;
      if (covered >= least && adds >= 4 && (!best || score > best.score)) best = {text: passage, covered, score};
    }
  }
  return best;
}

// A photo that fills a card: no drawings of data, no emblems, no slivers.
export function goodPhoto({name = '', width = 0, height = 0} = {}) {
  return /\.(?:jpe?g|png|webp)$/i.test(name) && width >= 500 && height >= 330 && width / height <= 2.5 && height / width <= 2
    && !/(?:^|[\s_(-])(?:logo|logotype|map|maps|locator|location|flag|coat[ _]of[ _]arms|emblem|seal|icon|diagram|chart|graph|plan|signature|wordmark|title[ _]card|screenshot|scan|page|text|sheet|ballot|blank|placeholder)(?:[\s_).-]|$)/i.test(name);
}
