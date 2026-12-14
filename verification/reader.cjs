const path=require('node:path'),assert=require('node:assert/strict');
const engine=process.argv[2],before=process.argv[3]==='baseline';

const article='The old stone town rises above the lake at the foot of a forested valley. In spring, the boats return to the long wooden pier. From the shore a path leads past ruined towers and orchards to a small lighthouse. The peaks above the village are often covered in snow. ';
const photo='<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#b2d2e2"/><path d="M0 352L220 142L437 365L640 158L800 330V500H0" fill="#5a7c87"/><path d="M0 336L236 404L540 325L800 378V450H0" fill="#2c5550"/><path d="M0 432H800V600H0" fill="#498f9a"/></svg>';


(async()=>{
const browser=await require('playwright')[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
try {
 const ctx=await browser.newContext({viewport:{width:382,height:580},reducedMotion:'reduce',hasTouch:true,isMobile:true,deviceScaleFactor:1,serviceWorkers:'block'});
 const page=await ctx.newPage();
 const errors=[]; page.on('pageerror',e=>{console.log('PAGE ERROR',engine,page.url(),page.viewportSize(),e.message.slice(0,90));errors.push(e.message.slice(0,90))});
 const root='http://127.0.0.1:8787';
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url()),p=u.pathname;
  const send=data=>route.fulfill({json:data,headers:{'access-control-allow-origin':'*'}});
  if(u.hostname==='cards.wikiscroll.com'){
    const [,v,lang,base,set,num]=p.split('/');
    if(base==='current.json')return send({v:1,build:'fixture',base:'fixture/',sets:{['wiki-'+lang+'-3']:3,['how-'+lang]:3},tripStyles:2});
    const travel=set.startsWith('how-');
    return send(Array.from({length:100},(_,i)=>({id:(travel?'v':'w')+(100*num[0]+i+1),src:travel?'how':'wiki',title:travel?'Tbilisi':'Lake of the Two Mountains',body:article.repeat(3),img:'https://example.invalid/fixture.svg',url:'https://'+lang+'.'+(travel?'wikivoyage':'wikipedia')+'.org/wiki/Fixture_'+i})));
  }
  if(u.origin!==root&&p!=='/fixture.svg')return route.abort();
  if(p==='/fixture.svg')return route.fulfill({contentType:'image/svg+xml',body:photo});
  if(p==='/api/today')return send({matches:{},seeds:[]});
  if(p.startsWith('/api/'))return route.fulfill({status:503,body:''});
  try{return await route.fulfill({path:path.resolve('dist','.'+(p==='/'?'/index.html':p))})}catch{return route.abort()}
 });
 const wait=async(ms=210)=>{await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))));await page.waitForTimeout(ms)};
 const load=async lang=>{
    await page.goto(root+'/?lang='+lang,{waitUntil:'load'});try{await page.locator('#feed .card[data-id]').nth(5).waitFor({state:'attached',timeout:10000});}catch(e){console.log('page',errors.slice(0,4),await page.evaluate(()=>document.querySelector('#feed')?.innerText?.slice(0,140)));throw e;}
    await page.evaluate(()=>document.fonts.ready.then(()=>true));await wait();
 };
 const resize=async([width,height])=>{await page.setViewportSize({width,height});await wait()};
 console.log("ENGINE",engine,browser.version(),before?'baseline':'candidate');
 page.setDefaultTimeout(8000);
 await load('en');
 const cdp=engine==='chromium'?await ctx.newCDPSession(page):null;
 const observe=()=>page.evaluate(()=>{
   window.events=[];
   for (const type of ['touchstart','touchend','touchcancel'])document.addEventListener(type,e=>{
     window.events.push({type,at:performance.now(),id:e.target.closest('.card')?.dataset.id,real:e.isTrusted,
       saved:JSON.parse(localStorage.ws_liked||'[]').map(a=>a.id),prevented:e.defaultPrevented});
   });
 });
 await observe();
 const snapshot=()=>page.evaluate(()=>{
    const c=getCurrentFeedCard(),t=c.querySelector('.art-title'),r=t.getBoundingClientRect();
    const x=Math.round(r.left+r.width*.55),y=Math.round(r.top+r.height*.5);
    const target=document.elementFromPoint(x,y);
    return {id:c.dataset.id,next:c.nextElementSibling?.dataset.id,x,y,hit:t.contains(target),locked:feedMotionLocked,
      saved:JSON.parse(localStorage.ws_liked||'[]').map(a=>a.id),mark:!!c.querySelector('.acts button.liked'),
      top:Math.round(c.getBoundingClientRect().top-document.querySelector('#feed').getBoundingClientRect().top)};
 });
 const settled=async id=>{
   await page.waitForFunction(expected=>!feedMotionLocked && getCurrentFeedCard()?.dataset.id===expected,id,{polling:'raf',timeout:3000});
   const s=await snapshot();
   assert.equal(s.id,id);assert.ok(Math.abs(s.top)<=1,JSON.stringify(s));return s;
 };
 const trace=async()=>page.evaluate(()=>window.events.slice(-4));
 const swipe=async (point,dx,{cancel=false,dy=0,synthetic=false}={})=>{
   const {x,y}=point;
   if(cdp&&!synthetic){
     const send=(type,d=0)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:['touchEnd','touchCancel'].includes(type)?[]:[{x:x+dx*d,y:y+dy*d,id:1}]});
     await send('touchStart');await send('touchMove',.45);await send('touchMove',1);await send(cancel?'touchCancel':'touchEnd');return;
   }
   // WebKit has no Playwright drag command for a touchscreen. Dispatch the
   // touch sequence on the hit-tested element, through the document listeners.
   await page.evaluate(({x,y,dx,dy,cancel})=>{
     const target=document.elementFromPoint(x,y);
     function touch(type,scale) {
       const ev=new Event('touch'+type,{cancelable:true,bubbles:true});
       const p={identifier:77,target,clientX:x+dx*scale,clientY:y+dy*scale};
       Object.defineProperties(ev,{touches:{value:['end','cancel'].includes(type)?[]:[p]},changedTouches:{value:[p]}});
       target.dispatchEvent(ev);
     }
     touch('start',0);touch('move',.45);touch('move',1);touch(cancel?'cancel':'end',1);
   },{x,y,dx,dy,cancel});
 };
 const vertical=async()=>{
   await wait(420);
   const base=await snapshot();
   const pt=await page.evaluate(()=>{
     const b=getCurrentFeedCard().querySelector('.art-body').getBoundingClientRect();
     const x=Math.round(b.left+b.width*.52),y=Math.round(b.bottom-5);
     const feed=document.querySelector('#feed');
     return {x,y,hit:document.elementFromPoint(x,y).className,top:feed.scrollTop,height:feed.clientHeight};
   });
   if(cdp){
     const send=(type,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:pt.x,y,id:1}]});
     await send('touchStart',pt.y);
     for(let i=1;i<=10;i++){await page.waitForTimeout(15);await send('touchMove',Math.round(pt.y-(pt.y-25)*i/10));}
     await send('touchEnd');
   }else{
     await swipe(pt,0,{dy:-75});await page.evaluate(()=>getCurrentFeedCard().nextElementSibling.scrollIntoView({block:'start',behavior:'instant'}));
   }
   await wait(800);
   const after=await snapshot();
   console.log('VERTICAL',engine,JSON.stringify({base,pt,after,trace:await trace()}));
   assert.notEqual(after.id,base.id);
   assert.deepEqual(after.saved,base.saved);
 };
 // In an engine with slow animation frames, also reproduce within the tap
 // window while the first swipe is still in flight. Both starts go through
 // the full document listeners in one synchronous in-page event sequence.
 const inFlight=async()=>{
   const a=await snapshot();
   const result=await page.evaluate(()=>{
     const c=getCurrentFeedCard(),title=c.querySelector('.art-title'),r=title.getBoundingClientRect();
     const x=r.x+.55*r.width,y=r.y+.5*r.height;
     const target=document.elementFromPoint(x,y);
     const dispatch=(type,dx,id)=>{
       const e=new Event('touch'+type,{bubbles:true,cancelable:true}),p={target,clientX:x+dx,clientY:y,identifier:id};
       Object.defineProperties(e,{touches:{value:type==='end'?[]:[p]},changedTouches:{value:[p]}});
       target.dispatchEvent(e);
     };
     for(const id of [51,52]){dispatch('start',0,id);dispatch('move',-155,id);dispatch('end',-155,id);}
     return {locked:feedMotionLocked,saved:JSON.parse(localStorage.ws_liked||'[]').map(a=>a.id),events:window.events.slice(-4)};
   });
   console.log('IN-FLIGHT',engine,JSON.stringify({id:a.id,...result}));
   assert.ok(result.locked);assert.ok(result.events[2].at-result.events[0].at<340);
   assert.deepEqual(result.saved,before?[a.id]:[]);
   const after=await settled(a.next);
   assert.deepEqual(after.saved,result.saved);
 };
 const rapid=async (label,synthetic=false)=>{
   const a=await snapshot();assert.ok(a.hit,JSON.stringify(a));
   await swipe(a,-155,{synthetic});
   const b=await settled(a.next);assert.ok(b.hit,JSON.stringify(b));
   assert.ok(Math.hypot(b.x-a.x,b.y-a.y)<40,'same touch area');
   await swipe(b,-155,{synthetic});
   const c=await settled(b.next),log=await trace();
   const starts=log.filter(e=>e.type==='touchstart');
   assert.equal(starts.length,2,JSON.stringify(log));
   const delta=Math.round(starts[1].at-starts[0].at);
   console.log('REPLAY',label,JSON.stringify({deltaMs:delta,ids:[a.id,b.id,c.id],real:starts.every(s=>s.real),savedAtStart:starts[1].saved,savedAfter:c.saved}));
   if(label==='cover-reduced'&&cdp)assert.ok(delta<340,'must exercise the affected interval');
   if(before&&delta<340){assert.deepEqual(starts[1].saved,[...a.saved,b.id]);assert.deepEqual(c.saved,[...a.saved,b.id]);}
   else {assert.deepEqual(starts[1].saved,a.saved);assert.deepEqual(c.saved,a.saved);}
 };
 console.log('MEDIA',engine,await page.evaluate(()=>[matchMedia('(prefers-reduced-motion: reduce)').matches,document.visibilityState,typeof TouchEvent,typeof Touch]));
 await inFlight();
 await wait(420);
 await rapid('cover-reduced');
 await vertical();
 if(before){assert.deepEqual(errors,[]);console.log('BASELINE REPRODUCED',engine);return;}
 for(const [w,h] of [[594,368],[951,585],[669,867],[382,580]]){
   await resize([w,h]);await rapid('reduced-'+w+'x'+h);
 }
 await page.emulateMedia({reducedMotion:'no-preference'});await wait(120);
 await rapid('normal-motion');
 await wait(410);
 const tap=({x,y})=>page.touchscreen.tap(x,y);
 const first=await snapshot();assert.ok(first.hit,JSON.stringify(first));
 await tap(first);await page.waitForTimeout(65);await tap(first);
 const tapped=await snapshot(),events=await trace();console.log('TAPS',engine,JSON.stringify({first,tapped,events}));
 assert.deepEqual(tapped.saved,[first.id]);assert.equal(tapped.id,first.id);assert.equal(tapped.mark,true);
 assert.deepEqual(events.filter(e=>e.type==='touchstart').at(-1)?.saved,[]);
 assert.ok(events.filter(e=>e.type==='touchstart').every(e=>e.real));
 await wait(395);
 await tap(first);await tap(first);assert.deepEqual((await snapshot()).saved,[first.id]);
 const button=async()=>{const point=await page.evaluate(()=>{
   const r=getCurrentFeedCard().querySelector('.acts button').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};
 });await tap(point);await wait(100);};
 await button();assert.deepEqual((await snapshot()).saved,[]);
 await button();assert.deepEqual((await snapshot()).saved,[first.id]);
 await button();assert.deepEqual((await snapshot()).saved,[]);
 await swipe(first,-120,{cancel:true});await wait(75);await tap(first);
 assert.deepEqual((await snapshot()).saved,[]);assert.equal((await snapshot()).id,first.id);
 await wait(450);
 const second=await snapshot();
 await tap(second);await swipe(second,-140);
 const third=await settled(second.next);assert.deepEqual(third.saved,[]);
 const startRight={...third,x:Math.min(third.x,210)};
 await swipe(startRight,135);
 const fourth=await settled(third.next);assert.deepEqual(fourth.saved,[third.id]);
 await wait(410);
 // Switch edition of content using the live page's source control.
 await tap(fourth);await page.locator('#hBtn').click();
 await page.waitForFunction(()=>getCurrentFeedCard()?.classList.contains('how'));
 await wait(50);const guide=await snapshot();assert.ok(guide.id.startsWith('v'));await tap(guide);
 assert.deepEqual((await snapshot()).saved,[third.id]);await wait(380);
 await tap(guide);await tap(guide);
 assert.deepEqual((await snapshot()).saved.sort(),[third.id,guide.id].sort());
 await resize([951,585]);const unfolded=await settled(guide.id);assert.equal(unfolded.mark,true);
 await resize([382,580]);assert.equal((await settled(guide.id)).mark,true);
 await page.locator('#wBtn').click();await page.waitForFunction(()=>getCurrentFeedCard()?.dataset.id.startsWith('w'));await wait(410);
 await vertical();
 await page.reload({waitUntil:'load'});
 await observe();
 await page.waitForFunction(()=>!!getCurrentFeedCard());await wait(100);
 assert.deepEqual((await snapshot()).saved.sort(),[third.id,guide.id].sort());
 // These checks run after the before/after replay and persistence checks.
 await wait(420);
 const savedBeforeExtra=(await snapshot()).saved;
 const img=await page.evaluate(()=>{
   const img=getCurrentFeedCard().querySelector('.art-img');
   if(!img?.naturalWidth)return null;
   const r=img.getBoundingClientRect(),x=r.left+.4*r.width,y=r.top+.55*r.height;
   return document.elementFromPoint(x,y)===img?{x,y}:null;
 });
 assert.ok(img,'fixture must have a visible photo');
 await tap(img);await page.locator('#imageDialog[open]').waitFor();
 await page.locator('#imageClose').click();await wait(140);
 assert.deepEqual((await snapshot()).saved,savedBeforeExtra);
 console.log('PHOTO PASS',engine);
 const long=await page.evaluate(async()=>{
   const el=getCurrentFeedCard().querySelector('.art-title'),r=el.getBoundingClientRect();
   const p={identifier:3,target:el,clientX:r.x+20,clientY:r.y+10};
   const send=type=>{
     const e=new Event('touch'+type,{bubbles:true,cancelable:true});
     Object.defineProperties(e,{touches:{value:type==='end'?[]:[p]},changedTouches:{value:[p]}});el.dispatchEvent(e);
   };
   send('start');await new Promise(done=>setTimeout(done,730));send('end');
   return !!document.querySelector('#ambientOverlay.open');
 });
 assert.equal(long,true);await page.locator('#ambientClose').click();await wait(400);
 assert.deepEqual((await snapshot()).saved,savedBeforeExtra);console.log('LONG PRESS PASS',engine);
 const changeSwipe=async value=>{
   await page.locator('#burgerBtn').click();
   await page.evaluate(()=>document.getElementById('swipeToggle').click());
   await page.locator('#burgerDone').click();await wait(430);
   assert.equal(await page.evaluate(()=>JSON.parse(localStorage.ws_settings).swipe),value);
 };
 await changeSwipe(false);
 const start=await snapshot();
 await swipe(start,-155);await swipe(start,-155);await wait(450);
 const end=await snapshot();assert.equal(end.id,start.id);assert.deepEqual(end.saved,savedBeforeExtra);
 await tap(end);await tap(end);assert.ok((await snapshot()).saved.includes(end.id));
 await changeSwipe(true);
 console.log('DISABLED SWIPE PASS',engine);
 // Repeat the left gesture inside the 340 ms window with normal animations.
 // When the first flight is still locked the second swipe can be ignored.
 const held=await snapshot();await swipe(held,-155);await settled(held.next);await wait(400);
 const normal=await snapshot();assert.ok(!normal.saved.includes(normal.id));
 await swipe(normal,-155);
 await page.waitForTimeout(125);
 await swipe(normal,-155);
 const pair=await trace();
 await wait(1200);
 const next=await snapshot();
 console.log('NORMAL RAPID',engine,JSON.stringify({id:normal.id,after:next.id,events:pair}));
 assert.notEqual(next.id,normal.id);assert.deepEqual(next.saved,normal.saved);
 const times=pair.filter(e=>e.type==='touchstart').map(e=>e.at);
 assert.equal(times.length,2);assert.ok(times[1]-times[0]<340,'normal repeat must exercise the rapid interval');
 assert.deepEqual(errors,[]);console.log('BROWSER PASS',engine,'native taps, skip, cancellation, right swipe, actions, source switch, fold, vertical scroll and saved state');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
