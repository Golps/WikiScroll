import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {extname,join,resolve,sep} from 'node:path';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import test from 'node:test';

const chrome=[process.env.CHROME_BIN,'google-chrome','chrome','chromium'].filter(Boolean)
  .find(exe=>spawnSync(exe,['--version'],{timeout:3000,stdio:'ignore'}).status===0);
const editions=['en','es','ar','de','fr','he','hi','it','ja','ko','nl','pl','pt','ru','zh'];
const topics=['arts','history','food'];

async function eventually(get,accept,label,limit=4500){
  const deadline=Date.now()+limit;let value,error;
  while(Date.now()<deadline){
    try{value=await get();if(accept(value))return value;}catch(e){error=e;}
    await sleep(40);
  }
  throw Error(label+': '+JSON.stringify(value)+(error?' ('+error.message+')':''));
}

test('built WikiScroll mixes three selected topics in Chrome across all editions', {skip:!chrome&&'Chrome not installed',timeout:90000}, async(t)=>{
  const root=resolve('dist');
  const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
  let fixtureScript='';
  const server=createServer(async(req,res)=>{
    const pathname=new URL(req.url,'http://localhost').pathname;
    const file=resolve(root,'.'+(pathname.endsWith('/')?pathname+'index.html':pathname));
    try{
      if(!file.startsWith(root+sep))throw Error('Not a static asset');
      let bytes=await readFile(file);
      if(pathname==='/')bytes=bytes.toString('utf8').replace(/<head(?:\s[^>]*)?>/i,head=>head+'<script>'+fixtureScript+'</script>');
      res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'}).end(bytes);
    }catch{res.writeHead(404).end();}
  });
  server.listen(0,'127.0.0.1');
  t.after(()=>new Promise(done=>{server.close(done);server.closeAllConnections();}));
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const profile=await mkdtemp(join(tmpdir(),'wikiscroll-browser-'));
  const child=spawn(chrome,['--headless','--disable-gpu','--remote-debugging-port=0','--user-data-dir='+profile,'--disable-background-networking','--no-first-run','about:blank'],{stdio:'ignore'});
  let launchError;
  child.on('error', e=>{launchError=e;});
  t.after(async()=>{if(child.exitCode===null&&!launchError){child.kill();await Promise.race([once(child,'exit'),sleep(2000)]);}await rm(profile,{recursive:true,force:true,maxRetries:4});});
  const targets=await eventually(async()=>{
    if(launchError)throw launchError;
    if(child.exitCode!==null||child.signalCode)throw Error('Chrome exited during startup ('+(child.signalCode||child.exitCode)+')');
    const port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];
    return (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  },x=>Array.isArray(x)&&x.some(p=>p.type==='page'),'Chrome startup',20000);
  const ws=new WebSocket(targets.find(p=>p.type==='page').webSocketDebuggerUrl);
  t.after(()=>ws.close());
  await once(ws,'open');
  let id=0;const pending=new Map(),exceptions=[];
  ws.addEventListener('message',({data})=>{
    const msg=JSON.parse(data);
    if(msg.method==='Fetch.requestPaused'){
      send('Fetch.fulfillRequest',{requestId:msg.params.requestId,responseCode:200,
        responseHeaders:[{name:'Content-Type',value:'image/gif'}],
        body:'R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=='}).catch(e=>exceptions.push(e.message));
      return;
    }
    if(msg.method==='Runtime.exceptionThrown')exceptions.push(msg.params.exceptionDetails.exception?.description||msg.params.exceptionDetails.text);
    if(!msg.id||!pending.has(msg.id))return;
    const {resolve,reject,timer}=pending.get(msg.id);pending.delete(msg.id);clearTimeout(timer);
    msg.error?reject(Error(msg.error.message)):resolve(msg.result);
  });
  const send=(method,params={})=>new Promise((resolve,reject)=>{
    const n=++id;const timer=setTimeout(()=>{pending.delete(n);reject(Error(method+' timed out'));},5000);
    pending.set(n,{resolve,reject,timer});ws.send(JSON.stringify({id:n,method,params}));
  });
  const run=async expression=>{
    const r=await send('Runtime.evaluate',{expression,returnByValue:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result?.value;
  };
  await send('Runtime.enable');
  await send('Network.enable');
  // Keep the travel photo available until its failure is triggered during a swipe.
  await send('Fetch.enable',{patterns:[{urlPattern:'https://example.invalid/wiki-fixture.gif'}]});
  await send('Network.setBypassServiceWorker',{bypass:true});
  // Serve fixture shards inside a clean browser. No live API calls or writes.
  const todayText='The city opened its first public library on this date.';
  fixtureScript=`(()=>{
    const topics=${JSON.stringify(topics)},editions=${JSON.stringify(editions)};
    const fetchReal=window.fetch.bind(window);
    const seen=[];
    window.wikiTestRequests=seen;
    window.fetch=async (request,init)=>{
      const url=new URL(typeof request==='string'?request:request.url||request,location.href);
      if(url.origin===location.origin&&url.pathname==='/api/today'&&url.searchParams.get('lang')==='es'&&navigator.onLine){
        return Response.json({matches:{w123:{k:'event',y:1901,text:${JSON.stringify(todayText)}}},seeds:[]});
      }
      if(['es.wikipedia.org','fr.wikipedia.org'].includes(url.hostname)&&url.pathname==='/w/api.php'&&url.searchParams.get('pageids')==='123'){
        if(!navigator.onLine)throw new TypeError('Offline');
        const lang=url.hostname.split('.')[0];
        return Response.json({query:{pages:{123:{pageid:123,ns:0,title:lang+' shared article',
          extract:'A shared article with enough text to read offline.',fullurl:url.origin+'/wiki/Shared'}}}});
      }
      if(url.hostname==='cards.wikiscroll.com'){
        if(!navigator.onLine)throw new TypeError('Offline');
        const [,v,lang,base,set]=url.pathname.split('/');
        if(base==='current.json'){
          const names=[...topics.map(t=>'topic-'+lang+'-'+t+'-3'),'wiki-'+lang+'-3','how-'+lang];
          const sets=Object.fromEntries(names.map(set=>[set,2]));
          sets['how-'+lang+'-heritage']=1;
          return Response.json({v:1,base:'fixture/',build:'fixture',tripStyles:2,sets});
        }
        seen.push(set);
        const topic=topics.find(t=>set.includes('-'+t+'-'))||'default',travel=set.startsWith('how-');
        const slot=topics.includes(topic)?topics.indexOf(topic)+1:5;
        const offset=editions.indexOf(lang)*100000+slot*1000+(url.pathname.endsWith('/1.json')?100:0);
        return Response.json(Array.from({length:100},(_,i)=>({
          id:(travel?'v':'w')+(offset+i+1),src:travel?'how':'wiki',topic,...(travel?{img:'https://example.invalid/wiki-fixture.gif'}:{}),
          title:lang+'/'+topic+'/'+(i+1),body:'Fixture introduction with enough text for a WikiScroll article.',
          url:'https://'+lang+'.'+(travel?'wikivoyage':'wikipedia')+'.org/wiki/Fixture_'+(offset+i+1)
        })));
      }
      if(url.origin!==location.origin||url.pathname.startsWith('/api/'))return new Response('',{status:503});
      return fetchReal(request,init);
    };
  })();`;
  const titles=()=>run("[...document.querySelectorAll('#feed .card[data-id] .art-title')].map(e=>e.textContent)");
  const mix=async lang=>eventually(titles,x=>x?.length>=9&&x.slice(0,9).every(s=>s.startsWith(lang+'/'))&&new Set(x.slice(0,9).map(s=>s.split('/')[1])).size===3,'Mixed topics in '+lang);
  await send('Page.navigate',{url:origin+'/?lang=es'});
  try{await eventually(titles,x=>x?.some(s=>s.startsWith('es/default/')),'Unfiltered Spanish feed',12000);}
  catch(error){
    throw Error(error.message+'; '+JSON.stringify({exceptions, page:await run("({href:location.href,title:document.title,feed:document.querySelector('#feed')?.innerText?.slice(0,300),scripts:[...document.scripts].map(s=>s.getAttribute('src')).filter(Boolean),shards:window.wikiTestRequests,lang:document.querySelector('#langTxt')?.innerText})")}));
  }
  // CSS snap-stop alone can still skip several articles in one wheel event.
  await eventually(titles,x=>x?.length>=6,'Enough cards to detect an overshoot');
  const [x,y,height]=await run(`(()=>{
    const feed=document.querySelector('#feed');
    feed.addEventListener('scrollend',()=>{window.wheelStop=feed.scrollTop;},{once:true});
    return [innerWidth/2,innerHeight/2,feed.clientHeight];
  })()`);
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaX:0,deltaY:height*4});
  assert.equal(await eventually(()=>run('window.wheelStop'),Number.isFinite,'Wheel snap'),height);
  await run("document.querySelector('#topicsBtn').click(); for(const key of ['arts','history','food'])document.querySelector('#topicSheet [data-tid='+key+']').click();document.querySelector('#topicClose').click();");
  await mix('es');
  await send('Page.reload');
  await mix('es');
  for(const lang of editions.filter(l=>l!=='es')){
    await run(`document.querySelector('#langBtn').click();document.querySelector('#langDd [data-c='+${JSON.stringify(lang)}+']').click();`);
    await mix(lang);
  }
  await run("document.querySelector('#topicsBtn').click();for(const key of ['arts','history'])document.querySelector('#topicSheet [data-tid='+key+']').click();document.querySelector('#topicClose').click();");
  await eventually(titles,x=>x?.length>=8&&x.slice(0,8).every(s=>s.startsWith('zh/food/')),'Single-topic feed');
  // Safari 27.1 small and large viewports on iPhone Duo. Exercise a single
  // live feed through cover, unfolded, split view, rotation and folding.
  const resize=async(width,height)=>{
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:true});
    await eventually(()=>run('[innerWidth,innerHeight]'),([w,h])=>w===width&&h===height,'Viewport '+width+'x'+height);
  };
  // A card with no figure should not leave an empty image column in light mode.
  await resize(594,368);
  await run("if (!document.body.classList.contains('light')) document.querySelector('#headerTheme').click()");
  await eventually(()=>run(`(()=>{
    const panel=getCurrentFeedCard().querySelector('.panel');
    return document.body.classList.contains('light') && !panel.querySelector('.art-media') &&
      panel.querySelector('.art-title').offsetWidth>=panel.clientWidth*.9;
  })()`),Boolean,'Text-only card spans both columns');
  await run("document.querySelector('#headerTheme').click();document.querySelector('#hBtn').click()");
  await eventually(()=>run("document.querySelectorAll('#feed .card.how[data-id]').length"),n=>n>=8,'Travel feed');
  await resize(382,580);
  await run(`const heldCard=document.querySelectorAll('#feed .card.how[data-id]')[3];
    heldCard.scrollIntoView({block:'start',behavior:'instant'})`);
  const geometry=()=>run(`(()=>{
    const body=heldCard.querySelector('.art-body'), excerpt=body.querySelector('.excerpt-fit');
    const visible=el=>{
      const r=el.getBoundingClientRect();
      return el.checkVisibility({visibilityProperty:true}) && r.width>0 && r.height>0 &&
        r.top>=-1 && r.left>=-1 && r.bottom<=innerHeight+1 && r.right<=innerWidth+1 &&
        el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    };
    const actions=[...heldCard.querySelectorAll('.acts button,.map-btn')];
    const image=heldCard.querySelector('.art-media').getBoundingClientRect();
    const title=heldCard.querySelector('.art-title');
    return {
      top:heldCard.getBoundingClientRect().top-document.querySelector('#feed').getBoundingClientRect().top,
      title:visible(title) && (image.right<=title.getBoundingClientRect().left+1 || image.bottom<=title.getBoundingClientRect().top+1),
      actions:actions.length===4 && actions.every(visible),
      excerpt:!!excerpt?.textContent.trim() && visible(excerpt) &&
        body.clientHeight>=2*parseFloat(getComputedStyle(body).lineHeight)-1 && excerpt.offsetHeight<=body.clientHeight+1
    };
  })()`);
  for(const [w,h] of [[382,580],[382,618],[951,585],[951,620],[669,867],[669,902],[385,571],[385,609],[594,368],[594,406],[382,580]]){
    await resize(w,h);
    let stable=0;
    await eventually(geometry,s=>Math.abs(s.top)<=1&&s.title&&s.actions&&s.excerpt?++stable>=3:(stable=0),'Travel card '+w+'x'+h);
  }
  // A failed photo keeps its figure and map. Text must stay beside the fallback.
  await run("const photo=heldCard.querySelector('.art-img'); if(photo)finishImageFallback(photo)");
  for(const [w,h] of [[594,368],[951,585],[382,580]]){
    await resize(w,h);
    await eventually(geometry,s=>Math.abs(s.top)<=1&&s.title&&s.actions&&s.excerpt,'Image fallback '+w+'x'+h);
  }
  // Keep the same settings form, including an unsubmitted choice, on unfold.
  await run(`document.querySelector('#burgerBtn').click();
    const draft=document.querySelector('#burgerMenu .travel-filters').elements.style;
    draft.value='heritage'`);
  await resize(951,585);
  await eventually(()=>run(`(()=>{
    const done=document.querySelector('#burgerDone'), r=done.getBoundingClientRect();
    return r.height>=44 && done.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) &&
      draft.isConnected && draft.value==='heritage';
  })()`),Boolean,'Done and travel preferences after unfolding');
  await run("draft.value='';document.querySelector('#burgerDone').click()");
  await eventually(geometry,s=>Math.abs(s.top)<=1&&s.actions,'Return from settings');
  await run("document.querySelector('#langBtn').click()");
  assert.ok(await run("!!document.querySelector('#langDd.open')"));
  await resize(382,580);
  await eventually(()=>run("!document.querySelector('#langDd.open')"),Boolean,'Dismiss hidden desktop language picker');
  // A style can have only one shard. Revisit it after the whole first
  // download completes, including the guides waiting in the queue.
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
  await run("const form=document.querySelector('.travel-filters'); form.elements.style.value='heritage'; form.requestSubmit()");
  const styleReady=()=>eventually(()=>run("wikiTestRequests.filter(s=>s==='how-zh-heritage').length+':'+!!document.querySelector('#feed .card.how[data-id]')+':'+travelExhausted"),x=>x?.endsWith(':true:true'),'One-shard style');
  assert.equal(await styleReady(),'1:true:true');
  await run("document.querySelector('#wBtn').click()");
  await eventually(()=>run("document.querySelectorAll('#feed .card:not(.how)[data-id]').length"),n=>n>0,'Return to Wikipedia');
  await run("document.querySelector('#hBtn').click()");
  assert.equal(await styleReady(),'2:true:true');
  // Save on a phone-sized page, then open the actual installed shell offline.
  const saved=await run("const button=document.querySelector('#feed .card .acts button');button.click();JSON.parse(localStorage.ws_liked)[0].id");
  assert.match(saved,/^zh:v[0-9]+$/);
  // A Save drag moves the outgoing card past the feed's right edge. Residual
  // horizontal scrolling must not carry the rising card left until landing.
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  const touch=(type,x,y=480)=>send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y}]:[]});
  await run(`const guideFeed=document.getElementById('feed'), rising=getCurrentFeedCard().nextElementSibling;
    const guideTop=card=>card.getBoundingClientRect().top-guideFeed.getBoundingClientRect().top`);
  // The fixed header consumes space once, not between every pair of cards.
  assert.ok(await run(`(()=>{
    const start=guideFeed.getBoundingClientRect().top;
    const bottom=getCurrentFeedCard().querySelector('.panel').getBoundingClientRect().bottom;
    const gap=rising.querySelector('.panel').getBoundingClientRect().top-bottom;
    return Math.abs(start-document.querySelector('.hdr').getBoundingClientRect().bottom)<=1 &&
      Math.abs(guideTop(rising)-guideFeed.clientHeight)<=1 && gap>=0 && gap<=60;
  })()`),'Keep the full guide visible without repeating header clearance');
  await touch('touchStart',80);
  await touch('touchMove',245);
  await eventually(()=>run("guideTop(rising)/guideFeed.clientHeight"),fraction=>fraction>0&&fraction<1,'Save preview');
  await run(`document.querySelector('#feed').addEventListener('wheel',()=>{
    requestAnimationFrame(()=>requestAnimationFrame(()=>{window.previewLeft=rising.getBoundingClientRect().left}));
  },{once:true})`);
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:195,y:550,deltaX:24,deltaY:0});
  assert.equal(await eventually(()=>run('window.previewLeft'),Number.isFinite,'Horizontal scroll during drag'),0);
  // Overflow hidden can still retain a horizontal offset as the saved card exits.
  const checkCenter=async phase=>{
    await run(`window.centeredLeft=null;guideFeed.scrollLeft=26;
      requestAnimationFrame(()=>requestAnimationFrame(()=>{window.centeredLeft=rising.getBoundingClientRect().left}));`);
    assert.equal(await eventually(()=>run("window.centeredLeft"),Number.isFinite,phase),0);
  };
  await checkCenter('Save preview stays centered');
  await touch('touchEnd');
  await checkCenter('Save landing stays centered');
  await eventually(()=>run("!feedMotionLocked && getCurrentFeedCard()===rising"),Boolean,'One Save landing');
  // The right swipe kept the first save. Double taps toggle only the next guide.
  const tapY=await run("const titleBox=rising.querySelector('.art-title').getBoundingClientRect(); titleBox.y+titleBox.height/2");
  for(const on of [true,false]){
    for(let i=0;i<2;i++){await touch('touchStart',100,tapY);await touch('touchEnd');}
    await eventually(()=>run(`(()=>{
      const key=feedKey(rising.dataset.id), icons=document.querySelectorAll('.heart');
      const green=getComputedStyle(rising.querySelector('.chip')).color;
      return getCurrentFeedCard()===rising && liked.has(key)===${on} &&
        rising.querySelector('.acts button').classList.contains('liked')===${on} &&
        icons.length===1 && icons[0].classList.contains('unsaved')===${!on} &&
        getComputedStyle(icons[0].querySelector('.ws-icon')).color===green &&
        (${on} || getComputedStyle(icons[0],'::after').backgroundColor===green);
    })()`),Boolean,on?'Double-tap save':'Double-tap unsave');
  }
  // Start each new upward flick while the previous guide is still rising.
  await run("const guides=[...document.querySelectorAll('#feed .card[data-id]')].slice(1,5)");
  for(let i=0;i<3;i++){
    // Grab the moving picture itself. Its last retry can fail before lift.
    const y0=i===1?await run(`const movingPhoto=guides[1].querySelector('.art-img');
      const bounds=movingPhoto.getBoundingClientRect();Math.round(bounds.top+bounds.height*.35)`):636;
    await touch('touchStart',195,y0);
    const position=()=>run(`guideTop(guides[${i}])`);
    const atContact=await position();
    if(i===2){
      // A resting thumb never catches the second rise: it keeps gliding.
      await sleep(55);
      assert.ok(await position()<atContact-1,'The rise keeps moving under a stationary finger');
    }
    // On the last flick the thumb starts diagonally, then moves mostly up.
    if(i===2){
      for(const [dx,dy] of [[13,17],[36,70],[71,125],[97,180]]){
        await sleep(16);await touch('touchMove',195+dx,y0-dy);
        assert.equal(await run("feedMotionLocked"),false,'Upward flick must not take the sideways lock');
      }
    }else{
      for(const dy of (i?[48,96,144]:[120,240,360,480])){await sleep(8);await touch('touchMove',195,y0-dy);}
    }
    if(i>0)await eventually(position,top=>atContact-top>=140,'Next guide follows the drag before lift',200);
    if(i===1){
      assert.equal(await run("finishImageFallback(movingPhoto); movingPhoto.isConnected"),true,'Do not detach a live touch target');
    }
    await touch('touchEnd');
    if(i===1)assert.equal(await run("movingPhoto.isConnected"),false,'Retire the failed photo on lift');
    if(i<2)await eventually(()=>run(`guideTop(guides[${i+1}])`),y=>y>0&&y<(i===1?35:380),'Moving guide '+(i+1));
  }
  await eventually(()=>run(`getCurrentFeedCard()===guides[3] && Math.abs(guideTop(guides[3]))<1 &&
    getComputedStyle(document.querySelector('#feed')).scrollSnapType==='y mandatory'`),Boolean,'Three flicks, three guides');
  // Repeat an ordinary, slightly diagonal stroke while the next guide is
  // rising. Keep the input timestamps independent of the test runner's load.
  await run("const middleGuide=guides[3].nextElementSibling, lastGuide=middleGuide.nextElementSibling");
  const verticalSwipe=async(step=15,interval=44)=>{
    const start=Date.now();
    for(let i=0;i<=10;i++){
      const time=start+i*interval;
      if(i)await sleep(Math.max(0,time-Date.now()));
      await send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',timestamp:time/1000,
        touchPoints:[{x:195+i*2,y:(step>0?636:242)-i*step}]});
    }
    await send('Input.dispatchTouchEvent',{type:'touchEnd',timestamp:(start+interval*10+12)/1000,touchPoints:[]});
  };
  await verticalSwipe();
  await eventually(()=>run("guideTop(middleGuide)"),y=>y>0&&y<205,'Rising guide at normal pace');
  // Returning the animated displacement to scrollTop must preserve the visible position.
  await run(`guideFeed.addEventListener('touchstart',()=>{
    const before=guideTop(middleGuide);
    guideFeed.addEventListener('touchstart',()=>{window.grabShift=guideTop(middleGuide)-before},{once:true});
  },{capture:true,once:true})`);
  await verticalSwipe();
  assert.ok(Math.abs(await run("window.grabShift"))<=1,'No jump on contact during a glide');
  await eventually(()=>run(`getCurrentFeedCard()===lastGuide && Math.abs(guideTop(lastGuide))<1 &&
    getComputedStyle(document.querySelector('#feed')).scrollSnapType==='y mandatory'`),Boolean,'Two ordinary swipes, two guides');
  // The first small sideways shift of an upward stroke must not lock in a
  // save or skip. Test a new contact immediately after the guide lines up.
  await run("const afterCurve=lastGuide.nextElementSibling");
  await touch('touchStart',195,620);
  for(const [dx,dy] of [[20,7],[21,15],[23,41],[24,80],[25,121],[27,160]]){
    await sleep(32);await touch('touchMove',195+dx,620-dy);
    assert.equal(await run("feedMotionLocked"),false,'Curved stroke must stay available for scrolling');
  }
  assert.ok(await run("guideTop(lastGuide) < -125"),'Guide follows the finger');
  await touch('touchEnd');
  await eventually(()=>run(`getCurrentFeedCard()===afterCurve && Math.abs(guideTop(afterCurve))<1 &&
    getComputedStyle(document.querySelector('#feed')).scrollSnapType==='y mandatory'`),Boolean,'One guide after alignment');
  // No reset or wait for a stop between these light strokes. A pair alone
  // misses a lost handoff on the third or fourth guide.
  await run("const deck=[...document.querySelectorAll('#feed .card[data-id]')], fourth=deck[deck.indexOf(afterCurve)+4]");
  assert.ok(await run('!!fourth'));
  for(let i=0;i<4;i++){
    if(i)await sleep(65);
    await verticalSwipe(6,16);
  }
  await eventually(()=>run(`getCurrentFeedCard()===fourth && Math.abs(guideTop(fourth))<1 &&
    getComputedStyle(document.querySelector('#feed')).scrollSnapType==='y mandatory'`),Boolean,'Four light swipes, four guides');
  // A mobile toolbar can change the height between two strokes. Resizing
  // during the second rise must not return the reader to the previous guide.
  await run("const afterBar=fourth.nextElementSibling?.nextElementSibling?.nextElementSibling");
  assert.ok(await run('!!afterBar?.dataset.id'));
  await verticalSwipe(12,24); await sleep(90);
  await verticalSwipe(12,24);
  await resize(390,782);
  await sleep(40); await verticalSwipe(12,24);
  await eventually(()=>run(`getCurrentFeedCard()===afterBar && Math.abs(guideTop(afterBar))<1 &&
    getComputedStyle(document.querySelector('#feed')).scrollSnapType==='y mandatory'`),Boolean,'Three guides across a height change');
  await resize(390,844);
  // Flick back while the previous guide is still coming down. A curved
  // first sample must not turn that second gesture into a save.
  await run("const backOne=afterBar.previousElementSibling, backTwo=backOne.previousElementSibling");
  await verticalSwipe(-15,35);
  await eventually(()=>run("guideTop(backOne)"),y=>y<0&&y>-280,'Descending guide');
  await touch('touchStart',190,260);
  const held=await run("guideTop(backOne)");
  await sleep(55);
  const coasted=await run("guideTop(backOne)");
  assert.ok(coasted>held+1,'The descent keeps moving on contact in either direction');
  for(const [dx,dy] of [[13,17],[36,70],[71,125],[97,180]]){
    await sleep(32);await touch('touchMove',190+dx,260+dy);
    assert.equal(await run("feedMotionLocked"),false,'Downward curve stays vertical');
  }
  // The finger adds its own travel to the descent that is still coasting.
  await eventually(()=>run("guideTop(backOne)"),top=>top>=coasted+179,'Guide follows the finger down',500);
  await touch('touchEnd');
  await eventually(()=>run(`getCurrentFeedCard()===backTwo && Math.abs(guideTop(backTwo))<1 &&
    getComputedStyle(document.querySelector('#feed')).scrollSnapType==='y mandatory'`),Boolean,'Two strokes back, two guides');
  assert.deepEqual(await run("JSON.parse(localStorage.ws_liked).map(a=>a.id)"),[saved]);
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await send('Network.setBypassServiceWorker',{bypass:false});
  await run("navigator.serviceWorker.ready.then(()=>{window.shellReady=true});void 0");
  await eventually(()=>run("window.shellReady"),Boolean,'Service worker activation',15000);
  const setOffline=offline=>send('Network.emulateNetworkConditions',{offline,latency:0,downloadThroughput:0,uploadThroughput:0});
  await setOffline(true);
  await send('Page.reload');
  await eventually(()=>run("!navigator.onLine && document.readyState==='complete' && typeof liked!=='undefined' && liked.size===1 && liked.has("+JSON.stringify(saved)+") && !!document.querySelector('link[rel=stylesheet]')?.sheet && typeof button==='undefined'"),Boolean,'Offline saved library and stylesheet',15000);
  // Open and save a shared article using the installed shell on a phone.
  const shared=lang=>send('Page.navigate',{url:origin+'/?a=w123&lang='+lang});
  const article='#feed .card[data-id=w123]';
  await setOffline(false);
  await shared('es');
  await eventually(()=>run(`!!document.querySelector('${article} button.today-badge[aria-haspopup=dialog]')`),Boolean,'Today badge on the shared article');
  const point=await eventually(()=>run(`(()=>{
    const badge=document.querySelector('${article} button.today-badge');
    const rect=badge.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2;
    return badge.parentElement.matches('.chip') && rect.height>=44 && rect.bottom<=badge.closest('.panel').querySelector('.art-title').getBoundingClientRect().top+1 &&
      Number(getComputedStyle(badge).opacity)===1 && badge.contains(document.elementFromPoint(x,y)) && {x,y};
  })()`),Boolean,'Visible and clickable anniversary badge');
  for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  assert.equal(await run("document.querySelector('#todayDialog[open] .today-explanation')?.textContent"),todayText);
  assert.equal(await run("document.activeElement.id"),'todayClose');
  // Chrome emits the native keypress for Enter only if the key carries its text.
  const press=async(key,code)=>{
    const event={key,code:key,windowsVirtualKeyCode:code};
    if(key==='Enter')await send('Input.dispatchKeyEvent',{...event,type:'keyDown',text:'\r',unmodifiedText:'\r'});
    else await send('Input.dispatchKeyEvent',{...event,type:'rawKeyDown'});
    await send('Input.dispatchKeyEvent',{...event,type:'keyUp'});
  };
  await press('Escape',27);
  await eventually(()=>run(`document.activeElement.matches('${article} button.today-badge')`),Boolean,'Return focus to the badge');
  await press('Enter',13);
  await eventually(()=>run("document.querySelector('#todayDialog').open"),Boolean,'Reopen by keyboard');
  await run("document.querySelector('#todayDialog button').click()");
  await eventually(()=>run("document.querySelector('#todayDialog').open"),open=>open===false,'Today explanation dismissed');
  await run(`document.querySelector('${article} .acts button').click()`);
  await eventually(()=>run("JSON.parse(localStorage.ws_liked).some(a=>a.id==='es:w123')"),Boolean,'Spanish article saved');

  // A page ID from another edition must not open this Spanish copy.
  await setOffline(true);
  await shared('fr');
  await eventually(()=>run("!navigator.onLine && !!document.querySelector('.shared-error .shared-retry')"),Boolean,'Retry for a missing French article');
  assert.deepEqual(await titles(),[]);
  await setOffline(false);
  await eventually(()=>run('navigator.onLine'),Boolean,'Back online');
  await run("document.querySelector('.shared-error .shared-retry').click()");
  await eventually(titles,x=>x?.[0]==='fr shared article','Retry in the requested edition');
  assert.equal(await run("!!document.querySelector('.shared-error')"),false);

  await setOffline(true);
  await shared('es');
  await eventually(titles,x=>x?.[0]==='es shared article','Exact saved article offline');
  assert.ok(await run(`!navigator.onLine && !!document.querySelector('${article} .acts .liked')`));
  assert.equal(await run(`document.querySelector('${article} .art-body').textContent`),'A shared article with enough text to read offline.');
  assert.deepEqual(exceptions,[]);
});
