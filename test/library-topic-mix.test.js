import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const app=readFileSync(process.env.WS_TEST_APP||'public/app.js','utf8');
const between=(start,end)=>app.slice(app.indexOf(start),app.indexOf(end));
const library=between('const LIBRARY_ROOT=', '// Trip styles come from');
const renew=between('async function libraryRenewed(', 'async function fetchLibraryTravel(');
const accept=between('function acceptSupply(', '// The starter pool');
const fill=between('function fillQueue()', 'let refillTimer=');

function harness({lang='es',topics=['arts','history','food'],mode='wiki',types=[],sets,respond,stored={}}={}){
  const math=Object.create(Math);math.random=()=>0;
  const requests=[],rendered=[],workers=[],q=[],shards=new Map(),toasts=[];
  let nextId=1;
  const source=mode==='wiki'?'wiki':'how';
  const catalog=sets||Object.fromEntries((topics.length?topics.map(t=>`topic-${lang}-${t}-3`):[mode==='wiki'?`wiki-${lang}-3`:`how-${lang}`]).map(set=>[set,3]));
  const manifest={v:1,base:'20261206/',build:'20261206',sets:catalog};
  const ctx={
    Math:math, Date, URLSearchParams, AbortController, setTimeout, clearTimeout, requests, rendered, workers,
    curMode:mode, curLang:lang, curTopics:new Set(topics), travelFilters:{}, depthLevel:3,
    fillGeneration:1, fillBudget:null, supplyTask:null, supplyControllers:new Set(), QUEUE_MIN:60, QUEUE_TARGET:100, CARDS_AHEAD:16,
    queue:q, articles:rendered, feedSeen:new Set(), refillAttempts:0,
    history:[],atob,btoa,localStorage:{getItem:key=>stored[key]??null},lsSet:(key,value)=>{stored[key]=JSON.stringify(value);return true;},
    _viewedIds:new Set(),savedKey:a=>lang==='en'?a.id:lang+':'+a.id,
    workerCooldownUntil:0, apiCooldownUntil:0, pendingWorkerBatch:null,
    window:{}, voyageLang:()=>lang, helpOnly:()=>Boolean(types.length),activeHelpTypes:()=>types,
    shuffled:xs=>[...xs], validReserveArticle:a=>Boolean(a?.id), hiddenMature:a=>a.mature,
    hiddenImageless:a=>a.imageless, matchesHelpTypes:a=>Boolean(a.help),
    preloadQueueImages(){},persistFeedReserve(){},scheduleRefill(){},syncTravelEnd(){},
    getCurrentFeedCard:()=>null,toast:message=>toasts.push(message),feedGliding:false,
    TOPIC_MAP:{arts:{label:'Arts'},history:{label:'History'},food:{label:'Food'},science:{label:'Science'}},
    ensureFeedAhead(){if(rendered.length<16)rendered.push(...q.splice(0,16-rendered.length));},
    fetchWorkerBatch:async()=>{workers.push(1);return [];},fetchWikiRandom:async()=>[],fetchVoyage:async()=>[],
    async fetch(url, options){
      requests.push({url,cache:options.cache});
      const key=url.split('/').slice(6,-1).join('/');
      const placeholder=()=> {
        if(!shards.has(url))shards.set(url,Array.from({length:100},()=>({id:'w'+nextId++,src:source,topic:key.split('-')[2],help:true})));
        return shards.get(url);
      };
      if(url.endsWith('/current.json'))return {ok:true,json:async()=>manifest};
      const result=respond?await respond({url,key,requests,placeholder}):placeholder();
      return result===404||result===503?{ok:false,status:result}:{ok:true,json:async()=>result};
    },
  };
  runInNewContext(library+renew+accept+fill+`
    globalThis.runFill=fillQueue;
    globalThis.draw=fetchLibraryBatch;
    globalThis.landed=announceSpentTopics;
    Object.assign(globalThis,{rememberRead,wasRead});
  `,ctx);
  return {ctx,requests,rendered,workers,queue:q,toasts};
}
const topicsOf=cards=>Array.from(cards,a=>a.topic);
const shardRequests=requests=>requests.filter(r=>!r.url.endsWith('/current.json'));

test('Spanish arts, history and food mix on the initial rendered feed',async()=>{
  const {ctx,requests,rendered,workers}=harness();
  await ctx.runFill();
  assert.deepEqual(topicsOf(rendered.slice(0,9)),['arts','history','food','arts','history','food','arts','history','food']);
  assert.equal(shardRequests(requests).length,3);
  assert.equal(workers.length,0);
});

test('English multi-topic feed works too; duplicate cards and ineligible cards are rejected',async()=>{
  const {ctx,rendered}=harness({lang:'en',respond:({placeholder})=>{
    const cards=placeholder();
    cards[0].id='w999';
    cards[1].mature=true;
    cards[2].imageless=true;
    return cards;
  }});
  await ctx.runFill();
  assert.equal(new Set(rendered.map(a=>a.id)).size,rendered.length);
  assert.ok(rendered.every(a=>!a.mature&&!a.imageless));
  assert.equal(new Set(topicsOf(rendered)).size,3);
});

test('selecting more topics caps first reads at three and rotates across batches',async()=>{
  const {ctx,requests}=harness({topics:['arts','history','food','sports','geo']});
  const first=await ctx.draw(1);
  assert.deepEqual(topicsOf(first.slice(0,3)),['arts','history','food']);
  assert.equal(shardRequests(requests).length,3);
  const next=await ctx.draw(1);
  assert.deepEqual(topicsOf(next.slice(0,3)),['sports','geo','arts']);
});

test('single-topic, unfiltered Wiki and unfiltered Travel each keep a single-shard draw',async()=>{
  for(const options of [{topics:['food']},{topics:[]},{topics:[],mode:'how'}]){
    const {ctx,requests}=harness(options);
    assert.equal((await ctx.draw(1)).length,100);
    assert.equal(shardRequests(requests).length,1);
  }
});

test('mixed Help types still draw by topic rather than treating each type as a separate topic',async()=>{
  const types=['sources','outdated'];
  const sets=Object.fromEntries(['arts','history','food'].flatMap(t=>types.map(h=>[`topic-es-${t}-help-${h}-3`,1])));
  const {ctx,requests}=harness({types,sets});
  assert.deepEqual(topicsOf((await ctx.draw(1)).slice(0,3)),['arts','history','food']);
  assert.equal(shardRequests(requests).length,3);
});

test('a thin topic can borrow from its nearest available depth without blocking others',async()=>{
  const {ctx,requests}=harness({sets:{'topic-es-arts-3':1,'topic-es-history-3':0,'topic-es-history-4':1,'topic-es-food-3':1}});
  assert.deepEqual(topicsOf((await ctx.draw(1)).slice(0,3)),['arts','history','food']);
  assert.ok(requests.some(r=>r.url.includes('topic-es-history-4')));
});

test('a 404 reloads the manifest once; a persistent error retains available selected topics',async()=>{
  const {ctx,requests}=harness({respond:({url,placeholder})=>url.includes('topic-es-arts-')?404:placeholder()});
  assert.deepEqual(topicsOf((await ctx.draw(1)).slice(0,4)),['history','food','history','food']);
  assert.equal(requests.filter(r=>r.url.endsWith('current.json')).length,2);
  assert.ok(requests.some(r=>r.cache==='reload'));
});

test('when the library is unavailable, the Worker fallback remains enabled',async()=>{
  const {ctx,workers}=harness({respond:()=>503});
  await ctx.runFill();
  assert.equal(workers.length,1);
});

test('an old-language draw is discarded if the feed changes while shards load',async()=>{
  let ready, resume;
  const waiting=new Promise(resolve=>ready=resolve), pause=new Promise(resolve=>resume=resolve);
  const {ctx,rendered}=harness({respond:async({placeholder})=>{ready();await pause;return placeholder();}});
  const filling=ctx.runFill();
  await waiting;ctx.fillGeneration++;resume();
  await filling;
  assert.equal(rendered.length,0);
  assert.equal(ctx.queue.length,0);
});

test('all 12 selected topics can appear during the initial 16 rendered cards',async()=>{
  const topics=['arts','history','food','sports','geo','science','architecture','music','biology','space','tech','people'];
  const {ctx,rendered,requests}=harness({topics});
  await ctx.runFill();
  assert.deepEqual(new Set(topicsOf(rendered)),new Set(topics));
  assert.equal(new Set(shardRequests(requests).map(r=>r.url)).size,12);
});

test('remaining cards from a mixed draw are reused rather than fetched twice',async()=>{
  const {ctx,requests}=harness();
  await ctx.draw(1);await ctx.draw(1);
  assert.equal(shardRequests(requests).length,3);
});

test('switching topics midload does not consume the only shard from an overlapping topic',async()=>{
  let ready,resume;
  const waiting=new Promise(resolve=>ready=resolve), pause=new Promise(resolve=>resume=resolve);
  let delays=3;
  const {ctx,rendered}=harness({
    sets:Object.fromEntries(['arts','history','food','sports'].map(t=>['topic-es-'+t+'-3',1])),
    respond:async({placeholder})=>{if(delays-- > 0){if(!delays)ready();await pause;}return placeholder();}
  });
  const old=ctx.runFill();
  await waiting;
  ctx.fillGeneration++;ctx.curTopics.add('sports');
  await ctx.runFill();
  assert.deepEqual(new Set(topicsOf(rendered)),new Set(['arts','history','food','sports']));
  const before=rendered.length;resume();await old;
  assert.equal(rendered.length,before);
});

test('a selected topic that runs out is named once, as the reader passes its last waiting article',async()=>{
  const {ctx,queue,toasts}=harness({sets:{'topic-es-arts-3':1,'topic-es-history-3':9,'topic-es-food-3':9}});
  queue.push({id:'waiting',topic:'arts'});
  for(let draws=0;draws<6;draws++)await ctx.draw(1);
  ctx.landed();
  assert.deepEqual(toasts,[],'an Arts article is still waiting in the feed');
  // The reader passes it. The next landing says so, without waiting for a draw.
  queue.length=0;
  ctx.feedGliding=true;
  ctx.landed();
  assert.deepEqual(toasts,[],'not while an article glides in');
  ctx.feedGliding=false;
  ctx.landed();
  assert.deepEqual(toasts,['No more Arts articles right now. Showing your other topics.']);
  for(let i=0;i<3;i++){const cards=await ctx.draw(1);assert.ok(cards.length&&cards.every(a=>a.topic!=='arts'),'the other topics carry on');}
  ctx.landed();
  assert.equal(toasts.length,1,'once per feed');
  ctx.fillGeneration=2;
  const fresh=await ctx.draw(2);
  assert.ok(fresh.some(a=>a.topic==='arts'),'a new feed starts the topic again');
  assert.equal(toasts.length,1);
});

test('a run-out note waiting for its last article is dropped when the reader changes the feed',async()=>{
  for(const change of ['deselect','depth']){
    const {ctx,queue,toasts}=harness({sets:{'topic-es-arts-3':1,'topic-es-history-3':9,'topic-es-food-3':9}});
    queue.push({id:'waiting',topic:'arts'});
    for(let draws=0;draws<6;draws++)await ctx.draw(1);
    // A new feed starts (Arts deselected, or another depth with Arts kept)
    // and lands before its first draw.
    if(change==='deselect')ctx.curTopics.delete('arts');
    ctx.fillGeneration=2;queue.length=0;
    ctx.landed();
    assert.deepEqual(toasts,[],change);
  }
});

test('same-build 404 does not re-read exhausted healthy shards indefinitely',async()=>{
  const {ctx,requests}=harness({
    sets:Object.fromEntries(['arts','history','food'].map(t=>['topic-es-'+t+'-3',1])),
    respond:({key,placeholder})=>key.includes('-arts-')?404:placeholder()
  });
  const ids=[];
  for(let i=0;i<5;i++){
    const cards=await ctx.draw(1);
    assert.ok(Array.isArray(cards));
    ids.push(...cards.map(a=>a.id));
  }
  assert.equal(ids.length,200);
  assert.equal(new Set(ids).size,200);
  for(const t of ['arts','history','food'])assert.equal(shardRequests(requests).filter(r=>r.url.includes('-'+t+'-')).length,t==='arts'?2:1);
});


test('a pending single-topic read leaves its shard available after switching to mixed',async()=>{
  let ready,resume;
  const waiting=new Promise(resolve=>ready=resolve),pause=new Promise(resolve=>resume=resolve);
  let first=true;
  const {ctx,rendered}=harness({
    topics:['arts'],sets:{'topic-es-arts-3':1,'topic-es-food-3':1},
    respond:async({placeholder})=>{if(first){first=false;ready();await pause;}return placeholder();}
  });
  const old=ctx.runFill();await waiting;
  ctx.fillGeneration++;ctx.curTopics.add('food');
  await ctx.runFill();
  assert.deepEqual(new Set(topicsOf(rendered)),new Set(['arts','food']));
  const before=rendered.length;resume();await old;
  assert.equal(rendered.length,before);
});

test('5 → 3 → 5 returns the 99 unread cards before borrowing depth 4, without another read',async()=>{
  const {ctx,requests}=harness({topics:['arts'],sets:{
    'topic-es-arts-5':1,'topic-es-arts-4':3,'topic-es-arts-3':3,
  }});
  ctx.depthLevel=5;
  const first=await ctx.draw(1);
  ctx._viewedIds.add(ctx.savedKey(first[0]));
  ctx.depthLevel=3;
  await ctx.draw(++ctx.fillGeneration);
  ctx.depthLevel=5;
  const returned=await ctx.draw(++ctx.fillGeneration);
  assert.deepEqual(Array.from(returned,a=>a.id),Array.from(first.slice(1),a=>a.id));
  assert.equal(shardRequests(requests).length,2);
  await ctx.draw(ctx.fillGeneration);
  assert.match(shardRequests(requests).at(-1).url,/arts-4\//);
});

test('an actually viewed depth still borrows its nearest available neighbor',async()=>{
  const {ctx,requests}=harness({topics:['arts'],sets:{'topic-es-arts-5':1,'topic-es-arts-4':1}});
  ctx.depthLevel=5;
  for(const card of await ctx.draw(1))ctx._viewedIds.add(ctx.savedKey(card));
  await ctx.draw(++ctx.fillGeneration);
  assert.match(shardRequests(requests).at(-1).url,/arts-4\//);
  assert.equal((await ctx.draw(ctx.fillGeneration)).length,0);
  assert.equal(runInNewContext('libraryExhausted',ctx),true);
});

test('switching back to a mix resumes unread exact-depth cards with no repeats or extra reads',async()=>{
  const {ctx,requests,rendered,workers}=harness({topics:['arts','history'],sets:{
    'topic-es-arts-5':1,'topic-es-arts-4':1,'topic-es-history-5':1,'topic-es-history-4':1,
  }});
  ctx.depthLevel=5;
  await ctx.runFill();
  const seen=rendered.slice(0,2);
  for(const a of seen)ctx._viewedIds.add(ctx.savedKey(a));
  const reads=shardRequests(requests).length;
  ctx.fillGeneration++;ctx.queue.length=0;rendered.length=0;ctx.feedSeen.clear();
  await ctx.runFill();
  assert.deepEqual(topicsOf(rendered.slice(0,4)),['arts','history','arts','history']);
  const ids=[...rendered,...ctx.queue].map(a=>a.id);
  assert.equal(ids.length,198);
  assert.equal(new Set(ids).size,198);
  assert.ok(seen.every(a=>!ids.includes(a.id)));
  assert.equal(shardRequests(requests).length,reads);
  assert.equal(workers.length,0);
});

test('fresh exact shards and Start over take priority over retained cards',async()=>{
  const {ctx,requests}=harness({topics:['arts'],sets:{'topic-es-arts-3':2}});
  await ctx.draw(1);
  await ctx.draw(++ctx.fillGeneration);
  assert.equal(new Set(shardRequests(requests).map(r=>r.url)).size,2);
  runInNewContext('libraryFor().drawn.clear()',ctx);
  await ctx.draw(++ctx.fillGeneration);
  assert.equal(shardRequests(requests).length,3);
});

test('a new manifest cannot resume old cards and the retained shard list stays bounded',async()=>{
  const {ctx,requests}=harness({topics:['arts'],sets:{'topic-es-arts-3':25}});
  for(let i=0;i<25;i++)await ctx.draw(1);
  assert.equal(runInNewContext('recentWikiShards.length',ctx),24);
  const oldFetch=ctx.fetch;
  ctx.fetch=async(url,options)=>url.endsWith('/current.json')
    ?{ok:true,json:async()=>({v:1,build:'new',base:'new/',sets:{'topic-es-arts-3':1}})}
    :oldFetch(url,options);
  runInNewContext('libraryFor().loadedAt=0',ctx);
  await ctx.draw(++ctx.fillGeneration);
  assert.match(shardRequests(requests).at(-1).url,/\/new\/topic-es-arts-3\/0\.json$/);
});

test('a completed single-topic prefetch cannot starve that topic in a new mix',async()=>{
  const {ctx,rendered,workers}=harness({topics:['arts'],sets:{
    'topic-es-arts-3':1,'topic-es-history-3':4,'topic-es-food-3':4,
  }});
  await ctx.runFill();
  assert.equal(ctx.queue.length,84);
  runInNewContext('libraryExhausted=false',ctx);
  ctx.fillGeneration++;ctx.queue.length=0;rendered.length=0;ctx.feedSeen.clear();
  ctx.curTopics.add('history');ctx.curTopics.add('food');
  await ctx.runFill();
  assert.deepEqual(topicsOf(rendered.slice(0,6)),['arts','history','food','arts','history','food']);
  assert.equal(workers.length,0);
});

test('Help Wikipedia mixes the chosen help types instead of filling a draw with one type',async()=>{
  const types=['sources','images','clarify'];
  const sets=Object.fromEntries(types.map(type=>[`help-en-${type}-3`,2]));
  const {ctx,requests,rendered}=harness({lang:'en',topics:[],types,sets});
  // An interleaved draw must not be shuffled back into runs of one type.
  ctx.shuffled=xs=>[...xs].reverse();
  await ctx.runFill();
  assert.deepEqual(topicsOf(rendered.slice(0,6)),['sources','images','clarify','sources','images','clarify']);
  assert.equal(new Set(shardRequests(requests).slice(0,3).map(r=>r.url.split('/').at(-2))).size,3);
});

test('one chosen help type still reads a single shard',async()=>{
  const {ctx,requests}=harness({lang:'en',topics:[],types:['sources'],sets:{'help-en-sources-3':2}});
  assert.equal((await ctx.draw(1)).length,100);
  assert.equal(shardRequests(requests).length,1);
});

test('a slow topic cannot block the first eligible card or cause it to appear twice',async()=>{
  for(const slow of ['arts','food']){
    let resume;
    const waiting=new Promise(resolve=>resume=resolve);
    const {ctx,rendered,queue}=harness({respond:async({key,placeholder})=>{
      if(key.includes('-'+slow+'-'))await waiting;
      const cards=placeholder();
      cards[0].mature=true;
      return cards;
    }});
    const filling=ctx.runFill();
    await new Promise(resolve=>setImmediate(resolve));
    const opening=rendered[0];
    resume();await filling;
    assert.ok(opening,'show a ready card before the last shard answers');
    assert.ok(!opening.mature);
    assert.equal(rendered[0],opening);
    assert.equal([...rendered,...queue].filter(a=>a.id===opening.id).length,1);
    assert.deepEqual(new Set(topicsOf(rendered.slice(0,3))),new Set(['arts','food','history']));
  }
});

test('drained topic pools fall back to the Worker if every next shard fails',async()=>{
  let outage=false;
  const {ctx,requests,workers,queue}=harness({respond:({placeholder})=>outage?503:placeholder()});
  await ctx.runFill();
  queue.length=0;
  outage=true;
  let nextId=10000;
  ctx.fetchWorkerBatch=async()=>{
    workers.push(1);
    return ['arts','history','food'].map(topic=>({id:'w'+nextId++,src:'wiki',topic,viaWorker:true}));
  };
  const before=shardRequests(requests).length;
  await ctx.runFill();
  assert.equal(shardRequests(requests).length-before,3,'one attempt per topic');
  assert.ok(workers.length);
  assert.ok(queue.some(a=>a.viaWorker),'serve the Worker after the last buffered cards');
  queue.length=0;
  await ctx.runFill();
  assert.equal(shardRequests(requests).length-before,3,'pause the failing library for later refills');
});

test('empty and filtered shards leave the next healthy draw available without a pause',async()=>{
  for(const kind of ['empty','filtered']){
    const {ctx,requests,rendered,workers}=harness({respond:({url,placeholder})=>{
      if(!url.endsWith('/0.json'))return placeholder();
      return kind==='empty'?[]:placeholder().map(card=>({...card,mature:true}));
    }});
    await ctx.runFill();
    assert.ok(shardRequests(requests).some(r=>r.url.endsWith('/1.json')));
    assert.equal(workers.length,0);
    assert.equal(rendered.length,16);
    assert.ok(rendered.every(a=>!a.mature));
  }
});

test('a failed group in a wide mix does not hide buffered cards from the other topics',async()=>{
  const topics=['arts','history','food','science','people','sports'];
  for(const failure of [503,404]){
    let outage=false;
    const {ctx,workers,queue}=harness({topics,respond:({key,placeholder})=>{
      if(!topics.slice(0,3).includes(key.split('-')[2]))return placeholder();
      return outage?failure:placeholder().slice(0,2);
    }});
    await ctx.runFill();
    queue.length=0;
    outage=true;
    await ctx.runFill();
    assert.deepEqual(new Set(topicsOf(queue)),new Set(topics.slice(3)));
    assert.equal(workers.length,0);
  }
});

test('a wide mix checks undrawn groups before pausing, with no repeated failed rotation',async()=>{
  const all=['arts','history','food','science','people','sports','geo','tech','space','music','biology','architecture'];
  for(const failure of [503,404]){
    for(const width of [4,5,6,12]){
      const topics=all.slice(0,width);
      for(const healthy of [null,topics.at(-1)]){
        const {ctx,workers,requests,rendered}=harness({topics,respond:({key,placeholder})=>
          key.split('-')[2]===healthy?placeholder():failure});
        await ctx.runFill();
        if(healthy){
          assert.ok(rendered.length>0);
          assert.deepEqual(new Set(topicsOf(rendered)),new Set([healthy]));
          assert.equal(workers.length,0);
        }else{
          assert.ok(workers.length);
          await ctx.runFill();
          assert.equal(shardRequests(requests).length,width*(failure===404?2:1));
        }
      }
    }
  }
});

test('an exhausted topic or Help selection with no readable cards still tries the Worker',async()=>{
  for(const topics of [['arts'],['arts','history','food','science'],[]]){
    for(const empty of [false,true]){
      const types=topics.length===1?[]:['sources','images'];
      const families=topics.length?topics.flatMap(topic=>types.length
        ?types.map(t=>'topic-en-'+topic+'-help-'+t+'-3'):['topic-en-'+topic+'-3'])
        :types.map(t=>'help-en-'+t+'-3');
      const sets=Object.fromEntries(families.map(key=>[key,1]));
      const {ctx,workers,rendered}=harness({lang:'en',topics,types,sets,respond:({key,placeholder})=>{
        if(topics.length>1&&!key.includes('-science-'))return 404;
        return empty?[]:placeholder().slice(0,2).map(a=>({...a,mature:1}));
      }});
      ctx.fetchWorkerBatch=async()=>{
        workers.push(1);
        return [{id:'w'+(10000+workers.length),src:'wiki',topic:topics[0],help:true,viaWorker:true}];
      };
      for(let i=0;i<3&&!rendered.length;i++)await ctx.runFill();
      assert.ok(workers.length);
      assert.ok(rendered.length&&rendered.every(a=>a.viaWorker));
      assert.equal(runInNewContext('libraryExhausted',ctx),false);
    }
  }
});

test('a missing shard cannot discard another topic when refreshing or refetching fails',async()=>{
  for(const failure of [404,503,null]){
    let healthyReads=0,misses=0;
    const topics=['arts','food'],sets={'topic-en-arts-help-sources-3':1,'topic-en-food-help-sources-3':1};
    const {ctx,queue,rendered,workers}=harness({lang:'en',topics,types:['sources'],sets,respond:({key,placeholder})=>{
      if(key.includes('-arts-')){misses++;return 404;}
      return ++healthyReads===1?placeholder():503;
    }});
    const fetch=ctx.fetch;
    ctx.fetch=(url,options)=>failure&&options.cache==='reload'?{ok:false,status:failure}:fetch(url,options);
    await ctx.runFill();
    const cards=[...rendered,...queue];
    assert.equal(new Set(cards.map(a=>a.id)).size,100);
    assert.equal(cards.length,100);
    assert.ok(cards.every(a=>a.topic==='food'));
    assert.equal(healthyReads,1);
    assert.equal(misses,2);
    assert.equal(workers.length,0);
  }
});

test('a new manifest replaces earlier sibling results in a mixed draw',async()=>{
  const {ctx}=harness({respond:({url,key,placeholder})=>{
    if(!url.includes('/new/')&&key.includes('-arts-'))return 404;
    return placeholder().map(a=>({...a,fresh:url.includes('/new/')}));
  }});
  const fetch=ctx.fetch;
  ctx.fetch=(url,options)=>options.cache==='reload'
    ?{ok:true,json:async()=>({v:1,build:'new',base:'new/',sets:{'topic-es-arts-3':1,'topic-es-history-3':1,'topic-es-food-3':1}})}
    :fetch(url,options);
  const cards=await ctx.draw(1);
  assert.deepEqual(new Set(topicsOf(cards)),ctx.curTopics);
  assert.ok(cards.every(a=>a.fresh));
});

test('a delayed retry cannot consume successful siblings after the feed changes',async()=>{
  let start,resume,misses=0;
  const pending=new Promise(resolve=>start=resolve),pause=new Promise(resolve=>resume=resolve);
  const {ctx}=harness({respond:async({key,placeholder})=>{
    if(key.includes('-arts-')){
      if(!misses++)return 404;
      start();await pause;
    }
    return placeholder();
  }});
  const old=ctx.draw(1);await pending;
  ctx.fillGeneration++;ctx.curTopics=new Set(['history']);
  resume();
  assert.equal((await old).length,0);
  assert.equal(runInNewContext('libraryFor().drawn.size',ctx),0);
  assert.equal((await ctx.draw(ctx.fillGeneration)).length,100);
});

test('an unreachable refresh leaves later groups of a wide selection available',async()=>{
  const topics=['arts','food','science','history','music','tech'];
  const {ctx,rendered}=harness({topics,respond:({key,placeholder})=>{
    if(key.includes('-arts-'))return 404;
    return key.includes('-tech-')?placeholder():503;
  }});
  const fetch=ctx.fetch;let loaded=false;
  ctx.fetch=(url,options)=>{
    if(url.endsWith('current.json')){
      if(loaded)return {ok:false,status:503};
      loaded=true;
    }
    return fetch(url,options);
  };
  await ctx.runFill();
  assert.ok(rendered.length>0);
  assert.ok(rendered.every(a=>a.topic==='tech'));
});

const shardOf=(key,url,count=100)=>{
  const shard=Number(url.match(/(\d+)\.json$/)[1]),base=10000*Number(key.at(-1))+shard*1000;
  return Array.from({length:count},(_,i)=>({id:'w'+(base+i+1),src:'wiki',topic:key.split('-')[2]}));
};
const numbered=({key,url})=>shardOf(key,url);

test('articles read on an earlier visit wait behind the unread ones of a small set',async()=>{
  const stored={},sets={'wiki-en-1':2,'wiki-en-2':2};
  const visit=()=>{const h=harness({lang:'en',topics:[],sets,stored,respond:numbered});h.ctx.depthLevel=1;return h;};
  const first=visit();
  await first.ctx.runFill();
  const read=[...first.rendered,...first.queue].slice(0,70).map(a=>a.id);
  first.ctx.rememberRead(read);
  const second=visit();
  await second.ctx.runFill();
  const offered=[...second.rendered,...second.queue].map(a=>a.id);
  assert.equal(offered.length,130,'both files, without the 70 read articles');
  assert.ok(!offered.some(id=>read.includes(id)));
  // Once the rest is used up, this depth starts again before another is borrowed.
  second.queue.length=0;
  await second.ctx.runFill();
  const later=second.queue.map(a=>a.id);
  assert.deepEqual(new Set(later.slice(0,70)),new Set(read));
  assert.ok(later.slice(70).every(id=>Number(id.slice(1))>=20000));
});

test('a set that has been read completely opens on its first file',async()=>{
  const stored={},sets={'wiki-en-1':8,'wiki-en-2':2},h=harness({lang:'en',topics:[],sets,stored,respond:numbered});
  h.ctx.depthLevel=1;
  h.ctx.rememberRead(Array.from({length:8},(_,shard)=>Array.from({length:100},(_,i)=>'w'+(10000+shard*1000+i+1))).flat());
  await h.ctx.runFill();
  assert.equal(h.rendered.length,16);
  assert.ok([...h.rendered,...h.queue].every(a=>Number(a.id.slice(1))<20000),'articles of the chosen depth');
  assert.ok(shardRequests(h.requests).length<=2);
});

test('the last unread articles of a large set cost at most five files per refill',async()=>{
  const sets={'wiki-en-2':82},h=harness({lang:'en',topics:[],sets,respond:numbered});
  h.ctx.depthLevel=2;
  const unread=new Set();
  h.ctx.rememberRead(Array.from({length:82},(_,shard)=>Array.from({length:100},(_,i)=>{const id='w'+(20000+shard*1000+i+1);if(i<2){unread.add(id);return 'w1';}return id;})).flat());
  await h.ctx.runFill();
  const offered=[...h.rendered,...h.queue].map(a=>a.id);
  assert.equal(shardRequests(h.requests).length,5);
  assert.ok(offered.length>=60,'topped up with read articles');
  assert.ok(offered.slice(0,8).every(id=>unread.has(id)),'unread ones first');
});

test('a mix of topics prefers unread articles and opens even when every topic has been read',async()=>{
  const topics=['arts','history'],sets={'topic-en-arts-3':2,'topic-en-history-3':2};
  const cards=({key,url})=>shardOf(key,url).map(a=>({...a,id:a.id+(a.topic==='arts'?'1':'2')}));
  const all=topics.flatMap((_,t)=>[0,1].flatMap(shard=>Array.from({length:100},(_,i)=>'w'+(30000+shard*1000+i+1)+(t+1))));
  const some=harness({lang:'en',topics,sets,respond:cards}),read=all.filter((_,i)=>i%4);
  some.ctx.rememberRead(read);
  await some.ctx.runFill();
  const offered=[...some.rendered,...some.queue],unread=offered.filter(a=>!read.includes(a.id)).length;
  assert.equal(unread,100,'every unread article of both topics');
  assert.ok(offered.slice(0,unread).every(a=>!read.includes(a.id)));
  assert.equal(new Set(topicsOf(offered.slice(0,4))).size,2);
  const none=harness({lang:'en',topics,sets,respond:cards});
  none.ctx.rememberRead(all);
  await none.ctx.runFill();
  assert.equal(none.rendered.length,16);
  assert.equal(new Set(topicsOf(none.rendered)).size,2);
});

test('the record of read articles is shared by tabs, bounded, and survives damage',()=>{
  const stored={},a=harness({lang:'en',stored}).ctx,b=harness({lang:'en',stored}).ctx;
  const read=(h,key)=>h.wasRead({id:key});
  assert.equal(read(a,'w1'),false);assert.equal(read(b,'w1'),false);
  a.rememberRead(['w1']);b.rememberRead(['w2']);a.rememberRead(['w3']);
  const fresh=harness({lang:'en',stored}).ctx;
  for(const key of ['w1','w2','w3'])assert.ok(read(fresh,key),key+' from either tab');
  // Ten thousand articles take the same space as one, and the newest 5,000 always stay.
  const size=stored.ws_read.length;
  for(let i=0;i<10000;i+=100)fresh.rememberRead(Array.from({length:100},(_,j)=>'w'+(1000+i+j)));
  assert.ok(stored.ws_read.length<size+10&&size<23000);
  assert.ok(Array.from({length:5000},(_,i)=>'w'+(6000+i)).every(key=>read(fresh,key)));
  const wrong=Array.from({length:20000},(_,i)=>'w'+(50000000+i)).filter(key=>read(fresh,key)).length;
  assert.ok(wrong<200,wrong+' of 20,000 unread articles count as read');
  for(const raw of ['{','{"now":"AA","old":""}','null','7']){
    stored.ws_read=raw;
    const damaged=harness({lang:'en',stored}).ctx;
    assert.equal(read(damaged,'w6000'),false);
    damaged.rememberRead(['w5']);assert.ok(read(damaged,'w5'));
  }
});

test('without a record, the articles in History count as read',()=>{
  const {ctx}=harness({lang:'en'});
  ctx.history.push({id:'w7'});
  assert.equal(ctx.wasRead({id:'w7'}),true);assert.equal(ctx.wasRead({id:'w8'}),false);
});
