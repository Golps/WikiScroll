'use strict';
const {chromium,webkit,devices}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const engine=process.argv[2],target=process.argv[3]||'public',live=target==='public',origin=live?'https://wikiscroll.com':'http://127.0.0.1:8787';
const device=engine==='chromium'?devices['Pixel 7']:devices['iPhone 15 Pro'];
const hash=buf=>createHash('sha256').update(buf).digest('hex');
const round=n=>Math.round(n);
const log=(k,v)=>console.log(k,JSON.stringify(v));
const pic='<svg xmlns="http://www.w3.org/2000/svg" width="960" height="640"><path fill="#9ae" d="M0 0H960V640H0z"/><path fill="#472" d="M0 420L320 130L650 350L810 175L960 340V640H0z"/></svg>';
const body='A stone bridge crosses the river in a valley between two mountains. A small town grew beside the lake where the ferry once docked. The hills above it support broad areas of mixed woodland. A marked trail leads visitors through the forest to a bluff above the town. ';
let payload;
function bitmap(){
 if(payload)return payload;
 const z=require('node:zlib'),u32=n=>{let b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
 const chunk=(tag,bytes)=>{const packet=Buffer.concat([Buffer.from(tag),bytes]);return Buffer.concat([u32(bytes.length),packet,u32(z.crc32(packet))])};
 const w=1800,h=1200,rows=Buffer.alloc(h*(w*3+1));for(let i=0;i<h;i++)rows.fill(45+i%185,i*(w*3+1)+1,(i+1)*(w*3+1));
 payload=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([u32(w),u32(h),Buffer.from([8,2,0,0,0])])),chunk('IDAT',z.deflateSync(rows,{level:1})),chunk('IEND',Buffer.alloc(0))]);
 return payload;
}
const wait=ms=>new Promise(done=>setTimeout(done,ms));
const options=(w,h,motion='no-preference',serviceWorkers='block')=>({...device,viewport:{width:w,height:h},screen:{width:w,height:h},deviceScaleFactor:1,isMobile:true,hasTouch:true,locale:'en-US',reducedMotion:motion,serviceWorkers});
let browser;
function serverConfig(mode='steady'){return {mode,requests:[],external:0,stash:new Map(),serial:0}}
function row(i,lang='en',travel=false,cfg={}){
  const book=travel?'wikivoyage':'wikipedia',s=String(i).padStart(5,'0');
  return {id:(travel?'v':'w')+i,title:(cfg.long?'A very long title about islands, bridges, mountains, waterways and forests on the distant shore of ':'Lake ')+s,src:travel?'how':'wiki',body:body.repeat(cfg.long||cfg.longText?16:3),
     img:cfg.noPhoto?'':'https://upload.wikimedia.org/wikipedia/commons/a/aa/Test'+s+'.svg',url:'https://'+lang+'.'+book+'.org/wiki/Example_'+i};
}
async function serve(ctx,cfg){
 await ctx.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname;
   const json=(data,status=200)=>route.fulfill({json:data,status,headers:{'access-control-allow-origin':'*'}});
   try{
     if(req.method()!=='GET')return route.abort();
     if(url.origin==='https://cards.wikiscroll.com'){
       let [,v,lang,build,set,number]=p.split('/');
       cfg.requests.push([Date.now(),p]);
       if(build==='current.json'){
         if(cfg.manifestDelay)await wait(cfg.manifestDelay);
         return json({v:1,build:'20261213',base:'20261213/',sets:{['wiki-'+lang+'-3']:20,['how-'+lang]:20},tripStyles:2});
       }
       const k=++cfg.serial,n=cfg.count?cfg.count(k):100;
       const data=Array.from({length:n},(_,i)=>row(10000+k*100+i,lang,set?.startsWith('how-'),cfg));
       if(cfg.shardDelay)await wait(cfg.shardDelay(k));if(cfg.gate&&k===2)await cfg.gate;(cfg.served??=[]).push(k);
       return json(data);
     }
     if(url.hostname==='upload.wikimedia.org'||url.hostname==='thumb.wikimedia.org'){
       if(cfg.imageDelay)await wait(cfg.imageDelay(p));if(cfg.imageGate)await cfg.imageGate; if(cfg.decode)return route.fulfill({contentType:'image/png',body:bitmap(),headers:{'access-control-allow-origin':'*'}});
       return route.fulfill({contentType:'image/svg+xml',body:pic,headers:{'access-control-allow-origin':'*'}});
     }
     if(url.origin!==origin)return route.abort();
     if(p==='/api/today')return json({matches:{},seeds:[]});
     if(p.startsWith('/api/'))return json({},503);
     if(p==='/data/starter/index.json')return json({sets:{'wiki-en-3':1,'how-en':1}});
     if(p.startsWith('/data/starter/')){
       if(cfg.starterDelay)await wait(cfg.starterDelay);
       return json(cfg.starter?Array.from({length:25},(_,i)=>row(80000+i,'en',false,cfg)):[]);
     }
     if(live){
       if(!(p==='/'||p==='/manifest.json'||/^\/[a-z0-9_.-]+\.js$/i.test(p)||/^\/(?:_astro|images|translations|fonts)\//.test(p)))return route.abort();
       if(cfg.stash.has(url.href))return route.fulfill(cfg.stash.get(url.href));
       cfg.external++;
       return route.continue();
     }
     const root=path.resolve(target),file=path.resolve(root,'.'+(p==='/'?'/index.html':p));
     if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.abort();
     return route.fulfill({path:file});
   }catch(e){return route.abort().catch(()=>{})}
 });
}
async function setup(ctx,cfg){
 await serve(ctx,cfg);
 const page=await ctx.newPage();
 page.setDefaultTimeout(10000);
 let errs=[],assets={},used=[];
 page.on('pageerror',err=>{errs.push(err.name);console.log('PAGE_ERROR',err.name,err.message.slice(0,84))});
 if(live)page.on('response',r=>{
   const u=new URL(r.url());
   if(u.origin!==origin||u.pathname.startsWith('/api/')||u.pathname.startsWith('/data/'))return;
   if(!r.ok())return;
   used.push((async()=>{
      const bytes=await r.body(),ct=r.headers()['content-type'];
      if(!ct)return;
      if(u.pathname.endsWith('.js')||u.pathname.endsWith('.css'))assets[u.pathname+u.search]=hash(bytes);
      if(!cfg.stash.has(u.href))cfg.stash.set(u.href,{contentType:ct,body:bytes,status:200});
   })().catch(()=>{}));
 });
 const cdp=engine==='chromium'?await ctx.newCDPSession(page):null;
 const open=async(reload=false,minimum=3)=>{
   const doc=await (reload?page.reload({waitUntil:'domcontentloaded'}):page.goto(origin+'/',{waitUntil:'domcontentloaded',timeout:24000}));
   assert.equal(doc.status(),200);assert.equal(page.url(),origin+'/');
   await page.locator('#feed .card[data-id]').nth(minimum-1).waitFor({state:'attached'});
   await page.evaluate(()=>document.fonts.ready.then(()=>true));await page.waitForTimeout(230);
   if(live)await Promise.allSettled(used);
 };
 return {ctx,page,cfg,cdp,open,errs,assets};
}
async function inspect(s){
 const {page}=s;
 const x=await page.evaluate(()=>{const c=getCurrentFeedCard(),feed=document.getElementById('feed'),b=c.querySelector('.art-body'),p=c.querySelector('.panel'),css=getComputedStyle(feed);
 return {app:document.querySelector('script[src*="/app.js"]')?.getAttribute('src'),atlas:document.querySelector('script[src*="/atlas.js"]')?.getAttribute('src'),
  actions:[...c.querySelectorAll('button,[role=button]')].map(v=>[v.getAttribute('aria-label')||v.innerText.trim(),v.tagName]).slice(0,10),skip:document.querySelectorAll('button[id*=skip i],[role="button"][aria-label*="skip" i]').length,skipPointer:getComputedStyle(c.querySelector('.skip-ind')).pointerEvents,
  viewport:[innerWidth,innerHeight],feed:[css.touchAction,css.scrollSnapType,css.overflowY],card:getComputedStyle(c).scrollSnapStop,panel:[getComputedStyle(p).overflowY,p.scrollHeight,p.clientHeight],excerpt:[getComputedStyle(b).overflowY,b.clientHeight,b.scrollHeight],defaultScroll:document.scrollingElement.scrollTop,match:matchMedia('(prefers-reduced-motion:reduce)').matches};
 });
 log('INSPECT',x);return x;
}
async function installTrace(s){
 await s.page.evaluate(()=>{
  const f=document.getElementById('feed'),ptr=document.getElementById('ptrIndicator');
  const id=c=>c?.dataset.id||'-',top=c=>c?Math.round(c.getBoundingClientRect().top-f.getBoundingClientRect().top):null;
  let base=0,first,next,uid=0,armed=false,af=0,moving=false,last;
  const nodes=new WeakMap(),names=new WeakMap(),uidFor=c=>{if(!c)return null;if(!nodes.has(c))nodes.set(c,++uid);return nodes.get(c)};
  const current=()=>getCurrentFeedCard();
  const stamp=()=>Math.round(performance.now()-base);
  const quick=()=>[id(current()),Math.round(f.scrollTop),+feedMotionLocked,fillGeneration];
  const state=()=>{const c=current(),list=Array.from(f.querySelectorAll('.card[data-id]'));return {id:id(c),next:id(c?.nextElementSibling),third:id(c?.nextElementSibling?.nextElementSibling),pos:list.indexOf(c),count:list.length,queue:queue.length,at:Math.round(f.scrollTop),top:top(c),locked:feedMotionLocked,gen:fillGeneration,likes:JSON.parse(localStorage.ws_liked||'[]').map(a=>a.id),connected:first?.isConnected,nonce:uidFor(c)}};
  const emit=(key,...vs)=>{if(armed)T.events.push([stamp(),key,...vs])};
  const T=window.traceWS={state,events:[],frames:[],warnings:[],long:[],mark:key=>emit(key,...quick()),start(){
    first=current();next=first.nextElementSibling;base=performance.now();armed=true;moving=false;last=null;
    T.events=[];T.frames=[];T.long=[];T.warnings=[];T.origin=state();
    for(const c of f.querySelectorAll('.card[data-id]')){uidFor(c);names.set(c,[id(c),c.querySelector('.art-title')?.textContent])}
    emit('start',...quick());cancelAnimationFrame(af);af=requestAnimationFrame(monitor);
  },stop(){
    cancelAnimationFrame(af);armed=false;
    return {a:T.origin,b:state(),events:T.events,frames:T.frames,warnings:T.warnings,long:T.long};
  }};
  function monitor(){
    if(!armed)return;
    const a=current(),ft=f.getBoundingClientRect(),hit=document.elementFromPoint(innerWidth*.5,innerHeight*.48)?.closest('.card');
    const row=[stamp(),id(a),id(hit),Math.round(f.scrollTop),top(first),top(next),+feedMotionLocked,fillGeneration];
    T.frames.push(row);
    if(!last||row[1]!==last[1]||row[6]!==last[6]||row[7]!==last[7])emit('frame',...row.slice(1));
    last=row;af=requestAnimationFrame(monitor);
  }
  new MutationObserver(records=>{
    if(!armed)return;
    const removed=records.flatMap(r=>[...r.removedNodes]).filter(n=>n.dataset?.id);
    const added=records.flatMap(r=>[...r.addedNodes]).filter(n=>n.dataset?.id);
    if(removed.length||added.length)emit('dom',removed.length,added.length,removed.map(id).includes(id(first)),removed.map(id).includes(id(next)),...quick());
    for(const c of [first,next]){
      if(!c||!names.has(c))continue;
      if(names.get(c)[0]!==id(c)||names.get(c)[1]!==c.querySelector('.art-title')?.textContent)T.warnings.push(['reuse',uidFor(c),id(c)]);
    }
  }).observe(f,{childList:true,subtree:true,attributes:true,attributeFilter:['data-id','class']});
  window.addEventListener('click',e=>emit('click',id(e.target.closest?.('.card')),+e.isTrusted,+e.defaultPrevented,+e.cancelable,ptr?.className,...quick()),{capture:true,passive:true});
  for(const type of ['touchstart','touchmove','touchend','touchcancel','keydown'])window.addEventListener(type,e=>{
    if(type==='touchmove'&&moving&&!ptr?.classList.contains('ready')&&!e.defaultPrevented)return;
    if(type==='touchstart')moving=false;if(type==='touchmove')moving=true;
    emit(type,id(e.target.closest?.('.card')),+e.isTrusted,+e.defaultPrevented,+e.cancelable,ptr?.className,...quick());
  },{passive:true});
  for(const type of ['feed-reset','resize','pagehide','pageshow'])window.addEventListener(type,()=>emit(type,...quick()),{capture:true});
  document.addEventListener('visibilitychange',()=>emit('visibility',document.visibilityState,...quick()));
  f.addEventListener('scrollend',()=>emit('scrollend',...quick()),{passive:true});
  const fn=Element.prototype.animate;
  Element.prototype.animate=function(frames,timing){
    const a=fn.call(this,frames,timing);
    if(armed&&this.matches('.card[data-id]')){
      const card=this;
      emit('anim',id(card),Math.round(timing.duration),...quick());
      a.addEventListener('finish',()=>emit('end',id(card),...quick()),{once:true});
      a.addEventListener('cancel',()=>emit('cancel',id(card),...quick()),{once:true});
    }
    return a;
  };
  if(PerformanceObserver.supportedEntryTypes.includes('longtask'))new PerformanceObserver(list=>{
    if(armed)for(const e of list.getEntries())if(e.startTime>=base)T.long.push([Math.round(e.startTime-base),Math.round(e.duration)]);
  }).observe({type:'longtask'});
 });
}
const start=s=>s.page.evaluate(()=>traceWS.start());
const pointOnce=(s,kind='title')=>s.page.evaluate(kind=>{
  const c=getCurrentFeedCard(),node=c.querySelector(({title:'.art-title',body:'.art-body',button:'.acts button',photo:'.art-media'})[kind]),r=node.getBoundingClientRect();
  const x=Math.round(r.left+r.width*.5),y=Math.round(r.top+r.height*.5);
  const hitEl=document.elementFromPoint(x,y),hit=node.contains(hitEl);
  const desc=a=>a?[a.tagName,a.className?.baseVal||a.className||'',a.closest('.card')?.dataset.id,getComputedStyle(a).visibility,getComputedStyle(a).pointerEvents]:null;
  return {id:c.dataset.id,x,y,hit,kind,block:hit?undefined:{target:desc(node),onTop:desc(hitEl),root:document.documentElement.className,control:node.textContent.slice(0,24),cardY:c.getBoundingClientRect().top,scroll:document.getElementById('feed').scrollTop,view:[innerWidth,innerHeight,visualViewport.width,visualViewport.height,scrollY]}};
},kind);
async function point(s,kind='title'){
 const initial=await pointOnce(s,kind);
 if(initial.hit)return initial;
 log('MISS',initial);
 for(let i=0;i<16;i++){await s.page.waitForTimeout(80);const retry=await pointOnce(s,kind);if(retry.hit){log('HIT',{kind,after:(i+1)*80});return retry}}
 return initial;
}
async function gesture(s,pts,opts={}){
 const {cdp,page}=s;
 const where=opts.point||await (opts.allowMiss?pointOnce:point)(s,opts.kind);
 if(!opts.allowMiss)assert.ok(where.hit,JSON.stringify(where));
 const {x,y}=where;
 if(cdp&&!opts.scripted){
   const send=(type,x1,y1)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:/End|Cancel/.test(type)?[]:[{x:x+x1,y:y+y1,id:5}]});
   await send('touchStart',0,0);
   for(const [dx,dy,pause] of pts){if(pause)await page.waitForTimeout(pause);await send('touchMove',dx,dy)}
   if(opts.pause)await page.waitForTimeout(opts.pause);
   await send(opts.abort?'touchCancel':'touchEnd');
 }else{
   await page.evaluate(async({x,y,pts,pause,abort})=>{
     const t=document.elementFromPoint(x,y);if(!t)throw Error('No target at '+[x,y]);let dx=0,dy=0;
     const send=(type)=>{
       const e=new Event('touch'+type,{bubbles:true,cancelable:true});
       const p={identifier:5,target:t,clientX:x+dx,clientY:y+dy,pageX:x+dx,pageY:y+dy};
       Object.defineProperties(e,{touches:{value:['end','cancel'].includes(type)?[]:[p]},changedTouches:{value:[p]}});
       t.dispatchEvent(e);
     };
     send('start');
     for(const [a,b,ms] of pts){if(ms)await new Promise(r=>setTimeout(r,ms));dx=a;dy=b;send('move')}
     if(pause)await new Promise(r=>setTimeout(r,pause));
     send(abort?'cancel':'end');
   },{x,y,pts,pause:opts.pause,abort:opts.abort});
 }
 return where;
}
const side=(dir=-1,y=0)=>[[dir*44,Math.round(y*.12),15],[dir*104,Math.round(y*.55),15],[dir*148,y,15]];
const move=(s,dir=-1,y=0,opts={})=>gesture(s,side(dir,y),opts);
const tap=async(s,kind='button')=>{const p=await point(s,kind);if(!p.hit){log('TAP_UNREACHABLE',p);return null}await s.page.touchscreen.tap(p.x,p.y);return p.id};
const settled=async(s,id,ms=3000)=>s.page.waitForFunction(expected=>!feedMotionLocked&&getCurrentFeedCard()?.dataset.id===expected,id,{timeout:ms,polling:'raf'});
async function finish(s,label,ms=830,details=false){
 await s.page.waitForTimeout(ms);
 const data=await s.page.evaluate(()=>traceWS.stop()),{a,b,frames,events,warnings,long}=data;
 const selected=events.filter(e=>['feed-reset','resize','visibility','pagehide','pageshow','dom','anim','frame','scrollend','click'].includes(e[1]));
 const stamps=frames.map((r,i)=>i?r[0]-frames[i-1][0]:r[0]);
 const changes=frames.filter((r,i)=>!i||r[2]!==frames[i-1][2]).map(r=>[r[0],r[2]]);
 const summary={label,from:[a.id,a.next,a.third],to:b.id,idx:[a.pos,b.pos],gen:[a.gen,b.gen],deltaSaves:[a.likes.length,b.likes.length],firstKept:b.connected,ip:[a.top,b.top],ani:events.filter(e=>e[1]==='anim').map(e=>e.slice(0,4)),hit:changes.slice(0,10),resets:events.filter(e=>e[1]==='feed-reset').map(e=>e[0]),gap:Math.max(...stamps),reuse:warnings.length};
 if(!process.env.QUIET)log('CHECK',summary);
 if(details||warnings.length||(!process.env.QUIET&&summary.resets.length))log('TRACE',{label,events:events.slice(0,38),long:long.slice(0,8)});
 return {...data,summary};
}
async function runEngine(run){
 browser=await (engine==='chromium'?chromium.launch({channel:'chrome'}):webkit.launch());
 log('RUN',{engine,version:browser.version(),live,profile:device.defaultBrowserType,touch:engine==='chromium'?'CDP native':'scripted swipe, native taps'});
 try{await run()}finally{await browser.close()}
}
runEngine(async()=>{
 const cfg=serverConfig(),ctx=await browser.newContext(options(engine==='chromium'?393:390,engine==='chromium'?851:844));const s=await setup(ctx,cfg),p=s.page;
 try{
   await s.open();await p.waitForLoadState('load');await inspect(s);
   const revision='public-release',patched=true;assert.ok(live);
   if(live){
   const metadata=await p.evaluate(async()=>{
     const r=await fetch('/sw.js',{cache:'no-store'}),code=await r.text();
     return {home:document.title,cache:code.match(/wikiscroll-atlas-v\d+-[a-f0-9]+/)?.[0],includes:code.includes("'/app.js?v=125'")};
   });
   await wait(200);
   log('PUBLIC',{engine,metadata,assets:s.assets,publicGets:cfg.external});
   assert.equal(metadata.home,'WikiScroll: Swipe Through Wikipedia & Wikivoyage');assert.equal(metadata.cache,'wikiscroll-atlas-v147-a56058bd9ddb');assert.ok(metadata.includes);
   for(const [asset,actual] of Object.entries(s.assets)){
     const file=path.resolve(process.argv[4],'.'+asset.split('?')[0]);
     assert.equal(actual,hash(fs.readFileSync(file)),asset);
   }
   assert.deepEqual(Object.keys(s.assets).sort(),['/lang.js?v=23','/i18n.js?v=56','/discovery.js?v=53','/app.js?v=125','/atlas.js?v=58','/features.js?v=77','/webmcp.js?v=2','/about.js?v=49','/_astro/reader.DHmuToDH.css','/sw.js'].sort());
   const dest=path.resolve(process.argv[5]);
   assert.ok(dest.startsWith(path.resolve(process.env.RUNNER_TEMP)+path.sep));
   for(const [asset,actual] of Object.entries(s.assets)){
     const b=cfg.stash.get(new URL(asset,origin).href)?.body;
     assert.ok(b&&hash(b)===actual);
     const file=path.resolve(dest,'.'+asset.split('?')[0]);
     assert.ok(file.startsWith(dest+path.sep));
     fs.writeFileSync(file,b);
   }
   const home=cfg.stash.get(origin+'/')?.body;
   assert.ok(home&&home.toString().includes('src="/app.js?v=125"')&&!home.toString().includes('src="/app.js?v=124"'));
   assert.equal(await p.locator('script[src^="/app.js?"]').count(),1);
   fs.writeFileSync(path.join(dest,'index.html'),home);
   log('LIVE_BYTES',{engine,matched:Object.keys(s.assets).length,html:hash(home),productionHTML:home.equals(fs.readFileSync(path.resolve(process.argv[4],'index.html')))});
   }
   const reload=async()=>{await s.open(true);await p.waitForLoadState('load');await installTrace(s);await point(s);await start(s)};
   await installTrace(s);await start(s);const id=await tap(s);
   let d=await finish(s,'save-first',700);assert.equal(d.a.id,id);assert.equal(d.b.id,id);assert.deepEqual(d.b.likes,[id]);assert.equal(d.a.gen,d.b.gen);
   await start(s);await move(s,-1,0);d=await finish(s,'straight-after-save',1250);
   assert.equal(d.b.id,d.a.next);assert.deepEqual(d.b.likes,[id]);
   await start(s);await move(s,-1,97);d=await finish(s,'diagonal-off-top',1030);assert.equal(d.b.id,d.a.next);assert.equal(d.b.gen,0);
   await reload();assert.ok((await p.evaluate(()=>traceWS.state().likes)).includes(id));
   await move(s,-1,79);d=await finish(s,'below-threshold',940);assert.equal(d.b.id,d.a.next);assert.equal(d.b.gen,0);
   await reload();await move(s,-1,94);d=await finish(s,'first-diagonal',1040,true);
   assert.equal(d.b.gen-d.a.gen,Number(!patched));assert.equal(d.b.connected,patched);assert.equal(d.summary.ani.length,2);
   if(patched)assert.equal(d.b.id,d.a.next);else assert.ok(d.events.some(e=>e[1]==='dom'&&e[4]&&e[5]));
   for(const phase of ['released','held']){
     await reload();await move(s,-1,94);await settled(s,await p.evaluate(()=>traceWS.origin.next));
     if(engine==='webkit'&&phase==='released')await wait(120);
     await gesture(s,[[64,3,7],[148,0,6]],{pause:phase==='held'?460:0});
     d=await finish(s,'diagonal-and-second-'+phase,1030,true);
     const starts=d.events.filter(e=>e[1]==='touchstart'),flight=d.summary.ani[2],res=d.summary.resets[0];
     const moves=d.events.filter(e=>e[1]==='touchmove'&&e[2]===d.a.next&&e[4]===1);
     assert.equal(starts.length,2);assert.equal(starts[1][2],d.a.next);assert.ok(moves.length);
     log('TIMING',{engine,phase,revision,first:d.a.id,next:d.a.next,third:d.a.third,final:d.b.id,saved:d.b.likes.includes(d.a.next),start:starts[1][0],lastMove:moves.at(-1)[0],launch:flight?.[0],duration:flight?.[3],reset:res,into:res!=null&&flight?res-flight[0]:null});
     if(!patched){
       assert.equal(d.b.gen-d.a.gen,1);assert.equal(d.b.connected,false);
       assert.equal(d.summary.ani.length,phase==='held'?2:4);assert.ok(res>starts[1][0]);
       if(phase==='held')assert.ok(res>moves.at(-1)[0]&&res<starts[1][0]+455);
       if(phase==='released')assert.ok(res>flight[0]&&res<flight[0]+flight[3]+40);
       assert.equal(d.b.likes.includes(d.a.next),phase==='released');
     }else{
       assert.equal(d.b.gen,d.a.gen);assert.equal(d.b.connected,true);assert.equal(d.summary.ani.length,4);
       assert.equal(d.b.id,d.a.third);assert.ok(d.b.likes.includes(d.a.next));assert.equal(d.warnings.length,0);
     }
   }
   await reload();await move(s,-1,94);await settled(s,await p.evaluate(()=>traceWS.origin.next));
   const button=await tap(s);d=await finish(s,'diagonal-and-tap',970,true);
   assert.equal(button,d.a.next);assert.equal(d.b.gen-d.a.gen,Number(!patched));assert.equal(d.b.connected,patched);assert.ok(d.b.likes.includes(button));
   const cb=d.events.find(e=>e[1]==='click');assert.equal(cb[2],button);if(patched)assert.equal(d.b.id,d.a.next);else assert.ok(d.summary.resets[0]>cb[0]);
   const afterTap=patched?null:d.summary.resets[0]-cb[0];await reload();const fixed=await point(s);await move(s,-1);await wait(50);await move(s,-1,98,{point:fixed});d=await finish(s,'input-while-moving',1030,true);
   if(patched){assert.equal(d.b.id,d.a.next);assert.equal(d.b.gen,d.a.gen)}
   await reload();await move(s,1,95);
   const right=await finish(s,'save-swipe',980);
   assert.equal(right.b.id,right.a.next);assert.equal(right.b.gen,right.a.gen);assert.equal(right.summary.ani.length,2);
   assert.ok(right.b.likes.includes(right.a.id));assert.equal(right.b.likes.length,right.a.likes.length+1);
   await reload();await p.keyboard.press('ArrowLeft');
   const skip=await finish(s,'keyboard-skip',960);
   assert.equal(skip.b.id,skip.a.next);assert.equal(skip.b.gen,skip.a.gen);assert.deepEqual(skip.a.likes,skip.b.likes);
   let cancelled=false;
   for(const scripted of [false,true]){
     await reload();await gesture(s,[[2,30,21],[4,65,27],[6,110,24]],{scripted});
     const pull=await finish(s,'intentional-pull-'+(scripted?'scripted':'device'),1060,true);
     const touch=pull.events.find(e=>e[1]==='touchend');
     if(!scripted&&engine==='chromium'&&pull.events.some(e=>e[1]==='touchcancel')){
       cancelled=true;assert.equal(pull.b.gen,pull.a.gen);assert.equal(pull.b.id,pull.a.id);assert.deepEqual(pull.a.likes,pull.b.likes);continue;
     }
     assert.equal(pull.b.gen-pull.a.gen,1);assert.equal(pull.summary.resets.length,1);assert.equal(pull.summary.ani.length,0);assert.ok(!pull.b.connected);
     assert.deepEqual(pull.a.likes,pull.b.likes);assert.ok(touch);assert.notEqual(pull.b.id,'-');assert.notEqual(pull.b.id,pull.a.id);
     log('PULL_OK',{engine,scripted:scripted||engine==='webkit',trusted:touch[3],cancelled,delay:pull.summary.resets[0]-touch[0],refresh:pull.summary.resets.length,saves:pull.b.likes.length});
     break;
   }
   await reload();await gesture(s,[[2,30,21],[4,65,27],[6,110,24]],{scripted:true});await wait(110);const saveAfterPull=await tap(s);
   const interrupt=await finish(s,'pull-then-tap',1040);
   assert.equal(interrupt.a.id,saveAfterPull);assert.equal(interrupt.b.id,saveAfterPull);assert.ok(interrupt.b.likes.includes(saveAfterPull));assert.equal(interrupt.a.gen,interrupt.b.gen);assert.equal(interrupt.summary.resets.length,0);
   log('CONTROLS',{engine,keyboardSkip:true,rightSave:true,keptCardOnInterruptedPull:true,unwantedRefresh:interrupt.summary.resets.length});
   log('LIVE_VERIFIED',{engine,revision,profile:'fresh plus returning isolated shell',publicGets:cfg.external,localFixtureRequests:cfg.requests.length,errors:s.errs,standaloneSave:true,topOnly:true,capturedSave:cb[2],resetAfterTapMs:afterTap,flightInput:[d.a.id,d.a.next,d.b.id,d.b.gen]});
   assert.deepEqual(s.errs,[]);
 }finally{await ctx.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
