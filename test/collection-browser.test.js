import assert from 'node:assert/strict';
import test from 'node:test';
import {chrome,eventually,startBrowser} from './browser.js';

test('Chrome updates a mounted Save button when importing the same page ID in two editions', {skip:!chrome&&'Chrome not installed',timeout:60000}, async t=>{
  // The actual collection dialog, feed, localStorage and IndexedDB share one
  // disposable profile. Only the card library and API responses are fixtures.
  const fixtureScript=`(()=>{
    const lang=new URLSearchParams(location.search).get('lang');
    const card={id:'w42',src:'wiki',title:'Lake '+lang,body:'A lake surrounded by hills and walking trails in the mountains.',
      url:'https://'+lang+'.wikipedia.org/wiki/Lake'};
    const original=window.fetch.bind(window);
    window.fetch=async(request,init)=>{
      const u=new URL(request.url||request,location.href);
      if(u.hostname==='cards.wikiscroll.com'){
        if(u.pathname.endsWith('/current.json'))return Response.json({v:1,base:'demo/',build:'demo',sets:{['wiki-'+lang+'-3']:1}});
        return Response.json([card]);
      }
      if(u.pathname==='/api/collection')return Response.json({name:'Lakes '+lang,items:[{...card,lang}]});
      if(u.origin!==location.origin||u.pathname.startsWith('/api/'))return new Response('',{status:503});
      return original(request,init);
    };
  })();`;
  const {origin,send,run,exceptions}=await startBrowser(t,{fixtureScript});
  await send('Network.setBypassServiceWorker',{bypass:true});
  for(const [lang,width,height] of [['en',1280,800],['es',390,844]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<768});
    await send('Page.navigate',{url:origin+'/?lang='+lang+'&importCollection=demo'});
    await eventually(()=>run(`document.documentElement.lang==='${lang}' && !!document.querySelector('#lb-w42') &&
      !!document.querySelector('.collection-dialog[open] .feature-action')`),Boolean,'Feed card and import dialog in '+lang,15000);
    assert.equal(await run("document.getElementById('lb-w42').classList.contains('liked')"),false);
    await run("document.querySelector('.collection-dialog[open] .feature-action').click()");
    await eventually(()=>run("!!document.querySelector('#lb-w42.liked')"),Boolean,'Imported card marked saved in '+lang);
    const ids=lang==='en'?['w42']:['es:w42','w42'];
    assert.deepEqual(await run("JSON.parse(localStorage.ws_liked).map(a=>a.id).sort()"),ids);
    assert.deepEqual(await run("IDB.getAll().then(rows=>rows.map(a=>a.id).sort())",{awaitPromise:true}),ids);
  }
  assert.deepEqual(exceptions,[]);
});
