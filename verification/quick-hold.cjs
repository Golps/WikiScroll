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
async function trace(p){
 await p.evaluate(()=>{
   const f=document.getElementById('feed'),ids=()=>[...f.querySelectorAll('.card[data-id]')].map(c=>c.dataset.id),id=c=>c?.dataset.id||'-';
   const viewportTop=f.getBoundingClientRect().top;
   const x=Math.round(innerWidth*.50),y=Math.round(innerHeight*.49);
   const base=performance.now(),ms=()=>Math.round(performance.now()-base);
   const log=window.burst={deck:ids(),inputs:[],flights:[],frames:[],resets:[],clicks:[],changes:[],alive:true,origin:fillGeneration};
   const hit=(x,y)=>document.elementFromPoint(x,y)?.closest('.card[data-id]');
   function observe(c){
     if(!c)return {card:'-'};
     const r=c.getBoundingClientRect(),fr=f.getBoundingClientRect(),title=c.querySelector('.art-title'),t=title.getBoundingClientRect(),b=c.querySelector('.art-body').getBoundingClientRect();
     const titleHit=title.contains(document.elementFromPoint(t.x+t.width*.5,t.y+t.height*.5));
     return {card:id(c),top:Math.round(r.top-viewportTop),left:Math.round(r.left-fr.left),titleHit,readable:titleHit&&b.height>0&&b.top<fr.bottom&&!!title.textContent.trim(),center:id(hit(x,y)),logical:id(getCurrentFeedCard()),locked:feedMotionLocked};
   }
   log.info=observe;log.hit=hit;log.elapsed=ms;log.point=[x,y];log.ids=ids;log.likes=()=>JSON.parse(localStorage.ws_liked||'[]').map(x=>x.id);
   log.startLikes=log.likes();
   log.firstMove=start=>{
     const i=log.inputs.indexOf(start),e=log.inputs[i+1];return e?.type==='touchmove'&&e.id===start.id&&e.pointer===start.pointer?e:null;
   };
   const orig=Element.prototype.animate;
   log.carry=[];
   const moved=node=>node.getBoundingClientRect().top-viewportTop;
   Element.prototype.animate=function(frames,opts){
     if(this.matches('.card[data-id]')&&frames[0].transform)log.flights.push([ms(),id(this),Math.round(opts.duration)]);
     const anim=orig.apply(this,arguments);
     if(this===f){
       const input=log.inputs.at(-1),node=document.querySelector('.card[data-id="'+input.id+'"]');
       const from=Number(frames[0].transform.match(/-?[\d.]+/)[0]);
       const anchor=moved(node);
       const rec={from,before:input.top,post:anchor,ms:ms(),input:input.ms,time:anim.currentTime,duration:opts.duration};
       log.carry.push(rec);
     }
     return anim;
   };
   const frame=()=>{
     const now=ms(),c=hit(x,y),s=observe(c);
     log.frames.push([now,s.card,s.top,s.logical,+s.locked,+s.readable,s.left]);
     if(log.alive)requestAnimationFrame(frame);
   };requestAnimationFrame(frame);
   window.addEventListener('feed-reset',()=>log.resets.push(ms()));
   for(const type of ['touchstart','touchmove','touchend','touchcancel','click']){
     document.addEventListener(type,e=>{
       const a=e.changedTouches?.[0]||e,c=e.target.closest('.card[data-id]'),first=type==='touchstart',v={ms:ms(),type,id:id(c),real:e.isTrusted,pointer:a.identifier,point:[Math.round(a.clientX),Math.round(a.clientY)],...(first?observe(c):{})};
       if(first){v.img=!!e.target.closest('[data-image-inspect]');v.hit=id(hit(a.clientX,a.clientY));v.frame=log.frames.at(-1);v.control=e.target.closest('button,.acts,a')?.tagName||''}
       if(type==='touchmove'&&log.inputs.at(-1)?.type==='touchstart')v.top=moved(c);
       log.inputs.push(v);
     },true);
     document.addEventListener(type,e=>{const v=log.inputs.at(-1);v.prevented=e.defaultPrevented;v.after=id(getCurrentFeedCard());v.afterMs=ms();v.lockAfter=feedMotionLocked;v.dragging=e.target.closest('.card')?.style.willChange==='transform';v.yAfter=e.target.closest('.card')?.getBoundingClientRect().top-viewportTop});
   }
 });
}
const fixed=async p=>p.evaluate(()=>{const [x,y]=burst.point;const c=burst.hit(x,y);const node=document.elementFromPoint(x,y);return {x,y,id:c?.dataset.id,hit:!!c&&!node?.closest('button,.acts,a'),target:node?.tagName}});
async function collect(s,label){
 const raw=await s.page.evaluate(()=>{
   const q=burst;q.alive=false;return {deck:q.deck,inputs:q.inputs,flights:q.flights,frames:q.frames,liked:q.likes(),prior:q.startLikes,carry:q.carry,resets:q.resets,gen:fillGeneration-q.origin,final:getCurrentFeedCard()?.dataset.id,hit:q.hit(...q.point)?.dataset.id,locked:feedMotionLocked,top:q.info(getCurrentFeedCard()).top}
 });
 const {deck,inputs,flights,frames,liked,prior,resets,final,locked,hit,gen,top}=raw;
 const starts=inputs.filter(z=>z.type==='touchstart'),ends=inputs.filter(z=>z.type==='touchend'),index=id=>deck.indexOf(id);
 const release=ends[0]?.ms,first=frames.find(row=>row[1]===deck[1]&&row[5]&&Math.abs(row[2])<=innerLimit);
 const free=frames.find(row=>row[1]===deck[1]&&row[3]===deck[1]&&!row[4]&&row[0]>=release);
 const dt=row=>row?row[0]-release:null,visible=dt(first),ready=dt(free);
 const action=flights.filter((z,i)=>i%2===0).map(z=>index(z[1]));
 const firstMove=z=>{const k=inputs.indexOf(z),e=inputs[k+1];return e?.type==='touchmove'&&e.id===z.id&&e.pointer===z.pointer?e:null};
 const res={engine,revision,label,done:index(final),hit:index(hit),action,deck:deck.slice(0,7),saved:liked.filter(id=>!prior.includes(id)).map(index),resets,locked,top,gen,visible,ready,gap:first&&free?ready-visible:null,dur:flights[0]?.[2],
  starts:starts.map((z,i)=>({at:z.ms,gap:i?z.ms-ends[i-1]?.ms:null,target:index(z.id),vis:index(z.center),hit:index(z.hit),logical:index(z.logical),locked:z.locked,top:z.top,read:z.readable,mapped:index(z.after),image:z.img,firstMove:index(firstMove(z)?.after),dragging:firstMove(z)?.dragging,prevented:firstMove(z)?.prevented,after:z.lockAfter,dy:Math.round(z.yAfter-z.top),frame:z.frame&&[z.frame[0]-z.ms,index(z.frame[1]),z.frame[2],z.frame[5]],real:z.real,control:z.control})),ends:ends.length};
 if(raw.carry.length)res.carry=raw.carry;log('BURST',res);
 if(label==='probe-160'||label==='isolated-0')log('VISUAL',{label,engine,frames:frames.filter(r=>r[0]>release-20&&r[0]<release+520).map(r=>[r[0]-release,index(r[1]),r[2],index(r[3]),r[4],r[5]]),events:inputs.filter(z=>z.type!=='touchmove').map(z=>[z.ms-release,z.type,z.id,z.hit,z.after]),flights});
 return {...res,raw};
}
const revision=process.argv[4],innerLimit=80;
async function fresh(s,reload=true){
 await s.open(reload);const p=s.page;await p.waitForLoadState('load');await point(s);await trace(p);await p.waitForFunction(()=>burst.frames.length>=4,null,{timeout:5000});
 const f=await fixed(p);assert.ok(f.hit,JSON.stringify(f));return f;
}
async function session(opts,cb,cfg=serverConfig()){
 const ctx=await browser.newContext(opts);
 try{const s=await setup(ctx,cfg);await cb(s,s.page,cfg);assert.deepEqual(s.errs,[]);assert.equal(cfg.external,0)}finally{await ctx.close()}
}
const quantile=(a,n=.5)=>a.length?a.slice().sort((a,b)=>a-b)[Math.ceil(a.length*n)-1]:null;
const phone=()=>engine==='chromium'?options(393,851):options(390,844);

const waitNext=async(p,n,px=95)=>p.waitForFunction(({n,px})=>{
 const q=burst,c=q.hit(...q.point);if(c?.dataset.id!==q.deck[n])return false;
 const v=q.info(c);return v.readable&&v.top>=-1&&v.top<=px
},{n,px},{polling:'raf',timeout:3500});
async function hold(s,p,f,how,paused,surface){
 
 // Allow content-visibility and the native ResizeObserver to fit the third
 // excerpt once before testing byte-for-byte stability of its visible lines.
 const prime=await p.evaluate(()=>{
   const f=document.getElementById('feed'),a=getCurrentFeedCard(),c=document.querySelector('.card[data-id="'+burst.deck[2]+'"]');
   f.scrollTo({top:feedCardTop(c),behavior:'instant'});return [a.dataset.id,c.dataset.id];
 });
 await p.waitForFunction(id=>{
   const c=getCurrentFeedCard(),excerpt=c.querySelector('.art-body');return c.dataset.id===id&&excerpt.dataset.fullExcerpt&&excerpt.textContent.length>0&&excerpt.textContent.length<excerpt.dataset.fullExcerpt.length;
 },prime[1],{timeout:2500});
 await p.evaluate(()=>document.getElementById('feed').scrollTo({top:0,behavior:'instant'}));
 await settled(s,prime[0]);await p.waitForTimeout(145);
 const [a,b,c]=await p.evaluate(()=>{
   const q=burst;q.nodes=[...document.querySelectorAll('#feed .card[data-id]')].slice(0,3);
   const [A,B,C]=q.nodes;
   q.cState=()=>JSON.stringify([C.dataset.id,C.querySelector('.art-title').textContent,C.querySelector('.art-body').dataset.fullExcerpt||C.querySelector('.art-body').textContent,C.querySelector('.art-body').textContent,C.style.transform,C.style.opacity,C.style.contentVisibility,!!C.querySelector('.swipe-flash'),C.getAttribute('class')]);
   q.untouched=q.cState();q.pointers=[];q.cWrites=[];
   new MutationObserver(ms=>q.cWrites.push(...ms.map(m=>m.attributeName||m.type))).observe(C,{attributes:true,attributeFilter:['data-id','style'],childList:true});
   for(const name of ['pointerdown','gotpointercapture','pointerup','pointercancel','lostpointercapture'])document.addEventListener(name,e=>{
      q.pointers.push([name,e.pointerId,e.target.closest('.card')?.dataset.id,q.elapsed()]);
      if(name==='pointerdown'&&e.target.closest('.card')===B)q.ptr={node:e.target,id:e.pointerId};
   },true);
   q.holdState=()=>({id:getCurrentFeedCard()?.dataset.id,at:q.elapsed(),edge:q.flights[0][0]+q.flights[0][2]+500,x:Math.round(new DOMMatrix(getComputedStyle(B).transform).m41),stable:q.cState()===q.untouched,untouched:q.cWrites.length===0,preview:C.querySelector('.art-body').textContent.length,drag:B.style.willChange==='transform',connected:q.nodes.every(n=>n.isConnected),lock:feedMotionLocked,captured:q.ptr?.node.hasPointerCapture(q.ptr.id),saves:q.likes().length-q.startLikes.length,resets:q.resets.length,flights:q.flights.length});
   return q.deck.slice(0,3);
 });
 await move(s,-1,94,{point:f});
 await waitNext(p,1,125);
 const arm=await p.evaluate(async stop=>{
   const q=burst,anims=q.nodes.slice(0,2).flatMap(z=>z.getAnimations());
   if(stop){anims.forEach(x=>x.pause());await Promise.all(anims.map(x=>x.ready))}
   q.oldAnims=anims;
   return {paused:anims.every(x=>!x.pending&&x.playState==='paused'),held:anims.length,wasLocked:feedMotionLocked,at:q.elapsed(),start:q.flights[0][0],dur:q.flights[0][2],top:q.info(q.nodes[1]).top};
 },paused);
 if(!arm.wasLocked||arm.held!==2||arm.top<=1){
   log('WINDOW_MISSED',{engine,how,paused,arm,ids:[a,b,c],frames:await p.evaluate(()=>burst.frames.filter(f=>f[0]>burst.flights[0][0]-30).map(f=>f.slice(0,5)).slice(-8))});
   await p.waitForTimeout(1150);const probe=await collect(s,'window-unavailable');assert.deepEqual(probe.action,[0]);assert.equal(probe.done,1);assert.deepEqual(probe.saved,[]);return false
 }
 const pt=await p.evaluate(surface=>{
   const q=burst,node=q.nodes[1].querySelector(surface==='photo'?'.art-img':'.art-title'),r=node.getBoundingClientRect(),x=Math.round(r.x+r.width*.5),y=Math.round(r.y+r.height*.5);
   return {x,y,hit:node.contains(document.elementFromPoint(x,y)),label:node.className}
 },surface);
 assert.ok(pt.hit);
 const dir=how==='save'?1:-1;
 const pending=gesture(s,[[dir*46,4,15],[dir*111,7,20],[dir*146,9,16]],{point:pt,pause:1260,abort:how==='cancel'});
 await p.waitForFunction(()=>burst.inputs.filter(t=>t.type==='touchstart').length===2&&burst.inputs.filter(t=>t.type==='touchmove'&&t.id===burst.deck[1]).length>=2,null,{timeout:2800,polling:10});
 await p.waitForTimeout(145);const during=await p.evaluate(()=>burst.holdState());
 await p.waitForTimeout(850);const late=await p.evaluate(()=>burst.holdState());
 await pending;
 await p.waitForTimeout(920);
 const d=await collect(s,'hold-'+surface+'-'+how+'-'+paused);
 const extra=await p.evaluate(()=>({pointers:burst.pointers,still:burst.cState()===burst.untouched,mutations:burst.cWrites,delta:JSON.parse(burst.untouched).map((x,i)=>x===JSON.parse(burst.cState())[i]?null:i).filter(i=>i!=null),old:burst.oldAnims.map(z=>z.playState),cur:getCurrentFeedCard().dataset.id}));
 const expect=how==='cancel'?1:2;const actions=how==='cancel'?[0]:[0,1],saved=how==='save'?[1]:[];
 log('HELD',{engine,how,paused,surface,ids:[a,b,c],arm,during,late,extra,order:d.raw.flights.map(x=>x[1]),saves:d.saved.map(i=>d.deck[i]),skips:d.action.length-d.saved.length,firstTarget:d.starts[0].target,secondTarget:d.starts[1].target});
 for(const v of [during,late]){
   assert.equal(v.id,b);assert.ok(v.lock&&v.drag&&v.connected&&v.stable&&v.untouched);
   assert.equal(v.resets,0);assert.equal(v.saves,0);assert.equal(v.flights,2);assert.ok(Math.abs(v.x-dir*146)<=2);
   if(engine==='chromium')assert.ok(v.captured);
 }
 assert.equal(during.preview,late.preview);assert.ok(late.at>late.edge&&arm.wasLocked&&arm.held===2);const start=d.starts[1];assert.ok(start.locked&&start.target===1&&start.hit===1&&start.read);
 assert.equal(start.image,surface==='photo');if(!start.image)assert.equal(start.mapped,1);
 assert.equal(start.firstMove,1);assert.ok(start.dragging&&start.prevented);
 if(engine==='chromium')assert.ok(extra.pointers.some(z=>z[0]==='gotpointercapture'&&z[2]===b)&&extra.pointers.some(z=>z[0]==='lostpointercapture'&&z[2]===b&&z[3]>late.at));
 assert.equal(d.raw.carry.length,1);
 const carry=d.raw.carry[0];assert.ok(Math.abs(carry.from-carry.post)<1.1,'new animation begins at precisely the old offset');
 if(paused)assert.ok(arm.paused&&Math.abs(carry.from-carry.before)<1.1,'paused offset preserved');
 assert.deepEqual(how==='cancel'?extra.mutations:[],[]);
 assert.ok(extra.old.every(x=>x==='idle'));assert.equal(d.done,expect);assert.equal(d.hit,expect);assert.ok(Math.abs(d.top)<=1);assert.equal(d.gen,0);
 assert.ok(!d.locked);assert.deepEqual(d.action,actions);assert.deepEqual(d.saved,saved);
 assert.deepEqual(d.raw.flights.map(z=>z[1]),how==='cancel'?[a,b]:[a,b,b,c]);
 assert.equal(extra.cur,how==='cancel'?b:c);if(how==='cancel')assert.ok(extra.still);return true;
}
runEngine(async()=>{
 assert.ok(!live);
 await session(phone(),async(s,p)=>{
   await s.open();await p.waitForLoadState('load');await p.waitForTimeout(1000);
   await move(s,-1,0);await p.waitForTimeout(1600);
   let n=0,failed=0;
   for(const surface of ['title','photo'])for(const paused of [false,true])for(const how of ['cancel','skip','save']){
     try{let covered=false;
     for(let i=0;i<3&&!covered;i++){
       const f=await fresh(s,true);await p.waitForTimeout(385);covered=await hold(s,p,f,how,paused,surface);
     }
     assert.ok(covered,'no contact while the first flight is in progress');n++;
     }catch(e){failed++;log('HOLD_FAIL',{surface,paused,how,error:String(e).slice(0,220),line:e.stack.split('\n').find(row=>row.includes('quick-hold.cjs:'))})}
   }
   assert.equal(failed,0);assert.equal(n,12);log('HOLD_PASS',{engine,n});
 });
}).catch(e=>{console.error(e);process.exitCode=1});