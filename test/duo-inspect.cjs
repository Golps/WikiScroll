const path=require('node:path'),fs=require('node:fs/promises'),assert=require('node:assert/strict');
const engine=process.argv[2],mode=process.env.VERIFY==='1';
const profiles=[[382,580],[382,618],[951,585],[951,620],[669,867],[669,902],[385,571],[385,609],[594,368],[594,406],[951,543],[669,825],[390,844],[1440,900],[382,580]];
const article='The old stone town rises above the lake at the foot of a forested valley. In spring, the boats return to the long wooden pier. From the shore a path leads past ruined towers and orchards to a small lighthouse. The peaks above the village are often covered in snow. ';
const photo='<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#b2d2e2"/><path d="M0 352L220 142L437 365L640 158L800 330V500H0" fill="#5a7c87"/><path d="M0 336L236 404L540 325L800 378V450H0" fill="#2c5550"/><path d="M0 432H800V600H0" fill="#498f9a"/></svg>';
const shots=new Set(['382x580','594x368','669x867','951x585']);
const report=[];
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
 const snap=async label=>{
    if(engine!=='chromium')return;
    const jpg=(await page.screenshot({type:'jpeg',quality:59})).toString('base64');
    for(const part of jpg.match(/.{1,3800}/g))console.log('PIX_'+label+' '+part);
 };
 const measure=async name=>{
 const data=await page.evaluate(()=>{
 const card=getCurrentFeedCard(),box=e=>{let r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)};
 const header=document.querySelector('.hdr'),q=s=>card.querySelector(s);
 const body=q('.art-body'),style=getComputedStyle(body),acts=[...card.querySelectorAll('.act')];
 const bad=acts.filter(e=>{let [x,y,w,h]=box(e);return x< -1||y<0||x+w>innerWidth+1||y+h>innerHeight+1||!e.contains(document.elementFromPoint(x+w/2,y+h/2))||e.scrollWidth>e.clientWidth+1});
 const headerBad=[...header.querySelectorAll('button')].filter(e=>{let [x,y,w,h]=box(e);return w>0&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('.lang-dd')&&(x< -1||y<0||x+w>innerWidth+1||!e.contains(document.elementFromPoint(x+w/2,y+h/2)))});
 const text=q('.art-body span');
 return {id:card.dataset.id,size:innerWidth+'x'+innerHeight,top:box(card)[1],hdr:box(header)[3],img:box(q('.art-media')||q('.chip')),ttl:box(q('.art-title')),txt:box(body),lines:Math.floor((body.clientHeight+.01)/parseFloat(style.lineHeight)),chars:text?.style.visibility!=='hidden'?text?.textContent.length:0,btn:box(acts.at(-1)),bad:bad.map(e=>e.textContent.trim()),hdrBad:headerBad.map(e=>e.id),over:document.documentElement.scrollWidth-innerWidth}
 });
 console.log('GEO '+engine+' '+name+' '+JSON.stringify(data));report.push({...data,name});return data;
 };
 await load('en');
 const start=await page.evaluate(()=>{const el=document.querySelectorAll('#feed .card[data-id]')[4];el.scrollIntoView({behavior:'instant'});window.anchorProof=el;return el.dataset.id}); await wait(480);
 for (const size of profiles){await resize(size);let d=await measure('standard');if(shots.delete(d.size))await snap(d.size);if(d.id!==start)console.log('DRIFT',start,d.id)}
 const drawer=async label=>{
 const d=await page.evaluate(()=>{const check=s=>{let el=document.querySelector(s);if(!el)return false;let r=el.getBoundingClientRect();return r.width>0&&r.height>0&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};return {burger:!!document.querySelector('#burgerMenu.open'),settings:!!document.querySelector('#settingsPanel.open'),done:check('#burgerDone')||check('#spClose'),active:document.activeElement.id,card:getCurrentFeedCard()?.dataset?.id}});
 console.log('DRAWER '+engine+' '+label+' '+JSON.stringify(d));return d};
 await page.locator('#burgerBtn').tap({timeout:4000});await wait(430);await drawer('cover');
 await resize([951,585]);await wait(430);const open=await drawer('open');
 await resize([382,580]);await wait(430);const closed=await drawer('back');
 await page.locator('#burgerDone').tap({timeout:4000});await wait(410);
 await resize([951,585]);
 await page.locator('#settingsBtn').tap({timeout:4000});await wait(440);await drawer('desktop');
 await resize([385,571]);await wait(430);const folded=await drawer('folded');
 if(folded.done)await page.locator('#spClose').tap({timeout:4000});else await page.keyboard.press('Escape');await wait(440);
 await resize([951,585]);
 await page.locator('#langBtn').tap({timeout:4000});await wait();const show=await page.locator('#langDd.open').count();
 await resize([669,867]);const hidden=await page.locator('#langDd.open').count();console.log('PICKER',engine,show,hidden);
 await resize([594,368]);await page.locator('#hBtn').tap({timeout:4000});
 await page.locator('#feed .card.how[data-id]').nth(3).waitFor({state:'attached',timeout:6000});await wait(400);
 for(const i of [8,0,2,4,6,10]){
   await resize(profiles[i]);let d=await measure('trip');
   const map=await page.evaluate(()=>{const e=getCurrentFeedCard().querySelector('.map-btn'),r=e.getBoundingClientRect();return r.height>=40&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))});
   if(!map)console.log('MISSING MAP',d.size);d.map=map;
   if(i===8)await snap('travel'+d.size);
 }
 await page.evaluate(()=>finishImageFallback(getCurrentFeedCard().querySelector('.art-img')));
 for(const i of [8,2,0]){
   await resize(profiles[i]);const d=await measure('image-fallback');
   const ok=await page.evaluate(()=>{const c=getCurrentFeedCard(),e=c.querySelector('.map-btn'),r=e.getBoundingClientRect(),img=c.querySelector('.art-media').getBoundingClientRect(),title=c.querySelector('.art-title').getBoundingClientRect();return (img.right<=title.left+1||img.bottom<=title.top+1)&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))});
   if(i===8)await snap('missing-image');
   d.map=ok;if(!ok)console.log('MISSING FALLBACK',d.size);
 }
 await page.locator('#wBtn').tap({timeout:4000});await wait(420);
 await page.evaluate(()=>{localStorage.setItem('ws_settings',JSON.stringify({readingTextSize:'larger',lightMode:true}))});await load('de');
 for(const i of [0,2,4,6,8]){await resize(profiles[i]);let d=await measure('large-de');if(i===0||i===8)await snap('de'+d.size)}
 await load('ar');
 for(const i of [0,2,4,6,8]){await resize(profiles[i]);await measure('large-ar')}
 // Stress the action labels in all available editions with a two-line headline.
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.evaluate(()=>localStorage.setItem('ws_coach',JSON.stringify({scroll:1,swipe:1})));
 let busted=[];
 for(const lang of ['en','es','fr','de','it','pt','ru','ja','zh','ar','hi','ko','nl','pl','he']){
   await load(lang);
   await page.evaluate(()=>{const c=getCurrentFeedCard();c.querySelector('.art-title').textContent='The cities and historic towns of the Lake District National Park';});
   for(const i of [8,6,10,2]){
    await resize(profiles[i]);let d=await measure('long-'+lang);
    if(d.bad.length||d.lines<2||!d.chars||d.hdrBad.length||d.over)busted.push([d.name,d.size,d.bad,d.hdrBad,d.over,d.lines]);
    if(lang==='fr'&&i===8)await snap('fr'+d.size);
   }
 }
 console.log('LANGUAGES',engine,JSON.stringify(busted));
 await load('en');
 await page.evaluate(()=>{getCurrentFeedCard().querySelector('.art-media')?.remove()});
 for(const i of [8,6,10,2,4]){
   await resize(profiles[i]);let d=await measure('text-only');if(i===8)await snap('text-only');
   if([8,10,2].includes(i))assert.ok(d.ttl[2]>profiles[i][0]*.85,'text-only card must fill the row');
 }
 const collectionTest=async()=>{
  await page.evaluate(()=>{
   const dialog=document.getElementById('collectionImportTemplate').content.firstElementChild.cloneNode(true);
   dialog.querySelector('h2').textContent='A'.repeat(80); document.body.append(dialog);dialog.showModal();
  });
  for(const i of [8,6,0,2,4]){
    await resize(profiles[i]);
    const delta=await page.evaluate(()=>{const el=document.querySelector('.collection-dialog[open]');return el.scrollWidth-el.clientWidth;});
    console.log('DIALOG',engine,profiles[i].join('x'),delta);if(mode)assert.ok(delta<=1);
  }
  const {collectionResponse,encodeCollection}=await import('../worker/collections.js');
  const code=encodeCollection({v:2,name:'A'.repeat(80),items:[{id:'w123',lang:'en'}]});
  globalThis.fetch=async()=>Response.json({query:{pages:{123:{pageid:123,ns:0,title:'A'.repeat(80),extract:'A suitable introduction containing enough words to appear in this test of shared articles.'}}}});
  const r=await collectionResponse(new Request('https://wikiscroll.com/collection?c='+code),{waitUntil:()=>{}},{WORK_LIMIT:{limit:async()=>({success:true})}});
  assert.equal(r.status,200);
  await page.route(root+'/collection-test',route=>route.fulfill({body:html,contentType:'text/html'}));
  const html=await r.text();
  await page.goto(root+'/collection-test');
  for(const i of [8,6,0,2,4]){
    await resize(profiles[i]);const delta=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    console.log('SHARED',engine,profiles[i].join('x'),delta);if(mode)assert.ok(delta<=1);
  }
 };
 await collectionTest();
 console.log('ERRORS '+engine+' '+JSON.stringify(errors.slice(0,3)));
 if(mode){assert.deepEqual(errors,[]);assert.ok(open.done&&closed.done&&folded.done);assert.equal(show,1);assert.equal(hidden,0);for(const d of report){assert.notEqual(d.map,false);assert.equal(d.over,0);assert.equal(d.bad.length,0);assert.equal(d.hdrBad.length,0);assert.ok(d.lines>=2&&d.chars>0);if(d.name==='standard')assert.equal(d.id,start)}}
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
