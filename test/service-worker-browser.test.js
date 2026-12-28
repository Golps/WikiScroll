import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {chrome,eventually,startBrowser} from './browser.js';

const languages=[
  {lang:'he',settings:'הגדרות',menu:'תפריט',about:'אודות WikiScroll',heading:'להפוך גלילה אינסופית לגילוי'},
  {lang:'de',settings:'Einstellungen',menu:'Menü',about:'Über WikiScroll',heading:'Mach aus Doomscrolling Entdeckungen'},
  {lang:'en',settings:'Settings',menu:'Menu',about:'About WikiScroll',heading:'Turn doomscrolling into discovery'},
];

test('Chrome keeps offline languages and an available starter through updates', {skip:!chrome&&'Chrome not installed',timeout:90000}, async t=>{
  const worker=await readFile('dist/sw.js','utf8');
  const base=worker.match(/^const CACHE='(wikiscroll-atlas-v\d+-[a-f0-9]+)';/m)[1];
  const dictionaries=JSON.parse(worker.match(/^const DICTIONARIES=(\[.*\]);/m)[1].replaceAll("'",'"'))
    .filter(path=>/^\/translations\/(de|he)\.js\?/.test(path)).sort();
  assert.equal(dictionaries.length,2);
  // v197 was the first selective cache. Only the built worker implementation runs.
  let release='wikiscroll-atlas-v197-0123456789ab',stale=false,offline=false,starterRequests=0;
  let pause,blocked=false,serveStarter=false;
  const index='/data/starter/index.json',shard='/data/starter/wiki-de-3-000.json';
  const starter={id:'w71',src:'wiki',title:'Beispiel',body:'Eine kurze Einführung in dieses Thema.',url:'https://de.wikipedia.org/wiki/Beispiel'};
  const kept=[];
  const requests=[];
  const {origin,run,send,events,exceptions}=await startBrowser(t,{intercept(req,res,path){
    // CDP's offline switch may only affect the page target. Deny the worker network access too.
    if(offline)return res.destroy();
    if(pause&&path==='/app.js'){
      blocked=true;
      return pause.promise;
    }
    if(path.startsWith('/data/starter/')){
      starterRequests++;
      if(serveStarter&&(path===index||path===shard)){
        const data=path===index?{v:1,sets:{'wiki-de-3':1}}:[starter];
        return res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(data));
      }
      return res.writeHead(503).end();
    }
    // Change only the cache name. Keep the build's real shell, URLs and integrity checks.
    const js={'Content-Type':'text/javascript','Cache-Control':'no-store'};
    if(path==='/sw.js')return res.writeHead(200,js).end(worker.replace(base,release));
    if(path.startsWith('/translations/'))requests.push(req.url);
    if(stale&&path==='/translations/he.js')return res.writeHead(200,js).end('// earlier release');
  }});
  const evaluate=expression=>run(expression,{awaitPromise:true});
  const keys=name=>evaluate(`caches.open('${name}').then(c=>c.keys()).then(keys=>keys.map(k=>k.url))`);
  async function checkRelease(name){
    assert.deepEqual(await evaluate('caches.keys()'),[name],'activation retires earlier caches');
    const urls=await keys(name);
    for(const path of ['/','/about/'])assert.ok(urls.includes(origin+path),name+' '+path);
    assert.deepEqual(urls.filter(u=>u.includes('/data/starter/')).sort(),kept);
    assert.deepEqual(urls.filter(u=>u.includes('/translations/')).sort(),dictionaries.map(path=>origin+path),name);
    if(name!==base)assert.deepEqual(requests.sort(),dictionaries,'each selected dictionary fetched once');
    requests.length=0;
  }

  await send('Network.setBlockedURLs',{urls:['https://*']});
  await send('Page.navigate',{url:origin+'/'});
  await eventually(()=>run("navigator.serviceWorker.controller?.state"),s=>s==='activated','Initial control',12000);
  assert.deepEqual(requests,[]);
  const select=lang=>run(`document.querySelector('#langBtn').click();document.querySelector('#langDd [data-c=${lang}]').click()`);
  const cached=(name,lang)=>eventually(()=>keys(name),urls=>urls.includes(origin+dictionaries.find(p=>p.includes('/'+lang+'.js'))),
    name+' saved '+lang);
  await select('he');
  await cached(release,'he');
  assert.ok(starterRequests>0,'starter pool was unavailable');

  async function update(name,{fail=false,switchLanguage=false}={}){
    const old=release;
    release=name;
    stale=fail;
    if(switchLanguage)pause=Promise.withResolvers();
    try{
      await evaluate(`(async()=>{
        window.previous=navigator.serviceWorker.controller;
        window.candidate=null;
        window.registration=await navigator.serviceWorker.getRegistration();
        registration.addEventListener('updatefound',()=>{window.candidate=registration.installing;},{once:true});
        await registration.update();
      })()`);
      if(switchLanguage){
        // addAll starts only after usedDictionaries has read the old cache.
        await eventually(()=>blocked,Boolean,'Install reached the reader script');
        await select('de');
        await cached(old,'de');
      }
    }finally{
      pause?.resolve();
      pause=null;
    }
    const state=await eventually(()=>run('window.candidate?.state'),s=>s==='activated'||s==='redundant','Worker '+name,12000);
    assert.equal(state,fail?'redundant':'activated',name);
    const active=fail?'previous':'candidate';
    await eventually(()=>run(`registration.active===${active} && navigator.serviceWorker.controller===${active} && ${active}.state==='activated'`),
      Boolean,'Active controller after '+name);
    if(switchLanguage)await cached(name,'de');
    if(!fail)await checkRelease(name);
  }
  await update(base,{switchLanguage:true});

  // No further reader messages can repair a failed migration between updates.
  await send('Page.navigate',{url:origin+'/about/?lang=en'});
  await eventually(()=>run('document.body?.classList.contains("about-page") && document.readyState==="complete"'),Boolean,'About loaded');
  await update(base+'-2');
  // The device acquires one real starter through the worker. The server
  // goes away again before the next two successful updates.
  serveStarter=true;
  await run("navigator.serviceWorker.controller.postMessage({type:'starter-sets',sets:['wiki-de-3']})");
  await eventually(()=>keys(release),urls=>urls.includes(origin+shard),'Cached German starter');
  serveStarter=false;
  kept.push(origin+index,origin+shard);
  await update(base+'-3');
  await update(base+'-4',{fail:true});
  assert.ok(requests.some(path=>path.startsWith('/translations/he.js?')),'stale Hebrew was served');
  if(await evaluate(`caches.has('${release}')`))assert.deepEqual(await keys(release),[],'no partial install');
  const hebrew=dictionaries.find(path=>path.includes('/he.js'));
  assert.equal(await evaluate(`fetch('${hebrew}').then(r=>r.text())`),await readFile('dist/translations/he.js','utf8'),
    'the previous controller still serves the verified dictionary while the server is stale');
  requests.length=0;
  await update(base+'-4'); // Same worker bytes, now with the correct dictionary.

  offline=true;
  await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  let documentResponse;
  events.on('Network.responseReceived',({type,response})=>{if(type==='Document')documentResponse=response;});
  // Read the localized control visible at this width, plus the direction of the
  // reading UI. The app deliberately leaves physical swipe directions alone.
  function readUI(){
    const about=document.body.classList.contains('about-page');
    const phone=matchMedia('(max-width: 767px)').matches;
    const region=document.querySelector(about?'main.about-copy':'#topicSheet');
    const control=document.querySelector(about?'main #aboutTitle':phone?'#burgerBtn':'#settingsBtn');
    return {
      lang:document.documentElement.lang,rtl:document.body.classList.contains('rtl-ui'),
      direction:getComputedStyle(region).direction,width:innerWidth,visible:control.checkVisibility({visibilityProperty:true}),
      text:about?control.textContent:phone?control.getAttribute('aria-label'):control.querySelector('span').textContent,
      label:about?document.title:document.querySelector(phone?'#burgerLangGrid .sel':'#langDd .sel')?.dataset.c,
    };
  }
  for(const [width,height,mobile] of [[1280,800,false],[390,844,true]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:mobile?2:1});
    await send('Emulation.setTouchEmulationEnabled',{enabled:mobile});
    for(const {lang,settings,menu,about,heading} of languages){
      await run(`localStorage.setItem('ws_settings',JSON.stringify({lang:'${lang}'}))`);
      for(const path of ['/','/about/']){
        const url=origin+path;
        for(const method of ['Page.navigate','Page.reload']){
          // A reload has the same URL and text. Never let the old document satisfy the wait.
          await run("localStorage.removeItem('ws_feed_reserves');window.leaving=true");
          documentResponse=null;
          await send(method,method==='Page.navigate'?{url}:{});
          const label=width+' '+lang+' '+method+' '+url;
          await eventually(()=>run(`!window.leaving && location.href===${JSON.stringify(url)} &&
            document.readyState==='complete' && !document.documentElement.classList.contains('i18n-pending') &&
            navigator.serviceWorker.controller?.state==='activated' && !navigator.onLine`),Boolean,label);
          assert.equal(documentResponse?.fromServiceWorker,true,label);
          if(lang==='de'&&path==='/'){
            await eventually(()=>run(`document.querySelector('#feed .card[data-id="w71"] .art-title')?.textContent`),
              text=>text===starter.title,'Offline starter '+label);
          }
          const ui=await run(`(${readUI})()`);
          assert.deepEqual(ui,{lang,rtl:lang==='he',direction:lang==='he'?'rtl':'ltr',width,visible:true,
            text:path==='/about/'?heading:mobile?menu:settings,label:path==='/about/'?about:lang},label);
        }
      }
    }
  }
  assert.deepEqual(exceptions,[]);
});
