import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{renderUnfurl,retryDelay} from '../worker/index.js';

const allow={limit:async()=>({success:true})};
const env={REQUEST_LIMIT:allow,WORK_LIMIT:allow,RENDER_LIMIT:allow,ASSETS:{fetch:async()=>new Response('<html><body>WikiScroll app</body></html>',{headers:{'Content-Type':'text/html'}})}};
const ctx={waitUntil:()=>{}};
let moduleId=0;
const freshWorker=async()=> (await import(`../worker/index.js?case=${moduleId++}`)).default;
const page=(id,extra={})=>({ns:0,pageid:id,title:'Article '+id,extract:'A readable introduction with enough substance to make an interesting discovery card. '.repeat(2),thumbnail:{source:'https://upload.wikimedia.org/test.png'},pageviews:{a:20,b:20},...extra});
const data=pages=>Response.json({query:{pages:Object.fromEntries(pages.map(p=>[p.pageid,p]))}});
const request=query=>new Request('https://wikiscroll.com/api/articles?'+query);
function background(){const tasks=[];return {waitUntil:p=>tasks.push(p),done:()=>Promise.all(tasks)};}
function edgeCache(){const entries=new Map();return {entries,async match(key){return entries.get(key.url)?.clone();},async put(key,response){entries.set(key.url,response.clone());}};}
async function mocked(fetcher,run,cache){
  const originalFetch=globalThis.fetch,originalCaches=globalThis.caches;
  globalThis.fetch=fetcher;globalThis.caches=cache?{default:cache}:undefined;
  const jobs=background();
  try{return await run(await freshWorker(),jobs);}finally{await jobs.done();globalThis.fetch=originalFetch;globalThis.caches=originalCaches;}
}

test('human deep links receive the app, not crawler HTML',async()=>{
  const response=await worker.fetch(new Request('https://wikiscroll.com/?a=w123',{headers:{'User-Agent':'Mozilla/5.0'}}),env,ctx);
  assert.match(await response.text(),/WikiScroll app/);
  assert.equal(response.headers.get('Vary'),'Accept, User-Agent');
});
test('a page from another release gets this release’s stylesheet, and no answer for a missing file may be kept',async()=>{
  // As on Cloudflare: _headers gives everything under /_astro/ its long lifetime, a missing file too.
  const lifetime='public, max-age=31536000, immutable';
  let page='<link rel="stylesheet" href="/_astro/reader.own.css">';
  const ASSETS={fetch:async request=>{
    const {pathname}=new URL(request.url),file={'/':[page,'text/html'],'/_astro/reader.own.css':['.card{}','text/css']}[pathname];
    const headers=pathname.startsWith('/_astro/')?{'Cache-Control':lifetime}:{};
    return file?new Response(request.method==='HEAD'?null:file[0],{headers:{...headers,'Content-Type':file[1]}}):new Response(null,{status:404,headers});
  }};
  const get=(path,method='GET')=>worker.fetch(new Request('https://wikiscroll.com'+path,{method}),{...env,ASSETS},ctx);
  for(const method of ['GET','HEAD']){
    const other=await get('/_astro/reader.other.css',method);
    assert.equal(other.status,200);assert.equal(other.headers.get('Content-Type'),'text/css');assert.equal(other.headers.get('Cache-Control'),'no-store');
    assert.equal(await other.text(),method==='GET'?'.card{}':'');
  }
  const script=await get('/_astro/chunk.other.js');
  assert.equal(script.status,404);assert.equal(script.headers.get('Cache-Control'),'no-store','only a stylesheet can stand in for another one');
  assert.equal((await get('/_astro/reader.own.css')).headers.get('Cache-Control'),lifetime,'its own file keeps the long lifetime');
  assert.equal((await get('/missing.css')).status,404,'other missing files stay missing');
  page='<title>No stylesheet here</title>';
  const none=await get('/_astro/reader.other.css');
  assert.equal(none.status,404);assert.equal(none.headers.get('Cache-Control'),'no-store');
});
test('reject invalid article query parameters before upstream access',async()=>{
  for(const query of ['lang=evil.test','mode=bad','n=NaN','n=-1','n=200','n=1.5','batch=-1','batch=64','batch=1.5','depth=0','depth=6','draw=','draw=short','draw='+ 'z'.repeat(32),'draw='+ 'a'.repeat(33)]){
    const response=await worker.fetch(request(query),env,ctx);
    assert.equal(response.status,400,query);
  }
});

test('opening draws bypass a shared completed batch, sample independently and reuse only their own retries',async()=>{
 const cache=edgeCache(),key=new Request('https://wikiscroll.com/api/articles?version=8&mode=wiki&lang=en&depth=3&batch=8');
 await cache.put(key,Response.json({articles:[{id:'w999'}],cached_at:new Date().toISOString()}));
 let count=0;
 await mocked(async url=>new URL(url).searchParams.has('generator')?data([page(++count)]):data([]),async(api,jobs)=>{
  const a=await api.fetch(request('batch=8&draw='+'a'.repeat(32)),env,jobs),first=await a.json();await jobs.done();
  assert.equal(a.headers.get('X-Cache'),'FRESH');assert.ok(first.articles.length);assert.ok(first.articles.every(x=>x.id!=='w999'));assert.equal(count,2);
  const b=await api.fetch(request('batch=8&draw='+'b'.repeat(32)),env,jobs),second=await b.json();await jobs.done();
  assert.equal(b.headers.get('X-Cache'),'FRESH');assert.equal(count,4);assert.ok(second.articles.every(x=>!first.articles.some(y=>y.id===x.id)));
  const retry=await api.fetch(request('batch=8&draw='+'a'.repeat(32)),env,jobs);assert.equal(retry.headers.get('X-Cache'),'REPLAY');assert.equal(count,4);
  assert.ok((await retry.json()).articles.every(x=>['w1','w2'].includes(x.id)));
  const refill=await api.fetch(request('batch=8'),env,jobs);assert.equal(refill.headers.get('X-Cache'),'HIT');assert.equal((await refill.json()).articles[0].id,'w999');assert.equal(count,4);assert.equal(cache.entries.size,1);
 },cache);
});
test('API errors remain JSON and mutations are rejected',async()=>{
  assert.equal((await worker.fetch(new Request('https://wikiscroll.com/api/unknown'),env,ctx)).status,404);
  assert.equal((await worker.fetch(new Request('https://wikiscroll.com/api/articles',{method:'POST'}),env,ctx)).status,405);
});
test('unfurl escapes article text and request URL',()=>{
  const html=renderUnfurl({title:'<script>alert(1)</script>',body:'"<img onerror=x>',img:'https://example.test/" onload="evil'},'https://wikiscroll.com/?a=w1&lang=en','en');
  assert.ok(!html.includes('<script>'));
  assert.match(html,/&lt;script&gt;/);
  assert.match(html,/&amp;lang=en/);
});
test('link previews finish a sentence or mark a shortened excerpt',()=>{
  const fuji='Mount Fuji (富士山・富士の山, Fujisan, Fuji no Yama) is an active stratovolcano located on the Japanese island of Honshu, with a summit elevation of 3,776.24 m (12,389 ft 3 in).';
  const render=body=>renderUnfurl({title:'Mount Fuji',body},'https://wikiscroll.com/?a=w46496','en');
  const html=render(fuji+' It is the highest mountain in Japan, the second-highest volcano on any Asian island.');
  for(const name of ['description','og:description','twitter:description'])assert.ok(html.includes(name+'" content="'+fuji+'"'));
  const ja='嵐山は桜や紅葉の名所である。'.repeat(6);
  assert.ok(render(ja+'山'.repeat(150)).includes('og:description" content="'+ja+'"'));
  assert.ok(render('volcano '.repeat(30)).includes('og:description" content="'+'volcano '.repeat(24).trimEnd()+'…"'));
  assert.ok(render('山'.repeat(198)+'🗻'.repeat(4)).includes('og:description" content="'+'山'.repeat(198)+'🗻…"'));
  assert.ok(render('One intact sentence.').includes('og:description" content="One intact sentence."'));
});
test('Retry-After seconds and HTTP dates are honored',()=>{
  assert.equal(retryDelay('180',0),180000);
  assert.equal(retryDelay('Thu, 01 Jan 1970 00:03:00 GMT',0),180000);
  assert.equal(retryDelay(null,0),30000);
});
test('cold supply makes two concurrent calls and deduplicates candidates',async()=>{
  let count=0,active=0,peak=0;
  await mocked(async url=>{
    if(!new URL(url).searchParams.has('generator'))return data([]); // pageview completion
    count++;active++;peak=Math.max(peak,active);
    assert.equal(new URL(url).searchParams.get('grnlimit'),'50');
    await new Promise(r=>setTimeout(r,2));active--;
    return data([page(1),page(-1),page(2,{extract:'tiny'}),page(3,{thumbnail:null})]);
  },async(api,jobs)=>{
    const response=await api.fetch(request('n=40'),env,jobs);
    assert.equal(response.status,200);
    assert.deepEqual((await response.json()).articles.map(a=>a.id),['w1']);
    await jobs.done();assert.equal(count,2);assert.equal(peak,2);
  });
});
test('first good batch is delivered without waiting for its slow sibling',async()=>{
  let count=0,finish;
  const slow=new Promise(resolve=>{finish=resolve;});
  const cache=edgeCache();
  await mocked(async url=>!new URL(url).searchParams.has('generator')?data([]):++count===1?data([page(1)]):slow,async(api,jobs)=>{
    try{
      const response=await api.fetch(request('n=20'),env,jobs);
      assert.deepEqual((await response.json()).articles.map(a=>a.id),['w1']);
    }finally{finish(data([page(2)]));}
    await jobs.done();
    const cached=await api.fetch(request('n=20'),env,jobs);
    assert.equal(cached.headers.get('X-Cache'),'HIT');
    assert.deepEqual(new Set((await cached.json()).articles.map(a=>a.id)),new Set(['w1','w2']));
    assert.equal(count,2);
  },cache);
});
test('overlapping requests share in-flight work; batch and depth have distinct cache entries',async()=>{
  let count=0;const cache=edgeCache();
  await mocked(async url=>{if(!new URL(url).searchParams.has('generator'))return data([]);const id=++count;await new Promise(r=>setTimeout(r,2));return data([page(id)]);},async(api,jobs)=>{
    const pair=await Promise.all([api.fetch(request('batch=3&depth=3&n=20'),env,jobs),api.fetch(request('batch=3&depth=3&n=40'),env,jobs)]);
    assert.ok(pair.every(r=>r.status===200));await jobs.done();assert.equal(count,2);
    await api.fetch(request('batch=3&depth=3&n=1'),env,jobs);assert.equal(count,2);
    await api.fetch(request('batch=4&depth=3'),env,jobs);await jobs.done();
    await api.fetch(request('batch=3&depth=4'),env,jobs);await jobs.done();
    assert.equal(count,6);assert.equal(cache.entries.size,3);
  },cache);
});
for(const [scope,path,otherPath] of [
  ['feed','articles?batch=54','articles?batch=55'],
  ['topics','topics?topic=space&batch=54','topics?topic=space&batch=55'],
  ['travel','travel?style=culture','travel?style=nature'],
])test(scope+' readers share a pending work permit per page and can retry a denial',async()=>{
  let permits=0,upstream=0,refilled=false,release;
  const gate=new Promise(resolve=>release=resolve);
  const WORK_LIMIT={async limit({key}){
    if(key!=='wikiscroll:'+scope)return {success:true};
    const success=++permits===1||refilled;
    await gate;
    return {success};
  }};
  const cache=edgeCache(),kyoto=page(7,{title:'Kyoto'});
  await mocked(async url=>{
    upstream++;
    if(new URL(url).searchParams.has('cmtitle'))return Response.json({query:{categorymembers:[kyoto]}});
    return data([kyoto]);
  },async(api,jobs)=>{
    const ask=(page,REQUEST_LIMIT=allow)=>api.fetch(new Request('https://wikiscroll.com/api/'+page),{WORK_LIMIT,REQUEST_LIMIT},jobs);
    const readers=[ask(path),ask(path),ask(scope==='feed'?path+'&resume=1':path)];
    await settle();
    const blocked=ask(path,{limit:async()=>({success:false})});
    const other=[ask(otherPath),ask(otherPath)];
    await settle();release();
    const responses=await Promise.all(readers);
    assert.deepEqual(responses.map(r=>r.status),[200,200,200]);
    for(const response of responses)assert.equal((await response.json()).articles[0].title,'Kyoto');
    assert.equal((await blocked).status,429,'the per-reader limit still runs before joining');
    for(const response of await Promise.all(other)){
      assert.equal(response.status,429);assert.equal(response.headers.get('Retry-After'),'60');
      assert.equal(response.headers.get('Cache-Control'),'no-store');
    }
    await jobs.done();
    assert.equal(permits,2);assert.equal(cache.entries.size,1);
    if(scope==='travel')assert.equal(upstream,1);
    assert.equal((await ask(path)).headers.get('X-Cache'),'HIT');
    refilled=true;
    assert.equal((await ask(otherPath)).status,200,'retry after denial starts a new job');
    assert.equal(permits,3);
  },cache);
});
for(const [scope,path,key] of [
  ['feed','articles?batch=56','articles?version=8&mode=wiki&lang=en&depth=3&batch=56'],
  ['topics','topics?topic=space&batch=56','topics?v=9&topic=space&lang=en&depth=3&batch=56'],
])test(scope+' shares a denied refresh without blocking stale cards',async()=>{
  let permits=0,upstream=0;
  const cache=edgeCache(),base='https://wikiscroll.com/api/';
  await cache.put(new Request(base+key),Response.json({articles:[{id:'w90'}],cached_at:new Date(Date.now()-180000).toISOString()}));
  const WORK_LIMIT={async limit(){permits++;await settle();return {success:false};}};
  await mocked(async()=>{upstream++;return data([]);},async(api,jobs)=>{
    const ask=()=>api.fetch(new Request(base+path),{...env,WORK_LIMIT},jobs);
    for(const response of await Promise.all([ask(),ask(),ask()])){
      assert.equal(response.headers.get('X-Cache'),'STALE');
      assert.equal((await response.json()).articles[0].id,'w90');
    }
    await jobs.done();
    assert.equal(permits,1);assert.equal(upstream,0);
  },cache);
});
test('stale edge supply is returned while a refresh runs in the background',async()=>{
  const cache=edgeCache();const key=new Request('https://wikiscroll.com/api/articles?version=8&mode=wiki&lang=en&depth=3&batch=8');
  await cache.put(key,Response.json({articles:[{id:'w9',title:'Previously cached'}],cached_at:new Date(Date.now()-120000).toISOString()}));
  let finish;const slow=new Promise(resolve=>{finish=resolve;});
  await mocked(async()=>slow,async(api,jobs)=>{
    try{
      const response=await api.fetch(request('batch=8'),env,jobs);
      assert.equal(response.headers.get('X-Cache'),'STALE');
      const result=await response.json();assert.equal(result.stale,true);assert.equal(result.articles[0].id,'w9');
    }finally{finish(data([page(10)]));}
    await jobs.done();
    const refreshed=await api.fetch(request('batch=8'),env,jobs);
    assert.equal(refreshed.headers.get('X-Cache'),'HIT');assert.equal((await refreshed.json()).articles[0].id,'w10');
  },cache);
});
test('edge cache failures do not block usable upstream articles',async()=>{
  const broken={async match(){throw Error('unavailable');},async put(){throw Error('unavailable');}};
  await mocked(async()=>data([page(1)]),async(api,jobs)=>{
    const response=await api.fetch(request(''),env,jobs);assert.equal(response.status,200);
    await jobs.done();
  },broken);
});
test('Balanced rejects unrelated distant readership instead of filling with arbitrary cards',async()=>{
  await mocked(async()=>data([page(1,{pageviews:{a:1,b:1}}),page(2,{pageviews:{a:50,b:30}})]),async(api,jobs)=>{
    const response=await api.fetch(request('depth=3'),env,jobs);
    assert.deepEqual((await response.json()).articles.map(a=>a.id),['w2']);
  });
});
test('depth selects distinct balanced, niche and obscure pools instead of sorting the same articles',async()=>{
  const candidates=[
    ...Array.from({length:6},(_,i)=>page(i+1,{pageviews:{a:50,b:50}})),
    ...Array.from({length:6},(_,i)=>page(i+11,{pageviews:{a:5,b:5}})),
    ...Array.from({length:6},(_,i)=>page(i+21,{pageviews:{a:1,b:1}})),
  ];
  await mocked(async url=>{
    assert.ok(new URL(url).searchParams.get('prop').split('|').includes('pageviews'));
    return data(candidates);
  },async(api,jobs)=>{
    for(const [depth,start] of [[3,1],[4,11],[5,21]]){
      const response=await api.fetch(request('n=40&depth='+depth),env,jobs);
      const ids=(await response.json()).articles.map(a=>a.id);
      assert.deepEqual(new Set(ids),new Set(Array.from({length:6},(_,i)=>'w'+(start+i))),`depth ${depth}`);
      await jobs.done();
    }
  });
});
test('Obscure refuses unknown readership and out-of-band cards even in a sparse response',async()=>{
  const candidates=[page(1,{pageviews:{a:0,b:2}}),page(2,{pageviews:{a:3}}),page(3,{pageviews:{a:4}}),page(4,{pageviews:{a:5}}),
    page(5,{pageviews:{a:1000}}),page(6,{pageviews:{a:null,b:null}}),page(7,{pageviews:undefined}),page(8,{pageviews:{a:-1}})];
  await mocked(async()=>data(candidates),async(api,jobs)=>{
    const response=await api.fetch(request('n=40&depth=5'),env,jobs);
    const ids=(await response.json()).articles.map(a=>a.id);
    assert.equal(ids[0],'w1');assert.deepEqual(new Set(ids),new Set(['w1']));
  });
});
test('depth shuffles eligible candidates and caps both the partial and completed cache at twenty',async()=>{
  const candidates=Array.from({length:40},(_,i)=>page(i+1,{pageviews:{a:20}}));
  const originalRandom=Math.random,cache=edgeCache();let count=0;
  Math.random=()=>0;
  try{
    await mocked(async()=>data(candidates.slice((count++%2)*20,(count%2?20:40))),async(api,jobs)=>{
      const response=await api.fetch(request('n=40&depth=3'),env,jobs);
      const partial=(await response.json()).articles.map(a=>a.id);
      assert.equal(partial.length,20);assert.notDeepEqual(partial,Array.from({length:20},(_,i)=>'w'+(i+1)));
      await jobs.done();
      const cached=await api.fetch(request('n=40&depth=3'),env,jobs);
      assert.equal(cached.headers.get('X-Cache'),'HIT');
      assert.equal((await cached.json()).articles.length,20);
    },cache);
  }finally{Math.random=originalRandom;}
});
test('a rate limit pauses only the affected source host',async()=>{
  const seen=[];
  await mocked(async url=>{
    const host=new URL(url).hostname;seen.push(host);
    return host==='en.wikipedia.org'?new Response('',{status:429,headers:{'Retry-After':'30'}}):data([page(1)]);
  },async(api,jobs)=>{
    const first=await api.fetch(request('mode=wiki'),env,jobs);assert.equal(first.status,503);assert.ok(Number(first.headers.get('Retry-After'))>=29);
    const firstCount=seen.length;
    const second=await api.fetch(request('mode=wiki&batch=1'),env,jobs);assert.equal(second.status,503);assert.equal(seen.length,firstCount);
    const voyage=await api.fetch(request('mode=how'),env,jobs);assert.equal(voyage.status,200);
    assert.equal((await voyage.json()).articles[0].id,'v1');
  });
});
test('one six-second deadline bounds both upstream calls, including ignored aborts',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const signals=[];
  await mocked(async(url,options)=>{signals.push(options.signal);return new Promise(()=>{});},async(api,jobs)=>{
    const pending=api.fetch(request(''),env,jobs);
    await new Promise(setImmediate);
    assert.equal(signals.length,2);
    t.mock.timers.tick(6000);
    const response=await pending;assert.equal(response.status,503);
    assert.ok(signals.every(signal=>signal.aborted));
  });
});
test('bot deep links get article-specific metadata',async()=>{
  let upstreamURL='';
  await mocked(async url=>{upstreamURL=String(url);return data([page(123,{title:'Atlas',extract:'A collection of maps.'})]);},async(api,jobs)=>{
    const response=await api.fetch(new Request('https://wikiscroll.com/?a=w123&lang=fr',{headers:{'User-Agent':'Twitterbot'}}),env,jobs);
    assert.match(await response.text(),/Atlas \| WikiScroll/);
    assert.match(upstreamURL,/fr.wikipedia.org/);assert.equal(response.headers.get('Cache-Control'),'private, no-store');
  });
});
test('shared guides can reuse only a verified photo for that edition and page without new upstream requests',async()=>{
  const original=globalThis.HTMLRewriter,cache=edgeCache();
  const file='Kyoto-Arashiyama-Nonomiya-banner.jpg';
  const image='https://thumb.wikimedia.org/wikipedia/commons/thumb/7/71/'+file+'/960px-'+file;
  let requests=0,attr;
  globalThis.HTMLRewriter=class {
    on(selector,handler){assert.equal(selector,'head');this.handler=handler;return this;}
    transform(response){this.handler.element({setAttribute(name,value){attr=[name,value];}});return response;}
  };
  try{
    await mocked(async url=>{
      requests++;
      if(new URL(url).hostname==='commons.wikimedia.org')return data([page(99,{title:'File:'+file,imageinfo:[{thumburl:image,width:2100,height:300}]})]);
      return data([page(3977,{title:'嵐山',thumbnail:undefined,images:[{ns:6,title:'ファイル:'+file}]})]);
    },async(api,jobs)=>{
      const path='https://wikiscroll.com/?a=v3977&lang=ja';
      const validators={'If-None-Match':'"home"','If-Modified-Since':'Sat, 12 Dec 2026 10:00:00 GMT'};
      const assets={...env,ASSETS:{fetch:async req=>
        req.headers.has('If-None-Match')||req.headers.has('If-Modified-Since')?new Response(null,{status:304}):
        new Response('<head></head>',{headers:{'Content-Type':'text/html',ETag:'"home"','Last-Modified':validators['If-Modified-Since']}})}};
      const open=(url,headers={})=>api.fetch(new Request(url,{headers}),assets,jobs);
      for(const query of ['?a=v3977&lang=','?a=v3977&lang=ko','?a=w46496&lang='])await open('https://wikiscroll.com/'+query,{'User-Agent':'iMessageBot'});
      assert.equal((await open(path,validators)).status,304,'an ordinary shell may still revalidate');
      await open(path+'&img='+image);
      assert.equal(attr,undefined);assert.equal(requests,0,'a cold visit never requests a preview');
      const preview=await api.fetch(new Request(path,{headers:{'User-Agent':'iMessageBot'}}),env,jobs);
      assert.ok((await preview.text()).includes(image));await jobs.done();
      const calls=requests;
      for(const other of [path.replace('ja','en'),path.replace('3977','3978'),path.replace('v3977','w3977')])await open(other);
      assert.equal(attr,undefined);
      const response=await open(path,validators);
      assert.equal(response.status,200);assert.equal(response.headers.has('ETag'),false);assert.equal(response.headers.has('Last-Modified'),false);
      assert.deepEqual(attr,['data-guide-photo-ja-v3977',image]);
      assert.equal(response.headers.get('Cache-Control'),'private, no-store');
      attr=undefined;
      assert.equal((await open('https://wikiscroll.com/',validators)).status,304);
      for(const [key,value] of cache.entries)cache.entries.set(key,Response.json({...await value.clone().json(),img:'https://thumb.wikimedia.org.evil.test/image.jpg'}));
      assert.equal((await open(path)).headers.get('Cache-Control'),'no-cache');
      assert.equal(attr,undefined);assert.equal(requests,calls);
    },cache);
  }finally{globalThis.HTMLRewriter=original;}
});

test('travel filters are relayed to Wikivoyage and preserve pagination without requiring photos',async()=>{
 let upstreamURL;
 await mocked(async url=>{if(new URL(url).searchParams.has('generator'))upstreamURL=new URL(url);return Response.json({query:{pages:{7:page(7,{thumbnail:undefined,title:'Kyoto',extract:'Kyoto is a city in Japan, famous for its temples, gardens and old wooden streets.'})}},continue:{gsroffset:20}});},async worker=>{
 const response=await worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=en&place=Japan&style=culture'),env,ctx);
 assert.equal(response.status,200);const body=await response.json();assert.equal(body.articles[0].src,'how');assert.equal(body.articles[0].img,'');assert.equal(body.next,20);
 assert.equal(upstreamURL.hostname,'en.wikivoyage.org');assert.match(upstreamURL.searchParams.get('gsrsearch'),/Japan/);
 });
});
test('travel filters reject invalid offsets and unknown styles before contacting Wikimedia',async()=>{
 await mocked(()=>{throw Error('unexpected upstream request')},async worker=>{
 for(const query of ['offset=-1&place=Japan','place=Japan&style=__proto__','place=Japan&style=toString','lang=bogus&place=Japan'])assert.equal((await worker.fetch(new Request('https://wikiscroll.com/api/travel?'+query),env,ctx)).status,400);
 });
});

test('pageviews are completed five at a time so depth sees every candidate, not only early-alphabet titles',async()=>{
  const views={a:40,b:40};const chunks=[];
  // Wikimedia reports views for the first five pages only; the rest must be completed.
  const random=Array.from({length:20},(_,i)=>page(i+1,i<5?{pageviews:views}:{pageviews:undefined}));
  await mocked(async url=>{
    const p=new URL(url).searchParams;
    if(p.has('generator')){assert.match(p.get('prop'),/description/);return data(random);}
    assert.equal(p.get('prop'),'pageviews');const ids=p.get('pageids').split('|');chunks.push(ids.length);
    return data(ids.map(id=>({pageid:Number(id),pageviews:views})));
  },async(api,jobs)=>{
    const response=await api.fetch(request('n=40&depth=3'),env,jobs);
    const ids=(await response.json()).articles.map(a=>a.id);
    assert.equal(ids.length,20);assert.ok(ids.includes('w20'));
    assert.ok(chunks.length>=3&&chunks.every(n=>n<=5));
  });
});
test('zero-view days count as zero, publication-lag days are ignored, and unknown pages stay unknown',async()=>{
  const {averageViews,lagDays}=await import('../worker/pageviews.js');
  const pages=[{pageviews:{d1:4,d2:null,d3:0,d4:null}},{pageviews:{d1:9,d2:3,d3:null,d4:null}},{pageviews:{d1:null,d2:null,d3:null,d4:null}},{}];
  const lag=lagDays(pages);
  assert.deepEqual([...lag],['d4']);
  assert.equal(averageViews(pages[0],lag),4/3);
  assert.equal(averageViews(pages[1],lag),4);
  assert.equal(averageViews(pages[2],lag),null);
  assert.equal(averageViews(pages[3],lag),null);
});
test('card descriptions are relayed and disambiguation pages are dropped',async()=>{
  await mocked(async url=>{
    const params=new URL(url).searchParams;
    if(!params.has('generator'))return data([]);
    const flags=params.get('prop').split('|').includes('pageprops')&&params.get('ppprop')==='disambiguation';
    return data([page(1,{description:'Species of beetle'}),page(2,{description:'Topics referred to by the same term'}),
      page(3,flags?{pageprops:{disambiguation:''}}:{})]);
  },async(api,jobs)=>{
    const articles=(await (await api.fetch(request('depth=3'),env,jobs)).json()).articles;
    assert.deepEqual(articles.map(a=>[a.id,a.desc]),[['w1','Species of beetle']]);
  });
});
test('search crawlers get the canonical app; preview pages are never indexed',async()=>{
  for(const agent of ['Mozilla/5.0 (compatible; Googlebot/2.1)','Mozilla/5.0 (compatible; bingbot/2.0)']){
    const response=await worker.fetch(new Request('https://wikiscroll.com/?a=w123',{headers:{'User-Agent':agent}}),env,ctx);
    assert.match(await response.text(),/WikiScroll app/,agent);
  }
  await mocked(async()=>data([page(123,{title:'Atlas',extract:'A collection of maps.'})]),async(api,jobs)=>{
    const response=await api.fetch(new Request('https://wikiscroll.com/?a=w123',{headers:{'User-Agent':'facebookexternalhit/1.1'}}),env,jobs);
    assert.equal(response.headers.get('X-Robots-Tag'),'noindex');
    assert.match(await response.text(),/<meta name="robots" content="noindex,follow">/);
  });
});
test('languages without a Wikivoyage edition receive English guides',async()=>{
  const hosts=[];
  await mocked(async url=>{const u=new URL(url);hosts.push(u.hostname);return data([page(4,{title:'Seoul',thumbnail:undefined})]);},async(api,jobs)=>{
    for(const lang of ['ko','ar','hi']){
      const response=await api.fetch(request(`mode=how&lang=${lang}&batch=${lang.charCodeAt(0)%60}`),env,jobs);
      assert.equal(response.status,200,lang);
    }
    const travel=await api.fetch(new Request('https://wikiscroll.com/api/travel?lang=ko&place=Seoul'),env,jobs);
    assert.equal(travel.status,200);
  });
  assert.ok(hosts.length&&hosts.every(h=>h==='en.wikivoyage.org'),hosts.join());
});
test('Wikivoyage candidates arrive without text, then introductions load in parallel chunks of five',async()=>{
  const chunks=[];let randomProps;
  const guides=Array.from({length:20},(_,i)=>({ns:0,pageid:i+1,title:'Guide '+(i+1)}));
  await mocked(async url=>{
    const p=new URL(url).searchParams;
    if(p.has('generator')){randomProps=p.get('prop');return data(guides);}
    assert.equal(p.get('prop'),'extracts');const ids=p.get('pageids').split('|');chunks.push(ids.length);
    return data(ids.map(id=>({pageid:Number(id),extract:'A walkable old town with markets, museums and a river promenade.'})));
  },async(api,jobs)=>{
    const response=await api.fetch(request('mode=how&lang=de&n=40'),env,jobs);
    assert.equal((await response.json()).articles.length,20);
  });
  assert.doesNotMatch(randomProps,/extracts/);
  assert.equal(chunks.length,4);assert.ok(chunks.every(n=>n===5));
});
test('depth bands follow each Wikipedia edition\'s readership',async()=>{
  // 2.5 views a day is Niche on English Wikipedia but Balanced on Dutch (scale 0.1).
  const candidates=[page(1,{pageviews:{a:2.5,b:2.5}}),...Array.from({length:6},(_,i)=>page(i+2,{pageviews:{a:0.05,b:0.05}}))];
  await mocked(async url=>new URL(url).searchParams.has('generator')?data(candidates):data([]),async(api,jobs)=>{
    const nl=(await (await api.fetch(request('lang=nl&depth=3&n=40'),env,jobs)).json()).articles.map(a=>a.id);
    await jobs.done();
    const en=(await (await api.fetch(request('lang=en&depth=4&n=40'),env,jobs)).json()).articles.map(a=>a.id);
    assert.equal(nl[0],'w1');assert.ok(en.includes('w1'));
  });
});
test('shared collections keep images from the current Wikimedia thumbnail host',async()=>{
  const {verifiedArticle}=await import('../worker/verified.js?thumbs');
  await mocked(async()=>data([page(77,{title:'Kyoto',extract:'A city of temples.',thumbnail:{source:'https://thumb.wikimedia.org/wikipedia/commons/thumb/k/ky/Kyoto.jpg/1200px-Kyoto.jpg'}})]),async()=>{
    const meta=await verifiedArticle('w77','en',env,{waitUntil(){}});
    assert.match(meta.img,/^https:\/\/thumb\.wikimedia\.org\//);
  });
  const c={v:1,name:'Trip',items:[{id:'w77',lang:'en',title:'Kyoto',body:'A city of temples.'}]};
  const encoded=Buffer.from(JSON.stringify(c)).toString('base64url');
  await mocked(async()=>data([page(77,{title:'Kyoto',extract:'A city of temples.',thumbnail:{source:'https://thumb.wikimedia.org/k.jpg'}})]),async(api,jobs)=>{
    const response=await api.fetch(new Request('https://wikiscroll.com/collection?c='+encoded),env,jobs);
    assert.match(response.headers.get('Content-Security-Policy'),/img-src 'self' https:\/\/upload\.wikimedia\.org https:\/\/thumb\.wikimedia\.org/);
    assert.match(await response.text(),/src="https:\/\/thumb\.wikimedia\.org\/k\.jpg"/);
  });
});
test('every response asks browsers to keep using HTTPS',async()=>{
  const response=await worker.fetch(new Request('https://wikiscroll.com/'),env,ctx);
  assert.equal(response.headers.get('Strict-Transport-Security'),'max-age=31536000');
});
const settle=async(n=20)=>{for(let i=0;i<n;i++)await new Promise(setImmediate);};
test('a slow cold batch answers within the browser\'s patience with the cards already complete',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const guides=Array.from({length:20},(_,i)=>({ns:0,pageid:i+1,title:'Guide '+(i+1)}));
  const later=(ms,value)=>new Promise(resolve=>setTimeout(()=>resolve(value),ms));
  let chunk=0;
  await mocked(async url=>{
    const p=new URL(url).searchParams;
    if(p.has('generator'))return later(1000,data(guides));
    // One introduction chunk is quick; three arrive just inside their own 6 s
    // deadline, which would push the whole answer past 7 s.
    const ids=p.get('pageids').split('|'),text='A walkable old town with markets, museums and a river promenade.';
    return later(chunk++===0?300:5900,data(ids.map(id=>({pageid:Number(id),extract:text}))));
  },async(api,jobs)=>{
    let response;const pending=api.fetch(request('mode=how&lang=de&n=40&batch=9'),env,jobs).then(r=>response=r);
    await settle();
    for(const ms of [1000,300,5000])t.mock.timers.tick(ms),await settle();
    assert.equal(response,undefined);
    t.mock.timers.tick(200);await settle();await pending;
    assert.equal(response.status,200);
    assert.equal((await response.json()).articles.length,5);
    t.mock.timers.tick(2000);await settle();
  });
});
test('Popular answers with its complete cards when a slow introduction misses the budget',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const later=(ms,value)=>new Promise(resolve=>setTimeout(()=>resolve(value),ms));
  const titles=Array.from({length:600},(_,i)=>'Essential '+i);
  let chunk=0;
  await mocked(async url=>{
    const p=new URL(url).searchParams;
    if(p.get('prop')==='links'){
      // The Level 3 list; Level 4 is left empty so it stays out of the way.
      const all=p.get('titles').endsWith('Level 3')?titles:[],start=Number(p.get('plcontinue')||0);
      return Response.json({query:{pages:{1:{links:all.slice(start,start+500).map(title=>({ns:0,title}))}}},...(start+500<all.length?{continue:{plcontinue:String(start+500)}}:{})});
    }
    if(p.get('prop')==='categories')return Response.json({query:{pages:{}}});
    if(p.get('prop')==='extracts'){
      // One chunk of five arrives quickly; the others only just inside their own 6 s deadline.
      const ids=p.get('pageids').split('|');
      return later(chunk++===0?300:5900,data(ids.map(id=>({pageid:Number(id),extract:'An essential subject that every curious reader eventually meets. '.repeat(2)}))));
    }
    return data(p.get('titles').split('|').map((title,i)=>page(2000+i,{title,extract:undefined})));
  },async(api,jobs)=>{
    let response;const pending=api.fetch(request('mode=wiki&lang=en&depth=1&n=40&batch=3'),env,jobs).then(r=>response=r);
    await settle(60);
    t.mock.timers.tick(300);await settle(60);
    t.mock.timers.tick(6200);await settle(60);await pending;
    assert.equal(response.status,200,'ready cards are not discarded as a 503');
    assert.equal((await response.json()).articles.length,5);
    for(let i=0;i<8;i++){t.mock.timers.tick(6000);await settle(60);}
  });
});
test('filtered travel answers within its budget, leaving out guides whose text is late',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const later=(ms,value)=>new Promise(resolve=>setTimeout(()=>resolve(value),ms));
  let chunk=0;
  await mocked(async url=>{
    const p=new URL(url).searchParams;
    if(p.has('generator'))return later(3000,data(Array.from({length:10},(_,i)=>({pageid:i+1,title:'Town '+(i+1)}))));
    if(p.has('titles'))return Response.json({query:{pages:{}}});
    const ids=p.get('pageids').split('|');
    return later(chunk++===0?500:5800,data(ids.map(id=>({pageid:Number(id),extract:'A harbour town in Norway with ferries to the islands and a busy fish market.'}))));
  },async(api,jobs)=>{
    let response;const pending=api.fetch(new Request('https://wikiscroll.com/api/travel?lang=en&place=Norway'),env,jobs).then(r=>response=r);
    await settle();
    // Search 3 s, first text chunk 3.5 s, the rest 8.8 s: past the 8.5 s budget.
    for(const ms of [3000,500,4800])t.mock.timers.tick(ms),await settle();
    assert.equal(response,undefined);
    t.mock.timers.tick(200);await settle();await pending;
    assert.equal(response.status,200);
    assert.equal((await response.json()).articles.length,5);
    t.mock.timers.tick(1000);await settle();
  });
});

test('a Known batch borrowed from Popular is served but never cached',async()=>{
  const cache=edgeCache();
  const essentials=Array.from({length:600},(_,i)=>'Essential '+i);
  await mocked(async address=>{
    const p=new URL(address).searchParams;
    // Level 3 is available; Level 4 is not assembled yet.
    if(p.get('prop')==='links')return Response.json({query:{pages:{1:{links:p.get('titles').endsWith('Level 3')?essentials.map(title=>({ns:0,title})):[]}}}});
    if(p.get('prop')==='extracts')return data(p.get('pageids').split('|').map(id=>page(Number(id))));
    if(p.has('titles'))return data(p.get('titles').split('|').map((title,i)=>page(100+i,{title})));
    return data([]);
  },async(api,jobs)=>{
    const known=await api.fetch(request('depth=2&batch=5&n=40'),env,jobs);await jobs.done();
    assert.equal(known.status,200);assert.ok((await known.json()).articles.length>0,'the reader still gets cards');
    const keys=[...cache.entries.keys()].filter(k=>k.includes('/api/articles'));
    assert.deepEqual(keys,[],'no Known entry is stored');
    await api.fetch(request('depth=1&batch=5&n=40'),env,jobs);await jobs.done();
    assert.equal([...cache.entries.keys()].filter(k=>k.includes('/api/articles')&&k.includes('depth=1')).length,1,'Popular is cached as usual');
  },cache);
});
test('every copy of the supported language list is identical',async()=>{
  const {readFileSync}=await import('node:fs');
  const {LANGS}=await import('../worker/languages.js');
  const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
  const shared=[...LANGS].sort();
  assert.equal(shared.length,15);
  // The router and shared collections use the one Worker list.
  for(const file of ['worker/index.js','worker/collections.js']){
    assert.match(read(file),/import \{LANGS( as languages)?\} from '\.\/languages\.js';/,file);
    assert.doesNotMatch(read(file),/'ar','hi','ko'|'en es fr/,file+' keeps no copy of its own');
  }
  const reader=[...read('public/app.js').match(/const LANGS = \[([\s\S]*?)\];/)[1].matchAll(/c:'([a-z]{2})'/g)].map(m=>m[1]).sort();
  assert.deepEqual(reader,shared);
});
test('the API sends no CORS headers, so other sites cannot spend its budget',async()=>{
  const invalid=await worker.fetch(request('lang=evil.test'),env,ctx);
  assert.equal(invalid.headers.get('Access-Control-Allow-Origin'),null);
  const preflight=await worker.fetch(new Request('https://wikiscroll.com/api/articles',{method:'OPTIONS'}),env,ctx);
  assert.equal(preflight.status,405);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),null);
  assert.equal(preflight.headers.get('Allow'),'GET, HEAD');
  const {readFileSync}=await import('node:fs');
  for(const file of ['worker/index.js','worker/today.js','worker/topics.js','worker/collections.js'])
    assert.doesNotMatch(readFileSync(new URL('../'+file,import.meta.url),'utf8'),/Access-Control-Allow-Origin/,file);
});
test('complete travel pages are shared from the edge cache; partial pages are not cached',async t=>{
  const cache=edgeCache();let searches=0;
  await mocked(async url=>{const p=new URL(url).searchParams;if(p.has('generator')){searches++;return Response.json({query:{pages:{7:page(7,{title:'Kyoto',extract:undefined})}},continue:{gsroffset:20}});}
    return Response.json({query:{pages:{7:{pageid:7,extract:'A historic city of Japan with temples, gardens and a famous market street.'}}}});},async(worker,jobs)=>{
    const ask=place=>worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=en&style=culture&place='+place),env,jobs);
    const first=await ask('Japan');await jobs.done();
    assert.equal(first.headers.get('X-Cache'),'MISS');
    const again=await ask('%20japan%20%20');
    assert.equal(again.headers.get('X-Cache'),'HIT','the same destination in other spacing or case is the same page');
    assert.equal(searches,1);assert.equal((await again.json()).articles[0].title,'Kyoto');
  },cache);
  t.mock.timers.enable({apis:['setTimeout']});
  const partial=edgeCache();
  await mocked(async url=>{const p=new URL(url).searchParams;if(p.has('generator'))return Response.json({query:{pages:{8:page(8,{title:'Nara',extract:undefined})}}});return new Promise(()=>{});},async(worker,jobs)=>{
    const pending=worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=en&place=Nara'),env,jobs);
    await settle();t.mock.timers.tick(8600);await settle();
    const response=await pending;assert.equal(response.status,503);
    assert.equal(partial.entries.size,0,'a page missing introductions is never cached');
    t.mock.timers.tick(7000);await settle();
  },partial);
});
test('readers asking for the same travel page at once share one search, each with a response of its own',async()=>{
  let searches=0,release;const gate=new Promise(resolve=>release=resolve);
  await mocked(async url=>{const p=new URL(url).searchParams;if(p.has('generator')){searches++;await gate;return Response.json({query:{pages:{7:page(7,{title:'Kyoto',extract:undefined})}}});}
    return Response.json({query:{pages:{7:{pageid:7,extract:'A historic city of Japan with temples, gardens and a famous market street.'}}}});},async(worker,jobs)=>{
    // Workers refuse to read another request's Response, clones included.
    const clone=Response.prototype.clone;Response.prototype.clone=()=>{throw Error('a Response crossed requests');};
    try{
      const ask=()=>worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=en&style=culture&place=Japan'),env,jobs);
      const first=ask();await settle();
      const others=[ask(),ask()];await settle();release();
      const responses=await Promise.all([first,...others]);
      assert.deepEqual(responses.map(r=>r.status),[200,200,200]);
      for(const response of responses)assert.equal((await response.json()).articles[0].title,'Kyoto');
      assert.equal(searches,1);
    }finally{Response.prototype.clone=clone;}
  });
});
test('a travel place filter can name one place or several',async()=>{
  const {parsePlaces,parseCursor,formatCursor,namesPlace}=await import('../worker/travel.js');
  assert.deepEqual(parsePlaces('Japan, Tuscany'),['Japan','Tuscany']);
  assert.deepEqual(parsePlaces('Japan or Tuscany / Crete'),['Japan','Tuscany','Crete']);
  assert.deepEqual(parsePlaces('Trinidad and Tobago'),['Trinidad and Tobago'],'"and" is part of names');
  assert.deepEqual(parsePlaces('Oregon'),['Oregon']);
  assert.deepEqual(parsePlaces('México o Perú','es'),['México','Perú'],'"or" in the reader\'s language');
  assert.deepEqual(parsePlaces('日本、イタリア','ja'),['日本','イタリア']);
  assert.deepEqual(parsePlaces('japan, Japan ,, JAPAN'),['japan'],'duplicates and empty entries are dropped');
  assert.equal(parsePlaces('A, B, C, D, E').length,3);
  assert.deepEqual(parseCursor(null,2),[0,0]);assert.deepEqual(parseCursor('20.-',2),[20,null]);
  assert.equal(parseCursor('20.5',1),null);assert.equal(parseCursor('-1',1),null);assert.equal(parseCursor('1.2.3.4',3),null);
  assert.equal(formatCursor([20]),20);assert.equal(formatCursor([20,null]),'20.-');assert.equal(formatCursor([null,null]),null);
  assert.ok(namesPlace({title:'Nice',extract:''},'nice'));
  assert.ok(namesPlace({title:'Cannes',extract:'A resort on the Côte d’Azur.'},"Cote d'Azur"),'accents and apostrophes are ignored');
  assert.ok(!namesPlace({title:'Busan',extract:'Busan is the second-largest city of South Korea.'},'Japan'));
});
test('travel search keeps guides about the place, in relevance order, alternating between places',async()=>{
  const searches=[];
  const intro=text=>text+' It has old streets, markets, museums and a long history worth exploring.';
  const pages={
    Japan:[page(11,{title:'Tokyo',index:2,extract:intro('Tokyo is the capital of Japan.')}),page(12,{title:'Busan',index:1,extract:intro('Busan is a port city in South Korea.')}),page(13,{title:'Kyoto',index:3,extract:intro('Kyoto is a city in western Japan.')}),page(14,{title:'Japanese phrasebook',index:4,extract:intro('Japanese is the language of Japan.')}),page(15,{title:'Japan',index:1.5,extract:intro('Japan is an island nation in East Asia.')})],
    Tuscany:[page(21,{title:'Florence',index:1,extract:intro('Florence is the capital of Tuscany.')}),page(22,{title:'Siena',index:2,extract:intro('Siena is a hill town in Tuscany.')})],
  };
  await mocked(async url=>{
    const p=new URL(url).searchParams;if(!p.has('generator'))return Response.json({query:{pages:{}}});const place=JSON.parse(p.get('gsrsearch'));searches.push([place,p.get('gsroffset'),p.get('gsrlimit')]);
    return Response.json({query:{pages:Object.fromEntries(pages[place].map(x=>[x.pageid,x]))},...(place==='Japan'?{continue:{gsroffset:20}}:{})});
  },async worker=>{
    const body=await (await worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=en&place='+encodeURIComponent('Japan, Tuscany')),env,ctx)).json();
    assert.deepEqual(body.articles.map(a=>a.title),['Japan','Florence','Tokyo','Siena','Kyoto'],'relevance order, alternating, without Busan or the phrasebook');
    assert.equal(body.next,'20.-','Japan continues at 20; Tuscany has no more results');
    assert.deepEqual(searches,[['Japan','0','15'],['Tuscany','0','15']],'two places share 30 results');
    searches.length=0;
    await worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=en&place='+encodeURIComponent('Japan, Tuscany')+'&offset=20.-'),env,ctx);
    assert.deepEqual(searches,[['Japan','20','15']],'a finished place is not searched again');
  });
});
test('travel distinguishes ambiguous names from missing places and resolves qualified titles',async()=>{
  const searched=[];
  await mocked(async url=>{
    const p=new URL(url).searchParams;
    if(p.has('titles')){
      const title=p.get('titles');
      return data([page(1,{title,pageprops:title==='Georgia'?{disambiguation:''}:{}})]);
    }
    if(!p.has('generator'))return data([]);
    searched.push(JSON.parse(p.get('gsrsearch')));
    return data([page(2,{title:'Tbilisi',pageprops:{'geocrumb-is-in':'1'}})]);
  },async(api,jobs)=>{
    const ask=async place=>(await api.fetch(new Request('https://wikiscroll.com/api/travel?lang=en&place='+encodeURIComponent(place)),env,jobs)).json();
    assert.deepEqual(await ask('Georgia'),{articles:[],next:null,ambiguous:'Georgia'});
    const qualified=await ask('Georgia (country)');
    assert.deepEqual(qualified.articles.map(a=>a.title),['Tbilisi']);
    assert.deepEqual(searched,['Georgia','Georgia (country)']);
  });
});

test('a misspelled place that finds nothing comes back with a suggestion',async()=>{
  await mocked(async url=>{
    const p=new URL(url).searchParams;
    if(p.get('list')==='search'){assert.equal(p.get('srsearch'),'Japn');return Response.json({query:{searchinfo:{totalhits:0,suggestion:'japan'},search:[]}});}
    return Response.json({query:{pages:{}}});
  },async worker=>{
    const body=await (await worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=en&place=Japn'),env,ctx)).json();
    assert.deepEqual(body,{articles:[],next:null,suggestion:'Japan'});
  });
});
test('travel corrections round-trip qualified names and combining marks through the place filter',async()=>{
  const cases=[
    ['Ayrr','ayr (Scotland)','Ayr (Scotland)'],
    ['Georjia','Georgia (U.S. state)','Georgia (U.S. state)'],
    ['Monreal','Montre\u0301al','Montréal'],
  ];
  const searched=[];
  await mocked(async url=>{
    const p=new URL(url).searchParams;
    if(p.get('list')==='search'){
      const suggestion=cases.find(([place])=>place===p.get('srsearch'))?.[1];
      return Response.json({query:{searchinfo:{suggestion},search:[]}});
    }
    if(p.has('generator'))searched.push(JSON.parse(p.get('gsrsearch')));
    return data([]);
  },async(worker,jobs)=>{
    const ask=async place=>(await worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=en&place='+encodeURIComponent(place)),env,jobs)).json();
    for(const [place,,expected] of cases){
      const {suggestion}=await ask(place);
      assert.equal(suggestion,expected);
      await ask(suggestion);
      assert.equal(searched.at(-1),expected);
    }
  });
});
test('a travel correction must fit one place without truncation',async()=>{
  let suggestion;
  await mocked(async url=>new URL(url).searchParams.get('list')==='search'
    ?Response.json({query:{searchinfo:{suggestion},search:[]}}):data([]),async(worker,jobs)=>{
    for(suggestion of ['Paris, Tokyo','Rio ou Lima','a'.repeat(81),'ß'+'a'.repeat(79),'páris',{title:'Paris'}]){
      const response=await worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=fr&place=Paris'),env,jobs);
      assert.deepEqual(await response.json(),{articles:[],next:null});
    }
  });
});
test('a travel guide without an introduction is found through its opening text',async()=>{
  const cache=edgeCache(),asked=[];
  const opening='\n== Regiones ==\nJapón está formado por cuatro islas principales y muchas islas menores, siendo la más notable Okinawa. Honshu se divide en cinco regiones.\n\n== Ciudades ==\nTokio - la capital.';
  await mocked(async url=>{
    const p=new URL(url).searchParams;
    if(p.get('generator')==='search')return Response.json({query:{pages:{2577:{pageid:2577,ns:0,title:'Japón',index:1},3001:{pageid:3001,ns:0,title:'Tokio',index:2}}}});
    if(p.get('prop')==='extracts'&&p.get('exintro'))return Response.json({query:{pages:{2577:{pageid:2577,extract:''},3001:{pageid:3001,extract:'Tokio es la capital de Japón y una de las ciudades más grandes del mundo, con barrios muy distintos.'}}}});
    if(p.get('prop')==='extracts'){asked.push(p.get('pageids'));assert.equal(p.get('exsectionformat'),'wiki');return Response.json({query:{pages:{2577:{pageid:2577,extract:opening}}}});}
    return Response.json({query:{pages:{}}});
  },async worker=>{
    const response=await worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=es&place='+encodeURIComponent('Japón')),env,ctx);
    const body=await response.json();
    assert.deepEqual(body.articles.map(a=>a.title),['Japón','Tokio']);
    assert.match(body.articles[0].body,/^Japón está formado por cuatro islas/);
    assert.deepEqual(asked,['2577'],'only the guide without an introduction reads its full text');
  },cache);
  assert.ok([...cache.entries.keys()].some(k=>k.includes('/api/travel?v=14')),'a complete page is cached');
});
test('random and searched Wikivoyage feeds leave out phrasebooks in any language',async()=>{
  const seen=[];
  const guide=(id,title,extra={})=>({pageid:id,ns:0,title,index:id,extract:title+' es un destino con calles antiguas, mercados y museos que vale la pena explorar a fondo.',...extra});
  await mocked(async url=>{
    const p=new URL(url).searchParams;seen.push(p.get('clcategories'));
    return Response.json({query:{pages:{1:guide(1,'Cina'),2:guide(2,'Cinese',{categories:[{ns:14,title:'Categoria:Frasari'}]}),3:guide(3,'Frasario dell\'autostoppista')}}});
  },async worker=>{
    const travel=await (await worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=it&place=Cina'),env,ctx)).json();
    assert.deepEqual(travel.articles.map(a=>a.title),['Cina']);
    const random=await (await worker.fetch(new Request('https://wikiscroll.com/api/articles?mode=how&lang=it&batch=9'),env,ctx)).json();
    assert.deepEqual(random.articles.map(a=>a.title),['Cina']);
  });
  assert.ok(seen.filter(Boolean).every(c=>c==='Categoria:Frasari')&&seen.includes('Categoria:Frasari'),'both requests ask for the phrasebook category');
});
test('a country search follows breadcrumbs through another requested city, even after its page is spent',async()=>{
  const guide=(id,title,parent)=>page(id,{title,pageprops:{'geocrumb-is-in':String(parent)}});
  const parents=[];
  await mocked(async url=>{
    const p=new URL(url).searchParams;
    if(p.has('titles'))return data([page(1,{title:'France'}),guide(3,'Paris',2)]);
    if(p.get('generator')==='search'){
      if(p.get('gsrsearch')==='"Paris"')return data([guide(5,'Marais',3)]);
      if(p.get('gsroffset')==='15')return data([guide(6,'Nice',1)]);
      return Response.json({query:{pages:{4:guide(4,'Montmartre',3)}},continue:{gsroffset:15}});
    }
    parents.push(p.get('pageids'));
    return data([guide(2,'Île-de-France',1)]);
  },async api=>{
    const search=async offset=>(await api.fetch(new Request('https://wikiscroll.com/api/travel?place=France,Paris&offset='+offset),env,ctx)).json();
    const first=await search('0.0');
    assert.deepEqual(first.articles.map(a=>a.title),['Montmartre','Marais']);
    assert.deepEqual(parents,['2']);
    assert.equal(first.retry,undefined);assert.equal(first.next,'15.-');
    const last=await search(first.next);
    assert.deepEqual(last.articles.map(a=>a.title),['Nice']);
    assert.equal(last.next,null);assert.equal(last.retry,undefined);
  });
});

test('a shared guide can be ready for the city and still pending for the country',async()=>{
  const cache=edgeCache();
  let outage=true;
  await mocked(async url=>{
    const p=new URL(url).searchParams;
    if(p.has('titles'))return data([page(1,{title:'France'}),page(3,{title:'Paris',pageprops:{'geocrumb-is-in':'2'}})]);
    if(p.get('generator')==='search')return data([page(4,{title:'Montmartre',pageprops:{'geocrumb-is-in':'3'}})]);
    return outage?new Response(null,{status:500}):data([page(2,{title:'Île-de-France',pageprops:{'geocrumb-is-in':'1'}})]);
  },async api=>{
    const search=async offset=>(await api.fetch(new Request('https://wikiscroll.com/api/travel?place=France,Paris&offset='+offset),env,ctx)).json();
    const first=await search('0.0');
    assert.deepEqual(first.articles.map(a=>a.id),['v4']);
    assert.equal(first.retry,'0.-');
    assert.equal(cache.entries.size,0,'one completed destination cannot cache an incomplete result');
    outage=false;
    const last=await search(first.retry);
    assert.deepEqual(last.articles.map(a=>a.id),['v4']);
    assert.equal(last.retry,undefined);assert.equal(last.next,null);
    assert.equal(cache.entries.size,1);
  },cache);
});

test('a travel page whose guides arrived late keeps its place for a retry and is not cached',async()=>{
  const cache=edgeCache();let fail=true;
  const intro=title=>title+' is on the coast of Elba, with beaches, old harbours and walks along the sea.';
  await mocked(async url=>{
    const p=new URL(url).searchParams;
    if(p.get('generator')==='search'){const place=JSON.parse(p.get('gsrsearch'));
      return Response.json({query:{pages:place==='Elba'?{1:{pageid:1,ns:0,title:'Portoferraio',index:1},2:{pageid:2,ns:0,title:'Marciana',index:2}}:{3:{pageid:3,ns:0,title:'Capraia',index:1,extract:'Capraia is a small island near Elba with a harbour and quiet walks.'}}},continue:{gsroffset:30}});}
    if(p.get('prop')==='extracts'){if(fail&&p.get('pageids').includes('2'))return new Response('busy',{status:500});
      return Response.json({query:{pages:Object.fromEntries(p.get('pageids').split('|').map(id=>[id,{pageid:+id,extract:intro(id==='1'?'Portoferraio':'Marciana')}]))}});}
    return Response.json({query:{pages:{}}});
  },async worker=>{
    const first=await (await worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=en&place='+encodeURIComponent('Elba, Capraia')),env,ctx)).json();
    assert.equal(first.next,'30.30');
    assert.equal(first.retry,'0.30','Elba stays on its page; Capraia, complete, moves on');
    assert.equal([...cache.entries.keys()].some(k=>k.includes('/api/travel?v=')),false,'an incomplete page is not cached');
    fail=false;
    const again=await (await worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=en&place='+encodeURIComponent('Elba, Capraia')+'&offset=0.30'),env,ctx)).json();
    assert.ok(again.articles.some(a=>a.title==='Marciana'),'the late guide arrives on the retry');
    assert.equal(again.retry,undefined);
  },cache);
});

test('a travel answer stays within the Workers subrequest limit, and retries read the next guides',async()=>{
  // Worst case: three places, 30 results, every guide without an introduction.
  let calls=0;const cache=edgeCache(),count=fn=>async(...a)=>{calls++;return fn(...a);};
  cache.match=count(cache.match.bind(cache));cache.put=count(cache.put.bind(cache));
  const places=['Alpha','Beta','Gamma'],opening=name=>'\n== Ver ==\n'+name+' es un lugar tranquilo con playas, pueblos y caminos para recorrer a pie.';
  const reads=[];
  const run=()=>mocked(async url=>{
    calls++;const p=new URL(url).searchParams;
    if(p.get('generator')==='search'){const place=JSON.parse(p.get('gsrsearch')),base=places.indexOf(place)*100;
      return Response.json({query:{pages:Object.fromEntries(Array.from({length:Number(p.get('gsrlimit'))},(_,i)=>[base+i+1,{pageid:base+i+1,ns:0,title:place+' '+i,index:i}]))}});}
    if(p.get('prop')==='extracts'&&p.get('exintro'))return Response.json({query:{pages:Object.fromEntries(p.get('pageids').split('|').map(id=>[id,{pageid:+id,extract:''}]))}});
    if(p.get('prop')==='extracts'){const id=p.get('pageids');reads.push(id);const place=places[Math.floor((+id-1)/100)];return Response.json({query:{pages:{[id]:{pageid:+id,extract:opening(place)}}}});}
    return Response.json({query:{pages:{}}});
  },async worker=>{
    const before=calls;
    const body=await (await worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=es&place='+encodeURIComponent(places.join(', '))),env,ctx)).json();
    return {body,used:calls-before};
  },cache);
  const first=await run();
  assert.ok(first.used<=48,`first answer used ${first.used} subrequests`);
  assert.equal(reads.length,8,'at most 8 opening texts read per answer');
  assert.ok(first.body.retry!=null,'the rest is left for a retry');
  const second=await run();
  assert.ok(second.used<=48,`retry used ${second.used} subrequests`);
  assert.equal(new Set(reads).size,reads.length,'a retry reads new guides, never the ones already read');
  assert.equal(reads.length,16);
  assert.ok(second.body.articles.length>first.body.articles.length,'each retry adds guides');
});

test('a partial random answer resumes its slow sibling instead of drawing another batch',async()=>{
 let count=0,finish;const slow=new Promise(resolve=>{finish=resolve;});
 await mocked(async url=>!new URL(url).searchParams.has('generator')?data([]):++count===1?data([page(1)]):slow,async(api,jobs)=>{
  const first=await api.fetch(request('batch=17&draw='+'c'.repeat(32)),env,jobs);
  assert.equal((await first.json()).partial,true);
  const retry=api.fetch(request('batch=17&draw='+'c'.repeat(32)+'&resume=1'),env,jobs);
  finish(data([page(2)]));const body=await(await retry).json();
  assert.deepEqual(new Set(body.articles.map(a=>a.id)),new Set(['w1','w2']));assert.equal(body.partial,false);assert.equal(count,2);
 });
});

test('a cancelled background batch cannot pin the same key after its work deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:100000});
 const originalTimer=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...args)=>ms===6000||ms===24000?0:originalTimer(fn,ms,...args);
 let count=0;const settle=async()=>{for(let i=0;i<25;i++)await new Promise(setImmediate);};
 try{
  await mocked(async url=>{
   if(!new URL(url).searchParams.has('generator'))return data([]);
   return ++count<=2?new Promise(()=>{}):data([page(count)]);
  },async(api,jobs)=>{
   // A cancelled request's background promises never settle: do not await
   // them in fixture teardown, just as the runtime discards that context.
   jobs.done=async()=>{};
   let answer;const first=api.fetch(request('batch=51'),env,jobs).then(r=>answer=r);await settle();t.mock.timers.tick(6500);await settle();await first;
   assert.equal(answer.status,503);assert.equal((await answer.json()).code,'batch_pending');
   t.mock.timers.tick(18000);await settle();
   const retry=await api.fetch(request('batch=51'),env,jobs);assert.equal(retry.status,200);assert.ok((await retry.json()).articles.length);assert.equal(count,4);
  });
 }finally{globalThis.setTimeout=originalTimer;}
});

test('cache-only recovery serves the exact source and depth without starting upstream work',async()=>{
 const store=edgeCache();
 for(const [path,id] of [['/api/articles?version=8&mode=wiki&lang=en&depth=5&batch=8','w1'],['/api/topics?v=9&topic=help&lang=en&depth=3&batch=8','w2']])
  await store.put(new Request('https://wikiscroll.com'+path),Response.json({articles:[{id}],cached_at:new Date().toISOString()}));
 await mocked(()=>{throw Error('upstream must remain paused');},async api=>{
  for(const [path,id] of [['/api/articles?cached=1&depth=5&batch=8','w1'],['/api/topics?cached=1&topic=help&batch=8','w2']]){
   const response=await api.fetch(new Request('https://wikiscroll.com'+path),env,ctx),body=await response.json();
   assert.equal(response.status,200);assert.equal(body.cached_only,true);assert.deepEqual(body.articles.map(a=>a.id),[id]);
  }
  assert.equal((await api.fetch(request('cached=1&draw='+'a'.repeat(32)),env,ctx)).status,400);
  assert.equal((await api.fetch(request('cached=bad'),env,ctx)).status,400);
 },store);
});

test('verified previews use the selected article image rather than the free-only default',async()=>{
 const {verifiedArticle}=await import('../worker/verified.js?selected-photo');
 await mocked(async address=>{
  const p=new URL(address).searchParams;assert.equal(p.get('pilicense'),'any');
  return data([page(36687454,{title:'Ralph Patt',thumbnail:{source:'https://upload.wikimedia.org/wikipedia/en/9/96/Ralph_Patt.jpg'}})]);
 },async()=>{const article=await verifiedArticle('w36687454','en',env,{waitUntil(){}});assert.match(article.img,/Ralph_Patt\.jpg/);});
});

test('random Wikivoyage recovers guide-linked banners and excludes hidden disambiguation pages',async()=>{
 let commons=0;
 await mocked(async input=>{
  const u=new URL(input);
  if(u.hostname==='commons.wikimedia.org'){commons++;return Response.json({query:{pages:{1:{title:'File:Worker-random-image-banner.jpg',imageinfo:[{thumburl:'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Test.jpg/960px-Test.jpg',width:2100,height:300}]}}}});}
  if(u.searchParams.get('generator')==='random'){
   assert.match(u.searchParams.get('prop'),/images/);assert.match(u.searchParams.get('prop'),/pageprops/);
   return data([page(1,{title:'Banner guide',thumbnail:undefined,images:[{title:'File:Worker-random-image-banner.jpg'}]}),page(2,{title:'Hidden ambiguity',pageprops:{disambiguation:''}})]);
  }
  return data([page(1)]);
 },async(worker,jobs)=>{
  const response=await worker.fetch(request('mode=how&lang=en&batch=12'),env,jobs),body=await response.json();
  assert.equal(response.status,200);assert.equal(body.articles.length,1);assert.equal(body.articles[0].title,'Banner guide');assert.match(body.articles[0].img,/thumb.wikimedia.org/);assert.equal(commons,1);
 });
});

test('filtered Wikivoyage shares the banner recovery and keeps image failures usable',async()=>{
 let commons=0;
 await mocked(async input=>{
  const u=new URL(input);
  if(u.hostname==='commons.wikimedia.org'){commons++;return new Response('Unavailable',{status:503});}
  if(u.searchParams.get('generator')==='search')return data([page(1,{title:'Filtered banner guide',thumbnail:undefined,images:[{title:'File:Worker-filtered-image-banner.jpg'}]})]);
  return data([page(1)]);
 },async(worker,jobs)=>{
  const response=await worker.fetch(new Request('https://wikiscroll.com/api/travel?lang=en&style=nature'),env,jobs),body=await response.json();
  assert.equal(response.status,200);assert.equal(body.articles.length,1);assert.equal(body.articles[0].title,'Filtered banner guide');assert.equal(body.articles[0].img,'');assert.equal(commons,1);
 });
});

test('a request that joins a rate-limited batch receives the shared job’s full Retry-After',async()=>{
  let release;const gate=new Promise(resolve=>{release=resolve;});
  await mocked(async()=>{await gate;return new Response('',{status:429,headers:{'Retry-After':'180'}});},async(api,jobs)=>{
    const owner=api.fetch(request('batch=40'),env,jobs);
    await new Promise(setImmediate);
    const joiner=api.fetch(request('batch=40'),env,jobs);
    await new Promise(setImmediate);release();
    for(const response of await Promise.all([owner,joiner])){
      assert.equal(response.status,503);
      assert.ok(Number(response.headers.get('Retry-After'))>=175,'got Retry-After '+response.headers.get('Retry-After'));
      assert.equal((await response.json()).code,'upstream_rate_limited');
    }
  });
});
for(const [feed,path] of [['topic','topics?topic=tech&depth=3'],['random','articles?depth=3'],['Popular','articles?depth=1']]){
  test(feed+' introductions start before optional tags can trigger a cooldown',async()=>{
    // 18 pages require four extract requests. With article and talk tags
    // occupying two of the three slots, a 429 used to strand 13 pages.
    const candidates=Array.from({length:18},(_,i)=>page(i+1,{extract:undefined,talkid:1000+i}));
    let branch=0;
    const chunks=[],tagStarts=[];
    await mocked(async url=>{
      const p=new URL(url).searchParams,prop=p.get('prop');
      if(p.has('cmtitle')){
        const start=branch++*3;
        return Response.json({query:{categorymembers:candidates.slice(start,start+3)}});
      }
      if(prop==='links'){
        if(!p.get('titles').endsWith('Level 3'))return data([]);
        const links=Array.from({length:500},(_,i)=>({ns:0,title:'Title '+i}));
        return data([{pageid:1,links}]);
      }
      if(prop==='categories'){
        tagStarts.push(chunks.length);
        return new Response(null,{status:429,headers:{'Retry-After':'30'}});
      }
      if(prop==='extracts'){
        const ids=p.get('pageids').split('|').map(Number);
        chunks.push(ids.length);
        await new Promise(setImmediate); // Let any in-flight 429 reach the scheduler first.
        return data(ids.map(id=>page(id)));
      }
      return data(candidates);
    },async(api,jobs)=>{
      const response=await api.fetch(new Request('https://wikiscroll.com/api/'+path+'&batch=51'),env,jobs);
      const body=await response.json();
      await jobs.done();
      assert.equal(response.status,200);
      assert.equal(body.articles.length,18);
      assert.deepEqual(chunks,[5,5,5,3]);
      assert.equal(tagStarts[0],4,'start optional enrichment after all four text requests have started');
    });
  });
}

test('optional maintenance tags never hold back cards whose text and image are ready; the cached batch carries them',async()=>{
  const cache=edgeCache();let next=0,release;const tags=new Promise(resolve=>{release=resolve;});
  await mocked(async url=>{
    const p=new URL(url).searchParams;
    if(p.has('clcategories')){
      await tags;
      return data(p.get('pageids').split('|').map(id=>({ns:0,pageid:Number(id),categories:[{title:'Category:All articles needing additional references'}]})));
    }
    if(p.has('generator'))return data([page(++next),page(++next)]);
    return data([]);
  },async(api,jobs)=>{
    const timeout=new Promise(resolve=>setTimeout(()=>resolve('waited for tags'),300));
    const response=await Promise.race([api.fetch(request('batch=41'),env,jobs),timeout]);
    assert.notEqual(response,'waited for tags');
    assert.equal(response.status,200);
    const body=await response.json();assert.ok(body.articles.length);assert.ok(body.articles.every(a=>!a.needs));
    release();await jobs.done();
    const stored=await (await cache.match(new Request('https://wikiscroll.com/api/articles?version=8&mode=wiki&lang=en&depth=3&batch=41'))).json();
    assert.ok(stored.articles.length);assert.ok(stored.articles.every(a=>a.needs?.includes('citations')));
  },cache);
});
test('repeated Wikimedia 5xx failures without Retry-After pause the host instead of hammering it',async()=>{
  let calls=0;
  await mocked(async()=>{calls++;return new Response('',{status:503});},async(api,jobs)=>{
    for(const batch of [42,43])assert.equal((await api.fetch(request('batch='+batch),env,jobs)).status,503);
    await jobs.done();const tripped=calls;assert.ok(tripped<=4);
    const paused=await api.fetch(request('batch=44'),env,jobs);
    assert.equal(paused.status,503);assert.equal(calls,tripped,'the paused host is not called again');
    assert.equal((await paused.json()).code,'upstream_rate_limited');assert.ok(Number(paused.headers.get('Retry-After'))>=4);
  });
});
test('during a Wikimedia outage an uncached opening is answered from retained complete batches',async()=>{
  const cache=edgeCache();
  await cache.put(new Request('https://wikiscroll.com/api/articles?version=8&mode=wiki&lang=en&depth=3&batch=45'),Response.json({articles:[{id:'w7',title:'Retained'}],cached_at:new Date(Date.now()-3600000).toISOString()}));
  await mocked(async()=>new Response('',{status:503}),async(api,jobs)=>{
    const response=await api.fetch(request('batch=44&draw='+'d'.repeat(32)),env,jobs);
    assert.equal(response.status,200);assert.equal(response.headers.get('X-Cache'),'RECOVERY');
    const body=await response.json();assert.deepEqual(body.articles.map(a=>a.id),['w7']);assert.equal(body.cached_only,true);
    assert.equal(body.code,'upstream_unavailable');
  },cache);
});

test('a long travel page keeps opening texts across retries on different Worker isolates',async()=>{
  const cache=edgeCache(),asked=[],sizes=[];
  let operations=0;
  const edge={
    async match(key){operations++;return cache.match(key);},
    async put(key,response){operations++;return cache.put(key,response);},
  };
  const guides=Array.from({length:30},(_,i)=>page(i+1,{title:'Kyoto '+(i+1),extract:''}));
  for(let visit=0;visit<4;visit++){
    operations=0;
    // Each retry gets a fresh module and the same edge cache. Reverse relevance
    // to check that progress follows page IDs, not positions in the search.
    await mocked(async url=>{
      operations++;
      const p=new URL(url).searchParams;
      if(p.has('titles'))return data([]);
      if(p.get('generator')==='search')return data(guides.map(g=>({...g,index:visit%2?31-g.pageid:g.pageid})));
      const id=Number(p.get('pageids'));
      asked.push(id);
      return data([page(id,{extract:id===1?'== List ==':('Kyoto '+id+' is a historic town known for its gardens, shrines and traditional wooden buildings.')})]);
    },async api=>{
      const result=await api.fetch(new Request('https://wikiscroll.com/api/travel?place=Kyoto&lang=ja'),env,ctx);
      assert.equal(result.status,200);
      const body=await result.json();
      sizes.push(body.articles.length);
      if(visit<3)assert.equal(body.retry,0);
      else {
        assert.equal(body.retry,undefined);
        assert.deepEqual(new Set(body.articles.map(a=>a.id)),new Set(guides.slice(1).map(g=>'v'+g.pageid)));
      }
    },edge);
    assert.ok(operations<=48);
  }
  assert.deepEqual(sizes,[7,15,23,29]);
  assert.equal(asked.length,30);
  assert.equal(new Set(asked).size,30);
});

test('overlapping travel retries keep both isolates’ successful openings after a late write',async()=>{
  const {AsyncLocalStorage}=await import('node:async_hooks');
  const current=new AsyncLocalStorage(),cache=edgeCache();
  const reading=Promise.withResolvers(),writing=Promise.withResolvers(),release=Promise.withResolvers();
  const guides=Array.from({length:30},(_,i)=>page(i+1,{extract:''}));
  const edge={
    match(key){current.getStore().operations++;return cache.match(key);},
    async put(key,response){
      const visit=current.getStore();visit.operations++;
      // Hold the first writer until the other isolate has committed.
      if(visit.late){writing.resolve();await release.promise;}
      await cache.put(key,response);
    },
  };
  await mocked(async url=>{
    const visit=current.getStore(),p=new URL(url).searchParams;
    visit.operations++;
    if(p.get('generator')==='search'){
      const order=visit.reverse?guides.toReversed():[...guides];
      if(visit.reorder)order.splice(12,0,...order.splice(7,1));
      return data(order.map((g,index)=>({...g,index})));
    }
    const id=Number(p.get('pageids'));
    visit.asked.push(id);
    // Both requests must pass lookup before either can save a lead.
    // Let the reverse search start writing first but finish last.
    if(visit.late)await reading.promise;
    else if(visit.fail){reading.resolve();await writing.promise;}
    if(id===visit.fail)return new Response(null,{status:502});
    return data([id===1?page(id,{extract:'== List =='}):page(id)]);
  },async()=>{
    const run=options=>current.run({operations:0,asked:[],...options},async()=>{
      const api=await freshWorker(),jobs=background(),visit=current.getStore();
      const response=await api.fetch(new Request('https://wikiscroll.com/api/travel?style=city&lang=ja'),env,jobs);
      await jobs.done();
      assert.equal(response.status,200);
      assert.ok(visit.operations<=48,visit.operations+' operations');
      assert.ok(visit.asked.length<=8);
      return {...visit,body:await response.json(),cache:response.headers.get('X-Cache')};
    });
    const slow=run({late:true,reverse:true,fail:28});
    let fast;
    try{fast=await run({fail:3});}finally{release.resolve();}
    const late=await slow;
    assert.equal(fast.body.retry,0);
    assert.equal(late.body.retry,0);
    assert.equal(fast.body.articles.length,6);
    assert.equal(late.body.articles.length,7);
    // A real empty lead (1) counts as progress. Only the two failures and
    // the unattempted guides should need another full-text request.
    const known=new Set([fast,late].flatMap(v=>v.asked.filter(id=>id!==v.fail)));
    assert.equal(known.size,14);
    let retry;
    for(let i=0;i<4;i++){
      // Put one success just beyond the first lookup window. It must wait
      // for a cache check even if there is room for more upstream calls.
      retry=await run({reverse:i%2===1,reorder:i===0});
      assert.deepEqual(retry.asked.filter(id=>known.has(id)),[],'already resolved guides were fetched again');
      for(const id of retry.asked)known.add(id);
      if(retry.body.retry==null)break;
      assert.equal(retry.body.retry,0);
    }
    assert.equal(known.size,30);
    assert.equal(retry.body.retry,undefined);
    assert.deepEqual(new Set(retry.body.articles.map(a=>a.id)),new Set(guides.slice(1).map(g=>'v'+g.pageid)));
    assert.equal((await run()).cache,'HIT');
  },edge);
});
