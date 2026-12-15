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

const revision=process.argv[4], failures=[],rows=[];
const isPatch=revision==='candidate';
function gate(){let release;const promise=new Promise(r=>release=r);return{release,promise}}
function check(label,yes,details){if(!yes){failures.push({label,details});log('FLAG',{revision,label,details})}}
const stateOf=s=>s.page.evaluate(()=>traceWS.state());
async function scenario(label,cfgIn,fn,{w=390,h=844,min=3,motion='no-preference',pre,hold=false}={}){
 const cfg=Object.assign(serverConfig(),cfgIn),ctx=await browser.newContext(options(w,h,motion));
 let s;
 try{
   s=await setup(ctx,cfg);const p=s.page;
   if(pre)await pre(s);
   await s.open(false,min);await p.waitForLoadState('load');await installTrace(s);await point(s);
   await fn(s,p,cfg);
   check(label+' no page errors',!s.errs.length,s.errs);
 }catch(e){let info;try{info=await stateOf(s)}catch{}
   log('CASE_ERROR',{revision,label,message:String(e?.stack||e).slice(0,490),info,served:cfg.served});failures.push({label,exception:e.message.slice(0,120)})}
 finally{await ctx.close()}
}
async function report(s,label,duration=820,{trace=false,dest,reset=0,saves,anims,anchor=true,enforce=true}={}){
 const d=await finish(s,label,duration,trace),{a,b,events,frames,summary,long}=d;
 const actual=b.id===a.id?'same':b.id===a.next?'next':b.id===a.third?'third':'other';
 const time=kind=>events.find(e=>e[1]===kind)?.[0];
 const firstMove=time('touchmove'),release=time('touchend'),flight=time('anim'),lock=frames.find(f=>f[6]!==0);
 const commit=frames.find(r=>r[1]===a.next),land=frames.find(r=>r[1]===a.next&&!r[6]&&Math.abs(r[5])<=1);
 const positionChanges=events.filter(e=>e[1]==='frame').map(e=>[e[0],e[2],e[3],e[4],e[7]]).slice(0,12);
 const outside=frames.filter(row=>![a.id,a.next,a.third,'-'].includes(row[2])).map(row=>row[2]);
 const height=await s.page.evaluate(()=>document.getElementById('feed').clientHeight);
 let lifts=frames.filter(f=>f[0]>=flight&&f[6]&&f[5]!=null);
 let reversals=lifts.filter((f,i)=>i&&f[5]>lifts[i-1][5]+2&&f[1]===a.id).length;
 const info={revision,label,from:summary.from,to:b.id,actual,count:[a.count,b.count],queue:[a.queue,b.queue],at:[a.pos,b.pos],top:b.top,
    input:[firstMove,release,time('touchcancel')],trusted:events.find(e=>e[1]==='touchstart')?.[3],
    prevented:events.filter(e=>e[1]==='touchmove'&&e[4]).length,
    actions:summary.ani.length/2,reset:summary.resets,saves:b.likes.length-a.likes.length,reuse:summary.reuse,kept:b.connected,
    launch:flight,planned:summary.ani[0]?.[3],land:land?.[0],commit:commit?.[0],locked:b.locked,frames:frames.length,maxGap:summary.gap,slow:long.filter(e=>e[1]>=50).length,changes:positionChanges,
    nonAdjacent:[...new Set(outside)].slice(0,4),jumps:reversals,resize:events.filter(e=>e[1]==='resize').map(e=>e[0]),visible:events.filter(e=>e[1]==='visibility').map(e=>e.slice(0,3))};
 if(trace)info.geom=frames.filter((f,i)=>i%Math.max(1,Math.floor(frames.length/12))===0).slice(0,14).map(f=>[f[0],f[3],f[4],f[5],f[6]]);
 log('MATRIX',info);rows.push(info);
 if(enforce){
   check(label+' no re-identification',!info.reuse,info.reuse);
   check(label+' settled',!b.locked&&(!anchor||Math.abs(b.top)<=1),[b.locked,b.top]);
   if(dest)check(label+' arrives',actual===dest,[actual,dest]);
   if(reset!=null)check(label+' reset count',info.reset.length===reset,info.reset);
   if(saves!=null)check(label+' saves',info.saves===saves,[info.saves,saves]);
   if(anims!=null)check(label+' flights',info.actions===anims,[info.actions,anims]);
   if(reset===0&&anims===1&&actual==='next'&&!info.resize.length)check(label+' no transient third or different card',!outside.length&&!frames.some(r=>r[2]===a.third&&r[2]!=='-')&&!info.jumps,[outside.slice(0,5),info.jumps]);
 }
 return {...d,info}
}
const drag=(s,x,y=0,opts={})=>gesture(s,[[Math.round(x*.36),Math.round(y*.12),16],[Math.round(x*.75),Math.round(y*.7),18],[x,y,17]],opts);
async function steady(s,p,minimum=3){await s.open(true,minimum);await p.waitForLoadState('load');await installTrace(s);await point(s)}
async function currentUI(s){return s.page.evaluate(()=>{
 const c=getCurrentFeedCard(),f=document.getElementById('feed'),img=c?.querySelector('.art-img'),act=c?.querySelector('.acts button');
 return {id:c?.dataset.id,articleIds:articles.slice(0,3).map(x=>x.id),likes:[...liked.keys()],mode:curMode,
    marked:act?.getAttribute('aria-pressed'),scrolls:[document.scrollingElement.scrollTop,f.scrollTop,c?.querySelector('.panel')?.scrollTop,c?.querySelector('.art-body')?.scrollTop],image:img&&[img.naturalWidth,img.naturalHeight,img.complete],size:[f.clientWidth,f.clientHeight],ptr:document.getElementById('ptrIndicator')?.className}
})}

async function vertical(){
 await scenario('native-vertical',{longText:true},async(s,p)=>{
   const inspected=await inspect(s);
   const geometry=await p.evaluate(()=>{let f=document.getElementById('feed'),c=getCurrentFeedCard(),b=c.querySelector('.art-body');return {
      feed:[getComputedStyle(f).overscrollBehaviorY,getComputedStyle(f).scrollSnapType,getComputedStyle(f).touchAction,getComputedStyle(f).scrollBehavior],excerpt:[getComputedStyle(b).overflowY,b.innerText.length,b.scrollHeight,b.clientHeight],
      source:articles[0].body.length,card:[getComputedStyle(c).scrollSnapAlign,getComputedStyle(c).scrollSnapStop,c.clientHeight]}});
   log('VERTICAL_SETUP',{revision,engine,geometry,inspected});
   const first=await currentUI(s);
   for(const [name,amount,n,delay,hold] of [['flick',166,4,9,0],['slow',479,14,41,195],['shallow',64,6,59,180],['diagonal-up',212,6,17,0]]){
     if(name!=='flick')await steady(s,p);
     const where=await point(s,'body');await start(s);let mode='';
     if(s.cdp){
       const dy=Math.min(amount,where.y-12);
       const pts=Array.from({length:n},(_,i)=>[name==='diagonal-up'?-Math.round(68*(i+1)/n):2,-Math.round(dy*(i+1)/n),delay]);
       await gesture(s,pts,{point:where,pause:hold});mode='native-touch';
     }else{
       const pts=Array.from({length:n},(_,i)=>[name==='diagonal-up'?-Math.round(68*(i+1)/n):2,-Math.round(amount*(i+1)/n),delay]);
       await gesture(s,pts,{point:where,pause:hold});
       if(name!=='shallow'){
         try{await p.mouse.move(where.x,where.y);await p.mouse.wheel(0,Math.round(first.size[1]*.73));mode='wheel-proxy'}
         catch{mode='scripted-scroll-proxy';await p.evaluate(()=>{const f=document.getElementById('feed');f.scrollBy({top:.74*f.clientHeight,behavior:'smooth'})})}
       }else mode='scripted-touch-only';
     }
     const data=await report(s,'vertical-'+name,1220,{saves:0,anims:0});
     const {a,b,frames,events}=data;let after=await currentUI(s),m=events.find(e=>e[1]==='touchend')?.[0],moving=frames.filter(f=>Math.abs(f[3]-a.at)>2);
     const t=frames.findLastIndex(f=>Math.abs(f[3]-b.at)>1),offset=frames.filter(f=>f[0]<=m).at(-1)?.[3]??0;
     log('VERTICAL',{revision,engine,name,mode,src:first.size,prevented:data.info.prevented,at:[a.at,offset,b.at],delta:b.pos-a.pos,outer:after.scrolls,
       top:b.top,firstMove:moving[0]?.[0],end:m,snapped:t===-1?null:frames[t+1]?.[0],scrollend:events.filter(e=>e[1]==='scrollend').map(e=>e[0]),
       min:Math.min(...frames.map(f=>f[3])),max:Math.max(...frames.map(f=>f[3]))});
     check(name+' zero default prevention',!data.info.prevented,data.info.prevented);
     check(name+' no nested scroll',after.scrolls[0]===0&&after.scrolls[2]===0&&after.scrolls[3]===0,after.scrolls);
     if(s.cdp)check(name+' snap one',Math.abs(b.pos-a.pos)<=1&&b.pos>=0,[a.pos,b.pos]);
   }
   await steady(s,p);await start(s);await gesture(s,[[0,36,16],[0,82,28],[0,128,28]]);let d=await report(s,'top-down-intent',960,{reset:null,anims:0,saves:0});
   log('REFRESH',{revision,engine,cancelled:!!d.info.input[2],reset:d.info.reset,delay:d.info.reset[0]-d.info.input[1],final:d.info.actual,indicator:(await currentUI(s)).ptr});
 });
}

async function interruptions(){
 await scenario('boundary and timers',{},async(s,p)=>{
   // Run a second gesture just before, on and just after a real flight boundary.
   const outcomes=[];
   for(const ms of [40,220,315,380,445,540]){
     await steady(s,p);const contact=await point(s);
     await start(s);await move(s,-1,0);await p.waitForTimeout(ms);await move(s,-1,0,{point:contact});
     const d=await report(s,'repeat-'+ms,850,{saves:0});
     const e=d.events.filter(e=>e[1]==='touchstart');
     outcomes.push([ms,e[1]?.[0],e[1]?.[2],e[1]?.[9],d.info.actual,d.info.actions]);
     check('repeat '+ms+' no extra transition',d.info.actions===1&&d.info.actual==='next'||d.info.actions===2&&d.info.actual==='third',d.info.actions);
   }
   log('REPEATS',{revision,engine,outcomes});
   for(const [name,x,hold] of [['short-no-action',25,90],['micro-flick',52,0],['slow-under',86,310],['slow-over',102,310]]){
     await steady(s,p);await start(s);
     const t=hold?105:6;
     await gesture(s,[[-Math.floor(x*.48),-2,t],[-Math.floor(x*.72),1,t],[-x,1,t]],{pause:hold});
     const d=await report(s,name,940,{saves:0});
     check(name+' expected one or none',d.info.actions===0&&d.info.actual==='same'||d.info.actions===1&&d.info.actual==='next',[d.info.actual,d.info.actions]);
   }
   // The button under a fixed coordinate may change once the animation is in motion.
   for(const ms of [85,260,390,475]){
     await steady(s,p);const contact=await point(s,'button');
     await start(s);await move(s,-1,0);await wait(ms);await p.touchscreen.tap(contact.x,contact.y);
     const d=await report(s,'fixed-save-tap-'+ms,840,{dest:'next',anims:1});
     const click=d.events.filter(e=>e[1]==='click'),delta=d.b.likes.filter(id=>!d.a.likes.includes(id));
     const target=d.events.filter(e=>e[1]==='touchstart').at(-1);
     log('FIXED_TAP',{revision,ms,target:target?.slice(0,10),clicks:click.map(e=>e.slice(0,5)),delta,ids:[d.a.id,d.a.next],final:d.b.id});
     check('fixed-tap '+ms+' saves only clicked card',delta.length<=1&&delta.every(id=>click.some(e=>e[2]===id)),[delta,click.length]);
   }
   for(const [mode,ms] of [['height',90],['height',385],['height',510],['fold',145],['fold',575]]){
     await p.setViewportSize({width:390,height:844});await steady(s,p);
     if(mode==='fold'){const a=await stateOf(s);await move(s,-1);await settled(s,a.next);await wait(130)}
     await start(s);await move(s,-1);await wait(ms);
     await p.setViewportSize(mode==='height'?{width:390,height:757}:{width:951,height:585});
     const d=await report(s,'resize-'+mode+'-'+ms,940,{anims:1,saves:0});
     check('resize '+mode+'-'+ms+' current or intentional next',d.info.actual==='same'||d.info.actual==='next',d.info.actual);
   }
   await p.setViewportSize({width:390,height:844});await steady(s,p);
   await start(s);await move(s,-1);await wait(60);
   if(s.cdp){
     await s.cdp.send('Page.setWebLifecycleState',{state:'frozen'});await wait(920);await s.cdp.send('Page.setWebLifecycleState',{state:'active'});
   }else{
     const q=await s.ctx.newPage();await q.bringToFront();await wait(920);await p.bringToFront();await q.close();
   }
   await report(s,'away-and-back',1100,{saves:0,anims:1,dest:'next',trace:true});
   await steady(s,p);await start(s);await move(s,-1);await wait(39);
   await p.evaluate(()=>{const t=performance.now();while(performance.now()-t<840){}});
   await report(s,'blocked-main-thread',780,{saves:0,anims:1,dest:'next',trace:true});
   // Artificially keep animations unfinished, including after the nominal duration.
   await steady(s,p);
   await p.evaluate(()=>{const animate=Element.prototype.animate;Element.prototype.animate=function(...args){const a=animate.apply(this,args);if(this.matches('.card[data-id]'))a.pause();return a}});
   await start(s);await move(s,-1);const t=await report(s,'paused-waapi-watchdog',1290,{saves:0,anims:1,dest:'next',trace:true});
   check('watchdog respects deadline',t.info.commit-t.info.launch>=t.info.planned+470,[t.info.launch,t.info.commit,t.info.planned]);
   await steady(s,p);await p.evaluate(()=>{Element.prototype.animate=undefined});
   await start(s);await move(s,-1);await report(s,'no-waapi',1030,{saves:0,anims:0,dest:'next'});
 });
}

async function supply(){
 for(const n of [1,2]){
   const latch=gate();
   try{await scenario('depth-'+n,{count:k=>k===1?n:100,gate:latch.promise},async(s,p,cfg)=>{
     const a=await stateOf(s);check('starts at depth '+n,a.count===n&&a.queue===0&&cfg.serial===2,[a.count,a.queue,cfg.serial]);
     await start(s);await move(s,1,0);await wait(56);
     await p.evaluate(()=>traceWS.mark('release-shard'));latch.release();
     const d=await report(s,'depth-'+n+'-refill',1260,{dest:n===1?'same':'next',anims:n-1,saves:n-1,trace:true});
     const adds=d.events.filter(e=>e[1]==='dom');check('supply appended '+n,d.b.count>a.count&&adds.length,adds.length);
     log('BATCH',{revision,n,requestOrder:cfg.served,dom:adds.map(e=>e.slice(0,8)),firstRetained:d.b.connected});
     await start(s);await move(s,-1);await report(s,'depth-'+n+'-recovery',825,{dest:'next',anims:1,saves:0});
   },{min:n})}finally{latch.release()}
 }
 const late=gate();
 try{await scenario('out-of-order-source',{count:k=>k===1?2:100,gate:late.promise},async(s,p,cfg)=>{
   await start(s);await move(s,-1,0);await wait(65);await p.locator('#hBtn').tap();
   await p.locator('#feed .card[data-id^=v]').first().waitFor({state:'attached'});
   const before=await currentUI(s);await p.evaluate(()=>traceWS.mark('late-wiki-result'));late.release();
   const d=await report(s,'old-shard-after-switch',1000,{dest:'other',anims:1,saves:0,reset:1,trace:true});
   const after=await currentUI(s),ids=await p.evaluate(()=>[...articles,...queue].map(a=>a.id));
   log('REORDER',{revision,engine,before,after,served:cfg.served,leftoverWiki:ids.filter(i=>i.startsWith('w')).length});
   check('source stable after late response',before.id===after.id&&after.mode==='how'&&ids.length>1&&ids.every(i=>i.startsWith('v')),[before.id,after.id,ids.slice(0,4)]);
   await start(s);await move(s,1,0);await report(s,'travel-swipe',930,{dest:'next',anims:1,saves:1});
 },{min:2})}finally{late.release()}
 const pics=gate();
 try{await scenario('slow-images',{decode:true,imageGate:pics.promise,longText:true},async(s,p,cfg)=>{
   const old=await currentUI(s);bitmap();
   if(s.cdp)await s.cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
   await start(s);await move(s,-1);await p.evaluate(()=>traceWS.mark('allow-images'));pics.release();
   const d=await report(s,'slow-image-CPU',1500,{dest:'next',anims:1,saves:0,trace:true});
   if(s.cdp)await s.cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
   const after=await currentUI(s);log('IMAGE',{revision,rate:s.cdp?4:1,before:old.image,after:after.image,from:old.id,to:after.id,commit:d.info.commit,gap:d.info.maxGap});
   check('delayed real raster loaded',old.image?.[0]===0&&after.image?.[0]===1800,[old.image,after.image]);
 })}finally{pics.release()}
 await scenario('hydration',{},async(s,p)=>{
   const saved=await tap(s);await p.waitForFunction(v=>liked.has(v),saved);
   await p.evaluate(async()=>{await IDB.getAll()});
   // Hold a real prior save's read result until a different card is moving.
   await p.addInitScript(()=>{
     const fn=IDBObjectStore.prototype.getAll;
     IDBObjectStore.prototype.getAll=function(...args){
       const req=fn.apply(this,args);
       if(this.name!=='articles')return req;
       IDBObjectStore.prototype.getAll=fn;
       const proxy={};req.onsuccess=()=>{proxy.result=req.result;window.restoreMirror=()=>proxy.onsuccess?.()};req.onerror=()=>proxy.onerror?.();
       return proxy;
     };
     const read=Storage.prototype.getItem;
     Storage.prototype.getItem=function(k){if(k==='ws_liked'){Storage.prototype.getItem=read;return null}return read.call(this,k)};
   });
   await steady(s,p);await p.waitForFunction(()=>typeof restoreMirror==='function');
   const before=await currentUI(s);
   await start(s);await move(s,-1);await wait(65);await p.evaluate(()=>{traceWS.mark('allow-IDB');restoreMirror()});
   const d=await report(s,'returning-IDB-hydration',980,{dest:'next',anims:1,trace:true});
   const after=await currentUI(s);log('RESTORE',{revision,saved,before:before.likes,after:after.likes,retained:d.b.connected});
   check('delayed saved article restored',!before.likes.includes(saved)&&after.likes.includes(saved),[before.likes,after.likes]);
 });
 for(const order of ['complete','interrupt']){
   await scenario('mirror-'+order,{},async(s,p)=>{
     await p.evaluate(()=>{
       const set=Storage.prototype.setItem;
       Storage.prototype.setItem=function(key,value){if(key==='ws_liked')throw new DOMException('fixture full','QuotaExceededError');return set.call(this,key,value)};
       const put=IDB.put;
       IDB.put=async a=>{const committed=await put(a);return new Promise(resolve=>{window.commitWrite=()=>resolve(committed)})};
     });
     await start(s);const a=await stateOf(s);await move(s,1,0);
     await p.waitForFunction(()=>typeof commitWrite==='function');await wait(150);const pending=await currentUI(s);
     if(order==='interrupt'){await move(s,-1);await settled(s,a.next)}
     await p.evaluate(()=>{traceWS.mark('confirm-IDB');commitWrite()});
     const d=await report(s,'delayed-IDB-write-'+order,1160,{dest:'next',anims:1,trace:true});
     const b=await currentUI(s);log('WRITE',{revision,order,pending:pending.id,confirmed:b.likes,before:a.id,current:b.id});
     check('single committed action '+order,pending.id===a.id&&b.likes.length===1&&b.likes[0]===a.id,[pending,b.likes]);
   });
 }
}

async function prune(){
 await scenario('long-session',{},async(s,p)=>{
   const stream=[],selections=[],errors=[];
   for(let i=0;i<23;i++){
     const a=await stateOf(s);await start(s);const where=await point(s);
     const goRight=i%7===5;
     await move(s,goRight?1:-1,i!==0&&i%4===1?92:0,{point:where});
     await settled(s,a.next);await p.waitForTimeout(revision==='legacy'?360:48);
     const item=await p.evaluate(()=>traceWS.stop()),b=item.b;stream.push([a.id,b.id,b.pos,b.top,b.count,b.queue,b.likes.length]);
     if(goRight)selections.push(a.id);
     const bad=item.frames.filter(r=>![a.id,a.next,'-'].includes(r[2]));
     if(b.id!==a.next||b.pos>12||Math.abs(b.top)>1||!b.connected||item.warnings.length||bad.length||b.gen!==a.gen||b.likes.length!==selections.length)errors.push([i,a.id,b.id,b.pos,b.top,bad.length,b.gen]);
   }
   const state=await currentUI(s);log('PRUNE',{engine,revision,stream,errors,saved:state.likes,expected:selections});
   check('retains immediate next through pruning',!errors.length&&new Set(stream.map(r=>r[1])).size===stream.length,errors);
   check('all right swipes saved exactly at their source',JSON.stringify(state.likes)===JSON.stringify(selections),[state.likes,selections]);
   const a=await stateOf(s);
   await p.setViewportSize({width:594,height:368});await p.waitForTimeout(560);const b=await stateOf(s);
   await p.setViewportSize({width:951,height:585});await p.waitForTimeout(560);const c=await stateOf(s);
   await p.setViewportSize({width:390,height:844});await p.waitForTimeout(560);const d=await stateOf(s);
   log('ANCHORS',{revision,engine,anchor:[a,b,c,d].map(x=>[x.id,x.pos,x.top,x.count])});
   if(revision!=='legacy')check('anchor after folding',[b,c,d].every(x=>x.id===a.id&&Math.abs(x.top)<=1),[a.id,b.id,c.id,d.id]);
 },{motion:'reduce'});
}
runEngine(async()=>{
 await vertical();
 if(revision==='head'||isPatch){await interruptions();await supply();await prune()}
 if(revision==='legacy')await prune();
 log('BATCH_REPORT',{revision,engine,scenarios:rows.length,failures,otherThanReset:rows.filter(x=>x.actual==='other'&&!x.reset.length).map(x=>x.label),reused:rows.filter(x=>x.reuse).length});
 if(isPatch)assert.equal(failures.length,0,'candidate investigation flags');
}).catch(e=>{console.error(e);process.exitCode=1});
