import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
function harness(){
 const document={body:{classList:{toggle(){}},nodeType:0},documentElement:{}};
 const c=vm.createContext({window:{addEventListener(){}},document,Intl,MutationObserver:class{observe(){}}});
 const files=fs.readdirSync(new URL('../public/translations/',import.meta.url)).map(f=>'translations/'+f);
 for(const file of [...files,'i18n.js'])vm.runInContext(fs.readFileSync(new URL((file.endsWith('.html')?'../dist/':'../public/')+file,import.meta.url),'utf8'),c);
 return c.window;
}
test('every supported non-English language translates the core controls, not user text',()=>{
 const w=harness(),api=w.WSI18n;
 assert.equal(Object.keys(w.WS_TRANSLATIONS).length,14);
 for(const lang of Object.keys(w.WS_TRANSLATIONS)){
  for(const key of ['Settings','Read full article','Clear all topics','Country or region','Excerpt'])assert.ok(api.translate(key,lang)!==key,lang+': '+key);
  assert.equal(api.translate('My collection: A & B <travel>',lang),'My collection: A & B <travel>');
 }
 assert.equal(api.translate('Change ›','es'),'Cambiar ›');assert.equal(api.translate('🍽️ Food','fr'),'🍽️ Cuisine');
});
test('repeated language changes restore originals and handle freshly rendered control labels',()=>{
 const api=harness().WSI18n;
 const parent={closest:()=>null};const node={nodeType:3,parentElement:parent,nodeValue:'Save'};
 api.setLanguage('es');api.apply(node);assert.equal(node.nodeValue,'Guardar');
 api.setLanguage('fr');api.apply(node);assert.equal(node.nodeValue,'Enregistrer');
 node.nodeValue='Saved';api.apply(node);assert.equal(node.nodeValue,'Enregistré');
 api.setLanguage('en');api.apply(node);assert.equal(node.nodeValue,'Saved');
 node.parentElement={closest:()=>({})};node.nodeValue='Save';api.setLanguage('es');api.apply(node);assert.equal(node.nodeValue,'Save');
});
test('offline shell preloads every versioned interface asset referenced by the page',()=>{
 const html=fs.readFileSync(new URL('../dist/index.html',import.meta.url),'utf8'),sw=fs.readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
 const assets=[...html.matchAll(/(?:src|href)="(\/[^" ]+\?v=\d+)"/g)].map(m=>m[1]);
 assert.ok(assets.length>=7);
 for(const asset of assets)assert.ok(sw.includes("'"+asset+"'"),'Missing from offline shell: '+asset);
});

test('Hebrew is optional, translates controls, and returns to English',()=>{
 const api=harness().WSI18n;
 assert.equal(api.translate('Settings'),'Settings');
 api.setLanguage('he'); assert.equal(api.translate('Settings'),'הגדרות');
 api.setLanguage('en'); assert.equal(api.translate('Settings'),'Settings');
});

test('messages shown after an action are translated in every language, including collection names and counts',()=>{
 const w=harness(),api=w.WSI18n,langs=Object.keys(w.WS_TRANSLATIONS);
 const messages=['Why today?','Could not open the shared article','Continue browsing','Opened saved copy','Several places share this name. Add a region in parentheses or enter the full guide title.',
  'Could not save changes. Device storage is full or unavailable. Try again.','Enter one to three places separated by commas.','Link copied!','✨ Feed refreshed','📎 Opened shared article','Could not share. Open the article to copy its link.','Collection deleted',
  'No articles in this collection yet. Add some from the "All" tab.',"Swipe right or press Save to keep articles here. They'll be available offline too.",
  'Articles you view will appear here so you can find them again.','Waiting for Wikipedia','Waiting for Wikivoyage','We’ll retry automatically.','Your saved articles are still available.',
  "You're offline. Reconnect and try again. Your saved articles are still available.",
  '📍 Could not locate this place','Map could not load. Close it and try again.','❌ Map failed to render','Tap a collection below to add this article immediately.',
  '＋ Create new collection','Create a new collection','Create and save','Back','Create your first collection to organize this article.',
  'Shareable collections support up to 30 articles. Create a smaller collection to share.','Could not verify this collection. Please reopen the link to try again.',
  "No more matching guides","You've seen every guide that matches your travel filters.",'No matching guides','Nothing on Wikivoyage matches your travel filters.',
  'Try any trip style','Explore all destinations','Change filters','How place search works','Type a country, region or city, like Japan or Tuscany.',
  'To search several places at once, separate them with commas: Japan, Tuscany. Guides from each place take turns in your feed.',
  'Guides are matched using Wikivoyage’s geographic hierarchy, with their name and introduction as a fallback.',"When you've seen every matching guide, the feed tells you and lets you widen the search.",'🌍 Travel','View map','📖 Just now','Enter a collection name','Read on Wikivoyage ↗',
  "📡 You're offline. Cached articles still work",'A collection with this name already exists'];
 for(const lang of langs)for(const message of messages)assert.notEqual(api.translate(message,lang),message,lang+': '+message);
 const name='Sea $& life <b>';
 for(const lang of langs)for(const message of ['📁 Collection "'+name+'" created','Added to "'+name+'"',name+' · Add here',name+' ✓ Added','Save “'+name+'”?','Search for “'+name+'”']){
  const result=api.translate(message,lang);
  assert.notEqual(result,message,lang+': '+message);assert.ok(result.includes(name),lang+' keeps the collection name as typed: '+result);
 }
 for(const lang of langs)assert.match(api.translate('Add 12 articles to a new collection on this device.',lang),/12/,lang);
 for(const lang of langs)assert.notEqual(api.translate('Add 1 article to a new collection on this device.',lang),'Add 1 article to a new collection on this device.',lang);
 // The weekly squares' labels: the date and number are kept, and no word needs a plural form.
 assert.equal(api.translate('lunes, 21 dic: 1 article','es'),'lunes, 21 dic · Artículos: 1');
 assert.equal(api.translate('понедельник, 21 дек.: 12 articles','ru'),'понедельник, 21 дек. · Статьи: 12');
 assert.equal(api.translate('Added to "Viaje"','es'),'Añadido a "Viaje"');
});
test('every literal toast message in the app has a translation',()=>{
 const w=harness(),api=w.WSI18n;
 const code=['app.js','features.js'].map(f=>fs.readFileSync(new URL((f.endsWith('.html')?'../dist/':'../public/')+f,import.meta.url),'utf8')).join('\n');
 const literals=[...code.matchAll(/toast\((['"])((?:(?!\1).)+)\1\s*[,)]/g)].map(m=>m[2].replace(/\\'/g,"'"));
 assert.ok(literals.length>=8);
 for(const lang of Object.keys(w.WS_TRANSLATIONS))for(const text of literals)assert.notEqual(api.translate(text,lang),text,lang+': '+text);
});

test('each reader downloads only their own language, and every language works offline',()=>{
 const read=f=>fs.readFileSync(new URL((f.endsWith('.html')?'../dist/':'../public/')+f,import.meta.url),'utf8');
 const html=read('index.html'),sw=read('sw.js'),loader=read('lang.js');
 assert.doesNotMatch(html,/translations/,'the page itself loads no dictionary');
 assert.ok(html.indexOf('/lang.js?v=')<html.indexOf('<body'),'the loader starts in <head>');
 const version=loader.match(/const VERSION = (\d+);/)[1];
 const langs=fs.readdirSync(new URL('../public/translations/',import.meta.url)).map(f=>f.replace('.js',''));
 assert.equal(langs.length,14);
 for(const lang of langs){
  assert.ok(sw.includes(`'/translations/${lang}.js?v=${version}'`),'offline: '+lang);
  assert.match(read(`translations/${lang}.js`),new RegExp(`^\\(window\\.WS_TRANSLATIONS \\|\\|= \\{\\}\\)\\["${lang}"\\] = \\{`,'m'));
 }
});
test('a dictionary that arrives after the page is shown is applied to it',async()=>{
 const loads=[];let resolveLoad;
 const document={body:{classList:{toggle(){}},nodeType:0},documentElement:{},dispatchEvent(e){loads.push(e.type);}};
 const c=vm.createContext({window:{addEventListener(){}},document,Intl,Event:class{constructor(type){this.type=type;}},MutationObserver:class{observe(){}}});
 c.window.WSTranslations={load:lang=>{loads.push('load '+lang);return new Promise(r=>{resolveLoad=r;});}};
 vm.runInContext(fs.readFileSync(new URL('../public/i18n.js',import.meta.url),'utf8'),c);
 const api=c.window.WSI18n;
 api.setLanguage('es');
 assert.equal(api.translate('Settings'),'Settings','English until the dictionary arrives');
 vm.runInContext(fs.readFileSync(new URL('../public/translations/es.js',import.meta.url),'utf8'),c);
 resolveLoad(true);await new Promise(r=>setTimeout(r,0));
 assert.equal(api.translate('Settings'),'Ajustes');
 assert.deepEqual(loads,['load es','wsi18n:ready']);
 api.setLanguage('en');assert.equal(loads.length,2,'English needs no download');
});

test('an unavailable dictionary retries on reconnect for the current language only',async()=>{
 const handlers={},scripts=[],events=[];
 const window={addEventListener:(type,fn)=>{handlers[type]=fn;}};
 const document={body:{classList:{toggle(){}},nodeType:0},documentElement:{},dispatchEvent:e=>events.push(e.type),
  createElement:()=>({remove(){}}),head:{append:script=>scripts.push(script)}};
 const c=vm.createContext({window,document,Intl,Event,MutationObserver:class{observe(){}},
  URLSearchParams,location:{search:'?lang=en'},navigator:{onLine:false},setTimeout(){}});
 for(const file of ['lang.js','i18n.js'])vm.runInContext(readBuilt(file),c);
 const api=window.WSI18n;
 api.setLanguage('de');scripts.at(-1).onerror();
 api.setLanguage('he');scripts.at(-1).onload(); // A successful response without its dictionary.
 await new Promise(r=>setImmediate(r));
 assert.equal(api.translate('Settings'),'Settings');
 handlers.online();
 assert.deepEqual(scripts.map(s=>s.src.split('?')[0]),['/translations/de.js','/translations/he.js','/translations/he.js']);
 vm.runInContext(readBuilt('translations/he.js'),c);
 scripts.at(-1).onload();
 await new Promise(r=>setImmediate(r));
 assert.equal(api.translate('Settings'),'הגדרות');
 assert.deepEqual(events,['wsi18n:ready']);
 handlers.online();
 assert.equal(scripts.length,3,'a loaded dictionary needs no retry');
});

test('the gesture coach is translated in every language',()=>{
 const w=harness(),api=w.WSI18n;
 const html=fs.readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
 const coach=html.slice(html.indexOf('id="coach"'),html.indexOf('ptrIndicator'));
 const strings=[...coach.matchAll(/>([^<>]*\p{L}[^<>]*)</gu)].map(m=>m[1].trim()).filter(Boolean);
 assert.ok(strings.length>=7,strings.join(' | '));
 for(const lang of Object.keys(w.WS_TRANSLATIONS))for(const text of strings)assert.notEqual(api.translate(text,lang),text,lang+': '+text);
});

test('the About card gestures are translated in every language',()=>{
 const w=harness(),api=w.WSI18n;
 const html=fs.readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
 const strings=new Set();
 for(const block of html.split('class="about-gestures"').slice(1))for(const m of block.slice(0,block.indexOf('sp-about-contact')).matchAll(/>([^<>]*\p{L}[^<>]*)</gu))strings.add(m[1].trim());
 assert.deepEqual([...strings].sort(),['Ambient Mode','Long-press','Spacebar','Swipe left','Swipe right','to save','to skip']);
 for(const lang of Object.keys(w.WS_TRANSLATIONS))for(const text of strings)assert.notEqual(api.translate(text,lang),text,lang+': '+text);
});

const readBuilt=f=>fs.readFileSync(new URL((f.endsWith('.html')?'../dist/':'../public/')+f,import.meta.url),'utf8');
const textsIn=html=>[...html.matchAll(/>([^<>]*\p{L}[^<>]*)</gu)].map(m=>m[1].replace(/&#39;/g,"'").replace(/&amp;/g,'&').trim()).filter(Boolean);
test('About is translated in every language, in the reader and on /about/',()=>{
 const w=harness(),api=w.WSI18n,langs=Object.keys(w.WS_TRANSLATIONS);
 const reader=readBuilt('index.html'),page=readBuilt('about/index.html');
 const start=reader.indexOf('id="aboutDialog"'),dialog=reader.slice(start,reader.indexOf('</dialog>',start));
 const main=page.slice(page.indexOf('<header>'),page.indexOf('</main>'));
 const labels=[...dialog.matchAll(/aria-label="([^"]+)"/g)].map(m=>m[1]);
 const strings=[...new Set([...textsIn(dialog),...textsIn(main),...labels])].filter(s=>!['GitHub','contact@wikiscroll.com'].includes(s));
 assert.ok(strings.length>=47,strings.length+' strings');
 for(const lang of langs)for(const text of strings){
  assert.ok(w.WS_TRANSLATIONS[lang][text],lang+' has no entry for: '+text);
  // "Wikipedia:" and "Wikivoyage:" keep the brand name in several languages.
  if(!/^Wiki(pedia|voyage):$/.test(text))assert.notEqual(api.translate(text,lang),text,lang+': '+text);
 }
 const i18n=readBuilt('i18n.js');
 assert.doesNotMatch(i18n,/#aboutDialog/,'the About dialog is no longer skipped');
 assert.doesNotMatch(dialog,/class="about-copy" lang="en"/,'translated About is not marked as English');
});
test('the privacy policy stays English, says so in other languages, and its frame is translated',()=>{
 const w=harness(),api=w.WSI18n,langs=Object.keys(w.WS_TRANSLATIONS);
 const html=readBuilt('index.html'),i18n=readBuilt('i18n.js'),css=readBuilt('about.css');
 const start=html.indexOf('id="privacyDialog"'),dialog=html.slice(start,html.indexOf('</dialog>',start));
 assert.match(i18n,/#privacyDialog \.privacy-copy/,'only the policy text is skipped');
 const note=dialog.indexOf('<p class="privacy-note">This policy is available in English only.</p>');
 assert.ok(note>0&&note<dialog.indexOf('class="privacy-copy" lang="en"'),'the note sits above the English policy text');
 assert.match(css,/html\[lang="en"\] \.privacy-note\{display:none\}/,'English readers do not see the note');
 for(const lang of langs)for(const text of ['This policy is available in English only.','Privacy Policy','Close privacy policy'])
  assert.notEqual(api.translate(text,lang),text,lang+': '+text);
});
test('a topic that runs out is named in the reader\'s language',()=>{
 const w=harness(),api=w.WSI18n;
 for(const [lang,words] of Object.entries(w.WS_TRANSLATIONS)){
  const space=api.translate('No more Space articles right now. Showing your other topics.',lang);
  assert.ok(space.includes(words.Space)&&!space.includes('Space articles'),lang+': '+space);
  const history=api.translate('No more History articles right now. Showing your other topics.',lang);
  assert.ok(history.includes(words['Topic history']),lang+' names the History topic, not reading history: '+history);
 }
});
test('the end of the library speaks of the current library, not this week\'s',()=>{
 const w=harness(),api=w.WSI18n,app=readBuilt('app.js');
 assert.match(app,/You’ve seen every \$\{what\} in the current library\./);
 assert.doesNotMatch(app,/this week’s library/);
 for(const what of ['article','article in these topics','article that needs this help','article in these topics that needs this help','travel guide'])
  for(const lang of Object.keys(w.WS_TRANSLATIONS)){
   const text=`You’ve seen every ${what} in the current library.`;
   assert.notEqual(api.translate(text,lang),text,lang+': '+text);
   assert.ok(!Object.keys(w.WS_TRANSLATIONS[lang]).some(k=>k.includes('this week’s library')),lang+' keeps no stale entries');
  }
});
test('the map shows no English placeholder before a place is known',()=>{
 const html=readBuilt('index.html');
 assert.match(html,/id="mapTitle" dir="auto"><\/div>/);
 assert.match(html,/id="mapBadgeText" dir="auto"><\/span>/);
});
test('/about/ opens in the saved language, works offline, and does not ask for the card library',()=>{
 const page=readBuilt('about/index.html'),sw=readBuilt('sw.js');
 for(const asset of [...page.matchAll(/(?:src|href)="(\/[^" ]+\?v=\d+)"/g)].map(m=>m[1]))assert.ok(sw.includes("'"+asset+"'"),'offline shell: '+asset);
 assert.ok(page.indexOf('/lang.js?v=')<page.indexOf('<body'),'the loader starts in <head>');
 assert.ok(page.indexOf('/i18n.js?v=')<page.indexOf('/about-page.js?v='),'i18n.js loads before the page script');
 const run=(search,saved,attribute)=>{
  let fetched=0;const window={fetch:true},scripts=[];
  vm.runInNewContext(readBuilt('lang.js'),{window,navigator:{onLine:true},location:{search},URLSearchParams,setTimeout(){},
   localStorage:{getItem:()=>saved===undefined?null:JSON.stringify({lang:saved})},fetch:()=>{fetched++;return new Promise(()=>{})},
   document:{currentScript:{hasAttribute:name=>name===attribute},documentElement:{classList:{add(){},remove(){}}},head:{append:s=>scripts.push(s)},createElement:()=>({})}});
  if(window.WSTranslations.lang==='en')assert.equal(scripts.length,0,'built-in English needs no dictionary');
  return {lang:window.WSTranslations.lang,fetched};
 };
 assert.deepEqual(run('','ja','data-no-library'),{lang:'ja',fetched:0});
 assert.deepEqual(run('?lang=pl','ja',''),{lang:'pl',fetched:1},'the reader still asks for its library early');
 assert.deepEqual(run('?lang=sv',undefined,'data-no-library'),{lang:'en',fetched:0},'an unsupported language falls back to English');
 const calls=[],document={title:'About WikiScroll',addEventListener:(type,fn)=>calls.push(type)};
 vm.runInNewContext(readBuilt('about-page.js'),{document,window:{WSTranslations:{lang:'es'},WSI18n:{setLanguage:lang=>calls.push(lang),translate:text=>text==='About WikiScroll'?'Acerca de WikiScroll':text}}});
 assert.deepEqual(calls,['wsi18n:ready','es']);
 assert.equal(document.title,'Acerca de WikiScroll');
});
