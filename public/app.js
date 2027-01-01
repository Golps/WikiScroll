const atlasIcon = {"bookmark": "<svg class=\"atlas-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M6 3h12v18l-6-4-6 4z\"/></svg>", "share": "<svg class=\"atlas-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 16V3m-5 5 5-5 5 5M5 13v7h14v-7\"/></svg>", "arrow": "<svg class=\"atlas-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 12h14m-6-6 6 6-6 6\"/></svg>", "branch": "<svg class=\"atlas-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"6\" cy=\"5\" r=\"2\"/><circle cx=\"18\" cy=\"6\" r=\"2\"/><circle cx=\"6\" cy=\"19\" r=\"2\"/><path d=\"M6 7v10m0-4h5a7 7 0 0 0 7-5\"/></svg>", "globe": "<svg class=\"atlas-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><ellipse cx=\"12\" cy=\"12\" rx=\"4\" ry=\"9\"/><path d=\"M3 12h18\"/></svg>", "grid": "<svg class=\"atlas-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"3\" y=\"3\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"14\" y=\"3\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"14\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/></svg>", "settings": "<svg class=\"atlas-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 6h6m4 0h8M3 12h12m4 0h2M3 18h2m4 0h12\"/><circle cx=\"11\" cy=\"6\" r=\"2\"/><circle cx=\"17\" cy=\"12\" r=\"2\"/><circle cx=\"7\" cy=\"18\" r=\"2\"/></svg>", "eye": "<svg class=\"atlas-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/></svg>"};
// Icons reference one same-origin SVG sheet, cached with the offline shell.
function uiIcon(name) {
  const key = /^[a-z-]+$/.test(name) ? name : 'discovery';
  return `<svg class="ws-icon" data-ui-icon="${key}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="/images/ui-icons.svg?v=6#${key}"></use></svg>`;
}
'use strict';

// ── CONSTANTS ──────────────────────────────────────────────────────────────
const LANGS = [
  {c:'en',n:'English'},{c:'es',n:'Español'},
  {c:'fr',n:'Français'},{c:'de',n:'Deutsch'},
  {c:'it',n:'Italiano'},{c:'pt',n:'Português'},
  {c:'ru',n:'Русский'},{c:'ja',n:'日本語'},
  {c:'zh',n:'中文'},{c:'ar',n:'العربية'},
  {c:'hi',n:'हिन्दी'},{c:'ko',n:'한국어'},
  {c:'he',n:'עברית'},{c:'nl',n:'Nederlands'},{c:'pl',n:'Polski'},
];

const TOPICS = [
  {id:'space',label:'Space'},
  {id:'architecture',label:'Architecture'},
  {id:'music',label:'Music'},
  {id:'biology',label:'Biology'},
  {id:'food',label:'Food'},
  {id:'science',label:'Science'},
  {id:'history',label:'History'},
  {id:'geo',label:'Geography'},
  {id:'arts',label:'Arts'},
  {id:'tech',label:'Technology'},
  {id:'people',label:'People'},
  {id:'sports',label:'Sports'},
];

const TOPIC_MAP     = Object.fromEntries(TOPICS.map(t => [t.id, t]));
// Wikivoyage editions large enough for a feed (Arabic and Korean have none,
// Hindi about 200 guides). Matches VOYAGE_LANGS in worker/index.js.
const VOYAGE_LANGS  = new Set(['en','es','fr','de','it','pt','ru','ja','zh','he','nl','pl']);
const VOYAGE_NOTE   = "Wikivoyage isn't available in this language, so travel guides are shown in English.";
// Help Wikipedia: Wikipedia editions with reliable maintenance categories
// (identical to HELP_LANGS in worker/needs.js). Labels follow NEED_ORDER.
const HELP_LANGS    = new Set(['en','de','fr','es']);
const NEED_LABELS   = {sources:'Needs citations', citations:'Needs citations', unsourced:'Needs citations', copyedit:'Needs copy editing',clarify:'Needs clarification',images:'Photo requested',outdated:'Needs updating', incomplete:'Needs more detail', stub:'Short article'};
function helpAvailable(lang = curLang) { return HELP_LANGS.has(lang); }
// Help Wikipedia: 'off', 'tags' (label cards), or 'only' (feed of articles that need work).
const HELP_MODES = ['off', 'tags', 'only'];
function helpOnly() { return helpMode === 'only' && helpAvailable(); }
function voyageLang(lang = curLang) { return VOYAGE_LANGS.has(lang) ? lang : 'en'; }
const BAD_TITLE_RE  = /^(list of|lists of|timeline|history of|geography of|demographics|economy of|culture of|politics of|education in|deaths in|events of|index of|outline of|glossary|bibliography|filmography|discography|category:|talk:|wikipedia:)/i;


// The server's category groups and language support are embedded by Astro.
const HELP_TYPE_CONFIG = JSON.parse(document.querySelector('[data-help-config]').dataset.helpConfig);
const HELP_TYPE_IDS = Object.keys(HELP_TYPE_CONFIG);
function availableHelpTypeIds() { return HELP_TYPE_IDS.filter(id => HELP_TYPE_CONFIG[id].langs.includes(curLang)); }
function activeHelpTypes() {
  const available = availableHelpTypeIds(), selected = available.filter(id => helpTypes.includes(id));
  // Keep the remembered selection when visiting an edition that cannot offer it.
  return selected.length ? selected : available;
}
function selectedHelpNeedKeys() { return activeHelpTypes().flatMap(id => HELP_TYPE_CONFIG[id].needs); }
function helpTypeQuery() { const selected = activeHelpTypes(); return selected.length === availableHelpTypeIds().length ? '' : selected.join(','); }
function matchesHelpTypes(article) { return Array.isArray(article.needs) && article.needs.some(need => selectedHelpNeedKeys().includes(need)); }


// ── STATE ──────────────────────────────────────────────────────────────────
let curMode = 'wiki', curLang = 'en';
let curTopics = new Set();
// Trip styles, as tagged in the card library (scripts/trip-styles.mjs). Styles
// saved before the October 2026 revamp map to their closest new style, as in
// worker/travel.js travelStyle.
const TRIP_STYLES=['city','town','island','beach','mountain','park','hiking','diving','heritage'],TRIP_STYLES_VERSION=2;
const TRIP_STYLE_RENAMED={nature:'park',coast:'beach',culture:'heritage'};
const tripStyle=style=>TRIP_STYLES.includes(style)?style:Object.hasOwn(TRIP_STYLE_RENAMED,String(style))?TRIP_STYLE_RENAMED[style]:'';
let travelFilters = lsGet('ws_travel_filters') || {place:'',style:''};
travelFilters={place:String(travelFilters.place||''),style:tripStyle(travelFilters.style)};
let travelOffset=0, travelExhausted=false, travelInvalid=false, travelSuggestion='', travelContinuing=false, travelRetries=0;
let ambientEnabled = true;
let readingTextSize = 'standard', dimImages = false;
const READING_TEXT_SIZES = ['standard', 'large', 'larger'];
let swipeEnabled = true, kbBarEnabled = true, helpMode = 'off', showMature = false, showImageless = false, mixFacts = true;
let helpTypes = [...HELP_TYPE_IDS];
let lightMode = false, depthLevel = 3;
let history = [];
let collections = []; // [{name:'Favorites', ids:['w123','w456']}, ...]
let activeCollection = null; // null = show all
let articles = [], liked = new Map(), queue = [];
let hinted = false;
let fillGeneration = 0;

// ── LOCALSTORAGE ───────────────────────────────────────────────────────────
function lsGet(k, unreadable = null) { try { return JSON.parse(localStorage.getItem(k)); } catch { return unreadable; } }
function lsSet(k, v) {
  const value = JSON.stringify(v);
  try { localStorage.setItem(k, value); return true; }
  catch {
    // A full quota must not silently lose saves, collections or settings: the
    // feed reserve and the record of read articles only serve the feed, so
    // give their space back, one at a time, and retry.
    if (k === 'ws_feed_reserves' || k === 'ws_read') return false;
    for (const cache of ['ws_feed_reserves', 'ws_read']) {
      try { localStorage.removeItem(cache); localStorage.setItem(k, value); return true; } catch {}
    }
    return false;
  }
}

// Page IDs repeat across editions (w123 is one article in English and another
// in Spanish), so saved copies, collections and history use savedKey: English
// keeps the plain ID ("w123"), other editions add their language ("es:w123").
// The feed and shared links keep the plain ID (wireId).
function articleLang(a) {
  try { return new URL(a.url).hostname.split('.')[0] || 'en'; } catch { return 'en'; }
}
function wireId(id) { return String(id || '').replace(/^[a-z-]+:/, ''); }
function savedKey(a) { const id = wireId(a.id), lang = articleLang(a); return lang === 'en' ? id : lang + ':' + id; }
// The saved copy of a feed card, whatever language the reader saved it in.
function feedKey(id) { const a = articles.find(x => x.id === id); return a ? savedKey(a) : id; }
// Another tab can delete an IndexedDB-only save without changing localStorage.
// Keep these copies readable, but never publish them in unrelated writes. Track
// the object so a fresh read or an explicit save of the same ID can replace it.
const idbOnly = new WeakSet(), pendingRekeys = new Set();
function isLocalSave(a) { return !!a && !idbOnly.has(a); }
// Saves from before language-aware keys: re-key them, and point collections
// at the new keys. Idempotent, so it runs on every start.
function migrateSaved(items) {
  const moved = new Map(), out = [];
  for (const a of items) {
    if (!a?.id || typeof a.url !== 'string') continue;
    const key = savedKey(a);
    if (key !== a.id) moved.set(a.id, key);
    out.push(key === a.id ? a : {...a, id: key});
  }
  return {out, moved};
}
function loadPersistedState() {
  SHARED_KEYS.forEach(rememberShared);
  collections = (lsGet('ws_collections') || []).filter(c => c && Array.isArray(c.ids));
  const retarget = moved => {
    if (!moved.size) return false;
    // A stale mirror must not move a current English save to another edition.
    const target = id => liked.has(id) ? id : moved.get(id) ?? id;
    collections.forEach(c => { c.ids = [...new Set(c.ids.map(target))]; });
    return true;
  };
  const savedLikes = lsGet('ws_liked');
  if (Array.isArray(savedLikes)) {
    const {out, moved} = migrateSaved(savedLikes);
    out.forEach(a => liked.set(a.id, a));
    if (moved.size) { saveLiked(); retarget(moved) && saveCollections(); }
    updateBadge();
  }
  // Hydrate from IDB as fallback (e.g. localStorage cleared but IDB survives)
  const hydration = IDB.getAll().then(items => {
    refreshSavedState(['ws_liked', 'ws_collections']);
    const recovered = [];
    const {out, moved} = migrateSaved(items), rekeyed = new Set(moved.values()), removals = new Map();
    out.forEach(a => {
      // A removal made while IndexedDB was unavailable beats its old mirror.
      // Finish the deletion when the database is available again.
      if (!liked.has(a.id) && lsGet('ws_unliked:' + a.id)) {
        removals.set(a.id, []);
        return;
      }
      if (rekeyed.has(a.id)) {
        pendingRekeys.add(a.id);
        Promise.resolve(IDB.put(a)).then(async ok => {
          if (!ok) return;
          for (const [old, key] of moved) if (key === a.id && !await IDB.delete(old, key)) return;
          pendingRekeys.delete(a.id);
        });
      }
      if (!liked.has(a.id)) { liked.set(a.id, a); recovered.push(a); }
    });
    // Interrupted migrations can leave both w8 and es:w8 for the same article.
    // Keep its removal marker until all of its actual storage keys are gone.
    if (removals.size) {
      for (const row of items) {
        const key = moved.get(row?.id) ?? row?.id;
        removals.get(key)?.push(IDB.delete(row.id, key));
      }
      for (const [key, writes] of removals) {
        Promise.all(writes).then(results => { if (results.every(Boolean)) clearRemoval(key); });
      }
    }
    if (retarget(moved)) saveCollections();
    if (recovered.length) {
      if (!saveLiked()) recovered.forEach(a => idbOnly.add(a));
      updateBadge();
      // Cards and the Saved Articles drawer can open before the database responds.
      syncSavedButtons();
      if (document.getElementById('lp')?.classList.contains('open')) renderLikedList();
    }
  });
  const savedTopics = lsGet('ws_topics');
  // Older versions stored Help Wikipedia as a topic; it is now a setting.
  const helpTopic = Array.isArray(savedTopics) && savedTopics.includes('help');
  topicsBase = Array.isArray(savedTopics) ? [...savedTopics] : [];
  if (Array.isArray(savedTopics)) { curTopics = new Set(savedTopics.filter(id => Object.hasOwn(TOPIC_MAP,id))); syncTopicUI(); }
  const settings = lsGet('ws_settings') || {};
  swipeEnabled = settings.swipe !== false;
  ambientEnabled = settings.ambient !== false;
  readingTextSize = READING_TEXT_SIZES.includes(settings.readingTextSize) ? settings.readingTextSize : 'standard';
  dimImages = settings.dimImages === true;
  showMature = settings.mature === true;
  showImageless = settings.imageless === true;
  mixFacts = settings.facts !== false;
  kbBarEnabled = settings.kbBar !== false;
  helpMode = helpTopic ? 'only' : HELP_MODES.includes(settings.helpMode) ? settings.helpMode : settings.help === true ? 'tags' : 'off';
  const savedHelpTypes = Array.isArray(settings.helpTypes) ? HELP_TYPE_IDS.filter(id => settings.helpTypes.includes(id)) : [];
  helpTypes = savedHelpTypes.length ? savedHelpTypes : [...HELP_TYPE_IDS];
  lightMode = settings.lightMode === true;
  depthLevel = [1, 2, 3, 4, 5].includes(settings.depth) ? settings.depth : 3;
  // Restore language: ?lang= URL param wins, then saved setting
  const urlLang = new URLSearchParams(window.location.search).get('lang');
  const wantLang = urlLang || settings.lang;
  if (wantLang && LANGS.some(l => l.c === wantLang)) curLang = wantLang;
  applyLangUI();
  // Defaults are unchanged preferences even before the first save. A shared
  // link can override the stored language for this visit until the next save.
  settingsBase = settingsSnapshot();
  if (urlLang) settingsBase.lang = settings.lang;
  history = lsGet('ws_history') || [];
  // Popular and Known no longer use the daily chart; drop its old caches.
  try { Object.keys(localStorage).filter(k => k.startsWith('ws_topchart_')).forEach(k => localStorage.removeItem(k)); } catch {}
  if (helpTopic || typeof settings.help === 'boolean') { saveTopics(); saveSettings(); }
  applyTheme();
  applyReadingPreferences();
  syncAllToggles();
  return hydration;
}
// Saves, collections and history are shared by every open copy of WikiScroll
// on this device: other tabs, and the installed app beside a browser tab. Each
// copy remembers what it last read or wrote, and before it changes anything it
// takes up what another copy stored since, so one copy never writes over
// another's saves or collections. The keys and their format are unchanged.
const SHARED_KEYS = ['ws_liked', 'ws_collections', 'ws_history'];
const storedShared = new Map();
function readShared(key) { try { return localStorage.getItem(key); } catch { return undefined; } }
// Remember a blocked first read too, so restoring access triggers a refresh.
function rememberShared(key) { storedShared.set(key, readShared(key)); }
function storeShared(key, value) { const ok = lsSet(key, value); if (ok) storedShared.set(key, JSON.stringify(value)); return ok; }
function sharedChanged(key) { const raw = readShared(key); return raw !== undefined && storedShared.has(key) && raw !== storedShared.get(key); }
function parseShared(raw) { try { return JSON.parse(raw); } catch { return null; } }
function refreshSavedState(keys = SHARED_KEYS) {
  let saves = false, lists = false, seen = false;
  if (keys.includes('ws_liked') && sharedChanged('ws_liked')) {
    const before = parseShared(storedShared.get('ws_liked')), stored = parseShared(readShared('ws_liked'));
    rememberShared('ws_liked');
    if (Array.isArray(stored)) {
      const known = new Set((Array.isArray(before) ? before : []).map(a => a?.id));
      const next = new Map(migrateSaved(stored).out.map(a => [a.id, a]));
      // Local changes alone cannot tell us whether an IndexedDB-only row still exists.
      for (const [key, a] of liked) if (!known.has(key) && !next.has(key)) next.set(key, a);
      liked = next; saves = true;
    }
  }
  if (keys.includes('ws_collections') && sharedChanged('ws_collections')) {
    const stored = parseShared(readShared('ws_collections'));
    rememberShared('ws_collections');
    if (Array.isArray(stored)) {
      const open = activeCollection === null ? null : collections[activeCollection]?.name;
      collections = stored.filter(c => c && Array.isArray(c.ids));
      if (open != null) { const i = collections.findIndex(c => c.name === open); activeCollection = i < 0 ? null : i; }
      lists = true;
    }
  }
  if (keys.includes('ws_history') && sharedChanged('ws_history')) {
    const stored = parseShared(readShared('ws_history'));
    rememberShared('ws_history');
    if (Array.isArray(stored)) { history = stored; seen = true; }
  }
  if (saves) { updateBadge(); syncSavedButtons(); }
  if ((saves || lists) && document.getElementById('lp')?.classList.contains('open')) renderLikedList();
  if (seen && document.getElementById('hp')?.classList.contains('open')) renderHistory();
  return saves || lists || seen;
}
// Collections are addressed by their position on screen, or by name. Take up
// stored changes, then find the same collection again by its (unique) name.
function freshCollectionIndex(colIdx) {
  const name = typeof colIdx === 'string' ? colIdx : collections[colIdx]?.name;
  refreshSavedState();
  return name === undefined ? -1 : collections.findIndex(c => c.name === name);
}
function syncSavedButtons() {
  for (const a of articles) {
    const btn = document.getElementById('lb-' + a.id), on = liked.has(savedKey(a));
    if (!btn || btn.classList.contains('liked') === on) continue;
    btn.className = on ? 'act liked' : 'act';
    btn.innerHTML = atlasIcon.bookmark + `<span>${on ? 'Saved' : 'Save'}</span>`;
  }
}
function saveLiked(next = liked) { return storeShared('ws_liked', [...next.values()].filter(isLocalSave)); }
// Topics and settings are shared by every open copy too, while each copy keeps
// showing its own. Before writing, take up what other copies stored and write
// over it only what this copy changed since it last read or wrote them, so a
// change in one tab never undoes another tab's. Keys and format are unchanged.
function saveTopics() {
  const mine = [...curTopics], stored = lsGet('ws_topics'), base = topicsBase;
  let next = mine;
  if (Array.isArray(stored) && Array.isArray(base)) {
    const removed = new Set(base.filter(id => !curTopics.has(id)));
    next = stored.filter(id => !removed.has(id) && Object.hasOwn(TOPIC_MAP, id));
    for (const id of mine) if (!base.includes(id) && !next.includes(id)) next.push(id);
  }
  if (lsSet('ws_topics', next)) topicsBase = mine;
}
// A deliberate selection can match this tab's display while another tab
// has changed the stored value. Preserve other tabs' unrelated choices.
function saveSettings(selectedKey) {
  const mine = settingsSnapshot();
  const stored = lsGet('ws_settings'), theirs = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  const base = settingsBase || {}, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const next = {};
  for (const key of Object.keys(mine)) next[key] = key === selectedKey || !same(mine[key], base[key]) || !Object.hasOwn(theirs, key) ? mine[key] : theirs[key];
  if (lsSet('ws_settings', next)) settingsBase = mine;
}
function settingsSnapshot() {
  return { readingTextSize, dimImages, mature: showMature, imageless: showImageless, facts: mixFacts, ambient: ambientEnabled, swipe: swipeEnabled, kbBar: kbBarEnabled, helpMode: helpMode, helpTypes, lightMode: lightMode, depth: depthLevel, lang: curLang };
}
// What this copy last read or wrote, as above. Set when the page opens.
let topicsBase = null, settingsBase = null;
function saveHistory()     { storeShared('ws_history', history.slice(0, 50)); }
function saveCollections(next = collections) { return storeShared('ws_collections', next); }

// ── INDEXEDDB (offline cache for liked articles) ───────────────────────────
const IDB = (() => {
  // Share the open request so the initial read, saves and removals enqueue
  // their transactions in order even when the database is still opening.
  let connection;
  const open = () => connection ??= new Promise((res, rej) => {
    const req = indexedDB.open('wikiscroll', 1);
    req.onupgradeneeded = e => e.target.result.createObjectStore('articles', {keyPath:'id'});
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => { connection = null; };
      res(db);
    };
    req.onerror = () => rej(req.error);
  }).catch(error => { connection = null; throw error; });
  const tx = (mode, fn) => open().then(db => new Promise(resolve => {
    const transaction = db.transaction('articles', mode);
    // A successful request can still be rolled back before commit.
    transaction.oncomplete = () => resolve(true);
    transaction.onabort = () => resolve(false);
    fn(transaction.objectStore('articles'));
  })).catch(() => false);
  return {
    put:    a  => tx('readwrite', s => s.put(a)),
    delete: (id, key = id) => tx('readwrite', s => {
      if (id === key) return s.delete(id);
      // An English save can reuse a legacy key since getAll. Check the
      // current row and remove it within the same transaction.
      const read = s.get(id);
      read.onsuccess = () => { if (read.result && savedKey(read.result) === key) s.delete(id); };
    }),
    getAll: () => open().then(d => new Promise((res) => {
        const req = d.transaction('articles','readonly').objectStore('articles').getAll();
        req.onsuccess = () => res(req.result || []);
        req.onerror   = () => res([]);
      })).catch(() => []),
  };
})();

// ── HELPERS ────────────────────────────────────────────────────────────────
function esc(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function stripHtml(s) { return String(s||'').replace(/<[^>]+>/g,''); }
// Touch events stay on the original target. If a photo fails under a finger,
// show the fallback now but keep the target attached until the feed receives
// the last touchend or touchcancel, including during a second upward swipe.
const touchedPhotos = new WeakSet();
document.addEventListener('touchstart', ev => {
  if (ev.target instanceof HTMLImageElement && ev.target.dataset.fallback === 'media') touchedPhotos.add(ev.target);
}, {passive:true});
function releasePhoto(ev) {
  if (ev.targetTouches.length || !touchedPhotos.delete(ev.target)) return;
  if (ev.target.closest('.image-unavailable')) ev.target.remove();
}
document.addEventListener('touchend', releasePhoto, {passive:true});
document.addEventListener('touchcancel', releasePhoto, {passive:true});

// A transient image failure gets one delayed retry without holding the feed.
// Capture listeners keep fallback handling compatible with the site's CSP.
function finishImageFallback(img) {
  if (img.dataset.fallback === 'media') {
    img.closest('.art-media')?.classList.add('image-unavailable');
    if (touchedPhotos.has(img)) return;
  }
  (img.dataset.fallback === 'parent' ? img.parentElement : img).remove();
}
document.addEventListener('error', event => {
  const img = event.target;
  if (img instanceof HTMLImageElement && img.dataset.full && img.getAttribute('src') !== img.dataset.full) {
    img.src = img.dataset.full;
    return;
  }
  if (!(img instanceof HTMLImageElement) || !img.dataset.fallback) return;
  if (!img.dataset.imageRetried && navigator.onLine) {
    img.dataset.imageRetried = '1';
    const source = img.getAttribute('src');
    setTimeout(() => {
      if (!img.isConnected || img.getAttribute('src') !== source) return;
      if (!navigator.onLine) { finishImageFallback(img); return; }
      img.src = source;
    }, 1500);
    return;
  }
  // A 960px thumbnail Wikimedia can't serve right now (not yet rendered, or
  // rate-limited) often exists at the smaller standard 500px width.
  const smaller = img.getAttribute('src')?.replace(/\/((?:lang[a-z-]+-|lossy-page[1-9]\d*-)?)960px-([^/?]+)(\?[^/]*)?$/, '/$1500px-$2$3');
  if (!img.dataset.imageSmaller && navigator.onLine && smaller && smaller !== img.getAttribute('src')) {
    img.dataset.imageSmaller = '1';
    img.src = smaller;
    return;
  }
  // The library picks Commons or the wiki's own upload folder from the dumps;
  // the thumbnail path is the same in both, so a link that still fails tries the
  // other one: any wiki's own folder tries Commons, Commons tries English Wikipedia's.
  const moved = img.getAttribute('src')?.replace(/^(https:\/\/(?:upload|thumb)\.wikimedia\.org\/)(?:wikipedia\/commons|(wikipedia|wikivoyage)\/[a-z-]+)\/thumb\//, (_, host, local) => host + (local ? 'wikipedia/commons' : 'wikipedia/en') + '/thumb/');
  if (!img.dataset.imageMoved && navigator.onLine && moved && moved !== img.getAttribute('src')) {
    img.dataset.imageMoved = '1';
    img.src = moved;
    return;
  }
  finishImageFallback(img);
}, true);

function toast(msg, ms = 2200) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}
function shuffled(items) {
  const values=[...items];
  for(let i=values.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[values[i],values[j]]=[values[j],values[i]];}
  return values;
}

// ── CATEGORY LABELS ───────────────────────────────────────────────────────
// Labels come from Wikipedia's one-line short description ("American
// politician", "species of beetle") or the matching "is a …" phrase from the
// opening sentence. When nothing is conclusive the card keeps the neutral
// Discovery label instead of a wrong guess.
// Test the whole description before splitting on "of". A band of stars
// would otherwise be classified from the single head noun "band".
const CATEGORY_RULES = [
  ['biology', /\b(species|breed|subspecies|genus|family of (?:plants|insects|birds|fish|fungi|moths|beetles|snails|flowering plants)|plant|tree|shrub|grass|fungus|fungi|lichen|moss|algae?|bacteri\w*|virus|moth|beetle|butterfly|snail|slug|frog|toad|salamander|fish|shark|bird|mammal|rodent|reptile|lizard|snake|turtle|insect|wasp|spider|crustacean|moll?usc|coral|orchid|flowering plant|organism|protein|gene|enzyme|cultivar)\b/],
  ['sports', /\b(footballer|football|soccer|basketball|baseball|softball|cricketer|cricket|rugby|tennis|golfer|golf|ice hockey|hockey|hurler|hurling|volleyball|handball|olympics?|athlete|sprinter|swimmer|cyclist|boxer|wrestler|martial artist|racing driver|motorsport|racehorse|jockey|runner|judoka|player|sports?|sportsperson|championships?|tournament|league|referee|stadium|racecourse)\b/, /\b(television|tv|film|video game|novel)\b/],
  ['people', /\b(born \d{3,4}|politician|prime minister|president|minister|statesman|attorney|senator|legislator|mayor|governor|civil servant|administrator|official|stateswoman|actor|actress|singer|rapper|musician|composer|conductor|pianist|guitarist|violinist|writer|author|poet|novelist|playwright|screenwriter|journalist|painter|sculptor|artist|illustrator|photographer|architect|scientist|physicist|chemist|biologist|botanist|zoologist|entomologist|mathematician|astronomer|philosopher|historian|economist|sociologist|psychologist|anthropologist|linguist|scholar|academic|professor|engineer|inventor|explorer|bishop|archbishop|prelate|priest|cardinal|pope|rabbi|imam|monk|nun|saint|missionary|theologian|king|queen|emperor|empress|prince|princess|duke|duchess|countess|earl|baron|baroness|monarch|pharaoh|sultan|nobleman|noblewoman|aristocrat|general(?! (?:election|assembly|hospital|store|secretary|manager))|admiral|officer|soldier|judge|lawyer|jurist|diplomat|activist|businessman|businesswoman|businessperson|entrepreneur|executive|director|producer|comedian|fashion model|dancer|chef|physician|surgeon|nurse|teacher|educator|presenter|broadcaster|youtuber|socialite|spy|pirate|person)\b/],
  ['music', /\b(album|song|single|ep by|extended play|mixtape|soundtrack|band|musical group|orchestra|choir|opera|operetta|symphony|concerto|sonata|string quartet|musical instrument|record label|music festival|musical composition|hymn|anthem|discography|music genre|genre of music|musical genre)\b/, /^(?:continuous )?band of stars\b/],
  ['arts', /\b(film|movie|documentary|television|tv series|tv program|tv programme|sitcom|miniseries|telenovela|web series|soap opera|talk show|game show|novel|novella|book|short story|poem|poetry|play|stage play|musical|painting|sculpture|fresco|mosaic|comic|comics|webcomic|manga|anime|video game|artwork|mural|literary|magazine|periodical|newspaper|art museum|museum|art gallery|gallery|theatre|theater|ballet|dance|art movement)\b/],
  ['space', /\b(star|band of stars|galaxy|galaxies|asteroid|minor planet|comet|exoplanet|nebula|constellation|moon of|natural satellite|dwarf planet|planet|crater|spacecraft|space probe|space telescope|space station|space mission|observatory|telescope|astronomical|meteorite|meteor shower)\b/],
  ['food', /\b(dish|dishes|cuisine|food|foods|beverage|drink|cocktail|liqueur|beer|wine|brewery|winery|distillery|cheese|bread|soup|stew|dessert|pastry|cake|cookie|biscuit|sauce|condiment|spice|restaurant|pub|bar|saloon|tavern|café|cafe|snack|confectionery|candy|noodles?|dumplings?|sausage|salad)\b/],
  ['architecture', /\b(building|church|cathedral|basilica|chapel|mosque|temple|synagogue|shrine|monastery|abbey|priory|convent|castle|palace|fort|fortress|citadel|tower|bridge|viaduct|skyscraper|house|mansion|manor|villa|lighthouse|windmill|watermill|mill|dam|historic district|architectural|mausoleum|monument|memorial|courthouse|city hall|town hall|hotel)\b/],
  ['history', /\b(battle|war|siege|uprising|revolt|rebellion|revolution|coup|treaty|dynasty|empire|(?<!united )kingdom|caliphate|military unit|regiment|battalion|brigade|(?:infantry|army|armou?red|airborne|cavalry|military) division|army|navy|air force|squadron|fleet|historical|ancient|medieval|archaeological|massacre|expedition)\b/],
  ['geo', /\b(city|town|village|hamlet|municipality|commune|parish|county|district|region|province|prefecture|canton|state of(?! (?:matter|the atmosphere|harmony|freedom|medically)\b)|census-designated place|unincorporated community|neighbou?rhood|suburb|locality|settlement|island|islands|archipelago|atoll|river|tributary|stream|creek|lake|lagoon|mountain|mountain range|peak|hill|volcano|glacier|valley|canyon|gorge|desert|cave|bay|gulf|strait|peninsula|cape|national park|protected area|nature reserve|forest|waterfall|beach|reservoir|country|capital|road|highway|state route|motorway|street)\b/],
  ['tech', /\b(software|computer|programming language|operating system|website|web browser|mobile app|smartphone|electronic|device|aircraft|airliner|helicopter|glider|drone|locomotive|railway station|train station|metro station|station|bus route|bus|train|tram|automobile|car|motorcycle|vehicle|truck|engine|ship|boat|submarine|warship|cutter|frigate|destroyer|rocket|missile|weapon|firearm|rifle|pistol|knife|tool|machine|robot|technology|semiconductor|microprocessor|protocol|algorithm|file format|codec|satellite|camera)\b/],
  ['science', /\b(state of (?:matter|the atmosphere)|chemical|compound|molecule|molecular formula|element|isotope|mineral|disease|disorder|syndrome|infection|medical|medicine|drug|medication|surgery|surgical|dentistry|anatomy|anatomical|theorem|conjecture|equation|mathematical|mathematics|physics|chemistry|scientific|phenomenon|biology|ecology|geology|geological|particle|hypothesis|field of study|academic discipline|branch of)\b/],
];
function categoryPhrase(a) {
  if (typeof a?.desc === 'string' && a.desc.trim()) return a.desc.trim().slice(0, 160);
  const first = String(a?.body || '').replace(/\([^()]*\)/g, ' ').replace(/\s+/g, ' ').split(/(?<=[.!?])\s/)[0] || '';
  const match = first.match(/\b(?:is|was|are|were)\s+(?:(?:a|an|the|one of the|one of several|any of several)\s+)?([^.;:]{3,140})/i);
  // Keep the head phrase ("an American attorney"), not later clauses such as
  // "a village where the poet was born".
  return match ? match[1].split(/,|\b(?:who|which|that|where|whose|known|located|situated|founded|named|born in)\b/i)[0] : '';
}
// The head noun decides: "1996 single by a singer" is music and "American film
// director" is a person. Within the head phrase the right-most match wins;
// rule order breaks ties and covers phrases without a recognized head.
function lastMatchEnd(rule, text) {
  const pattern = new RegExp(rule.source, 'g');
  let match, end = -1;
  while ((match = pattern.exec(text))) { end = match.index + match[0].length; if (!match[0]) pattern.lastIndex++; }
  return end;
}
function detectCategory(a) {
  const raw = categoryPhrase(a).toLowerCase();
  if (!raw || /^topics referred to by the same term|may refer to/.test(raw)) return null;
  const phrase = raw.replace(/\([^()]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const head = phrase.split(/\s(?:by|of|in|from|for|on|at|with|to|and|near|based|who|which|that)\s|[,;]/)[0];
  const rules = CATEGORY_RULES.filter(([, , exclude]) => !(exclude && exclude.test(phrase)));
  let best = null, bestEnd = -1;
  for (const [id, match] of rules) { const end = lastMatchEnd(match, head); if (end > bestEnd) { best = id; bestEnd = end; } }
  if (!best) for (const [id, match] of rules) if (match.test(phrase)) { best = id; break; }
  if (!best && /\(\d{3,4}\s*[–-]|\(born \d{4}\)/.test(raw)) best = 'people';
  return best ? TOPIC_MAP[best] || null : null;
}

// ── READING ACTIVITY ─────────────────────────────────────────────────
function todayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
function loadStats(mode = curMode) {
  const s=lsGet('ws_stats_'+mode)||{date:'',count:0};
  const today=todayKey();
  if(s.date!==today){
    s.date=today;s.count=0;lsSet('ws_stats_'+mode,s);
  }
  return s;
}
function bumpStat(mode = curMode, count = 1) {
  const s=loadStats(mode);
  s.count+=count;lsSet('ws_stats_'+mode,{date:s.date,count:s.count});
  const today=todayKey(),wk=lsGet('ws_weekly_'+mode)||{};
  wk[today]=(wk[today]||0)+count;
  const cutoff=new Date();cutoff.setDate(cutoff.getDate()-14);
  for(const key of Object.keys(wk))if(key<todayKey(cutoff))delete wk[key];
  lsSet('ws_weekly_'+mode,wk);syncActivityDisplay();
}
function renderWeekHeatmap(containerId) {
  const el=document.getElementById(containerId);if(!el)return;
  const wk=lsGet('ws_weekly_'+curMode)||{};
  const days=['M','T','W','T','F','S','S'];
  const today=new Date(),todayStr=todayKey(today),monday=new Date(today);
  monday.setHours(12,0,0,0);monday.setDate(monday.getDate()-(monday.getDay()+6)%7);
  el.innerHTML=days.map((label,i)=>{
    const date=new Date(monday);date.setDate(monday.getDate()+i);
    const key=todayKey(date),count=wk[key]||0;
    const level=count===0?'':count<=3?'lvl-1':count<=8?'lvl-2':count<=20?'lvl-3':'lvl-4';
    const description=`${date.toLocaleDateString(curLang,{weekday:'long',month:'short',day:'numeric'})}: ${count} ${count===1?'article':'articles'}`;
    return `<div class="week-day${key>todayStr?' future':''}" data-date="${key}" title="${description}">
      <div ${key===todayStr?'aria-current="date"':''} class="week-day-cell ${level}${key===todayStr?' today':''}" role="img" aria-label="${description}"></div>
      <div class="week-day-lbl">${curLang==='en'?label:date.toLocaleDateString(curLang,{weekday:'narrow'})}</div><div class="week-day-cnt">${count||'&nbsp;'}</div>
      <div class="week-day-today">${key===todayStr?new Intl.RelativeTimeFormat(curLang,{numeric:'auto'}).format(0,'day'):'&nbsp;'}</div>
    </div>`;
  }).join('');
}
function syncActivityDisplay() {
  document.querySelectorAll('.stats-source').forEach(el => el.textContent = curMode === 'how' ? 'Wikivoyage · destinations explored' : 'Wikipedia · articles explored');
  const s = loadStats();
  ['streakCount','dkStreakCount'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = s.count;
  });
  // Grammatical number follows the reader's language (Russian and Polish have a "few" form).
  let form = 'other'; try { form = new Intl.PluralRules(curLang).select(s.count); } catch {}
  const unit = form === 'one' ? 'article today' : form === 'few' && window.WS_TRANSLATIONS?.[curLang]?.['articles today (few)'] ? 'articles today (few)' : 'articles today';
  document.querySelectorAll('.streak-unit').forEach(el => { el.textContent = unit; });
  // Weekly heatmap
  renderWeekHeatmap('weekHeatmap');
  renderWeekHeatmap('dkWeekHeatmap');
}

// ── THEME ──────────────────────────────────────────────────────────────────
function applyTheme() {
  document.body.classList.toggle('light', lightMode);
}

// ── HISTORY TRACKING ──────────────────────────────────────────────────────
function trackHistory(...views) {
  refreshSavedState(['ws_history']);
  // The pending map already holds one card per edition and page.
  const keys = new Set(views.map(savedKey));
  const recent = views.reverse().map(a => ({id:wireId(a.id), src:a.src, title:a.title, body:a.body?.slice(0,150)||'', url:a.url, img:a.img||'', time:Date.now()}));
  history = recent.concat(history.filter(h => !keys.has(savedKey(h)))).slice(0, 50);
  saveHistory();
}
function renderHistory(opening = false) {
  const c = document.getElementById('historyList');
  if (!history.length) {
    clearTimeout(drawerListRest.get(c));
    c.innerHTML = '<div class="empty"><div class="empty-ico">'+uiIcon('clock')+'</div><div class="empty-ttl">No history yet</div><div class="empty-txt">Articles you view will appear here so you can find them again.</div></div>';
    return;
  }
  const now = Date.now();
  fillDrawerList(c, '', history.map(h => {
    const key = savedKey(h), image = h.img || liked.get(key)?.img || articles.find(a => savedKey(a) === key)?.img || '';
    const ago = now - h.time;
    // Localized by the browser ("5 min ago", "hace 3 h", "vor 2 Tagen").
    let timeStr = 'Just now';
    if (ago >= 60000) {
      const [value, unit] = ago < 3600000 ? [Math.floor(ago/60000), 'minute'] : ago < 86400000 ? [Math.floor(ago/3600000), 'hour'] : [Math.floor(ago/86400000), 'day'];
      try { timeStr = new Intl.RelativeTimeFormat(curLang, {numeric: 'auto', style: 'short'}).format(-value, unit); } catch { timeStr = value + unit[0] + ' ago'; }
    }
    return `<button type="button" class="hi${h.src==='wiki'?'':' voyage'}" data-url="${esc(h.url)}" data-key="${esc(key)}">
      ${image && /^https:\/\//i.test(image) ? `<span class="saved-image"><img src="${esc(image)}" alt="" loading="lazy" decoding="async" data-fallback="parent"></span>` : ''}
      <div class="hi-src${h.src==='wiki'?'':' voyage'}">${uiIcon(h.src==='wiki'?'sources':'map')}<span>${h.src==='wiki'?'Wikipedia':'Wikivoyage'}</span></div>
      <div class="hi-time">${timeStr}</div>
      <div class="hi-ttl" dir="auto">${esc(h.title)}</div>
      <span class="history-read">${atlasIcon.arrow}<span>Read</span></span>
    </button>`;
  }), '', opening);
}

// A drawer list that is opening shows its first screenful at once and the
// rest once the slide has settled (--motion-open, 380ms, on the compositor).
// Building every card before the slide starts made Saved and History taps
// feel slow on phones.
const drawerListRest = new WeakMap();
function fillDrawerList(c, head, rows, tail, opening, renderRow = row => row) {
  clearTimeout(drawerListRest.get(c));
  // Delay formatting Saved rows as well as inserting their HTML.
  const batch = (from, to) => rows.slice(from, to).map(renderRow).join('');
  const first = opening ? 8 : rows.length;
  c.innerHTML = head + batch(0, first) + (first < rows.length ? '' : tail);
  // The rest goes in small batches so a long library never blocks a frame.
  const more = (from, wait) => drawerListRest.set(c, setTimeout(() => {
    const to = from + 12;
    c.insertAdjacentHTML('beforeend', batch(from, to) + (to < rows.length ? '' : tail));
    if (to < rows.length) more(to, 0);
  }, wait));
  if (first < rows.length) more(first, 400);
}

// ── COLLECTIONS ────────────────────────────────────────────────────────────
function renderCollTabs() {
  const c = document.getElementById('collTabs');
  const tabs = [{name:'All',id:null}].concat(collections.map((col,i) => ({name:col.name,id:i})));
  // Count only articles still saved: unsaving keeps collection membership, so
  // saving the article again restores it, but the tab must match what it shows.
  c.innerHTML = tabs.map(t => `<button class="coll-tab${activeCollection===t.id?' on':''}" data-cid="${t.id}" dir="auto">${esc(t.name)}${t.id!==null?' ('+collections[t.id].ids.filter(id => liked.has(id)).length+')':''}</button>`).join('');
}
function collectionSaveFailed() {
  const message = 'Could not save collection changes. Device storage is full or unavailable. Try again.';
  // A modal makes body-level toasts inert. Keep its error visible and announced
  // inside the dialog, with the reader's entered name available for a retry.
  const notice = document.querySelector('.collection-dialog[open] .collection-save-error');
  if (notice) notice.textContent = window.WSI18n?.translate(message) || message;
  else toast(message, 5000);
  return false;
}
function createCollection(name, ids = []) {
  name = name.trim();
  if (!name) return false;
  refreshSavedState();
  if (collections.some(c => c.name.toLowerCase()===name.toLowerCase())) { toast('A collection with this name already exists'); return false; }
  const col = {name, ids: [...ids]};
  if (saveCollections([...collections, col]) === false) return collectionSaveFailed();
  collections.push(col);
  renderLikedList();
  toast('Collection "'+name+'" created');
  return true;
}
function addToCollection(colIdx, articleId) {
  colIdx = freshCollectionIndex(colIdx);
  const col = collections[colIdx];
  if (!col) return false;
  if (col.ids.includes(articleId)) return true;
  const ids = [...col.ids, articleId];
  if (saveCollections(collections.map((c, i) => i === colIdx ? {...c, ids} : c)) === false) return collectionSaveFailed();
  col.ids = ids;
  renderLikedList();
  toast('Added to "'+col.name+'"');
  return true;
}
// A deleted collection can be restored for a few seconds from a notice at the
// top of Saved Articles (inside the panel, so keyboard users can reach it).
let deletedCollection = null;
function deleteCollection(colIdx) {
  colIdx = freshCollectionIndex(colIdx);
  const col = collections[colIdx];
  if (!col) return;
  if (saveCollections(collections.filter((_, i) => i !== colIdx)) === false) return collectionSaveFailed();
  collections.splice(colIdx, 1);
  clearTimeout(deletedCollection?.timer);
  deletedCollection = {col, index: colIdx, timer: setTimeout(() => { deletedCollection = null; renderLikedList(); }, 8000)};
  activeCollection = null;
  renderLikedList();
  document.getElementById('undoDeleteBtn')?.focus({preventScroll: true});
}
function undoDeleteCollection() {
  if (!deletedCollection) return;
  refreshSavedState();
  const {col, index, timer} = deletedCollection;
  // A collection created with the same name in the meantime keeps its place.
  if (!collections.some(c => c.name.toLowerCase() === col.name.toLowerCase())) {
    const next = [...collections]; next.splice(Math.min(index, next.length), 0, col);
    if (saveCollections(next) === false) return collectionSaveFailed();
    collections.splice(Math.min(index, collections.length), 0, col);
    activeCollection = collections.indexOf(col);
  }
  clearTimeout(timer); deletedCollection = null;
  renderLikedList();
}
// Inside a collection, Remove takes the article out of that collection only;
// it stays saved. In "All", Remove unsaves it.
function removeFromCollection(colIdx, id) {
  colIdx = freshCollectionIndex(colIdx);
  const col = collections[colIdx]; if (!col) return;
  const ids = col.ids.filter(x => x !== id);
  if (saveCollections(collections.map((c, i) => i === colIdx ? {...c, ids} : c)) === false) return collectionSaveFailed();
  col.ids = ids;
  renderLikedList();
}

// ── DEPTH ENGINE ──────────────────────────────────────────────────────────
// Depth is never excerpt length.
//   1 Popular / 2 Known: the Worker samples Wikipedia's vital articles
//     (Level 3, about 1,000 essential topics / Level 4, about 9,000 more).
//   3-5: random articles by average daily views over 14 days:
//     3 Balanced ≥10/day · 4 Niche 2-30/day · 5 Obscure ≤2/day (English;
//     smaller editions are scaled by VIEW_SCALE).
//   Wikimedia returns views for only five pages per request, so every
//   sampler completes the rest (see worker/pageviews.js).
const MIN_EXTRACT = 80; // readability floor only — no longer the depth proxy
// Identical to worker/pageviews.js VIEW_SCALE (checked by the test suite).
const VIEW_SCALE = {en:1, ja:1, ru:0.6, de:0.5, he:0.4, fr:0.3, it:0.25, pt:0.25, es:0.25, pl:0.2, zh:0.2, ko:0.2, hi:0.15, ar:0.15, nl:0.1};
const DEPTH_LABELS = {1:'Popular', 2:'Known', 3:'Balanced', 4:'Niche', 5:'Obscure'};

// Mirrors worker/pageviews.js: a null day inside the window is a zero-view
// day, days null for every page are publication lag, and a page with no
// counted day stays unknown.
function viewLag(pages) {
  const days = new Set(), live = new Set();
  for (const p of pages) for (const [day, v] of Object.entries(p?.pageviews || {})) {
    days.add(day); if (typeof v === 'number' && Number.isFinite(v) && v >= 0) live.add(day);
  }
  return new Set([...days].filter(day => !live.has(day)));
}
function avgDailyViews(p, lag = new Set()) {
  const pv = p?.pageviews;
  if (!pv || typeof pv !== 'object') return null;
  let sum = 0, days = 0, known = false;
  for (const [day, v] of Object.entries(pv)) {
    if (lag.has(day)) continue;
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) { sum += v; days++; known = true; }
    else if (v === null) days++;
  }
  return known && days ? sum / days : null;
}

// Browser fallback when the Worker is unreachable: random sampling within a
// pageview band (levels 1-2 use their view floors here).
function selectDepthPages(pages,depth,lang='en') {
  const lag=viewLag(pages),views=new Map(pages.map(p=>[p.pageid,avgDailyViews(p,lag)]));
  const known=pages.filter(p=>views.get(p.pageid)!==null);
  if(!known.length)return [];
  const scale=VIEW_SCALE[lang]??1;
  const bounds=(depth===5?[0,2]:depth===4?[2,30]:depth===2?[100,300]:[depth===1?300:10,Infinity]).map(v=>v*scale);
  const eligible=shuffled(known.filter(p=>views.get(p.pageid)>=bounds[0]&&views.get(p.pageid)<=bounds[1]));
  if(depth!==3||eligible.length>=5)return eligible.slice(0,20);
  const selected=new Set(eligible.map(p=>p.pageid));
  const distance=p=>{const n=views.get(p.pageid);return n<bounds[0]?Math.log1p(bounds[0])-Math.log1p(n):Math.log1p(n)-Math.log1p(bounds[1]);};
  const fallback=shuffled(known.filter(p=>!selected.has(p.pageid)&&distance(p)<=Math.log(2))).sort((a,b)=>distance(a)-distance(b)).slice(0,Math.min(3,5-eligible.length));
  return shuffled([...eligible,...fallback]).slice(0,20);
}
async function fetchWikiRandom() {
  const requestGen=fillGeneration,lang=curLang,api=`https://${lang}.wikipedia.org/w/api.php?action=query&format=json&origin=*`;
  const data=await fetchOne(api+'&generator=random&grnnamespace=0&grnlimit=20&prop=pageviews%7Cextracts%7Cpageimages%7Cdescription%7Cpageprops&ppprop=disambiguation&pvipdays=14&exintro=1&exchars=800&explaintext=1&exlimit=max&pilicense=any&piprop=thumbnail&pithumbsize=640&pilimit=max');
  if(requestGen!==fillGeneration||!data?.query?.pages)return [];
  const renderable=Object.values(data.query.pages).filter(p=>p?.thumbnail?.source&&isValidTitle(p.title)&&!isDisambiguationPage(p)&&stripHtml(p.extract||'').length>=MIN_EXTRACT);
  // Views arrive for only five pages per request; complete up to ten more.
  const missing=renderable.filter(p=>!p.pageviews).slice(0,10);
  await Promise.all(Array.from({length:Math.ceil(missing.length/5)},async(_,i)=>{
    const chunk=missing.slice(i*5,i*5+5);
    const views=await fetchOne(api+'&prop=pageviews&pvipdays=14&pageids='+chunk.map(p=>p.pageid).join('%7C'));
    for(const p of chunk){const v=views?.query?.pages?.[p.pageid]?.pageviews;if(v&&typeof v==='object')p.pageviews=v;}
  }));
  if(requestGen!==fillGeneration)return [];
  return selectDepthPages(renderable,depthLevel,lang).map(p=>wikiPageToArticle(p,lang));
}

// ── OFFLINE DETECTION ─────────────────────────────────────────────────────
function updateOfflineBanner() {
  document.getElementById('offlineBanner')?.classList.toggle('show', !navigator.onLine);
}
window.addEventListener('online', updateOfflineBanner);
window.addEventListener('offline', updateOfflineBanner);

// ── SERVICE WORKER ────────────────────────────────────────────────────────
let starterWorker;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', {scope:'/'}).catch(error => console.warn('Offline cache unavailable', error));
  // An update can scan the old cache just before a language switch. Tell
  // the replacement what this reader uses, without repeating the first claim.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const next = navigator.serviceWorker.controller;
    if (starterWorker && next && next !== starterWorker) warmStarterPool();
  });
  window.addEventListener('online', warmStarterPool);
}

// ── NETWORK ────────────────────────────────────────────────────────────────
// Rate-limit awareness: when Wikimedia answers 429, ALL API calls pause for
// the cooldown window instead of piling on and extending the block. Retries
// during cooldown resolve instantly to null, so the supply watchdog keeps
// backing off cheaply until the window clears.
let apiCooldownUntil = 0;
let fillBudget = null;
// True after a feed request that got no answer at all, as on Wi-Fi without
// internet, where the browser still reports a connection.
let supplyUnreachable = false;
function fetchOne(url) {
  if (Date.now() < apiCooldownUntil) return Promise.resolve(null);
  if (fillBudget) { if (fillBudget.remaining <= 0) return Promise.resolve(null); fillBudget.remaining--; }
  const requestGen=fillGeneration;
  const ac = new AbortController(), id = setTimeout(() => ac.abort(), 6000);
  supplyControllers.add(ac);
  return fetch(url, {signal:ac.signal}).then(r => {
    if(requestGen!==fillGeneration)return null;
    supplyUnreachable=false;
    if(r.status===429||r.status>=500)globalThis.WSFeedStatus?.waiting();
    if (r.status === 429) {
      const value = r.headers.get('Retry-After') || '';
      const delay = /^\d+(\.\d+)?$/.test(value) ? Number(value)*1000 : Date.parse(value)-Date.now();
      apiCooldownUntil = Math.max(apiCooldownUntil, Date.now() + (Number.isFinite(delay) ? Math.max(1000,delay) : 30000));
      return null;
    }
    return r.ok ? r.json() : null;
  }).catch(() => {if(requestGen===fillGeneration)supplyUnreachable=true;return null;}).finally(() => {clearTimeout(id);supplyControllers.delete(ac);});
}

// ── ARTICLE VALIDATORS ────────────────────────────────────────────────────
function isValidTitle(t) { return t && !BAD_TITLE_RE.test(t.trim()); }
function isDisambiguationPage(p) {
  return Object.hasOwn(p.pageprops || {}, 'disambiguation') || /^topics referred to by the same term$/i.test(p.description || '');
}
function wikiPageToArticle(p, lang='en', src='wiki') {
  const guide = src === 'how';
  const desc = typeof p.description === 'string' ? stripHtml(p.description).replace(/\s+/g,' ').trim().slice(0,160) : '';
  return { id:(guide?'v':'w')+p.pageid, src, title:p.title, body:stripHtml(p.extract||''), img:p.thumbnail?.source||'',
    url:`https://${lang}.${guide?'wikivoyage':'wikipedia'}.org/wiki/${encodeURIComponent(p.title.replace(/ /g,'_'))}`, ...(desc ? {desc} : {}) };
}

// ── FETCH FUNCTIONS ────────────────────────────────────────────────────────
async function fetchVoyage() {
  const requestGen=fillGeneration;
  if (travelFilters.place || travelFilters.style) {
    if (!validTravelPlace(travelFilters.place)) {
      travelInvalid=true;travelExhausted=true;
      return [];
    }
    return fetchFilteredTravel();
  }
  const langs = [voyageLang()];
  for (const lang of langs) {
    // Random fallback — ONE Action API call for 20 candidates. The previous
    // REST approach fired 16 parallel requests per call (up to 80 per fill),
    // which tripped Wikimedia's per-IP rate limiting and killed the feed.
    const url = [`https://${lang}.wikivoyage.org/w/api.php`,'?action=query','&generator=random','&grnnamespace=0','&grnlimit=20','&prop=extracts%7Cpageimages%7Cdescription%7Cpageprops','&ppprop=disambiguation','&exintro=1','&exchars=600','&explaintext=1','&exlimit=max','&pilicense=any&piprop=thumbnail','&pithumbsize=640','&pilimit=max','&format=json','&origin=*'].join('');
    const data = await fetchOne(url);
    if(requestGen!==fillGeneration)return [];
    if (data?.query?.pages) {
      const good = Object.values(data.query.pages).filter(p => {
        if (!Number.isSafeInteger(p.pageid) || p.pageid<1 || !isValidTitle(p.title) || isDisambiguationPage(p)) return false;
        const s = stripHtml(p.extract||'').slice(0,500);
        // Same phrasebook and topic titles as worker/travel.js (this direct fallback has no categories).
        return s.length >= 40 && !/^(?:travel topics?|itineraries|Культурное наследие|Природные памятники)(?:[ :/]|$)/i.test(p.title) && !/\bphrasebooks?\b|^Sprachführer\b|^Guías? de conversación\b|^Guides? linguistiques?\b|^שיחו[ןנ]|^Frasari[oi]?\b|会話集$|^Taalgids\b|^Rozmówki\b|^Guias? de conversação\b|разговорник|会话手册|會話手冊/iu.test(p.title) && !/^Guía de \p{Ll}/u.test(p.title);
      }).slice(0,20).map(p => wikiPageToArticle(p, lang, 'how'));
      if (good.length) return good;
    }
  }
  return [];
}

// ── PREFETCH QUEUE ─────────────────────────────────────────────────────────
// Mature topics stay hidden unless the reader turns them on. Cards carry the
// Worker's and library's flag; this is the same title and description check
// (worker/mature.js) for cards that arrived without one.
const MATURE_TEXT_RE = /\b(?:porn(?:o|ography|ographic|s|stars?)?|pornogr\w*|pornodarsteller\w*|erotic (?:actor|actress|model|film|video|art|literature)|adult (?:film|video|model|entertain\w*)|sex (?:act|position|toy|worker|industry)s?|sexual (?:acts?|positions?|practices?|fetish\w*)|glamour model|playboy playmate|penthouse pet|striptease|camgirl|onlyfans|masturbat\w*|orgasm|bdsm|fellatio|cunnilingus|anal sex|oral sex|hentai)\b/i;
function hiddenMature(a) { return !showMature && (a?.mature === 1 || MATURE_TEXT_RE.test(a?.title || '') || MATURE_TEXT_RE.test(a?.desc || '')); }
// Travel guides with no photo stay out of the feed unless the reader asks for them,
// or searched for a place, where every matching guide counts.
function hiddenImageless(a) { return !showImageless && a?.src === 'how' && !a.img && !travelFilters.place; }
// Data reserve is deliberately much larger than the rendered window.
const QUEUE_MIN = 60, QUEUE_TARGET = 100, CARDS_AHEAD = 16;
let supplyTask = null, reserveTimer = null, pendingDeepGeneration = -1;
let workerBatch = Math.floor(Math.random()*64), workerCooldownUntil = 0, pendingWorkerBatch = null;
const supplyControllers = new Set(), feedSeen = new Set(), lateSupplyTasks = new Set();
const _imgCache = new Map();
let imageLoads = 0;
let imageTargets = [];
function preloadImg(url) {
  if (!url || _imgCache.has(url)) return;
  _imgCache.set(url,{url,state:'queued',attempts:0,img:null});
  // Keep active work, but release settled references from long sessions.
  for (const [key,item] of _imgCache) {
    if (_imgCache.size <= 100) break;
    if (item.state === 'loaded' || item.state === 'failed') _imgCache.delete(key);
  }
}
function pumpImageLoads() {
  if (!navigator.onLine || document.hidden) return;
  for (const url of imageTargets) {
    if (imageLoads >= 4) break;
    const item = _imgCache.get(url);
    if (!item || item.state !== 'queued') continue;
    const img = new Image();
    item.img=img;item.state='loading';item.attempts++;imageLoads++;
    img.decoding='async';img.fetchPriority='low';
    let finished=false;
    const finish = ok => {
      if(finished)return;finished=true;clearTimeout(timeout);
      img.onload=null;img.onerror=null;imageLoads--;
      item.state=ok?'loaded':'failed';
      if(!ok && item.attempts<2) {
        setTimeout(()=>{
          if(_imgCache.get(url)!==item || !imageTargets.includes(url))return;
          item.state='queued';pumpImageLoads();
        },1500);
      }
      pumpImageLoads();
    };
    const timeout=setTimeout(()=>{finish(false);img.src='';},15000);
    img.onload=()=>finish(true);img.onerror=()=>finish(false);
    img.src=url;
  }
}
const IMAGES_AT_OPENING=10,IMAGES_AHEAD=30;
let imageCardId='',imageMoves=0;
function preloadQueueImages() {
  // In reading order: the rendered cards from the current one on, then the queue.
  const cards=Array.from(document.querySelectorAll('#feed .card[data-id]'));
  const current=getCurrentFeedCard(),id=current?.dataset?.id;
  const start=Math.max(0,cards.indexOf(current));
  // A quick run can pass several cards between two calls.
  if(id&&id!==imageCardId){
    if(imageCardId)imageMoves+=Math.max(1,start-cards.findIndex(c=>c.dataset?.id===imageCardId));
    imageCardId=id;
  }
  // Many visits end within a few cards, and each photo is about 130 KB. So an
  // opening loads the first few only, and every move to a new card adds more.
  const ahead=Math.min(IMAGES_AHEAD,IMAGES_AT_OPENING+5*imageMoves);
  const photos=[...cards.slice(start).map(c=>c.querySelector('.art-img')?.getAttribute('src')),...queue.map(a=>a.img)];
  imageTargets=[...new Set(photos.filter(Boolean))].slice(0,ahead);
  for(const [url,item] of _imgCache)if(item.state==='queued'&&!imageTargets.includes(url))_imgCache.delete(url);
  imageTargets.forEach(preloadImg);
  pumpImageLoads();
}
function feedContextKey() {
  return ['topics-v5',curMode,curLang,curMode==='wiki'?depthLevel:3,curMode==='wiki'?[...curTopics,...(helpOnly()?['help'+(helpTypeQuery()?':'+helpTypeQuery():'')]:[])].sort().join(','):'',curMode==='how'?JSON.stringify(travelFilters):''].join('|');
}
function validReserveArticle(a) {
  // 20 characters is a sentence in Japanese or Chinese, and the shortest card
  // the Worker and the card library send.
  return a && /^[wv][1-9]\d{0,11}$/.test(a.id) && typeof a.title==='string' && typeof a.body==='string' && a.body.length>=20 && /^https:\/\//.test(a.url||'') && (!a.img || /^https:\/\//.test(a.img));
}
function persistFeedReserve() {
  clearTimeout(reserveTimer);
  const key=feedContextKey(),gen=fillGeneration;
  const store=()=>{
    if(gen!==fillGeneration||gen===pausedFeedGeneration)return;
    // Writing it takes a moment. Never under a moving finger or article.
    if(feedGliding||feedMotionLocked){reserveTimer=setTimeout(store,300);return;}
    const feed=document.getElementById('feed');
    const current=getCurrentFeedCard();
    const nodes=Array.from(feed.querySelectorAll('.card[data-id]'));
    const start=Math.max(0,nodes.indexOf(current));
    const ids=new Set(nodes.slice(start).map(c=>c.dataset.id));
    // Shared openings and outage stand-ins may belong to another filter.
    // Facts stay out too, because a reserve is shuffled and could pair them up.
    // Keep the last usable reserve until this feed has cards to replace it,
    // including while the Worker is asking us to retry a pending batch.
    const remaining=[...articles.filter(a=>ids.has(a.id)),...queue].filter(a=>!a.outage&&!a.sharedOpening&&!a.fact).slice(0,160);
    if(!remaining.length)return;
    const stored=lsGet('ws_feed_reserves')||{};
    stored[key]={at:Date.now(),items:remaining};
    const kept=Object.fromEntries(Object.entries(stored).sort((a,b)=>b[1].at-a[1].at).slice(0,4));
    lsSet('ws_feed_reserves',kept);
  };
  reserveTimer=setTimeout(store,200);
}
// Older copies could write a reserve while a source change was pending.
function reserveMatchesFeed(a) {
  return validReserveArticle(a)&&a.src===curMode&&(curMode!=='wiki'||!curTopics.size||curTopics.has(a.topic));
}
function restoreFeedReserve() {
  const saved=lsGet('ws_feed_reserves')?.[feedContextKey()];
  return saved && Date.now()-saved.at<7*864e5 && Array.isArray(saved.items) ? saved.items.filter(reserveMatchesFeed) : [];
}
// Only in an outage (see startStartupFallback): real cards this device saved
// for the same source and language under another depth or filter.
// A topic feed takes only cards of a selected topic, Help-only still rejects
// untagged cards (acceptSupply), and filtered travel is never relaxed.
function restoreOutageReserve() {
  if(curMode==='how'&&(travelFilters.place||travelFilters.style))return [];
  const stored=lsGet('ws_feed_reserves')||{},current=feedContextKey(),items=[];
  for(const [key,saved] of Object.entries(stored)){
    const [version,mode,lang]=key.split('|');
    if(key===current||version!=='topics-v5'||mode!==curMode||lang!==curLang||!(Date.now()-saved?.at<7*864e5)||!Array.isArray(saved.items))continue;
    for(const a of saved.items)if(reserveMatchesFeed(a))items.push(a);
  }
  return items;
}
function acceptSupply(batch,gen,randomize=true) {
  if(gen!==fillGeneration)return 0;
  let added=0;
  for(const a of randomize?shuffled(batch||[]):batch||[]) {
    if(!canQueue(a))continue;
    feedSeen.add(a.id);queue.push(a);added++;
  }
  if(added){refillAttempts=0;preloadQueueImages();persistFeedReserve();}
  return added;
}
function canQueue(a) {
  return validReserveArticle(a)&&!feedSeen.has(a.id)&&!hiddenMature(a)&&!hiddenImageless(a)
    &&(curMode!=='wiki'||!helpOnly()||matchesHelpTypes(a));
}
// The Worker answers one topic per request (/api/topics). With several topics
// selected, each answer waits in its topic's pool and the pools are dealt in
// turn, so a feed served by the Worker mixes topics like the card library
// does. No topic gets more than WORKER_MIX_LEAD cards ahead of a topic that is
// still delivering; a topic that just answered with nothing stops holding the
// others back for a minute.
const WORKER_MIX_LEAD=2,WORKER_MIX_DRY_MS=60000;
const workerMix={gen:-1,pools:new Map()};
let lastWorkerTopic='';
// While a Help or source change waits for its reset, the visible cards
// still belong to the old selection. Pause refills and reserve writes.
let pausedFeedGeneration = -1;
function mixingWorkerTopics(){return curMode==='wiki'&&curTopics.size>1;}
function workerMixPools(gen=fillGeneration){
  if(workerMix.gen!==gen){workerMix.gen=gen;workerMix.pools.clear();}
  for(const topic of curTopics)if(!workerMix.pools.has(topic))workerMix.pools.set(topic,{cards:[],dealt:0,dryUntil:0});
  return workerMix.pools;
}
// Cards not shown yet are in the queue, or in a faster topic's pool until the
// other topics catch up.
function dropWaiting(unwanted){
  queue=queue.filter(a=>!unwanted(a));
  for(const pool of workerMix.pools.values())pool.cards=pool.cards.filter(a=>!unwanted(a));
}
function workerMixLevel(pool){return pool.dealt+pool.cards.length;}
// The topic the next Worker batch asks for: the one with the fewest cards so
// far, after any that just came back empty, in rotation from the batch slot.
function nextWorkerTopic(subjects,slot){
  const first=subjects[slot%subjects.length];
  if(!mixingWorkerTopics())return first;
  const pools=workerMixPools(),now=Date.now();
  const rank=topic=>{const pool=pools.get(topic);return pool?(pool.dryUntil>now?1e9:0)+workerMixLevel(pool):1e9;};
  let best=first;
  for(let i=1;i<subjects.length;i++){const topic=subjects[(slot+i)%subjects.length];if(rank(topic)<rank(best))best=topic;}
  return best;
}
function dealWorkerTopics(gen,drain){
  if(gen!==fillGeneration)return 0;
  const pools=[...workerMixPools(gen).values()],now=Date.now();
  const live=pools.filter(pool=>pool.dryUntil<=now);
  // During a pause only the cache can answer. At the end of each scan
  // round, serve what we have even if some topics have no cached cards.
  const floor=live.length&&!drain?Math.min(...live.map(workerMixLevel)):Infinity;
  let added=0;
  for(let dealing=true;dealing;){
    dealing=false;
    for(const pool of pools)if(pool.cards.length&&pool.dealt<floor+WORKER_MIX_LEAD){queue.push(pool.cards.shift());pool.dealt++;added++;dealing=true;}
  }
  // A dry topic skips these turns. On recovery it rejoins the current
  // rotation instead of repaying a minute of missed turns in a single run.
  if(drain){
    const turn=Math.max(...pools.map(p=>p.dealt));
    for(const pool of pools)pool.dealt=turn;
  }else if(live.length)for(const pool of pools)if(pool.dryUntil>now)pool.dealt=Math.max(pool.dealt,floor);
  if(added){refillAttempts=0;preloadQueueImages();persistFeedReserve();}
  return added;
}
// Worker cards for the feed. asked names the topic of a request that was
// actually sent, so an empty answer marks that topic as dry.
function acceptWorkerSupply(batch,gen,asked='',drain=false){
  if(gen!==fillGeneration)return 0;
  if(!mixingWorkerTopics())return acceptSupply(batch,gen);
  const pools=workerMixPools(gen),askedPool=pools.get(asked),before=askedPool?.cards.length;
  for(const a of shuffled(batch||[])){
    const pool=pools.get(a?.topic);
    if(!pool||!canQueue(a))continue;
    feedSeen.add(a.id);pool.cards.push(a);
  }
  // Duplicates and filtered results cannot advance the mix. Let the other
  // topics keep serving cards until this one has something new to offer.
  if(askedPool)askedPool.dryUntil=askedPool.cards.length>before?0:Date.now()+WORKER_MIX_DRY_MS;
  return dealWorkerTopics(gen,drain);
}
// The starter pool (scripts/build-starter.mjs) is grouped by source, language
// and depth and split into shards; each visit draws one random shard of its set.
const starterShards=new Map();
function starterSets(lang=curLang){return [1,2,3,4,5].map(depth=>`wiki-${lang}-${depth}`).concat(`how-${voyageLang(lang)}`);}
// The service worker keeps one shard of each of this language's sets for
// offline openings; it fetches only the sets it doesn't hold yet.
function warmStarterPool(){
  if(!LIBRARY_LANGS.has(curLang))return;
  navigator.serviceWorker?.ready?.then(registration=>{
    starterWorker=registration.active;
    starterWorker?.postMessage({type:'starter-sets',sets:starterSets()});
  }).catch(()=>{});
}
async function starterJSON(path){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4000);
  try {const response=await fetch(path,{signal:controller.signal});return response.ok?await response.json():null;}
  catch {return null;} finally {clearTimeout(timer);}
}
function loadStarterLibrary(gen,outage=false) {
  // Never silently replace language, topic, or destination choices with English random cards.
  const lang=curMode==='how'?voyageLang():curLang;
  if(!LIBRARY_LANGS.has(lang)||curMode==='wiki'&&(curTopics.size||helpOnly())||curMode==='how'&&(travelFilters.place||travelFilters.style))return Promise.resolve([]);
  const wanted=curMode==='how'?'how-'+lang:`wiki-${lang}-${depthLevel}`;
  if(!starterShards.has(wanted))starterShards.set(wanted,(async()=>{
    const sets=(await starterJSON('/data/starter/index.json'))?.sets||{};
    // A depth without its own shards borrows Balanced cards only during an outage.
    const set=sets[wanted]>0?wanted:outage&&curMode==='wiki'&&sets[`wiki-${lang}-3`]>0?`wiki-${lang}-3`:null;
    if(!set)return null;
    const cards=await starterJSON(`/data/starter/${set}-${String(Math.floor(Math.random()*sets[set])).padStart(3,'0')}.json`);
    return Array.isArray(cards)?cards:null;
  })());
  const src=curMode;
  return starterShards.get(wanted).then(cards=>{
    if(!cards){starterShards.delete(wanted);return [];}
    if(gen!==fillGeneration)return [];
    return cards.filter(a=>a?.src===src&&validReserveArticle(a));
  });
}
// ── CARD LIBRARY ─────────────────────────────────────────────────────────────
// Prebuilt cards on cards.wikiscroll.com (scripts/build-library.mjs,
// docs/CARD-LIBRARY.md) serve every feed except filtered travel, in each
// language that has a library. Each draw is one random shard of 100 cards
// that this visit has not drawn. A thin setting borrows the nearest depth
// from the library, never the live API; a setting whose every depth is drawn
// ends on a card that says so. The Worker and the live API serve only when
// the library can't (other languages, a failure).
const LIBRARY_ROOT='https://cards.wikiscroll.com/v1/';
// Articles this device has shown, so that a small set (Popular has about 800)
// doesn't repeat itself from one visit to the next. Two Bloom filters of 8 KB:
// they answer "read before?" but hold no titles or order, and can't be read
// back as a list. About 1 unread article in 250 counts as read and only waits
// longer. New articles go into the first; once it holds READ_ROTATE it becomes
// the second, so the last 5,000 to 10,000 are remembered. This never leaves
// the device, and it chooses nothing but the order: unread before read.
const READ_BITS=65536,READ_HASHES=7,READ_ROTATE=5000;
const readRecord={raw:undefined,now:null,old:null,count:0};
function readBits(key){
  // FNV-1a, finished as in MurmurHash3, because most keys differ by a digit.
  let h=0x811c9dc5;
  for(let i=0;i<key.length;i++)h=Math.imul(h^key.charCodeAt(i),0x01000193);
  const mix=x=>{x=Math.imul(x^x>>>16,0x85ebca6b);x=Math.imul(x^x>>>13,0xc2b2ae35);return (x^x>>>16)>>>0;};
  const a=mix(h),b=mix(h^0x9e3779b9)|1;
  return Array.from({length:READ_HASHES},(_,i)=>(a+Math.imul(i,b)>>>0)%READ_BITS);
}
function addRead(key){
  let added=false;
  for(const bit of readBits(key)){const mask=1<<(bit&7);if(!(readRecord.now[bit>>3]&mask)){readRecord.now[bit>>3]|=mask;added=true;}}
  if(added)readRecord.count++;
}
// Takes up what another tab stored since. Without a record, the last articles
// in History are the ones known to be read.
function loadReadRecord(){
  let raw=null;
  try {raw=localStorage.getItem('ws_read');} catch {}
  if(raw===readRecord.raw)return;
  const filter=text=>{const bytes=Uint8Array.from(atob(text),c=>c.charCodeAt(0));if(bytes.length!==READ_BITS/8)throw Error('Read record size');return bytes;};
  readRecord.raw=raw;
  try {
    const stored=JSON.parse(raw);
    Object.assign(readRecord,{now:filter(stored.now),old:filter(stored.old),count:Number(stored.count)||0});
  } catch {
    Object.assign(readRecord,{now:new Uint8Array(READ_BITS/8),old:new Uint8Array(READ_BITS/8),count:0});
    for(const a of history)if(a?.id)addRead(savedKey(a));
  }
}
function wasRead(a){
  if(!readRecord.now)loadReadRecord();
  const bits=readBits(savedKey(a));
  return [readRecord.now,readRecord.old].some(filter=>bits.every(bit=>filter[bit>>3]&1<<(bit&7)));
}
function rememberRead(keys){
  loadReadRecord();
  for(const key of keys)addRead(key);
  if(readRecord.count>=READ_ROTATE)Object.assign(readRecord,{old:readRecord.now,now:new Uint8Array(READ_BITS/8),count:0});
  const text=filter=>btoa(String.fromCharCode(...filter)),value={v:1,count:readRecord.count,now:text(readRecord.now),old:text(readRecord.old)};
  if(lsSet('ws_read',value))readRecord.raw=JSON.stringify(value);
}
// Articles of this feed's draws that were read before, by set. They wait until
// the unread ones at the chosen depth are used up.
const readAside=new Map();
function takeReadAside(wanted){
  const taken=[];
  while(readAside.size&&taken.length<wanted)for(const [set,entry] of readAside){
    const card=entry.cards.shift();
    if(!entry.cards.length)readAside.delete(set);
    if(canQueue(card)&&taken.length<wanted)taken.push(card);
  }
  return taken;
}
const LIBRARY_LANGS=new Set(['en','es','fr','de','it','pt','ru','ja','zh','ar','hi','ko','he','nl','pl']);
// One manifest, failure pause and drawn-shard record per language.
const libraries=new Map(),libraryDraw={gen:-1,offered:false,topicCursor:0,topicVisits:0,failedGroups:0,topicPools:new Map(),manifest:null,spentTopics:new Set(),spentWaiting:new Set()};
// A filter change discards the queue, including cards fetched but never seen.
// Keep up to two full 12-topic draws in memory across all languages. A build
// change or Start over replaces the drawn sets, invalidating those entries.
const recentWikiShards=[];
let libraryExhausted=false;
// The feed that opened on articles from an earlier visit's draws (resumeUnread).
let resumedFeed=-1;
function libraryLang(){return curMode==='how'?voyageLang():curLang;}
function libraryFor(lang=libraryLang()){
  let entry=libraries.get(lang);
  if(!entry)libraries.set(lang,entry={lang,manifest:null,loadedAt:0,task:null,failedUntil:0,interrupted:false,drawn:new Map()});
  return entry;
}
// Only a dropped request can be retried early, and only for this edition.
// Keep HTTP failures, missing editions and Worker/API deadlines intact.
function retryInterruptedLibrary(){
  const library=libraries.get(libraryLang());
  if(!library?.interrupted||navigator.onLine===false)return;
  library.interrupted=false;
  library.failedUntil=0;
}
function retryFeed(){retryInterruptedLibrary();resetFeed();}
async function libraryJSON(url,ms,cache='default',controllers){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),ms);
  controllers?.add(controller);
  try {const response=await fetch(url,{signal:controller.signal,mode:'cors',credentials:'omit',cache});return response.ok?await response.json():{missing:response.status===404};}
  catch {return null;} finally {clearTimeout(timer);controllers?.delete(controller);}
}
// A new feed may reuse a pending manifest. Shards and place indexes belong
// to the draw that asked for them and can be cancelled when it goes away.
function libraryFile(url){return libraryJSON(url,6000,'default',supplyControllers);}
function libraryManifest(library,refresh=false){
  if(!refresh&&library.manifest&&Date.now()-library.loadedAt<30*6e4)return Promise.resolve(library.manifest);
  // lang.js asks for the reader's manifest while the page loads; use that answer once.
  const early=!refresh&&window.WSLibraryPrefetch?.lang===library.lang&&window.WSLibraryPrefetch.task;
  if(early)window.WSLibraryPrefetch=null;
  library.task??=(early?Promise.race([early,new Promise(resolve=>setTimeout(resolve,4000,null))]):libraryJSON(`${LIBRARY_ROOT}${library.lang}/current.json`,4000,refresh?'reload':'default')).then(data=>{
    library.task=null;
    library.interrupted=data===null;
    // A language whose first library isn't up yet is left to the Worker for a while.
    if(data?.missing&&(!refresh||!library.manifest))library.failedUntil=Date.now()+30*6e4;
    if(data?.v!==1||!data.sets||typeof data.base!=='string')return null;
    if(library.manifest?.build!==data.build)library.drawn.clear();
    library.manifest=data;library.loadedAt=Date.now();return data;
  });
  return library.task;
}
// Each family is one feed choice across depths: a topic, a Help type, or both.
// A group represents one selected topic, with its eligible Help types, if any,
// or one Help type when no topic is selected.
function libraryFamilyGroups(){
  const lang=libraryLang();
  if(!LIBRARY_LANGS.has(lang))return null;
  if(curMode==='how')return !travelFilters.place&&!travelFilters.style?[[()=>'how-'+lang]]:null;
  const topics=[...curTopics],types=helpOnly()?activeHelpTypes():[];
  if(topics.length&&types.length)return topics.map(t=>types.map(type=>d=>`topic-${lang}-${t}-help-${type}-${d}`));
  if(topics.length)return topics.map(t=>[d=>`topic-${lang}-${t}-${d}`]);
  // Each Help type is its own group, so a draw mixes the chosen types
  // instead of filling a whole shard with one of them.
  if(types.length)return types.map(type=>[d=>`help-${lang}-${type}-${d}`]);
  return [[d=>`wiki-${lang}-${d}`]];
}
function libraryFamilies(){return libraryFamilyGroups()?.flat()??null;}
function libraryShard(library,set,count,reserve=true){
  const drawn=library.drawn.get(set)||new Set();
  if(drawn.size>=count)return -1;
  let shard=Math.floor(Math.random()*count);
  for(let tries=0;drawn.has(shard)&&tries<20;tries++)shard=Math.floor(Math.random()*count);
  while(drawn.has(shard))shard=(shard+1)%count;
  if(reserve){drawn.add(shard);library.drawn.set(set,drawn);}return shard;
}
// A selected topic with nothing left at any depth drops out of the mix while
// the others carry on. Say so once per feed, as soon as the reader has passed
// the last article of that topic already waiting in the feed: ensureFeedAhead
// checks again after every landing, so the note doesn't wait for a new draw.
function noteSpentTopics(indexes){
  if(curMode!=='wiki'||!curTopics.size)return;
  const topics=[...curTopics];
  for(const index of indexes){
    const id=topics[index];
    if(TOPIC_MAP[id]&&!libraryDraw.spentTopics.has(id))libraryDraw.spentWaiting.add(id);
  }
  announceSpentTopics();
}
function announceSpentTopics(){
  const waiting=libraryDraw.spentWaiting;
  if(!waiting.size||feedGliding)return;
  // Another feed (topics, depth or language changed) draws its topics afresh.
  if(libraryDraw.gen!==fillGeneration||curMode!=='wiki'){waiting.clear();return;}
  const current=getCurrentFeedCard()?.dataset.id;
  const rest=[...articles.slice(Math.max(0,articles.findIndex(a=>a.id===current))),...queue];
  for(const id of waiting){
    if(curTopics.has(id)&&rest.some(a=>a?.topic===id))continue;
    waiting.delete(id);
    if(!curTopics.has(id))continue;
    libraryDraw.spentTopics.add(id);
    toast(`No more ${TOPIC_MAP[id].label} articles right now. Showing your other topics.`,4500);
  }
}
// Returns cards, [] when this setting has no undrawn shard left, or null when
// the library can't serve and the Worker should.
async function fetchLibraryBatch(gen,retried=false,onOpening){
  const groups=libraryFamilyGroups();
  if(!groups)return null;
  const library=libraryFor();
  if(Date.now()<library.failedUntil)return null;
  const families=groups.flat();
  const manifest=await libraryManifest(library);
  if(gen!==fillGeneration)return [];
  if(!manifest){library.failedUntil=Math.max(library.failedUntil,Date.now()+6e4);return null;}
  // A build without this feed's sets (an older library) leaves it to the Worker.
  if(!families.every(f=>Object.hasOwn(manifest.sets,f(depthLevel))))return null;
  const newFeed=libraryDraw.gen!==gen;
  if(newFeed)Object.assign(libraryDraw,{gen,offered:gen===resumedFeed,topicCursor:0,topicVisits:0});
  if(newFeed||libraryDraw.manifest!==manifest.build){
    libraryDraw.manifest=manifest.build;libraryDraw.failedGroups=0;
    libraryDraw.topicPools.clear();libraryDraw.spentTopics.clear();libraryDraw.spentWaiting.clear();
    readAside.clear();loadReadRecord();
  }
  const depths=curMode==='how'?[3]:[1,2,3,4,5].sort((a,b)=>Math.abs(a-depthLevel)-Math.abs(b-depthLevel)||b-a);
  const resume=set=>{
    const drawn=library.drawn.get(set);
    if(!drawn)return null;
    for(const entry of recentWikiShards){
      if(entry.drawn!==drawn||entry.gen===gen)continue;
      const cards=entry.cards.filter(a=>a?.src==='wiki'&&canQueue(a)&&!_viewedIds.has(savedKey(a)));
      if(cards.length)return [set,entry.shard,cards];
    }
    return null;
  };
  const record=([set,shard],cards)=>{
    const drawn=library.drawn.get(set)||new Set();
    drawn.add(shard);library.drawn.set(set,drawn);
    if(!Array.isArray(cards))return;
    // An empty or fully filtered selection has no last card to attach an
    // end notice to. Leave it to the Worker if every shard was like this.
    libraryDraw.offered ||= cards.some(a=>a?.src===curMode&&canQueue(a));
    if(curMode!=='wiki')return;
    const i=recentWikiShards.findIndex(e=>e.drawn===drawn&&e.shard===shard);
    if(i>=0)recentWikiShards.splice(i,1);
    recentWikiShards.unshift({drawn,shard,gen,cards});
    if(recentWikiShards.length>24)recentWikiShards.pop();
  };
  // Keeps the unread cards of a draw and puts the others aside. A reread
  // choice holds cards that were put aside before.
  const keepUnread=([set,shard,,reread],cards)=>{
    if(reread)return cards;
    const unread=[],read=[];
    for(const a of cards)(wasRead(a)?read:unread).push(a);
    if(read.length){const held=readAside.get(set)?.cards||[];readAside.set(set,{shard,cards:[...held,...shuffled(read)]});}
    return unread;
  };
  const again=sets=>{
    const set=sets.find(set=>readAside.get(set)?.cards.length);
    if(!set)return null;
    const {shard,cards}=readAside.get(set);readAside.delete(set);
    return [set,shard,cards,true];
  };
  const pick=(choices,reserve=true)=>{
    for(const d of depths){
      const open=choices.map(f=>f(d)).filter(set=>(manifest.sets[set]||0)>(library.drawn.get(set)?.size||0));
      if(open.length){const set=open[Math.floor(Math.random()*open.length)];return [set,libraryShard(library,set,manifest.sets[set],reserve)];}
      // Prefer fresh random shards, then unread cards at the requested depth,
      // then the nearest available depth. Each resumed shard is used once per feed.
      if(curMode==='wiki'&&d===depthLevel){
        const unread=choices.map(f=>resume(f(d))).filter(Boolean);
        if(unread.length)return unread[Math.floor(Math.random()*unread.length)];
      }
      // Everything at this depth has been read: start it again rather than
      // move the reader to a depth they didn't choose.
      const reread=again(choices.map(f=>f(d)));
      if(reread)return reread;
    }
    return null;
  };
  const fetchShard=([set,shard,unread])=>unread||libraryFile(`${LIBRARY_ROOT}${library.lang}/${manifest.base}${set}/${shard}.json`);
  // A previous feed may have prefetched a topic's last shard without showing
  // its cards. Reopen just the spent groups once when a new feed starts.
  if(newFeed)for(const group of groups){
    const sets=group.flatMap(f=>depths.map(f));
    if(sets.every(set=>(library.drawn.get(set)?.size||0)>=(manifest.sets[set]||0))){
      if(curMode==='wiki'&&group.some(f=>resume(f(depthLevel))))continue;
      for(const set of sets)library.drawn.delete(set);
    }
  }
  const end=()=>{if(!libraryDraw.offered)return null;libraryExhausted=true;return [];};
  const unavailable=interrupted=>{
    library.interrupted=interrupted;
    library.failedUntil=Date.now()+6e4;
    return null;
  };
  const renew=async()=>await libraryRenewed(library,gen)?fetchLibraryBatch(gen,true,onOpening):[];
  if(groups.length===1){
    const choice=pick(families,false);
    if(!choice)return end();
    const cards=await fetchShard(choice);
    if(gen!==fillGeneration)return [];
    if(!Array.isArray(cards)){
      if(cards?.missing&&!retried)return renew();
      return unavailable(cards===null);
    }
    record(choice,cards);
    const unread=keepUnread(choice,cards.filter(a=>a?.src===curMode));
    // An opening never waits for a second file to find something unread.
    return unread.some(canQueue)||articles.length||queue.length?unread:[...unread,...takeReadAside(QUEUE_TARGET)];
  }

  // Rotate through the selected topics in groups of at most three. Keep only
  // one shard per topic in memory, and do not mark a stale request as consumed.
  const buffers=libraryDraw.topicPools,spent=[],remaining=groups.length-libraryDraw.failedGroups;
  const choose=()=>{
    const next=[];
    for(let i=0;i<remaining&&next.length<3;i++){
      const index=(libraryDraw.topicCursor+i)%groups.length;
      const pool=buffers.get(index);
      const choice=pool?.length?null:pick(groups[index],false);
      if(pool?.length||choice)next.push({index,pool,choice});
      else spent.push(index);
    }
    return next;
  };
  const plans=choose();
  if(!plans.length){
    if(!libraryDraw.failedGroups)return end();
    libraryDraw.failedGroups=0;return unavailable(libraryDraw.interrupted);
  }
  noteSpentTopics(spent);
  let failed=0;
  if(plans.some(plan=>plan.choice)){
    const read=async plan=>{
      if(!plan.choice)return null;
      const cards=await fetchShard(plan.choice);
      if(gen===fillGeneration&&Array.isArray(cards)){
        plan.pool=shuffled(keepUnread(plan.choice,cards.filter(a=>a?.src==='wiki')));
        // Show one eligible card while slower topics load. Keep its place
        // in the mix so feedSeen skips it without giving its topic two turns.
        if(onOpening&&!articles.length&&!queue.length){
          const first=plan.pool.find(canQueue);
          if(first){libraryDraw.offered=true;onOpening(first);}
        }
      }
      return cards;
    };
    const results=await Promise.all(plans.map(read));
    if(gen!==fillGeneration)return [];
    if(!retried&&results.some(cards=>cards?.missing)){
      // A missing file may signal a new build. If the build is unchanged
      // or refresh fails, keep the healthy siblings and retry only the miss.
      const refreshed=await libraryManifest(library,true);
      if(gen!==fillGeneration)return [];
      if(refreshed&&(manifest.build!==refreshed.build||manifest.base!==refreshed.base))return fetchLibraryBatch(gen,true,onOpening);
      await Promise.all(results.map(async(cards,i)=>{
        if(cards?.missing)results[i]=await read(plans[i]);
      }));
      if(gen!==fillGeneration)return [];
    }
    for(let i=0;i<plans.length;i++){
      const cards=results[i],plan=plans[i];
      // A second 404 from the refreshed immutable build is not retryable.
      // Other errors remain eligible for a later draw.
      if(!Array.isArray(cards)&&!cards?.missing)continue;
      record(plan.choice,cards);
      if(!Array.isArray(cards))continue;
      buffers.set(plan.index,plan.pool);
    }
    // As above: an opening with nothing unread starts on articles read before.
    if(!articles.length&&!queue.length&&readAside.size&&!plans.some(p=>p.pool?.some(canQueue))){
      for(const plan of plans){
        const held=plan.choice&&readAside.get(plan.choice[0]);
        if(!held)continue;
        readAside.delete(plan.choice[0]);
        plan.pool=held.cards;buffers.set(plan.index,plan.pool);
      }
    }
    // Only pause after a full rotation fails. Other topics may still
    // have buffered cards or undrawn shards worth trying.
    if(!results.some(Array.isArray)&&!plans.some(p=>p.pool?.length)){
      // A single HTTP error keeps the entire failed rotation on backoff.
      libraryDraw.interrupted=(!libraryDraw.failedGroups||libraryDraw.interrupted)&&results.every(cards=>cards===null);
      failed=libraryDraw.failedGroups+plans.length+spent.length;
    }
  }
  libraryDraw.failedGroups=failed%groups.length;
  if(failed===groups.length)return unavailable(libraryDraw.interrupted);
  const opening=libraryDraw.topicVisits<groups.length;
  libraryDraw.topicVisits+=plans.length;
  libraryDraw.topicCursor=(plans.at(-1).index+1)%groups.length;
  // On wide selections, leave room in the opening cards for later topics.
  // Thereafter draw balanced slices, taking the rest on future refills.
  const perTopic=opening&&groups.length>3?Math.max(1,Math.floor(CARDS_AHEAD/groups.length)):Math.ceil(QUEUE_TARGET/plans.length);
  const pools=plans.filter(p=>p.pool?.length).map(p=>p.pool.splice(0,perTopic)),mixed=[];
  for(let i=0;pools.some(pool=>i<pool.length);i++){
    for(const pool of pools)if(i<pool.length)mixed.push(pool[i]);
  }
  return mixed;
}
// Trip styles come from the card library first: each style has its own set,
// and the place index lists the guides inside each place by Wikivoyage's
// breadcrumbs with their styles (scripts/build-library.mjs placeIndex,
// scripts/trip-styles.mjs). A place alone searches live, and the place index
// stands in while /api/travel can't answer (a Wikimedia or Worker failure).
// Each indexed place uses only its own list. A missing place keeps an
// independent live cursor so it cannot skip or repeat an indexed page.
const libraryTravel={key:'',rows:null,turn:0};
// Same as worker/travel.js fold and parsePlaces.
const travelFold=text=>String(text||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[’‘`´]/g,"'").replace(/[-‐–—]/g,' ').replace(/\s+/g,' ').trim();
function travelPlaceNames(input,lang=voyageLang()){
  const local={es:'o',it:'o',pt:'ou|o',fr:'ou',de:'oder',pl:'lub',ru:'или',he:'או',ar:'أو'}[lang];
  const separator=new RegExp("[,;/|、，；،]|\\s(?:or"+(local?'|'+local:'')+")\\s","iu");
  const seen=new Set(),places=[];
  for(const part of String(input||'').replace(/[’‘`´]/g,"'").split(separator)){
    // Keep a single trailing Wikivoyage qualifier, including titles like Georgia (U.S. state).
    const name=part.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s'.()-]/gu,' ').replace(/\s+/g,' ').trim();
    const clean=/^[^()]+\([^()]+\)$/u.test(name)?name:name.replace(/[().]/g,' ').replace(/\s+/g,' ').trim();
    const key=travelFold(clean);
    if(key&&!seen.has(key)){seen.add(key);places.push(clean);}
  }
  return places;
}
function travelPlaces(input,lang=voyageLang()){
  return travelPlaceNames(input,lang).map(travelFold);
}
function ambiguousTravel(name,choices=[]){
  travelInvalid={name,choices};
  travelExhausted=true;
  return [];
}
// An empty field means all places. Do not silently drop a fourth choice.
function validTravelPlace(input){
  if(!input)return true;
  const places=travelPlaces(input);
  return input.length<=80&&places.length>0&&places.length<=3;
}
function placeHash(key,files){
  let hash=0x811c9dc5;
  for(let i=0;i<key.length;i++)hash=Math.imul(hash^key.charCodeAt(i),0x01000193)>>>0;
  return hash%files;
}
// Returns guides, [] at the end (travelExhausted is set), or null when the
// library can't stand in either (an unknown place, no library, a failure).
// A file missing from the build the reader holds means a new build went live
// and the old one was removed: read the manifest again, past the browser
// cache, so the next request uses the new build. False when the feed changed.
async function libraryRenewed(library,gen){
  const previous=library.manifest;
  const refreshed=await libraryManifest(library,true);
  if(!refreshed&&library.manifest===previous)library.manifest=null;
  return gen===fillGeneration;
}
async function fetchLibraryTravel(gen,retried=false){
  const lang=voyageLang(),style=travelFilters.style||'',places=travelPlaces(travelFilters.place).slice(0,3);
  if(!LIBRARY_LANGS.has(lang))return null;
  const library=libraryFor(lang);
  if(Date.now()<library.failedUntil)return null;
  const manifest=await libraryManifest(library);
  if(gen!==fillGeneration)return [];
  if(!manifest)return null;
  // An older library tags guides with the old styles: the live search answers.
  if(style&&manifest.tripStyles!==TRIP_STYLES_VERSION)return null;
  const key=JSON.stringify([lang,manifest.build,places,style]),fits=card=>card?.src==='how'&&(!style||card.styles?.includes(style));
  const newSearch=libraryTravel.key!==key;
  if(newSearch){
    let rows=null;
    if(places.length){
      if(!(manifest.places>0))return null;
      const files=await Promise.all(places.map(place=>libraryFile(`${LIBRARY_ROOT}${lang}/${manifest.base}places/${placeHash(place,manifest.places)}.json`)));
      if(gen!==fillGeneration)return [];
      if(!retried&&files.some(file=>file?.missing))return await libraryRenewed(library,gen)?fetchLibraryTravel(gen,true):[];
      // A failed index download would turn into a short, finished result:
      // leave the search to the live/retry path until every file arrives.
      if(files.some(file=>!file||file.missing))return null;
      const lists=[];
      for(const [i,place] of places.entries()){
        const entry=files[i][place];
        if(Array.isArray(entry?.choices))return ambiguousTravel(travelPlaceNames(travelFilters.place)[i],entry.choices);
        // An older index may have guessed a region. Recheck only that
        // name live and keep other destinations from the same index.
        const guess=entry?.title&&!entry.uniqueAlias&&travelFold(entry.title)!==place;
        lists.push(guess?undefined:entry?.cards);
      }
      if(lists.every(list=>!Array.isArray(list))){libraryTravel.key='';return null;}
      // An indexed empty list really is empty. Only absent keys need a
      // Worker lookup. Keep the original spelling in the search query.
      const names=lists.some(list=>!Array.isArray(list))?travelPlaceNames(travelFilters.place,lang):[];
      rows=lists.map((list,i)=>Array.isArray(list)
        ? {cards:list.filter(fits),pos:0,offset:null}
        : {cards:[],pos:0,offset:0,place:names[i],retryAt:0});
    }
    Object.assign(libraryTravel,{key,rows,turn:0});
  }
  if(libraryTravel.rows){
    const rows=libraryTravel.rows;
    // At most one page per missing place (two at most), within the refill
    // budget. A place-only search just failed live, so serve the index first.
    for(const row of rows){
      if(row.offset===null||row.pos<row.cards.length||Date.now()<row.retryAt)continue;
      if((newSearch&&!style)||Date.now()<workerCooldownUntil||fillBudget?.remaining===0)break;
      const {data,invalid}=await travelPage(gen,lang,row.place,style,row.offset);
      if(gen!==fillGeneration||libraryTravel.key!==key)return [];
      if(invalid){travelInvalid=true;travelExhausted=true;return [];}
      if(!data){row.holdTurn=false;row.retryAt=Date.now()+1000;continue;}
      if(data.ambiguous)return ambiguousTravel(data.ambiguous);
      row.cards=(data.articles||[]).filter(a=>a?.src==='how');
      row.pos=0;
      row.offset=data.retry??data.next??null;
      // Wait one turn for an unfinished page. Repeated partial replies
      // for the same cursor must not starve the available destinations.
      row.holdTurn=data.retry!=null&&row.lastRetry!==data.retry;
      row.lastRetry=data.retry;
      row.retryAt=data.retry!=null?Date.now()+800:0;
    }
    const page=[],ids=new Set();
    // Skip duplicates within a turn. Keep the next turn across page
    // boundaries, including when a live cursor needs its next page.
    let idle=0;
    while(page.length<30&&idle<rows.length){
      const row=rows[libraryTravel.turn];
      if(row.pos===row.cards.length&&row.offset!==null&&Date.now()>=workerCooldownUntil
        &&(row.holdTurn||page.length&&Date.now()>=row.retryAt))break;
      libraryTravel.turn=(libraryTravel.turn+1)%rows.length;
      idle++;
      while(row.pos<row.cards.length){
        const card=row.cards[row.pos++];
        if(ids.has(card.id)||feedSeen.has(card.id))continue;
        ids.add(card.id);page.push(card);idle=0;
        break;
      }
    }
    travelExhausted=rows.every(row=>row.pos===row.cards.length&&row.offset===null);
    return page;
  }
  // A trip style alone: undrawn shards of that style's own set.
  const set=`how-${lang}-${style}`;
  if(!Object.hasOwn(manifest.sets,set))return null;
  const count=manifest.sets[set];
  // Returning to an exhausted style starts another pass. Keep partial draws
  // and never restart automatically while paging through the same search.
  if(newSearch&&library.drawn.get(set)?.size>=count)library.drawn.delete(set);
  for(let tries=0;tries<3;tries++){
    const shard=libraryShard(library,set,count,false);
    if(shard<0){travelExhausted=true;return [];}
    const cards=await libraryFile(`${LIBRARY_ROOT}${lang}/${manifest.base}${set}/${shard}.json`);
    if(gen!==fillGeneration)return [];
    if(!Array.isArray(cards)){
      if(cards?.missing&&!retried)return await libraryRenewed(library,gen)?fetchLibraryTravel(gen,true):[];
      return null;
    }
    const drawn=library.drawn.get(set)||new Set();
    drawn.add(shard);library.drawn.set(set,drawn);
    const found=cards.filter(card=>card?.src==='how');
    if(found.length)return found;
  }
  return [];
}
// The library has no more cards for these settings: say so and offer a next step.
function showLibraryEnd(){
  const feed=document.getElementById('feed');
  if(feed.querySelector('.library-end'))return;
  const card=document.createElement('div');card.className='card library-end';
  // Every depth is drawn by now, so name the setting, not the depth.
  const what=curMode==='how'?'travel guide':helpOnly()&&curTopics.size?'article in these topics that needs this help':helpOnly()?'article that needs this help':curTopics.size?'article in these topics':'article';
  card.innerHTML=`<div class="err"><div class="err-ico">${uiIcon('discovery')}</div><h2 class="err-ttl">You’re all caught up</h2><div class="err-msg">You’ve seen every ${what} in the current library.</div><div class="travel-end-actions"></div></div>`;
  const actions=card.querySelector('.travel-end-actions'),add=(label,run)=>{const b=document.createElement('button');b.type='button';b.className='err-btn';b.textContent=label;b.onclick=run;actions.append(b);};
  add('Start over',()=>{libraryFor().drawn.clear();resetFeed();});
  if(curMode==='wiki')add('Change settings',()=>{const desktop=document.getElementById('settingsBtn')?.offsetParent!==null;if(desktop)openSettings();else openBurger();});
  feed.appendChild(card);
}
function startStartupFallback(gen,outage=false) {
  // Online visits wait for their own fresh draw. A quick shared starter or
  // restored batch would give different readers the same small opening pool.
  // Only an outage opens it online, reported by the Worker or found by boot()
  // when nothing answers: then a known reserve beats an empty feed, and live
  // cards follow on recovery.
  if(!outage&&navigator.onLine!==false)return Promise.resolve();
  return new Promise(resolve=>setTimeout(async()=>{
    try {
      // An offline reserve can follow a shared opening. The pending link
      // gate still holds these cards until the link resolves or is dismissed.
      const needsFeed=()=>gen===fillGeneration&&gen!==pausedFeedGeneration&&!articles.some(a=>!a.sharedOpening);
      if(!needsFeed())return;
      // Preferences may have changed since this reserve was written.
      let backup=restoreFeedReserve().filter(canQueue),standIn=false;
      if(!backup.length&&outage){backup=restoreOutageReserve().filter(canQueue);standIn=true;}
      if(!backup.length)backup=await loadStarterLibrary(gen,outage);
      if(standIn)backup=backup.map(a=>({...a,outage:true}));
      if(!needsFeed())return;
      const recent=new Set(history.map(savedKey));
      const shuffledBackup=shuffled(backup);
      const unseen=shuffledBackup.filter(a=>!recent.has(savedKey(a)));
      const seen=shuffledBackup.filter(a=>recent.has(savedKey(a)));
      acceptSupply([...unseen,...seen],gen,false);ensureFeedAhead();
    } catch {} finally {resolve();}
  },0));
}
function retryAfterMillis(value){
  if(value==null||value==='')return 5000;
  const seconds=Number(value),date=Date.parse(value);
  return Math.max(1000,Number.isFinite(seconds)?seconds*1000:Number.isFinite(date)?date-Date.now():5000);
}
// Upstream pauses belong to one Wikimedia edition. Actual Worker/IP limits
// remain global; switching source must not bypass them.
// workerOutages: sources whose pause the Worker blamed on Wikimedia (upstream_*).
const workerSourceCooldowns=new Map(),workerOutages=new Map();let workerGlobalCooldownUntil=0;
function workerSourceKey(mode=curMode,lang=mode==='how'?voyageLang():curLang){return mode+'|'+lang;}
function restoreWorkerCooldown(){
 const now=Date.now();for(const [key,until] of workerSourceCooldowns)if(until<=now)workerSourceCooldowns.delete(key);
 workerCooldownUntil=Math.max(workerGlobalCooldownUntil,workerSourceCooldowns.get(workerSourceKey())||0);
}
async function noteWorkerCooldown(response,gen,key,payload){
 const delay=retryAfterMillis(response.headers.get('Retry-After'));let code='';
 try{code=(payload||await response.json()).code||'';}catch{}
 if(gen!==fillGeneration)return null;
 if(code.startsWith('upstream_'))globalThis.WSFeedStatus?.waiting();
 const until=Date.now()+delay;
 if(code.startsWith('upstream_')){workerOutages.set(key,Math.max(workerOutages.get(key)||0,until));if(!articles.length&&!queue.length)startStartupFallback(gen,true);}
 if(response.status===429||code==='work_rate_limited')workerGlobalCooldownUntil=Math.max(workerGlobalCooldownUntil,until);
 else workerSourceCooldowns.set(key,Math.max(workerSourceCooldowns.get(key)||0,until));
 restoreWorkerCooldown();
 if(code==='upstream_rate_limited'&&pendingWorkerBatch&&key===workerSourceKey(pendingWorkerBatch.params.get('mode'),pendingWorkerBatch.params.get('lang'))){pendingWorkerBatch.cacheRecovery=true;pendingWorkerBatch.cachedScan??=0;}
 return {delay,code};
}
// During a cooldown, only cache recovery can complete a topic rotation.
// A late upstream pause may have no pending foreground request to scan.
function shouldDrainWorkerMix(){
  if(!mixingWorkerTopics())return false;
  const now=Date.now();
  if(now<workerGlobalCooldownUntil)return true;
  const canScan=pendingWorkerBatch?.cacheRecovery&&(pendingWorkerBatch.cachedScan||0)<8;
  return !canScan&&now<(workerOutages.get(workerSourceKey())||0);
}
// An outage can return a complete cache window with HTTP 200 and Retry-After.
function workerAnswerPaused(data){
  return data.partial&&['upstream_rate_limited','work_rate_limited'].includes(data.code)
    ||data.cached_only&&['upstream_rate_limited','upstream_timeout','upstream_unavailable'].includes(data.code);
}
async function fetchWorkerBatch(gen) {
  lastWorkerTopic='';
  if(Date.now()<workerCooldownUntil){
    // A global limit also applies to cache scans from an earlier upstream pause.
    if(pendingWorkerBatch&&Date.now()<workerGlobalCooldownUntil)pendingWorkerBatch.cacheRecovery=false;
    if(pendingWorkerBatch?.cacheRecovery&&articles.length)return fetchCachedSupply(pendingWorkerBatch,gen);
    // A feed opened or switched during a known outage (a new depth or filter
    // on the same source) gets the outage stand-ins without another request.
    if(!articles.length&&!queue.length&&(workerOutages.get(workerSourceKey())||0)>Date.now())startStartupFallback(gen,true);
    return [];
  }
  const controller=new AbortController();supplyControllers.add(controller);
  const subjects=curMode==='wiki'?[...curTopics]:[];
  const help=curMode==='wiki'&&helpOnly();
  const topical=subjects.length>0||help;
  const timer=setTimeout(()=>controller.abort(),topical?28000:7500);
  const context=feedContextKey();
  if(!pendingWorkerBatch||pendingWorkerBatch.context!==context||Date.now()-pendingWorkerBatch.startedAt>=30000){
    const slot=workerBatch++%64;
    const params=new URLSearchParams({mode:curMode,lang:curMode==='how'?voyageLang():curLang,n:'40',depth:String(curMode==='wiki'?depthLevel:3),batch:String(slot)});
    if(!articles.length&&!queue.length){
      // Ephemeral per-draw randomness, never a stored visitor identifier.
      const bytes=crypto.getRandomValues(new Uint8Array(16));
      params.set('draw',Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join(''));
    }
    if(subjects.length){params.set('topic',nextWorkerTopic(subjects,slot));if(help)params.set('help','1');}
    else if(help)params.set('topic','help');
    if(help && helpTypeQuery())params.set('needs',helpTypeQuery());
    pendingWorkerBatch={context,params,startedAt:Date.now(),failures:0};
  }
  const pending=pendingWorkerBatch,params=pending.params;
  lastWorkerTopic=params.get('topic')||'';
  try {
    const response=await fetch((topical?'/api/topics?':'/api/articles?')+params,{signal:controller.signal,cache:'no-store'});
    if(gen!==fillGeneration)return [];
    supplyUnreachable=false;
    if(!response.ok){
      if(response.status===429||response.status===503){
        const pause=await noteWorkerCooldown(response,gen,workerSourceKey(params.get('mode'),params.get('lang')));
        if(!pause)return [];const {delay,code}=pause;
        // A genuine long server cooldown is not a hung-batch timeout.
        if(delay>=30000)pending.startedAt+=delay;
        pending.cacheRecovery=code==='upstream_rate_limited';pending.cachedScan=0;
      }
      else if(pendingWorkerBatch===pending)pendingWorkerBatch=null;
      return [];
    }
    const data=await response.json();
    if(gen!==fillGeneration)return [];
    if(workerAnswerPaused(data)){
      const pause=await noteWorkerCooldown(response,gen,workerSourceKey(params.get('mode'),params.get('lang')),data);
      if(pause?.delay>=30000)pending.startedAt+=pause.delay;
      // /api/articles already scanned the first eight slots for this request.
      if(data.cached_only){pending.cacheRecovery=true;pending.cachedScan=1;}
      return Array.isArray(data.articles)?data.articles:[];
    }
    if(data.partial&&topical){
      const ids=(data.articles||[]).map(a=>a.id).sort().join('|');
      pending.repeatedPartial=ids===pending.partialIds?(pending.repeatedPartial||0)+1:0;pending.partialIds=ids;
    }
    if(data.partial&&(!topical||pending.repeatedPartial>=2)){
      if(lateSupplyTasks.size<2)collectLateSupply(pending,gen);
      // The original job still finishes/caches its remainder. Full recovery
      // lanes must never force the foreground back to a slow old batch.
      if(pendingWorkerBatch===pending)pendingWorkerBatch=null;
    }
    if(!data.partial&&pendingWorkerBatch===pending)pendingWorkerBatch=null;
    return Array.isArray(data.articles)?data.articles:[];
  } catch {
    if(gen!==fillGeneration)return [];
    supplyUnreachable=true;
    if(++pending.failures>=2&&pendingWorkerBatch===pending)pendingWorkerBatch=null;
    return [];
  } finally {clearTimeout(timer);supplyControllers.delete(controller);}
}
// Reuse complete edge batches while upstream is paused; cached=1 guarantees
// the Worker performs cache reads only. Never use this for a fresh opening.
async function fetchCachedSupply(pending,gen){
 if((pending.cachedScan||0)>=8)return [];
 const params=new URLSearchParams(pending.params);params.delete('draw');params.delete('resume');params.set('cached','1');
 const scan=pending.cachedScan||0;pending.cachedScan=scan+1;
 // Share the same eight cache windows across the selected topics. Keep
 // the original pending request intact for its live retry after the pause.
 const topics=curTopics.size>1&&curTopics.has(params.get('topic'))?[...curTopics]:[];
 if(topics.length)params.set('topic',topics[(topics.indexOf(params.get('topic'))+scan)%topics.length]);
 const windowIndex=topics.length?Math.floor(scan/topics.length):scan;
 params.set('batch',String((Number(params.get('batch'))+windowIndex*8)%64));
 const controller=new AbortController();supplyControllers.add(controller);const timer=setTimeout(()=>controller.abort(),3000);
 try{
  const response=await fetch((params.has('topic')?'/api/topics?':'/api/articles?')+params,{signal:controller.signal,cache:'no-store'});
  if(gen!==fillGeneration)return [];
  if(!response.ok){pending.cacheRecovery=false;if(response.status===429||response.status===503)await noteWorkerCooldown(response,gen,workerSourceKey(params.get('mode'),params.get('lang')));return [];}
  const data=await response.json();return data.cached_only&&Array.isArray(data.articles)?data.articles:[];
 }catch{return [];}finally{clearTimeout(timer);supplyControllers.delete(controller);}
}
// Recover unfinished random batches without blocking the next fresh refill.
// Two background lanes at most; source resets abort every associated request.
function collectLateSupply(pending,gen) {
  const active=()=>gen===fillGeneration&&pending.context===feedContextKey();
  const token={gen};lateSupplyTasks.add(token);
  const params=new URLSearchParams(pending.params);if(!params.has('topic'))params.set('resume','1');
  (async()=>{
    for(let attempt=0;attempt<5&&active();attempt++){
      if(Date.now()<workerCooldownUntil)return;
      const controller=new AbortController();supplyControllers.add(controller);
      const timer=setTimeout(()=>controller.abort(),params.has('topic')?10000:7500);
      try{
        const response=await fetch((params.has('topic')?'/api/topics?':'/api/articles?')+params,{signal:controller.signal,cache:'no-store'});
        if(!active())return;
        if(!response.ok){
          if(response.status===429||response.status===503)await noteWorkerCooldown(response,gen,workerSourceKey(params.get('mode'),params.get('lang')));
          return;
        }
        const data=await response.json();
        if(!active())return;
        acceptWorkerSupply(data.articles,gen);ensureFeedAhead();
        if(workerAnswerPaused(data)){await noteWorkerCooldown(response,gen,workerSourceKey(params.get('mode'),params.get('lang')),data);return;}
        if(!data.partial)return;
      }catch{return;}finally{clearTimeout(timer);supplyControllers.delete(controller);}
    }
  })().finally(()=>{
    lateSupplyTasks.delete(token);
    if(!active())return;
    // A background reply can be the last request before a long cooldown.
    if(Date.now()<workerCooldownUntil&&gen!==pausedFeedGeneration&&shouldDrainWorkerMix()&&dealWorkerTopics(gen,true))ensureFeedAhead();
    if(queue.length<QUEUE_MIN)scheduleRefill();
  });
}
function fillQueue() {
  const gen=fillGeneration,active=()=>gen===fillGeneration&&gen!==pausedFeedGeneration;
  if(!active())return Promise.resolve();
  if(supplyTask?.gen===gen)return supplyTask.promise;
  if(queue.length>=QUEUE_TARGET)return Promise.resolve();
  const task={gen,promise:null};supplyTask=task;
  task.promise=(async()=>{
    const budget={remaining:5};fillBudget=budget;
    const topical=curMode==='wiki'&&(curTopics.size>0||helpOnly());
    const useWorker=curMode==='wiki'||!travelFilters.place&&!travelFilters.style;
    const direct=curMode==='wiki'?fetchWikiRandom:fetchVoyage;
    const onOpening=card=>{if(active()&&acceptSupply([card],gen,false))ensureFeedAhead();};
    let requests=0;
    try {
      while(active()&&queue.length<QUEUE_TARGET&&requests++<5){
        let added=0;
        const shelf=libraryExhausted?[]:libraryFamilies()&&Date.now()>=libraryFor().failedUntil?await fetchLibraryBatch(gen,false,onOpening):null;
        if(!active())return;
        if(shelf){
          // A draw across several topics or Help types arrives already interleaved.
          added=acceptSupply(shelf,gen,!(libraryFamilyGroups()?.length>1));ensureFeedAhead();
          // Files with nothing unread can wait until the queue runs down.
          if(libraryExhausted||!added&&queue.length>=QUEUE_MIN)break;
          continue;
        }
        if(useWorker){
          const cached=mixingWorkerTopics()&&articles.length&&Date.now()<workerCooldownUntil&&pendingWorkerBatch?.cacheRecovery?pendingWorkerBatch:null;
          const batch=await fetchWorkerBatch(gen);
          if(!active())return;
          const drain=Date.now()<workerCooldownUntil&&shouldDrainWorkerMix()||cached?.cachedScan%curTopics.size===0;
          added=acceptWorkerSupply(batch,gen,lastWorkerTopic,drain);
          // Mixed topics: cards can wait for a topic not asked yet, so ask it next.
          if(!added&&mixingWorkerTopics()&&(lastWorkerTopic||cached?.cacheRecovery&&cached.cachedScan<8))continue;
        }
        if(!active())return;
        // Filtered travel can still use indexed guides during a cooldown.
        // travelPage checks the Worker's deadline before any live request.
        const ownServer=curMode==='how'&&!useWorker;
        if(!added&&!topical&&!pendingWorkerBatch&&(ownServer||budget.remaining>0&&Date.now()>=workerCooldownUntil&&Date.now()>=apiCooldownUntil)){
          const cards=await direct();
          if(!active())return;
          added=acceptSupply(cards,gen,!topical&&!(ownServer&&travelFilters.place));
        }
        if(!active())return;
        // Render each successful batch immediately, not after a chain of API calls.
        ensureFeedAhead();
        if(!added)break;
      }
      // Nearly everything here has been read. Rather than download file after
      // file for the last unread articles, fill up with ones read before.
      if(active()&&queue.length<QUEUE_MIN&&readAside.size&&acceptSupply(takeReadAside(QUEUE_MIN-queue.length),gen,false))ensureFeedAhead();
    } finally {
      if(fillBudget===budget)fillBudget=null;
      if(supplyTask===task){supplyTask=null;}
      if(active()&&queue.length<QUEUE_MIN)scheduleRefill();
      if(active())syncTravelEnd();
    }
  })();
  return task.promise;
}

let refillTimer=null,refillAttempts=0;
function scheduleRefill() {
  if(libraryExhausted)return;
  if(curMode==='how'&&(travelFilters.place||travelFilters.style)&&travelExhausted)return;
  if(refillTimer||!navigator.onLine||document.hidden)return;
  const gen=fillGeneration;
  const pause=workerCooldownUntil-Date.now();
  const recoverable=pendingWorkerBatch?.cacheRecovery&&articles.length&&(pendingWorkerBatch.cachedScan||0)<8;
  // Retry at the server's deadline, not a backoff tick up to ten seconds later.
  const delay=pause>0&&!recoverable?pause+50:Math.max(350,Math.min(10000,700*Math.pow(1.6,refillAttempts++)));
  refillTimer=setTimeout(async()=>{
    refillTimer=null;if(gen!==fillGeneration)return;
    await fillQueue();if(gen!==fillGeneration)return;
    ensureFeedAhead();
    if(queue.length<QUEUE_MIN)scheduleRefill();
  },delay);
}
window.addEventListener('online',()=>{refillAttempts=0;retryInterruptedLibrary();restoreWorkerCooldown();preloadQueueImages();fillQueue();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){ensureFeedAhead();preloadQueueImages();fillQueue();}});
function flushQueue(n=8) {
  const batch=withFacts(withTodaySurprises(queue.splice(0,n)));
  if(batch.length){
    globalThis.WSFeedStatus?.recovered();
    document.getElementById('spinner')?.remove();
    document.querySelectorAll('#feed .err').forEach(e=>e.closest('.card')?.remove());
    articles.push(...batch);batch.forEach(renderCard);
    if(!hinted&&articles.length>=2){hinted=true;window.WSDiscoveryHint?.show({swipe:swipeEnabled});}
    persistFeedReserve();
  }
  preloadQueueImages();
  return batch.length;
}
// `limit` caps how many articles one call builds (a top-up during a glide).
function ensureFeedAhead(limit=Infinity) {
  if(pendingDeepGeneration===fillGeneration)return;
  const feed=document.getElementById('feed');
  const cards=Array.from(feed.querySelectorAll('.card[data-id]'));
  const current=getCurrentFeedCard();
  const ahead=cards.length-Math.max(0,cards.indexOf(current))-1;
  if(ahead<CARDS_AHEAD&&queue.length)flushQueue(Math.min(queue.length,CARDS_AHEAD-ahead,limit));
  if(queue.length<QUEUE_MIN&&!supplyTask)scheduleRefill();
  syncTravelEnd();
  announceSpentTopics();
  persistFeedReserve();
}
// A filtered travel feed that has run out ends on a card (features.js). Once
// the reader chooses to continue, the card goes away when new guides arrive.
function syncTravelEnd() {
  if(libraryExhausted&&!queue.length&&articles.length)showLibraryEnd();
  const ended=curMode==='how'&&(travelFilters.place||travelFilters.style)&&travelExhausted&&!queue.length&&!supplyTask;
  if(!ended&&!travelContinuing)return;
  if(ended&&!articles.length){
    // Boot handles the initial empty result. A later retry must replace only
    // the waiting card, never a shared article's separate recovery actions.
    const waiting=document.querySelector('#feed .feed-error');
    if(!waiting)return;
    waiting.remove();
  }
  const end=document.querySelector('#feed .travel-end');
  if(travelContinuing&&end?.nextElementSibling?.matches('.card[data-id]')){end.remove();travelContinuing=false;return;}
  if(ended&&(!end||travelContinuing)){travelContinuing=false;showTravelEnd();}
}
// Look ahead on every scroll, including trackpad flings that leap over observers.
let supplyScrollFrame=0;
document.getElementById('feed').addEventListener('scroll',()=>{
  if(supplyScrollFrame||feedGliding)return;
  supplyScrollFrame=requestAnimationFrame(()=>{supplyScrollFrame=0;ensureFeedAhead();});
},{passive:true});

// ── FEED GEOMETRY / DOM PRUNING ─────────────────────────────────────────────
// Use card layout positions, not window.innerHeight: mobile browser chrome
// can change viewport height while scrolling, and the feed may be offset.
let feedMotionLocked = false;
// True while the vertical pager glides. Heavy feed work waits for the landing.
let feedGliding = false;
// Whether the feed is still visibly on its way. The pager fills this in.
let feedAdrift = () => false;
// The article the pager last sent the feed to. Resizes keep it in view even
// before its scroll event arrives.
let feedPagerCard = null;
function feedCardTop(card) {
  const feed = document.getElementById('feed');
  const layoutTop = el => { let top = 0; for (let node = el; node; node = node.offsetParent) top += node.offsetTop || 0; return top; };
  return layoutTop(card) - layoutTop(feed);
}
function getCurrentFeedCard(selector = '.card[data-id]') {
  const feed = document.getElementById('feed');
  const cards = feed.querySelectorAll(selector);
  const y = feed.scrollTop, height = feed.clientHeight;
  // A normal feed has one card per page. Check the two layout positions
  // around the finger each time so resizes and pruning need no cached index.
  if (height > 0) {
    const i = Math.floor(y / height), top = i * height;
    const current = cards[i], next = cards[i + 1];
    if (current && feedCardTop(current) === top && (!next || feedCardTop(next) === top + height))
      return next && y - top > height / 2 ? next : current;
  }
  // Gaps, fractional heights and special cards can break the regular spacing.
  let nearest = null, distance = Infinity;
  for (const card of cards) {
    const delta = Math.abs(feedCardTop(card) - y);
    if (delta < distance) { nearest = card; distance = delta; }
  }
  return nearest;
}
// The pager also asks for this while the feed is moving (`moving`), in a run of
// quick flicks. It fills the feed itself then.
function pruneOldCards(moving = false) {
  if (!moving && (feedMotionLocked || feedGliding)) return;
  const feed = document.getElementById('feed');
  const cards = Array.from(feed.querySelectorAll('.card[data-id]'));
  const anchor = getCurrentFeedCard();
  const removeCount = Math.max(0, cards.indexOf(anchor) - 12);
  if (!anchor || !removeCount) return;
  const anchorOffset = feedCardTop(anchor) - feed.scrollTop;
  const oldAnchor = feed.style.overflowAnchor, oldSnap = feed.style.scrollSnapType;
  feed.style.overflowAnchor = 'none';
  feed.style.scrollSnapType = 'none';
  cards.slice(0, removeCount).forEach(card => card.remove());
  // Retire full article payloads with their DOM cards. Saved articles and the
  // lightweight seen IDs have their own stores, so long sessions stay fast
  // without allowing previously seen cards back into the supply.
  const retainedIds = new Set(cards.slice(removeCount).map(card => card.dataset.id));
  articles = articles.filter(article => retainedIds.has(article.id));
  // Preserve the exact visible card, regardless of native scroll anchoring.
  feed.scrollTop = feedCardTop(anchor) - anchorOffset;
  feed.style.overflowAnchor = oldAnchor;
  feed.style.scrollSnapType = oldSnap;
  if (!moving) ensureFeedAhead();
}
let pruneTimer = null;
document.getElementById('feed').addEventListener('scroll', () => {
  clearTimeout(pruneTimer);
  pruneTimer = setTimeout(() => pruneOldCards(), 400);
}, {passive:true});

// ── BOOT ───────────────────────────────────────────────────────────────────
// Opening text of a Wikivoyage guide that has no introduction. Same rules as
// leadFromText in worker/extracts.js (a test keeps the two identical).
const LEAD_HEADING = /^\s*=+[^=].*=+\s*$/;
// "Tokio - la moderna capital…": a list entry, not prose.
const LEAD_LIST_ENTRY = /^[^.!?。！？]{1,60}\s[-–—:]\s/;
const LEAD_SENTENCE_END = /[.!?。！？…]["'”’»)]*$/u;
// Chinese, Japanese and Korean say as much in far fewer characters.
const LEAD_CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
const leadMinimum = text => LEAD_CJK.test(text) ? 25 : 60;

function leadFromText(text) {
  const paragraphs = [];
  let current = [];
  const flush = () => { if (current.length) paragraphs.push(current.join(' ')); current = []; };
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line || LEAD_HEADING.test(line)) { flush(); continue; }
    if (LEAD_LIST_ENTRY.test(line)) { flush(); continue; }
    current.push(line);
  }
  flush();
  let lead = '';
  for (let p of paragraphs) {
    p = p.replace(/\s+/g, ' ').trim();
    // A paragraph that leads into a list ("…the regions are:") loses that sentence.
    if (/[:：]$/.test(p)) p = p.replace(/[^.!?。！？]*[:：]$/u, '').trim();
    if (p.length < leadMinimum(p) || !/[.!?。！？]/u.test(p)) continue;
    lead = lead ? lead + ' ' + p : p;
    if (lead.length >= 300) break;
  }
  return lead.length >= leadMinimum(lead) && LEAD_SENTENCE_END.test(lead) ? lead : lead.replace(/[^.!?。！？]*$/u, '').trim();
}
async function resolveDeepLink(params, gen) {
  const aid = params.get('a');
  // Omitting lang means English. An explicit unsupported edition must never
  // open an unrelated page with the same number in another language.
  const lang = params.get('lang') ?? 'en';
  if (!/^[wv][1-9]\d{0,11}$/.test(aid) || !LANGS.some(l => l.c === lang)) return null;
  const guide = aid[0] === 'v', pageid = Number(aid.slice(1));
  if (guide && !VOYAGE_LANGS.has(lang)) return null;
  const src = guide ? 'how' : 'wiki';
  const domain = `${lang}.${guide ? 'wikivoyage' : 'wikipedia'}.org`;
  const matches = url => {
    try {
      const u = new URL(url);
      return u.origin === 'https://' + domain && (!u.searchParams.has('curid') || u.searchParams.get('curid') === String(pageid));
    } catch { return false; }
  };
  if (navigator.onLine !== false) {
    const p = await sharedPage(domain, pageid, 'prop=extracts%7Cpageimages%7Cinfo%7Cdescription&exintro=1&explaintext=1&pilicense=any&piprop=thumbnail&pithumbsize=960&inprop=url', 8000);
    if (gen !== fillGeneration) return null;
    if (typeof p?.title === 'string' && p.title.trim() && (!p.fullurl || matches(p.fullurl))) {
      let body = stripHtml(p.extract || '').trim();
      // Short CJK guide introductions are also valid in the travel feed.
      const readable = text => text.length >= (guide && LEAD_CJK.test(text) ? 20 : 30);
      if (guide && !readable(body)) {
        const full = await sharedPage(domain, pageid, 'prop=extracts&explaintext=1&exsectionformat=wiki&exchars=1200', 6000);
        if (gen !== fillGeneration) return null;
        body = leadFromText(full?.extract);
      }
      if (readable(body)) {
        const desc = typeof p.description === 'string' ? stripHtml(p.description).slice(0,160) : '';
        const url = p.fullurl || `https://${domain}/wiki/${encodeURIComponent(p.title.replace(/ /g,'_'))}`;
        const cached = guide && document.head?.getAttribute(`data-guide-photo-${lang}-${aid}`);
        const img = p.thumbnail?.source || (/^https:\/\/(?:upload|thumb)\.wikimedia\.org\//.test(cached) ? cached : '');
        return {article:{id:aid, src, title:p.title, body, img, url, ...(desc ? {desc} : {})}};
      }
    }
  }
  // Use the normal hydration path, including its removal markers and re-keying.
  // A blocked database must not trap the reader on the loading screen.
  const key = lang === 'en' ? aid : lang + ':' + aid;
  if (!liked.has(key)) {
    let timer;
    try { await Promise.race([savedReady, new Promise(resolve => { timer = setTimeout(resolve, 2000); })]); }
    catch { return null; }
    finally { clearTimeout(timer); }
  }
  const copy = liked.get(key);
  if (copy?.id !== key || copy.src !== src || !matches(copy.url) ||
      typeof copy.title !== 'string' || !copy.title.trim() || typeof copy.body !== 'string' || !copy.body.trim()) return null;
  return {article:{...copy, id:aid}, saved:true};
}

async function openSharedArticle(params, gen, card) {
  if (gen !== fillGeneration || pendingDeepGeneration !== gen) return false;
  const result = await resolveDeepLink(params, gen).catch(() => null);
  if (gen !== fillGeneration || pendingDeepGeneration !== gen) return false;
  document.getElementById('spinner')?.remove();
  if (!result) {
    if (card) {
      card.querySelector('.shared-retry').disabled = false;
      return false;
    }
    card = document.createElement('div');
    card.className = 'card shared-error';
    card.innerHTML = `<div class="err"><h2 class="err-ttl">Could not open the shared article</h2><div class="travel-end-actions"><button type="button" class="err-btn shared-retry">Try again</button><button type="button" class="err-btn shared-continue">Continue browsing</button></div></div>`;
    const retry = card.querySelector('.shared-retry');
    retry.onclick = () => {
      retry.disabled = true;
      return openSharedArticle(params, gen, card);
    };
    card.querySelector('.shared-continue').onclick = () => {
      if (gen !== fillGeneration || pendingDeepGeneration !== gen) return;
      // Keep the cards already fetched, or restart normally for offline reserves.
      if (!queue.length || retry.disabled) return resetFeed();
      pendingDeepGeneration = -1;
      card.remove();
      ensureFeedAhead();
      warmStarterPool();
    };
    document.getElementById('feed').appendChild(card);
    return false;
  }
  card?.remove();
  const {article} = result;
  Object.defineProperty(article, 'sharedOpening', {value:true});
  dropWaiting(a => a.id === article.id);
  feedSeen.add(article.id);
  articles.unshift(article);
  renderCard(article);
  toast(result.saved ? 'Opened saved copy' : 'Opened shared article');
  pendingDeepGeneration = -1;
  ensureFeedAhead();
  if (card) warmStarterPool();
  return true;
}

// Shared targets are independent of the feed's language, filters and request
// budget. Resetting the feed still cancels their requests.
async function sharedPage(domain, pageid, query, timeout) {
  const controller = new AbortController();
  supplyControllers.add(controller);
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(`https://${domain}/w/api.php?action=query&format=json&origin=*&pageids=${pageid}&${query}`, {signal:controller.signal});
    if (!response.ok) return null;
    const p = (await response.json())?.query?.pages?.[pageid];
    return p && p.missing === undefined && p.ns === 0 && p.pageid === pageid ? p : null;
  } catch { return null; }
  finally { clearTimeout(timer); supplyControllers.delete(controller); }
}

async function boot() {
  const gen=fillGeneration;
  const params=new URLSearchParams(location.search);
  const deepRequested=gen===0&&params.has('a');
  if(deepRequested){
    pendingDeepGeneration=gen;
    // Keep the target in this startup's retry action even after URL cleanup.
    try { window.history.replaceState({}, '', window.location.pathname); } catch {}
  }
  if(gen===0&&!deepRequested)resumeUnread(gen);
  const fallback=startStartupFallback(gen);
  const supply=fillQueue();
  try {
    if(deepRequested){
      // A failed prefetch must not dismiss the shared-link recovery card.
      supply.catch(error=>console.warn('Feed prefetch',error));
      if(!await openSharedArticle(params,gen))return;
    }
    await Promise.all([fallback,supply]);
    warmStarterPool();
    if(gen!==fillGeneration)return;
    ensureFeedAhead();
    // Connected, but nothing answered: the cards this device holds beat an
    // empty feed, as in an outage the Worker reports.
    // A travel index can still give a definitive empty answer after a failed live search.
    if(supplyUnreachable&&!travelExhausted&&articles.every(a=>a.sharedOpening)){
      await startStartupFallback(gen,true);
      if(gen!==fillGeneration)return;
      globalThis.WSFeedStatus?.waiting();
    }
    // A server-requested pause is a failed attempt, not active loading. Show
    // the recovery card even during cooldown; the refill timer still waits
    // for Retry-After and successful supply removes this card automatically.
    if(!articles.length){document.getElementById('spinner')?.remove();showError();scheduleRefill();}
  } catch(error) {
    if(gen!==fillGeneration)return;
    console.warn('Feed recovery',error);
    pendingDeepGeneration=-1;
    if(!articles.length){document.getElementById('spinner')?.remove();showError();}
    scheduleRefill();
  }
}
// Opening the page goes on with the unread articles the last visit had waiting: their
// photos are usually on the device too, so nothing has to download first. Only
// feeds the card library serves, whose draws are this device's own. Filtered
// travel keeps its search order, and an older reserve gives way to fresh draws.
function resumeUnread(gen) {
  if(navigator.onLine===false||!libraryFamilies())return;
  loadReadRecord();
  const unread=restoreFeedReserve().filter(a=>canQueue(a)&&!wasRead(a));
  if(!unread.length||!acceptSupply(unread,gen,false))return;
  resumedFeed=gen;ensureFeedAhead();
}

function resetFeed() {
  window.dispatchEvent(new Event('feed-reset'));
  travelOffset=0;travelExhausted=false;travelInvalid=false;travelSuggestion='';travelContinuing=false;travelRetries=0;libraryExhausted=false;libraryTravel.key='';
  fillGeneration++;pendingDeepGeneration=-1;
  supplyControllers.forEach(controller=>controller.abort());
  imageCardId='';imageMoves=0;imageTargets=[];
  articles=[];queue=[];feedSeen.clear();supplyTask=null;
  pendingWorkerBatch=null;supplyUnreachable=false;lateSupplyTasks.clear();restoreWorkerCooldown();
  clearTimeout(refillTimer);refillTimer=null;refillAttempts=0;clearTimeout(reserveTimer);
  window.WSDiscoveryHint?.hide();
  const feed=document.getElementById('feed');
  feed.innerHTML=`<div class="spin-wrap" id="spinner"><div class="spin${curMode==='how'?' h':''}"></div><div class="spin-lbl">${curMode==='how'?'Loading destinations…':'Loading articles…'}</div></div>`;
  feed.scrollTop=0;boot();
}

// ── PULL TO REFRESH ──────────────────────────────────────────────────────
// When magnified, a drag pans the page for both the pager and pull-to-refresh.
const feedZoomed = () => window.visualViewport?.scale > 1.05;
{
  const feed = document.getElementById('feed');
  const ptr = document.getElementById('ptrIndicator');
  let ptrStartX = 0, ptrStartY = 0, ptrActive = false, ptrDist = 0, ptrTimer = null;
  const PTR_THRESHOLD = 80;
  const pullBlocked = () => feedMotionLocked || feed.scrollTop > 5 || feedZoomed();

  function dismissPull() {
    if (!ptrActive && ptrTimer === null) return;
    ptrActive = false;
    clearTimeout(ptrTimer);
    ptrTimer = null;
    ptr.style.transition = 'transform .5s cubic-bezier(.34,1.56,.64,1)';
    ptr.style.transform = 'translateX(-50%) translateY(-60px)';
    ptr.classList.remove('ready','loading');
  }

  feed.addEventListener('touchcancel', dismissPull, {passive:true});
  window.addEventListener('feed-reset', dismissPull);
  window.visualViewport?.addEventListener('resize', () => { if (feedZoomed()) dismissPull(); });
  feed.addEventListener('touchstart', ev => {
    // A delayed refresh must never replace a newer interaction or source.
    dismissPull();
    if (pullBlocked() || feedAdrift() || ev.touches.length !== 1) return;
    ptrStartX = ev.touches[0].clientX;
    ptrStartY = ev.touches[0].clientY;
    ptrActive = true;
    ptrDist = 0;
  }, {passive:true});

  feed.addEventListener('touchmove', ev => {
    if (!ptrActive) return;
    if (pullBlocked() || ev.touches.length !== 1) return dismissPull();
    const dx = Math.abs(ev.touches[0].clientX - ptrStartX);
    const dy = ev.touches[0].clientY - ptrStartY;
    // The feed sees this move before the document's horizontal swipe handler.
    // It reads anything within 38° of level as sideways.
    if (dx > 10 && Math.abs(dy) < dx * .8) return dismissPull();
    if (dy < 0) { ptrDist = 0; return; }
    ptrDist = Math.min(dy, 140);
    // Rubber-band: diminishing returns past threshold
    const visual = ptrDist < PTR_THRESHOLD ? ptrDist : PTR_THRESHOLD + (ptrDist - PTR_THRESHOLD) * 0.3;
    ptr.style.transform = `translateX(-50%) translateY(${visual - 20}px)`;
    ptr.style.transition = 'none';
    if (ptrDist >= PTR_THRESHOLD) ptr.classList.add('ready');
    else ptr.classList.remove('ready');
  }, {passive:true});

  feed.addEventListener('touchend', ev => {
    if (!ptrActive) return;
    dismissPull();
    if (ev.touches.length || pullBlocked() || ptrDist < PTR_THRESHOLD) return;
    ptr.classList.add('loading');
    // Hold spinner briefly then refresh
    ptrTimer = setTimeout(() => {
      ptrTimer = null;
      ptr.classList.remove('loading');
      if (pullBlocked()) return;
      retryFeed();
      toast('Feed refreshed');
    }, 600);
  }, {passive:true});
}

// ── RENDER ─────────────────────────────────────────────────────────────────
function backdropImage(src) {
  return src.replace(/\/((?:lang[a-z-]+-|lossy-page[1-9]\d*-)?)\d+px-([^/?]+)(\?[^/]*)?$/, '/$1250px-$2$3');
}
function renderCard(a) {
  const isHow   = a.src==='how', isLiked=liked.has(savedKey(a));
  // The first card's photo is the page's largest paint: fetch it immediately.
  const lead    = !document.querySelector('#feed .card[data-id]');
  const load    = lead ? 'loading="eager"' : 'loading="lazy"';
  // The blurred backdrop only needs colour, so it uses Wikimedia's 250px
  // standard width: about a fifteenth of the pixels to fetch and decode.
  const backdrop = a.img ? backdropImage(a.img) : '';
  const artImg  = a.img ? `<figure class="art-media"><img class="art-backdrop" aria-hidden="true" src="${esc(backdrop)}"${backdrop !== a.img ? ` data-full="${esc(a.img)}"` : ''} alt="" decoding="async" ${load}><img src="${esc(a.img)}" alt="" decoding="async" ${lead ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"'} class="art-img" data-fallback="media"><span class="art-media-fallback" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1"><circle cx="32" cy="32" r="24"/><ellipse cx="32" cy="32" rx="12" ry="24"/><path d="M8 32h48M12 19h40M12 45h40"/></svg></span></figure>` : '';
  const cat     = isHow ? {label:'Travel',id:'geo'} : TOPIC_MAP[a.topic] || (/^https:\/\/en\./.test(a.url) ? detectCategory(a) : null) || {label:'Discovery',id:'discovery'};
  const catHtml = `<span class="cat-tag">${uiIcon(cat.id)} <span>${esc(cat.label)}</span></span>`;
  const need    = !isHow && Array.isArray(a.needs) ? a.needs.find(n => Object.hasOwn(NEED_LABELS, n) && (!helpOnly() || selectedHelpNeedKeys().includes(n))) : null;
  const needHtml = need ? `<a class="need-tag" href="${esc(a.url)}" target="_blank" rel="noopener" title="Open on Wikipedia to help improve it">${uiIcon(({sources:"sources",citations:"sources",unsourced:"sources",incomplete:"detail",stub:"detail"})[need]||need)} <span>${NEED_LABELS[need]}</span></a>` : '';
  const card    = document.createElement('div');
  card.className = 'card'+(isHow?' how':'');
  card.dataset.id = a.id;
  card.innerHTML = `
    <div class="swipe-ind like-ind" aria-hidden="true"><span class="swipe-ico">${atlasIcon.bookmark}</span><span>Save</span></div>
    <div class="swipe-ind skip-ind" aria-hidden="true"><span class="swipe-ico">${atlasIcon.arrow}</span><span>Skip</span></div>
    <div class="panel">
      <div class="chip ${isHow?'h':'w'}">${isHow?'Wikivoyage':'Wikipedia'}</div>
      ${artImg}
      <div class="meta-row">${catHtml}${needHtml}</div>
      <h2 class="art-title" dir="auto"></h2>
      <p class="art-body" dir="auto"></p>
      <div class="acts">
        <button class="act${isLiked?' liked':''}" id="lb-${esc(a.id)}">${atlasIcon.bookmark}<span>${isLiked?'Saved':'Save'}</span></button>
        <button class="act">${atlasIcon.share}<span>Share</span></button>
        <button class="act cta${isHow?' hcta':''}"><span>Read full article</span>${atlasIcon.arrow}</button>
      </div>
    </div>
    <div class="veil" aria-hidden="true"></div>`;
  card.querySelector('.art-title').textContent = a.title;
  card.querySelector('.art-body').textContent  = a.body;
  const [likeBtn,shareBtn,readBtn] = card.querySelectorAll('.acts > .act');
  likeBtn.addEventListener('click',  () => toggleLike(a.id));
  shareBtn.addEventListener('click', () => doShare(a));
  readBtn.addEventListener('click',  () => window.open(a.url,'_blank','noopener'));
  setupImageInspection(card, a);
  // Keep the map action attached to the image, with a text-only card fallback.
  if (isHow) {
    const mapBtn = document.createElement('button');
    mapBtn.className = 'map-btn';
    mapBtn.title = 'Explore on Map';
    mapBtn.innerHTML = '<svg class="atlas-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15"/></svg><span>View map</span>';
    mapBtn.addEventListener('click', (e) => { e.stopPropagation(); openMap(a); });
    (card.querySelector('.art-media') || card.querySelector('.meta-row')).appendChild(mapBtn);
  }

  document.getElementById('feed').appendChild(card);
  if (a.fact) decorateFact(card, a); else decorateToday(card);
  // An opening can be slow, or arrive after a filter change without a scroll.
  // Ignore an opening that a newer feed replaced before the next frame.
  if (lead) requestAnimationFrame(() => { if (card.isConnected) trackScrollView(); });
}

// Native dialog keeps inspection out of feed gestures and restores keyboard focus.
const imageDialog = document.getElementById('imageDialog');
let imageInspectionOrigin = null;
let imageInspectionKeyboard = false;
function openImageInspection(article, image, keyboard = false) {
  if (imageDialog.open || !image.complete || !image.naturalWidth ||
      document.querySelector('dialog[open], #ambientOverlay.open, #spBackdrop.open, #burgerMenu.open') ||
      document.body.classList.contains('dragging')) return;
  const viewer = document.getElementById('inspectedImage');
  document.getElementById('imageTitle').textContent = article.title;
  document.getElementById('imageSourceLink').href = article.url;
  document.getElementById('imageLoadError').hidden = true;
  viewer.hidden = false;
  viewer.alt = article.title;
  viewer.src = image.currentSrc || image.src;
  imageInspectionOrigin = image;
  imageInspectionKeyboard = keyboard;
  imageDialog.showModal();
  if (!keyboard) imageDialog.focus({preventScroll:true});
}
function setupImageInspection(card, article) {
  const image = card.querySelector('.art-img');
  if (!image) return;
  image.dataset.imageInspect = 'true';
  // A button needs a real image, not a decorative one, so alt can't stay empty.
  image.alt = globalThis.WSI18n?.translate('View image') || 'View image';
  image.setAttribute('role', 'button');
  image.setAttribute('aria-label', 'View image');
  image.setAttribute('aria-haspopup', 'dialog');
  image.tabIndex = -1; // syncCardFocus enables only the visible card.
  let gesture = null;
  image.addEventListener('pointerdown', event => {
    if (!event.isPrimary) { if (gesture) gesture.moved = true; return; }
    gesture = {id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), moved: false};
  });
  image.addEventListener('pointermove', event => {
    if (gesture && event.pointerId === gesture.id && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8) gesture.moved = true;
  });
  image.addEventListener('pointercancel', () => { if (gesture) gesture.moved = true; });
  image.addEventListener('click', () => {
    if (gesture && (gesture.moved || performance.now() - gesture.at > 550)) return;
    openImageInspection(article, image);
  });
  image.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault(); openImageInspection(article, image, true);
  });
}
imageDialog.addEventListener('pointerdown', () => { imageInspectionKeyboard = false; });
document.getElementById('imageClose').addEventListener('click', () => imageDialog.close());
imageDialog.addEventListener('click', event => {
  if (event.target !== imageDialog) return;
  const r = imageDialog.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) imageDialog.close();
});
imageDialog.addEventListener('close', () => {
  if (!imageInspectionKeyboard) {
    document.getElementById('imageClose').blur();
    imageInspectionOrigin?.blur();
  }
  imageInspectionOrigin = null;
  // Leave the image in place until the existing dialog exit transition finishes.
  setTimeout(() => { if (!imageDialog.open) document.getElementById('inspectedImage').removeAttribute('src'); }, 300);
});
document.getElementById('inspectedImage').addEventListener('error', () => {
  if (!imageDialog.open) return;
  document.getElementById('inspectedImage').hidden = true;
  document.getElementById('imageLoadError').hidden = false;
});

function showError() {
  const isHow = curMode==='how';
  const offline = !navigator.onLine;
  // A travel filter with no results is an answer, not an error.
  if (!offline && isHow && travelExhausted && (travelFilters.place || travelFilters.style)) { showTravelEnd(); return; }
  const title=offline?'Nothing loaded':isHow?'Waiting for Wikivoyage':'Waiting for Wikipedia';
  const msg=offline?"You're offline. Reconnect and try again. Your saved articles are still available.":'We’ll retry automatically.';
  const card = document.createElement('div'); card.className='card feed-error'+(offline?'':' feed-waiting');
  card.innerHTML = `<div class="err"><div class="err-ico">${uiIcon(offline?'offline':(isHow?'map':'sources'))}</div><div class="err-ttl">${title}</div><div class="err-msg">${msg}</div><button class="err-btn">Try again</button>${offline?'':'<p class="feed-waiting-saved">Your saved articles are still available.</p>'}</div>`;
  card.querySelector('.err-btn').addEventListener('click', retryFeed);
  document.getElementById('feed').appendChild(card);
}

// Service messages are presentation only; they never change retry timing or supply.
(() => {
  let waiting=false,notice=null,hideTimer=null;
  const sourceLabel=()=>curMode==='how'?'Waiting for Wikivoyage':'Waiting for Wikipedia';
  function hide(immediate=false){
    clearTimeout(hideTimer);if(!notice)return;
    notice.classList.remove('visible');notice.setAttribute('aria-hidden','true');
    if(immediate)notice.hidden=true;
    else hideTimer=setTimeout(()=>{notice.hidden=true;},240);
  }
  function sync(){
    if(!waiting||!navigator.onLine||!articles.length){hide();return;}
    clearTimeout(hideTimer);
    if(!notice){
      notice=document.createElement('div');notice.id='feedServiceStatus';notice.className='feed-service-status';
      notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');notice.setAttribute('aria-atomic','true');
      const label=document.createElement('span'),detail=document.createElement('span');
      label.className='feed-service-label';detail.className='feed-service-detail';
      notice.append(label,detail);document.body.appendChild(notice);
    }
    notice.children[0].textContent=sourceLabel();notice.children[1].textContent='We’ll retry automatically.';
    // Sit just under the header, clear of the card's Save and Share row at the bottom.
    notice.style.top=Math.round((document.querySelector('.hdr')?.getBoundingClientRect().bottom||0)+10)+'px';
    notice.hidden=false;notice.setAttribute('aria-hidden','false');notice.classList.add('visible');
    window.WSDiscoveryHint?.hide();
  }
  globalThis.WSFeedStatus={
    waiting(){waiting=true;sync();},
    recovered(){waiting=false;sync();},
    reset(){waiting=false;hide(true);},
    sync,
  };
  window.addEventListener('feed-reset',()=>globalThis.WSFeedStatus.reset());
  window.addEventListener('offline',sync);
})();

// ── LIKES + IDB ────────────────────────────────────────────────────────────
function toggleLike(id) {
  const a = articles.find(x => x.id === id); if (!a) return false;
  refreshSavedState();
  const key = savedKey(a);
  if (pendingLikes.has(key)) return pendingLikes.get(key);
  if (liked.has(key)) return removeLike(key);
  return saveArticle(a);
}
// Swipes and WebMCP only save. If a removal is in flight, wait
// for it and save the same article even if the reader has switched editions.
function saveArticle(a) {
  if (!a) return false;
  refreshSavedState();
  const key = savedKey(a);
  const pending = pendingLikes.get(key);
  if (pending) return pending.then(ok => ok && saveArticle(a));
  if (isLocalSave(liked.get(key))) return true;
  const copy = {...a, id:key};
  // Normal saves stay synchronous. When the local snapshot no longer fits,
  // only confirm a save once the IndexedDB transaction has committed.
  const local = saveLiked(new Map(liked).set(key, copy)) !== false;
  const mirror = IDB.put(copy);
  const finish = ok => {
    // A storage event may already have installed a newer local copy.
    if (!local && isLocalSave(liked.get(key))) return true;
    if (!ok) return likeFailed();
    if (!clearRemoval(key) && !local && lsGet('ws_unliked:' + key)) return likeFailed();
    if (!local) idbOnly.add(copy);
    liked.set(key, copy);
    showLike(key, true);
    return true;
  };
  return local ? finish(true) : waitForLike(key, mirror, finish);
}
const pendingLikes = new Map();
function waitForLike(key, write, finish) {
  if (!write?.then) return finish(write);
  const result = write.then(finish).finally(() => pendingLikes.delete(key));
  pendingLikes.set(key, result);
  return result;
}
function likeFailed() {
  toast('Could not save changes. Device storage is full or unavailable. Try again.', 5000);
  return false;
}
function clearRemoval(key) {
  try { localStorage.removeItem('ws_unliked:' + key); return true; } catch { return false; }
}
function showLike(key, on) {
  updateBadge();
  // The reader might have switched editions while the write was pending.
  const card = articles.find(a => savedKey(a) === key);
  const btn = card && document.getElementById('lb-' + card.id);
  if (btn) {
    btn.className = on ? 'act liked' : 'act';
    if (on) btn.innerHTML = atlasIcon.bookmark + '<span>Saved</span>';
    else requestAnimationFrame(() => {
      if (!liked.has(key)) btn.innerHTML = atlasIcon.bookmark + '<span>Save</span>';
    });
  }
  if (document.getElementById('lp')?.classList?.contains('open')) renderLikedList();
}
function removeLike(key) {
  if (pendingLikes.has(key)) return pendingLikes.get(key);
  refreshSavedState();
  const old = liked.get(key); if (!old) return true;
  return waitForLike(key, IDB.delete(key), removed => {
    // If the mirror is offline, remember this deletion before removing the
    // local copy. An old IDB row must not bring the article back on reload.
    // Deleting the current key cannot remove an older row or a rekey
    // that is still being written. Retry that cleanup at the next load.
    const mark = !removed || pendingRekeys.has(key);
    if (mark && !lsSet('ws_unliked:' + key, true)) return likeFailed();
    // Another tab may have saved or removed articles while IndexedDB was busy.
    refreshSavedState(['ws_liked']);
    const next = new Map(liked); next.delete(key);
    if (saveLiked(next) === false) {
      // A save made only in IndexedDB may have no local copy to remove.
      const stored = lsGet('ws_liked', false);
      if (stored !== null && (!Array.isArray(stored) || stored.some(a => a?.url && savedKey(a) === key))) {
        if (removed) IDB.put(old);
        if (mark) clearRemoval(key);
        return likeFailed();
      }
    }
    liked.delete(key);
    showLike(key, false);
    return true;
  });
}
function updateBadge() {
  const n = liked.size;
  ['badge','burgerBadge'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.textContent=n; el.style.display=n?'inline-block':'none'; }
  });
}
function updateTopicBadge() {
  const n = curTopics.size;
  const tb = document.getElementById('topicBadge');
  if (tb) { tb.textContent=n; tb.style.display=n?'inline-block':'none'; }
  document.getElementById('burgerTopicsBtn')?.classList.toggle('active', n > 0);
  document.getElementById('topicsBtn')?.classList.toggle('has-topics', n > 0);
  const sub = document.getElementById('burgerTopicsSub');
  if (sub) { sub.querySelector('.topics-mix').hidden = n > 0; sub.querySelector('.topics-count').hidden = !n; sub.querySelector('.topics-n').textContent = n; }
}

// Saved Articles rebuilds its list only when what it shows has changed, so
// reopening the drawer costs nothing.
let likedListKey = '', likedListItems = [];
function renderLikedList(opening = false) {
  const heading=document.getElementById('collectionHeading');
  if(heading){const collection=activeCollection===null?null:collections[activeCollection];heading.textContent=collection?.name||'';heading.hidden=!collection;}
  renderCollTabs();
  renderCollectionShare();
  const c = document.getElementById('likedList');
  let items = [...liked.values()].reverse();
  // Filter by active collection
  if (activeCollection !== null && collections[activeCollection]) {
    const ids = new Set(collections[activeCollection].ids);
    items = items.filter(a => ids.has(a.id));
  }
  // Each save is a new copy. An import and a feed card can have the same
  // ID, title and image but different links and introductions.
  const offline = !navigator.onLine;
  const key = JSON.stringify([activeCollection, collections, offline, !!deletedCollection]);
  if (key === likedListKey && c.childElementCount && items.length === likedListItems.length &&
      items.every((article, index) => article === likedListItems[index])) return;
  likedListKey = key;
  likedListItems = items;
  clearTimeout(drawerListRest.get(c));
  if (!items.length) {
    const msg = activeCollection !== null
      ? 'No articles in this collection yet. Add some from the "All" tab.'
      : 'Swipe right or press Save to keep articles here. They\'ll be available offline too.';
    const ico = uiIcon(activeCollection !== null ? 'folder' : 'bookmark');
    const ttl = activeCollection !== null ? 'Empty collection' : 'Nothing saved yet';
    c.innerHTML = `<div class="empty"><div class="empty-ico">${ico}</div><div class="empty-ttl">${ttl}</div><div class="empty-txt">${msg}</div></div>`;
    if (activeCollection !== null) {
      c.innerHTML += `<div style="text-align:center;margin-top:12px;"><button class="li-btn" id="deleteCollBtn">Delete this collection</button></div>`;
    }
    c.insertAdjacentHTML('afterbegin', undoNotice());
    return;
  }
  const tail = activeCollection !== null ? `<div style="text-align:center;margin-top:12px;"><button class="li-btn" id="deleteCollBtn">Delete this collection</button></div>` : '';
  fillDrawerList(c, undoNotice(), items, tail, opening, savedRowRenderer(activeCollection, collections, offline));
}
// Later batches belong to the same tab and collection list as the first.
function savedRowRenderer(activeCollection, collections, offline) {
  return a => {
    const inColls = collections.filter(col => col.ids.includes(a.id)).map(col => col.name);
    const collLabel = inColls.length ? `<div style="font-size:11px;color:var(--accent);margin-bottom:8px;"> ${esc(inColls.join(', '))}</div>` : '';
    const voyage = a.src !== 'wiki';
    return `<div class="li${voyage?' voyage':''}">
      ${a.img && /^https:\/\//i.test(a.img) ? `<div class="saved-image"><img src="${esc(a.img)}" alt="" loading="lazy" decoding="async" data-fallback="parent"></div>` : ''}
      <div class="li-src${voyage?' voyage':''}">${uiIcon(voyage?'map':'sources')}<span>${voyage?'Wikivoyage':'Wikipedia'}</span></div>
      ${offline ? '<div class="li-offline">✓ Available offline</div>' : ''}
      ${collLabel}
      <div class="li-ttl" dir="auto">${esc(a.title)}</div>
      <div class="li-body" dir="auto">${esc(a.body.slice(0,130))}</div>
      <div class="li-acts">
        <button class="li-btn" data-read="${esc(a.id)}">${atlasIcon.arrow}<span>Read</span></button>
        <button class="li-btn" data-share-url="${esc(a.url)}" data-share-title="${esc(a.title)}" data-share-id="${esc(a.id)}">${atlasIcon.share}<span>Share</span></button>
        <button class="li-btn" data-collect="${esc(a.id)}" title="Save to collection">${atlasIcon.bookmark}<span>Collect</span></button>
        <button class="li-btn" ${activeCollection !== null ? `data-uncollect="${esc(a.id)}" aria-label="Remove from this collection" title="Remove from this collection"` : `data-unlike="${esc(a.id)}"`}><svg class="atlas-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg><span>Remove</span></button>
      </div>
    </div>`;
  };
}
function undoNotice() {
  return deletedCollection ? `<div class="coll-undo" role="status"><span>Collection deleted</span><button class="li-btn" id="undoDeleteBtn">Undo</button></div>` : '';
}
document.getElementById('likedList').addEventListener('click', ev => {
  const btn = ev.target.closest('.li-btn'); if (!btn) return;
  if (btn.dataset.read) {
    const article = liked.get(btn.dataset.read);
    if (!article) return;
    if (!navigator.onLine) openAmbient({article}, btn);
    else window.open(article.url,'_blank','noopener');
  }
  else if (btn.dataset.collect) openCollectionChooser(btn.dataset.collect);
  else if (btn.dataset.unlike)   removeLike(btn.dataset.unlike);
  else if (btn.dataset.uncollect) removeFromCollection(activeCollection, btn.dataset.uncollect);
  else if (btn.dataset.shareUrl) doShare({url: btn.dataset.shareUrl, title: btn.dataset.shareTitle, id: btn.dataset.shareId});
  if (btn.id === 'deleteCollBtn' && activeCollection !== null) deleteCollection(activeCollection);
  if (btn.id === 'undoDeleteBtn') undoDeleteCollection();
});
document.getElementById('collTabs').addEventListener('click', ev => {
  const tab = ev.target.closest('.coll-tab'); if (!tab) return;
  const cid = tab.dataset.cid;
  activeCollection = cid === 'null' ? null : parseInt(cid);
  renderLikedList();
});
document.getElementById('collNewBtn').addEventListener('click', () => {
  const input = document.getElementById('collNewInput');
  if (createCollection(input.value)) input.value = '';
});
document.getElementById('collNewInput').addEventListener('keydown', ev => {
  if (ev.key === 'Enter' && createCollection(ev.target.value)) ev.target.value = '';
});

// ── SHARE ──────────────────────────────────────────────────────────────────
function deepLinkUrl(a) {
  // Build shareable WikiScroll deep link: wikiscroll.com/?a=w12345
  // Uses the current origin when served over http(s) so staging/preview
  // deployments generate working links; falls back to production domain.
  const base = /^https?:$/.test(location.protocol) ? location.origin + '/' : 'https://wikiscroll.com/';
  let lang = 'en';
  try { lang = new URL(a.url).hostname.split('.')[0]; } catch {}
  return `${base}?a=${encodeURIComponent(wireId(a.id))}${lang !== 'en' && LANGS.some(l=>l.c===lang) ? '&lang='+lang : ''}`;
}
async function doShare(a) {
  // Share the Worker deep link so messaging apps can render its article preview.
  const shareUrl = a.id ? deepLinkUrl(a) : (a.url || 'https://wikiscroll.com');
  // The link alone: messaging apps then show its preview with the article
  // photo, which reads better than a separate attached image.
  if (navigator.share) {
    try { await navigator.share({url:shareUrl}); return; }
    catch (error) { if (error?.name === 'AbortError') return; }
  }
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(shareUrl); toast('Link copied!');
  } catch { toast('Could not share. Open the article to copy its link.'); }
}

// ── TOPICS ─────────────────────────────────────────────────────────────────
function buildTopicChips(container, cls) {
  container.innerHTML = TOPICS.map(t => `<button class="${cls}${curTopics.has(t.id)?' on':''}" data-tid="${t.id}" aria-pressed="${curTopics.has(t.id)}">${uiIcon(t.id)} <span>${t.label}</span></button>`).join('');
}
// Tags show whenever Help Wikipedia is on; the description follows the choice.
function syncHelpUI() {
  document.body.classList.toggle('help-unavailable', !helpAvailable());
  document.body.classList.toggle('show-needs', helpAvailable() && helpMode !== 'off');
  document.body.dataset.helpMode = helpMode;
  document.querySelectorAll('[data-help-choice]').forEach(button => {
    const selected = button.dataset.helpChoice === helpMode;
    button.classList.toggle('on', selected);
    button.setAttribute('aria-checked', String(selected));
    button.tabIndex = selected ? 0 : -1;
  });
  document.querySelectorAll('.help-seg').forEach(fitHelpChoices);
  syncHelpTypeUI();
}
function syncHelpTypeUI() {
  const available = availableHelpTypeIds(), selected = activeHelpTypes();
  document.querySelectorAll('.help-type-options').forEach(panel => {
    panel.hidden = !helpOnly();
    panel.dataset.helpCount = String(available.length);
    panel.querySelectorAll('[data-help-type]').forEach(button => {
      button.hidden = !available.includes(button.dataset.helpType);
      button.setAttribute('aria-pressed', String(selected.includes(button.dataset.helpType)));
    });
    panel.querySelector('.help-types-all').disabled = selected.length === available.length;
    panel.querySelector('.help-type-note').hidden = available.length === HELP_TYPE_IDS.length;
  });
}
function setHelpTypes(types) {
  const next = HELP_TYPE_IDS.filter(id => types.includes(id));
  if (!next.some(id => availableHelpTypeIds().includes(id))) { toast('Choose at least one help type.'); return; }
  if (next.join(',') === helpTypes.join(',')) return;
  helpTypes = next; saveSettings(); syncHelpTypeUI();
  clearTimeout(setHelpTypes.timer);
  const generation = fillGeneration;
  // Several quick changes become one new draw, with a distinct supply context.
  if (curMode === 'wiki' && helpOnly()) {
    pausedFeedGeneration = generation;
    setHelpTypes.timer = setTimeout(() => {
      if (generation === fillGeneration && curMode === 'wiki' && helpOnly()) resetFeed();
    }, 250);
  }
}
// Keep the three choices on one line when they fit; otherwise stack them.
function fitHelpChoices(group) {
  group.classList.remove('stacked');
  if (!group.clientWidth) return;
  // Measure each label at its natural one-line width.
  group.classList.add('measuring');
  const buttons = [...group.children];
  const needed = buttons.reduce((sum, b) => sum + b.getBoundingClientRect().width, 0) + 4 * (buttons.length - 1) + 8;
  group.classList.remove('measuring');
  group.classList.toggle('stacked', needed > group.clientWidth + 0.5);
}
function syncTopicUI() {
  updateTopicBadge();
  syncHelpUI();
  document.querySelectorAll('[data-tid]').forEach(el => {
    const selected = curTopics.has(el.dataset.tid);
    el.classList.toggle('on', selected);
    el.setAttribute('aria-pressed', String(selected));
  });
}
function toggleTopic(id) {
  if (!Object.hasOwn(TOPIC_MAP,id)) return;
  curTopics.has(id) ? curTopics.delete(id) : curTopics.add(id);
  saveTopics(); syncTopicUI();
  resetFeed();
}

buildTopicChips(document.getElementById('topicGrid'),      'topic-chip');
buildTopicChips(document.getElementById('burgerTopicGrid'),'btopic');

document.getElementById('topicGrid').addEventListener('click', ev => {
  const c = ev.target.closest('.topic-chip'); if (c) toggleTopic(c.dataset.tid);
});
document.getElementById('burgerTopicGrid').addEventListener('click', ev => {
  const c = ev.target.closest('.btopic'); if (c) toggleTopic(c.dataset.tid);
});
document.getElementById('sheetReset').addEventListener('click', () => {
  if (!curTopics.size) return;
  curTopics.clear(); saveTopics(); syncTopicUI();
  resetFeed();
});
function openTopicSheet()  { closeAllPanels(); syncTopicUI(); document.getElementById('topicSheet').classList.add('open');    document.getElementById('sheetOverlay').classList.add('open'); }
function closeTopicSheet() { document.getElementById('topicSheet').classList.remove('open'); document.getElementById('sheetOverlay').classList.remove('open'); }
document.getElementById('topicsBtn').addEventListener('click', () => {
  const sheet = document.getElementById('topicSheet');
  if (sheet.classList.contains('open')) closeTopicSheet();
  else openTopicSheet();
});
document.getElementById('sheetOverlay').addEventListener('click', closeTopicSheet);
document.getElementById('topicClose').addEventListener('click', closeTopicSheet);

// ── LANGUAGE ───────────────────────────────────────────────────────────────
const desktopLangDd = document.getElementById('langDd');
const burgerLangGrid = document.getElementById('burgerLangGrid');

desktopLangDd.innerHTML  = LANGS.map(l => `<button class="lopt${l.c===curLang?' sel':''}" data-c="${l.c}"><span class="language-code" aria-hidden="true">${l.c.toUpperCase()}</span> ${l.n}</button>`).join('');
burgerLangGrid.innerHTML = LANGS.map(l => `<button class="blopt${l.c===curLang?' sel':''}" data-c="${l.c}"><span class="language-code" aria-hidden="true">${l.c.toUpperCase()}</span> ${l.n}</button>`).join('');

// A dictionary that arrives after the first render may change plural forms.
document.addEventListener('wsi18n:ready', syncActivityDisplay);

// Updates language labels + selected states everywhere (hoisted — also called
// during loadPersistedState before setLang exists in the flow)
function applyLangUI() {
  window.WSI18n?.setLanguage(curLang);
  const lang = LANGS.find(l => l.c===curLang);
  if (lang) { document.getElementById('langTxt').textContent = lang.n; document.getElementById('burgerLangTxt').textContent = lang.n; }
  desktopLangDd.querySelectorAll('.lopt').forEach(o  => o.classList.toggle('sel',  o.dataset.c===curLang));
  burgerLangGrid.querySelectorAll('.blopt').forEach(o => o.classList.toggle('sel', o.dataset.c===curLang));
  syncLangOptions();
  syncHelpUI();
}
// In Wikivoyage mode, offer only languages that have a Wikivoyage edition.
function syncLangOptions() {
  for (const o of document.querySelectorAll('.lopt,.blopt')) o.hidden = curMode === 'how' && !VOYAGE_LANGS.has(o.dataset.c);
}

// Choosing the language, depth or empty filters already in use keeps the
// reader's place: only a real change draws a new feed.
function setLang(c) {
  if (!LANGS.some(l => l.c === c)) return;
  const changed = c !== curLang;
  curLang = c;
  warmStarterPool();
  loadToday();
  applyLangUI();
  syncActivityDisplay();
  saveSettings('lang');
  const url = new URL(location.href);
  if (url.searchParams.has('lang')) { url.searchParams.set('lang', c); window.history.replaceState(null, '', url); }
  if (changed) resetFeed();
}

document.getElementById('langBtn').addEventListener('click', ev => { ev.stopPropagation(); desktopLangDd.classList.toggle('open'); });
desktopLangDd.addEventListener('click', ev => { const o=ev.target.closest('.lopt'); if(o){setLang(o.dataset.c);desktopLangDd.classList.remove('open');} });
document.addEventListener('click', ev => { if (!ev.target.closest('.lang-wrap')) desktopLangDd.classList.remove('open'); });

// Open or close a list in the phone menu. It moves between its real heights: a
// max-height transition also runs through the unused part, so closing hung first.
function foldList(list, open) {
  if (list.classList.contains('open') === open) return;
  const shape = () => { const {height, padding} = getComputedStyle(list); return {height, padding, maxHeight: 'none'}; };
  const from = shape();
  list.getAnimations?.().forEach(move => move.cancel());
  list.classList.toggle('open', open);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  list.animate?.([from, shape()], {duration: 260, easing: 'cubic-bezier(.22, .8, .26, 1)'});
}
burgerLangGrid.addEventListener('click', ev => {
  const o = ev.target.closest('.blopt');
  if (!o) return;
  setLang(o.dataset.c);
  foldList(burgerLangGrid, false);
  document.getElementById('burgerLangBtn').textContent = 'Change ›';
});
document.getElementById('burgerLangBtn').addEventListener('click', ev => {
  ev.stopPropagation();
  const isOpen = !burgerLangGrid.classList.contains('open');
  foldList(burgerLangGrid, isOpen);
  ev.currentTarget.textContent = isOpen ? 'Close ✕' : 'Change ›';
});

// ── MODE TOGGLE ─────────────────────────────────────────────────────────────
// reset=false only switches the interface: used before the first feed loads.
function setMode(m, reset = true) {
  if (curMode===m) return; curMode=m;
  const isHow = m==='how';
  document.getElementById('wBtn').className = 'tbtn'+(isHow?'':' won on');
  document.getElementById('hBtn').className = 'tbtn'+(isHow?' hon on':'');
  document.body.classList.toggle('how', isHow);
  syncLangOptions();
  if (isHow && !VOYAGE_LANGS.has(curLang)) toast(VOYAGE_NOTE, 5000);
  closeTopicSheet();
  document.getElementById('burgerTopics').classList.remove('open');
  syncActivityDisplay();
  if (reset) resetFeedSoon();
}
// The switch slides on the compositor. Reloading the feed in the same task
// held the slide back by several frames on phones, so it waits one frame.
let feedResetGeneration = -1;
function resetFeedSoon() {
  const generation = fillGeneration;
  if (feedResetGeneration === generation) return;
  feedResetGeneration = pausedFeedGeneration = generation;
  if (fillBudget) fillBudget.remaining = 0; // Cancel lookahead on an outgoing Travel search.
  requestAnimationFrame(() => setTimeout(() => {
    if (generation === fillGeneration) resetFeed();
  }));
}
// Explicit source activation hands keyboard navigation back to the reader.
// Startup/deep-link setMode(..., false) leaves focus alone.
function activateSource(mode) {
  setMode(mode);
  document.getElementById('feed').focus({preventScroll:true});
}
document.getElementById('wBtn').addEventListener('click', () => activateSource('wiki'));
document.getElementById('hBtn').addEventListener('click', () => activateSource('how'));

// ── BURGER ─────────────────────────────────────────────────────────────────
function closeBurger() {
  if (document.body.classList.contains('settings-open')) requestAnimationFrame(() => trackScrollView());
  document.body.classList.remove('settings-open');
  document.getElementById('burgerMenu').classList.remove('open');
  document.getElementById('burgerBackdrop').classList.remove('open');
  foldList(burgerLangGrid, false);
  document.getElementById('burgerLangBtn').textContent = 'Change ›';
  foldList(document.getElementById('burgerTopics'), false);
  document.getElementById('burgerTopicsBtn').textContent = 'Filter ›';
}
function openBurger() {
  // Settings always opens at the top, like a fresh page. Reset it before any
  // other change: layout is still clean then, so this costs nothing (after a
  // change it forced a full style and layout pass before the menu could move).
  const inner = document.querySelector('#burgerMenu .burger-inner'); if (inner?.scrollTop) inner.scrollTop = 0;
  document.body.classList.add('settings-open');
  document.getElementById('settingsSource').textContent=curMode==='how'?'Wikivoyage':'Wikipedia';
  syncActivityDisplay();
  syncTopicUI();
  document.getElementById('burgerMenu').classList.add('open');
  document.getElementById('burgerBackdrop').classList.add('open');
}
document.getElementById('burgerBtn').addEventListener('click', ev => {
  ev.stopPropagation();
  const menu = document.getElementById('burgerMenu');
  if (menu.classList.contains('open')) closeBurger();
  else openBurger();
});
document.getElementById('burgerBackdrop').addEventListener('click', closeBurger);
document.getElementById('burgerDone').addEventListener('click', closeBurger);
document.getElementById('burgerTopicsBtn').addEventListener('click', ev => {
  ev.stopPropagation();
  const list = document.getElementById('burgerTopics'), isOpen = !list.classList.contains('open');
  foldList(list, isOpen);
  ev.currentTarget.textContent = isOpen ? 'Close ✕' : 'Filter ›';
});
function openSavedPanel() {
  closeBurger();
  closeSettings();
  document.getElementById('lp').classList.add('open');
  document.getElementById('spBackdrop').classList.add('open');
  renderLikedList(true);
}
document.getElementById('burgerLikesBtn').addEventListener('click', openSavedPanel);
document.getElementById('desktopLikesBtn').addEventListener('click', openSavedPanel);

// ── SETTINGS ───────────────────────────────────────────────────────────────
function syncDepthSteps(value = depthLevel) {
  document.querySelectorAll('.depth-steps').forEach(container => {
    container.querySelectorAll('.depth-step').forEach(step => {
      step.classList.toggle('active', parseInt(step.dataset.d) === value);
    });
  });
}
function syncAllToggles() {
  // role="switch" requires aria-checked to stay in sync with visual state
  const setSw = (id, on) => {
    const el = document.getElementById(id);
    if (el) { el.classList.toggle('on', on); el.setAttribute('aria-checked', on); }
  };
  // Swipe — mobile + desktop
  setSw('swipeToggle', swipeEnabled);
  setSw('dkSwipeToggle', swipeEnabled);
  setSw('ambientToggle', ambientEnabled);
  document.getElementById('feed')?.classList.toggle('press-ambient', ambientEnabled); // see base.css
  setSw('dkAmbientToggle', ambientEnabled);
  setSw('dimImagesToggle', dimImages);
  setSw('matureToggle', showMature);
  setSw('dkMatureToggle', showMature);
  setSw('imagelessToggle', showImageless);
  setSw('dkImagelessToggle', showImageless);
  setSw('factsToggle', mixFacts);
  setSw('dkFactsToggle', mixFacts);
  setSw('dkDimImagesToggle', dimImages);
  // Only the buttons: the body carries data-reading-size for the stylesheet.
  document.querySelectorAll('button[data-reading-size]').forEach(button => {
    const selected = button.dataset.readingSize === readingTextSize;
    button.classList.toggle('on', selected);
    button.setAttribute('aria-checked', String(selected));
    button.tabIndex = selected ? 0 : -1;
  });
  // KB bar — desktop only
  setSw('dkKbToggle', kbBarEnabled);
  syncHelpUI();
  // Depth — mobile + desktop
  const ds1 = document.getElementById('depthSlider');
  const ds2 = document.getElementById('dkDepthSlider');
  if (ds1) ds1.value = depthLevel;
  if (ds2) ds2.value = depthLevel;
  syncDepthSteps();
}
function applyReadingPreferences() {
  document.body.dataset.readingSize = readingTextSize;
  document.body.classList.toggle('dim-images', dimImages);
  window.dispatchEvent(new Event('reading-preference-change'));
}
function setReadingTextSize(size) {
  if (!READING_TEXT_SIZES.includes(size) || size === readingTextSize) return;
  readingTextSize = size; saveSettings(); syncAllToggles(); applyReadingPreferences();
}
function setDimImages(value) {
  dimImages = value === true; saveSettings(); syncAllToggles(); applyReadingPreferences();
}
// A preference change also applies to cards already rendered ahead of us.
// Leave the visible card and earlier scroll positions in place.
function filterUpcoming(hidden) {
  const queued = queue.length;
  dropWaiting(hidden);
  const current = getCurrentFeedCard();
  const removed = new Set();
  for (let card = current?.nextElementSibling; card; ) {
    const next = card.nextElementSibling;
    const article = articles.find(a => a.id === card.dataset.id);
    if (article && hidden(article)) {
      removed.add(article.id);
      card.remove();
    }
    card = next;
  }
  if (removed.size) articles = articles.filter(a => !removed.has(a.id));
  if (removed.size || queue.length !== queued) {
    ensureFeedAhead();
    preloadQueueImages();
  }
}
function setMature(value) { showMature = value === true; if (!showMature) filterUpcoming(hiddenMature); saveSettings(); syncAllToggles(); }
function setImageless(value) { showImageless = value === true; if (!showImageless) filterUpcoming(hiddenImageless); saveSettings(); syncAllToggles(); }
function setFacts(value) { mixFacts = value === true; if (!mixFacts) filterUpcoming(a => a.fact); saveSettings(); syncAllToggles(); }
function setAmbient(val) { ambientEnabled=val; if(!val)closeAmbient(); window.dispatchEvent(new Event('ambient-preference-change')); saveSettings(); syncAllToggles(); }
function setSwipe(val) { swipeEnabled=val; saveSettings(); syncAllToggles(); }

function setKbBar(val) { kbBarEnabled=val; if(!val)document.getElementById('kbBar')?.classList.remove('show'); saveSettings(); syncAllToggles(); }
function setHelpMode(mode) {
  if (!HELP_MODES.includes(mode) || mode === helpMode) return;
  const feedChanges = (mode === 'only') !== (helpMode === 'only') && helpAvailable() && curMode === 'wiki';
  clearTimeout(setHelpTypes.timer);
  helpMode = mode; saveSettings(); syncHelpUI();
  // Tags alone relabel the current cards; "Only these articles" changes what the feed holds.
  if (feedChanges) resetFeed();
}
function setTheme(val) {
  lightMode=val; saveSettings();
  applyTheme();
  syncAllToggles();
}
function setDepth(val) {
  const level = parseInt(val) || 3, changed = level !== depthLevel;
  depthLevel = level; saveSettings('depth'); syncAllToggles(); toast(`Depth: ${DEPTH_LABELS[depthLevel]}`);
  if (changed) resetFeed();
}

document.querySelectorAll('button[data-reading-size]').forEach(button => {
  button.addEventListener('click', () => setReadingTextSize(button.dataset.readingSize));
  button.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const backwards = ['ArrowLeft', 'ArrowUp'].includes(event.key);
    const rtl = document.body.classList.contains('rtl-ui') && ['ArrowLeft', 'ArrowRight'].includes(event.key);
    const step = backwards !== rtl ? -1 : 1;
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (READING_TEXT_SIZES.indexOf(readingTextSize) + step + 3) % 3;
    setReadingTextSize(READING_TEXT_SIZES[index]);
    button.closest('.reading-size-choices').querySelector('[data-reading-size="' + readingTextSize + '"]').focus();
  });
});
['dimImagesToggle','dkDimImagesToggle'].forEach(id => document.getElementById(id).addEventListener('click', () => setDimImages(!dimImages)));

['factsToggle','dkFactsToggle'].forEach(id=>document.getElementById(id).addEventListener('click',()=>setFacts(!mixFacts)));
['matureToggle','dkMatureToggle'].forEach(id=>document.getElementById(id).addEventListener('click',()=>setMature(!showMature)));
['imagelessToggle','dkImagelessToggle'].forEach(id=>document.getElementById(id).addEventListener('click',()=>setImageless(!showImageless)));
['ambientToggle','dkAmbientToggle'].forEach(id=>document.getElementById(id).addEventListener('click',()=>setAmbient(!ambientEnabled)));

// Mobile toggles
document.getElementById('swipeToggle').addEventListener('click', () => setSwipe(!swipeEnabled));

// Desktop settings panel toggles
document.getElementById('dkSwipeToggle').addEventListener('click', () => setSwipe(!swipeEnabled));
document.getElementById('dkKbToggle').addEventListener('click', () => setKbBar(!kbBarEnabled));
document.querySelectorAll('[data-help-type]').forEach(button => button.addEventListener('click', () => {
  const next = new Set(activeHelpTypes()), id = button.dataset.helpType;
  next.has(id) ? next.delete(id) : next.add(id);
  setHelpTypes([...next]);
}));
document.querySelectorAll('.help-types-all').forEach(button => button.addEventListener('click', () => setHelpTypes(HELP_TYPE_IDS)));
document.querySelectorAll('.help-seg').forEach(group => {
  if (typeof ResizeObserver === 'function') {
    // Stacking changes the group's height. Only remeasure for a new width,
    // and write outside the observer's layout pass.
    let width;
    new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === width) return;
      width = entry.contentRect.width;
      requestAnimationFrame(() => fitHelpChoices(group));
    }).observe(group);
  }
  group.addEventListener('click', ev => { const b = ev.target.closest('[data-help-choice]'); if (b) setHelpMode(b.dataset.helpChoice); });
  // Radio-group keys: arrows move and select, focus follows the choice.
  group.addEventListener('keydown', ev => {
    const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[ev.key]; if (!step) return;
    ev.preventDefault();
    const rtl = getComputedStyle(group).direction === 'rtl' && ev.key.startsWith('Arrow') && /Left|Right/.test(ev.key) ? -1 : 1;
    const next = HELP_MODES[(HELP_MODES.indexOf(helpMode) + step * rtl + HELP_MODES.length) % HELP_MODES.length];
    setHelpMode(next); group.querySelector(`[data-help-choice="${next}"]`)?.focus();
  });
});


// Depth sliders — sync both sliders + step indicators on drag
document.getElementById('depthSlider').addEventListener('input', ev => {
  document.getElementById('dkDepthSlider').value = ev.target.value;
  syncDepthSteps(parseInt(ev.target.value));
});
document.getElementById('depthSlider').addEventListener('change', ev => setDepth(ev.target.value));
document.getElementById('dkDepthSlider').addEventListener('input', ev => {
  document.getElementById('depthSlider').value = ev.target.value;
  syncDepthSteps(parseInt(ev.target.value));
});
document.getElementById('dkDepthSlider').addEventListener('change', ev => setDepth(ev.target.value));

// Depth step labels are clickable too
document.querySelectorAll('.depth-steps').forEach(container => {
  container.addEventListener('click', ev => {
    const step = ev.target.closest('.depth-step');
    if (!step) return;
    const val = parseInt(step.dataset.d);
    document.getElementById('depthSlider').value = val;
    document.getElementById('dkDepthSlider').value = val;
    setDepth(val);
  });
});

// History panel
function openHistoryPanel() {
  flushViews();
  closeBurger();
  closeSettings();
  document.getElementById('hp').classList.add('open');
  document.getElementById('spBackdrop').classList.add('open');
  renderHistory(true);
}
document.getElementById('burgerHistoryBtn').addEventListener('click', openHistoryPanel);
document.getElementById('desktopHistoryBtn').addEventListener('click', openHistoryPanel);
document.getElementById('hpClose').addEventListener('click', closeAllPanels);
document.getElementById('historyList').addEventListener('click', ev => {
  const hi = ev.target.closest('.hi'); if (!hi?.dataset.url) return;
  // Imports use ?curid= links while history can hold the article's title URL.
  const saved = !navigator.onLine && liked.get(hi.dataset.key);
  if (saved) openAmbient({article: saved}, hi);
  else window.open(hi.dataset.url, '_blank', 'noopener');
});

// Desktop settings panel open/close
function openSettings()  {
  const panel = document.getElementById('settingsPanel');
  if (panel.scrollTop) panel.scrollTop = 0; // always opens at the top (before any change, while layout is clean)
  syncActivityDisplay();
  document.getElementById('settingsPanel').classList.add('open');
  document.getElementById('spBackdrop').classList.add('open');
}
function closeSettings() {
  document.getElementById('settingsPanel').classList.remove('open');
  document.getElementById('spBackdrop').classList.remove('open');
}
function closeAllPanels() {
  closeSettings();
  closeTopicSheet();
  document.getElementById('lp').classList.remove('open');
  document.getElementById('hp').classList.remove('open');
  document.getElementById('spBackdrop').classList.remove('open');
}
document.getElementById('settingsBtn').addEventListener('click', () => {
  const panel = document.getElementById('settingsPanel');
  if (panel.classList.contains('open')) closeAllPanels();
  else { closeAllPanels(); openSettings(); }
});
document.getElementById('spClose').addEventListener('click', closeAllPanels);
document.getElementById('spBackdrop').addEventListener('click', closeAllPanels);

// ── HEADER BUTTONS ──────────────────────────────────────────────────────────
document.getElementById('likesBtn').addEventListener('click', () => {
  const lp = document.getElementById('lp');
  if (lp.classList.contains('open')) { closeAllPanels(); return; }
  closeAllPanels();
  lp.classList.add('open');
  document.getElementById('spBackdrop').classList.add('open');
  renderLikedList(true);
});
document.getElementById('lpClose').addEventListener('click', closeAllPanels);

// Privacy policy — native <dialog> via showModal().
// Why: showModal() renders in the browser's TOP LAYER, above all page content,
// immune to z-index/stacking-context/CSS-class issues (the previous class-toggle
// approach worked in Chrome but not Safari). The Privacy Policy buttons close
// the settings drawer first, then open the dialog once the drawer has moved.
let _privacyOpenTime = 0;
function openPrivacy() {
  _privacyOpenTime = Date.now();
  const dlg = document.getElementById('privacyDialog');
  try {
    if (!dlg.open) dlg.showModal();
  } catch (e) {
    // Fallback for very old browsers without <dialog> support
    dlg.setAttribute('open', '');
  }
  dlg.scrollTop = 0;
}
function closePrivacy() {
  const dlg = document.getElementById('privacyDialog');
  if (dlg.open) { try { dlg.close(); } catch (e) { dlg.removeAttribute('open'); } }
  else dlg.removeAttribute('open');
}
document.getElementById('privacyClose').addEventListener('click', closePrivacy);
document.querySelectorAll('[data-open-privacy]').forEach(btn => btn.addEventListener('click', () => {
  if (btn.dataset.openPrivacy === 'burger') { closeBurger(); setTimeout(openPrivacy, 350); }
  else { closeSettings(); setTimeout(openPrivacy, 100); }
}));
// Backdrop click closes — a click on ::backdrop targets the dialog element itself.
// Coordinate check distinguishes backdrop clicks from clicks on the dialog's own
// padding. The 500ms guard absorbs Safari's delayed synthetic click after tap.
document.getElementById('privacyDialog').addEventListener('click', function(ev) {
  if (ev.target !== this) return;
  const r = this.getBoundingClientRect();
  const inDialog = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
  if (inDialog) return;
  if (Date.now() - _privacyOpenTime < 500) return;
  closePrivacy();
});
document.addEventListener('keydown', ev => {
  if (ev.key!=='Escape') return;
  // Offline reading sits above the Saved or History drawer. Dismiss one layer.
  if (document.getElementById('ambientOverlay').classList.contains('open')) {
    closeAmbient();
    return;
  }
  closePrivacy();
  document.getElementById('mapOverlay').classList.remove('open');
  document.getElementById('langDd').classList.remove('open');
  closeAllPanels(); closeBurger(); closeTopicSheet();
  document.getElementById('feed').focus();
});

// ── AMBIENT MODE ───────────────────────────────────────────────────────────
let ambientTrigger = null;
function openAmbient(card, trigger = null) {
  const a = card.article || articles.find(x => x.id===card.dataset.id) || liked.get(card.dataset.id); if (!a) return;
  ambientTrigger = trigger;
  document.getElementById('ambientTitle').textContent   = a.title;
  document.getElementById('ambientExcerpt').textContent = a.body;
  const bg = document.getElementById('ambientBg');
  bg.style.backgroundImage = a.img ? `url("${a.img.replace(/[\\"()]/g, '\\$&')}")` : '';
  const ov = document.getElementById('ambientOverlay');
  ov.classList.add('open');
}

function closeAmbient() {
  const ov = document.getElementById('ambientOverlay');
  if (!ov.classList.contains('open')) return;
  ov.classList.remove('open');
  const trigger = ambientTrigger;
  ambientTrigger = null;
  // A cross-tab update may have replaced the original row.
  if (trigger?.isConnected && trigger.closest('#lp.open, #hp.open')) trigger.focus({preventScroll:true});
  else document.getElementById('feed').focus();
}

document.getElementById('ambientOverlay').addEventListener('click', ev => {
  if (!ev.target.closest('a,button') && !window.getSelection()?.toString()) closeAmbient();
});
document.getElementById('ambientClose').addEventListener('click', closeAmbient);

// A long press that opens Ambient Mode is still down when the text appears
// under it, and the phone's own long press would start selecting that text.
// Nothing in there can be selected until that finger has lifted. A new long
// press then selects and copies as usual.
let ambientPressTimer = null;
function openAmbientByPress(card) {
  clearTimeout(ambientPressTimer);
  window.getSelection()?.removeAllRanges();
  document.getElementById('ambientOverlay').classList.add('pressing');
  openAmbient(card);
}
function endAmbientPress() {
  clearTimeout(ambientPressTimer);
  document.getElementById('ambientOverlay').classList.remove('pressing');
}
// The phone can finish its long press a moment after the lift.
document.addEventListener('touchend', ev => {
  if (ev.touches.length || !document.getElementById('ambientOverlay').classList.contains('pressing')) return;
  clearTimeout(ambientPressTimer);
  ambientPressTimer = setTimeout(endAmbientPress, 300);
}, {passive: true});
// A new touch or click also ends it: a touch the system took over, or whose
// article has left the page, never reports its lift here.
document.addEventListener('pointerdown', ev => { if (ev.isPrimary) endAmbientPress(); }, {passive: true});

// ── SWIPE GESTURES + LONG PRESS ────────────────────────────────────────────
// How a swipe works, up and down as well as sideways:
//
//   REST     The feed's scroll offset always points at one article: the one
//            everything settles on (`rest`). It changes once per swipe, at
//            release. On touch screens nothing else scrolls the feed.
//
//   MOTION   Everything that moves is drawn on top of that with transforms:
//            the feed on its way to `rest` (`feedY`), an article pulled aside
//            and springing back (`aside`), and saved or skipped articles on
//            their way off the screen (`flights`). Each follows a critically
//            damped spring, which starts at the finger's own speed and
//            settles without overshooting.
//
//   FINGER   While a finger drags, script draws the motion once per frame. On
//            release the same springs are baked into Web Animations, which
//            the compositor plays at the display's full rate (120 Hz on
//            ProMotion iPhones, where requestAnimationFrame is held to 60)
//            however busy the page is.
//
//   CHAINS   A new swipe can start at any moment and in any direction. What is
//            still moving carries on under the finger, and one stroke always
//            moves one article on from the one the feed is heading for.
(function() {
  const feed = document.getElementById('feed');
  const HAS_TOUCH = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const reducedMotion = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const EASE_OUT = 'cubic-bezier(.33,1,.68,1)'; // easeOutCubic
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  const isCard = el => !!el?.classList?.contains('card');
  const neighbor = (card, direction) => direction > 0 ? card.nextElementSibling : card.previousElementSibling;
  const pageCards = () => Array.from(feed.querySelectorAll('.card'));
  // End cards are pages too. Never target the nearest article behind them.
  const curCard = () => {
    const card = getCurrentFeedCard('.card');
    return card?.dataset.id ? card : null;
  };

  // A swipe save ticks the header count where it is on screen (desktop). On
  // phones the count lives in the menu, so nothing flashes there.
  function tickSaveBadge() {
    const head = document.getElementById('badge');
    if (!head?.offsetParent || typeof head.animate !== 'function' || reducedMotion?.matches) return;
    head.animate([
      {transform: 'scale(1)', boxShadow: '0 0 0 0 transparent'},
      {transform: 'scale(1.35)', boxShadow: '0 0 0 4px color-mix(in srgb, var(--accent) 35%, transparent)', offset: 0.35},
      {transform: 'scale(1)', boxShadow: '0 0 0 0 transparent'},
    ], {duration: 520, easing: 'cubic-bezier(.33,1,.68,1)'});
  }

  function feedInputBlocked() {
    return !!document.querySelector('dialog[open], #spBackdrop.open, #burgerMenu.open, #topicSheet.open, #mapOverlay.open, #ambientOverlay.open, #langDd.open');
  }

  // Swipe diagnostics, off by default: open the site with ?debug=swipe to
  // show a small log of every stroke and glide and of anything that ends one
  // early, for the rest of the tab's visit. ?debug=off turns it off again.
  const swipeDebug = (() => {
    try {
      if (/[?&]debug=swipe\b/.test(location.search)) sessionStorage.setItem('ws_debug_swipe', '1');
      else if (/[?&]debug=off\b/.test(location.search)) sessionStorage.removeItem('ws_debug_swipe');
      if (sessionStorage.getItem('ws_debug_swipe') !== '1') return null;
    } catch { return null; }
    const box = document.createElement('pre');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:fixed;left:4px;right:4px;top:env(safe-area-inset-top,0);z-index:2147483647;margin:0;' +
      'padding:4px 6px;font:10px/1.3 ui-monospace,monospace;color:#0f0;background:rgba(0,0,0,.72);pointer-events:none;white-space:pre-wrap';
    const lines = [], t0 = performance.now();
    const caller = () => (new Error().stack || '').split('\n').slice(3, 5)
      .map(l => (/at (\S+)/.exec(l) || /^(\S*)@/.exec(l) || [])[1] || '?').join('<');
    const log = (text, withCaller = false) => {
      lines.push(`${Math.round(performance.now() - t0)} ${text}${withCaller ? ' <' + caller() : ''}`);
      if (lines.length > 14) lines.shift();
      box.textContent = lines.join('\n');
      if (!box.isConnected) document.body.appendChild(box);
    };
    window.addEventListener('resize', () => log(`resize ${innerWidth}x${innerHeight} feed ${feed.clientHeight}`));
    window.visualViewport?.addEventListener('resize', () => log(`vv ${Math.round(visualViewport.height)} s${visualViewport.scale.toFixed(2)}`));
    return log;
  })();

  // ── SPRINGS ──
  // Distance still to go, on its way to 0 (px, ms). RATE sets the pace: 90% of
  // the way in 280 ms and at rest within 700, much like paging on iOS. The
  // time doesn't depend on the distance.
  const RATE = .014;
  function spring(from, speed, rate, at) {
    if (Math.abs(from) < .5 && Math.abs(speed) < .02) return null;
    // Tight enough that a hard flick never carries it past its end.
    if (from * speed < 0) rate = Math.max(rate, -speed / from);
    const s = {from, speed, rate, at, ms: 4 / rate, left: 0};
    while (s.ms < 4000 && Math.abs(travelLeft(s, s.ms)) > .5) s.ms += 8;
    s.left = travelLeft(s, s.ms);
    return s;
  }
  const travelLeft = (s, ms) => (s.from + (s.speed + s.rate * s.from) * ms) * Math.exp(-s.rate * ms);
  function springAt(s, t) {
    const ms = s ? Math.max(0, t - s.at) : 0;
    return !s || ms >= s.ms ? 0 : travelLeft(s, ms) - s.left * ms / s.ms;
  }
  function springSpeed(s, t) {
    const ms = s ? t - s.at : -1;
    if (ms < 0 || ms >= s.ms) return 0;
    return (s.speed - s.rate * (s.speed + s.rate * s.from) * ms) * Math.exp(-s.rate * ms);
  }
  const springEnd = s => s ? s.at + s.ms : -Infinity;

  // ── CLOCKS ──
  let frame = 0, frameAt = 0, frameGap = 1000 / 60;
  // When a change made now will reach the screen, on the page's clock. An
  // event can arrive just before its frame or long before it.
  function nextFrame() {
    const now = performance.now(), since = now - frameAt;
    return since > 4 * frameGap ? now : frameAt + frameGap * Math.max(1, Math.round(since / frameGap));
  }
  // The motion has a clock of its own, which stands still until the browser
  // has started the animations. If the page is busy at release, the glide
  // waits for it; it never skips ahead to where it should have been.
  let anims = [], playedFrom = 0, lag = 0;
  function motionTime(t) {
    const anim = anims[0];
    if (anim && 'startTime' in anim) lag = (anim.startTime ?? t) - playedFrom;
    return t - lag;
  }

  // ── WHAT MOVES ──
  let saveGesture = 0; // A later page turn or leaving the tab supersedes an async swipe.
  let rest = null;    // the article the feed is heading for or resting on; null when nothing moves
  let feedY = null;   // spring: how far below its place `rest` still is
  let aside = null;   // {card, next, rise, spring}: an article pulled aside, with the next one rising behind it
  let flights = [];   // {card, out, x, y, dy, end, anim, fade}: articles leaving the screen on their own
  let held = null;    // {axis, by, from, heading}: what a finger or the mouse adds
  let painted = [], primed = [], primedFor = null;

  // Positions are read once per gesture. Nothing above an article is added or
  // removed while one moves (see pruneOldCards), so they hold until it lands.
  const tops = new Map();
  let height = 0, width = 0, density = 1;
  function measure() {
    tops.clear();
    height = feed.clientHeight;
    width = feed.clientWidth || window.innerWidth;
    density = window.devicePixelRatio || 1;
  }
  function topOf(card) {
    let top = tops.get(card);
    if (top === undefined) tops.set(card, top = feedCardTop(card));
    return top;
  }

  // The scroll position on screen.
  function feedAt(t) {
    const at = topOf(rest) - springAt(feedY, t);
    if (held?.axis !== 'y') return at;
    const pulled = at - held.from - held.by;
    // Past the first article the pull-to-refresh hint takes over; past the
    // last one the feed resists.
    const cards = pageCards(), first = topOf(cards[0]), last = topOf(cards[cards.length - 1]);
    if (pulled < first) return first;
    return pulled > last ? last + Math.min(height * .25, (pulled - last) * .35) : pulled;
  }
  const feedSpeed = t => -springSpeed(feedY, t);
  // How far `aside` is off to the side, and how far the next article has risen.
  const asideAt = t => springAt(aside?.spring, t) + (held?.axis === 'x' ? held.from + held.by : 0);
  const riseAt = t => Math.min(.85, Math.abs(asideAt(t)) / width) * aside.rise;

  const at = (x, y, grid = 100) => `translate3d(${x ? Math.round(x * grid) / grid + 'px' : 0},${Math.round(y * grid) / grid}px,0)`;
  function place(card, shift, t, grid) {
    if (card === aside?.card) return at(asideAt(t), shift, grid);
    return at(0, card === aside?.next ? shift - riseAt(t) : shift, grid);
  }
  const flightOf = card => flights.find(f => f.card === card);
  const flightAt = (f, t) => at(f.out + springAt(f.x, t), springAt(f.y, t) + f.dy + topOf(rest) - topOf(f.card));

  // Every article on screen anywhere between two scroll positions. One that is
  // leaving on its own is not part of the feed for now.
  function cardsBetween(low, high) {
    const cards = [];
    for (let card = rest; card && topOf(card) + height > low + .5; card = card.previousElementSibling)
      if (isCard(card) && !flightOf(card)) cards.unshift(card);
    for (let card = rest.nextElementSibling; card && topOf(card) < high + height - .5; card = card.nextElementSibling)
      if (isCard(card) && !flightOf(card)) cards.push(card);
    if (aside?.next && !cards.includes(aside.next)) cards.push(aside.next);
    return cards;
  }
  function showOnly(cards) {
    // Chrome measures snap areas after transforms. Pause snapping while any
    // article is offset, or the browser would chase the moving articles.
    feed.style.scrollSnapType = 'none';
    for (const card of painted) if (!cards.includes(card) && !flightOf(card)) clearCard(card);
    for (const card of cards) if (!painted.includes(card)) {
      card.style.transition = 'none';
      card.style.contentVisibility = 'visible';
      card.style.willChange = 'transform';
    }
    painted = cards;
  }
  function clearCard(card) {
    card.style.transform = parked.get(card) || '';
    card.style.transition = '';
    if (!primed.includes(card)) {
      card.style.contentVisibility = '';
      card.style.willChange = '';
    }
  }
  function paint(t) {
    const top = topOf(rest), now = feedAt(t);
    showOnly(cardsBetween(Math.min(now, top), Math.max(now, top)));
    // On whole device pixels, as native scrolling is: text under the finger
    // stays sharp, and no hairline shows between an article and its panel.
    for (const card of painted) card.style.transform = place(card, top - now, t, density);
    if (aside?.veil) aside.veil.style.opacity = dimAt(asideAt(t));
    if (held?.axis === 'x') setIndicators(aside.card, asideAt(t), held);
  }
  // Keep the articles around the current one rendered and, on touch screens,
  // each on its own layer. Starting or ending a swipe then repaints nothing,
  // and two quick flicks in a row never wait for an article to be drawn.
  function prime(card) {
    const next = card?.nextElementSibling;
    const keep = card ? [card.previousElementSibling, card, next, next?.nextElementSibling].filter(isCard) : [];
    const moving = el => painted.includes(el) || flightOf(el);
    park(card);
    for (const el of primed) if (!keep.includes(el) && !moving(el)) {
      el.style.contentVisibility = el.style.willChange = el.style.transform = '';
    }
    primed = keep;
    primedFor = card;
    for (const el of keep) {
      el.style.contentVisibility = 'visible';
      if (feed.classList.contains('touch-pages')) el.style.willChange = 'transform';
      if (!moving(el)) el.style.transform = parked.get(el) || '';
    }
  }
  // Safari only paints a layer once some of it is in view, and repaints it when
  // it first gets a transform. So on touch screens the neighbours wait one
  // pixel inside the edges of the feed, where nothing shows of them.
  const parked = new Map(); // article: its transform while nothing moves
  function park(card) {
    parked.clear();
    if (!card || !feed.classList.contains('touch-pages')) return;
    parked.set(card, at(0, 0));
    parked.set(card.nextElementSibling, at(0, -1));
    parked.set(card.previousElementSibling, at(0, 1));
  }

  // ── SAVE AND SKIP PANELS ──
  const badge = (card, cls) => card?.querySelector('.' + cls);
  // A Save/Skip panel is fully shown where letting go completes the swipe
  // (SIDE_FAR), and never fades in over less than this.
  const SIDE_FAR = 90, BADGE_FADE_MIN = 60, PANEL_OUT_MS = 200;
  function setIndicators(card, dx, {fadeFrom, desk}) {
    // Start at zero where this drag claimed the horizontal axis, wherever the
    // finger already was, so the badge never pops in at a partial opacity.
    const fullAt = Math.max(SIDE_FAR, fadeFrom + BADGE_FADE_MIN);
    const t = clamp((Math.abs(dx) - fadeFrom) / (fullAt - fadeFrom), 0, 1);
    const p = t * t * (3 - 2 * t), sure = Math.abs(dx) > SIDE_FAR;
    const li = badge(card, 'like-ind'), si = badge(card, 'skip-ind');
    const [on, off] = dx > 0 ? [li, si] : [si, li];
    if (on) { on.style.opacity = p; on.classList.toggle('armed', sure); on.classList.toggle('plain', desk); }
    if (off) { off.style.opacity = 0; off.classList.remove('armed'); }
    if (desk) showPlate(Math.sign(dx), p, sure);
  }
  function clearIndicators(card, transition = 'none') {
    for (const cls of ['like-ind', 'skip-ind']) {
      const panel = badge(card, cls);
      if (panel) { panel.style.transition = transition; panel.style.opacity = '0'; panel.classList.remove('armed'); }
    }
  }
  // On a computer the gap beside the article is at the edge of a wide window,
  // and an arrow key opens none. So the keys, a trackpad and the mouse name the
  // action in the middle of the window, where the eyes are. This plate stays
  // put while the article leaves under it. It holds nothing up, so it can stay
  // long enough to be read.
  const plate = document.getElementById('swipePlate');
  const PLATE_MS = 820, PLATE_IN_MS = 110, PLATE_OUT_MS = 200;
  let stamped = null; // the save or skip it named last: {way, end, anim}
  // How much of that one still shows, so that a quick run never makes it blink.
  const plateLeft = way => stamped?.way === way ? clamp((stamped.end - performance.now()) / PLATE_OUT_MS, 0, 1) : 0;
  function setPlate(way, opacity, sure, transition) {
    stamped?.anim.cancel();
    plate.dataset.way = way > 0 ? 'save' : 'skip';
    plate.classList.toggle('sure', sure);
    plate.style.transition = transition;
    plate.style.opacity = opacity;
  }
  // While the article is dragged, the plate shows what letting go would do.
  function showPlate(way, p, sure) {
    if (plate) setPlate(way, Math.max(p, plateLeft(way)), sure, '');
  }
  function hidePlate() {
    if (!plate) return;
    plate.style.transition = 'opacity .25s';
    plate.style.opacity = 0;
  }
  // Done: it pops up, or nudges if it is there already, and leaves in its time.
  function stampPlate(way) {
    if (typeof plate?.animate !== 'function') return;
    const from = Math.max(parseFloat(plate.style.opacity) || 0, plateLeft(way)), there = from > 0;
    setPlate(way, 0, true, 'none');
    const look = (at, opacity, x, scale, easing = 'linear') => ({offset: at / PLATE_MS, opacity, easing,
      ...(!reducedMotion?.matches && {transform: `translateX(${x * way}px) scale(${scale})`})});
    stamped = {way, end: performance.now() + PLATE_MS, anim: plate.animate([
      look(0, from, there ? 0 : -12, there ? 1 : .84, EASE_OUT),
      look(PLATE_IN_MS, 1, 0, there ? 1.07 : 1.03, 'ease-in-out'),
      look(PLATE_IN_MS * 2, 1, 0, 1),
      look(PLATE_MS - PLATE_OUT_MS, 1, 0, 1, 'ease-in'),
      look(PLATE_MS, 0, 16, .97),
    ], {duration: PLATE_MS})};
  }
  // The next article is dim behind a sideways drag, so that its text doesn't
  // compete with the Save/Skip panel, and lights up once the swipe commits. A
  // plain cover does it: fading the article itself would redraw all of it.
  const DIM = .82;
  const dimAt = x => Math.round(DIM * clamp(Math.abs(x) / 36, 0, 1) * 100) / 100;
  // Let the Save/Skip panels paint outside a moving card, or clip it again.
  // An article the pager keeps rendered stays visible.
  function unclipCard(card, on) {
    card.style.overflow = on ? 'visible' : '';
    if (on) card.style.contentVisibility = 'visible';
    else if (!primed.includes(card) && !painted.includes(card)) card.style.contentVisibility = '';
  }
  // Articles that left first stay on top of the ones that follow.
  function restack() {
    const order = [...(aside ? [aside] : []), ...flights.filter(f => f.x).reverse()];
    order.forEach((item, i) => { item.card.style.zIndex = String(2 + i); });
  }

  function pullAside(card) {
    dropAside();
    const next = card.nextElementSibling;
    // The next article follows a sideways drag up just as it follows a
    // vertical one.
    const follows = next?.dataset?.id && !flightOf(next) && !reducedMotion?.matches;
    aside = {card, next: follows ? next : null, rise: follows ? topOf(next) - topOf(card) : 0, spring: null, veil: follows ? next.querySelector('.veil') : null};
    clearIndicators(card);
    // The Save/Skip panels sit just outside the card's edges, in the gap it
    // leaves. Let them paint there while the card is moved.
    unclipCard(card, true);
    restack();
  }
  function dropAside() {
    if (!aside) return;
    const {card, veil} = aside;
    aside = null;
    if (veil) veil.style.opacity = '';
    card.style.zIndex = '';
    unclipCard(card, false);
  }
  // The article that left stays in the feed's history, back in its place.
  // Never leave invisible full-height slots behind: readers can swipe back.
  function endFlight(f) {
    flights = flights.filter(other => other !== f);
    for (const anim of [f.anim, f.fade, f.light]) anim?.cancel();
    clearCard(f.card);
    f.card.style.zIndex = '';
    f.card.classList.remove('leaving');
    if (f.x) { clearIndicators(f.card, ''); unclipCard(f.card, false); }
  }

  // ── PLAYING IT ──
  const FRAME_STEP = 10; // ms between keyframes
  function bake(el, t, end, look) {
    const ms = Math.max(1, end - t), steps = Math.max(1, Math.round(ms / FRAME_STEP));
    return el.animate(Array.from({length: steps + 1}, (_, i) => look(t + ms * i / steps)), {duration: ms, fill: 'forwards'});
  }
  function stopAnims() {
    for (const anim of anims) anim.cancel();
    anims = [];
  }
  const motionEnd = () => Math.max(springEnd(feedY), springEnd(aside?.spring), ...flights.map(f => f.end));
  // Hand everything that moves to the compositor, from motion time t on.
  function play(t) {
    stopAnims();
    const top = topOf(rest), end = Math.max(springEnd(feedY), springEnd(aside?.spring));
    // A finger still moving away at release carries the feed a little further
    // before it turns, so look at the whole path for what comes into view.
    let low = top, high = top;
    for (let time = t; time < end; time += FRAME_STEP) { const y = feedAt(time); low = Math.min(low, y); high = Math.max(high, y); }
    showOnly(cardsBetween(low, high));
    for (const card of painted) {
      // The inline offset covers the frame before the animation starts. It is
      // not back-dated: a page that is busy now delays the glide, no more.
      card.style.transform = place(card, top - feedAt(t), t);
      if (end > t) anims.push(bake(card, t, end, time => ({transform: place(card, top - feedAt(time), time)})));
    }
    if (aside?.veil && end > t) {
      aside.veil.style.opacity = dimAt(asideAt(t));
      anims.push(bake(aside.veil, t, end, time => ({opacity: dimAt(asideAt(time))})));
    }
    for (const f of flights) {
      if (f.anim && f.base === top - topOf(f.card)) continue;
      f.anim?.cancel();
      f.base = top - topOf(f.card);
      f.card.style.transform = flightAt(f, t);
      f.anim = f.end > t ? bake(f.card, t, f.end, time => ({transform: flightAt(f, time)})) : null;
    }
    playedFrom = t;
    feedGliding = true;
    feedMotionLocked = flights.some(f => f.x);
    awaitLanding();
  }
  // Nothing runs on the page while a glide plays, so a new touch is dealt with
  // at once and a slow phone has its hands free. The last frame looks the same
  // as the feed at rest, so it doesn't matter if this comes a little late.
  let landing = null;
  function awaitLanding() {
    clearTimeout(landing);
    if (!rest || held) return;
    if (!rest.isConnected) return cancelMotion();
    const left = motionEnd() - motionTime(performance.now());
    if (left <= 0) land();
    else landing = setTimeout(awaitLanding, left + 1);
  }
  // One frame while a finger or the mouse is down.
  function wake() { if (!frame) frame = requestAnimationFrame(tick); }
  function tick(now) {
    frame = 0;
    const gap = now - frameAt;
    if (gap > 3 && gap < 40) frameGap += (gap - frameGap) * .25;
    frameAt = now;
    if (held) {
      if (!rest.isConnected) return cancelMotion();
      const t = motionTime(now);
      if (lead) followFinger(now, t);
      else paint(t);
    }
    if (held || strokes.size) wake();
  }

  // Move the feed's scroll offset to an article, once per swipe.
  function anchor(card) {
    const top = topOf(card);
    feedPagerCard = card;
    if (Math.abs(feed.scrollTop - top) > .5) feed.scrollTop = top;
  }
  // Start describing the feed as motion. At rest there is none.
  function openMotion() {
    if (rest) return true;
    measure();
    const card = getCurrentFeedCard('.card');
    if (!card) return false;
    rest = card;
    lag = 0;
    // A scroll by other means (find in page, a resize) can leave the feed
    // between two articles. It settles from there.
    const off = topOf(card) - feed.scrollTop;
    if (Math.abs(off) > .5) { feedY = spring(off, 0, RATE, motionTime(nextFrame())); anchor(card); }
    return true;
  }
  // Settle on `target`, from scroll position `now` moving at `speed` (px/ms).
  const MAX_SPEED = 4;
  function glide(target, now, speed, t) {
    if (target !== rest) saveGesture++;
    const returning = flightOf(target);
    if (returning) endFlight(returning);
    for (const f of flights) if (f.end <= t) endFlight(f);
    held = null;
    rest = target;
    anchor(target);
    const off = topOf(target) - now;
    // A longer way (a flick that joins a glide) takes a little longer, so
    // articles never whip past in a blink.
    const rate = RATE / Math.max(1, Math.abs(off) / height) ** .8;
    feedY = spring(off, -clamp(speed, -MAX_SPEED, MAX_SPEED), rate, t);
    const animated = typeof target.animate === 'function' && !reducedMotion?.matches;
    swipeDebug?.(`glide ${Math.round(off)}px v${speed.toFixed(2)} ${feedY ? Math.round(feedY.ms) + 'ms' : 'at rest'}${animated ? '' : ' NOT ANIMATED'}`);
    if (!animated || motionEnd() <= t) return land();
    play(t);
    topUp();
  }
  function land() {
    const target = rest, flown = flights.some(f => f.x);
    if (swipeDebug && target) {
      const left = motionEnd() - motionTime(nextFrame());
      swipeDebug(left > 40 ? `EARLY land ${Math.round(left)}ms left` : 'land', left > 40);
    }
    if (target) park(target);
    clearMotion();
    if (target?.isConnected) {
      measure();
      anchor(target);
    }
    // A stream of saves and skips can keep the idle timer from ever running.
    if (flown) pruneOldCards();
    afterLanding();
  }
  function clearMotion() {
    clearTimeout(landing);
    stopAnims();
    for (const f of flights) endFlight(f);
    if (aside) { clearIndicators(aside.card, ''); hidePlate(); dropAside(); }
    for (const card of painted) clearCard(card);
    painted = [];
    rest = feedY = held = null;
    feed.style.scrollSnapType = '';
    feedGliding = feedMotionLocked = false;
  }
  // Drop everything where it is: a new feed, or a scroll by other means.
  function cancelMotion() {
    if (swipeDebug && rest) swipeDebug(`CANCEL ${held ? 'drag' : 'glide'} top ${Math.round(feed.scrollTop)}`, true);
    dropStrokes();
    clearMotion();
    prime(null);
    document.body.classList.remove('dragging');
  }
  // Finish at once: the page is zoomed, hidden or has a new size.
  function settleNow() {
    dropStrokes();
    if (rest) land();
  }

  // ── BETWEEN SWIPES ──
  // Preparing articles, recording the view and trimming history all compete
  // with a finger or a glide for the main thread. They wait until the feed is
  // still, and run one at a time in idle moments.
  const whenIdle = window.requestIdleCallback ? (fn, timeout) => window.requestIdleCallback(fn, {timeout})
    : (fn, timeout, wait = 60) => setTimeout(fn, wait);
  const busy = () => !!(rest || lead);
  let chores = [], choring = false;
  function runChores() {
    choring = false;
    if (busy()) return; // the next landing starts over
    chores.shift()?.();
    if (chores.length) { choring = true; whenIdle(runChores, 200, 0); }
  }
  function startChores() { if (chores.length && !choring) { choring = true; whenIdle(runChores, 300); } }
  function afterLanding() {
    // The lamp and the badge's gleam run on the compositor, so they can start at
    // once; behind the chores they would come late and unevenly.
    if (typeof lightFact === 'function') { const card = getCurrentFeedCard(); lightFact(card); revealToday(card); }
    chores = [
      () => prime(getCurrentFeedCard('.card')),
      () => ensureFeedAhead(),
      () => {
        if (typeof trackScrollView === 'function') { updateKbHints(); trackScrollView(); }
        clearTimeout(pruneTimer);
        pruneTimer = setTimeout(() => pruneOldCards(), 400);
      },
    ];
    startChores();
  }
  // Get the first swipe ready as well, and keep up when articles arrive.
  if (typeof MutationObserver === 'function') {
    let pending = false;
    new MutationObserver(() => {
      if (pending) return;
      pending = true;
      whenIdle(() => { pending = false; if (!busy()) prime(getCurrentFeedCard('.card')); }, 500);
    }).observe(feed, {childList: true});
  }
  // A run of quick flicks never lands, so nothing builds new articles and the
  // ones ready ahead run out, then a whole batch is built at once. While a
  // glide plays, get the next articles ready in idle time and, within a few
  // of the end, build some more.
  const RUNWAY = 4;
  let topUpPending = false;
  function runway(card) {
    let ahead = 0;
    for (let el = card?.nextElementSibling; el && ahead < RUNWAY; el = el.nextElementSibling) if (el.dataset?.id) ahead++;
    return ahead;
  }
  function topUp() {
    if (topUpPending) return;
    topUpPending = true;
    // Not in the first moments, when the articles move fastest.
    setTimeout(() => whenIdle(() => {
      topUpPending = false;
      if (!rest) return;
      // Leave a finger alone, unless the article it leads to isn't ready yet.
      if ((held || strokes.size) && primed.includes(neighbor(rest, 1))) return;
      if (primedFor !== rest) prime(rest);
      if (runway(rest) < RUNWAY) ensureFeedAhead(RUNWAY);
      else preloadQueueImages();
      // Nor does such a run ever trim the articles behind it. Taking them out
      // moves the rest and the scroll offset alike, so nothing on screen does.
      if (pageCards().indexOf(rest) > 40) { pruneOldCards(true); measure(); }
    }, 250, 0), 100);
  }

  // ── MOVING ON ──
  // One step for keys, wheels and links. Steps chain from the article a glide
  // is already heading for.
  function pagerStep(direction) {
    if (held || !openMotion()) return false;
    if (direction > 0 && !neighbor(rest, 1)) ensureFeedAhead(RUNWAY);
    const t = motionTime(nextFrame()), target = neighbor(rest, direction), found = isCard(target);
    if (found || !anims.length) glide(found ? target : rest, feedAt(t), feedSpeed(t), t);
    return found;
  }
  // An article pulled aside goes back to its place. The feed carries on.
  function springBack(speed, t) {
    if (aside) {
      aside.spring = spring(asideAt(t), speed, RATE, t);
      clearIndicators(aside.card, 'opacity .25s');
      hidePlate();
      if (!aside.spring) dropAside();
    }
    held = null;
    if (motionEnd() <= t || typeof rest.animate !== 'function' || reducedMotion?.matches) return land();
    play(t);
  }
  // Save (dir 1) or skip (dir -1) the article: it leaves to the side while the
  // next one glides in. `desk` is for keys, a trackpad and the mouse, which
  // name the action on the plate.
  function fly(dir, speed = 0, desk = false, confirmedCard = null) {
    if (!openMotion() || (confirmedCard && rest !== confirmedCard)) return;
    const card = rest, t = motionTime(nextFrame());
    if (!card.dataset?.id) return springBack(0, t);
    if (runway(card) < 2) ensureFeedAhead(RUNWAY);
    let next = card.nextElementSibling;
    // An end card is a real destination. Use the normal save path before
    // moving to it. A Travel search still loading more guides must wait.
    while (next && !next.dataset?.id) {
      if (next.classList.contains('library-end') ||
          (travelExhausted && next.classList.contains('travel-end'))) break;
      next = next.nextElementSibling;
    }
    if (!next) return springBack(speed, t);
    // Resume the same gesture after an async save. Reissuing saveArticle
    // would start another write when only IndexedDB has room for this card.
    if (dir > 0 && !confirmedCard) {
      const id = card.dataset.id, generation = fillGeneration, gesture = ++saveGesture;
      const saved = saveArticle(articles.find(a => a.id === id));
      if (saved === false) return springBack(speed, t);
      if (saved?.then) {
        springBack(speed, t);
        saved.then(ok => {
          if (ok && gesture === saveGesture && generation === fillGeneration && card.dataset.id === id &&
              !held && !strokes.size && card.isConnected && card === curCard() &&
              !feedInputBlocked() && liked.has(feedKey(id))) fly(dir, 0, desk, card);
        });
        return;
      }
    }
    if (typeof markViewed === 'function') markViewed(card, true);
    window.WSDiscoveryHint?.learned('swipe');
    swipeDebug?.(dir > 0 ? 'save' : 'skip');
    if (dir > 0) tickSaveBadge();
    if (desk) stampPlate(dir);

    const x = aside?.card === card ? asideAt(t) : 0, risen = aside?.next ? riseAt(t) : 0;
    const rising = risen && risen < aside.rise * .85 && speed * dir > 0 ? Math.abs(speed) / width * aside.rise : 0;
    const now = feedAt(t), out = dir * window.innerWidth * 1.2;
    // Whatever the feed still had to travel, the articles leaving with it
    // finish on their own; the next one starts from where it is drawn now.
    for (const other of painted)
      if (other !== card && topOf(other) < topOf(card) && topOf(other) + height > now)
        flights.push({card: other, out: 0, x: null, y: feedY, dy: topOf(other) - topOf(card), end: springEnd(feedY)});
    // A wide window takes a little longer to cross, or the eye loses the article.
    const flight = {card, out, x: spring(x - out, speed, desk ? RATE * .7 : RATE, t), y: feedY, dy: 0, end: t + PANEL_OUT_MS};
    // It is gone once it has crossed the edge and its panel has faded.
    while (Math.abs(out + springAt(flight.x, flight.end)) < width + 8 && flight.end < springEnd(flight.x)) flight.end += FRAME_STEP;
    const animated = typeof card.animate === 'function' && !reducedMotion?.matches;
    if (aside?.veil) {
      aside.veil.style.opacity = '';
      if (animated) flight.light = aside.veil.animate([{opacity: dimAt(x)}, {opacity: 0}], {duration: 300, easing: EASE_OUT});
    }
    aside = null;
    painted = painted.filter(other => !flightOf(other) && other !== card);
    flights.push(flight);
    if (desk) card.classList.add('leaving');
    unclipCard(card, true);
    card.style.willChange = 'transform';
    card.style.transition = 'none';
    restack();
    const panel = badge(card, dir > 0 ? 'like-ind' : 'skip-ind'), other = badge(card, dir > 0 ? 'skip-ind' : 'like-ind');
    if (other) { other.style.opacity = '0'; other.classList.remove('armed'); }
    if (panel) {
      // The panel trails the card across the screen, so it fades quickly from
      // where the drag left it, before it can cover the arriving article.
      const from = parseFloat(panel.style.opacity) || 0;
      panel.style.transition = 'none';
      panel.classList.add('armed');
      panel.style.opacity = '0';
      if (animated && from) flight.fade = panel.animate([{opacity: from, easing: EASE_OUT}, {opacity: 0}], {duration: PANEL_OUT_MS, fill: 'forwards'});
    }
    glide(next, now + risen, feedSpeed(t) + rising, t);
  }

  // ── TAKING HOLD ──
  // A finger or the mouse takes over what is on screen, exactly where it is.
  function hold(axis, {back = false, desk = false} = {}) {
    if (!openMotion()) return false;
    const t = motionTime(nextFrame()), card = rest;
    if (axis === 'x') {
      if (!swipeEnabled || !card.dataset?.id) return false;
      // An article still springing back is picked up on its way.
      const from = aside?.card === card ? asideAt(t) : 0;
      if (aside?.card !== card) pullAside(card);
      aside.spring = null;
      held = {axis, by: 0, from, id: card.dataset.id, fadeFrom: 0, desk};
      if (!neighbor(card, 1)) ensureFeedAhead(RUNWAY);
    } else {
      // The glide under way carries on beneath the finger.
      held = {axis, by: 0, from: 0, heading: t < springEnd(feedY) ? Math.sign(feedY.from) : 0};
      if (back) recall();
      if (!neighbor(card, 1)) ensureFeedAhead(RUNWAY);
      feedGliding = true;
    }
    if (axis === 'x') feedMotionLocked = true;
    paint(t);
    stopAnims();
    wake();
    return true;
  }
  // Going back to an article that is still leaving: it belongs to the feed again.
  function recall() {
    const f = rest.previousElementSibling && flightOf(rest.previousElementSibling);
    if (f) endFlight(f);
  }
  // The finger turned back against the glide: the feed stops where it is and
  // follows the finger from there.
  function catchFeed(t) {
    if (!feedY) return;
    held.from += springAt(feedY, t);
    held.heading = 0;
    feedY = null;
  }

  // ── STROKES ──
  // One recogniser reads every touch on the feed and decides whether it is
  // up/down or sideways, so the two can never both act, and no angle does
  // nothing. A clear direction counts from the first few pixels. A diagonal
  // one waits a little longer (up to DECIDED), then falls on one side of the
  // line. Sideways waits a little longer too, because a thumb often rolls to
  // the side before it moves up. Angles are degrees from level. The line is
  // higher on the way up, where a save toward a top corner starts out steeper
  // than it ends, and lower on the way down, where a scroll starts out flatter.
  const DECIDED = 48, LINE_UP = 48, LINE_DOWN = 40, SURE_UP = 66, SURE_LEVEL = 24;
  const angleOf = (dx, dy) => Math.atan2(Math.abs(dy), Math.abs(dx)) * 180 / Math.PI;
  // A thumb turns about its joint, so its strokes are arcs. The second half of
  // the way so far says better where one will end up than all of it does, and
  // it leaves out how the thumb rolled as it touched down.
  function axisOf(s, from = s, lifting = false) {
    const {x, y} = latest(s), away = p => Math.hypot(p.x - from.x, p.y - from.y), far = away({x, y});
    let i = s.samples.length - 1;
    while (i > 0 && away(s.samples[i]) > far / 2) i--;
    const angle = angleOf(x - s.samples[i].x, y - s.samples[i].y), line = y < from.y ? LINE_UP : LINE_DOWN;
    const k = lifting ? 1 : clamp((far - 10) / (DECIDED - 10), 0, 1);
    if (far >= 8 && angle >= SURE_UP + k * (line - SURE_UP)) return 'y';
    if ((lifting || far >= (angle <= 12 ? 16 : 24)) && angle <= SURE_LEVEL + k * (line - SURE_LEVEL)) return 'x';
    return '';
  }
  const FLICK_WINDOW = 90;  // ms: how far back a stroke's speed is measured
  const FLICK_SPEED = {x: .45, y: .3}, FLICK_TRAVEL = {x: 24, y: 12};
  // A quick stroke: how far, within how long, how fast on average (px/ms), and
  // how long the finger may stop before it lifts. Stricter sideways, where a
  // short pull that stops is a look at what is behind the article.
  const QUICK = {x: {far: 32, ms: 320, pace: .22, rest: 120}, y: {far: 26, ms: 420, pace: .2, rest: 220}};
  const strokes = new Map(); // one for every finger on the feed, in landing order
  let lead = null;           // the stroke that moves the feed
  let lifted = null;         // where the last one that moved on left off
  let sampleDelay = 8;
  const listOf = touches => Array.from(touches || []);
  const latest = s => s.samples[s.samples.length - 1];
  function eventTime(ev) {
    const now = performance.now(), t = ev.timeStamp;
    return t > 0 && Math.abs(now - t) < 1000 ? t : now;
  }

  // Speed along the stroke's axis over the last `span` ms (px/ms, signed). It
  // fades to nothing while the finger rests before lifting.
  function strokeSpeed(s, axis, span, now) {
    const last = latest(s);
    let first = last;
    for (let i = s.samples.length - 2; i >= 0 && (last.t - s.samples[i].t <= span || last.t - first.t < 6); i--) first = s.samples[i];
    const ms = last.t - first.t, paused = clamp((now - last.t - 24) / (FLICK_WINDOW - 24), 0, 1);
    return ms > 0 ? (last[axis] - first[axis]) / ms * (1 - paused) : 0;
  }
  // The direction a stroke was flicked in when it lifted, or 0 for a slow one.
  function flickOf(s, now) {
    const axis = s.axis, last = latest(s), dir = Math.sign(last[axis] - s[axis]), far = Math.abs(last[axis] - s[axis]);
    if (far < s.peak * .7) return 0; // it was on its way back to where it started: that takes a swipe back
    // Its speed at the end, or on the way there if it slowed down.
    const speed = Math.max(...[45, FLICK_WINDOW].map(span => strokeSpeed(s, axis, span, now) * dir)), ms = s.wentOn - s.began;
    // A very quick flick is seen just two or three times, short of its real
    // length. Joining a glide takes a deliberate stroke, not a bouncing finger.
    const least = s.moving ? 22 : ms < 50 ? Math.min(14, FLICK_TRAVEL[axis]) : FLICK_TRAVEL[axis];
    if (speed >= FLICK_SPEED[axis] && far >= least) return dir;
    // Sideways, the article can be well behind a finger that bent that way late.
    if (axis === 'x' && far > SIDE_FAR && speed >= .2) return dir;
    // A quick stroke counts even if the finger stopped for a moment before it
    // lifted.
    const q = QUICK[axis];
    return far >= q.far && ms <= q.ms && far >= ms * q.pace && now - s.wentOn <= q.rest && speed > -.15 ? dir : 0;
  }
  // A fast swipe can lose contact for an instant and touch down again a little
  // further along. That is still the same swipe, not a second one.
  function echoes(point, now) {
    if (!lifted || now - lifted.t > 60) return false;
    const dx = point.clientX - lifted.x, dy = point.clientY - lifted.y;
    const along = (lifted.axis === 'y' ? dy : dx) * lifted.dir, across = Math.abs(lifted.axis === 'y' ? dx : dy);
    return along > -12 && along < 40 + lifted.speed * (now - lifted.t) * 1.5 && across < 40;
  }

  // Where the finger was a few ms before the frame at `now`, read between its
  // samples. Touches don't arrive in step with the display; this makes every
  // frame move by the right amount instead of by none and then twice.
  function fingerAt(s, now) {
    const list = s.samples, t = now - sampleDelay, last = latest(s);
    let b = list.length - 1;
    while (b > 1 && list[b - 1].t >= t) b--;
    const from = list[b - 1], to = list[b];
    if (!from || to.t <= from.t || now - last.t > 40) return last;
    const k = clamp((t - from.t) / (to.t - from.t), 0, 1 + 6 / (to.t - from.t));
    return {x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k};
  }
  // A stroke is recognised a few pixels in. The article catches up with the
  // finger over the next stretch instead of jumping there.
  function pulled(s, point) {
    const d = point[s.axis] - s.origin, far = Math.abs(d);
    return Math.sign(d) * Math.max(0, far - s.slack * clamp(1 - (far - s.slack) / Math.max(48, s.slack * 1.5), 0, 1));
  }
  function followFinger(now, t) {
    const last = latest(lead);
    if (now > last.t && now - last.t < 24 && last !== lead.timed) { sampleDelay += (now - last.t + 3 - sampleDelay) * .2; lead.timed = last; }
    follow(fingerAt(lead, now), t);
  }
  function follow(point, t) {
    held.by = pulled(lead, point);
    if (held.axis === 'y' && held.by + held.from > 0) recall();
    paint(t);
  }

  // The first-use hint sits above the feed. Share the pan handlers so
  // a swipe through it works while a tap still dismisses just the hint.
  const coach = document.querySelector('#coach');
  function onPan(type, listener, options) {
    feed.addEventListener(type, listener, options);
    coach?.addEventListener(type, listener, options);
  }

  // Only pair completed, stationary taps on the same card, using the original
  // start-to-start window.
  let tap = null, lastTap = null, zoomUntil = 0, pressTimer = null;
  function clearTaps() { tap = lastTap = null; }
  function pauseTaps() { clearTaps(); zoomUntil = performance.now() + 1200; }
  function dropStrokes() {
    strokes.clear();
    lead = null;
    clearTimeout(pressTimer);
    clearTaps();
  }
  // Still visibly on the move: a touch now is about the motion, not about what
  // happens to slide under the finger.
  const adrift = t => !!rest && (Math.abs(springAt(feedY, t)) > 24 || Math.abs(asideAt(t)) > 8);
  feedAdrift = () => adrift(motionTime(nextFrame()));

  onPan('touchstart', ev => {
    const now = eventTime(ev), down = listOf(ev.touches), t = motionTime(nextFrame());
    clearTimeout(pressTimer);
    finishLost(down, now);
    if (feedInputBlocked() || feedZoomed()) return clearTaps();
    const card = ev.target.closest?.('.card');
    let s;
    for (const point of listOf(ev.changedTouches)) {
      const {clientX: x, clientY: y, identifier: id} = point;
      strokes.set(id, s = {id, x, y, t: now, began: now, axis: '', peak: 0, idle: false,
        samples: [{x, y, t: now}], moving: adrift(t), echo: echoes(point, now)});
    }
    wake();
    if (!card || s.moving || ev.target.closest('button,.acts,a')) return clearTaps();
    if (down.length > 1 || now < zoomUntil || ev.target.closest('[data-image-inspect]')) clearTaps();
    else tap = {card, id: s.id, x: s.x, y: s.y, time: now};
    // A long press opens Ambient Mode for the article at rest under the finger,
    // never for one a glide is carrying away.
    if (ambientEnabled && down.length === 1) pressTimer = setTimeout(() => {
      if (ambientEnabled && strokes.get(s.id) === s && !s.axis && !rest && card === curCard()) { dropStrokes(); openAmbientByPress(card); }
    }, 620);
  }, {passive: true});

  // A second finger anywhere on the page: neither a tap nor a long press.
  document.addEventListener('touchstart', ev => {
    if (ev.touches.length > 1) { clearTaps(); clearTimeout(pressTimer); }
  }, {passive: true});
  // End the strokes of fingers that are gone without having said so.
  function finishLost(down, now) {
    for (const s of [...strokes.values()]) if (!down.some(p => p.identifier === s.id)) finish(s, 'cancel', now);
  }

  // How far a finger is from where it landed.
  const strayed = s => Math.hypot(latest(s).x - s.x, latest(s).y - s.y);
  // A finger that lies still (a thumb holding the edge of the phone), or whose
  // stroke is over, takes no part in what another finger does.
  const settled = (s, now) => s.idle || strayed(s) < 10 && (now - s.t > 250 || s.x < 24 || s.x > window.innerWidth - 24);
  // Two fingers that land together and move apart or together are a pinch,
  // which the browser handles. Two thumbs taking turns are not: they go the
  // same way, and the second starts when the first is well on its way.
  function pinches(s, now) {
    for (const other of strokes.values()) {
      if (other === s || settled(other, now)) continue;
      const a = latest(s), b = latest(other), far = strayed(other);
      if (far < 6 ? Math.abs(s.t - other.t) < 100 :
        far < 60 && (a.x - s.x) * (b.x - other.x) + (a.y - s.y) * (b.y - other.y) < 0) return true;
    }
    return false;
  }

  onPan('touchmove', ev => {
    if (!strokes.size) return;
    const touches = listOf(ev.touches), now = eventTime(ev);
    finishLost(touches, now);
    for (const s of [...strokes.values()]) {
      const point = touches.find(p => p.identifier === s.id);
      const last = latest(s), next = {x: point.clientX, y: point.clientY, t: now};
      if (s.idle || next.x === last.x && next.y === last.y && s !== lead) continue;
      s.samples.push(next);
      while (s.samples.length > 3 && now - s.samples[0].t > 140) s.samples.shift();
      if (Math.hypot(last.x - s.x, last.y - s.y) < 6) { s.began = last.t; s.left = now; } // a finger can rest before it moves
      const dx = next.x - s.x, dy = next.y - s.y;
      if (!s.axis) {
        if (Math.hypot(dx, dy) > 10) { clearTaps(); clearTimeout(pressTimer); }
        const axis = axisOf(s);
        if (axis) take(s, axis, last, now);
      } else {
        s.peak = Math.max(s.peak, Math.abs(next[s.axis] - s[s.axis]));
        if (Math.abs(next[s.axis] - last[s.axis]) >= 1) s.wentOn = now;
        if (s === lead) reconsider(s, last, now);
      }
    }
    // The browser must not pan the feed. Its style sees to that on touch
    // screens (touch-pages); elsewhere every move does. Nor may it take a
    // resting thumb and a swiping finger for a pinch. A real pinch is its own.
    const resting = touches.some(p => { const s = strokes.get(p.identifier); return !s || settled(s, now); });
    const ours = lead || (touches.length > 1 ? resting : !feed.classList.contains('touch-pages'));
    if (ev.cancelable && ours && ![...strokes.values()].some(s => s.pinch)) ev.preventDefault();
    if (!lead) return;
    const t = motionTime(nextFrame()), point = latest(lead);
    if (held.heading) {
      // Turning back hands the whole position to the finger.
      const back = held.heading * point.y;
      held.crest = Math.min(held.crest ?? held.heading * lead.y, back);
      if (back - held.crest > 12) catchFeed(t);
    }
    follow(point, t);
  }, {passive: false});

  // With Ambient Mode off, a hold selects text. The finger then stretches the
  // selection, or drags one of its handles later; neither is a swipe.
  function picksText(s) {
    const picked = window.getSelection?.();
    if (!picked?.rangeCount || picked.isCollapsed) return false;
    if (s.left - s.t > 450) return true;
    const rects = picked.getRangeAt(0).getClientRects(), first = rects[0], end = rects[rects.length - 1];
    const near = (x, r) => Math.abs(s.x - x) < 28 && s.y > r.top - 28 && s.y < r.bottom + 28;
    return !!first && (near(first.left, first) || near(end.right, end));
  }

  // The stroke has a direction from here on. `last` is the sample before that.
  function take(s, axis, last, now) {
    const d = latest(s)[axis] - s[axis];
    s.axis = axis;
    s.origin = s[axis];
    s.home = {x: s.x, y: s.y, t: s.began};
    s.wentOn = now; // when it last moved along its axis; to and fro across it counts as rest
    // A browser can hold back the first dozen pixels, and a stroke can take a
    // while to decide. Neither should make the article jump.
    s.slack = Math.min(Math.abs(d), axis === 'x' ? 44 : Math.max(12, Math.abs(last.y - s.y)));
    clearTaps();
    clearTimeout(pressTimer);
    if (picksText(s)) { s.idle = true; return; }
    if (pinches(s, now)) {
      for (const other of strokes.values()) other.idle = other.pinch = true;
      if (lead) finish(lead, 'cancel', now);
      return pauseTaps();
    }
    if (lead) {
      // Two fingers side by side make one swipe. In a quick run, though, the
      // next thumb can start before the last one has lifted: that stroke ends
      // here, and the new one carries on.
      if (s.began - lead.began < 70) { s.idle = true; return; }
      const before = lead;
      finish(before, 'handover', now);
      before.idle = true;
      strokes.set(before.id, before);
    }
    const again = s.echo && lifted && axis === lifted.axis && Math.sign(d) === lifted.dir;
    if (again || !hold(axis, {back: d > 0})) s.idle = true;
    else lead = s;
    swipeDebug?.(`${axis === 'y' ? 'scroll' : 'swipe'} ${Math.round(angleOf(latest(s).x - s.x, latest(s).y - s.y))}°${s.idle ? ' ignored' : ''}`);
  }
  // A stroke that has moved the article keeps its direction until the finger
  // lifts. It can only go the other way while the article is where it started,
  // or once the finger has brought it back there. A thumb often rolls as it
  // sets off, so a stroke that has only just begun gets a little more room.
  const HOME = 8, SETTING_OFF = 24; // px
  function reconsider(s, last, now) {
    if (Math.abs(held.by) >= (now - s.began < 150 ? SETTING_OFF : HOME)) { s.home = null; return; }
    s.home ||= last;
    const axis = axisOf(s, s.home), {x, y, t: began} = s.home, t = motionTime(nextFrame());
    if (axis === s.axis) s.home = latest(s);
    else if (axis && !s.echo && !pinches(s, now) && (axis === 'y' || swipeEnabled && rest.dataset?.id)) {
      // What little the article has moved springs back.
      if (axis === 'x') feedY = spring(topOf(rest) - feedAt(t), -feedSpeed(t), RATE, t);
      else { aside.spring = spring(asideAt(t), 0, RATE, t); clearIndicators(aside.card, 'opacity .25s'); }
      held = lead = null;
      Object.assign(s, {x, y, began, peak: 0});
      take(s, axis, last, now);
    }
  }

  // A stroke ends with a lift, a handover (another finger took over) or a
  // cancel (the system took the touch away, such as a swipe up to go home).
  function finish(s, how, now, point = null) {
    let last = latest(s);
    if (point && Math.hypot(point.clientX - last.x, point.clientY - last.y) > 2)
      s.samples.push(last = {x: point.clientX, y: point.clientY, t: now});
    if (!s.axis && !s.idle && how === 'lift' && strayed(s) >= 20) {
      // Over before it was clear: take the nearer axis now.
      take(s, axisOf(s, s, true), s.samples[s.samples.length - 2], now);
    }
    strokes.delete(s.id);
    if (s !== lead) return startChores();
    lead = lifted = null;
    if (!held) return startChores();
    const axis = s.axis, flick = how === 'cancel' ? 0 : flickOf(s, now);
    // Carry on from where the finger will be when the next frame is shown.
    const speed = how === 'cancel' ? 0 : strokeSpeed(s, axis, 45, now), ahead = clamp(nextFrame() - sampleDelay - last.t, 0, 24);
    const t = motionTime(nextFrame()), end = {...last, [axis]: last[axis] + speed * ahead};
    const gain = (pulled(s, {...end, [axis]: end[axis] + 1}) - pulled(s, {...end, [axis]: end[axis] - 1})) / 2;
    held.by = pulled(s, end);
    const moved = axis === 'y' ? releaseFeed(flick, last.y - s.y, speed * gain, t)
      : how === 'cancel' ? springBack(0, t) : releaseAside(flick, speed * gain, t);
    if (moved) lifted = {x: last.x, y: last.y, t: now, axis, dir: Math.sign(last[axis] - s[axis]), speed: Math.abs(speed)};
  }
  // Continuous position in article units.
  function pageIndex(cards, position) {
    let i = 0;
    while (i < cards.length - 1 && topOf(cards[i + 1]) <= position) i++;
    const top = topOf(cards[i]), next = cards[i + 1], span = next ? topOf(next) - top : height;
    return i + (span > 0 ? Math.max(0, position - top) / span : 0);
  }
  // Let go of an up/down stroke. A flick moves one article on from the one the
  // feed was heading for. A slow drag moves on after a fifth of a page, or less
  // if it is still moving, and springs back otherwise. Positions grow toward
  // later articles, so an upward finger (negative) moves forward.
  function releaseFeed(flick, travel, speed, t) {
    const from = rest, now = feedAt(t), pace = feedSpeed(t);
    let cards = pageCards();
    const start = cards.indexOf(rest), p = pageIndex(cards, now), dir = -flick;
    let target;
    if (dir && held.heading === dir) target = start + dir;
    else if (dir) target = dir > 0 ? Math.floor(p + .05) + 1 : Math.ceil(p - .05) - 1;
    else {
      const lean = Math.abs(travel) > 10 ? -Math.sign(travel) * .3 : 0;
      target = Math.round(pageIndex(cards, topOf(rest) - held.from - held.by - speed * 250) + lean); // from where a glide still under way ends
    }
    // One stroke, one article, however far it reached, and only the way the
    // finger went: pulling back to where it started takes a swipe back.
    if (!held.heading) target = clamp(target, start - 1, start + 1);
    target = clamp(target, travel > 0 ? 0 : start, travel < 0 ? Infinity : start);
    target = clamp(target, Math.floor(p) - 1, Math.ceil(p) + 1);
    if (target >= cards.length - 1) { ensureFeedAhead(RUNWAY); cards = pageCards(); }
    target = clamp(target, 0, cards.length - 1);
    const atEdge = now <= topOf(cards[0]) && speed > 0 || now >= topOf(cards[cards.length - 1]) && speed < 0;
    glide(cards[target], now, atEdge ? 0 : pace - speed, t);
    return cards[target] !== from;
  }
  // Let go of a sideways one: flicked, or past SIDE_FAR and not on its way
  // back, it saves or skips.
  function releaseAside(flick, speed, t) {
    const x = asideAt(t), dir = flick || (Math.abs(x) > SIDE_FAR && speed * x > -.3 * Math.abs(x) ? Math.sign(x) : 0);
    const go = dir && held.id === rest.dataset.id;
    if (go) fly(dir, clamp(speed, -MAX_SPEED, MAX_SPEED), held.desk); else springBack(speed, t);
    return go;
  }

  onPan('touchend', ev => {
    const now = eventTime(ev), left = listOf(ev.touches);
    for (const point of listOf(ev.changedTouches)) {
      const s = strokes.get(point.identifier);
      if (!s) continue;
      finish(s, 'lift', now, point);
      if (s.axis || s.idle || left.length) continue;
      // A brief contact on moving content must not activate what slid under it.
      if (s.moving) { if (ev.cancelable) ev.preventDefault(); clearTaps(); }
      else if (tap) finishTap(ev, point);
    }
    finishLost(left, now);
  }, {passive: false});
  onPan('touchcancel', ev => {
    for (const point of listOf(ev.changedTouches)) { const s = strokes.get(point.identifier); if (s) finish(s, 'cancel', eventTime(ev)); }
    clearTimeout(pressTimer);
    clearTaps();
  }, {passive: true});

  async function finishTap(ev, end) {
    if (tap.id !== end.identifier || Math.hypot(end.clientX - tap.x, end.clientY - tap.y) > 10 ||
        eventTime(ev) - tap.time >= 340 || feedInputBlocked() || tap.card !== curCard()) return clearTaps();
    const {card, x, y, time} = tap;
    if (lastTap?.card !== card || time - lastTap.time >= 340 || Math.hypot(x - lastTap.x, y - lastTap.y) >= 40) {
      lastTap = tap; tap = null;
      return;
    }
    clearTaps();
    if (ev.cancelable) ev.preventDefault();
    const id = card.dataset.id;
    if (!await toggleLike(id) || !card.isConnected || card.dataset.id !== id ||
        card !== curCard() || feedMotionLocked || feedInputBlocked()) return;
    // A quick undo can arrive while the first bookmark is still visible.
    document.querySelector('.heart')?.remove();
    const h = document.createElement('div');
    h.className = liked.has(feedKey(id)) ? 'heart' : 'heart unsaved';
    h.innerHTML = uiIcon('bookmark');
    h.style.cssText = `left:${x}px;top:${y}px`;
    document.body.appendChild(h); setTimeout(() => h.remove(), 750);
  }

  // ── EVERYTHING ELSE THAT CAN MOVE THE FEED ──
  feed.addEventListener('scroll', () => {
    if (feed.scrollLeft) feed.scrollLeft = 0; // an article flying off to the right must not pan it
    const target = rest || feedPagerCard, off = target?.isConnected ? feed.scrollTop - feedCardTop(target) : NaN;
    if (Math.abs(off) <= 1) return;
    clearTaps();
    // At rest, a scroll the pager did not make (find in page, a link) moves on.
    if (!rest) { feedPagerCard = null; return; }
    swipeDebug?.(`scroll off by ${Math.round(off)}`);
    if (!rest.isConnected) return cancelMotion();
    // On touch screens nothing else may scroll the feed, yet iOS Safari can
    // still play a leftover scroll of its own back toward the previous
    // article. Hold the destination so the glide carries on, rather than
    // ending it and showing the article snapped into place.
    if (held || feed.classList.contains('touch-pages')) feed.scrollTop = feedCardTop(rest);
    else cancelMotion();
  }, {passive: true});
  // A new height moves every article. Finish what was moving; an up/down drag
  // keeps its offset from the article under the finger.
  window.addEventListener('resize', () => {
    clearTaps();
    clearTimeout(pressTimer);
    if (held?.axis === 'y' && rest.isConnected) { measure(); anchor(rest); paint(motionTime(nextFrame())); }
    else settleNow();
    // The scroll offset can still refer to the old card height. Wait for the
    // reanchored scroll before retiring any cards.
    clearTimeout(pruneTimer);
  });
  window.addEventListener('feed-reset', cancelMotion);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { saveGesture++; settleNow(); }
  });

  // The pager owns vertical touch movement, so the browser never pans the
  // feed. A magnified page gets native panning back to move around.
  const touchPages = 'ontouchstart' in window && !!window.visualViewport;
  function syncTouchPages() {
    const magnified = feedZoomed();
    if (touchPages) feed.classList.toggle('touch-pages', !magnified);
    if (magnified) { pauseTaps(); settleNow(); }
  }
  if (touchPages) syncTouchPages();
  window.visualViewport?.addEventListener('resize', syncTouchPages);

  // Wheel events cover trackpads, including laptops with touchscreens.
  // One gesture, including its momentum tail, moves at most one article.
  const GESTURE_GAP = 240;
  let wheelLast = -Infinity, wheelX = 0, wheelY = 0, wheelAxis = '', wheelUsed = false;
  // A Mac trackpad keeps sending a flick's momentum for a second or two, and a
  // new swipe cuts in with no pause, so the gap alone can't tell them apart.
  // Momentum only slows down and never turns back: after a flick has slowed
  // to half its speed, a clear speed-up (twice in a row) or a turn back of a
  // full step is a new swipe. Speeds are px/ms between the events' own times,
  // so events the browser merged or held back during a busy moment don't count.
  const NEW_SWIPE_AFTER = 200, FLICK_PEAK = .8, SWIPE_SPEED = .3;
  let wheelUsedAt = 0, wheelAt = 0, wheelPeak = 0, wheelLow = Infinity, wheelRising = 0, wheelBack = 0;
  function resetWheel() {
    wheelLast = -Infinity; wheelX = wheelY = 0; wheelAxis = ''; wheelUsed = false;
    wheelPeak = 0; wheelLow = Infinity; wheelRising = 0; wheelBack = 0;
    clearTimeout(wheelStop);
    if (wheelHeld && held === wheelHeld) springBack(0, motionTime(nextFrame()));
    wheelHeld = null;
  }
  function useWheel(now) {
    if (!wheelUsed) wheelUsedAt = now;
    wheelUsed = true;
  }
  function newSwipeInTail(now, gap, dx, dy) {
    const along = wheelAxis === 'x' ? dx * Math.sign(wheelX) : dy * Math.sign(wheelY);
    wheelBack = along < 0 ? wheelBack - along : 0;
    const since = now - wheelUsedAt, speed = Math.hypot(dx, dy) / Math.max(12, gap);
    if (since >= 120 && wheelBack >= 24) return true;
    if (since >= NEW_SWIPE_AFTER && wheelPeak >= FLICK_PEAK && wheelLow <= wheelPeak * .5 &&
        speed >= Math.max(wheelLow * 2.5, SWIPE_SPEED)) return ++wheelRising >= 2;
    wheelRising = 0;
    if (speed > wheelPeak) wheelPeak = wheelLow = speed;
    else wheelLow = Math.min(wheelLow, speed);
    return false;
  }
  // Sideways, the article follows the fingers, and leaves once it has gone far
  // enough. A page can't tell when fingers lift from a trackpad: an article
  // that stops short of that goes back after WHEEL_STOP.
  const WHEEL_STOP = 160, WHEEL_TELL = 8; // ms, and px before the direction shows
  let wheelHeld = null, wheelMoves = [], wheelStop = null;
  function followWheel(at) {
    // Natural scrolling reports negative deltaX for a rightward finger swipe.
    const way = -Math.sign(wheelX), far = Math.abs(wheelX);
    if (!wheelHeld || held !== wheelHeld) {
      // A wheel that tilts goes the whole way in one step, like a key.
      if (far >= SIDE_FAR) { fly(way, 0, true); return true; }
      if (!hold('x', {desk: true})) { springBack(0, motionTime(nextFrame())); return true; }
      wheelHeld = held;
      wheelMoves = [{x: 0, t: at - 16}];
    }
    held.by = way * Math.max(0, far - WHEEL_TELL) * SIDE_FAR / (SIDE_FAR - WHEEL_TELL);
    wheelMoves.push({x: held.by, t: at});
    if (wheelMoves.length > 5) wheelMoves.shift();
    clearTimeout(wheelStop);
    const t = motionTime(nextFrame());
    if (far >= SIDE_FAR) {
      wheelHeld = null;
      releaseAside(way, speedOf(wheelMoves, at), t);
      return true;
    }
    paint(t);
    wheelStop = setTimeout(resetWheel, WHEEL_STOP);
    return false;
  }
  window.addEventListener('feed-reset', resetWheel);
  window.addEventListener('resize', resetWheel);
  feed.addEventListener('wheel', ev => {
    // Pinch zoom and modified scrolling retain their browser behavior.
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || feedInputBlocked() ||
        ev.target.closest('input,textarea,select,[contenteditable="true"]')) return resetWheel();
    if (held && held !== wheelHeld) { if (ev.cancelable) ev.preventDefault(); return; }
    const now = performance.now(), at = ev.timeStamp > 0 ? ev.timeStamp : now;
    if (now - wheelLast > GESTURE_GAP) resetWheel();
    const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? feed.clientHeight : 1;
    const dx = (ev.deltaX || 0) * unit, dy = (ev.deltaY || 0) * unit;
    if (wheelUsed && newSwipeInTail(now, at - wheelAt, dx, dy)) resetWheel();
    wheelLast = now; wheelAt = at;
    wheelX += dx; wheelY += dy;
    if (!wheelAxis && Math.max(Math.abs(wheelX), Math.abs(wheelY)) >= WHEEL_TELL) {
      if (Math.abs(wheelX) > Math.abs(wheelY) * 1.4) wheelAxis = 'x';
      else if (Math.abs(wheelY) >= Math.abs(wheelX)) wheelAxis = 'y';
    }
    if (ev.cancelable) ev.preventDefault();
    if (keysWait() || wheelUsed) { useWheel(now); return; }
    if (wheelAxis !== 'x' || !swipeEnabled) {
      if (Math.abs(wheelY) < 24) return;
      useWheel(now);
      pagerStep(Math.sign(wheelY));
      return;
    }
    if (followWheel(at)) useWheel(now);
  }, {passive:false});

  // How fast a trackpad or the mouse is going, from its last few moves (px/ms).
  // One that has stopped sends none.
  function speedOf(moves, now) {
    const first = moves[0], last = moves[moves.length - 1], ms = last.t - first.t;
    return ms > 0 && now - last.t < 80 ? (last.x - first.x) / ms : 0;
  }

  // ── DESKTOP: mouse dragging (non-touch devices) ──
  if (!HAS_TOUCH) {
    let mCard = null, mDragging = false, mStartX = 0, mStartY = 0, moves = [];

    document.addEventListener('mousedown', ev => {
      if (ev.button !== 0 || !ambientEnabled || !swipeEnabled || feedInputBlocked()) return;
      const card = ev.target.closest('.card');
      if (!card || !feed.contains(card) || ev.target.closest('button,.acts,a')) return;
      mCard = card; mDragging = false;
      mStartX = ev.clientX; mStartY = ev.clientY;
      moves = [{x: ev.clientX, t: performance.now()}];
    });

    document.addEventListener('mousemove', ev => {
      if (!mCard) return;
      const dx = ev.clientX - mStartX, dy = ev.clientY - mStartY;
      if (!mDragging) {
        if (Math.abs(dy) > Math.abs(dx) + 8) { mCard = null; return; }
        if (Math.abs(dx) <= 6) return;
        if (!hold('x', {desk: true})) { mCard = null; return; }
        mDragging = true;
        held.fadeFrom = Math.abs(dx);
        // Pressing the button on a picture focused it. This is a swipe, not a
        // click on it, so the arrow keys go on working.
        feed.focus({preventScroll: true});
        document.body.classList.add('dragging');
      }
      if (held?.axis !== 'x') { mCard = null; mDragging = false; return; }
      moves.push({x: ev.clientX, t: performance.now()});
      if (moves.length > 5) moves.shift();
      held.by = dx;
      paint(motionTime(nextFrame()));
      ev.preventDefault();
    });

    const endMouseDrag = () => {
      if (!mCard) return;
      const wasDragging = mDragging;
      mCard = null; mDragging = false;
      document.body.classList.remove('dragging');
      if (!wasDragging || held?.axis !== 'x') return;
      // Swallow the click that follows a drag so it can't hit a button
      const swallow = e => { e.stopPropagation(); e.preventDefault(); };
      document.addEventListener('click', swallow, {capture:true, once:true});
      setTimeout(() => document.removeEventListener('click', swallow, {capture:true}), 60);
      const speed = speedOf(moves, performance.now());
      const flick = Math.abs(speed) > .55 && Math.abs(held.by) > 30 && speed * held.by > 0 ? Math.sign(speed) : 0;
      releaseAside(flick, speed, motionTime(nextFrame()));
    };
    const cancelMouseDrag = () => {
      mCard = null; mDragging = false;
      if (held?.axis === 'x') land();
      document.body.classList.remove('dragging');
    };
    // A lost release must not keep blocking independent trackpad gestures.
    window.addEventListener('blur', cancelMouseDrag);
    window.addEventListener('feed-reset', cancelMouseDrag);
    window.addEventListener('ambient-preference-change',()=>{if(!ambientEnabled)cancelMouseDrag();});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelMouseDrag();});
    document.addEventListener('dragstart',ev=>{if(ambientEnabled&&swipeEnabled&&mCard)ev.preventDefault();});
    document.addEventListener('mouseup', endMouseDrag);
    document.addEventListener('mouseleave', endMouseDrag);
  }

  // ── DESKTOP: keyboard shortcuts ──
  // A key that repeats, or is pressed again before the next article can be
  // seen, must not save or skip it unread.
  const KEYS_REST = 400;
  let keysUntil = 0;
  const keysWait = () => performance.now() < keysUntil;
  function flyByKey(dir) {
    const card = curCard();
    fly(dir, 0, true);
    if (curCard() !== card) keysUntil = performance.now() + KEYS_REST;
  }
  document.addEventListener('keydown', ev => {
    // Preserve browser shortcuts and native button/link activation, and never
    // navigate or save the feed through an open settings panel or dialog.
    if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || ev.isComposing) return;
    if (ev.target.closest('input,textarea,select,button,a,summary,[role="button"],[contenteditable="true"]')) return;
    if (feedInputBlocked()) {
      if (ev.key === ' ' && document.getElementById('ambientOverlay').classList.contains('open')) {
        ev.preventDefault(); if (!ev.repeat) closeAmbient();
      }
      return;
    }
    if (keysWait() && ['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','PageDown','PageUp','Home','End',' '].includes(ev.key)) { ev.preventDefault(); return; }

    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      // A held key pages at a pace the eye can follow.
      if (ev.repeat && rest && Math.abs(springAt(feedY, motionTime(nextFrame()))) > height * .3) return;
      pagerStep(ev.key === 'ArrowDown' ? 1 : -1);
      return;
    }

    const card = curCard(); if (!card) return;
    // Holding Up/Down pages the feed. Save, skip and article actions need a fresh press.
    if (ev.repeat) {
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight' || (ev.key === ' ' && ambientEnabled)) ev.preventDefault();
      return;
    }
    const id = card.dataset.id;
    switch (ev.key) {
      case ' ': if (ambientEnabled) { ev.preventDefault(); openAmbient(card); } break;
      case 'ArrowLeft':  ev.preventDefault(); flyByKey(-1); break;
      case 'ArrowRight': ev.preventDefault(); flyByKey(1); break;
      case 'l': case 'L': toggleLike(id); break;
      case 's': case 'S': { const a = articles.find(x => x.id === id); if (a) doShare(a); break; }
      case 'r': case 'R': { const a = articles.find(x => x.id === id); if (a) window.open(a.url, '_blank', 'noopener'); break; }

      case 'm': case 'M': { const a = articles.find(x => x.id === id); if (a?.src === 'how') openMap(a); break; }
    }
  });
})();

// ── KEYBOARD BAR (desktop) ────────────────────────────────────────────────
(function() {
  const bar = document.getElementById('kbBar');
  if (!bar || 'ontouchstart' in window) return;
  let hideTimer = null;
  function showBar() {
    if (!kbBarEnabled) { bar.classList.remove('show'); return; }
    bar.classList.add('show');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => bar.classList.remove('show'), 4000);
  }
  showBar();
  document.addEventListener('mousemove', showBar);
  document.addEventListener('keydown', showBar);
})();

// ── MAP EXPLORER (Wikivoyage) ─────────────────────────────────────────────
// Browser-visible key; domain restrictions are managed by the owner in CARTO.
const CARTO_BASEMAP_KEY = document.querySelector('meta[name="carto-basemap-key"]')?.content || '';
// Always the double-size tiles: the map rests between whole zoom levels, where
// single-size ones would be stretched and their labels blurred.
function cartoTileURL(isDark,key=CARTO_BASEMAP_KEY) {
  const style=isDark?'dark_all':'voyager';
  return 'https://{s}.basemaps.cartocdn.com/rastertiles/'+style+'/{z}/{x}/{y}@2x.png?key='+encodeURIComponent(key);
}
let mapInstance = null;
let mapTiles = null;
let mapMarker = null;
let mapRequest = 0;
let mapUserMoved = false;

// Wikivoyage records each destination's own coordinates, so "Paris (Texas)"
// is pinned in Texas. Free-text geocoding is only a fallback, and it keeps the
// disambiguation ("Paris, Texas") instead of stripping it.
const coordinateCache=new Map(),coordinatePending=new Map();
async function geocodePlace(article) {
  const key=typeof article==='string'?article:article.url+'|'+article.id;
  const hit=coordinateCache.get(key);if(hit&&Date.now()-hit.at<86400000)return hit.value;
  if(coordinatePending.has(key))return coordinatePending.get(key);
  const task=lookupCoordinates(article);coordinatePending.set(key,task);
  try{const value=await task;if(value){coordinateCache.delete(key);coordinateCache.set(key,{at:Date.now(),value});if(coordinateCache.size>200)coordinateCache.delete(coordinateCache.keys().next().value);}return value;}
  finally{coordinatePending.delete(key);}
}
async function lookupCoordinates(article) {
  const title = typeof article === 'string' ? article : String(article?.title || '');
  try {
    const id = wireId(article?.id), host = new URL(article?.url || '').hostname;
    if (/^v[1-9]\d{0,11}$/.test(id) && /^[a-z-]+\.wikivoyage\.org$/.test(host)) {
      const pageid = id.slice(1);
      const resp = await fetch(`https://${host}/w/api.php?action=query&format=json&origin=*&prop=coordinates&coprimary=primary&pageids=${pageid}`, {signal:AbortSignal.timeout(6000)});
      const c = resp.ok ? (await resp.json())?.query?.pages?.[pageid]?.coordinates?.[0] : null;
      if (c && Number.isFinite(c.lat) && Number.isFinite(c.lon)) return { lat: c.lat, lng: c.lon, display: '' };
    }
  } catch {}
  const q = encodeURIComponent(title.replace(/\s*\(([^()]*)\)\s*/g, ', $1').replace(/,\s*$/, '').trim());
  const url = `https://nominatim.openstreetmap.org/search?q=${q}&format=json&limit=1&accept-language=en`;
  try {
    const resp = await fetch(url,{signal:AbortSignal.timeout(8000)});
    if (!resp.ok) return null;
    const data = await resp.json();
    if(data?.length){const lat=Number(data[0].lat),lng=Number(data[0].lon);if(Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180)return {lat,lng,display:data[0].display_name};}
  } catch (e) { console.warn('Geocode failed:', e); }
  return null;
}

let mapLibraryPromise=null;
function ensureMapLibrary(){
  if(mapLibraryPromise)return mapLibraryPromise;
  const nodes=[];
  const load=(tag,url)=>new Promise((resolve,reject)=>{
    const el=document.createElement(tag);nodes.push(el);
    if(tag==='link'){el.rel='stylesheet';el.href=url;}else{el.src=url;el.async=true;}
    el.crossOrigin='anonymous';
    const timer=setTimeout(()=>{el.remove();reject(new Error('Map library timeout'));},10000);
    el.onload=()=>{clearTimeout(timer);resolve();};el.onerror=()=>{clearTimeout(timer);reject(new Error('Map library unavailable'));};
    document.head.appendChild(el);
  });
  mapLibraryPromise=Promise.all([
    load('link','https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'),
    load('script','https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js')
  ]).then(()=>{if(typeof L==='undefined')throw new Error('Map library unavailable');}).catch(error=>{nodes.forEach(el=>el.remove());mapLibraryPromise=null;throw error;});
  return mapLibraryPromise;
}

// The map is built once and reused. Its tiles follow the theme each time it opens.
function showMap(canvas, center, zoom) {
  const tiles = cartoTileURL(!document.body.classList.contains('light'));
  if (mapInstance) {
    mapTiles.setUrl(tiles);
    mapInstance.setView(center, zoom, { animate: false });
    return;
  }
  mapInstance = L.map(canvas, { zoomControl: false, attributionControl: true, scrollWheelZoom: false, zoomSnap: 0, minZoom: 1 }).setView(center, zoom);
  mapTiles = L.tileLayer(tiles, {
    maxZoom: 19, subdomains: 'abcd', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  }).addTo(mapInstance);
  L.control.zoom({ position: 'bottomright' }).addTo(mapInstance);
  smoothMapZoom(mapInstance, mapTiles, canvas);
}

// Leaflet turns every bit of wheel movement into a jump of a whole zoom level and
// ignores whatever arrives while that jump is animated, so a trackpad pinch
// stutters. Here every way to zoom moves one target, and the map glides to it a
// little each frame, holding still the place under the pointer. It draws through
// the same internal calls as Leaflet's own touch pinch (1.9.4, pinned above).
function smoothMapZoom(map, tiles, canvas) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let frame = 0, last = 0, goal = 0, ease = 0, point = null, place = null, lastTiles = 0;
  const clamp = zoom => Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), zoom));
  const zoomNow = () => frame ? goal : map.getZoom();

  // Whole pixels at rest keep the tiles sharp. While they are scaled, rounding
  // would make them tremble.
  const rounded = tiles._setZoomTransform;
  tiles._setZoomTransform = function (level, center, zoom) {
    if (!frame) return rounded.call(this, level, center, zoom);
    const origin = map.project(center, zoom).subtract(map.getSize().divideBy(2)).add(map._getMapPanePos());
    const scale = map.getZoomScale(zoom, level.zoom);
    L.DomUtil.setTransform(level.el, level.origin.multiplyBy(scale).subtract(origin), scale);
  };

  const draw = zoom => {
    const center = map.unproject(map.project(place, zoom).subtract(point).add(map.getSize().divideBy(2)), zoom);
    map._move(center, zoom, { pinch: true, round: false });
  };
  const finish = () => {
    cancelAnimationFrame(frame); frame = 0;
    map._move(map.getCenter(), map.getZoom(), { pinch: true, round: false });
    map._moveEnd(true);
  };
  const tick = now => {
    // The first frame has no previous one; a long gap must not become a leap.
    const passed = last ? Math.min(now - last, 50) : 16;
    last = now;
    const zoom = map.getZoom(), left = goal - zoom;
    const done = Math.abs(left) < .002 || !ease;
    draw(done ? goal : zoom + left * (1 - Math.exp(-passed / ease)));
    if (done) { finish(); return; }
    // Fill the edges on the way out instead of only at the end.
    if (now - lastTiles > 120) { lastTiles = now; tiles._update(); }
    frame = requestAnimationFrame(tick);
  };
  // `at` is the spot in the map that stays where it is; `ms` is how closely the
  // map follows the target.
  const zoomTo = (zoom, at, ms) => {
    if (map._animatingZoom) map._onZoomTransitionEnd();
    // A pointer that stays put keeps its place, so rounding can't add up.
    if (!frame || !point.equals(at)) { point = at; place = map.containerPointToLatLng(at); }
    goal = clamp(zoom); ease = reduced?.matches ? 0 : ms;
    if (frame) return;
    if (Math.abs(goal - map.getZoom()) < 1e-6) return;
    stopMap.call(map);
    last = lastTiles = 0;
    map._moveStart(true, false);
    frame = requestAnimationFrame(tick);
  };
  // Leaflet stops whatever moves before a drag, a touch pinch or a new view.
  const stopMap = map._stop;
  map._stop = function () { if (frame) finish(); return stopMap.call(this); };

  // Buttons, keys and double-clicks go to the next whole level. Pressing again on
  // the way there adds another.
  const step = (by, at = map.getSize().divideBy(2)) => {
    if (!by) return map;
    const from = zoomNow();
    zoomTo(by > 0 ? Math.floor(from + .01) + by : Math.ceil(from - .01) + by, at, 80);
    return map;
  };
  map.zoomIn = (by = 1) => step(by);
  map.zoomOut = (by = 1) => step(-by);
  map.setZoom = zoom => step(zoom - map.getZoom());
  map.setZoomAround = (at, zoom) => step(zoom - map.getZoom(), at);

  // Listening on the way down reaches the place's label too, which keeps the wheel
  // to itself.
  canvas.addEventListener('wheel', ev => {
    ev.preventDefault(); ev.stopPropagation();
    if (!ev.deltaY || map.dragging?.moving()) return;
    // The wheel stops here in capture, before the opening panel's other listeners.
    mapUserMoved = true;
    const by = mapWheelZoom(ev);
    zoomTo(zoomNow() + by, map.mouseEventToContainerPoint(ev), ev.ctrlKey ? 30 : 70);
  }, { passive: false, capture: true });

  // Safari on a Mac reports a trackpad pinch as gesture events. On touch screens
  // it sends them as well, and there Leaflet's touch pinch does the work.
  let touches = 0, startZoom = 0;
  ['touchstart', 'touchend', 'touchcancel'].forEach(type => canvas.addEventListener(type, ev => { touches = ev.touches.length; }, { passive: true, capture: true }));
  canvas.addEventListener('gesturestart', () => { startZoom = zoomNow(); }, true);
  canvas.addEventListener('gesturechange', ev => {
    if (touches || !(ev.scale > 0)) return;
    mapUserMoved = true;
    zoomTo(startZoom + Math.log2(ev.scale), map.mouseEventToContainerPoint(ev), 30);
  }, true);
}

// Zoom levels for one wheel event, never more than one. Browsers report a trackpad
// pinch as a wheel with Ctrl held, at 100 times the logarithm of the fingers'
// spread, so the map can follow them exactly. A notch of a mouse wheel is a whole
// level, and a two-finger scroll moves a level per 180 pixels.
function mapWheelZoom(ev) {
  const cap = levels => Math.max(-1, Math.min(1, levels));
  if (ev.deltaMode) return cap(-ev.deltaY / (ev.deltaMode === 1 ? 3 : 1));
  if (ev.ctrlKey) return cap(-ev.deltaY / (100 * Math.LN2));
  const size = Math.abs(ev.deltaY), ticks = Math.abs(ev.wheelDeltaY || 0);
  // On a Mac, a mouse wheel counts in multiples of this odd number and starts with
  // a single one, too little to notice.
  if (size % 4.000244140625 === 0) return -Math.sign(ev.deltaY) * cap(Math.max(.25, size / 180));
  // Elsewhere a notch is 120 ticks, divided by the screen's scale in some browsers.
  // Trackpads on a Mac report exactly three ticks per pixel.
  const whole = size >= 30 && ticks > 0 && (ticks % 120 === 0 || Math.round(ticks * devicePixelRatio) % 120 === 0);
  return whole && Math.abs(ticks - size * 3) > 1 ? -Math.sign(ev.deltaY) : cap(-ev.deltaY / 180);
}

async function openMap(article) {
  const request=++mapRequest;
  if (mapMarker) { mapMarker.remove(); mapMarker = null; }
  closeAllPanels();closeBurger();
  const overlay = document.getElementById('mapOverlay');
  const loading = document.getElementById('mapLoading');
  const canvas = document.getElementById('mapCanvas');
  const titleEl = document.getElementById('mapTitle');
  const badgeText = document.getElementById('mapBadgeText');
  const readLink = document.getElementById('mapReadLink');

  // Show overlay with loading state
  titleEl.textContent = article.title;
  badgeText.textContent = article.title;
  readLink.href = article.url;
  loading.querySelector('.map-loading-text').textContent = 'Loading map…';
  loading.classList.remove('hidden');
  overlay.classList.add('open');

  try { await ensureMapLibrary(); } catch {
    if(request===mapRequest)loading.querySelector('.map-loading-text').textContent='Map could not load. Close it and try again.';
    return;
  }
  if(request!==mapRequest||!overlay.classList.contains('open'))return;
  // Small delay to let CSS transition start before heavy work
  await new Promise(r => setTimeout(r, 50));

  // Geocode the place
  const geo = await geocodePlace(article);
  if(request!==mapRequest||!overlay.classList.contains('open'))return;
  if (!geo) {
    loading.querySelector('.map-loading-text').textContent = 'Could not locate this place';
    // Keep the failure visible over a world view, and never show the previous
    // destination as this place.
    try {
      showMap(canvas, [20, 0], 2);
      setTimeout(() => mapInstance.invalidateSize(), 200);
      setTimeout(() => mapInstance.invalidateSize(), 500);
    } catch (e) { console.warn('Map init failed:', e); }
    return;
  }

  loading.classList.add('hidden');

  try {
    showMap(canvas, [geo.lat, geo.lng], 5);
    mapUserMoved = false;
    mapInstance.invalidateSize({ pan: false });
    mapInstance.setView([geo.lat, geo.lng], 5, { animate: false });

    // Custom marker
    const markerIcon = L.divIcon({
      className: 'map-marker-custom',
      html: '<div class="map-pin"><div class="map-pin-dot"></div><div class="map-pin-ring"></div></div>',
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });
    if (mapMarker) mapMarker.remove();
    mapMarker = L.marker([geo.lat, geo.lng], { icon: markerIcon }).addTo(mapInstance);
    mapMarker.bindPopup(`<strong>${esc(article.title)}</strong>${geo.display ? `<br><span style="font-size:12px;opacity:.7">${esc(geo.display.split(',').slice(0,3).join(','))}</span>` : ''}`, { autoPan: false }).openPopup();

    // The panel is still opening, so measure again as it settles and keep the pin
    // in the middle until the reader moves the map. An animated pan here would be
    // cut short by the resize and leave the pin off-centre.
    const recentre = () => {
      if (request !== mapRequest || mapUserMoved) return;
      mapInstance.invalidateSize({ pan: false });
      mapInstance.setView([geo.lat, geo.lng], mapInstance.getZoom(), { animate: false });
    };
    [100, 350, 700].forEach(ms => setTimeout(recentre, ms));
  } catch (e) {
    console.warn('Map render failed:', e);
    loading.querySelector('.map-loading-text').textContent = 'Map failed to render';
    loading.classList.remove('hidden');
  }
}

function closeMap() {
  mapRequest++;
  mapInstance?._stop();
  document.getElementById('mapOverlay').classList.remove('open');
  document.getElementById('feed').focus();
}
document.getElementById('mapClose').addEventListener('click', closeMap);
document.getElementById('mapOverlay').addEventListener('click', ev => {
  if (ev.target === ev.currentTarget) closeMap();
});

// Prevent browser zoom on map (trackpad pinch-to-zoom sends wheel+ctrlKey)
const mapContainer = document.getElementById('mapOverlay');
['pointerdown', 'keydown'].forEach(type => document.getElementById('mapCanvas').addEventListener(type, () => { mapUserMoved = true; }, { passive: true }));
mapContainer.addEventListener('wheel', ev => {
  if (ev.ctrlKey) ev.preventDefault();
}, { passive: false });
// Safari non-standard pinch events
mapContainer.addEventListener('gesturestart', ev => ev.preventDefault(), { passive: false });
mapContainer.addEventListener('gesturechange', ev => ev.preventDefault(), { passive: false });

// ── DYNAMIC KB HINTS ─────────────────────────────────────────────────────
function updateKbHints() {
  const card = getCurrentFeedCard();
  const a = card ? articles.find(x => x.id === card.dataset.id) : null;
  const mEl = document.getElementById('kbMapHint');
  if (mEl) mEl.style.display = (a?.src === 'how') ? '' : 'none';
}

// ── DID YOU KNOW ────────────────────────────────────────────────────────────
// Wikipedia's most opened "Did you know" hooks, each with whole sentences from
// its article that explain it (scripts/build-facts.mjs). One joins the
// unfiltered English feed every FACT_GAP cards or so, never sooner than the
// smallest gap, and only once its photo is here. Settings has the switch.
const FACT_FILES = 64, FACT_GAP = [8, 16], FACT_FIRST = [3, 8];
const between = ([least, most]) => least + Math.floor(Math.random() * (most - least + 1));
let facts = [], factsLoading = false, readyFact = null, cardsToFact = between(FACT_FIRST), factRetryAt = 0;
const factsWanted = () => mixFacts && curLang === 'en' && curMode === 'wiki' && !curTopics.size && !helpOnly();
const factFits = a => !feedSeen.has(a.id) && !wasRead(a) && !liked.has(savedKey(a));
// One small file lasts for about 80 cards, so most openings read one.
async function prepareFact() {
  if (factsLoading || readyFact || Date.now() < factRetryAt) return;
  factsLoading = true;
  try {
    let fact;
    while (!(fact = facts.pop())) {
      const response = await fetch('/data/facts/' + String(Math.floor(Math.random() * FACT_FILES)).padStart(2, '0') + '.json');
      if (!response.ok) throw Error('facts ' + response.status);
      facts = shuffled((await response.json()).filter(a => a?.id && a.img && a.fact && factFits(a)));
      // A reader who has seen this whole file gets another one later.
      if (!facts.length) throw Error('no unread facts');
    }
    const photo = new Image();
    photo.src = fact.img;
    await photo.decode();
    readyFact = fact;
  } catch { factRetryAt = Date.now() + 5000; }
  factsLoading = false;
}
function withFacts(batch) {
  if (!factsWanted()) return batch;
  const out = [];
  for (const a of batch) {
    // "On this day" cards get their own moment: a fact waits for the next card.
    if (--cardsToFact <= 0 && readyFact && !todayInfo?.matches?.[a.id]) {
      if (factFits(readyFact)) { feedSeen.add(readyFact.id); out.push(readyFact); cardsToFact = between(FACT_GAP); }
      readyFact = null;
    }
    out.push(a);
  }
  prepareFact();
  return out;
}
// The light on the card comes from wherever the headline's lamp is. fitExcerptBody
// calls this whenever the card's layout changes, so nothing is measured or
// painted as the card is reached.
function placeLamp(card) {
  const bulb = card.querySelector('.fact-bulb').getBoundingClientRect(), box = card.getBoundingClientRect();
  card.style.setProperty('--lamp-x', bulb.left + bulb.width / 2 - box.left + 'px');
  card.style.setProperty('--lamp-y', bulb.top + bulb.height / 2 - box.top + 'px');
}
function lightFact(card) {
  if (card?.classList.contains('is-fact')) card.classList.add('fact-lit');
}
// A turned or folded device may have room for the larger headline again.
window.addEventListener('resize', () => {
  document.querySelectorAll('#feed .card.fact-tight').forEach(card => card.classList.remove('fact-tight'));
});
function decorateFact(card, a) {
  card.classList.add('is-fact');
  const hook = card.querySelector('.art-title'), lead = document.createElement('span');
  lead.className = 'fact-lead';
  const glass = 'M8.6 16.6c-.2-1.5-.9-2.3-1.7-3.3A6.6 6.6 0 1 1 17.1 13.3c-.8 1-1.5 1.8-1.7 3.3Z', cap = '<path d="M9 19.2h6M10.4 21.6h3.2"/>';
  // The unlit bulb, and the lit one over it as a layer that only has to fade in.
  lead.innerHTML = `<span class="fact-bulb" aria-hidden="true"><svg class="fact-off" viewBox="0 0 24 24"><path d="${glass}"/>${cap}</svg><span class="fact-on"><svg viewBox="0 0 24 24"><path class="fact-glass" d="${glass}"/><path class="fact-wire" d="m9.7 10.2 1.3 1.5 1-1.7 1 1.7 1.3-1.5M12 11.7v4.9"/>${cap}</svg></span></span>Did you know`;
  hook.textContent = ' that ' + a.fact + '?';
  hook.prepend(lead);
  const from = document.createElement('p');
  from.className = 'fact-from'; from.dir = 'auto'; from.textContent = a.title;
  card.querySelector('.meta-row').remove();
  hook.after(from);
}

// "New" beside a setting, for its first two months.
if (Date.now() > Date.UTC(2027, 2, 1)) document.querySelectorAll('.new-tag').forEach(tag => tag.remove());

// ── ON THIS DAY (Easter egg) ────────────────────────────────────────────────
// Wikipedia's daily "On this day" list, matched by exact page ID (worker/today.js).
// A card whose subject was born, died, happened or is celebrated today gets a
// badge beside the source that gleams once when the card is reached. In the unfiltered
// Wikipedia feed, one of today's articles is also slipped in now and then:
// every new card rolls independently (never a fixed spacing), with a short
// minimum gap so two never arrive close together. Average: about 1 in 40.
const TODAY_LABELS = {born: 'Born on this day', died: 'Died on this day', event: 'On this day', holiday: 'Celebrated today'};
const TODAY_CHANCE = 1 / 30, TODAY_MIN_GAP = 10;
let todayInfo = null, todayLoading = null, cardsSinceToday = 0;
function monthDay(date = new Date()) { return String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0'); }
function todayData(date = new Date()) {
  const md = monthDay(date);
  if (todayInfo && todayInfo.md === md && todayInfo.lang === curLang) return todayInfo;
  loadToday();
  return null;
}
function loadToday() {
  const md = monthDay(), lang = curLang, key = lang + '|' + md;
  if (todayLoading === key || todayInfo?.md === md && todayInfo?.lang === lang) return;
  // A tab can outlive the date on its badges. Clear the old explanation
  // immediately, even if the new day's request fails or has no matches.
  if (todayInfo) {
    todayInfo = null;
    document.querySelectorAll('#feed .card.is-today').forEach(card => {
      card.querySelector('.today-badge')?.remove();
      card.classList.remove('is-today', 'today-revealed');
    });
    const dialog = document.getElementById('todayDialog');
    if (dialog?.open) dialog.close();
  }
  todayLoading = key;
  fetch(`/api/today?lang=${lang}&md=${md}`).then(r => r.ok ? r.json() : null).then(data => {
    if (!data || typeof data.matches !== 'object' || !Array.isArray(data.seeds) || lang !== curLang || md !== monthDay()) return;
    todayInfo = {md, lang, matches: data.matches, seeds: data.seeds.filter(a => validReserveArticle(a) && !hiddenMature(a))};
    document.querySelectorAll('#feed .card[data-id]').forEach(decorateToday);
  }).catch(() => {}).finally(() => {
    // After a failure, allow one retry a minute later.
    if (todayInfo?.md !== md || todayInfo?.lang !== lang) setTimeout(() => { if (todayLoading === key) todayLoading = null; }, 60000);
  });
}
function todayShown(md, year) {
  const saved = lsGet('ws_today_shown');
  return new Set(saved?.md === md && saved.year === year && saved.lang === curLang && Array.isArray(saved.ids) ? saved.ids : []);
}
function rollTodaySurprise() {
  cardsSinceToday++;
  if (curMode !== 'wiki' || curTopics.size || helpOnly() || depthLevel > 3 || articles.length < 3) return null;
  if (cardsSinceToday < TODAY_MIN_GAP || Math.random() >= TODAY_CHANCE) return null;
  const now = new Date();
  const info = todayData(now); if (!info) return null;
  const year = now.getFullYear(), shown = todayShown(info.md, year);
  const pick = shuffled(info.seeds).find(a => !feedSeen.has(a.id) && !shown.has(a.id) && !hiddenMature(a) && !articles.some(x => x.id === a.id));
  if (!pick) return null;
  feedSeen.add(pick.id); shown.add(pick.id);
  lsSet('ws_today_shown', {md: info.md, year, lang: curLang, ids: [...shown].slice(-200)});
  cardsSinceToday = 0;
  return {...pick};
}
function withTodaySurprises(batch) {
  const out = [];
  for (const a of batch) {
    const surprise = rollTodaySurprise();
    if (surprise) out.push(surprise);
    if (todayInfo?.matches?.[a.id]) cardsSinceToday = 0; // natural matches count too
    out.push(a);
  }
  return out;
}
function openTodayExplanation(article, match) {
  const dialog = document.getElementById('todayDialog');
  if (dialog.open) return;
  dialog.querySelector('.today-label').textContent = TODAY_LABELS[match.k];
  const year = dialog.querySelector('.today-year');
  year.hidden = !Number.isInteger(match.y) || match.y <= 0;
  year.textContent = year.hidden ? '' : String(match.y);
  dialog.querySelector('#todayTitle').textContent = article.title;
  dialog.querySelector('.today-explanation').textContent = match.text;
  dialog.querySelector('.today-source').href = 'https://' + curLang + '.wikipedia.org/?curid=' + article.id.slice(1);
  // Native dialog focus and Escape stay with this card, outside feed navigation.
  dialog.onkeydown = event => event.stopPropagation();
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  };
  dialog.showModal();
}
function decorateToday(card) {
  const id = card?.dataset?.id;
  if (!id || id[0] !== 'w' || card.classList.contains('is-today')) return;
  const match = todayData()?.matches?.[id];
  if (!match || !Object.hasOwn(TODAY_LABELS, match.k)) return;
  // Shared articles can belong to another edition with an identical page ID.
  const article = articles.find(a => a.id === id);
  if (!article || articleLang(article) !== curLang) return;
  // Older cached responses and some entries have only a kind and year.
  const canExplain = typeof match.text === 'string' && match.text.trim().length > 0;
  const badge = document.createElement(canExplain ? 'button' : 'span');
  badge.className = 'today-badge';
  if (canExplain) {
    badge.type = 'button';
    badge.setAttribute('aria-haspopup', 'dialog');
    badge.setAttribute('aria-controls', 'todayDialog');
    badge.title = 'Why today?';
    badge.addEventListener('click', () => {
      if (todayData()?.matches?.[id] === match) openTodayExplanation(article, match);
    });
  }
  badge.innerHTML = '<span class="today-pill"><span class="today-ico" aria-hidden="true">'+uiIcon('calendar')+'</span><span class="today-label"></span><span class="today-shine"></span></span>';
  badge.querySelector('.today-label').textContent = TODAY_LABELS[match.k];
  if (Number.isInteger(match.y) && match.y > 0) {
    const year = document.createElement('span'); year.className = 'today-year'; year.textContent = String(match.y);
    badge.querySelector('.today-pill').append(year);
  }
  card.querySelector('.chip').append(badge);
  card.classList.add('is-today');
  if (card === getCurrentFeedCard()) revealToday(card);
  // The feed's focus observer watches new cards, not late badge insertions.
  else if (canExplain) badge.tabIndex = -1;
}
function revealToday(card) {
  if (card?.classList.contains('is-today') && !card.classList.contains('today-revealed')) card.classList.add('today-revealed');
}

// ── SCROLL-BASED VIEW TRACKING ──────────────────────────────────────────
// Record each viewed card once per session so history remains useful.
const _viewedIds = new Set();
// A swipe passes the halfway mark while the next card is still moving. The
// history and stats writes (localStorage, heatmap rebuild) wait until the feed
// has been still for a moment and the browser is idle, so they never land
// under a moving finger or article.
const _pendingViews = new Map();
let _viewFlushTimer = 0;
function flushViews() {
  if (_viewFlushTimer) { clearTimeout(_viewFlushTimer); _viewFlushTimer = 0; }
  if (!_pendingViews.size) return;
  // A run of quick swipes needs one history write and one activity update
  // per source, even when more than 50 cards were seen before settling.
  const views = [..._pendingViews.values()];
  for (const key of _pendingViews.keys()) _viewedIds.add(key);
  rememberRead(_pendingViews.keys());
  _pendingViews.clear();
  const guides = views.filter(a => a.id.startsWith('v')).length;
  if (guides) bumpStat('how', guides);
  if (guides < views.length) bumpStat('wiki', views.length - guides);
  trackHistory(...views.slice(-50));
}
// Fetch and decode the photos of the next two cards while the reader is on this
// one, so two quick swipes don't decode them as the cards slide in.
function warmNextCard() {
  let card = getCurrentFeedCard();
  for (let ahead = 0; ahead < 2 && card; ahead++) {
    card = card.nextElementSibling;
    card?.querySelectorAll?.('img').forEach(img => {
      if (img.loading === 'lazy') img.loading = 'eager';
      img.decode?.().catch(() => {});
    });
  }
}
function scheduleViewFlush() {
  clearTimeout(_viewFlushTimer);
  _viewFlushTimer = setTimeout(() => {
    _viewFlushTimer = 0;
    if (feedGliding || feedMotionLocked) return scheduleViewFlush();
    const settled = () => {
      // Another gesture can start, or finish and start a new wait, meanwhile.
      if (_viewFlushTimer) return;
      if (feedGliding || feedMotionLocked) return scheduleViewFlush();
      flushViews(); warmNextCard();
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(settled, {timeout: 1000});
    else settled();
  }, 250);
}
function markViewed(card, defer = false) {
  const a = articles.find(x => x.id === card?.dataset?.id);
  if (!a) return;
  const key = savedKey(a);
  if (_viewedIds.has(key)) return;
  _pendingViews.set(key, a);
  if (defer) scheduleViewFlush();
  else flushViews();
}
function trackScrollView(defer = false) {
  if (document.body.classList.contains('settings-open') || document.hidden) return;
  const card = getCurrentFeedCard();
  if (card) { markViewed(card, defer); revealToday(card); lightFact(card); }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) flushViews();
  else { loadToday(); requestAnimationFrame(() => trackScrollView()); }
});
let _scrollTick = false;
window.addEventListener('pagehide', flushViews);
document.getElementById('feed').addEventListener('scroll', () => {
  if (_scrollTick || feedGliding) return; // coalesce to one rAF per frame; a glide records its view on landing
  _scrollTick = true;
  requestAnimationFrame(() => { _scrollTick = false; updateKbHints(); trackScrollView(true); });
}, { passive: true });

// ── INIT ────────────────────────────────────────────────────────────────────
const savedReady = loadPersistedState();
// Show saves, collections and history that another tab or the installed app
// changed while this one was open or in the background.
window.addEventListener('storage', ev => { if (ev.key === null || SHARED_KEYS.includes(ev.key)) refreshSavedState(); });
window.addEventListener('pageshow', ev => { if (ev.persisted) refreshSavedState(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshSavedState(); });
// A shared Wikivoyage guide opens in Wikivoyage mode, so the header and the
// cards that follow it match the guide.
if (/^v[1-9]\d{0,11}$/.test(new URLSearchParams(location.search).get('a') || '')) setMode('how', false);
syncActivityDisplay();
loadToday();
updateOfflineBanner();
boot();
// Auto-focus feed so arrow keys work immediately on desktop
requestAnimationFrame(() => document.getElementById('feed').focus());

// Clone a build-rendered shell and scope its ID references to this instance.
// A closing dialog may still be fading while a new one opens.
let uiTemplateSequence = 0;
function cloneUiTemplate(id) {
  const element = document.getElementById(id).content.firstElementChild.cloneNode(true);
  const suffix = '-instance-' + (++uiTemplateSequence), ids = new Map();
  for (const node of [element, ...element.querySelectorAll('[id]')]) {
    if (!node.id) continue;
    ids.set(node.id, node.id + suffix); node.id += suffix;
  }
  for (const node of [element, ...element.querySelectorAll('[for],[aria-labelledby],[aria-describedby],[aria-controls]')]) {
    for (const attr of ['for','aria-labelledby','aria-describedby','aria-controls']) {
      const value = node.getAttribute(attr);
      if (value) node.setAttribute(attr, value.split(/\s+/).map(key => ids.get(key) || key).join(' '));
    }
  }
  return element;
}
function openCollectionChooser(articleId) {
  const article=liked.get(articleId);if(!article)return;
  const trigger=document.activeElement;
  const dlg=cloneUiTemplate('collectionChooserTemplate');
  dlg.querySelector('.collection-article').textContent=article.title;
  const choices=dlg.querySelector('.collection-options');
  // Each choice holds its collection's name, not its position: another tab can
  // add or delete collections while this chooser is open. A choice whose
  // collection has gone refreshes the list instead of adding elsewhere.
  const fill=()=>{choices.replaceChildren();collections.forEach(col=>{const name=col.name,b=document.createElement('button');b.type='button';b.className='collection-choice';b.textContent=name+(col.ids.includes(articleId)?' ✓ Added':' · Add here');b.disabled=col.ids.includes(articleId);b.onclick=()=>{if(addToCollection(name,articleId))dlg.close();else if(!collections.some(c=>c.name===name))fill()};choices.append(b)})};
  fill();
  dlg.querySelector('form').onsubmit=e=>{e.preventDefault();const input=dlg.querySelector('input'),name=input.value.trim();if(!name){input.setCustomValidity(window.WSI18n?.translate('Enter a collection name')||'Enter a collection name');input.reportValidity();return}const found=collections.find(c=>c.name.toLowerCase()===name.toLowerCase());if(found?addToCollection(found.name,articleId):createCollection(name,[articleId]))dlg.close()};
  dlg.querySelector('input').oninput=e=>e.target.setCustomValidity('');
  const form=dlg.querySelector('form'),start=dlg.querySelector('.collection-start');
  if(!collections.length)dlg.querySelector('.collection-guidance').textContent='Create your first collection to organize this article.';
  dlg.querySelector('.collection-create').onclick=()=>{choices.hidden=true;start.hidden=true;form.hidden=false;dlg.querySelector('input').focus()};
  dlg.querySelector('.collection-back').onclick=()=>{form.hidden=true;choices.hidden=false;start.hidden=false;dlg.querySelector('.collection-create').focus()};
  start.querySelector('.source-close').onclick=()=>dlg.close();
  // Escape closes only this dialog, not the Saved Articles panel underneath.
  dlg.addEventListener('keydown',e=>e.stopPropagation());
  dlg.addEventListener('click',e=>{if(e.target===dlg){const r=dlg.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close()}});
  dlg.addEventListener('close',()=>{setTimeout(()=>dlg.remove(),400);if(trigger?.isConnected)trigger.focus({preventScroll:true});}); // let the closing fade finish
  document.body.append(dlg);dlg.showModal();
}
