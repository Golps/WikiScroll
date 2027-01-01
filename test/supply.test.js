import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {roots,topicResponse} from '../worker/topics.js';
import {TOPICS,cardSets,topicCategories,placeIndex} from '../scripts/build-library.mjs';
import {HELP_TYPES,availableHelpTypes} from '../worker/needs.js';

const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const supply = source.slice(source.indexOf('// ── PREFETCH QUEUE'), source.indexOf('// ── FEED GEOMETRY'));
const voyage = source.slice(source.indexOf('const VOYAGE_LANGS'),source.indexOf('\n',source.indexOf('function voyageLang(')));
const helpConfig=Object.fromEntries(Object.entries(HELP_TYPES).map(([id,needs])=>[id,{needs,langs:['en','de','fr','es'].filter(lang=>availableHelpTypes(lang).includes(id))}]));
const article = (n, src = 'wiki') => ({id:(src === 'wiki' ? 'w' : 'v') + n, src, title:'Article ' + n, body:'A meaningful introduction with enough detail to make this a readable card.', img:'https://upload.wikimedia.org/example-' + n + '.jpg', url:'https://en.' + (src === 'wiki' ? 'wikipedia' : 'wikivoyage') + '.org/wiki/Article_' + n});
const batch = (count, start = 1, src = 'wiki') => Array.from({length:count}, (_, i) => article(start + i, src));
const tick = async () => { for (let i=0; i<8; i++) await Promise.resolve(); };

// A two-shard pool for every set; shard cards carry their set in the id range.
const SET_BASE={'wiki-en-1':10000,'wiki-en-2':20000,'wiki-en-3':30000,'wiki-en-4':40000,'wiki-en-5':50000,'how-en':60000};
function starterPool(path,onShard,sets=Object.fromEntries(Object.keys(SET_BASE).map(set=>[set,2]))){
  if(path==='/data/starter/index.json')return Response.json({v:1,sets});
  const [,set,shard]=path.match(/^\/data\/starter\/(.+)-(\d{3})\.json$/)||[];
  if(!set||!(sets[set]>Number(shard)))return new Response('',{status:404});
  onShard();return Response.json(batch(30,(SET_BASE[set]??(set.startsWith('how-')?60000:Number(set.at(-1))*10000))+Number(shard)*100,set.startsWith('how-')?'how':'wiki'));
}
// The card library on cards.wikiscroll.com: `sets` maps each set to its shard count.
// Other languages' libraries are in `languages`; one missing there is not built yet.
function cardLibrary(url,sets,log,languages={},places=null){
  const lang=url.match(/^https:\/\/cards\.wikiscroll\.com\/v1\/([a-z]+)\//)?.[1];
  if(lang!=='en')sets=languages[lang];
  if(url===`https://cards.wikiscroll.com/v1/${lang}/current.json`)return sets?Response.json({v:1,build:'20261025',base:'20261025/',sets,...(places?{places:places.length}:{}),...(sets['how-en-heritage']!==undefined||places?{tripStyles:2}:{})}):new Response('',{status:lang==='en'?503:404});
  const file=url.match(/\/20261025\/places\/(\d+)\.json$/)?.[1];
  if(file!==undefined){log.push('places/'+file);return places?.[file]?Response.json(places[file]):new Response('',{status:404});}
  const [,set,shard]=url.match(/^https:\/\/cards\.wikiscroll\.com\/v1\/[a-z]+\/20261025\/(.+)\/(\d+)\.json$/)||[];
  if(!set||!(sets?.[set]>Number(shard)))return new Response('',{status:404});
  log.push((lang==='en'?'':lang+':')+set+'/'+shard);
  const how=set.startsWith('how-'),base=10000*(1+Object.keys(sets).indexOf(set))+Number(shard)*100;
  return Response.json(batch(100,base,how?'how':'wiki').map(a=>set.includes('help')?{...a,needs:[set.includes('-images-')?'images':'citations']}:a));
}
function harness({librarySets=undefined,languages={},places=null}={}) {
  const storage = new Map(), timers = new Map(), requests = [];
  const nodes = [], feed = {querySelectorAll:() => nodes, addEventListener() {}};
  let timerId=0, selectedIndex=0, directCalls=0, starterRequests=0;const starterPaths=[],shards=[];
  const hint={style:{}}, spinner={remove(){}};
  const context = vm.createContext({
    console, Date, URLSearchParams, AbortController, shuffled:items=>[...items],
    history:[],atob,btoa,localStorage:{getItem:key=>storage.get(key)??null},_viewedIds:new Set(),savedKey:a=>new URL(a.url).hostname+'|'+a.id,
    Image:class {},
    navigator:{onLine:true},
    window:{addEventListener(name,listen){if(name==='online')this.reconnect=listen;}},
    document:{getElementById:id => id==='feed'?feed:id==='hint'?hint:spinner, querySelectorAll:()=>[], addEventListener(){}},
    requestAnimationFrame:()=>1,
    setTimeout(fn,delay){const id=++timerId;timers.set(id,{fn,delay});return id;},
    clearTimeout:id=>timers.delete(id),
    lsGet:key=>storage.has(key)?JSON.parse(storage.get(key)):null,
    lsSet:(key,value)=>storage.set(key,JSON.stringify(value)),
    getCurrentFeedCard:()=>nodes[selectedIndex]||null,
    renderCard:a=>nodes.push({dataset:{id:a.id}}),
    fetch:async path=>path.startsWith('https://')?cardLibrary(path,librarySets,shards,languages,places):starterPool(path,()=>{starterRequests++;starterPaths.push(path);}),
    workerRequest:()=>new Promise(resolve=>requests.push(resolve)),
    directRequest:async()=>{directCalls++;return [];},
  });
  vm.runInContext(`const TRIP_STYLES_VERSION=2;let curMode='wiki',curLang='en',depthLevel=3,curTopics=new Set(),travelFilters={place:'',style:''},helpMode='off',showMature=false,showImageless=false;
    let queue=[],articles=[],hinted=false,fillGeneration=0,fillBudget=null,apiCooldownUntil=0,supplyUnreachable=false,travelExhausted=false,travelContinuing=false,feedGliding=false,feedMotionLocked=false;
    const HELP_TYPE_CONFIG=${JSON.stringify(helpConfig)};
    ${source.slice(source.indexOf('const HELP_TYPE_IDS'),source.indexOf('// ── STATE'))}
    const fetchWikiRandom=()=>directRequest(),fetchWikiByTopic=()=>directRequest(),fetchVoyage=()=>directRequest();
    ${voyage}
    ${supply}
    // Card-library tests switch it on; these tests cover the Worker path.
    for(const lang of LIBRARY_LANGS)libraryFor(lang).failedUntil=${librarySets===undefined?'Infinity':'0'};
    let helpTypes=['sources'];
    const liveFetchWorkerBatch=fetchWorkerBatch;
    fetchWorkerBatch=()=>workerRequest();
    function withTodaySurprises(batch){return batch;} function withFacts(batch){return batch;}`, context);
  const run = text => vm.runInContext(text, context);
  return {
    context, nodes, requests, storage, run,
    shards,get directCalls(){return directCalls;}, get starterRequests(){return starterRequests;}, starterPaths,
    state:()=>JSON.parse(run('JSON.stringify({queue:queue.map(a=>a.id),articles:articles.map(a=>a.id),filling:Boolean(supplyTask),gen:fillGeneration})')),
    add(items){context.incoming=items;return run('acceptSupply(incoming,fillGeneration)');},
    select(index){selectedIndex=index;},
    persist(){run('persistFeedReserve()');for(const [id,timer] of timers)if(timer.delay===200){timers.delete(id);timer.fn();}},
    async fire(delay){for(const [id,timer] of [...timers])if(timer.delay===delay){timers.delete(id);await timer.fn();}},
    change(script){run('fillGeneration++;queue=[];articles=[];feedSeen.clear();supplyTask=null;'+script);nodes.length=0;selectedIndex=0;},
  };
}

test('concurrent refill requests share one supply task', async () => {
  const h=harness();
  const first=h.run('fillQueue()'), second=h.run('fillQueue()');
  assert.equal(first,second);
  assert.equal(h.requests.length,1);
  h.requests[0]([]);await first;
  assert.equal(h.directCalls,1);
  assert.equal(h.state().filling,false);
});

test('first batch becomes readable while the next network batch is still pending', async () => {
  const h=harness();
  let complete=false;
  const filling=h.run('fillQueue()');filling.then(()=>{complete=true;});
  h.requests[0](batch(40));await tick();
  assert.equal(complete,false);
  assert.equal(h.requests.length,2);
  assert.equal(h.nodes.length,17);
  assert.equal(h.state().queue.length,23);
  assert.equal(h.state().articles[0],'w1');
  h.requests[1]([]);await filling;
});

test('stale replies cannot enter a new source or clear its active supply lock', async () => {
  const h=harness(), oldTask=h.run('fillQueue()');
  h.change("curMode='how';");
  const newTask=h.run('fillQueue()');
  h.requests[0](batch(40));await oldTask;
  assert.deepEqual(h.state().articles,[]);
  assert.deepEqual(h.state().queue,[]);
  assert.equal(h.state().filling,true);
  h.requests[1](batch(40,1,'how'));await tick();
  assert.ok(h.state().articles.every(id=>id.startsWith('v')));
  assert.equal(h.nodes.length,17);
  h.requests[2]([]);await newTask;
  assert.equal(h.state().filling,false);
});

test('duplicates are rejected across queued and already-rendered articles', () => {
  const h=harness();
  assert.equal(h.add([...batch(20),...batch(10)]),20);
  h.run('ensureFeedAhead()');
  assert.equal(h.add([...batch(20),article(21),{...article(22),id:'invalid'}]),1);
  const state=h.state();
  assert.equal(state.articles.length+state.queue.length,21);
  assert.equal(new Set([...state.articles,...state.queue]).size,21);
});

test('mature topics stay out of the feed unless the reader turns them on', () => {
  const cards=()=>[{...article(1),mature:1},{...article(2),title:'Anal sex'},{...article(3),desc:'American pornographic actress'},article(4)];
  const h=harness();
  assert.equal(h.add(cards()),1,'flagged cards and cards that only match by text are both hidden');
  const shown=harness();shown.run('showMature=true;');
  assert.equal(shown.add(cards()),4);
});

test('travel guides without a photo stay out unless the reader turns them on or searched a place', () => {
  const guide=(n,img)=>({...article(n),id:'v'+n,src:'how',url:'https://en.wikivoyage.org/wiki/G'+n,img});
  const cards=()=>[guide(1,'https://upload.wikimedia.org/a.jpg'),guide(2,''),article(3)];
  assert.equal(harness().add(cards()),2,'only the guide without a photo is hidden; Wikipedia cards are untouched');
  const shown=harness();shown.run('showImageless=true;');assert.equal(shown.add(cards()),3);
  const searched=harness();searched.run("travelFilters.place='Japan';");assert.equal(searched.add(cards()),3);
});

test('Only these articles rejects untagged supply while Off and Show tags leave the feed unchanged',()=>{
 for(const mode of ['off','tags','only']){
  const h=harness();h.run(`helpMode='${mode}';`);
  const count=h.add([article(1),{...article(2),needs:['citations']},{...article(3),needs:['invented']},{...article(4),needs:'citations'}]);
  assert.equal(count,mode==='only'?1:4);
  if(mode==='only')assert.deepEqual(h.state().queue,['w2']);
 }
});

test('an all-filtered or duplicate topic batch does not strand readable cards in another topic', async () => {
  for (const duplicates of [false, true]) {
    const h=harness();
    h.context.crypto=crypto;
    h.run("curTopics=new Set(['tech','arts']);workerBatch=0;fetchWorkerBatch=liveFetchWorkerBatch;");
    let next=100;
    h.context.fetch=async path=>{
      const topic=new URL(path,'https://example.org').searchParams.get('topic');
      const cards=topic==='arts'?batch(40,next+=40):[duplicates?article(1):{...article(1),mature:1}];
      return Response.json({articles:cards.map(a=>({...a,topic}))});
    };
    await h.run('fillQueue()');
    const ids=[...h.state().queue,...h.state().articles];
    assert.ok(ids.length>=40,'serve the other topic when this one has nothing new');
    assert.equal(ids.filter(id=>id==='w1').length,duplicates?1:0);
  }
});

test('a cached reserve restores only the exact source, language, and preference context', () => {
  const h=harness();h.add(batch(25));h.run('ensureFeedAhead()');h.select(5);h.persist();
  assert.equal(h.run('restoreFeedReserve().length'),20);
  h.change("curMode='how';");
  assert.equal(h.run('restoreFeedReserve().length'),0);
  h.add(batch(25,1,'how'));h.run('ensureFeedAhead()');h.persist();
  assert.equal(h.run('restoreFeedReserve()[0].src'),'how');
  h.run("travelFilters={place:'Japan',style:'culture'};");
  assert.equal(h.run('restoreFeedReserve().length'),0);
  h.change("curMode='wiki';curLang='es';travelFilters={place:'',style:''};");
  assert.equal(h.run('restoreFeedReserve().length'),0);
  h.run("curLang='en';depthLevel=5;");
  assert.equal(h.run('restoreFeedReserve().length'),0);
  h.run('depthLevel=3;curTopics.add("science");');
  assert.equal(h.run('restoreFeedReserve().length'),0);
  h.run('curTopics.clear();');
  assert.equal(h.run('restoreFeedReserve().length'),20);
  assert.equal(h.run('restoreFeedReserve()[0].id'),'w6');
});

test('the reserve is written once the feed is still, not under a moving finger or article', async () => {
  for(const moving of ['feedGliding','feedMotionLocked']){
    const h=harness();h.add(batch(25));h.run('ensureFeedAhead()');
    h.run(moving+'=true');h.persist();await h.fire(300);
    assert.equal(h.run('restoreFeedReserve().length'),0,moving);
    h.run(moving+'=false');await h.fire(300);
    assert.equal(h.run('restoreFeedReserve().length'),25,moving);
  }
});

test('starter fallback never substitutes English random content for explicit filters', async () => {
  for(const preference of ["curLang='fr';","curTopics.add('science');","helpMode='only';","curMode='how';travelFilters.place='Japan';"]){
    const h=harness();h.run(preference);
    await h.run('loadStarterLibrary(fillGeneration)');
    assert.equal(h.starterRequests,0);
    assert.equal(h.nodes.length,0);
  }
});

test('live cards win online startup before any restored or fixed starter cards',async()=>{
  const h=harness();h.add(batch(25));h.run('ensureFeedAhead()');h.persist();h.change('');
  const fallback=h.run('startStartupFallback(fillGeneration)'),filling=h.run('fillQueue()');
  assert.equal(h.nodes.length,0,'cached cards do not immediately occupy the opening');
  h.requests[0](batch(40,1000));await tick();
  assert.equal(h.state().articles[0],'w1000');
  await h.fire(1800);await fallback;
  assert.equal(h.starterRequests,0,'a successful live opening does not fetch the static library');
  assert.ok(h.state().articles.every(id=>Number(id.slice(1))>=1000));
  h.requests[1]([]);await filling;
});

test('slow online startup never substitutes the fixed starter pool before the fresh draw arrives',async()=>{
  const h=harness(),fallback=h.run('startStartupFallback(fillGeneration)'),filling=h.run('fillQueue()');
  assert.equal(h.nodes.length,0);assert.equal(h.starterRequests,0);
  await h.fire(1800);await fallback;
  assert.equal(h.starterRequests,0);assert.equal(h.nodes.length,0);
  h.requests[0](batch(40,1000));await tick();assert.equal(h.state().articles[0],'w1000');
  h.requests[1]([]);await filling;
});

test('offline startup reshuffles the exact reserve and puts recently unread cards first',async()=>{
  const h=harness();h.add(batch(25));h.run('ensureFeedAhead()');h.persist();h.change('');
  h.context.navigator.onLine=false;h.context.history=[article(25)];
  h.context.shuffled=items=>[...items].reverse();
  const fallback=h.run('startStartupFallback(fillGeneration)');
  await h.fire(0);await fallback;
  assert.equal(h.state().articles[0],'w24');
  assert.equal(h.state().queue.at(-1),'w25');
  assert.equal(h.starterRequests,0);assert.equal(h.state().articles.length+h.state().queue.length,25);
});

test('an offline shared opening preserves the existing reserve in the reader’s own edition',async()=>{
  const h=harness();
  h.change("curLang='es'");
  const spanish=batch(16).map(a=>({...a,url:a.url.replace('en.wikipedia','es.wikipedia')}));
  h.add(spanish);h.persist();
  h.change('pendingDeepGeneration=fillGeneration');
  h.context.navigator.onLine=false;
  Object.assign(h.context,{toast(){},resolveDeepLink:async()=>({article:article(80),saved:true})});
  h.run(source.slice(source.indexOf('async function openSharedArticle('),source.indexOf('async function sharedPage(')));
  await h.run('openSharedArticle({},fillGeneration)');
  assert.deepEqual(h.state().articles,['w80']);
  h.persist();
  assert.equal(h.run('restoreFeedReserve().length'),16,'a shared card alone never replaces the reserve');
  const restore=async()=>{
    const pending=h.run('startStartupFallback(fillGeneration)');
    await h.fire(0);await pending;
    h.persist();
  };
  await restore();
  assert.deepEqual(h.state().articles.slice(0,2),['w80','w1']);
  h.change('');
  await restore();
  assert.deepEqual([...h.state().articles,...h.state().queue],spanish.map(a=>a.id));
  assert.ok(h.run("restoreFeedReserve().every(a=>a.url.startsWith('https://es.wikipedia.org/'))"));
});

test('a shared article cannot reappear when the second Worker topic releases buffered cards',async()=>{
  const h=harness();
  h.run("curTopics=new Set(['science','history']);pendingDeepGeneration=fillGeneration;");
  const supplyTopic=(topic,start)=>{
    h.context.incoming=batch(6,start).map(a=>({...a,topic}));
    h.run('acceptWorkerSupply(incoming,fillGeneration,incoming[0].topic);ensureFeedAhead();');
  };
  supplyTopic('science',1);
  assert.deepEqual(h.state().queue,['w1','w2'],'the other four are still in the topic pool');
  Object.assign(h.context,{toast(){},resolveDeepLink:async()=>({article:article(4),saved:true})});
  h.run(source.slice(source.indexOf('async function openSharedArticle('),source.indexOf('async function sharedPage(')));
  await h.run('openSharedArticle({},fillGeneration)');
  supplyTopic('history',7);
  assert.equal(h.state().articles[0],'w4');
  assert.equal(shown(h).length,12);
  assert.equal(new Set(shown(h)).size,12);
});

test('a delayed starter response cannot enter a switched feed or replace live cards',async()=>{
  for(const action of ['change','live']){
    const h=harness();let deliver;
    h.context.navigator.onLine=false;
    h.context.fetch=path=>path.endsWith('index.json')?starterPool(path,()=>{}):new Promise(resolve=>{deliver=resolve;});
    const fallback=h.run('startStartupFallback(fillGeneration)'),timer=h.fire(0);
    if(action==='change')h.change("curMode='how';");
    h.add(batch(25,1000,action==='change'?'how':'wiki'));h.run('ensureFeedAhead()');
    for(let i=0;i<20&&!deliver;i++)await tick();deliver(Response.json(batch(30,1,action==='change'?'how':'wiki')));await timer;await fallback;
    assert.ok(h.state().articles.every(id=>Number(id.slice(1))>=1000));
    assert.ok(h.state().queue.every(id=>Number(id.slice(1))>=1000));
  }
});

test('normal supply waits for a requested shared article before rendering', () => {
  const h=harness();h.run('pendingDeepGeneration=fillGeneration;');
  h.add(batch(40));h.run('ensureFeedAhead()');
  assert.equal(h.nodes.length,0);
  assert.equal(h.state().queue.length,40);
  h.run('pendingDeepGeneration=-1;ensureFeedAhead();');
  assert.equal(h.nodes.length,17);
});

test('a pause after Wikimedia rate-limits the browser does not stop filtered travel, which uses WikiScroll\'s own server', async () => {
  const h=harness();
  h.change("curMode='how';travelFilters={place:'Japan',style:''};apiCooldownUntil=Date.now()+60000;");
  await h.run('fillQueue()');
  assert.equal(h.directCalls,1,'the filtered travel request is still made');
  assert.equal(h.requests.length,0,'the random-guide Worker batch is not used for filtered travel');
  h.change("curMode='how';travelFilters={place:'',style:''};apiCooldownUntil=Date.now()+60000;");
  const pending=h.run('fillQueue()');h.requests[0]([]);await pending;
  assert.equal(h.directCalls,1,'direct Wikimedia calls still wait out the pause');
});

test('a Wikimedia outage on an online opening shows the reserve, then the starter set, instead of an empty feed',async()=>{
  for(const reserve of [true,false]){
    const h=harness();
    if(reserve){h.add(batch(25,500));h.run('ensureFeedAhead()');h.persist();}
    h.change('');
    h.context.reply=new Response(null,{status:503,headers:{'Retry-After':'30'}});const reported=h.run(`noteWorkerCooldown(reply,fillGeneration,'wiki|en',{code:'upstream_unavailable'})`);
    await reported;await h.fire(0);await tick();
    const shown=[...h.state().articles,...h.state().queue];
    assert.ok(shown.length>0,'cards are shown during the outage');
    assert.equal(h.starterRequests,reserve?0:1,'the device reserve is preferred over the starter set');
    if(reserve)assert.ok(shown.every(id=>Number(id.slice(1))>=500));
  }
});
test('an outage report never replaces live cards or fires for non-upstream pauses',async()=>{
  const h=harness();h.add(batch(20,1000));h.run('ensureFeedAhead()');
  h.context.reply=new Response(null,{status:503});await h.run(`noteWorkerCooldown(reply,fillGeneration,'wiki|en',{code:'upstream_unavailable'})`);await h.fire(0);
  assert.equal(h.starterRequests,0);
  const fresh=harness();
  fresh.context.reply=new Response(null,{status:429});await fresh.run(`noteWorkerCooldown(reply,fillGeneration,'wiki|en',{code:'work_rate_limited'})`);await fresh.fire(0);
  assert.equal(fresh.starterRequests,0);assert.equal(fresh.nodes.length,0);
});
test('connected without internet, an opening shows this device’s cards instead of a waiting screen',async()=>{
  const start=source.indexOf('async function boot()'),boot=source.slice(start,source.indexOf('function resetFeed()',start));
  const open=async(reply,held)=>{
    const h=harness();let errors=0,waits=0;
    if(held){h.add(batch(25,500));h.run('ensureFeedAhead()');h.persist();}
    h.change('');
    const starter=h.context.fetch;
    Object.assign(h.context,{crypto,location:{search:''},showError(){errors++;},WSFeedStatus:{waiting(){waits++;},recovered(){}},
      fetch:path=>path.startsWith('/api/')?reply():starter(path)});
    h.run(boot+'fetchWorkerBatch=liveFetchWorkerBatch;');
    const opening=h.run('boot()');await settle();await h.fire(0);await settle();await opening;
    return {cards:[...h.state().articles,...h.state().queue].length,starter:h.starterRequests,errors,waits};
  };
  const dead=async()=>{throw new TypeError('Failed to fetch');};
  assert.deepEqual(await open(dead,true),{cards:25,starter:0,errors:0,waits:1},'the unread cards from the last visit');
  assert.deepEqual(await open(dead,false),{cards:30,starter:1,errors:0,waits:1},'the starter cards the service worker saved');
  // An answer of any kind means the connection works, so the opening waits for its own draw.
  assert.deepEqual(await open(async()=>Response.json({articles:[]}),true),{cards:0,starter:0,errors:1,waits:0});
  assert.deepEqual(await open(async()=>Response.json({code:'batch_pending'},{status:503,headers:{'Retry-After':'2'}}),true),{cards:0,starter:0,errors:1,waits:0});
});

test('a returning reader opens on the unread articles of the last visit, in their order',async()=>{
  const sets={'wiki-en-3':4};
  const open=async({prepare='',search='',read=[]}={})=>{
    const h=harness({librarySets:sets});
    h.add(batch(80,500));h.run('ensureFeedAhead()');h.select(2);h.persist();
    h.context.seen=read.map(n=>article(n));h.run('rememberRead(seen.map(savedKey))');
    Object.assign(h.context,{crypto,location:{search,pathname:'/'},showError(){}});
    h.context.window.history={replaceState(){}};
    h.change('fillGeneration=0;'+prepare);
    h.run(source.slice(source.indexOf('async function boot()'),source.indexOf('function resetFeed()'))+'openSharedArticle=async()=>false;');
    h.run('boot()');
    const atOnce=shown(h);
    await settle();await h.fire(0);await settle();
    return {h,atOnce};
  };
  // Articles 500 and 501 were passed; 502 was on screen and has been read.
  const back=await open({read:[502,505]});
  assert.deepEqual(back.atOnce.slice(0,4),['w503','w504','w506','w507'],'before anything is downloaded');
  assert.equal(back.atOnce.length,76);
  assert.ok(back.h.shards.length>0,'the reserve is topped up with a fresh draw');
  assert.ok(new Set(shown(back.h)).size===shown(back.h).length);
  // Other settings, a shared link and filtered travel wait for their own cards.
  for(const other of [{prepare:'depthLevel=5;'},{search:'?a=w9'},{prepare:"curMode='how';travelFilters={place:'Japan',style:''};"}])
    assert.deepEqual((await open(other)).atOnce,[],JSON.stringify(other));
});

test('a pending Worker opening leaves the exact topic reserve available on the next offline visit',async()=>{
  const h=harness();
  h.change("curTopics.add('science');");
  const saved=batch(20).map(a=>({...a,topic:'science'}));
  h.add(saved);h.persist();h.change('');
  const original=h.storage.get('ws_feed_reserves');
  Object.assign(h.context,{crypto,location:{search:''},showError(){},
    fetch:async()=>Response.json({code:'batch_pending'},{status:503,headers:{'Retry-After':'2'}})});
  h.run(source.slice(source.indexOf('async function boot()'),source.indexOf('function resetFeed()'))+'fetchWorkerBatch=liveFetchWorkerBatch;');
  await h.run('boot()');await h.fire(200);
  assert.deepEqual(shown(h),[],'an online pause still waits for a fresh draw');
  assert.equal(h.storage.get('ws_feed_reserves'),original,'do not clear or refresh the stored cards');
  h.change('');h.context.navigator.onLine=false;
  const opening=h.run('startStartupFallback(fillGeneration)');
  await h.fire(0);await opening;
  assert.deepEqual(shown(h),saved.map(a=>a.id));
});

// Every setting a reader can choose, during a reported Wikimedia outage.
async function outageOpening(settings,reserves={}){
  const h=harness();h.change(settings);
  h.storage.set('ws_feed_reserves',JSON.stringify(reserves));
  h.context.reply=new Response(null,{status:503,headers:{'Retry-After':'30'}});
  await h.run(`noteWorkerCooldown(reply,fillGeneration,'x',{code:'upstream_rate_limited'})`);await h.fire(0);await tick();
  return h;
}
const shown=h=>[...h.state().articles,...h.state().queue];
const reserve=(key,items)=>({[key]:{at:Date.now(),items}});
test('an unusable reserve does not prevent a safe offline opening',async()=>{
  const h=harness();h.context.navigator.onLine=false;
  h.storage.set('ws_feed_reserves',JSON.stringify(reserve(h.run('feedContextKey()'),[{...article(1),mature:1}])));
  const f=h.run('startStartupFallback(fillGeneration)');await h.fire(0);await f;
  assert.equal(h.starterRequests,1);
  assert.ok(shown(h).length>0&&!shown(h).includes('w1'));
  const travel=await outageOpening("curMode='how';curTopics.add('arts');",
    reserve('topics-v5|how|en|3||{"place":"Japan","style":""}',batch(10,1,'how')));
  assert.equal(travel.starterRequests,0,'Wikipedia topics do not filter Wikivoyage reserves');
  assert.equal(shown(travel).length,10);
});

test('an outage shows cards at every discovery depth, not only Balanced',async()=>{
  for(const depth of [1,2,3,4,5]){
    const h=await outageOpening(`depthLevel=${depth};`);
    assert.ok(shown(h).length>0,'depth '+depth+' shows cards');
    assert.equal(h.starterRequests,1);
  }
});
test('an outage prefers this device’s real cards from another depth over the starter set',async()=>{
  for(const depth of [1,2,4,5]){
    const h=await outageOpening(`depthLevel=${depth};`,reserve('topics-v5|wiki|en|3||',batch(20,700)));
    assert.ok(shown(h).length>0);assert.ok(shown(h).every(id=>Number(id.slice(1))>=700),'depth '+depth);
    assert.equal(h.starterRequests,0);
  }
});
test('an outage in another language uses that language’s saved cards and never English starter cards',async()=>{
  for(const depth of [1,3,5]){
    const empty=await outageOpening(`curLang='fr';depthLevel=${depth};`,reserve('topics-v5|wiki|en|3||',batch(20,700)));
    assert.deepEqual(shown(empty),[],'no English cards for a French reader');assert.equal(empty.starterRequests,0);
    const french=await outageOpening(`curLang='fr';depthLevel=${depth};`,reserve('topics-v5|wiki|fr|2||',batch(20,800).map(a=>({...a,url:a.url.replace('en.','fr.')}))));
    assert.ok(shown(french).length>0);assert.ok(shown(french).every(id=>Number(id.slice(1))>=800));
  }
});
test('an outage keeps topic and Help-only choices: only matching saved cards, never generic ones',async()=>{
  const topical=batch(10,900).map((a,i)=>({...a,topic:i<5?'science':'space'}));
  const topic=await outageOpening(`curTopics.add('science');depthLevel=5;`,reserve('topics-v5|wiki|en|3|science,space|',topical));
  assert.deepEqual(shown(topic).sort(),['w900','w901','w902','w903','w904']);assert.equal(topic.starterRequests,0);
  const none=await outageOpening(`curTopics.add('music');`);
  assert.deepEqual(shown(none),[]);assert.equal(none.starterRequests,0);
  const tagged=batch(6,950).map((a,i)=>i%2?a:{...a,needs:['citations']});
  const help=await outageOpening(`helpMode='only';depthLevel=1;`,reserve('topics-v5|wiki|en|3||',tagged));
  assert.deepEqual(shown(help).sort(),['w950','w952','w954']);assert.equal(help.starterRequests,0);
});
test('an outage covers unfiltered travel but never substitutes guides for a travel filter',async()=>{
  const voyage=await outageOpening(`curMode='how';`);
  assert.ok(shown(voyage).length>0);assert.ok(shown(voyage).every(id=>id.startsWith('v')));
  const filtered=await outageOpening(`curMode='how';travelFilters={place:'Japan',style:''};`,reserve('topics-v5|how|en|3||{"place":"","style":""}',batch(10,300,'how')));
  assert.deepEqual(shown(filtered),[]);assert.equal(filtered.starterRequests,0);
});
test('outage stand-ins are never saved as the current feed’s reserve and never evict another reserve',async()=>{
  const saved=reserve('topics-v5|wiki|en|3||',batch(20,700));
  const h=await outageOpening(`depthLevel=5;`,saved);
  assert.ok(shown(h).length>0);h.persist();
  const stored=JSON.parse(h.storage.get('ws_feed_reserves'));
  assert.equal(stored['topics-v5|wiki|en|5||'],undefined,'Balanced cards are not stored as an Obscure reserve');
  assert.equal(stored['topics-v5|wiki|en|3||'].items.length,20,'the source reserve is kept');
});
test('switching depth or filters while the source is paused for an outage still shows cards',async()=>{
  for(const settings of ['depthLevel=5;','depthLevel=1;','curTopics.add("science");']){
    const h=harness();
    h.storage.set('ws_feed_reserves',JSON.stringify(reserve('topics-v5|wiki|en|3||',batch(10,700).map(a=>({...a,topic:'science'})))));
    h.context.reply=new Response(null,{status:503,headers:{'Retry-After':'56'}});
    await h.run(`noteWorkerCooldown(reply,fillGeneration,workerSourceKey(),{code:'upstream_rate_limited'})`);await h.fire(0);await tick();
    h.change(settings+'restoreWorkerCooldown();');
    assert.equal((await h.run('liveFetchWorkerBatch(fillGeneration)')).length,0,'no request during the pause');
    await h.fire(0);await tick();
    assert.ok(shown(h).length>0,settings);
  }
});
test('a short non-outage pause never substitutes cards for a slow opening',async()=>{
  const h=harness();
  h.context.reply=new Response(null,{status:503,headers:{'Retry-After':'1'}});
  await h.run(`noteWorkerCooldown(reply,fillGeneration,workerSourceKey(),{code:'batch_pending'})`);await h.fire(0);
  h.run('restoreWorkerCooldown();');await h.run('liveFetchWorkerBatch(fillGeneration)');await h.fire(0);await tick();
  assert.deepEqual(shown(h),[]);assert.equal(h.starterRequests,0);
});
test('starter cards come from the reader’s own depth set and a random shard of it',async()=>{
  for(const depth of [1,2,3,4,5]){
    const h=harness();h.run(`depthLevel=${depth};`);h.context.navigator.onLine=false;
    const fallback=h.run('startStartupFallback(fillGeneration)');await h.fire(0);await fallback;
    assert.equal(h.starterPaths.length,1);assert.match(h.starterPaths[0],new RegExp(`^/data/starter/wiki-en-${depth}-00[01]\\.json$`));
    assert.ok(shown(h).every(id=>Math.floor(Number(id.slice(1))/10000)===depth),'only depth '+depth+' cards');
  }
  const shards=new Set();
  for(let i=0;i<40;i++){const h=harness();h.context.navigator.onLine=false;const f=h.run('startStartupFallback(fillGeneration)');await h.fire(0);await f;shards.add(h.starterPaths[0]);}
  assert.equal(shards.size,2,'visitors draw different shards');
  const voyage=harness();voyage.run("curMode='how';");voyage.context.navigator.onLine=false;
  const f=voyage.run('startStartupFallback(fillGeneration)');await voyage.fire(0);await f;
  assert.match(voyage.starterPaths[0],/^\/data\/starter\/how-en-00[01]\.json$/);
});
test('other library languages draw their own starter sets, and travel follows the reader’s Wikivoyage language',async()=>{
  const sets={'wiki-en-3':2,'how-en':2,'wiki-fr-3':2,'wiki-fr-4':2,'how-fr':2,'wiki-ko-3':2};
  const run=async settings=>{const h=harness();h.context.fetch=path=>starterPool(path,()=>h.starterPaths.push(path),sets);h.run(settings);h.context.navigator.onLine=false;const f=h.run('startStartupFallback(fillGeneration)');await h.fire(0);await f;return h;};
  assert.match((await run("curLang='fr';depthLevel=4;")).starterPaths[0],/^\/data\/starter\/wiki-fr-4-00[01]\.json$/);
  assert.match((await run("curLang='fr';curMode='how';")).starterPaths[0],/^\/data\/starter\/how-fr-00[01]\.json$/);
  assert.match((await run("curLang='ko';curMode='how';")).starterPaths[0],/^\/data\/starter\/how-en-00[01]\.json$/,'no Korean Wikivoyage: English guides, as online');
  const thin=await run("curLang='fr';depthLevel=5;");
  assert.deepEqual(thin.starterPaths,[],'offline, a missing depth never borrows another depth or language');
  const unknown=await run("curLang='sv';depthLevel=3;");
  assert.deepEqual(unknown.starterPaths,[],'a language without a library never gets English cards');
});
test('a depth without its own shards borrows Balanced cards only during an outage',async()=>{
  const sets={'wiki-en-3':1,'how-en':1};
  const offline=harness();offline.context.fetch=path=>starterPool(path,()=>offline.starterPaths.push(path),sets);
  offline.run('depthLevel=5;');offline.context.navigator.onLine=false;
  const f=offline.run('startStartupFallback(fillGeneration)');await offline.fire(0);await f;
  assert.deepEqual(shown(offline),[],'offline Obscure never shows Balanced cards');
  const h=harness();h.context.fetch=path=>starterPool(path,()=>h.starterPaths.push(path),sets);h.run('depthLevel=5;');
  h.context.reply=new Response(null,{status:503,headers:{'Retry-After':'30'}});
  await h.run(`noteWorkerCooldown(reply,fillGeneration,'x',{code:'upstream_unavailable'})`);await h.fire(0);await tick();await tick();
  assert.deepEqual([...h.starterPaths],['/data/starter/wiki-en-3-000.json']);assert.ok(shown(h).length>0);
});

// ── Card library ─────────────────────────────────────────────────────────────
const LIBRARY_SETS={'wiki-en-1':2,'wiki-en-2':2,'wiki-en-3':3,'wiki-en-4':2,'wiki-en-5':2,'how-en':2,
  'topic-en-geo-3':2,'help-en-sources-1':0,'help-en-sources-2':1,'help-en-sources-3':1,'help-en-sources-4':0,'help-en-sources-5':0,
  'help-en-images-3':1,'topic-en-geo-help-sources-3':1,'topic-en-geo-help-images-3':1};
const settle = async () => { for (let i=0; i<6; i++) { await new Promise(resolve => setImmediate(resolve)); await tick(); } };

test('the card library fills the feed without asking the Worker or Wikipedia', async () => {
  const h=harness({librarySets:LIBRARY_SETS});
  const filling=h.run('fillQueue()');await settle();await filling;
  assert.equal(h.requests.length,0);assert.equal(h.directCalls,0);
  assert.ok(h.state().queue.length+h.state().articles.length>=100);
  assert.ok(h.shards.every(s=>/^wiki-en-3\/[0-2]$/.test(s)),h.shards.join());
});

test('each library draw is a shard this visit has not drawn', async () => {
  const h=harness({librarySets:LIBRARY_SETS});
  for(let i=0;i<3;i++){h.change('');const filling=h.run('fillQueue()');await settle();await filling;}
  const depth3=h.shards.filter(s=>s.startsWith('wiki-en-3/'));
  assert.equal(new Set(depth3).size,3,'all three Balanced shards before any repeat');
});

test('topic, Help and their combination read their own prebuilt sets', async () => {
  const h=harness({librarySets:LIBRARY_SETS});
  h.change("curTopics=new Set(['geo']);");let filling=h.run('fillQueue()');await settle();await filling;
  assert.ok(h.shards.every(s=>s.startsWith('topic-en-geo-')&&!s.includes('help')));
  h.shards.length=0;h.change("helpMode='only';helpTypes=['sources','images'];");filling=h.run('fillQueue()');await settle();await filling;
  assert.ok(h.shards.length>=1&&h.shards.every(s=>/^topic-en-geo-help-(sources|images)-3\//.test(s)),h.shards.join());
  h.shards.length=0;h.change("curTopics=new Set();helpTypes=['sources'];");filling=h.run('fillQueue()');await settle();await filling;
  assert.equal(h.shards[0],'help-en-sources-3/0');
  assert.equal(h.requests.length,0);
});

test('the reader delivers each eligible builder card once across topic widths and shard failures',async()=>{
  // Use the builder's actual set names and Help tags. Rotate which topic survives
  // and whether its shard is in the first or last group of three.
  const reach=topicCategories(new Map()),levels=new Map();
  for(let width=1;width<=TOPICS.length;width++)for(const scenario of ['healthy','opening','refill']){
    const topics=TOPICS.slice(0,width);
    if(scenario==='refill')topics.reverse();
    const depth=1+(width-1)%5,views=[600,200,80,40,3][depth-1];
    const label=scenario+' at width '+width+', depth '+depth;
    const survivors=new Set(scenario==='healthy'?topics:[TOPICS[width-1]]);
    const shards=new Map(),expected=new Set();
    for(const [i,topic] of topics.entries()){
      const doc={category:[roots[topic][0],'All articles needing additional references']};
      const cards=batch(8,100+i*10);
      cards.push(article(99),{...article(500+i),mature:1});
      for(const card of cards){
        if(survivors.has(topic)&&!card.mature)expected.add(card.id);
        for(const [set,tagged] of cardSets(doc,card,views,{reach,levels})){
          if(tagged.topic!==topic||!set.endsWith('-'+depth)||!set.includes('-help-'))continue;
          if(!shards.has(set))shards.set(set,[]);
          shards.get(set).push(tagged);
        }
      }
    }
    const h=harness({librarySets:Object.fromEntries([...shards.keys()].map(set=>[set,1]))});
    h.context.TOPIC_MAP={};
    h.context.selected=topics;
    h.run("curTopics=new Set(selected);helpMode='only';depthLevel="+depth+";showLibraryEnd=()=>{}");
    if(scenario==='refill'){
      h.add([{...article(1),topic:topics[0],needs:['citations']}]);h.run('ensureFeedAhead()');
      expected.add('w1');
    }
    const original=h.context.fetch,reads=[];
    h.context.workerRequest=async()=>[];
    h.context.fetch=(url,opts)=>{
      if(url.endsWith('current.json'))return opts.cache==='reload'?new Response('{'):original(url,opts);
      const cards=shards.get(url.split('/').at(-2)),topic=cards[0].topic;
      if(survivors.has(topic)){
        // Each good shard succeeds once, so discarding a response loses cards.
        const retry=reads.includes(topic);
        reads.push(topic);
        return retry?new Response(null,{status:503}):Response.json(cards);
      }
      const status=[404,503,429,200][TOPICS.indexOf(topic)%4];
      return new Response('{',{status});
    };
    for(let i=0;i<4&&shown(h).length<expected.size;i++)await h.run('fillQueue()');
    assert.deepEqual(shown(h).sort(),[...expected].sort(),label);
    assert.deepEqual(reads.sort(),[...survivors].sort(),label);
  }
});

test('a thin library setting borrows the nearest depth instead of the live API', async () => {
  const h=harness({librarySets:LIBRARY_SETS});
  h.change("depthLevel=1;helpMode='only';helpTypes=['sources'];");
  const filling=h.run('fillQueue()');await settle();await filling;
  assert.deepEqual(h.shards.slice(0,2),['help-en-sources-2/0','help-en-sources-3/0']);
  assert.equal(h.requests.length,0);assert.equal(h.directCalls,0);
});

test('a used-up library setting ends without falling back to the live feed', async () => {
  const h=harness({librarySets:LIBRARY_SETS});
  h.change("curTopics=new Set(['geo']);helpMode='only';helpTypes=['images'];");
  const filling=h.run('fillQueue()');await settle();await filling;
  assert.deepEqual(h.shards,['topic-en-geo-help-images-3/0']);
  assert.equal(h.run('libraryExhausted'),true);
  assert.equal(h.requests.length,0);assert.equal(h.directCalls,0);
  h.run('scheduleRefill()');assert.equal(h.run('refillTimer'),null,'no refills after the end');
});

test('a default library opening with no readable cards stays eligible for live recovery',async()=>{
  for(const mode of ['wiki','how'])for(const kind of ['empty','hidden','wrong source']){
    const h=harness({librarySets:{[mode==='wiki'?'wiki-en-3':'how-en']:1}});
    if(mode==='how')h.change("curMode='how'");
    const original=h.context.fetch;
    const hidden=mode==='wiki'?{mature:1}:{img:''};
    const cards=kind==='empty'?[]:kind==='hidden'?[{...article(1,mode),...hidden}]:[article(1,mode==='wiki'?'how':'wiki')];
    h.context.fetch=url=>url.endsWith('/current.json')?original(url):Response.json(cards);
    let calls=0;
    h.context.workerRequest=async()=>++calls===1?[]:batch(117,500,mode);
    await h.run('fillQueue()');
    const label=mode+' '+kind;
    assert.equal(calls,1,label);
    assert.equal(h.run('libraryExhausted'),false,label);
    assert.ok(h.run('refillTimer'),label);
    await h.fire(700);
    assert.equal(calls,2,label);
    assert.equal(h.state().articles[0],mode==='wiki'?'w500':'v500',label);
  }
});

test('a default library with readable cards still ends after its last shard',async()=>{
  for(const mode of ['wiki','how']){
    const h=harness({librarySets:{[mode==='wiki'?'wiki-en-3':'how-en']:2}});
    if(mode==='how')h.change("curMode='how'");
    const original=h.context.fetch;
    let shards=0;
    h.context.fetch=url=>url.endsWith('/current.json')?original(url):Response.json(++shards===1?[]:batch(20,1,mode));
    h.context.workerRequest=async()=>assert.fail('an exhausted library must not switch to the Worker');
    await h.run('fillQueue()');
    assert.equal(shards,2);
    assert.equal(h.state().articles[0],mode==='wiki'?'w1':'v1');
    assert.equal(h.run('libraryExhausted'),true);
    assert.equal(h.run('refillTimer'),null);
    assert.equal(h.directCalls,0);
  }
});

test('the Worker serves when the library is unreachable or lacks the language', async () => {
  let h=harness({librarySets:null});
  let filling=h.run('fillQueue()');await settle();
  assert.equal(h.requests.length,1,'manifest failure falls back');h.requests[0]([]);await filling;
  h=harness({librarySets:LIBRARY_SETS});h.change("curLang='xx';");
  filling=h.run('fillQueue()');assert.equal(h.requests.length,1);assert.equal(h.shards.length,0);h.requests[0]([]);await filling;
  // A library language whose first build isn't uploaded yet waits a while before asking again.
  h=harness({librarySets:LIBRARY_SETS});h.change("curLang='fr';");
  filling=h.run('fillQueue()');await settle();
  assert.equal(h.requests.length,1,'a missing French library falls back');assert.equal(h.shards.length,0);h.requests[0]([]);await filling;
  assert.ok(h.run("libraryFor('fr').failedUntil-Date.now()")>20*6e4);
});

// A dropped connection can leave a filtered feed with no starter cards.
// The static library is independent of an active Worker Retry-After deadline.
async function interruptedLibrary(part,status=0){
  const topics=part==='mixed'?['science','history','geo','arts']:['science'];
  const h=harness({librarySets:Object.fromEntries(topics.map(name=>['topic-en-'+name+'-3',3]))});
  h.context.topics=topics;
  installFeedReset(h);
  const fetch=h.context.fetch;
  h.context.fetch=async(url,options)=>{
    if(part==='manifest'||!url.endsWith('current.json')){
      if(status&&(part!=='mixed'||url.includes('-science-')))return new Response(null,{status});
      throw new TypeError('connection lost');
    }
    return fetch(url,options);
  };
  h.context.pause=Response.json({code:'work_rate_limited'},{status:429,headers:{'Retry-After':'180'}});
  await h.run("curTopics=new Set(topics);fetchWorkerBatch=liveFetchWorkerBatch;noteWorkerCooldown(pause,fillGeneration,'wiki|en')");
  await h.run('fillQueue()');
  assert.equal(h.nodes.length,0);
  assert.ok(h.run('libraryFor().failedUntil>Date.now()'));
  h.context.fetch=fetch;
  await h.run('fillQueue()');
  assert.equal(h.nodes.length,0,'passive retries must respect the library pause');
  return h;
}

test('reconnecting retries a dropped library request during a Worker pause',async()=>{
  for(const part of ['manifest','shard','mixed']){
    const h=await interruptedLibrary(part);
    const deadline=h.run('workerCooldownUntil');
    h.run("libraryFor('fr').failedUntil=Date.now()+60000;libraryFor('fr').interrupted=true;");
    h.context.window.reconnect();await settle();
    assert.ok(h.run("libraryFor('fr').failedUntil>Date.now()"));
    assert.ok(h.nodes.length>0,part+' should recover immediately');
    assert.equal(h.run('workerCooldownUntil'),deadline);
    assert.equal(h.directCalls,0);
  }
});

test('Try again can recover a dropped library request without waiting for the Worker',async()=>{
  const h=await interruptedLibrary('manifest');
  let retry;
  h.context.uiIcon=()=>'';
  h.context.document.getElementById('feed').appendChild=()=>{};
  h.context.document.createElement=()=>({querySelector:()=>({addEventListener:(_,fn)=>{retry=fn;}})});
  h.context.boot=()=>h.run('fillQueue()');
  h.run(source.slice(source.indexOf('function showError('),source.indexOf('// Service messages'))+'showError()');
  const deadline=h.run('workerCooldownUntil');
  retry();await settle();
  assert.ok(h.nodes.length>0,'the selected topic should be readable');
  assert.equal(h.run('workerCooldownUntil'),deadline);
});

test('reconnecting preserves pauses caused by library HTTP responses',async()=>{
  for(const [part,status] of [['manifest',404],['manifest',429],['shard',503],['mixed',503]]){
    const h=await interruptedLibrary(part,status);
    const deadline=h.run('libraryFor().failedUntil');
    h.context.window.reconnect();await settle();
    assert.equal(h.run('libraryFor().failedUntil'),deadline);
    assert.equal(h.nodes.length,0);
  }
});

test('each library language draws from its own build', async () => {
  const de=Object.fromEntries(Object.keys(LIBRARY_SETS).map(set=>[set.replace('-en','-de'),LIBRARY_SETS[set]]));
  const h=harness({librarySets:LIBRARY_SETS,languages:{de}});h.change("curLang='de';");
  const filling=h.run('fillQueue()');await settle();await filling;
  assert.ok(h.shards.length>0&&h.shards.every(s=>s.startsWith('de:wiki-de-')),h.shards.join());
  assert.equal(h.requests.length,0);assert.equal(h.directCalls,0);
  assert.equal(h.run("libraryFor('en').drawn.size"),0,'English draws are kept apart');
});

// ── Travel place index ───────────────────────────────────────────────────────
const guide=(id,title,styles=[])=>({...article(id,'how'),title,...(styles.length?{styles}:{})});
const PLACES=placeIndex({
  titles:new Map([[1,'Japan'],[2,'Kyoto'],[3,'Osaka'],[4,'Tuscany'],[5,'Florence']]),
  parents:new Map([[2,1],[3,1],[5,4]]),
  cards:new Map([[2,guide(2,'Kyoto',['heritage'])],[3,guide(3,'Osaka',['city'])],[5,guide(5,'Florence',['heritage'])]]),
},()=>0).files;

test('a bare alias cannot pick the larger region and a qualified search keeps its guides',async()=>{
  const titles=new Map([[1,'Georgia (country)'],[2,'Georgia (U.S. state)'],[3,'Tbilisi'],[4,'Atlanta'],[5,'Savannah']]);
  const parents=new Map([[3,1],[4,2],[5,2]]);
  const cards=new Map([3,4,5].map(id=>[id,guide(id,titles.get(id),['heritage'])]));
  const {files}=placeIndex({titles,parents,cards});
  const h=harness({librarySets:LIBRARY_SETS,places:files});
  h.run('let travelInvalid=false;');
  const ask=async place=>{
    h.context.place=place;
    h.change("curMode='how';travelInvalid=false;travelExhausted=false;travelFilters={place,style:'heritage'};");
    return h.run('fetchLibraryTravel(fillGeneration)');
  };
  assert.deepEqual([...await ask('Georgia')],[]);
  assert.equal(h.run('travelExhausted&&travelInvalid.name'),'Georgia');
  assert.deepEqual([...h.run('travelInvalid.choices')],['Georgia (U.S. state)','Georgia (country)']);
  assert.deepEqual([...await ask('Georgia (country)')].map(a=>a.title),['Tbilisi']);
  assert.deepEqual([...await ask('Georgia (U.S. state)')].map(a=>a.title).sort(),['Atlanta','Savannah']);
  files[0].georgia=files[0]['georgia (u.s. state)'];
  assert.equal(await ask('Georgia'),null,'an old guess falls back to live search');
  titles.set(6,'Georgia');cards.set(6,guide(6,'Georgia'));
  const exact=placeIndex({titles,parents,cards}).files[0].georgia;
  assert.deepEqual(exact.cards.map(a=>a.title),['Georgia'],'an exact bare title wins');
});

test('the place index stands in for travel search, alternating between places', async () => {
  const h=harness({librarySets:LIBRARY_SETS,places:PLACES});
  h.change("curMode='how';travelFilters={place:'Japan or Tuscany',style:''};");
  const cards=await h.run('fetchLibraryTravel(fillGeneration)');
  assert.deepEqual([...cards].map(a=>a.title),['Osaka','Florence','Kyoto']);
  assert.equal(h.run('travelExhausted'),true,'every guide of these places is served');
  assert.equal(h.requests.length,0);assert.equal(h.directCalls,0);
});

test('a trip style narrows the stand-in to guides tagged with it', async () => {
  const h=harness({librarySets:LIBRARY_SETS,places:PLACES});
  h.change("curMode='how';travelFilters={place:'japan',style:'heritage'};");
  assert.deepEqual([...await h.run('fetchLibraryTravel(fillGeneration)')].map(a=>a.title),['Kyoto']);
});

test('a trip style alone draws from its own library set, and an older library leaves it to the live search', async () => {
  const h=harness({librarySets:{...LIBRARY_SETS,'how-en-heritage':1}});
  h.change("curMode='how';travelFilters={place:'',style:'heritage'};");
  const cards=await h.run('fetchLibraryTravel(fillGeneration)');
  assert.equal(cards.length,100);assert.deepEqual(h.shards,['how-en-heritage/0']);
  assert.deepEqual([...await h.run('fetchLibraryTravel(fillGeneration)')],[]);assert.equal(h.run('travelExhausted'),true,'one shard, then the end card');
  const old=harness({librarySets:LIBRARY_SETS});
  old.change("curMode='how';travelFilters={place:'',style:'heritage'};");
  assert.equal(await old.run('fetchLibraryTravel(fillGeneration)'),null);
});

test('a place the index does not know leaves travel to the live search', async () => {
  const h=harness({librarySets:LIBRARY_SETS,places:PLACES});
  h.change("curMode='how';travelFilters={place:'Atlantis',style:''};");
  assert.equal(await h.run('fetchLibraryTravel(fillGeneration)'),null);
  assert.equal(h.run('libraryTravel.key'),'','the next refill tries the live search again');
  // An older library without a place index cannot stand in either.
  const old=harness({librarySets:LIBRARY_SETS});
  old.change("curMode='how';travelFilters={place:'Japan',style:''};");
  assert.equal(await old.run('fetchLibraryTravel(fillGeneration)'),null);
});

test('a missing shard refreshes the manifest past the browser cache and retries once',async()=>{
 const h=harness({librarySets:LIBRARY_SETS});let manifests=0,shards=0,cache;
 h.context.fetch=async(url,options)=>{
  if(url.endsWith('current.json')){manifests++;cache=options.cache;return Response.json({v:1,build:manifests===1?'old':'new',base:manifests===1?'old/':'new/',sets:{'wiki-en-3':1}});}
  shards++;return url.includes('/old/')?new Response('',{status:404}):Response.json(batch(100));
 };
 const cards=await h.run('fetchLibraryBatch(fillGeneration)');
 assert.equal(cards.length,100);assert.equal(manifests,2);assert.equal(shards,2);assert.equal(cache,'reload');assert.equal(h.requests.length,0);
});

test('a missing shard retry is bounded even when the refreshed build is also missing',async()=>{
 const h=harness({librarySets:LIBRARY_SETS});let shards=0;
 h.context.fetch=async url=>url.endsWith('current.json')?Response.json({v:1,build:'old',base:'old/',sets:{'wiki-en-3':1}}):(shards++,new Response('',{status:404}));
 assert.equal(await h.run('fetchLibraryBatch(fillGeneration)'),null);assert.equal(shards,2);
});

// A build that went live and removed the old one while the reader holds the old manifest.
const switchedBuild=h=>{
 const original=h.context.fetch,seen={manifests:0,caches:[]};
 h.context.fetch=async(url,options={})=>{
  if(url.endsWith('/en/current.json')){seen.manifests++;seen.caches.push(options.cache);const m=await (await original(url,options)).json();return Response.json(seen.manifests===1?{...m,build:'old',base:'old/'}:m);}
  return url.includes('/old/')?new Response('',{status:404}):original(url,options);
 };
 return seen;
};

test('a trip-style feed moves to a new build without falling back to the live search',async()=>{
 const h=harness({librarySets:{...LIBRARY_SETS,'how-en-heritage':2}});
 h.change("curMode='how';travelFilters={place:'',style:'heritage'};");
 const seen=switchedBuild(h);
 const cards=await h.run('fetchLibraryTravel(fillGeneration)');
 assert.equal(cards.length,100);assert.equal(seen.manifests,2);assert.equal(seen.caches[1],'reload');
 assert.equal(h.shards.length,1);assert.equal(h.requests.length,0);assert.equal(h.directCalls,0);
});

test('a place search moves to a new build, and a rebuilt list carries on without repeats',async()=>{
 const h=harness({librarySets:LIBRARY_SETS,places:PLACES});
 h.change("curMode='how';travelFilters={place:'Japan',style:''};");
 const seen=switchedBuild(h);
 const cards=await h.run('fetchLibraryTravel(fillGeneration)');
 assert.deepEqual([...cards].map(a=>a.title),['Osaka','Kyoto']);assert.equal(seen.manifests,2);
 assert.equal(h.requests.length,0);assert.equal(h.directCalls,0);
 // The list is rebuilt when the build changes; guides already in the feed are left out.
 h.change("travelExhausted=false;feedSeen.add('v3');libraryTravel.key='older-build';");
 assert.deepEqual([...await h.run('fetchLibraryTravel(fillGeneration)')].map(a=>a.title),['Kyoto']);
});

test('a travel retry is bounded when the refreshed build is also missing',async()=>{
 const h=harness({librarySets:{...LIBRARY_SETS,'how-en-heritage':1}});
 h.change("curMode='how';travelFilters={place:'',style:'heritage'};");
 let manifests=0;
 h.context.fetch=async url=>url.endsWith('current.json')?(manifests++,Response.json({v:1,build:'old',base:'old/',tripStyles:2,sets:{'how-en-heritage':1}})):new Response('',{status:404});
 assert.equal(await h.run('fetchLibraryTravel(fillGeneration)'),null);assert.equal(manifests,2);
});

test('a failed place-index download stays retryable instead of ending the search',async()=>{
 const h=harness({librarySets:LIBRARY_SETS,places:PLACES});
 h.change("curMode='how';travelFilters={place:'Japan',style:''};");
 const original=h.context.fetch;let fail=true;
 h.context.fetch=(url,...args)=>fail&&url.includes('/places/')?new Response('',{status:503}):original(url,...args);
 assert.equal(await h.run('fetchLibraryTravel(fillGeneration)'),null);assert.equal(h.run('travelExhausted'),false);assert.equal(h.run('libraryTravel.key'),'');
 fail=false;assert.ok((await h.run('fetchLibraryTravel(fillGeneration)')).length>0);
});

test('a one-shard style ends once per feed and returns after switching sources',async()=>{
  const h=harness({librarySets:{'how-en-heritage':1}});
  const search="curMode='how';travelFilters={place:'',style:'heritage'};travelExhausted=false;libraryTravel.key='';";
  for(let visit=0;visit<2;visit++){
    h.change(search);
    assert.equal((await h.run('fetchLibraryTravel(fillGeneration)')).length,100);
    assert.equal((await h.run('fetchLibraryTravel(fillGeneration)')).length,0);
    assert.equal(h.run('travelExhausted'),true);
    h.change("curMode='wiki';");
  }
});

test('abandoning an in-flight style request leaves the shard eligible',async()=>{
  const h=harness({librarySets:{'how-en-heritage':1}});
  h.change("curMode='how';travelFilters={place:'',style:'heritage'};");
  let started,release;
  const ready=new Promise(r=>started=r),pause=new Promise(r=>release=r);
  const original=h.context.fetch;
  h.context.fetch=async url=>{
    if(url.includes('/how-en-heritage/')){started();await pause;}
    return original(url);
  };
  const old=h.run('fetchLibraryTravel(fillGeneration)');
  await ready;
  h.change("curMode='wiki';libraryTravel.key='';");
  release();assert.equal((await old).length,0);
  assert.equal(h.run("libraryFor('en').drawn.get('how-en-heritage')?.size||0"),0);
});

test('multi-place order survives acceptance into the rendered feed',async()=>{
  const h=harness();
  h.change("curMode='how';travelFilters={place:'Japan, Tuscany',style:''};");
  const ordered=[guide(1,'Kyoto'),guide(2,'Florence'),guide(3,'Osaka'),guide(4,'Pisa')];
  h.context.shuffled=items=>[...items].sort((a,b)=>a.title.localeCompare(b.title));
  h.context.directRequest=async()=>ordered;
  await h.run('fillQueue()');
  assert.deepEqual(h.state().articles,ordered.map(a=>a.id));
});

test('travel validation counts unique names and respects the language of the guides',()=>{
  const h=harness();
  for(const [input,expected] of [['',true],[', /',false],['Japan, Tuscany, Rome, Lima',false],['Kyoto, kyoto, Osaka, Tokyo',true]]){
    h.context.input=input;
    assert.equal(h.run('validTravelPlace(input)'),expected,input);
  }
  assert.equal(h.run("travelPlaces('Japan oder Italien','de').length"),2);
  assert.equal(h.run("travelPlaces('Japan oder Italien','en').length"),1);
});

test('a permanent travel filter error asks for a correction without automatic retry',async()=>{
  const h=harness();
  h.change("curMode='how';travelFilters={place:'Japan',style:''};");
  const features=fs.readFileSync(new URL('../public/features.js',import.meta.url),'utf8');
  h.run("let travelInvalid=false, travelOffset=0;"+features.slice(features.indexOf('async function fetchFilteredTravel('),features.indexOf('// When a travel filter runs out')));
  let calls=0;
  h.context.fetch=async()=>{calls++;return new Response('',{status:400});};
  await h.run('fetchFilteredTravel()');
  assert.equal(h.run('travelInvalid&&travelExhausted'),true);
  await h.run('fetchFilteredTravel()');
  assert.equal(calls,1);
});

test('places take turns among eligible guides even with different style matches and duplicates', async()=>{
  const kyoto=guide(1,'Kyoto',['heritage']);
  const places=[{
    japan:{cards:[kyoto,guide(2,'Nara',['heritage'])]},
    tuscany:{cards:[guide(3,'City',['city']),kyoto,guide(4,'Florence',['heritage']),guide(5,'Pisa',['heritage'])]},
  }];
  const h=harness({librarySets:LIBRARY_SETS,places});
  h.change("curMode='how';travelFilters={place:'Japan, Tuscany',style:'heritage'};");
  const cards=await h.run('fetchLibraryTravel(fillGeneration)');
  assert.deepEqual([...cards].map(a=>a.title),['Kyoto','Florence','Nara','Pisa']);
});

// An indexed place and an unknown one share a feed, not a live cursor.
function mixedPlaces(live,place='Japan, Netherlands',index={}){
  const places=[{japan:{cards:[guide(1,'Kyoto',['heritage']),guide(2,'Nara',['heritage'])]},...index}];
  const h=harness({librarySets:LIBRARY_SETS,places});
  h.change("curMode='how';travelFilters={style:'heritage',place:"+JSON.stringify(place)+"};");
  const features=fs.readFileSync(new URL('../public/features.js',import.meta.url),'utf8');
  h.run("let travelInvalid=false, travelOffset=0, travelRetries=0;"+features.slice(features.indexOf('const travelFromLibrary='),features.indexOf('// When a travel filter runs out')));
  const get=h.context.fetch;
  h.context.fetch=async(url,options)=>url.startsWith('/api/travel?')?live(new URL(url,'https://example.invalid').searchParams,options):get(url,options);
  h.next=async()=>{
    const cards=await h.run('fetchFilteredTravel()');
    h.add(cards);
    return Array.from(cards,a=>a.title);
  };
  return h;
}

test('a mixed search pages only the missing destination, taking turns and skipping repeats',async()=>{
  const queries=[];
  const h=mixedPlaces(params=>{
    queries.push([params.get('place'),params.get('style'),params.get('offset')]);
    return params.get('offset')==='0'
      ? Response.json({articles:[guide(1,'Kyoto'),guide(3,'Amsterdam')],next:30})
      : Response.json({articles:[guide(3,'Amsterdam'),guide(4,'Delft')],next:null});
  });
  const first=await h.next();
  assert.equal(h.run('travelExhausted'),false);
  assert.deepEqual([...first,...await h.next()],['Kyoto','Amsterdam','Nara','Delft']);
  assert.deepEqual(queries,[['Netherlands','heritage','0'],['Netherlands','heritage','30']]);
  assert.equal(h.run('travelExhausted'),true);
});

test('one unsafe alias from an old index never discards other indexed places',async()=>{
  const queries=[];
  const h=mixedPlaces(params=>{
    queries.push(params.get('place'));
    return Response.json({articles:[],next:null});
  },'Japan, Georgia',{georgia:{title:'Georgia (U.S. state)',cards:[guide(6,'Atlanta',['heritage'])]}});
  assert.deepEqual(await h.next(),['Kyoto','Nara']);
  assert.deepEqual(queries,['Georgia']);
  assert.equal(h.run('travelExhausted'),true);
});

test('a partial live page gets another turn before draining the indexed destination',async()=>{
  let calls=0;
  const h=mixedPlaces(()=>Response.json(++calls===1?{articles:[guide(3,'Amsterdam')],retry:0,next:null}
    :{articles:[guide(3,'Amsterdam'),guide(4,'Delft')],next:null}),
    'Japan, Netherlands',{japan:{cards:['Kyoto','Nara','Osaka','Tokyo'].map((name,i)=>guide(i+10,name,['heritage']))}});
  assert.deepEqual(await h.next(),['Kyoto','Amsterdam','Nara']);
  h.run('libraryTravel.rows[1].retryAt=Date.now()+60000;');
  assert.deepEqual(await h.next(),[]);
  assert.equal(calls,1);
  h.run('libraryTravel.rows[1].retryAt=0;');
  assert.deepEqual(await h.next(),['Delft','Osaka','Tokyo']);
  assert.equal(h.run('travelExhausted'),true);
});

test('choosing a qualified guide preserves the other destination and the trip style',async()=>{
  const names=['Georgia (country)','Georgia (U.S. state)'];
  const h=mixedPlaces(()=>assert.fail('no live request needed'),'Japan, Georgia',{georgia:{choices:names}});
  assert.deepEqual(await h.next(),[]);
  const buttons=[],feed={querySelector:()=>null,appendChild(){}};
  const fields={'.err-ttl':{},'.err-msg':{},'.travel-end-filter':{append(){}},'.travel-end-actions':{append:b=>buttons.push(b)}};
  let reset=0;
  Object.assign(h.context,{document:{getElementById:()=>feed,createElement:()=>({querySelector:k=>fields[k]})},
    uiIcon:()=>'',openTravelFilters(){},syncTravel(){},resetFeed(){reset++;}});
  const features=fs.readFileSync(new URL('../public/features.js',import.meta.url),'utf8');
  h.run(features.slice(features.indexOf('const TRAVEL_STYLE_LABELS='),features.indexOf('function continueTravel(')));
  h.run('showTravelEnd()');
  assert.deepEqual(buttons.map(b=>b.textContent),[...names,'Change filters']);
  buttons[1].onclick();
  assert.equal(reset,1);
  assert.deepEqual(JSON.parse(h.storage.get('ws_travel_filters')),{place:'Japan, Georgia (U.S. state)',style:'heritage'});
});

test('an indexed empty destination is not searched again',async()=>{
  let calls=0;
  const h=mixedPlaces(()=>{calls++;},'Japan, Netherlands',{netherlands:{cards:[]}});
  assert.deepEqual(await h.next(),['Kyoto','Nara']);
  assert.equal(h.run('travelExhausted'),true);
  assert.equal(calls,0);
});

test('a cooldown leaves the indexed result usable and the missing place retryable',async()=>{
  let calls=0;
  const h=mixedPlaces(()=>++calls===1?new Response('',{status:429,headers:{'Retry-After':'60'}})
    :Response.json({articles:[guide(3,'Amsterdam')],next:null}));
  const first=await h.next();
  assert.equal(first[0],'Kyoto');
  assert.equal(h.run('travelExhausted'),false);
  const second=await h.next();
  assert.equal(calls,1);
  h.run("workerCooldownUntil=0;libraryTravel.rows[1].retryAt=0;");
  assert.deepEqual([...first,...second,...await h.next()],['Kyoto','Nara','Amsterdam']);
  assert.equal(h.run('travelExhausted'),true);
});

test('a mixed search discards an old reply after a feed change',async()=>{
  let started,release;
  const ready=new Promise(r=>started=r);
  const h=mixedPlaces(()=>new Promise(r=>{release=r;started();}));
  const pending=h.next();
  await ready;
  h.change("curMode='wiki';libraryTravel.key='';");
  release(Response.json({articles:[guide(3,'Amsterdam')],next:null}));
  assert.deepEqual(await pending,[]);
  assert.equal(h.run('travelExhausted'),false);
  assert.equal(h.run('supplyControllers.size'),0);
});

test('two missing destinations keep separate cursors and respect the shared refill budget',async()=>{
  const calls=[];
  const h=mixedPlaces(params=>{
    const name=params.get('place'),offset=params.get('offset');
    calls.push([name,offset]);
    if(name==='France')return Response.json({articles:[guide(4,'Paris')],next:null});
    return Response.json(offset==='0'?{articles:[guide(3,'Amsterdam')],retry:10,next:null}
      :{articles:[guide(3,'Amsterdam'),guide(5,'Delft')],next:null});
  },'Japan, Netherlands, France');
  h.run('fillBudget={remaining:2}');
  const first=await h.next();
  assert.deepEqual(first.slice(0,3),['Kyoto','Amsterdam','Paris']);
  assert.equal(h.run('travelExhausted'),false);
  h.run('libraryTravel.rows[1].retryAt=0;');
  const waiting=await h.next();
  assert.equal(calls.length,2);
  h.run('fillBudget={remaining:2}');
  const last=await h.next();
  assert.deepEqual(calls,[['Netherlands','0'],['France','0'],['Netherlands','10']]);
  assert.equal(h.run('travelExhausted'),true);
  assert.deepEqual([...first,...waiting,...last],['Kyoto','Amsterdam','Paris','Nara','Delft']);
});

// Drive the normal refill loop through fetchVoyage and the real travel search.
// Track the feed's error/end cards separately from the harness's article nodes.
function travelFeed(place,style,live){
  const h=harness({librarySets:{...LIBRARY_SETS,'how-en-heritage':1},places:PLACES});
  h.change("curMode='how';travelFilters="+JSON.stringify({place,style})+";");
  const features=fs.readFileSync(new URL('../public/features.js',import.meta.url),'utf8');
  h.run('let travelInvalid=false,travelOffset=0,travelRetries=0,travelSuggestion="";'+
    features.slice(features.indexOf('const travelFromLibrary='),features.indexOf('function setTravelFilters('))+
    source.slice(source.indexOf('function showError('),source.indexOf('// Service messages')));
  h.context.directRequest=h.run('('+source.slice(source.indexOf('async function fetchVoyage('),source.indexOf('// ── PREFETCH QUEUE'))+')');
  const fetch=h.context.fetch;
  h.context.fetch=(url,options)=>url.startsWith('/api/travel?')?live(new URL(url,'https://example.invalid').searchParams):fetch(url,options);
  const cards=[],doc=h.context.document,feed=doc.getElementById('feed');
  Object.assign(h.context,{uiIcon:()=>'',openTravelFilters(){},resetFeed(){}});
  feed.appendChild=card=>cards.push(card);
  feed.querySelector=selector=>selector==='.card[data-id]'?h.nodes[0]:cards.find(card=>card.className.split(' ').includes(selector.slice(1)));
  doc.querySelector=selector=>feed.querySelector(selector.replace('#feed ',''));
  doc.createElement=()=>({
    remove(){cards.splice(cards.indexOf(this),1);},
    querySelector(){return {addEventListener(){},append(){}};},
  });
  h.cards=cards;
  return h;
}

test('filtered travel restores only the exact reserve when connected without internet',async()=>{
  const h=travelFeed('Japan','');
  const saved=[guide(3,'Kyoto'),guide(4,'Osaka')];
  h.add(saved);h.persist();h.change('');
  h.context.location={search:''};
  h.context.fetch=async()=>{throw new TypeError('Failed to fetch');};
  h.run(source.slice(source.indexOf('async function boot()'),source.indexOf('function resetFeed()')));
  const opening=h.run('boot()');await settle();await h.fire(0);await opening;
  assert.deepEqual(shown(h),saved.map(a=>a.id));
  assert.equal(h.cards.length,0,'no error or end card');
  assert.equal(h.run('travelExhausted'),false);
  h.context.fetch=async()=>Response.json({articles:[guide(5,'Nara')],next:null});
  await h.run('fillQueue()');
  assert.equal(h.run('supplyUnreachable'),false);
  assert.deepEqual(shown(h),['v3','v4','v5']);
});

test('an authoritative empty travel index still takes priority over old guides after a live failure',async()=>{
  const h=travelFeed('Japan','');
  h.add([guide(3,'Kyoto')]);h.persist();h.change('');
  h.context.location={search:''};
  h.context.fetch=async url=>{
    if(url.startsWith('/api/'))throw new TypeError('Failed to fetch');
    return cardLibrary(url,LIBRARY_SETS,[],{},[{japan:{cards:[]}}]);
  };
  h.run(source.slice(source.indexOf('async function boot()'),source.indexOf('function resetFeed()')));
  const opening=h.run('boot()');await settle();await h.fire(0);await opening;
  assert.deepEqual(shown(h),[]);
  assert.equal(h.cards[0].className,'card travel-end');
});

test('a travel request rejected after a feed change cannot mark the new feed unreachable',async()=>{
  const request=Promise.withResolvers();
  const h=travelFeed('Japan','',()=>request.promise);
  const page=h.run("travelPage(fillGeneration,'en','Japan','',0)");
  h.change("curMode='wiki';");
  request.reject(new TypeError('Failed to fetch'));
  await page;
  assert.equal(h.run('supplyUnreachable'),false);
});

test('an automatic retry replaces the waiting card when travel has no matches or needs clarification',async()=>{
  for(const reply of [{articles:[],next:null},{ambiguous:'Georgia'}]){
    let calls=0;
    const h=travelFeed('Georgia','',()=>++calls===1?new Response(null,{status:502}):Response.json(reply));
    await h.run('fillQueue()');
    h.run('showError()');
    assert.match(h.cards[0].innerHTML,/Waiting for Wikivoyage/);
    await h.fire(700);
    assert.equal(calls,2);
    assert.equal(h.run('travelExhausted && refillTimer===null'),true);
    assert.deepEqual(h.cards.map(card=>card.className),['card travel-end']);
    assert.equal(h.run('travelInvalid?.name'),reply.ambiguous);
  }
});

test('a Worker cooldown still allows an indexed travel search without a live request',async()=>{
  for(const style of ['','heritage']){
    let live=0;
    const h=travelFeed('Japan',style,()=>{live++;return Response.json({articles:[],next:null});});
    h.context.pause=new Response(null,{status:503,headers:{'Retry-After':'120'}});
    await h.run("noteWorkerCooldown(pause,fillGeneration,workerSourceKey(),{code:'upstream_rate_limited'})");
    await h.run('fillQueue()');
    assert.equal(live,0);
    assert.deepEqual(h.state().articles,style?['v2']:['v3','v2']);
    assert.equal(h.run('workerCooldownUntil>Date.now() && travelExhausted'),true);
  }
});

test('a mixed travel refill waits for Retry-After before continuing the missing place',async()=>{
  const queries=[];
  const h=travelFeed('Japan, Netherlands','heritage',params=>{
    queries.push([params.get('place'),params.get('offset')]);
    return Response.json({articles:[guide(20,'Amsterdam')],next:null});
  });
  let now=Date.now();
  h.context.Date=class extends Date {static now(){return now;}};
  h.context.pause=new Response(null,{status:429,headers:{'Retry-After':'120'}});
  await h.run('noteWorkerCooldown(pause,fillGeneration,workerSourceKey())');
  await h.run('fillQueue()');
  assert.deepEqual(h.state().articles,['v2']);
  assert.deepEqual(queries,[]);
  assert.equal(h.run('travelExhausted'),false);
  now+=120050;
  await h.fire(120050);
  assert.deepEqual(queries,[['Netherlands','0']]);
  assert.deepEqual(h.state().articles,['v2','v20']);
  assert.equal(h.run('travelExhausted'),true);
});

test('a recovered place index cannot interrupt a live style retry or next page',async()=>{
  for(const failAgain of [false,true]){
    const offsets=[],pages=[
      Response.json({articles:[guide(51,'Tokyo')],retry:0,next:null}),
      Response.json({articles:[guide(51,'Tokyo'),guide(52,'Nara')],next:30}),
      failAgain?new Response(null,{status:502}):Response.json({articles:[guide(53,'Osaka')],next:null}),
    ];
    const h=travelFeed('Japan','heritage',params=>{offsets.push(params.get('offset'));return pages.shift();});
    const fetch=h.context.fetch;
    let reads=0;
    h.context.fetch=(url,options)=>url.includes('/places/')&&++reads===1?new Response(null,{status:503}):fetch(url,options);
    await h.run('fillQueue()');
    assert.deepEqual(offsets,['0','0','30']);
    assert.equal(reads,failAgain?2:1);
    assert.deepEqual(h.state().articles,['v51','v52',failAgain?'v2':'v53']);
    assert.equal(h.run('travelExhausted'),true);
  }
});

test('a sparse live search keeps the remaining destination when the index recovers',async()=>{
  const offsets=[],pages=[
    {articles:[],next:'-.15'},
    {articles:[],next:'-.30'},
    {articles:[],next:'-.45'},
    {articles:[guide(51,'Siena')],next:null},
  ];
  const h=travelFeed('Japan, Tuscany','heritage',params=>{offsets.push(params.get('offset'));return Response.json(pages.shift());});
  const fetch=h.context.fetch;
  let failed=false;
  h.context.fetch=(url,options)=>{
    if(url.includes('/places/')&&!failed){failed=true;return Promise.reject(new TypeError('offline'));}
    return fetch(url,options);
  };
  await h.run('fillQueue()');
  assert.equal(h.run('travelExhausted'),false);
  await h.run('fillQueue()');
  assert.deepEqual(offsets,['0','-.15','-.30','-.45']);
  assert.deepEqual(h.state().articles,['v51']);
  assert.equal(h.run('travelExhausted'),true);
});

test('a failed style shard follows live retries and later pages without switching back mid-search',async()=>{
  const offsets=[],pages=[
    {articles:[guide(51,'Rome')],retry:0,next:null},
    {articles:[guide(51,'Rome'),guide(52,'Verona')],next:30},
    {articles:[guide(53,'Venice')],next:null},
  ];
  const h=travelFeed('','heritage',params=>{offsets.push(params.get('offset'));return Response.json(pages.shift());});
  const fetch=h.context.fetch;
  let draws=0;
  h.context.fetch=(url,options)=>url.includes('/how-en-heritage/')&&++draws===1?new Response(null,{status:503}):fetch(url,options);
  await h.run('fillQueue()');
  assert.deepEqual(offsets,['0','0','30']);
  assert.equal(draws,1);
  assert.deepEqual(h.state().articles,['v51','v52','v53']);
  assert.equal(h.run('travelExhausted'),true);
});

test('live travel shares the five-request refill budget across sparse pages and resumes at the next offset',async()=>{
  const offsets=[];
  const h=travelFeed('Japan','',params=>{
    const offset=Number(params.get('offset'));
    offsets.push(offset);
    return Response.json({articles:offset%90===60?[guide(offset,'Guide '+offset)]:[],next:offset===150?null:offset+30});
  });
  await h.run('fillQueue()');
  assert.deepEqual(offsets,[0,30,60,90,120]);
  assert.deepEqual(h.state().articles,['v60']);
  assert.equal(h.run('travelExhausted'),false);
  await h.fire(700);
  assert.deepEqual(offsets,[0,30,60,90,120,150]);
  assert.deepEqual(h.state().articles,['v60','v150']);
  assert.equal(h.run('travelExhausted'),true);
});

function installFeedReset(h){
  Object.assign(h.context,{Event,travelOffset:0,travelInvalid:false,travelSuggestion:'',travelRetries:0,boot(){}});
  h.context.window.dispatchEvent=()=>{};
  h.run(source.slice(source.indexOf('function resetFeed()'),source.indexOf('// ── PULL TO REFRESH')));
}

test('reset aborts abandoned shard requests and releases their controllers',async()=>{
  const h=harness({librarySets:{'topic-en-science-3':2,'topic-en-history-3':2}});
  installFeedReset(h);
  const original=h.context.fetch,signals=[];
  h.context.fetch=(url,opts)=>{
    if(url.endsWith('current.json'))return original(url,opts);
    signals.push(opts.signal);
    return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(opts.signal.reason)));
  };
  const old=h.run("curTopics=new Set(['science','history']);fillQueue()");
  await settle();
  assert.equal(signals.length,2);
  h.run('resetFeed()');
  assert.ok(signals.every(s=>s.aborted));
  await old;
  assert.equal(h.run('supplyControllers.size'),0);
  assert.deepEqual(h.state().articles,[]);
});

test('a feed reset drops queued photos and starts the next opening at ten even after fast swipes',()=>{
  const h=harness(),loads=[];
  installFeedReset(h);
  h.context.Image=class {set src(url){if(url)loads.push(this);}};
  h.context.renderCard=a=>h.nodes.push({dataset:{id:a.id},querySelector:()=>({getAttribute:()=>a.img})});
  h.context.document.querySelectorAll=()=>h.nodes;
  h.add(batch(60));h.run('ensureFeedAhead()');
  h.select(5);h.run('preloadQueueImages()');
  assert.equal(h.run('imageTargets.length'),30);
  h.run('resetFeed()');h.nodes.length=0;h.select(0);
  loads.slice().forEach(img=>img.onload());
  assert.equal(loads.length,4,'finishing an old image must not start another old request');
  h.add(batch(60,200));h.run('ensureFeedAhead()');
  assert.equal(h.run('imageTargets.length'),10);
});

test('a reset during the shared manifest fetch keeps it alive for the replacement feed',async()=>{
  const h=harness({librarySets:{'wiki-en-3':2}});
  installFeedReset(h);
  const original=h.context.fetch,manifest=Promise.withResolvers(),signals=[];
  h.context.fetch=async(url,opts)=>{
    if(url.endsWith('current.json')){
      signals.push(opts.signal);
      await manifest.promise;
    }
    return original(url,opts);
  };
  const old=h.run('fillQueue()');
  const fresh=h.run('resetFeed();fillQueue()');
  manifest.resolve();
  await Promise.all([old,fresh]);
  assert.equal(signals.length,1);
  assert.equal(signals[0].aborted,false);
  assert.equal(h.run('supplyControllers.size'),0);
  assert.ok(h.nodes.length);
});

function deferredChanges(h){
  installFeedReset(h);
  const frames=[];
  Object.assign(h.context,{saveSettings(){},requestAnimationFrame:fn=>frames.push(fn)});
  h.run(source.slice(source.indexOf('function syncHelpTypeUI('),source.indexOf('// Keep the three choices')));
  h.run(source.slice(source.indexOf('// The switch slides'),source.indexOf('// Explicit source activation')));
  return async()=>{for(const fn of frames.splice(0))fn();await h.fire(undefined);};
}

test('a late answer during Help changes cannot overwrite the next offline reserve',async()=>{
  const h=harness();deferredChanges(h);
  const images=batch(20,500).map(a=>({...a,needs:['images'],topic:'food'}));
  const sources=batch(30).map(a=>({...a,needs:['citations'],topic:'food'}));
  h.run("helpMode='only';curTopics.add('food')");
  h.storage.set('ws_feed_reserves',JSON.stringify(reserve('topics-v5|wiki|en|3|food,help:images|',images)));
  h.add(sources);h.run('ensureFeedAhead()');await h.fire(200);
  const pending=h.run('fillQueue()');
  h.run("setHelpTypes(['sources','images']);setHelpTypes(['sources']);setHelpTypes(['sources','images']);setHelpTypes(['images'])");
  h.requests[0]([{...article(123),needs:['citations'],topic:'food'}]);await pending;
  await h.fire(200); // The old answer schedules a write before the 250 ms reset.
  assert.equal(h.state().gen,0);
  await h.fire(250);h.nodes.length=0;
  assert.equal(h.state().gen,1);
  h.context.navigator.onLine=false;
  const opening=h.run('startStartupFallback(fillGeneration)');await h.fire(0);await opening;
  assert.deepEqual(shown(h),images.map(a=>a.id));
  h.add([{...article(999),needs:['images'],topic:'food'}]);h.persist();
  assert.equal(h.run('restoreFeedReserve().at(-1).id'),'w999','the next generation can save');
});

test('overlapping Help filters isolate in-flight topic shards on either side of a reset',async()=>{
  for(const timing of ['during debounce','after refill']){
    const sets=Object.fromEntries(['food','geo'].flatMap(t=>['sources','images'].map(type=>[`topic-en-${t}-help-${type}-3`,1])));
    const h=harness({librarySets:sets}),old=Promise.withResolvers(),ready=Promise.withResolvers();
    deferredChanges(h);
    const original=h.context.fetch;
    h.context.fetch=async(url,opts)=>{
      if(url.endsWith('current.json'))return original(url,opts);
      const sources=url.includes('-sources-'),topic=url.includes('-geo-')?'geo':'food';
      if(sources){ready.resolve();await old.promise;}
      // A card can qualify for both draws. Filtering by needs cannot detect a stale reply.
      const start=(sources?1:1001)+(topic==='geo'?200:0);
      return Response.json(batch(60,start).map(a=>({...a,topic,needs:['citations','images']})));
    };
    const first=h.run("helpMode='only';curTopics=new Set(['food','geo']);fillQueue()");
    await ready.promise;
    h.run("setHelpTypes(['images'])");
    if(timing==='during debounce'){
      old.resolve();await first;
      assert.equal(shown(h).length,0,'do not paint or queue the outgoing draw during debounce');
    }
    await h.fire(250);
    await h.run('fillQueue()');
    old.resolve();await first;await h.fire(200);
    const ids=shown(h),expected=[...batch(60,1001),...batch(60,1201)].map(a=>a.id);
    assert.deepEqual([...ids].sort(),expected.sort(),timing);
    assert.deepEqual(Array.from(h.run('restoreFeedReserve()'),a=>a.id),ids,timing);
  }
});

test('a late Worker cache hit cannot refill the feed under a different Help filter',async()=>{
  const h=harness(),hold=Promise.withResolvers(),ready=Promise.withResolvers(),hits=[];
  deferredChanges(h);
  h.run("helpMode='only';curTopics=new Set(['food','arts']);fetchWorkerBatch=liveFetchWorkerBatch;workerBatch=0");
  const cards=(topic,start)=>batch(20,start).map(a=>({...a,topic,needs:['citations','images']}));
  // Start mid-feed so the real topic handler uses the regular cache.
  const seed=()=>{h.add(cards('food',1).slice(0,17));h.run('ensureFeedAhead()');};
  seed();
  const work={cache:{async match(key){
    const params=new URL(key.url).searchParams;
    hits.push(params.get('needs'));
    const articles=cards(params.get('topic'),100*hits.length);
    if(hits.length===1){ready.resolve();await hold.promise;}
    return Response.json({cached_at:new Date().toISOString(),articles});
  }}};
  h.context.fetch=path=>topicResponse(new URL(path,'https://wikiscroll.com'),{},{},{langs:new Set(['en']),work});
  const filling=h.run('fillQueue()');await ready.promise;
  h.run("setHelpTypes(['images'])");
  hold.resolve();await filling;
  assert.deepEqual(hits,['sources']);
  assert.deepEqual(h.state().queue,[]);
  await h.fire(250);h.nodes.length=0;
  seed();await h.run('fillQueue()');
  assert.ok(hits.length>1&&hits.slice(1).every(type=>type==='images'));
  const {queue}=h.state();
  assert.ok(queue.length>0&&queue.every(id=>Number(id.slice(1))>=200));
});

test('waiting for a mode switch frame cannot save Wiki cards under Travel',async()=>{
  const h=harness(),frame=deferredChanges(h);
  h.add(batch(20));h.run('ensureFeedAhead()');await h.fire(200);
  const guides=batch(20,500,'how');
  h.run("curMode='how';resetFeedSoon()");
  h.storage.set('ws_feed_reserves',JSON.stringify(reserve(h.run('feedContextKey()'),guides)));
  h.run('ensureFeedAhead()');await h.fire(200); // A background tab can delay the frame.
  await frame();h.nodes.length=0;
  assert.equal(h.state().gen,1);
  h.context.navigator.onLine=false;
  const opening=h.run('startStartupFallback(fillGeneration)');await h.fire(0);await opening;
  assert.deepEqual(shown(h),guides.map(a=>a.id));
});

test('an intervening feed reset supersedes the pending Help and source callbacks',async()=>{
  const h=harness(),frame=deferredChanges(h);
  h.run("helpMode='only';setHelpTypes(['images']);curMode='how';resetFeedSoon();resetFeed()");
  h.add(batch(12,700,'how'));h.persist();
  await frame();await h.fire(250);
  assert.equal(h.state().gen,1);
  assert.equal(h.state().queue[0],'v700');
  assert.equal(h.run('restoreFeedReserve()[0].id'),'v700');
});

test('legacy reserves cannot mix sources or unrelated topics into an offline feed',()=>{
  const h=harness();
  h.run("curTopics.add('food')");
  const cards=[article(1,'how'),{...article(2),topic:'arts'},{...article(3),topic:'food'}];
  h.storage.set('ws_feed_reserves',JSON.stringify({
    ...reserve(h.run('feedContextKey()'),cards),...reserve('topics-v5|wiki|en|4|food|',cards),
  }));
  assert.equal(h.run('restoreFeedReserve().map(a=>a.id).join()'),'w3');
  assert.equal(h.run('restoreOutageReserve().map(a=>a.id).join()'),'w3');
  h.change("curMode='how'");
  h.storage.set('ws_feed_reserves',JSON.stringify(reserve(h.run('feedContextKey()'),cards)));
  assert.equal(h.run('restoreFeedReserve().map(a=>a.id).join()'),'v1');
});

test('late topic replies do not start a second live source or a cache scan while the switch waits for its frame',async()=>{
  for(const kind of ['complete','partial pause','cached']){
    const h=harness(),frame=deferredChanges(h),pending=Promise.withResolvers(),sent=Promise.withResolvers(),requests=[];
    h.run("fetchWorkerBatch=liveFetchWorkerBatch;curTopics=new Set(['arts','history','food']);workerBatch=7");
    h.add(batch(17,100).map(a=>({...a,topic:'history'})));h.run('ensureFeedAhead()');
    h.context.fetch=async address=>{
      requests.push(new URL(address,'https://wikiscroll.com'));
      if(kind==='cached'&&requests.length===1)return Response.json({code:'upstream_rate_limited'},{status:503,headers:{'Retry-After':'180'}});
      if(requests.length===(kind==='cached'?2:1)){sent.resolve();return pending.promise;}
      return Response.json({articles:[]});
    };
    const filling=h.run('fillQueue()');await sent.promise;
    h.run("curMode='how';resetFeedSoon()");
    const articles=batch(12).map(a=>({...a,topic:'history'}));
    pending.resolve(Response.json({articles,cached_only:kind==='cached',...(kind==='partial pause'?{partial:true,code:'upstream_rate_limited'}:{})},{headers:{'Retry-After':'180'}}));
    await filling;await h.run('fillQueue()');
    assert.equal(requests.length,kind==='cached'?2:1,kind);
    assert.equal(h.state().queue.length,0);
    assert.equal(h.nodes.length,17);
    await frame();
    assert.equal(h.state().gen,1);
  }
});

test('a background Worker reply cannot repopulate the outgoing feed or start another retry',async()=>{
  const h=harness(),frame=deferredChanges(h),pending=Promise.withResolvers(),requests=[];
  h.context.fetch=async address=>{
    requests.push(address);
    return requests.length===1?pending.promise:Response.json({articles:[]});
  };
  h.run("collectLateSupply({context:feedContextKey(),params:new URLSearchParams({mode:'wiki',lang:'en',batch:'3'})},fillGeneration)");
  h.run("curMode='how';resetFeedSoon()");
  pending.resolve(Response.json({partial:true,articles:batch(10)}));
  await new Promise(setImmediate);
  assert.equal(requests.length,1);
  assert.equal(h.nodes.length,0);
  assert.equal(h.run('lateSupplyTasks.size'),0);
  await frame();
});

test('switching away from a sparse Travel page cancels its remaining lookahead before the reset frame',async()=>{
  const request=Promise.withResolvers(),offsets=[];
  const h=travelFeed('Japan','',params=>{
    const offset=Number(params.get('offset'));
    offsets.push(offset);
    return offset===0?request.promise:Response.json({articles:[],next:offset+30});
  });
  const frame=deferredChanges(h);
  const filling=h.run('fillQueue()');
  h.run("curMode='wiki';resetFeedSoon()");
  request.resolve(Response.json({articles:[],next:30}));
  await filling;
  assert.deepEqual(offsets,[0]);
  await frame();
  assert.equal(h.run('travelOffset'),0);
});

test('a late Wikipedia outage cannot trigger a Travel starter while the source switch is pending',async()=>{
  const h=harness(),frame=deferredChanges(h);
  h.run("curTopics.add('arts');curMode='how';resetFeedSoon()");
  h.context.reply=Response.json({code:'upstream_rate_limited'},{status:503,headers:{'Retry-After':'180'}});
  await h.run("noteWorkerCooldown(reply,fillGeneration,workerSourceKey('wiki','en'))");
  await h.fire(0);
  assert.equal(h.starterRequests,0);
  assert.equal(h.nodes.length,0);
  assert.equal(h.run("workerOutages.get('wiki|en')>Date.now()"),true);
  await frame();
});

test('recovered random cards honor Retry-After and continue at the next cache window', async () => {
  for (const mode of ['wiki','how']) for (const code of ['upstream_rate_limited','upstream_unavailable','upstream_timeout']) {
    const h=harness(), sent=[];h.context.crypto=crypto;
    h.run(`curMode='${mode}';workerBatch=61;fetchWorkerBatch=liveFetchWorkerBatch;
      let now=10000;Date=class extends Date {static now(){return now;}}`);
    h.context.fetch=async path=>{
      const p=new URL(path,'https://wikiscroll.com').searchParams;
      sent.push(p);
      if (sent.length===1) return Response.json({articles:batch(6,1,mode),cached_only:true,code},
        {headers:{'Retry-After':'180'}});
      if (p.has('cached')) return Response.json({articles:batch(6,100*sent.length,mode),cached_only:true});
      return Response.json({articles:[]});
    };
    for (let i=0;i<5;i++) await h.run('fillQueue()');
    h.run('now+=179999');
    await h.run('fillQueue()');
    assert.equal(h.directCalls,0);
    assert.deepEqual(sent.map(p=>Number(p.get('batch'))),[61,5,13,21,29,37,45,53]);
    assert.ok(sent[0].has('draw'));
    assert.ok(sent.slice(1).every(p=>p.get('cached')==='1'&&!p.has('draw')));
    const ids=[...h.state().articles,...h.state().queue];
    assert.equal(new Set(ids).size,48);
    assert.equal(ids.length,48);
    h.run('now++');
    await h.run('fetchWorkerBatch(fillGeneration)');
    assert.equal(sent[8].toString(),sent[0].toString());
  }
});

test('a late recovered random batch still pauses live requests to its source', async () => {
  const h=harness(), sent=[];
  h.run('fetchWorkerBatch=liveFetchWorkerBatch;let now=10000;Date=class extends Date {static now(){return now;}}');
  h.context.fetch=async path=>{
    sent.push(path);
    return Response.json({articles:batch(6),cached_only:true,code:'upstream_rate_limited'},{headers:{'Retry-After':'180'}});
  };
  h.run("collectLateSupply({context:feedContextKey(),params:new URLSearchParams({mode:'wiki',lang:'en',batch:'1'})},fillGeneration)");
  await new Promise(setImmediate);
  h.run('now+=179999');
  await h.run('fillQueue()');
  assert.equal(h.state().articles.length,6);
  assert.equal(sent.length,1);
  assert.equal(h.directCalls,0);
});

test('empty cache windows preserve the deadline without pausing other editions or normal replies', async () => {
  const h=harness(), sent=[];
  h.context.crypto=crypto;
  h.run("fetchWorkerBatch=liveFetchWorkerBatch;let now=10000;Date=class extends Date {static now(){return now;}}");
  h.context.fetch=async path=>{
    const p=new URL(path,'https://wikiscroll.com').searchParams;
    sent.push(p);
    if (sent.length===1) return Response.json({articles:batch(6),cached_only:true,code:'upstream_rate_limited'},
      {headers:{'Retry-After':'180'}});
    return p.has('cached') ? Response.json({articles:[],cached_only:true}) : Response.json({articles:batch(6)});
  };
  await h.run('fillQueue()');
  h.run('now+=45000');
  for (let i=0;i<9;i++) await h.run('fillQueue()');
  assert.equal(sent.length,8);
  assert.ok(sent.slice(1).every(p=>p.has('cached')));
  assert.equal(h.directCalls,0);
  h.change("curLang='de';restoreWorkerCooldown()");
  await h.run('fetchWorkerBatch(fillGeneration)');
  assert.equal(sent[8].get('lang'),'de');
  assert.equal(h.run('pendingWorkerBatch'),null);
  assert.equal(h.run('workerCooldownUntil'),0);
  h.change("curLang='en';restoreWorkerCooldown()");
  assert.equal(h.run('workerCooldownUntil-now'),135000);
});
