import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';

const code=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
const compiled=readFileSync(new URL('../dist/sw.js',import.meta.url),'utf8');
const origin='https://wikiscroll.com';
const keyOf=request=>new URL(typeof request==='string'?request:request.url,origin).href;
function cacheStore(){
 const entries=new Map();
 return {
  entries,
  async match(request){return entries.get(keyOf(request))?.clone();},
  async put(request,response){entries.set(keyOf(request),response.clone());},
  async keys(){return [...entries.keys()].map(url=>({url}));},
  async delete(request){return entries.delete(keyOf(request));}
 };
}
function harness({cache=cacheStore(),open,fetcher}={}){
 const handlers=new Map();
 const scope={
  URL,Response,setTimeout,clearTimeout,
  self:{location:new URL(origin),addEventListener:(name,handler)=>handlers.set(name,handler)},
  caches:{open:open||(async()=>cache)},
  fetch:(request,init)=>fetcher(request,init)
 };
 vm.runInNewContext(compiled,scope,{filename:'sw.js'});
 return {
  cache,
  async request(path,{navigate=true,destination=''}={}){
   let response;const tasks=[];
   const request={url:new URL(path,origin).href,method:'GET',mode:navigate?'navigate':'cors',destination};
   handlers.get('fetch')({request,respondWith:promise=>{response=promise;},waitUntil:promise=>tasks.push(promise)});
   return {response:await response,done:()=>Promise.all(tasks)};
  }
 };
}
// Node's Request refuses the relative addresses that a browser accepts.
class ShellRequest{constructor(path,init){this.url=new URL(path,origin).href;Object.assign(this,init);}}
// The built service worker, installed from the given server. Like a browser's,
// addAll keeps nothing unless every answer is fine and matches its digest.
function installer(fetcher,earlier={}){
 const cache=cacheStore(),handlers=new Map(),state={cache,ready:false};
 cache.addAll=async requests=>{
  const answers=await Promise.all(requests.map(async request=>{
   const response=await fetcher(request),body=Buffer.from(await response.clone().arrayBuffer());
   if(!response.ok)throw TypeError(request.url+' answered '+response.status);
   if(request.integrity&&request.integrity!=='sha256-'+createHash('sha256').update(body).digest('base64'))throw TypeError(request.url+' does not match its digest');
   return [request,response];
  }));
  for(const [request,response] of answers)await cache.put(request,response);
 };
 vm.runInNewContext(compiled,{
  URL,Response,Request:ShellRequest,setTimeout,clearTimeout,caches:{open:async name=>earlier[name]||cache,keys:async()=>Object.keys(earlier)},fetch:fetcher,
  self:{location:new URL(origin),addEventListener:(name,handler)=>handlers.set(name,handler),skipWaiting:()=>{state.ready=true;}}
 },{filename:'sw.js'});
 cache.add=request=>cache.addAll([request]);
 state.message=async data=>{let work;handlers.get('message')({data,waitUntil:promise=>{work=promise;}});await work;};
 state.install=()=>{let work;handlers.get('install')({waitUntil:promise=>{work=promise;}});return work;};
 return state;
}

const built=path=>readFileSync(new URL('../dist'+path+(path.endsWith('/')?'index.html':''),import.meta.url));
test('an install keeps one complete release: a single file or page from another one stops it',async()=>{
 const home=built('/').toString(),about=built('/about/').toString(),style=home.match(/\/_astro\/[^"]+\.css/)[0];
 let replaced={};
 const sw=installer(async(request,init=request)=>{
  const path=new URL(keyOf(request)).pathname;
  if(!path.startsWith('/data/'))assert.equal(init.cache,'no-cache','the browser’s own copy may be from the release before');
  return path in replaced?replaced[path]():new Response(built(path));
 });
 const cases={
  'the script of the release before':[{'/app.js':()=>new Response(built('/app.js')+'\n// earlier')},/app\.js\?v=\d+ does not match its digest/],
  'a stylesheet standing in for this one':[{[style]:()=>new Response('.earlier{}',{headers:{'Cache-Control':'no-store'}})},/\.css does not match its digest/],
  'a stylesheet that is not there yet':[{[style]:()=>new Response(null,{status:404})},/\.css answered 404/],
  'a home page that fails to load':[{'/':()=>new Response('Temporarily unavailable',{status:503})},/^\/ answered 503/],
  'the home page of the release before':[{'/':()=>new Response(home.replace(style,'/_astro/reader.earlier.css'))},/^\/ is from another release: \/_astro\/reader\.earlier\.css/],
  'the About page of the release before':[{'/about/':()=>new Response(about.replace(/about-page\.js\?v=\d+/,'about-page.js?v=0'))},/^\/about\/ is from another release: \/about-page\.js\?v=0/]
 };
 for(const [name,[answers,message]] of Object.entries(cases)){
  replaced=answers;await assert.rejects(sw.install(),error=>message.test(error.message),name);
  assert.equal(sw.ready,false,name+': the earlier version stays in charge');assert.equal(sw.cache.entries.size,0,name+': nothing is stored');
 }
 // What the Worker and Cloudflare add to the page is no reason to refuse it.
 replaced={'/':()=>new Response(home.replace('</body>','<script src="/cdn-cgi/scripts/a1/email.min.js"></script><script defer src="https://static.cloudflareinsights.com/beacon.min.js"></script></body>'))};
 await sw.install();assert.equal(sw.ready,true,'the next visit tries again');
 for(const file of [style,...home.match(/\/[a-z0-9-]+\.js\?v=\d+/g),'/','/about/'])assert.ok(await sw.cache.match(file),file);
});

const held=sw=>[...sw.cache.entries.keys()].map(url=>url.match(/translations\/(\w+)\.js/)?.[1]).filter(Boolean).sort();
const dictionaries=code.match(/\/translations\/\w+\.js\?v=\d+/g);

test('a device keeps only the dictionaries its reader uses',async()=>{
 let stale=false;
 const server=async request=>{const path=new URL(keyOf(request)).pathname;return new Response(stale&&path==='/translations/de.js'?'earlier':built(path));};
 const first=installer(server);await first.install();
 assert.deepEqual(held(first),[],'an install downloads no dictionary');
 stale=true;await first.message({type:'starter-sets',sets:['wiki-de-1']});
 assert.deepEqual(held(first),[],'one from another release is not kept');
 stale=false;await first.message({type:'starter-sets',sets:['wiki-de-1','wiki-de-2','how-de']});
 assert.deepEqual(held(first),['de']);
 await first.message({type:'starter-sets',sets:['wiki-en-1','../x']});assert.deepEqual(held(first),['de']);
});

test('a dictionary survives missing starter shards and two updates without a page visit',async()=>{
 const server=async request=>{
  const path=new URL(keyOf(request)).pathname;
  return path.startsWith('/data/starter/')?new Response(null,{status:503}):new Response(built(path));
 };
 const first=installer(server);await first.install();
 await first.message({type:'starter-sets',sets:['wiki-he-3']});
 assert.deepEqual(held(first),['he']);
 const next=installer(server,{'wikiscroll-atlas-v197-0123456789ab':first.cache});await next.install();
 assert.deepEqual(held(next),['he']);
 const last=installer(server,{'wikiscroll-atlas-v198-abcdef012345':next.cache});await last.install();
 assert.deepEqual(held(last),['he']);
 const offline=harness({cache:last.cache,fetcher:async()=>{throw Error('offline');}});
 const url=dictionaries.find(path=>path.startsWith('/translations/he.js?'));
 const {response}=await offline.request(url,{navigate:false,destination:'script'});
 assert.equal(await response.text(),built('/translations/he.js').toString());
});

test('the open reader resends its language if it changed during installation or while offline',async()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const registration={},messages=[],sw=new EventTarget(),window=new EventTarget();
 sw.register=async()=>registration;
 sw.ready=Promise.resolve(registration);
 const worker=name=>({postMessage:data=>messages.push([name,data.sets[0]])});
 const reader=vm.createContext({window,navigator:{serviceWorker:sw},curLang:'he',LIBRARY_LANGS:new Set(['he','de']),voyageLang:l=>l});
 vm.runInContext(app.slice(app.indexOf('// ── SERVICE WORKER'),app.indexOf('// ── NETWORK'))+
  app.slice(app.indexOf('function starterSets('),app.indexOf('async function starterJSON(')),reader);
 registration.active=sw.controller=worker('first');
 reader.warmStarterPool();
 await sw.ready;
 sw.dispatchEvent(new Event('controllerchange'));
 await sw.ready;
 assert.deepEqual(messages,[['first','wiki-he-1']],'the initial claim does not duplicate the warmup');
 // The installing worker already scanned the cache when the reader chose German.
 reader.curLang='de';
 reader.warmStarterPool();
 await sw.ready;
 registration.active=sw.controller=worker('next');
 sw.dispatchEvent(new Event('controllerchange'));
 await sw.ready;
 assert.deepEqual(messages.slice(1),[['first','wiki-de-1'],['next','wiki-de-1']]);
 reader.curLang='he';
 window.dispatchEvent(new Event('online'));
 await sw.ready;
 assert.deepEqual(messages.at(-1),['next','wiki-he-1']);
});

test('updates use legacy shards and check each selected dictionary against the new release',async()=>{
 const legacy=cacheStore(),recent=cacheStore();
 const unreadable={async keys(){throw Error('cache unavailable');}};
 for(const path of dictionaries)await legacy.put(path,new Response('preinstalled'));
 for(const lang of ['en','de'])await legacy.put(`/data/starter/wiki-${lang}-3-001.json`,Response.json([]));
 for(const path of ['/translations/he.js?v=1','/translations/he.js?v=2','/translations/xx.js?v=1','https://other.test/translations/fr.js']){
  await recent.put(path,new Response('old'));
 }
 let stale=true;
 const requested=[];
 const sw=installer(async request=>{
  const url=new URL(keyOf(request));
  if(url.pathname.startsWith('/translations/')){
   assert.equal(request.cache,'no-cache');
   requested.push(url.pathname+url.search);
  }
  return new Response(stale&&url.pathname==='/translations/he.js'?'stale':built(url.pathname));
 },{'wikiscroll-atlas-v196-abcdef012345':legacy,'wikiscroll-atlas-v197-0123456789ab':unreadable,'wikiscroll-atlas-v197':recent});
 await assert.rejects(sw.install(),/he\.js\?v=\d+ does not match its digest/);
 assert.equal(sw.ready,false);assert.equal(sw.cache.entries.size,0);
 stale=false;requested.length=0;await sw.install();
 assert.deepEqual(requested.sort(),dictionaries.filter(path=>/\/(de|he)\.js/.test(path)).sort());
 assert.deepEqual(held(sw),['de','he']);
});

test('a stylesheet standing in for one from another release is used once and not kept',async()=>{
 let answer=()=>new Response('earlier design',{headers:{'Cache-Control':'no-store'}});
 const sw=harness({fetcher:async()=>answer()});
 const ask=async()=>{const result=await sw.request('/_astro/reader.next.css',{navigate:false,destination:'style'});await result.done();return result.response.text();};
 assert.equal(await ask(),'earlier design');assert.equal(sw.cache.entries.size,0);
 answer=()=>new Response('its own design',{headers:{'Cache-Control':'public, max-age=31536000, immutable'}});
 assert.equal(await ask(),'its own design');assert.equal(sw.cache.entries.size,1);
});

test('offline About and home documents stay separate, including article deep links',async()=>{
 const home=built('/').toString(),about=built('/about/').toString();
 let offline=false;
 const sw=harness({fetcher:async request=>{
  if(offline)throw Error('offline');
  return new Response(new URL(request.url).pathname==='/about/'?about:home);
 }});
 for(const path of ['/','/about/']){
  const result=await sw.request(path);assert.equal(result.response.status,200);await result.done();
 }
 assert.deepEqual(new Set(sw.cache.entries.keys()),new Set([origin+'/',origin+'/about/']));
 offline=true;
 for(const [path,body] of [['/',home],['/?a=w12&lang=he',home],['/index.html',home],['/about/',about],['/about?lang=he',about],['/about/index.html',about]]){
  const result=await sw.request(path);assert.equal(await result.response.text(),body,path);await result.done();
 }
});

test('a shared guide photo stays out of the offline homepage',async()=>{
 const cache=cacheStore(),home=built('/').toString();
 await cache.put('/',new Response(home));
 const guide=home.replace('<head>','<head data-guide-photo-ja-v3977="photo">');
 assert.notEqual(home,guide);
 const sw=harness({cache,fetcher:async()=>new Response(guide,{headers:{'Cache-Control':'private, no-store'}})});
 const result=await sw.request('/?a=v3977&lang=ja');
 assert.equal(await result.response.text(),guide);await result.done();
 assert.equal(await (await cache.match('/')).text(),home);
});

test('a live page from another release cannot replace the working offline page',async()=>{
 const loader=code.match(/\/lang\.js\?v=\d+/)[0];
 for(const path of ['/','/about/']){
  const cache=cacheStore(),current=built(path).toString();
  await cache.put(path,new Response('original'));
  let html=current;
  const sw=harness({cache,fetcher:async()=>{if(!html)throw Error('offline');return new Response(html);}});
  for(const page of [current,current.replace(loader,'/lang.js?v=0'),'<link href="/_astro/another.css">'+current]){
   html=page;
   const live=await sw.request(path+'?lang=he');
   assert.equal(await live.response.text(),page,'always show the live answer');
   await live.done();
   html=null;
   const offline=await sw.request(path);
   assert.equal(await offline.response.text(),current,path+' keeps the latest compatible page');
  }
 }
});

test('a 200 placeholder, wrong page or incomplete shell cannot become the offline reader or About page', async()=>{
 for(const path of ['/','/about/']){
  const current=built(path).toString(),other=built(path==='/'?'/about/':'/').toString();
  const incomplete=current.replace(/<script[^>]*src="\/(?:app|about-page)\.js\?v=\d+"[^>]*><\/script>/,'');
  const cache=cacheStore();
  await cache.put(path,new Response(current));
  const offline=harness({cache,fetcher:async()=>{throw Error('offline');}});
  for(const body of ['','<html><body>Try again later</body></html>',other,incomplete,current.split('</body>')[0]]){
   const server=async request=>{
    const key=new URL(keyOf(request)).pathname;
    return new Response(key===path?body:built(key));
   };
   const update=installer(server);
   await assert.rejects(update.install(),/incomplete/,path);
   assert.equal(update.ready,false);
   assert.equal(update.cache.entries.size,0);
   const live=await harness({cache,fetcher:server}).request(path+'?lang=he');
   assert.equal(await live.response.text(),body,'the live response is unchanged');
   await live.done();
   const reload=await offline.request(path);
   assert.equal(await reload.response.text(),current,path+' keeps the usable page');
   await reload.done();
  }
 }
});

test('an uncached offline page does not receive the home document',async()=>{
 const cache=cacheStore();await cache.put('/',new Response('Discovery reader'));
 const sw=harness({cache,fetcher:async()=>{throw Error('offline');}});
 const result=await sw.request('/about/');
 assert.equal(result.response.status,503);assert.match(await result.response.text(),/reconnect/);await result.done();
});

test('quota failures do not replace successful navigation or asset responses',async()=>{
 const cache=cacheStore(),home=built('/').toString();await cache.put('/',new Response('Older homepage'));
 const writes=[];
 cache.put=async key=>{writes.push(keyOf(key));throw Error('QuotaExceededError');};
 const sw=harness({cache,fetcher:async request=>new Response(new URL(request.url).pathname==='/'?home:'Current styles')});
 const page=await sw.request('/');assert.equal(await page.response.text(),home);await page.done();
 assert.deepEqual(writes,[origin+'/']);
 const asset=await sw.request('/_astro/reader.updated.css',{navigate:false,destination:'style'});
 assert.equal(asset.response.status,200);assert.equal(await asset.response.text(),'Current styles');await asset.done();
});

test('unavailable cache storage and failed cache reads still deliver network responses',async()=>{
 for(const operation of ['open','match']){
  const cache=cacheStore();if(operation==='match')cache.match=async()=>{throw Error('storage unavailable');};
  const sw=harness({cache,open:operation==='open'?async()=>{throw Error('storage unavailable');}:undefined,fetcher:async()=>new Response('Live content')});
  for(const [path,navigate] of [['/',true],['/_astro/reader.test.css',false]]){
   const result=await sw.request(path,{navigate});assert.equal(await result.response.text(),'Live content');await result.done();
  }
 }
});

test('slow cache persistence does not delay a successful network response',async()=>{
 let finish;const pending=new Promise(resolve=>{finish=resolve;});
 const cache=cacheStore(),home=built('/').toString(),writes=[];
 cache.put=key=>{writes.push(keyOf(key));return pending;};
 const sw=harness({cache,fetcher:async request=>new Response(new URL(request.url).pathname==='/'?home:'Available now')});
 let timer;
 try{
  const requests=Promise.all([sw.request('/'),sw.request('/app.js',{navigate:false,destination:'script'})]);
  const result=await Promise.race([requests,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),100);})]);
  assert.ok(result,'Responses must not wait for cache persistence');
  assert.deepEqual(await Promise.all(result.map(item=>item.response.text())),[home,'Available now']);
  finish();await Promise.all(result.map(item=>item.done()));
  assert.deepEqual(writes.sort(),[origin+'/',origin+'/app.js']);
 }finally{clearTimeout(timer);finish();}
});

test('article images from both Wikimedia image hosts stay available offline',async()=>{
 let offline=false;
 const sw=harness({fetcher:async()=>{if(offline)throw Error('offline');return new Response('image bytes',{headers:{'Content-Type':'image/jpeg'}});}});
 const images=['https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a9/Example.jpg/640px-Example.jpg','https://upload.wikimedia.org/wikipedia/commons/thumb/b/b0/Other.jpg/640px-Other.jpg'];
 for(const url of images){const result=await sw.request(url,{navigate:false,destination:'image'});await result.done();}
 offline=true;
 for(const url of images){const result=await sw.request(url,{navigate:false,destination:'image'});assert.equal(await result.response.text(),'image bytes',url);await result.done();}
});

test('article images are cached as CORS copies, not opaque responses that inflate storage use',async()=>{
 const calls=[];
 const sw=harness({fetcher:async(request,init)=>{calls.push({request,init});return new Response('image bytes',{headers:{'Content-Type':'image/jpeg'}});}});
 const url='https://upload.wikimedia.org/wikipedia/commons/thumb/b/b0/Other.jpg/640px-Other.jpg';
 const result=await sw.request(url,{navigate:false,destination:'image'});await result.done();
 assert.equal(calls[0].request,url);assert.equal(calls[0].init.mode,'cors');assert.equal(calls[0].init.credentials,'omit');
 assert.ok(sw.cache.entries.has(url));
 let fallback=0;
 const plain=harness({fetcher:async(request,init)=>{if(init)throw TypeError('CORS blocked');fallback++;return new Response('opaque bytes');}});
 const second=await plain.request(url,{navigate:false,destination:'image'});
 assert.equal(await second.response.text(),'opaque bytes','an image without CORS headers still loads');assert.equal(fallback,1);
});

test('starter pool shards refresh from the network and fall back to any cached shard of the same set offline',async()=>{
 let offline=false;const cache=cacheStore();
 await cache.put('/data/starter/wiki-en-4-002.json',Response.json([{id:'w42'}]));
 const sw=harness({cache,fetcher:async request=>{if(offline)throw TypeError('offline');return Response.json([{id:'w1',src:'wiki',url:keyOf(request)}]);}});
 let result=await sw.request('/data/starter/wiki-en-4-000.json',{navigate:false});await result.done();
 assert.equal((await result.response.json())[0].id,'w1','online reads the current pool');
 offline=true;
 result=await sw.request('/data/starter/wiki-en-4-000.json',{navigate:false});
 assert.equal((await result.response.json())[0].id,'w1','offline reads the copy saved from the network');
 result=await sw.request('/data/starter/wiki-en-4-001.json',{navigate:false});
 const body=await result.response.json();assert.ok(['w1','w42'].includes(body[0].id),'another shard of the same set');
 result=await sw.request('/data/starter/wiki-en-5-000.json',{navigate:false});
 assert.equal(result.response.status,503,'never a shard of another depth');
});
test('install keeps the starter index, and the page’s language sets each get one random shard',async()=>{
 const cache=cacheStore(),handlers=new Map(),fetched=[];
 const scope={URL,Response,Request:ShellRequest,setTimeout,clearTimeout,caches:{open:async()=>cache,keys:async()=>[]},
  self:{location:new URL(origin),addEventListener:(name,handler)=>handlers.set(name,handler),skipWaiting:()=>{}},
  fetch:async request=>{const path=new URL(typeof request==='string'?request:request.url,origin).pathname;fetched.push(path);if(path.endsWith('/'))return new Response(built(path));return path==='/data/starter/index.json'?Response.json({v:1,sets:{'wiki-en-1':3,'wiki-de-1':2,'wiki-de-2':0,'how-de':2,'how-en':2}}):Response.json(path.includes('/how-')?[{id:'v7',src:'how'}]:[{id:'w4',src:'wiki'}]);}};
 cache.addAll=async()=>{};cache.add=async request=>{const r=await scope.fetch(request);await cache.put(request,r);};
 vm.runInNewContext(compiled,scope,{filename:'sw.js'});
 let work;handlers.get('install')({waitUntil:p=>{work=p;}});await work;
 assert.deepEqual(fetched.filter(path=>path.startsWith('/data/')),['/data/starter/index.json'],'install downloads no shards');
 assert.ok(await cache.match('/data/starter/index.json'));
 const send=async sets=>{let done;handlers.get('message')({data:{type:'starter-sets',sets},waitUntil:p=>{done=p;}});await done;};
 await send(['wiki-de-1','wiki-de-2','how-de','../x','wiki-en-1x']);
 const shards=fetched.filter(p=>/-\d{3}\.json$/.test(p));
 assert.equal(shards.length,2);assert.ok(shards.some(p=>/^\/data\/starter\/wiki-de-1-00[01]\.json$/.test(p)));assert.ok(shards.some(p=>/^\/data\/starter\/how-de-00[01]\.json$/.test(p)),'only the named, existing sets; never English');
 const before=fetched.length;await send(['wiki-de-1','how-de']);
 assert.equal(fetched.length,before,'a set this device already holds is not downloaded again');
});

test('a server failure on a page opens the saved copy; without one the server answer is shown',async()=>{
 for(const status of [429,500,503]){
  const cache=cacheStore();await cache.put('/',new Response('Saved reader'));
  const sw=harness({cache,fetcher:async()=>new Response('Server error page',{status})});
  const saved=await sw.request('/?a=w12');
  assert.equal(saved.response.status,200,String(status));assert.equal(await saved.response.text(),'Saved reader');await saved.done();
  assert.equal(await (await cache.match('/')).text(),'Saved reader','a failure never replaces the saved page');
  const bare=await sw.request('/about/');
  assert.equal(bare.response.status,status);assert.equal(await bare.response.text(),'Server error page');await bare.done();
 }
 const cache=cacheStore();await cache.put('/',new Response('Saved reader'));
 const sw=harness({cache,fetcher:async()=>new Response('Not found',{status:404})});
 const missing=await sw.request('/');assert.equal(missing.response.status,404,'other answers pass through');await missing.done();
});

test('a cached starter still opens offline after consecutive shell updates without a reader visit',async()=>{
 const index='/data/starter/index.json',shard='/data/starter/wiki-de-3-000.json';
 const cards=[{id:'w71',src:'wiki',title:'Beispiel',body:'Eine kurze Einführung in dieses Thema.',url:'https://de.wikipedia.org/wiki/Beispiel'}];
 let unavailable=false;
 const server=async request=>{
  const path=new URL(keyOf(request)).pathname;
  if(!path.startsWith('/data/starter/'))return new Response(built(path));
  if(unavailable)return new Response(null,{status:503});
  if(path===index)return Response.json({v:1,sets:{'wiki-de-3':1}});
  return path===shard?Response.json(cards):new Response(null,{status:404});
 };
 const first=installer(server);await first.install();
 await first.message({type:'starter-sets',sets:['wiki-de-3']});
 assert.ok(await first.cache.match(shard));
 // Only About is open. No reader sends starter-sets to the new workers.
 const next=installer(server,{'wikiscroll-atlas-v197-0123456789ab':first.cache});await next.install();
 unavailable=true;
 const last=installer(server,{'wikiscroll-atlas-v198-abcdef012345':next.cache});await last.install();
 for(const worker of [next,last]){
  assert.ok(worker.ready);
  const offline=harness({cache:worker.cache,fetcher:async()=>{throw TypeError('offline');}});
  const read=async path=>(await offline.request(path,{navigate:false})).response;
  assert.equal((await (await read(index)).json()).sets['wiki-de-3'],1);
  const copy=await read(shard);assert.equal(copy.status,200);
  assert.deepEqual(await copy.json(),cards);
  assert.equal((await read('/data/starter/wiki-de-4-000.json')).status,503);
 }
});

test('a shell update keeps one usable starter per current set and ignores bad or retired entries',async()=>{
 const old=cacheStore(),prefix='/data/starter/',cards=[{id:'v7',src:'how'}];
 for(const path of ['how-de-000.json','how-de-001.json','how-de-002.json','how-fr-000.json']){
  await old.put(prefix+path,path==='how-de-002.json'?new Response('<html>'):Response.json(cards));
 }
 await old.put('https://other.test'+prefix+'how-he-000.json',Response.json(cards));
 await old.put(prefix+'index.json',Response.json({v:1,sets:{'how-de':3,'how-fr':1}}));
 const sw=installer(async request=>{
  const path=new URL(keyOf(request)).pathname;
  return path===prefix+'index.json'?Response.json({v:1,sets:{'how-de':2,'how-he':1}}):new Response(built(path));
 },{'wikiscroll-atlas-v207-deadbeef':old});
 await sw.install();
 const kept=[...sw.cache.entries.keys()].filter(url=>url.includes(prefix)&&!url.endsWith('index.json'));
 assert.equal(kept.length,1);
 assert.match(kept[0],/\/how-de-00[01]\.json$/);
 assert.deepEqual(await (await sw.cache.match(kept[0])).json(),cards);
});

test('a 200 HTML response cannot replace the offline starter index or cards',async()=>{
 const cache=cacheStore(),index='/data/starter/index.json',shard='/data/starter/wiki-de-3-000.json';
 const sw=harness({cache,fetcher:async()=>new Response('<html>Unavailable</html>')});
 for(const [path,data] of [[index,{v:1,sets:{'wiki-de-3':1}}],[shard,[{id:'w1',src:'wiki'}]]]){
  await cache.put(path,Response.json(data));
  const result=await sw.request(path,{navigate:false});await result.done();
  assert.deepEqual(await result.response.json(),data);
  assert.deepEqual(await (await cache.match(path)).json(),data);
 }
});
