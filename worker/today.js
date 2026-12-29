import {expireJobs,WORK_TIMEOUT_MS} from './runtime.js';
// "On this day" Easter egg. Wikipedia's own daily feed names the articles
// behind today's anniversaries; cards are matched by exact page ID, never by
// guessing dates from article text. Only each entry's first linked page (its
// subject: the person born, the event, the holiday) counts, so a country or
// city merely mentioned in an event is never labelled.
const KINDS = {selected: 'event', events: 'event', births: 'born', deaths: 'died', holidays: 'holiday'};
const FEED_TTL = 6 * 3600, RETRY_TTL = 120;
const BAD_TITLE = /^(list of|index of|wikipedia:|template:|category:|portal:|file:|help:|special:)/i;
const strip = s => String(s ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const pending = new Map();
export const MONTH_DAY = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

// Card photos are 960px: Wikimedia serves thumbnails only in standard widths
// (250, 330, 500, 960, 1280...; 800px now fails on both hosts). The feed's own
// thumbnails come from both upload. and thumb.wikimedia.org, with a query
// string and, for SVG renders, a "langxx-" prefix.
export const IMAGE_HOST = /^https:\/\/(?:upload|thumb)\.wikimedia\.org\//;
export function cardImage(p) {
  const thumb = p.thumbnail?.source, original = p.originalimage;
  if (!thumb || !IMAGE_HOST.test(thumb)) return '';
  if (original?.source && IMAGE_HOST.test(original.source) && original.width <= 960 && !/\.svg(?:\?|$)/i.test(original.source)) return original.source;
  return thumb.replace(/\/((?:lang[a-z-]+-)?)\d+px-([^/?]+)(\?[^/]*)?$/, '/$1960px-$2$3');
}

const SEED_LIMIT = 120;
// Keep Wikimedia's explanation separate from the article introduction. A
// missing explanation leaves the original kind/year badge intact.
function explanation(value) {
  if (typeof value !== 'string' || /<(?:script|style)\b/i.test(value)) return '';
  const text = strip(value.replace(/<\/?(?:br|p|div)\b[^>]*>/gi, ' '));
  if (/[<>]/.test(text)) return '';
  const chars = Array.from(text);
  return chars.length <= 240 ? text : chars.slice(0, 239).join('').trimEnd() + '…';
}

function subject(entry) {
  const p = entry?.pages?.[0];
  return Number.isSafeInteger(p?.pageid) && p.pageid > 0 && (p.namespace?.id ?? 0) === 0 && p.type !== 'disambiguation' ? p : null;
}

export function parseToday(feed, lang, random = Math.random) {
  const matches = {}, seeds = [];
  // A selected event can repeat a death. Keep the first explanation, but
  // exclude that exact subject and year before sampling surprise cards.
  const deaths = new Set();
  for (const entry of Array.isArray(feed?.deaths) ? feed.deaths : []) {
    const p = subject(entry);
    if (p && Number.isInteger(entry.year)) deaths.add(p.pageid + ':' + entry.year);
  }
  let eligible = 0;
  for (const [group, kind] of Object.entries(KINDS)) {
    for (const entry of Array.isArray(feed?.[group]) ? feed[group] : []) {
      const p = subject(entry);
      if (!p) continue;
      const id = 'w' + p.pageid;
      const year = Number.isInteger(entry.year) ? entry.year : null;
      // A page listed twice (e.g. selected and events) keeps its first reading.
      if (matches[id]) continue;
      matches[id] = year === null || kind === 'holiday' ? {k: kind} : {k: kind, y: year};
      const text = explanation(entry.text);
      if (text) matches[id].text = text;
      if (kind === 'event' && deaths.has(p.pageid + ':' + year)) continue;
      const title = strip(p.titles?.normalized || p.title?.replace(/_/g, ' '));
      const body = strip(p.extract), img = cardImage(p), url = p.content_urls?.desktop?.page;
      // Surprise appearances: births, events and holidays with a photo and a
      // real introduction. Deaths are labelled when they occur naturally only.
      if (kind !== 'died' && title && !BAD_TITLE.test(title) && body.length >= 80 && img && /^https:\/\//.test(url || '')) {
        // Reservoir sampling gives every eligible page the same chance,
        // including births and holidays at the end of a long list.
        eligible++;
        const slot = eligible <= SEED_LIMIT ? eligible - 1 : Math.floor(random() * eligible);
        if (slot < SEED_LIMIT) seeds[slot] = {id, src: 'wiki', title, body, img, url, ...(p.description ? {desc: strip(p.description).slice(0, 160)} : {})};
      }
    }
  }
  return {lang, matches, seeds};
}

export async function todayResponse(url, ctx, {langs, permit, limited, env, feed, work}) {
  const lang = url.searchParams.get('lang') || 'en', md = url.searchParams.get('md') || '';
  if (!langs.has(lang) || !MONTH_DAY.test(md)) return Response.json({error: 'Invalid date or language'}, {status: 400, headers: {'Cache-Control': 'no-store'}});
  const headers = ttl => ({'Cache-Control': `public, max-age=${Math.min(ttl, 3600)}`});
  // A failed or timed-out feed is a temporary error, never an empty day: the
  // browser keeps retrying, and browsers never cache the failure.
  const unavailable = () => Response.json({error: 'On this day is temporarily unavailable.'}, {status: 503, headers: {'Cache-Control': 'no-store', 'Retry-After': String(RETRY_TTL)}});
  expireJobs(pending);
  const key = new Request(`https://wikiscroll.com/__today/v5/${lang}/${md}`), cache = work ? work.cache : globalThis.caches?.default;
  try {
    const hit = await cache?.match(key);
    if (hit) { const stored = await hit.json(); return stored?.failed ? unavailable() : Response.json(stored, {headers: {...headers(3600), 'X-Cache': 'HIT'}}); }
  } catch {}
  if (!pending.has(key.url)) {
    const job = (async () => {
      if (!await permit(env, 'WORK_LIMIT', 'today')) return null;
      const [month, day] = md.split('-');
      const data = await feed(`https://${lang}.wikipedia.org/api/rest_v1/feed/onthisday/all/${month}/${day}`);
      // Editions without the feed answer {} and are cached like any day. A
      // failed or timed-out request leaves a short marker at the edge, so
      // Wikimedia is asked again after two minutes, not on every request.
      if (!data) {
        await cache?.put(key, Response.json({failed: true}, {headers: {'Cache-Control': `public, max-age=${RETRY_TTL}`}})).catch(() => {});
        return {failed: true};
      }
      const body = parseToday(data, lang);
      await cache?.put(key, Response.json(body, {headers: {'Cache-Control': `public, max-age=${FEED_TTL}`}})).catch(() => {});
      return {body, ttl: FEED_TTL};
    })().finally(() => {if(pending.get(key.url)===job)pending.delete(key.url);});
    job.deadline=Date.now()+(work?.timeLeft()??WORK_TIMEOUT_MS);pending.set(key.url,job);
  }
  const result = await pending.get(key.url);
  if (!result) return limited();
  if (result.failed) return unavailable();
  return Response.json(result.body, {headers: headers(result.ttl)});
}
