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
const revision=process.argv[4];
async function compareFlicks(s){
 const p=s.page;let all=[];
 const cases=[['flick',166,4,9,0,6],['strong',230,6,13,0,4],['short',64,6,33,145,2],['slow',489,12,34,135,2],['fixed',166,4,14,0,5]];
 await p.evaluate(()=>{window.points=[];for(const type of ['touchstart','touchmove','touchend','touchcancel'])window.addEventListener(type,e=>points.push([type,Math.round(e.timeStamp),Math.round(e.changedTouches[0]?.clientY||0),+e.defaultPrevented,+e.isTrusted]),{passive:true})});
 for(const [kind,d,n,delay,hold,reps] of cases){
   for(let i=0;i<reps;i++){
     // Restore the same known first card between independent trials in this isolated profile.
     await p.evaluate(()=>{document.getElementById('feed').scrollTo({top:0,behavior:'instant'});window.points=[]});
     await wait(120);const a=await p.evaluate(()=>traceWS.state());assert.equal(a.pos,0);assert.equal(a.at,0);
     const where=await point(s,'body');assert.ok(where.hit);await start(s);
     const pts=Array.from({length:n},(_,j)=>[2,-Math.round(d*(j+1)/n),delay]);
     if(kind!=='fixed')await gesture(s,pts,{point:where,pause:hold});
     else{
       const epoch=Date.now()/1000-.16;
       const send=(type,y,ms)=>s.cdp.send('Input.dispatchTouchEvent',{type,timestamp:epoch+ms/1000,touchPoints:type==='touchEnd'?[]:[{x:where.x,y:where.y+y,id:6}]});
       await send('touchStart',0,0);
       for(let j=0;j<n;j++){await wait(delay);await send('touchMove',pts[j][1],(j+1)*25)}
       await send('touchEnd',0,115);
     }
     await wait(975);const obj=await p.evaluate(()=>({trace:traceWS.stop(),touches:points,outer:[document.scrollingElement.scrollTop,getCurrentFeedCard().querySelector('.art-body').scrollTop]}));
     const dta=obj.trace,mov=obj.touches.filter(e=>e[0]==='touchmove'),time=obj.touches[0][1],end=obj.touches.at(-1)[1];
     const record={revision,kind,i,arrived:dta.b.pos,offset:dta.b.top,release:end-time,samples:mov.map(e=>[e[1]-time,e[2]]),tail:end-(mov.at(-1)?.[1]||end),
       max:Math.max(...dta.frames.map(f=>f[3])),stopped:dta.events.find(e=>e[1]==='scrollend')?.[0],outer:obj.outer,prevented:obj.touches.filter(e=>e[3]).length,
       trusted:obj.touches.every(e=>e[4]),horizontal:dta.events.some(e=>e[1]==='anim'),saves:dta.b.likes.length-a.likes.length,reset:dta.b.gen-dta.a.gen};
     all.push(record);log('FLICK',record);
     assert.ok(record.trusted&&record.outer.every(o=>o===0)&&!record.prevented&&!record.horizontal&&!record.saves&&!record.reset);
     assert.ok(Math.abs(record.offset)<=1&&[0,1].includes(record.arrived));
   }
 }
 log('FLICKS',{revision,stats:cases.map(([kind])=>{const sample=all.filter(r=>r.kind===kind);return [kind,sample.length,sample.filter(r=>r.arrived===1).length,Math.min(...sample.map(x=>x.tail)),Math.max(...sample.map(x=>x.tail))]})});
}
async function suspend(s){
 const {page:p,ctx,cdp}=s;
 const q=await ctx.newPage();await q.goto('about:blank');await p.bringToFront();await wait(260);
 await p.evaluate(()=>{window.states=[];for(const t of ['visibilitychange','freeze','resume','pagehide','pageshow'])document.addEventListener(t,e=>states.push([t,document.visibilityState,Math.round(performance.now()),e.isTrusted]))});
 const pt=await point(s);assert.ok(pt.hit);
 await start(s);await move(s,-1,0,{point:pt});await wait(60);
 await q.bringToFront();await wait(85);
 const visibility=await p.evaluate(()=>({visible:document.visibilityState,flight:feedMotionLocked}));
 if(cdp)await cdp.send('Page.setWebLifecycleState',{state:'frozen'});
 await wait(1060);
 if(cdp)await cdp.send('Page.setWebLifecycleState',{state:'active'});
 await p.bringToFront();await wait(900);
 const state=await p.evaluate(()=>({states,visible:document.visibilityState,trace:traceWS.stop()})),{a,b,frames,events}=state.trace;
 const gap=Math.max(...frames.map((f,i)=>f[0]-(i?frames[i-1][0]:0)));
 log('BACKGROUND',{revision,engine,headless:false,visibility,events:state.states,from:[a.id,a.next],to:b.id,gap,stages:events.filter(e=>['anim','frame','visibility','feed-reset','end','dom'].includes(e[1])).slice(0,20)});
 assert.equal(b.id,a.next);assert.equal(a.gen,b.gen);assert.ok(!b.locked&&b.connected&&Math.abs(b.top)<=1);
 if(!state.states.some(e=>e[1]==='hidden')){
    // If the driver cannot actually hide the page, probe the application listener in isolation.
    await start(s);await move(s,-1,0);await wait(60);await p.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))});
    await wait(870);await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
    await wait(470);const {a,b}=await p.evaluate(()=>traceWS.stop());
    log('SYNTHETIC_VISIBILITY',{revision,engine,from:[a.id,a.next],to:b.id,reset:b.gen-a.gen,locked:b.locked});
    assert.equal(b.id,a.next);assert.equal(a.gen,b.gen);assert.ok(!b.locked);
 }
 await q.close();
}
(async()=>{
 const phase=process.argv[5];
 const headed=phase==='tabs';
 browser=await (engine==='chromium'?chromium.launch({channel:'chrome',headless:!headed,...(headed?{ignoreDefaultArgs:['--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']}:{} )}):webkit.launch({headless:!headed}));
 try{
    const ctx=await browser.newContext(options(390,844)),cfg=serverConfig();cfg.longText=true;
    const s=await setup(ctx,cfg);await s.open();await s.page.waitForLoadState('load');await point(s);await installTrace(s);
    if(phase==='flicks')await compareFlicks(s);else await suspend(s);
    assert.deepEqual(s.errs,[]);await ctx.close();
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
