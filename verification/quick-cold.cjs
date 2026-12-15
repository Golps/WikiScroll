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
     const root=path.resolve(cfg.root),file=path.resolve(root,'.'+(p==='/'?'/index.html':p));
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
async function runEngine(run){
 browser=await (engine==='chromium'?chromium.launch({channel:'chrome'}):webkit.launch());
 log('RUN',{engine,version:browser.version(),live,profile:device.defaultBrowserType,touch:engine==='chromium'?'CDP native':'scripted swipe, native taps'});
 try{await run()}finally{await browser.close()}
}

const mode=process.argv[4];
async function runOnce(s,name,surface,index,profile){
 const p=s.page;await s.open(index>0);await p.waitForLoadState('load');await p.waitForTimeout(index>0?180:910);
 const before=await p.evaluate(profile=>{
   const f=document.getElementById('feed'),[a,b,c]=[...f.querySelectorAll('.card[data-id]')],t=c.querySelector('.art-body'),span=t.firstElementChild;
   const q=window.probe={a,b,c,t,events:[],ops:[],changes:[],root:[],clock:performance.now(),count:0};
   q.elapsed=()=>Math.round(performance.now()-q.clock);
   q.snapshot=()=>JSON.stringify([c.dataset.id,t.dataset.fullExcerpt,c.querySelector('.art-title').textContent,c.style.transform,c.style.opacity,c.style.contentVisibility,!!c.querySelector('.swipe-flash'),c.getAttribute('class')]);
   q.old=q.snapshot();q.from=t.textContent.length;
   const desc=Object.getOwnPropertyDescriptor(Node.prototype,'textContent');
   Object.defineProperty(span,'textContent',{configurable:true,get:desc.get,set(value){
     const where=new Error().stack.split('\n').filter(t=>/atlas\.js|app\.js/.test(t)).slice(0,3);
     q.changes.push([q.elapsed(),value.length,where]);desc.set.call(this,value)
   }});
   new MutationObserver(ms=>q.root.push(...ms.map(m=>m.attributeName||m.type))).observe(c,{attributes:true,attributeFilter:['data-id','style','class'],childList:true});
   if(profile){
     const time=(object,prop,label,only)=>{const original=object[prop];if(typeof original!=='function')return;
       object[prop]=function(...args){if(!q.inEvent||only&&!only(this))return original.apply(this,args);const start=performance.now();
         try{return original.apply(this,args)}finally{q.ops.push([q.current.type,label,Math.round((performance.now()-start)*10)/10])}};
     };
     for(const key of ['pruneOldCards','getCurrentFeedCard','ensureFeedAhead','syncTravelEnd','persistFeedReserve','flushQueue'])time(window,key,key);
     time(Element.prototype,'animate','viewportAnimate',el=>el===f);
     time(Element.prototype,'getBoundingClientRect','bounds',el=>el===b||el===f);
     time(Animation.prototype,'cancel','cancel');
   }
   for(const type of ['touchstart','touchmove','touchcancel','touchend']){
     window.addEventListener(type,e=>{if(type==='touchstart')q.count++;if(q.count!==2)return;
       const record={type,id:e.target.closest('.card')?.dataset.id,offset:q.elapsed(),lock:feedMotionLocked,live:e.isTrusted};
       q.events.push(record);q.current=record;q.inEvent=true;q.t=performance.now()
     },{capture:true,passive:true});
     window.addEventListener(type,e=>{if(!q.inEvent)return;
       q.current.ms=Math.round((performance.now()-q.t)*10)/10;q.inEvent=false;q.current.prevented=e.defaultPrevented;q.current.drag=b.style.willChange==='transform';q.current.scroll=f.scrollTop;
       if(type==='touchmove'&&!q.firstPaint)requestAnimationFrame(()=>{q.firstPaint??=q.elapsed()});
     },{passive:true});
   }
   return {ids:[a,b,c].map(z=>z.dataset.id),full:t.dataset.fullExcerpt.length,preview:q.from,app:document.querySelector('script[src^="/app.js?"]').getAttribute('src')};
 },profile);
 assert.equal(before.app,'/app.js?v='+(name==='baseline'?125:126));
 const f=await point(s);await move(s,-1,0,{point:f});
 await p.waitForFunction(()=>{const q=probe,r=q.b.getBoundingClientRect();return r.top>=-1&&r.top<=80&&document.elementFromPoint(innerWidth/2,innerHeight/2)?.closest('.card')===q.b},null,{polling:'raf'});
 const target=await p.evaluate(surface=>{
   const q=probe,el=q.b.querySelector(surface==='photo'?'.art-img':'.art-title'),r=el.getBoundingClientRect(),x=Math.round(r.x+r.width*.5),y=Math.round(r.y+r.height*.5);return {x,y,hit:el.contains(document.elementFromPoint(x,y))};
 },surface);
 await gesture(s,[[-48,2,15],[-118,3,17],[-146,6,17]],{point:target,pause:1110,abort:true});await wait(560);
 const v=await p.evaluate(()=>{
   const q=probe,t=q.t;
   return {cur:getCurrentFeedCard()?.dataset.id,stable:q.snapshot()===q.old,root:q.root,now:q.c.querySelector('.art-body').textContent.length,writes:q.changes.length,source:q.changes.at(-1),onlyFitting:q.changes.every(z=>z[2].some(line=>line.includes('chooseExcerpt')||line.includes('fitExcerptBody'))),events:q.events,ops:q.ops,firstPaint:q.firstPaint,lock:feedMotionLocked,saves:JSON.parse(localStorage.ws_liked||'[]').length};
 });
 const gestureMs=v.events.slice(0,2).reduce((s,e)=>s+e.ms,0),toFrame=v.firstPaint-v.events[0].offset;
 log('COLD_HOLD',{engine,name,surface,index,profile,before,gestureMs,toFrame,...v});
 assert.equal(v.cur,before.ids[1]);assert.ok(v.stable&&!v.lock);assert.deepEqual(v.root,[]);assert.equal(v.saves,0);
 assert.ok(v.onlyFitting&&v.now>0&&v.now<=before.full);
 assert.equal(v.events[0].id,before.ids[1]);if(name==='candidate')assert.ok(v.events[1].drag&&v.events[1].prevented);
 return {name,gestureMs,toFrame,profile,changed:before.preview!==v.now,writes:v.writes};
}
runEngine(async()=>{
 assert.ok(!live&&process.argv[5]);const result=[];
 for(const [name,root]of [['baseline',process.argv[5]],['candidate',target]]){
   await (async()=>{
     const ctx=await browser.newContext(options(390,844));try{
       const s=await setup(ctx,Object.assign(serverConfig(),{root}));
       for(const i of [0,1,2,3,4,5])result.push(await runOnce(s,name,i%2?'photo':'title',i,i>=4));
       assert.deepEqual(s.errs,[]);assert.equal(s.cfg.external,0)
     }finally{await ctx.close()}
   })()
 }
 log('COLD_REPORT',{engine,n:result.length,result});
}).catch(err=>{console.error(err);process.exitCode=1});
