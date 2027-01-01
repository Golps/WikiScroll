const CACHE='wikiscroll-atlas-v224';
const SHELL=['/images/ui-icons.svg?v=5','/discovery.js?v=56','/about/','/about-page.js?v=2','/about.css?v=53','/about.js?v=50','/images/wordmark-dark.svg','/images/wordmark-light.svg','/images/favicon.ico?v=42','/images/apple-touch-icon.png?v=42','/images/icon-192.png?v=42','/images/icon-512.png?v=42','/lang.js?v=27','/i18n.js?v=61','/features.js?v=84','/webmcp.js?v=5','/','/app.js?v=197','/atlas.js?v=64','/manifest.json',/* ASTRO_STYLES */];
const DICTIONARIES=['/translations/es.js?v=25','/translations/fr.js?v=25','/translations/de.js?v=25','/translations/it.js?v=25','/translations/pt.js?v=25','/translations/ru.js?v=25','/translations/ja.js?v=25','/translations/zh.js?v=25','/translations/ar.js?v=25','/translations/hi.js?v=25','/translations/ko.js?v=25','/translations/nl.js?v=25','/translations/pl.js?v=25','/translations/he.js?v=25'];
const DIGESTS={/* SHELL_DIGESTS */};
// Wikimedia serves article images from both hosts (thumb.wikimedia.org since 2026).
const IMAGE_HOSTS=new Set(['upload.wikimedia.org','thumb.wikimedia.org']);
// Offline openings need one shard of each starter set (scripts/build-starter.mjs)
// in the reader's language. Install keeps the index; the page names its sets
// ('starter-sets'), and each set without a cached shard gets one random shard.
// Each device keeps its own random shard; a missing pool never blocks install.
const STARTER_INDEX='/data/starter/index.json';
async function starterData(path,response){
  if(!response?.ok)return null;
  const data=await response.clone().json().catch(()=>null);
  if(path===STARTER_INDEX)return data?.v===1&&data.sets&&typeof data.sets==='object'&&!Array.isArray(data.sets)?data:null;
  const source=path.match(/^\/data\/starter\/(wiki|how)-/)?.[1];
  return Array.isArray(data)&&data.some(card=>card?.id&&card.src===source)?data:null;
}
async function cacheStarterIndex(cache,previous){
  try{
    const response=previous?await previous.match(STARTER_INDEX):await fetch(STARTER_INDEX,{cache:'no-store'});
    const index=await starterData(STARTER_INDEX,response);
    if(index)await cache.put(STARTER_INDEX,response);
    return index;
  }catch{return null;}
}
// About can be the only open page across multiple upgrades. No reader will
// warm the replacement cache before activation deletes the previous one.
// Starter pools refresh independently of the shell. Keep one local fallback
// per set in the current index, preferring more recent writes.
async function installStarters(cache){
  let index=await cacheStarterIndex(cache);
  const kept=new Set();
  for(const name of (await caches.keys().catch(()=>[])).reverse()){
    if(name===CACHE||!/^wikiscroll-atlas-v\d+(-|$)/.test(name))continue;
    const previous=await caches.open(name).catch(()=>null);
    if(!previous)continue;
    index??=await cacheStarterIndex(cache,previous);
    if(!index)continue;
    for(const key of (await previous.keys().catch(()=>[])).reverse()){
      const {origin,pathname,search}=new URL(key.url);
      if(origin!==self.location.origin||search)continue;
      const set=pathname.match(/^\/data\/starter\/(wiki-[a-z]{2,3}-[1-5]|how-[a-z]{2,3})-\d{3}\.json$/)?.[1];
      if(!set||kept.has(set)||!(index.sets[set]>0))continue;
      try{
        const response=await previous.match(key);
        if(!await starterData(pathname,response))continue;
        await cache.put(pathname,response);
        kept.add(set);
      }catch{} // A cache miss or storage limit must not block a verified shell.
    }
  }
}
async function cacheStarterSets(sets){
  try{
    const cache=await caches.open(CACHE);
    const held=new Set((await cache.keys()).map(key=>new URL(key.url).pathname.match(/^\/data\/starter\/(.+)-\d{3}\.json$/)?.[1]).filter(Boolean));
    const missing=sets.filter(set=>typeof set==='string'&&/^(wiki|how)-[a-z]{2,3}(-[1-5])?$/.test(set)&&!held.has(set)).slice(0,6);
    if(!missing.length)return;
    const index=await cacheStarterIndex(cache)||await cache.match(STARTER_INDEX).then(r=>r?.json()).catch(()=>null);
    const wanted=missing.filter(set=>(index?.sets?.[set]|0)>0);
    await Promise.all(wanted.map(async set=>{
      const path=`/data/starter/${set}-${String(Math.floor(Math.random()*index.sets[set])).padStart(3,'0')}.json`;
      try{
        const response=await fetch(path);
        if(await starterData(path,response))await cache.put(path,response);
      }catch{}
    }));
  }catch{}
}
// The page's starter sets name the current interface language. Its dictionary
// can be saved even if the starter pool is unavailable.
const dictionaryFor=lang=>DICTIONARIES.find(url=>url.startsWith(`/translations/${lang}.js`));
const shellRequest=url=>new Request(url,{cache:'no-cache',integrity:DIGESTS[url]||''});
async function cacheDictionaries(sets){
  try{
    const cache=await caches.open(CACHE),langs=new Set(sets.map(set=>/^wiki-([a-z]{2,3})-/.exec(set)?.[1]).filter(Boolean));
    for(const url of [...langs].map(dictionaryFor).filter(Boolean))if(!await cache.match(url))await cache.add(shellRequest(url));
  }catch{}
}
async function usedDictionaries(){
  const used=new Set();
  for(const name of await caches.keys().catch(()=>[])){
    if(name===CACHE||!name.startsWith('wikiscroll-'))continue;
    // Before v197 every shell included all dictionaries. Only its wiki
    // shards tell us which languages the reader used. Later shells can
    // carry a dictionary through several updates without a single shard.
    const selective=Number(name.match(/^wikiscroll-atlas-v(\d+)(?:-|$)/)?.[1])>=197;
    const keys=await caches.open(name).then(cache=>cache.keys()).catch(()=>[]);
    for(const key of keys){
      const {origin,pathname}=new URL(key.url);
      if(origin!==self.location.origin)continue;
      const lang=pathname.match(/^\/data\/starter\/wiki-([a-z]{2,3})-[1-5]-\d{3}\.json$/)?.[1]
        ||(selective&&pathname.match(/^\/translations\/([a-z]{2,3})\.js$/)?.[1]);
      if(lang)used.add(lang);
    }
  }
  return [...used].map(dictionaryFor).filter(Boolean);
}
self.addEventListener('message',event=>{
  if(event.data?.type==='starter-sets'&&Array.isArray(event.data.sets))event.waitUntil?.(Promise.all([cacheStarterSets(event.data.sets),cacheDictionaries(event.data.sets)]));
});
// An update reaches the servers one after another, so for some seconds a file can
// still come from the release before, under its new address. Kept here, it would
// stay until the next update. So every file is asked for past the browser's own
// copies and has to match the digest from this build (scripts/astro-offline.mjs).
// The Worker adds to the pages, so they are checked by the scripts and styles
// they name. If anything is from another release, the install fails, the earlier
// version stays in charge, and the browser tries again on a later visit. Nothing
// is stored before that is settled: after a failed install that had stored files,
// WebKitGTK also lost everything the next one stored under the same name.
async function checkPage(url,response){
  const html=await response.clone().text();
  const other=[...html.matchAll(/(?:src|href)="(\/(?:_astro\/[^"]+|[^"?]+\.(?:js|css)\?v=\d+))"/g)].find(([,file])=>!SHELL.includes(file));
  if(!response.ok||other)throw Error(url+(other?' is from another release: '+other[1]:' answered '+response.status));
  // A 200 error page, the other route or a truncated shell can have no
  // unfamiliar assets. Require this page's entry script and complete body.
  const entry=SHELL.find(file=>file.startsWith(url==='/'?'/app.js?v=':'/about-page.js?v='));
  if(!entry||!html.includes(`src="${entry}"`)||!html.includes('</body>'))throw Error(url+' is incomplete');
}
async function cacheShell(cache){
  const pages=await Promise.all(SHELL.filter(url=>url.endsWith('/')).map(async url=>{
    const response=await fetch(url,{cache:'no-cache'});
    await checkPage(url,response);
    return [url,response];
  }));
  await cache.addAll([...SHELL.filter(url=>!url.endsWith('/')),...await usedDictionaries()].map(shellRequest));
  for(const [url,response] of pages)await cache.put(url,response);
}
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cacheShell(cache).then(()=>installStarters(cache))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('wikiscroll-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
// During a rollout the live page may already need the next loader or stylesheet.
// Keep the active worker's offline copy usable even if the new install fails.
async function savePage(cache,key,response){
  // A shared guide can include a photo for just that visit.
  if(/\bno-store\b/i.test(response.headers.get('Cache-Control')))return;
  if(SHELL.includes(key))await checkPage(key,response);
  await cache.put(key,response);
}
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(url.pathname.startsWith('/collection'))return;
  if(req.method!=='GET'||url.pathname.includes('/api.php')||url.pathname.includes('/api/rest_v1/')||url.pathname.startsWith('/api/')||url.hostname==='wikimedia.org'||url.hostname.endsWith('.wikimedia.org')&&!IMAGE_HOSTS.has(url.hostname))return;
  if(req.mode==='navigate'&&url.origin===self.location.origin){
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE).catch(()=>null);
      // Query parameters select cards inside the home app; distinct public
      // pages must keep their own offline document.
      const key=url.pathname==='/index.html'?'/':
        url.pathname==='/about'||url.pathname==='/about/index.html'?'/about/':url.pathname;
      const network=fetch(req).then(response=>{
        if(response.ok&&cache)event.waitUntil(savePage(cache,key,response.clone()).catch(()=>{}));
        return response;
      });
      event.waitUntil(network.catch(()=>{}));
      let timer;
      const winner=await Promise.race([network.catch(()=>null),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),2500);})]);
      clearTimeout(timer);
      // A server that answers with a failure (429 or 5xx) is treated like no
      // answer: the saved page opens, and the reader's cards still load from
      // the card library. Without a saved page the server's answer is shown.
      const failed=winner&&(winner.status===429||winner.status>=500);
      if(winner&&!failed)return winner;
      return await cache?.match(key).catch(()=>null)||winner||await network.catch(()=>new Response('Offline — reconnect to load WikiScroll.',{status:503,headers:{'Content-Type':'text/plain'}}));
    })());
    return;
  }
  // The starter pool is refreshed weekly without a new service worker: network
  // first, then this device's cached copy, or any cached shard of the same set.
  if(url.origin===self.location.origin&&url.pathname.startsWith('/data/starter/')){
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE).catch(()=>null);
      try{
        const response=await fetch(req);
        if(await starterData(url.pathname,response)){
          if(cache)event.waitUntil(cache.put(url.pathname,response.clone()).catch(()=>{}));
          return response;
        }
      }catch{}
      const exact=await cache?.match(url.pathname).catch(()=>null);if(exact)return exact;
      const set=url.pathname.match(/^\/data\/starter\/(.+)-\d{3}\.json$/)?.[1];
      const keys=set&&cache?await cache.keys().catch(()=>[]):[];
      const other=keys.find(key=>new URL(key.url).pathname.startsWith(`/data/starter/${set}-`));
      return other?await cache.match(other):new Response('',{status:503});
    })());
    return;
  }
  // The About film streams with range requests straight from the network; it is never cached.
  if(req.destination==='video'||url.pathname.startsWith('/media/'))return;
  const local=url.origin===self.location.origin;
  const image=IMAGE_HOSTS.has(url.hostname)&&req.destination==='image';
  if(!local&&!image)return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE).catch(()=>null),cached=await cache?.match(req).catch(()=>null);
    if(cached)return cached;
    try{
      // Wikimedia serves images with CORS headers. A CORS copy is cached at its
      // real size; an opaque one is charged several megabytes of storage quota
      // each, which could crowd out the reader's saved library.
      const response=image?await fetch(req.url,{mode:'cors',credentials:'omit'}).catch(()=>fetch(req)):await fetch(req);
      // no-store: a stylesheet standing in for one from another release (worker/index.js).
      // Dictionaries are kept only once they match their digest (cacheDictionaries).
      const stays=!/no-store/.test(response.headers.get('Cache-Control')||'')&&!(local&&url.pathname.startsWith('/translations/'));
      if(cache&&stays&&(response.ok||image&&response.type==='opaque')){
        event.waitUntil((async()=>{
          await cache.put(req,response.clone());
          if(image){const keys=await cache.keys();const images=keys.filter(k=>IMAGE_HOSTS.has(new URL(k.url).hostname));for(const key of images.slice(0,Math.max(0,images.length-80)))await cache.delete(key);}
        })().catch(()=>{}));
      }
      return response;
    }catch{return Response.error();}
  })());
});
