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

runEngine(async()=>{
 assert.ok(!live);
 await session(phone(),async(s,p)=>{
   const f=await fresh(s,false);await p.waitForTimeout(940);
   let expected=f.id,order=[],pairs=[],likes=[],intent=[],current=[],mid=0;
   for(let k=0;k<22;k++){
     const click=[3,14].includes(k),cancel=[8,13].includes(k),right=[9,18].includes(k);
     await p.waitForFunction(({expected,limit})=>{
        const q=burst,b=q.hit(...q.point);if(b?.dataset.id!==expected)return false;
        const v=q.info(b);return v.readable&&v.left===0&&Math.abs(v.top)<=limit&&!!b.nextElementSibling?.dataset?.id;
     },{expected,limit:click?4:92},{polling:'raf',timeout:3600});
     const r=await p.evaluate(()=>{
        const q=burst,c=q.hit(...q.point),b=document.getElementById('lb-'+c.dataset.id),rect=b.getBoundingClientRect(),x=Math.round(rect.x+rect.width/2),y=Math.round(rect.y+rect.height/2);
        return {id:c.dataset.id,n:c.nextElementSibling.dataset.id,pt:[x,y],ok:b.contains(document.elementFromPoint(x,y)),locked:feedMotionLocked};
     });
     assert.equal(r.id,expected);assert.ok(!order.includes(r.id));order.push(r.id);current.push(r.locked);
     if(click){
       assert.ok(r.ok);intent.push(r.id);likes.push(r.id);await p.touchscreen.tap(...r.pt);
       await p.waitForFunction(id=>burst.likes().includes(id),r.id,{timeout:1400});
     }
     if(cancel){
       intent.push(r.id);await move(s,-1,0,{point:f,abort:true});
       await wait(520);await settled(s,r.id);
     }
     if(right)likes.push(r.id);intent.push(r.id);pairs.push(r.id,r.n);
     await move(s,right?1:-1,k%4===0?94:0,{point:f});expected=r.n;
     if(right)await settled(s,r.n);
   }
   await settled(s,expected);await wait(800);
   const out=await p.evaluate(()=>{
      const q=burst;q.alive=false;const c=getCurrentFeedCard();
      return {ids:q.ids(),current:c.dataset.id,hit:q.hit(...q.point).dataset.id,offset:q.info(c).top,starts:q.inputs.filter(v=>v.type==='touchstart').map(v=>[v.id,v.hit,v.readable,v.locked,v.control,v.after,v.img,q.firstMove(v)?.after,q.firstMove(v)?.dragging,q.firstMove(v)?.prevented]),clicks:q.inputs.filter(v=>v.type==='click').map(v=>v.id),flights:q.flights.map(z=>z[1]),saved:q.likes(),gen:fillGeneration-q.origin,resets:q.resets,focused:[...document.querySelectorAll('#feed .card[data-id] button')].filter(b=>b.tabIndex>=0).every(b=>b.closest('.card')===c),errs:q.carry.map(a=>Math.abs(a.post-a.from))};
   });
   log('STREAM',{engine,order,expected,likes,intent,mid:current.filter(Boolean).length,position:out.ids.indexOf(out.current),...out});
   assert.deepEqual(out.starts.map(z=>z[0]),intent);assert.ok(out.starts.every(z=>z[0]===z[1]&&z[2]&&(z[4]||((z[0]===z[5]||z[3]&&z[6])&&z[0]===z[7]&&z[8]&&z[9]))));
   assert.deepEqual(out.flights,pairs);assert.equal(out.gen,0);assert.deepEqual(out.resets,[]);
   assert.deepEqual(out.saved.sort(),likes.sort());assert.deepEqual(out.clicks,[order[3],order[14]]);
   assert.equal(out.current,expected);assert.equal(out.hit,expected);assert.ok(Math.abs(out.offset)<=1);
   assert.ok(out.focused&&out.ids.indexOf(out.current)<=12&&out.ids.indexOf(out.current)>=0&&!out.ids.includes(order[0]));
   assert.ok(out.errs.every(d=>d<1.1));assert.ok(current.filter(Boolean).length>=10);
   log('STREAM_REPORT',{engine,count:order.length,advance:out.flights.length/2,skips:20,saves:out.saved.length,controls:out.clicks.length,cancels:2,missed:0,duplicate:0,mid:current.filter(Boolean).length,pruned:order.length-out.ids.indexOf(out.current)});
 });
}).catch(e=>{console.error(e);process.exitCode=1});
