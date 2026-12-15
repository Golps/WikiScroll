const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {chromium} = require('playwright');
const hash = body => createHash('sha256').update(body).digest('hex');
const origin = 'https://wikiscroll.com';
(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const ctx = await browser.newContext({locale:'en-US', viewport:{width:393,height:851}, hasTouch:true, isMobile:true, deviceScaleFactor:2, reducedMotion:'no-preference', serviceWorkers:'allow'});
    const page = await ctx.newPage(), errors = [];
    const cdp = await ctx.newCDPSession(page);
    const results = {manifest:0, shards:0, errors:0, images:0};
    const scripts = new Map();
    let cardRequests=0,images=0,offline=false;
    const status={};const blockedShell=new Set();
    ctx.on('response',r=>{const u=new URL(r.url());if(u.origin===origin&&!r.ok())blockedShell.add(u.pathname)});
    const log=(tag,data)=>console.log(tag,JSON.stringify(data));
    page.setDefaultTimeout(16000);
    page.on('pageerror',err=>errors.push(err.name));
    page.on('response', res=>{
      const u = new URL(res.url());
      if(u.origin===origin && /^\/[A-Za-z0-9_.-]+\.js$/.test(u.pathname))scripts.set(u.pathname+u.search,res.status());
      if (u.hostname === 'cards.wikiscroll.com') {
        if(!res.ok()) results.errors++;
        else if(u.pathname.endsWith('/current.json')) results.manifest++;
        else results.shards++;
      } else if (u.hostname.endsWith('.wikimedia.org') && res.ok()) results.images++;
    });
    // Ordinary static reads and a single short English reading session only.
    // No analytics, mutating requests, account state or unbounded fallback traffic.
    await ctx.route('**/*',route=>{
      const req=route.request(),u=new URL(req.url());
      if(offline||req.method()!=='GET')return route.abort();
      if(u.origin===origin && (u.pathname==='/' || u.pathname==='/manifest.json' || u.pathname==='/about/' || u.pathname==='/about.css' ||
          /^\/[A-Za-z0-9_.-]+\.js$/.test(u.pathname) || /^\/(?:_astro|data|translations|images|fonts)\//.test(u.pathname)))return route.continue();
      if(u.origin==='https://cards.wikiscroll.com' && /^\/v1\/en\/(?:current\.json|\d{8}(?:-\d+)?\/wiki-en-[1-5]\/\d+\.json)$/.test(u.pathname) && ++cardRequests<=6)return route.continue();
      if(['upload.wikimedia.org','thumb.wikimedia.org'].includes(u.hostname) && ['image','fetch'].includes(req.resourceType()) && ++images<=14)return route.continue();
      return route.abort();
    });
    const appResponse = page.waitForResponse(r=>r.url()===origin+'/app.js?v=125').catch(()=>null);
    const doc=await page.goto(origin+'/',{waitUntil:'domcontentloaded',timeout:30000});
    assert.equal(doc.status(),200);assert.equal(page.url(),origin+'/');
    assert.match(doc.headers()['content-type'],/text\/html/);
    const html=await doc.text();
    const built=require('node:fs').readFileSync('dist/index.html','utf8');
    const removeBeacon=s=>s.replace(/<script\b[^>]*\bsrc=["']https:\/\/static\.cloudflareinsights\.com\/[^>]*>[\s\S]*?<\/script>\s*/ig,'');
    const compact=s=>s.replace(/>\s+</g,'><').trim();
    const same=html===built,normalized=compact(removeBeacon(html))===compact(removeBeacon(built));
    const details={same,normalized,delta:html.length-built.length,edgeBeacon:removeBeacon(html)!==html,builtBeacon:removeBeacon(built)!==built};
    if(!normalized){
      details.diff=await page.evaluate(({live,built})=>{
        const parse=s=>new DOMParser().parseFromString(s,'text/html').documentElement;
        const a=parse(live),b=parse(built);
        const list=root=>[...root.querySelectorAll('*')].map(x=>[x.tagName,x.outerHTML]);
        const x=list(a),y=list(b),tags=x.map(e=>e[0]),compare=y.map(e=>e[0]);
        const diff=tags.filter((tag,i)=>x[i][1]!==y[i]?.[1]);
        return {domMatch:a.outerHTML===b.outerHTML,live:tags.length,build:compare.length,first:diff.slice(0,15),last:diff.slice(-6),localScripts:[...a.querySelectorAll('script[src]')].filter(s=>s.getAttribute('src').startsWith('/')).length};
      },{live:removeBeacon(html),built:removeBeacon(built)});
    }
    log('HTML_MATCH',details);
    const rawScripts=Array.from(html.matchAll(/<script\b[^>]*\bsrc=["'](\/app\.js\?[^"']+)["']/gi),m=>m[1]);
    console.log('LIVE HTML',doc.status(),rawScripts,'fromServiceWorker',doc.fromServiceWorker());
    assert.equal(doc.fromServiceWorker(),false);assert.deepEqual(rawScripts,['/app.js?v=125']);
    const head=await page.evaluate(()=>({
      title:document.title, canonical:document.querySelector('link[rel=canonical]')?.href,
      og:document.querySelector('meta[property="og:title"]')?.content,
      twitter:document.querySelector('meta[name="twitter:title"]')?.content,
      app:[...document.scripts].map(s=>s.getAttribute('src')).filter(s=>s?.startsWith('/app.js'))
    }));
    console.log('LIVE HOME',doc.status(),head.title,head.app,head.canonical);
    assert.equal(head.title,'WikiScroll: Swipe Through Wikipedia & Wikivoyage');
    assert.equal(head.canonical,origin+'/');
    assert.equal(head.og,'WikiScroll: Replace doomscrolling with discovery');
    assert.equal(head.twitter,head.og);
    assert.deepEqual(head.app,['/app.js?v=125']);
    const app=await appResponse;
    assert.equal(app?.status(),200);
    const appHash=hash(await app.body());
    console.log('LIVE APP SHA256',appHash);assert.equal(appHash,process.env.EXPECT_APP);
    const sw=await page.evaluate(async()=>{
      const r=await fetch('/sw.js',{cache:'no-store'}), bytes=await r.arrayBuffer();
      const text=new TextDecoder().decode(bytes);
      const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      return {status:r.status,sha,cache:r.headers.get('cache-control'),version:text.match(/wikiscroll-atlas-v\d+-[a-f0-9]{12}/)?.[0],hasReader:text.includes("'/app.js?v=125'"),compiled:!text.includes('/* ASTRO_STYLES */')&&text.includes('/_astro/')};
    });
    console.log('LIVE SHELL',JSON.stringify(sw));
    assert.equal(sw.status,200);assert.match(sw.version,/^wikiscroll-atlas-v147-[a-f0-9]{12}$/);
    assert.equal(sw.hasReader,true);assert.equal(sw.compiled,true);assert.equal(sw.sha,process.env.EXPECT_SHELL);
    await page.waitForFunction(()=>typeof getCurrentFeedCard==='function'&&document.querySelectorAll('#feed .card[data-id]').length>=4);
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    await page.waitForTimeout(400);
    const expectedScripts=['/lang.js?v=23','/i18n.js?v=56','/discovery.js?v=53','/app.js?v=125','/atlas.js?v=58','/features.js?v=77','/webmcp.js?v=2','/about.js?v=49'];
    console.log('LIVE ASSETS',JSON.stringify(expectedScripts.map(path=>[path,scripts.get(path)])));
    for(const path of expectedScripts)assert.equal(scripts.get(path),200,path);
    console.log('LIVE SUPPLY',JSON.stringify(results));
    assert.ok(results.manifest>=1 && results.shards>=1);assert.equal(results.errors,0);
    await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated',null,{timeout:36000}).catch(e=>{console.log('INSTALL',JSON.stringify({failures:blockedShell.size}));throw e});
    const cache=await page.evaluate(async()=>{
      const keys=(await caches.keys()).filter(k=>k.startsWith('wikiscroll-'));
      const name=keys.find(k=>k==='wikiscroll-atlas-v147-a56058bd9ddb');
      if(!name)return {keys};
      const registration=await navigator.serviceWorker.getRegistration(),c=await caches.open(name),js=await c.match('/app.js?v=125'),html=await c.match('/');
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await js.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
      return {keys,entries:(await c.keys()).length,active:registration.active.state,sw:registration.active.scriptURL,scope:registration.scope,formerlyCached:!!await c.match('/app.js?v=124'),correct:(await html.text()).includes('src="/app.js?v=125"'),digest};
    });
    log('PUBLIC_INSTALL',cache);
    assert.deepEqual(cache.keys,[sw.version]);assert.equal(cache.active,'activated');assert.equal(cache.digest,appHash);
    assert.ok(cache.correct&&!cache.formerlyCached);assert.equal(cache.sw,origin+'/sw.js');assert.equal(cache.scope,origin+'/');
    await page.evaluate(()=>{
      const r=window.realTrace={reset:0,flight:0,trust:0,first:getCurrentFeedCard(),next:getCurrentFeedCard().nextElementSibling};
      window.addEventListener('feed-reset',()=>r.reset++);
      window.addEventListener('touchend',e=>{if(e.isTrusted)r.trust++});
      const original=Element.prototype.animate;
      Element.prototype.animate=function(...args){if(this.matches('.card[data-id]'))r.flight++;return original.apply(this,args)};
    });
    const state=()=>page.evaluate(()=>{
      const c=getCurrentFeedCard(),f=document.querySelector('#feed'),likes=JSON.parse(localStorage.ws_liked||'[]');
      let point;
      for(const selector of ['.art-title','.art-body','.panel']){
        const node=c.querySelector(selector),r=node.getBoundingClientRect();
        for(const frac of [0.5,0.3,0.62]){
          const x=Math.round(r.left+r.width*.5),y=Math.round(r.top+r.height*frac),el=document.elementFromPoint(x,y);
          if(!point&&x>155&&x<innerWidth-155&&y>35&&y<innerHeight-110&&node.contains(el)&&el.closest('.card')===c&&!el.closest('button,.acts,a,[data-image-inspect]'))point=[x,y];
        }
      }
      return {id:c.dataset.id,next:c.nextElementSibling?.dataset.id,point,readable:c.querySelector('.art-title').innerText.trim().length>0&&c.querySelector('.art-body').innerText.trim().length>0,top:Math.round(c.getBoundingClientRect().top-f.getBoundingClientRect().top),saved:likes.length,correct:likes.length===1&&likes[0].id===c.dataset.id,marked:!!c.querySelector('.acts button.liked'),retained:realTrace.first.isConnected&&realTrace.next.isConnected,atNext:realTrace.next===c,locked:feedMotionLocked,resets:realTrace.reset,animations:realTrace.flight,trusted:realTrace.trust};
    });
    const first=await state();assert.ok(first.point&&first.readable&&!first.saved&&Math.abs(first.top)<=1);
    const [x,y]=first.point;
    const send=(type,dx,dy)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+dx,y:y+dy,id:1}]});
    await send('touchStart',0,0);
    for(const [dx,dy] of [[-44,11],[-104,52],[-148,94]]){await page.waitForTimeout(16);await send('touchMove',dx,dy)}
    await send('touchEnd');await page.waitForTimeout(1280);
    const after=await state();
    log('PUBLIC_DIAGONAL',{expected:first.next===after.id,retained:after.retained,atNext:after.atNext,locked:after.locked,animations:after.animations,resets:after.resets,saves:after.saved,readable:after.readable,trusted:after.trusted});
    assert.ok(first.next===after.id&&after.readable&&after.retained&&after.atNext&&!after.locked&&!after.saved&&after.trusted===1);assert.equal(after.resets,0);assert.equal(after.animations,2);
    await page.locator('#lb-'+after.id).tap();
    await page.waitForTimeout(830);
    const saved=await state();assert.ok(saved.id===after.id&&saved.correct&&saved.marked&&!saved.resets);
    await page.setViewportSize({width:951,height:585});
    await page.waitForFunction(id=>getCurrentFeedCard()?.dataset.id===id&&Math.abs(getCurrentFeedCard().getBoundingClientRect().top-document.querySelector('#feed').getBoundingClientRect().top)<=1,after.id);
    await page.waitForTimeout(380);
    const unfolded=await state();assert.ok(unfolded.id===after.id&&unfolded.correct&&unfolded.marked&&unfolded.readable);
    const beforeOffline=await page.evaluate(()=>localStorage.ws_liked);assert.ok(beforeOffline?.length);
    log('PUBLIC_SAVE',{retained:saved.correct,unfolded:unfolded.correct,visible:unfolded.readable,requests:cardRequests,errors:errors.length});
    offline=true;await ctx.setOffline(true);
    const q=await ctx.newPage();q.setDefaultTimeout(14000);q.on('pageerror',err=>errors.push(err.name));
    const offScript=q.waitForResponse(r=>r.url()===origin+'/app.js?v=125').catch(()=>null);
    const off=await q.goto(origin+'/',{waitUntil:'load',timeout:23000});const script=await offScript;
    assert.equal(off.status(),200);assert.ok(off.fromServiceWorker()&&script?.fromServiceWorker());assert.equal(hash(await script.body()),appHash);
    if(await q.locator('#likesBtn').isVisible())await q.locator('#likesBtn').tap();
    else {await q.locator('#burgerBtn').tap();await q.locator('#burgerLikesBtn').tap()}
    await q.locator('#lp.open #likedList .li').first().waitFor({state:'visible'});
    assert.equal(await q.locator('#likedList .li').count(),1);
    const offlineMarker=await q.locator('#likedList .li-offline').textContent();
    assert.match(offlineMarker,/Available offline/);await q.locator('#likedList [data-read]').tap();
    await q.locator('#ambientOverlay.open #ambientTitle').waitFor({state:'visible'});
    await q.waitForFunction(()=>document.querySelector('#ambientExcerpt')?.textContent?.trim().length>0);
    const view=await q.evaluate(()=>{const record=JSON.parse(localStorage.ws_liked)[0];return {offline:!navigator.onLine,title:document.querySelector('#ambientTitle').textContent===record.title,text:record.body.startsWith(document.querySelector('#ambientExcerpt').textContent),controlled:navigator.serviceWorker.controller?.state}});
    assert.ok(view.offline&&view.title&&view.text&&view.controlled==='activated');assert.ok((await q.evaluate(()=>localStorage.ws_liked))===beforeOffline);assert.equal(errors.length,0);
    log('PUBLIC_OFFLINE',{...view,script:script.fromServiceWorker(),document:off.fromServiceWorker(),unchanged:true,errors:errors.length});
    await ctx.close();
  }finally{await browser.close()}
})().catch(e=>{console.error(e.name,String(e.message).split('\n')[0].slice(0,110),e.stack?.split('\n').filter(x=>x.includes('origin-release.cjs:')).slice(0,2));process.exitCode=1});
