const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {chromium} = require('playwright');
const hash = body => createHash('sha256').update(body).digest('hex');
const origin = 'https://wikiscroll.com';
(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const ctx = await browser.newContext({locale:'en-US', viewport:{width:382,height:580}, hasTouch:true, isMobile:true, deviceScaleFactor:2, reducedMotion:'reduce', serviceWorkers:'block'});
    const page = await ctx.newPage(), errors = [];
    const cdp = await ctx.newCDPSession(page);
    const results = {manifest:0, shards:0, errors:0, images:0};
    const scripts = new Map();
    let cardRequests = 0;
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
    await page.route('**/*',route=>{
      const req=route.request(),u=new URL(req.url());
      if(req.method()!=='GET')return route.abort();
      if(u.origin===origin && (u.pathname==='/' || u.pathname==='/manifest.json' ||
          /^\/[A-Za-z0-9_.-]+\.js$/.test(u.pathname) || /^\/(?:_astro|data|translations|images|fonts)\//.test(u.pathname)))return route.continue();
      if(u.origin==='https://cards.wikiscroll.com' && /^\/v1\/en\/(?:current\.json|\d{8}(?:-\d+)?\/wiki-en-[1-5]\/\d+\.json)$/.test(u.pathname) && ++cardRequests<=6)return route.continue();
      if(['upload.wikimedia.org','thumb.wikimedia.org'].includes(u.hostname) && req.resourceType()==='image')return route.continue();
      return route.abort();
    });
    const appResponse = page.waitForResponse(r=>r.url()===origin+'/app.js?v=124').catch(()=>null);
    const doc=await page.goto(origin+'/',{waitUntil:'domcontentloaded',timeout:30000});
    assert.equal(doc.status(),200);assert.equal(page.url(),origin+'/');
    assert.match(doc.headers()['content-type'],/text\/html/);
    const html=await doc.text();
    const rawScripts=Array.from(html.matchAll(/<script\b[^>]*\bsrc=["'](\/app\.js\?[^"']+)["']/gi),m=>m[1]);
    console.log('LIVE HTML',doc.status(),rawScripts,'fromServiceWorker',doc.fromServiceWorker());
    assert.equal(doc.fromServiceWorker(),false);assert.deepEqual(rawScripts,['/app.js?v=124']);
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
    assert.deepEqual(head.app,['/app.js?v=124']);
    const app=await appResponse;
    assert.equal(app?.status(),200);
    const appHash=hash(await app.body());
    console.log('LIVE APP SHA256',appHash);assert.equal(appHash,process.env.EXPECT_APP);
    const sw=await page.evaluate(async()=>{
      const r=await fetch('/sw.js',{cache:'no-store'}), bytes=await r.arrayBuffer();
      const text=new TextDecoder().decode(bytes);
      const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      return {status:r.status,sha,cache:r.headers.get('cache-control'),version:text.match(/wikiscroll-atlas-v\d+-[a-f0-9]{12}/)?.[0],hasReader:text.includes("'/app.js?v=124'"),compiled:!text.includes('/* ASTRO_STYLES */')&&text.includes('/_astro/')};
    });
    console.log('LIVE SHELL',JSON.stringify(sw));
    assert.equal(sw.status,200);assert.match(sw.version,/^wikiscroll-atlas-v146-[a-f0-9]{12}$/);
    assert.equal(sw.hasReader,true);assert.equal(sw.compiled,true);assert.equal(sw.sha,process.env.EXPECT_SHELL);
    await page.waitForFunction(()=>typeof getCurrentFeedCard==='function'&&document.querySelectorAll('#feed .card[data-id]').length>=4);
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    await page.waitForTimeout(400);
    const expectedScripts=['/lang.js?v=23','/i18n.js?v=56','/discovery.js?v=53','/app.js?v=124','/atlas.js?v=58','/features.js?v=77','/webmcp.js?v=2','/about.js?v=49'];
    console.log('LIVE ASSETS',JSON.stringify(expectedScripts.map(path=>[path,scripts.get(path)])));
    for(const path of expectedScripts)assert.equal(scripts.get(path),200,path);
    console.log('LIVE SUPPLY',JSON.stringify(results));
    assert.ok(results.manifest>=1 && results.shards>=1);assert.equal(results.errors,0);
    const snapshot=()=>page.evaluate(()=>{
      const c=getCurrentFeedCard(), title=c.querySelector('.art-title'), body=c.querySelector('.art-body'), rect=title.getBoundingClientRect();
      const x=Math.round(rect.left+rect.width*.60),y=Math.round(rect.top+rect.height*.5);
      const ids=JSON.parse(localStorage.ws_liked||'[]').map(a=>a.id);
      return {id:c.dataset.id,next:c.nextElementSibling?.dataset.id,x,y,titleHit:title.contains(document.elementFromPoint(x,y)),
        readable:!!title.innerText.trim()&&!!body.innerText.trim()&&body.clientHeight>0,top:Math.round(c.getBoundingClientRect().top-document.querySelector('#feed').getBoundingClientRect().top),
        saved:ids.length,marked:!!c.querySelector('.acts button.liked'),correct:ids.length===1&&ids[0]===c.dataset.id};
    });
    const swipe=async s=>{
      const {x,y}=s;
      assert.ok(s.titleHit&&s.readable&&Math.abs(s.top)<=1&&x>150);
      const send=(type,n)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x-n,y,id:1}]});
      await send('touchStart',0);await send('touchMove',65);await send('touchMove',145);await send('touchEnd',145);
      await page.waitForFunction(id=>!feedMotionLocked&&getCurrentFeedCard()?.dataset.id===id,s.next,{timeout:4000});
      const next=await snapshot();assert.equal(next.saved,0);assert.ok(next.readable);
      return next;
    };
    const first=await snapshot();assert.equal(first.saved,0);
    const second=await swipe(first),third=await swipe(second);
    assert.equal(new Set([first.id,second.id,third.id]).size,3);
    assert.ok(third.titleHit);assert.ok(Math.abs(third.top)<=1);
    await page.waitForTimeout(420);
    await page.touchscreen.tap(third.x,third.y);await page.waitForTimeout(70);await page.touchscreen.tap(third.x,third.y);
    const saved=await snapshot();
    assert.equal(saved.id,third.id);assert.ok(saved.correct&&saved.marked);
    await page.setViewportSize({width:951,height:585});
    await page.waitForFunction(id=>getCurrentFeedCard()?.dataset.id===id&&Math.abs(getCurrentFeedCard().getBoundingClientRect().top-document.querySelector('#feed').getBoundingClientRect().top)<=1,third.id);
    await page.waitForTimeout(360);
    const unfolded=await snapshot();
    assert.equal(unfolded.id,third.id);assert.ok(unfolded.correct&&unfolded.marked&&unfolded.readable);
    assert.equal(errors.length,0);
    console.log('LIVE READER PASS',browser.version(),'three readable cards, two skips with no save, same-card double tap, unfolding retained the card, zero page errors');
    await ctx.close();
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
