const assert=require('node:assert/strict'),fs=require('node:fs/promises'),http=require('node:http'),path=require('node:path');
const {createHash}=require('node:crypto'),{chromium}=require('playwright');
const previous=path.resolve(process.argv[2]),release=path.resolve('dist');
let root=previous,offline=false,homeReads=0;
const swReads=[],misses=[],errors=[];
const sum=body=>createHash('sha256').update(body).digest('hex');
const type={'.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml','.ico':'image/x-icon','.png':'image/png','.json':'application/json','.woff2':'font/woff2'};
const server=http.createServer(async(req,res)=>{
  const u=new URL(req.url,'http://127.0.0.1'),p=u.pathname,dir=root;
  const send=(code,contentType,data)=>{res.writeHead(code,{'Content-Type':contentType,'Cache-Control':p.startsWith('/_astro/')?'public,max-age=31536000,immutable':'no-cache'});res.end(data)};
  if(req.method!=='GET'||offline)return send(503,'text/plain','');
  if(p==='/api/today')return send(200,'application/json','{"seeds":[],"matches":{}}');
  if(p.startsWith('/api/'))return send(503,'text/plain','');
  const file=path.resolve(dir,'.'+p+(p.endsWith('/')?'index.html':''));
  if(!file.startsWith(dir+path.sep))return send(400,'text/plain','');
  try{
    const bytes=await fs.readFile(file);
    if(p==='/sw.js')swReads.push(dir===previous?'v147':'v148');
    if(p==='/')homeReads++;
    return send(200,type[path.extname(file)]||'application/octet-stream',bytes);
  }catch{misses.push(p);return send(404,'text/plain','')}
});
const onlineFixture=Array.from({length:300},(_,i)=>({
  id:'w'+(70001+i),src:'wiki',title:'Island '+i,
  body:('The cliffs and coves shelter a small harbor. Each spring, a ferry brings visitors from the mainland to the island. A footpath traces the headland from the lighthouse to the pier. ').repeat(3),
  url:'https://en.wikipedia.org/wiki/Island_'+i,img:''
}));
const book='My reading list';
const cachedShell=async(page,version,app)=>{
  const target=await page.evaluate(async({version,app})=>{
    const keys=(await caches.keys()).filter(n=>n.startsWith('wikiscroll-'));
    const name=keys.find(n=>n.startsWith('wikiscroll-atlas-v'+version+'-'));
    if(!name)return {keys};
    const cache=await caches.open(name),home=await cache.match('/'),js=await cache.match('/app.js?v='+app);
    const html=home&&await home.text(),bytes=js&&await js.arrayBuffer();
    const digest=bytes&&Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    return {keys,digest,controlled:navigator.serviceWorker.controller?.state,home:html?.includes('src="/app.js?v='+app+'"'),
      app:document.querySelector('script[src^="/app.js?"]')?.getAttribute('src'),online:navigator.onLine};
  },{version,app});
  console.log('CACHE',JSON.stringify(target));
  assert.equal(target.keys.length,1);assert.match(target.keys[0],new RegExp('^wikiscroll-atlas-v'+version+'-[a-f0-9]{12}$'));
  assert.equal(target.digest,sum(await fs.readFile(path.join(root,'app.js'))));
  assert.equal(target.controlled,'activated');assert.ok(target.home);assert.equal(target.app,'/app.js?v='+app);assert.equal(target.online,!offline);
};
const expectControl=async(page,ver,timeout=15000)=>{
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline){
    const ok=await page.evaluate(async ver=>{
      const names=(await caches.keys()).filter(k=>k.startsWith('wikiscroll-'));
      return navigator.serviceWorker.controller?.state==='activated'&&names.length===1&&names[0].startsWith('wikiscroll-atlas-v'+ver+'-');
    },ver);
    if(ok)return;
    await page.waitForTimeout(120);
  }
  const e=new Error('No active controller for v'+ver);e.name='TimeoutError';throw e;
};
const saved=page=>page.evaluate(async()=>{
  const request=indexedDB.open('wikiscroll');
  const mirror=await new Promise((resolve,reject)=>{
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result,q=db.transaction('articles','readonly').objectStore('articles').getAll();
      q.onerror=()=>reject(q.error);q.onsuccess=()=>{db.close();resolve(q.result)};
    };
  });
  return {likes:JSON.parse(localStorage.ws_liked||'[]'),collections:JSON.parse(localStorage.ws_collections||'[]'),mirror};
});
const showSaved=async page=>{
  if(await page.locator('#likesBtn').isVisible())await page.locator('#likesBtn').tap();
  else {await page.locator('#burgerBtn').tap();await page.locator('#burgerLikesBtn').tap()}
  await page.locator('#lp.open #likedList .li').first().waitFor({state:'visible'});
};
const guard=page=>page.on('pageerror',err=>{errors.push(err.message);console.log('Page error',err.name,err.message.slice(0,90))});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'chrome',args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  try{
    const ctx=await browser.newContext({viewport:{width:382,height:580},isMobile:true,hasTouch:true,locale:'en-US',reducedMotion:'reduce',serviceWorkers:'allow'});
    ctx.setDefaultTimeout(12000);
    await ctx.route('https://**/*',route=>{
      const u=new URL(route.request().url());
      if(offline||u.origin!=='https://cards.wikiscroll.com')return route.abort();
      const headers={'access-control-allow-origin':'*'};
      if(u.pathname==='/v1/en/current.json')return route.fulfill({headers,json:{v:1,base:'fixture/',build:'fixture',sets:{'wiki-en-3':3}}});
      const match=u.pathname.match(/^\/v1\/en\/fixture\/wiki-en-3\/([012])\.json$/);
      if(!match)return route.abort();
      const index=100*Number(match[1]);return route.fulfill({headers,json:onlineFixture.slice(index,index+100)});
    });
    const p=await ctx.newPage();guard(p);
    assert.equal((await p.goto(origin+'/')).status(),200);
    await expectControl(p,147);await cachedShell(p,147,125);
    const oldDoc=await p.reload();
    assert.ok(oldDoc.fromServiceWorker());await p.locator('#feed .card[data-id]').nth(3).waitFor({state:'attached'});
    await p.evaluate(()=>document.fonts.ready.then(()=>true));
    const id=await p.evaluate(()=>getCurrentFeedCard().dataset.id);
    assert.match(id,/^w\d+$/);
    const button=p.locator('#lb-'+id);await button.tap();
    await p.locator('#lb-'+id+'.liked').waitFor({state:'visible'});
    await showSaved(p);
    await p.locator('#likedList [data-collect]').tap();
    await p.locator('dialog[open] .collection-create').tap();
    const input=p.locator('dialog[open] form input');
    await input.fill(book);await input.press('Enter');
    await p.locator('#collTabs [data-cid="0"]').waitFor({state:'visible'});
    const baseline=await saved(p);
    assert.equal(baseline.likes.length,1);assert.equal(baseline.likes[0].id,id);
    assert.deepEqual(baseline.mirror,baseline.likes);assert.deepEqual(baseline.collections,[{name:book,ids:[id]}]);
    console.log('WARM V147 PASS',browser.version(),'real Save, Collect, localStorage and IndexedDB, old shell controlled reload');
    // The ambient reader fits whole sentences to the screen. Compare the
    // rendered excerpt on the two revisions as well as every stored byte.
    await ctx.setOffline(true);await p.waitForFunction(()=>!navigator.onLine);
    await p.locator('#collTabs [data-cid="0"]').tap();
    await p.locator('#likedList [data-read]').tap();
    await p.locator('#ambientOverlay.open #ambientTitle').waitFor({state:'visible'});
    assert.equal(await p.locator('#ambientTitle').textContent(),baseline.likes[0].title);
    await p.evaluate(()=>document.fonts.ready.then(()=>true));await p.waitForTimeout(250);
    const originalExcerpt=await p.locator('#ambientExcerpt').textContent();
    assert.ok(originalExcerpt.length>90&&baseline.likes[0].body.startsWith(originalExcerpt));
    assert.deepEqual(await saved(p),baseline);
    const storedBytes=page=>page.evaluate(()=>[localStorage.ws_liked,localStorage.ws_collections]);
    const originalBytes=await storedBytes(p);
    console.log('OLD OFFLINE',originalExcerpt.length,'rendered of',baseline.likes[0].body.length,'stored characters');
    await p.locator('#ambientClose').tap();
    await ctx.setOffline(false);await p.waitForFunction(()=>navigator.onLine);
    const cdp=await ctx.newCDPSession(p);
    async function swipeOnCachedShell(version,expectRefresh){
      await p.emulateMedia({reducedMotion:'no-preference'});
      const doc=await p.reload({waitUntil:'load'});assert.ok(doc.fromServiceWorker());
      await p.locator('#feed .card[data-id]').nth(3).waitFor({state:'attached'});
      await p.evaluate(()=>document.fonts.ready.then(()=>true));await p.waitForTimeout(850);
      const before=await p.evaluate(()=>{
        const first=getCurrentFeedCard(),feed=document.getElementById('feed'),title=first.querySelector('.art-title');
        const hitTests=[];
        for(const selector of ['.art-body','.art-title','.panel']){
          const node=first.querySelector(selector),r=node.getBoundingClientRect();
          for(const dy of [0.48,0.32,0.73])for(const dx of [0.5,0.57,0.43]){
            const x=Math.round(r.left+r.width*dx),y=Math.round(r.top+r.height*dy),el=document.elementFromPoint(x,y);
            const hit=x>150&&y>100&&y<innerHeight-100&&node.contains(el)&&el.closest('.card')===first&&!el.closest('button,.acts,a,[data-image-inspect]');
            hitTests.push({x,y,selector,top:el?.className?.baseVal||el?.className||el?.tagName,hit});
          }
        }
        const pt=hitTests.find(t=>t.hit)||hitTests[0],x=pt.x,y=pt.y;
        const next=first.nextElementSibling;
        const X=window.swMotion={first,next,events:[],time:performance.now()};
        const mark=(type,...args)=>X.events.push([Math.round(performance.now()-X.time),type,...args]);
        window.addEventListener('feed-reset',()=>mark('reset',fillGeneration));
        for(const k of ['touchstart','touchend'])window.addEventListener(k,e=>mark(k,e.isTrusted,document.getElementById('ptrIndicator').className));
        const anim=Element.prototype.animate;
        Element.prototype.animate=function(...args){if(this.matches('.card[data-id]'))mark('animation',this.dataset.id,Math.round(args[1].duration));return anim.apply(this,args)};
        return {x,y,hit:pt.hit,target:pt.top,...(!pt.hit?{positions:hitTests.filter((_,i)=>i%3===0)}:{}),offset:feed.scrollTop,initial:first.dataset.id,next:next.dataset.id,gen:fillGeneration,control:navigator.serviceWorker.controller?.state,app:document.querySelector('script[src^="/app.js"]').getAttribute('src')};
      });
      assert.ok(before.hit&&before.control==='activated'&&before.offset===0,JSON.stringify(before));
      assert.equal(before.app,'/app.js?v='+(version===147?125:126));
      const send=(type,dx,dy)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:before.x+dx,y:before.y+dy,id:1}]});
      await send('touchStart',0,0);
      for(const [x,y] of [[-44,11],[-104,52],[-148,94]]){await p.waitForTimeout(15);await send('touchMove',x,y)}
      await send('touchEnd');
      await p.waitForTimeout(1290);
      const after=await p.evaluate(()=>({final:getCurrentFeedCard()?.dataset.id,firstKept:swMotion.first.isConnected,nextKept:swMotion.next.isConnected,atNext:getCurrentFeedCard()===swMotion.next,gen:fillGeneration,events:swMotion.events,locked:feedMotionLocked,delivery:performance.getEntriesByType('resource').filter(x=>x.name.includes('/app.js?')).map(x=>x.workerStart>0)}));
      console.log('CACHED_GESTURE',JSON.stringify({version,before,after}));
      assert.equal(after.gen-before.gen,Number(expectRefresh));assert.equal(after.firstKept,!expectRefresh);assert.equal(after.nextKept,!expectRefresh);assert.equal(after.atNext,!expectRefresh);
      assert.equal(after.events.filter(e=>e[1]==='animation').length,2);assert.ok(after.events.some(e=>e[1]==='touchend'&&e[2]));
      assert.deepEqual(await saved(p),baseline);assert.deepEqual(await storedBytes(p),originalBytes);
      await p.emulateMedia({reducedMotion:'reduce'});
    }
    await swipeOnCachedShell(147,false);
    root=release;
    await p.reload();
    let method='normal reload';
    try{await expectControl(p,148,12000)}
    catch(e){
      if(e.name!=='TimeoutError')throw e;
      method='browser registration.update after reload';
      await p.evaluate(async()=>{const reg=await navigator.serviceWorker.getRegistration();await reg.update()});
      await expectControl(p,148);
    }
    const updatedDoc=await p.reload();assert.ok(updatedDoc.fromServiceWorker());
    await cachedShell(p,148,126);assert.deepEqual(await saved(p),baseline);
    assert.ok(swReads.includes('v147')&&swReads.includes('v148'));
    console.log('UPGRADE PASS',method,JSON.stringify(swReads),'old cache retired, original data intact');
    await swipeOnCachedShell(148,false);
    await p.close();
    offline=true;
    const reads=homeReads;
    server.close();server.closeAllConnections();
    await ctx.setOffline(true);
    const q=await ctx.newPage();guard(q);
    const app=q.waitForResponse(r=>r.url()===origin+'/app.js?v=126').catch(()=>null);
    const offDoc=await q.goto(origin+'/',{waitUntil:'load'});
    assert.equal(offDoc.status(),200);assert.ok(offDoc.fromServiceWorker());
    const offApp=await app;assert.ok(offApp?.fromServiceWorker());assert.equal(offApp.status(),200);
    assert.equal(sum(await offApp.body()),sum(await fs.readFile(path.join(release,'app.js'))));
    await cachedShell(q,148,126);
    await showSaved(q);
    assert.equal(await q.locator('#likedList .li-ttl').innerText(),baseline.likes[0].title);
    assert.equal(await q.locator('#collTabs [data-cid="0"]').innerText(),book+' (1)');
    await q.locator('#collTabs [data-cid="0"]').tap();
    await q.locator('#collTabs [data-cid="0"].on').waitFor({state:'visible'});
    assert.equal(await q.locator('#likedList .li').count(),1);
    assert.equal(await q.locator('#likedList [data-read]').getAttribute('data-read'),baseline.likes[0].url);
    assert.match(await q.locator('#likedList .li-offline').textContent(),/Available offline/);
    await q.locator('#likedList [data-read]').tap();
    await q.locator('#ambientOverlay.open #ambientTitle').waitFor({state:'visible'});
    assert.equal(await q.locator('#ambientTitle').textContent(),baseline.likes[0].title);
    await q.evaluate(()=>document.fonts.ready.then(()=>true));await q.waitForTimeout(250);
    const upgradedExcerpt=await q.locator('#ambientExcerpt').textContent();
    console.log('NEW OFFLINE',upgradedExcerpt.length,'rendered of',(await saved(q)).likes[0].body.length,'stored characters');
    assert.equal(upgradedExcerpt,originalExcerpt);
    assert.deepEqual(await storedBytes(q),originalBytes);
    assert.deepEqual(await saved(q),baseline);assert.equal(homeReads,reads);assert.deepEqual(errors,[]);
    console.log('OFFLINE PASS new tab, server stopped, HTML and v126 from service worker, original collection, same fitted excerpt, full text and collection bytes plus IndexedDB mirror intact; zero page errors');
    await ctx.close();
  }finally{await browser.close()}
})().catch(e=>{console.error('Diagnostics',JSON.stringify({swReads,misses:misses.slice(0,10),errors:errors.length}));console.error(e);process.exitCode=1}).finally(()=>{if(server.listening)server.close()});
