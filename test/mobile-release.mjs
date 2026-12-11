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

test('release smoke test with phone touch input, travel, anniversary, saves and offline retry', {skip:!chrome&&'Chrome not installed',timeout:90000}, async(t)=>{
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
          return Response.json({v:1,base:'fixture/',build:'fixture',tripStyles:2,places:1,sets});
        }
        if(set==='places'){
          const guide=(id,title)=>({id:'v'+id,src:'how',title,body:'A travel guide with a complete and readable opening.',styles:['heritage'],img:'https://example.invalid/guide.gif',url:'https://zh.wikivoyage.org/wiki/'+title});
          return Response.json({
            georgia:{choices:['Georgia (country)','Georgia (U.S. state)']},
            'georgia (country)':{title:'Georgia (country)',cards:[guide(999001,'Tbilisi')]},
            'georgia (u.s. state)':{title:'Georgia (U.S. state)',cards:[guide(999002,'Atlanta')]},
            japan:{title:'Japan',cards:[guide(999003,'Kyoto')]},
          });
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
  await run("document.querySelector('#hBtn').click();");
  await eventually(()=>run("document.querySelectorAll('#feed .card.how[data-id]').length"),n=>n>=8,'Travel feed');
  // A style can have only one shard. Revisit it after the whole first
  // download completes, including the guides waiting in the queue.
  await send('Emulation.setDeviceMetricsOverride',{width:Number(process.env.WIDTH),height:Number(process.env.HEIGHT),deviceScaleFactor:2,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  const tap=async selector=>{
    const point=await eventually(()=>run(`(()=>{
      const el=document.querySelector('${selector}');
      if(!el)return false;
      const rect=el.getBoundingClientRect(), x=rect.left+rect.width/2, y=rect.top+rect.height/2;
      return rect.width>0&&rect.height>0&&el.contains(document.elementFromPoint(x,y))&&{x,y};
    })()`),Boolean,'Reachable touch target '+selector);
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  assert.ok(await run('navigator.maxTouchPoints>0'));
  assert.equal(await run('window.innerWidth'),Number(process.env.WIDTH));
  await run("const form=document.querySelector('.travel-filters'); form.elements.style.value='heritage'; form.requestSubmit()");
  const styleReady=()=>eventually(()=>run("wikiTestRequests.filter(s=>s==='how-zh-heritage').length+':'+!!document.querySelector('#feed .card.how[data-id]')+':'+travelExhausted"),x=>x?.endsWith(':true:true'),'One-shard style');
  assert.equal(await styleReady(),'1:true:true');
  await run("document.querySelector('#wBtn').click()");
  await eventually(()=>run("document.querySelectorAll('#feed .card:not(.how)[data-id]').length"),n=>n>0,'Return to Wikipedia');
  await run("document.querySelector('#hBtn').click()");
  assert.equal(await styleReady(),'2:true:true');
  await run("form.elements.place.value='Japan, Georgia'; form.requestSubmit()");
  const target='.travel-end-actions button:nth-child(2)';
  await eventually(()=>run("document.querySelector('"+target+"')?.textContent"),t=>t==='Georgia (U.S. state)','Two qualified travel choices');
  await tap(target);
  await eventually(titles,x=>x?.length===2&&x[0]==='Kyoto'&&x[1]==='Atlanta','Qualified choice keeps other destination');
  assert.equal(await run("JSON.parse(localStorage.ws_travel_filters).style"),'heritage');
  // Save on a phone-sized page, then open the actual installed shell offline.
  await run("const button=document.querySelector('#feed .card .acts button');void 0");
  await tap('#feed .card .acts button');
  const saved=await eventually(()=>run("JSON.parse(localStorage.ws_liked)[0].id"),Boolean,'Save a guide with a tap');
  assert.match(saved,/^zh:v[0-9]+$/);
  await send('Network.setBypassServiceWorker',{bypass:false});
  await run("navigator.serviceWorker.ready.then(()=>{window.shellReady=true});void 0");
  await eventually(()=>run("window.shellReady"),Boolean,'Service worker activation',15000);
  const setOffline=offline=>send('Network.emulateNetworkConditions',{offline,latency:0,downloadThroughput:0,uploadThroughput:0});
  await setOffline(true);
  await send('Page.reload');
  await eventually(()=>run("!navigator.onLine && document.readyState==='complete' && typeof liked!=='undefined' && liked.has("+JSON.stringify(saved)+") && !!document.querySelector('link[rel=stylesheet]')?.sheet && typeof button==='undefined'"),Boolean,'Offline saved library and stylesheet',15000);
  // Open and save a shared article using the installed shell on a phone.
  const shared=lang=>send('Page.navigate',{url:origin+'/?a=w123&lang='+lang});
  const article='#feed .card[data-id=w123]';
  await setOffline(false);
  await shared('es');
  await eventually(()=>run(`!!document.querySelector('${article} button.today-badge[aria-haspopup=dialog]')`),Boolean,'Today badge on the shared article');
  await eventually(()=>run(`(()=>{
    const badge=document.querySelector('${article} button.today-badge');
    const rect=badge.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2;
    return Number(getComputedStyle(badge).opacity)===1 && badge.contains(document.elementFromPoint(x,y)) && {x,y};
  })()`),Boolean,'Visible and clickable anniversary badge');
  await tap(article+' button.today-badge');
  await eventually(()=>run("document.querySelector('#todayDialog').open"),Boolean,'Opened by touch');
  assert.ok(await run("(()=>{const rect=document.querySelector('#todayDialog').getBoundingClientRect();return rect.left>=0 && rect.right<=window.innerWidth+1 && rect.top>=0 && rect.bottom<=window.innerHeight+1})()"));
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
  await tap('#todayClose');
  await eventually(()=>run("document.querySelector('#todayDialog').open"),open=>open===false,'Today explanation dismissed');
  await tap(article+' .acts button');
  await eventually(()=>run("JSON.parse(localStorage.ws_liked).some(a=>a.id==='es:w123')"),Boolean,'Spanish article saved');

  // A page ID from another edition must not open this Spanish copy.
  await setOffline(true);
  await shared('fr');
  await eventually(()=>run("!navigator.onLine && !!document.querySelector('.shared-error .shared-retry')"),Boolean,'Retry for a missing French article');
  assert.deepEqual(await titles(),[]);
  await setOffline(false);
  await eventually(()=>run('navigator.onLine'),Boolean,'Back online');
  await tap('.shared-error .shared-retry');
  await eventually(titles,x=>x?.[0]==='fr shared article','Retry in the requested edition');
  assert.equal(await run("!!document.querySelector('.shared-error')"),false);

  await setOffline(true);
  await shared('es');
  await eventually(titles,x=>x?.[0]==='es shared article','Exact saved article offline');
  assert.ok(await run(`!navigator.onLine && !!document.querySelector('${article} .acts .liked')`));
  assert.equal(await run(`document.querySelector('${article} .art-body').textContent`),'A shared article with enough text to read offline.');
  assert.deepEqual(exceptions,[]);
});
