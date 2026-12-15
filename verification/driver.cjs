'use strict';
const path=require('node:path'),fs=require('node:fs/promises'),http=require('node:http'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const delay=ms=>new Promise(r=>setTimeout(r,ms)),log=(k,v)=>console.log(k,JSON.stringify(v));
const revision=process.argv[3],root=path.resolve(process.argv[2]);
const body='A stone bridge crosses the river in a valley between two mountains. A small town grew beside the lake where the ferry once docked. The hills above it support broad areas of mixed woodland. A marked trail leads visitors through the forest to a bluff above the town. ';
const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml','.ico':'image/x-icon','.png':'image/png','.json':'application/json','.woff2':'font/woff2'};
let serial=0;
const server=http.createServer(async(req,res)=>{
 const p=new URL(req.url,'http://127.0.0.1').pathname;
 const send=(status,ct,b)=>{res.writeHead(status,{'Content-Type':ct,'Cache-Control':'no-cache'});res.end(b)};
 if(req.method!=='GET')return send(405,'text/plain','');
 if(p==='/api/articles'){
   const articles=Array.from({length:140},()=>{const n=80001+(serial++);return {id:'w'+n,src:'wiki',title:'Valley '+n,body:body.repeat(4),url:'https://en.wikipedia.org/wiki/Example_'+n,img:''}});
   return send(200,'application/json',JSON.stringify({articles,partial:false}));
 }
 if(p==='/api/today')return send(200,'application/json','{"seeds":[],"matches":{}}');
 if(p.startsWith('/api/'))return send(503,'application/json','{}');
 const file=path.resolve(root,'.'+p+(p.endsWith('/')?'index.html':''));
 if(!file.startsWith(root+path.sep))return send(404,'text/plain','');
 try{return send(200,mime[path.extname(file)]||'application/octet-stream',await fs.readFile(file))}catch{return send(404,'text/plain','')}
});
const service='http://127.0.0.1:9528';
async function command(method,uri,body){
 const r=await fetch(service+uri,{method,headers:{'content-type':'application/json'},...(body&&{body:JSON.stringify(body)}),signal:AbortSignal.timeout(25000)});
 const obj=(await r.json()).value;
 if(!r.ok)throw Error(uri.split('/').at(-1)+' '+obj?.error+' '+obj?.message?.slice(0,190));
 return obj;
}
async function suite(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const home='http://127.0.0.1:'+server.address().port+'/';
 const driver=spawn(process.env.CHROMEWEBDRIVER?path.join(process.env.CHROMEWEBDRIVER,'chromedriver'):'chromedriver',['--port=9528'],{stdio:['ignore','ignore','pipe']});
 let session;
 try{
   for(let i=0;i<60;i++){try{if((await command('GET','/status')).ready)break}catch{}await delay(100)}
   session=await command('POST','/session',{capabilities:{alwaysMatch:{browserName:'chrome','goog:chromeOptions':{
     args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking','--no-first-run','--window-size=1140,1050'],
     mobileEmulation:{deviceMetrics:{width:390,height:844,pixelRatio:1,mobile:true,touch:true},clientHints:{platform:'Android',mobile:true},userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36'}
   }}}});
   const base='/session/'+session.sessionId,post=(url,obj={})=>command('POST',base+url,obj),get=url=>command('GET',base+url);
   const script=(fn,...args)=>post('/execute/sync',{script:'return ('+fn.toString()+')(...arguments)',args});
   const initial=await get('/window'),other=(await post('/window/new',{type:'tab'})).handle;
   const choose=handle=>post('/window',{handle});
   const results=[];
   for(const label of ['skip','save','diagonal']){
     await choose(initial);await post('/url',{url:home});
     let where;
     for(let i=0;i<80;i++){
       where=await script(()=>{
         const c=document.querySelector('#feed .card[data-id]');if(!c?.nextElementSibling?.dataset.id)return null;
         const r=c.querySelector('.art-body').getBoundingClientRect(),x=Math.round(r.left+r.width*.5),y=Math.round(r.top+r.height*.45),el=document.elementFromPoint(x,y);
         if(el?.closest('.card')!==c||el.closest('a,button,.acts')||x<155||y>=innerHeight-100)return null;
         return {x,y,id:c.dataset.id,next:c.nextElementSibling.dataset.id,inner:[innerWidth,innerHeight],visible:document.visibilityState,app:document.querySelector('script[src^="/app.js?"]').getAttribute('src'),target:el.className};
       });
       if(where)break;await delay(100)
     }
     assert.ok(where,'must start on a visible article');await delay(250);
     await script(()=>{
       const start=performance.now();
       const test=window.pageCheck={first:getCurrentFeedCard(),gen:fillGeneration,marks:[]};test.next=test.first.nextElementSibling;
       const rec=(name,value,trusted)=>test.marks.push([Math.round(performance.now()-start),name,value,trusted,+feedMotionLocked,fillGeneration,getCurrentFeedCard()?.dataset.id]);
       for(const name of ['touchstart','touchend','touchcancel'])document.addEventListener(name,ev=>rec(name,ev.target.closest('.card')?.dataset.id,ev.isTrusted),{capture:true,passive:true});
       for(const name of ['visibilitychange','freeze','resume'])document.addEventListener(name,e=>rec(name,document.visibilityState,e.isTrusted),true);
       window.addEventListener('feed-reset',()=>rec('reset',document.visibilityState,false),true);
       const anim=Element.prototype.animate;Element.prototype.animate=function(...a){if(this.matches('.card[data-id]'))rec('launch',this.dataset.id,false);return anim.apply(this,a)};
     });
     const dx=label==='save'?1:-1,dy=label==='diagonal'?94:0;
     const point=(x,y,ms)=>({type:'pointerMove',x:where.x+dx*x,y:where.y+y,origin:'viewport',duration:ms});
     await post('/actions',{actions:[{type:'pointer',id:'finger',parameters:{pointerType:'touch'},actions:[point(0,0,0),{type:'pointerDown',button:0},point(44,Math.round(dy*.12),30),point(104,Math.round(dy*.54),30),point(148,dy,32),{type:'pointerUp',button:0}]}]});
     await delay(45);await choose(other);await delay(1190);await choose(initial);await delay(1250);
     const after=await script(()=>{
       const {first,next,gen,marks}=pageCheck,c=getCurrentFeedCard();
       return {final:c?.dataset.id,atNext:c===next,kept:first.isConnected,reset:fillGeneration-gen,saved:liked.has(first.dataset.id),locked:feedMotionLocked,top:c?.getBoundingClientRect().top,marks,visible:document.visibilityState};
     });
     const hidden=after.marks.some(e=>e[1]==='visibilitychange'&&e[2]==='hidden'&&e[3]),restored=after.marks.some(e=>e[1]==='visibilitychange'&&e[2]==='visible'&&e[3]);
     const result={revision,label,version:session.capabilities.browserVersion,where,after,hidden,restored};log('DRIVER',result);results.push(result);
     assert.ok(after.marks.some(e=>e[1]==='touchend'&&e[3]),'native touch input required');
     const refresh=revision==='head'&&label==='diagonal';
     assert.equal(after.reset,Number(refresh));assert.equal(after.atNext,!refresh);assert.equal(after.kept,!refresh);
     assert.equal(after.saved,label==='save');assert.ok(!after.locked);assert.equal(after.visible,'visible');
   }
   log('DRIVER_COUNTS',{revision,realPairs:results.filter(x=>x.hidden&&x.restored).length,hiddenInMotion:results.filter(x=>x.after.marks.some(e=>e[1]==='visibilitychange'&&e[2]==='hidden'&&e[3]&&e[4])).length});
 }finally{
   if(session)await command('DELETE','/session/'+session.sessionId).catch(()=>{});
   driver.kill();server.closeAllConnections();server.close()
 }
}
suite().catch(e=>{console.error(e);process.exitCode=1});
