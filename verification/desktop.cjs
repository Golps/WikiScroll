const path=require('node:path'),assert=require('node:assert/strict');
const engine=process.argv[2],before=process.argv[3]==='baseline';

const article='The old stone town rises above the lake at the foot of a forested valley. In spring, the boats return to the long wooden pier. From the shore a path leads past ruined towers and orchards to a small lighthouse. The peaks above the village are often covered in snow. ';
const photo='<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#b2d2e2"/><path d="M0 352L220 142L437 365L640 158L800 330V500H0" fill="#5a7c87"/><path d="M0 336L236 404L540 325L800 378V450H0" fill="#2c5550"/><path d="M0 432H800V600H0" fill="#498f9a"/></svg>';


(async()=>{
const browser=await require('playwright')[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
try {
 const ctx=await browser.newContext({viewport:{width:1366,height:900},reducedMotion:'reduce',hasTouch:false,isMobile:false,deviceScaleFactor:1,serviceWorkers:'block'});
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

 const state=()=>page.evaluate(()=>{
   const c=getCurrentFeedCard(),title=c.querySelector('.art-title'),b=title.getBoundingClientRect(),x=b.left+b.width*.5,y=b.top+b.height*.5;
   return {id:c.dataset.id,next:c.nextElementSibling?.dataset.id,x,y,hit:title.contains(document.elementFromPoint(x,y)),
      yOffset:Math.round(c.getBoundingClientRect().top-document.getElementById('feed').getBoundingClientRect().top),
      readable:!!title.textContent&&!!c.querySelector('.art-body').textContent,saved:JSON.parse(localStorage.ws_liked||'[]').map(a=>a.id),
      touch:'ontouchstart' in window||navigator.maxTouchPoints>0};
 });
 const landed=async id=>{
   await page.waitForFunction(id=>!feedMotionLocked&&getCurrentFeedCard()?.dataset.id===id,id,{timeout:4500});
   const s=await state();assert.ok(s.readable&&Math.abs(s.yOffset)<=1);return s;
 };
 const first=await state();assert.equal(!!first.touch,false);assert.ok(first.hit);assert.deepEqual(first.saved,[]);
 await page.mouse.move(first.x,first.y);await page.mouse.down();await page.mouse.move(first.x-160,first.y,{steps:7});await page.mouse.up();
 const second=await landed(first.next);assert.deepEqual(second.saved,[]);await wait();
 await page.keyboard.press('ArrowLeft');
 const third=await landed(second.next);assert.deepEqual(third.saved,[]);await wait();
 await page.keyboard.press('ArrowRight');
 const fourth=await landed(third.next);assert.deepEqual(fourth.saved,[third.id]);
 await page.locator('#lb-'+fourth.id).click();
 assert.deepEqual((await state()).saved,[third.id,fourth.id]);
 await page.locator('#likesBtn').click();
 await page.locator('#lp.open [data-read]').nth(1).waitFor({state:'visible'});
 assert.equal(await page.locator('#likedList .li').count(),2);
 await page.locator('#lpClose').click();await wait();
 assert.deepEqual(errors,[]);
 console.log('DESKTOP PASS',engine,'1366x900, mouse drag, arrow skips and saves, Save button and Saved panel');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
