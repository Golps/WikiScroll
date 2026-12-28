import assert from 'node:assert/strict';
import test from 'node:test';
import {chrome,eventually,startBrowser} from './browser.js';

test('Chrome opens a saved Japanese article offline from History and keeps focus in Ambient Mode', {skip:!chrome&&'Chrome not installed',timeout:60000}, async t=>{
  // History recorded a title link. The imported save uses the same page ID.
  const body='日本の山と川をめぐる旅'.repeat(100)+'。';
  const article={id:'ja:w42',src:'wiki',title:'日本の風景',body,url:'https://ja.wikipedia.org/?curid=42'};
  const fixtureScript=`(()=>{
    const saved=${JSON.stringify(article)};
    localStorage.ws_liked=JSON.stringify([saved]);
    localStorage.ws_history=JSON.stringify([{...saved,id:'w42',url:'https://ja.wikipedia.org/wiki/日本の風景',time:Date.now()}]);
    const original=window.fetch.bind(window);
    window.fetch=(request,init)=>{
      const url=new URL(request.url||request,location.href);
      if(url.origin!==location.origin || url.pathname.startsWith('/api/'))return Promise.resolve(new Response('',{status:503}));
      return original(request,init);
    };
  })();`;
  const {origin,run,send,exceptions}=await startBrowser(t,{fixtureScript});
  await send('Network.setBypassServiceWorker',{bypass:true});
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
  await send('Page.navigate',{url:origin+'/?lang=ja'});
  await eventually(()=>run("document.readyState==='complete' && document.documentElement.lang==='ja' && typeof liked!=='undefined' && liked.has('ja:w42')"),Boolean,'Japanese reader with imported save',15000);
  await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await eventually(()=>run('!navigator.onLine'),Boolean,'Offline reader');
  await run("document.getElementById('burgerBtn').click();document.getElementById('burgerHistoryBtn').click()");
  await eventually(()=>run("document.querySelector('#hp.open .hi[data-key=\"ja:w42\"]')?.matches(':enabled')"),Boolean,'History row');
  await run("document.querySelector('#hp .hi[data-key=\"ja:w42\"]').click()");
  await eventually(()=>run("document.activeElement.id==='ambientClose' && !!document.querySelector('#ambientOverlay.open')"),Boolean,'Focus inside Ambient Mode');
  assert.equal(await run("document.getElementById('ambientTitle').textContent"),article.title);
  const excerpt=await run("document.getElementById('ambientExcerpt').textContent");
  assert.ok(excerpt.length>1 && excerpt.endsWith('…') && body.startsWith(excerpt.slice(0,-1)),excerpt);
  await run("document.getElementById('ambientClose').click()");
  const escape=async()=>{
    const event={key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27};
    for(const type of ['rawKeyDown','keyUp'])await send('Input.dispatchKeyEvent',{...event,type});
  };
  const checkDrawer=async(selector,label)=>{
    await eventually(()=>run(`document.activeElement===document.querySelector('${selector}') && !!document.querySelector('#spBackdrop.open')`),Boolean,'Return to '+label);
    await run('document.activeElement.click()');
    await eventually(()=>run("document.activeElement.id==='ambientClose'"),Boolean,'Read from '+label);
    await escape();
    await eventually(()=>run(`document.activeElement===document.querySelector('${selector}') && !document.querySelector('#ambientOverlay.open') && !!document.querySelector('#spBackdrop.open')`),Boolean,'One Escape returns to '+label);
    await escape();
    await eventually(()=>run("document.activeElement.id==='feed' && !document.querySelector('#spBackdrop.open')"),Boolean,'Second Escape leaves '+label);
  };
  await checkDrawer('#hp.open .hi[data-key="ja:w42"]','History');
  await send('Emulation.setDeviceMetricsOverride',{width:1230,height:820,deviceScaleFactor:1,mobile:false});
  await run("document.getElementById('likesBtn').click()");
  const read='#lp.open [data-read="ja:w42"]';
  await eventually(()=>run(`!!document.querySelector('${read}')`),Boolean,'Saved row');
  await run(`document.querySelector('${read}').click()`);
  await eventually(()=>run("document.activeElement.id==='ambientClose'"),Boolean,'Read from Saved');
  await run("document.getElementById('ambientClose').click()");
  await checkDrawer(read,'Saved');
  assert.deepEqual(exceptions,[]);
});
