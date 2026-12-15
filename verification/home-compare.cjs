'use strict';
const {strict:assert}=require('node:assert');
const {readFileSync}=require('node:fs');
const {createHash}=require('node:crypto');
const {chromium}=require('playwright');
const hash=s=>createHash('sha256').update(s).digest('hex');
(async()=>{
 const built=readFileSync('dist/index.html','utf8');
 assert.ok(hash(built)==='10742941c548cf45d45ac3515c21dedb88800f12a779d0512929c59e81d8dde3');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const ctx=await browser.newContext({locale:'en-US',viewport:{width:393,height:851},hasTouch:true,isMobile:true,deviceScaleFactor:2,serviceWorkers:'block'});
  const p=await ctx.newPage();const home='https://wikiscroll.com/';
  let loaded=false;
  await ctx.route('**/*',route=>{
    const req=route.request();
    if(!loaded&&req.url()===home&&req.method()==='GET'&&req.isNavigationRequest()){loaded=true;return route.continue()}
    return route.abort();
  });
  const r=await p.goto(home,{waitUntil:'commit',timeout:20000});assert.equal(r.status(),200);
  const raw=await r.text();await p.waitForLoadState('load');
  const info=await p.evaluate(({raw,built})=>{
    const parse=s=>new DOMParser().parseFromString(s,'text/html');
    const a=parse(raw),b=parse(built);
    const runtime='meta[name="carto-basemap-key"]';
    const field=a.querySelector(runtime),base=b.querySelector(runtime);
    const beacons=[...a.querySelectorAll('script[src]')].filter(x=>x.getAttribute('src').startsWith('https://static.cloudflareinsights.com/beacon.min.js'));
    const app=a.querySelectorAll('script[src^="/app.js?"]');
    const selector=x=>(x.name||x.getAttribute('property')||x.getAttribute('http-equiv')||'charset');
    const names=[...a.querySelectorAll('meta')].map((m,i)=>[m,b.querySelectorAll('meta')[i]]).filter(([m,n])=>m.outerHTML!==n?.outerHTML).map(([m])=>selector(m)).map(x=>/^[\w:-]{1,40}$/.test(x)?x:'other');
    const clamp=s=>s.trim().replace(/>\s+</g,'><');
    const facts={oneNewReader:app.length===1&&app[0].getAttribute('src')==='/app.js?v=125',fieldLive:a.querySelectorAll(runtime).length,fieldBuild:b.querySelectorAll(runtime).length,mapPresent:!!field?.content,baseEmpty:!base?.content,beacons:beacons.length,changedMeta:names,staticIdentical:raw===built};
    for(const el of beacons)el.remove();
    if(field&&base)field.setAttribute('content',base.content);
    const exact=a.documentElement.outerHTML===b.documentElement.outerHTML;
    const equal=clamp(a.documentElement.outerHTML)===clamp(b.documentElement.outerHTML);
    const head=clamp(a.head.outerHTML)===clamp(b.head.outerHTML);
    const body=clamp(a.body.outerHTML)===clamp(b.body.outerHTML);
    const changed=[...a.querySelectorAll('*')].filter((el,i)=>clamp(el.outerHTML)!==clamp(b.querySelectorAll('*')[i]?.outerHTML||'')).map(x=>x.tagName).slice(0,20);
    return {...facts,exact,equal,head,body,changed};
  },{raw,built});
  console.log('HOME_COMPARE',JSON.stringify({...info,sameAsChrome:hash(raw)==='614fe85bd37c3940222846f82a5f2bf534258a18079fa666c673168a3e7e473a'}));
  assert.ok(info.equal&&info.oneNewReader&&info.fieldLive===1&&info.fieldBuild===1&&info.beacons<=1&&info.changedMeta.every(x=>x==='carto-basemap-key'));
  await ctx.close();
 }finally{await browser.close()}
})().catch(e=>{console.error(e.name,e.stack?.split('\n').filter(x=>x.includes('home-compare.cjs:')).slice(-2));process.exitCode=1});
