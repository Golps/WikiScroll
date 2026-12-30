import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
function harness(){
 const timers=new Map(),started=[],handlers=new Map();let id=0;
 class Image {set src(v){this.url=v;if(v)started.push(this);}get src(){return this.url;}}
 const card={querySelector:()=>({getAttribute:()=> 'https://image/current'})};
 const context=vm.createContext({Image,HTMLImageElement:Image,navigator:{onLine:true},document:{hidden:false,querySelectorAll:()=>[card],addEventListener:(name,fn)=>handlers.set(name,fn)},getCurrentFeedCard:()=>card,queue:Array.from({length:24},(_,i)=>({img:'https://image/'+i})),setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id)});
 vm.runInContext(source.slice(source.indexOf('const _imgCache = new Map();'),source.indexOf('function feedContextKey()')),context);
 vm.runInContext(source.slice(source.indexOf('const touchedPhotos ='),source.indexOf('function toast')),context);
 return {context,started,timers,handlers,Image,run:code=>vm.runInContext(code,context),tick(ms){for(const [id,t] of [...timers])if(t.ms===ms){timers.delete(id);t.fn();}}};
}
test('image preloading prioritizes the visible card and caps active speculative requests',()=>{
 const h=harness();h.run('preloadQueueImages()');assert.equal(h.started.length,4);assert.equal(h.started[0].src,'https://image/current');
 h.started[0].onload();assert.equal(h.started.length,5);assert.equal(h.run('imageLoads'),4);
 h.run('preloadQueueImages()');assert.equal(h.started.length,5);
});
test('failed preloads release slots, retry once, and never block card data',()=>{
 const h=harness();h.run('preloadQueueImages()');const failed=h.started[0];failed.onerror();assert.equal(h.started.length,5);
 // Release the other active loads, then the one delayed retry can run.
 for(let i=1;i<h.started.length;i++)h.started[i].onload?.();h.tick(1500);
 const retries=h.started.filter(i=>i.src==='https://image/current');assert.equal(retries.length,2);retries[1].onerror();h.tick(1500);
 assert.equal(h.started.filter(i=>i.src==='https://image/current').length,2);assert.equal(h.run('queue.length'),24);
});
test('stale/offline image preloads do not start a retry',()=>{
 const h=harness();h.run('preloadQueueImages()');h.started[0].onerror();h.run('imageTargets=[]');h.tick(1500);assert.equal(h.started.length,5);
 h.run('navigator.onLine=false; imageTargets=["https://image/new"]; preloadImg(imageTargets[0]); pumpImageLoads()');assert.equal(h.started.length,5);
});
test('visible image retries once, preserves fallback, and ignores detached elements',()=>{
 const h=harness(),img=new h.Image();let removed=0;
 Object.assign(img,{dataset:{fallback:'remove'},isConnected:true,getAttribute:()=> 'https://image/photo',remove:()=>removed++});
 h.handlers.get('error')({target:img});assert.equal(removed,0);h.tick(1500);assert.equal(img.src,'https://image/photo');
 h.handlers.get('error')({target:img});assert.equal(removed,1);
 const detached=new h.Image();Object.assign(detached,{dataset:{fallback:'remove'},isConnected:false,getAttribute:()=> 'https://image/gone',remove:()=>removed++});
 h.handlers.get('error')({target:detached});h.tick(1500);assert.equal(detached.src,undefined);
});
test('a 960px thumbnail that keeps failing tries the 500px standard width, then the other upload folder, before the fallback',()=>{
 const h=harness(),img=new h.Image();let removed=0,src='https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Lake.jpg/960px-Lake.jpg';
 Object.assign(img,{dataset:{fallback:'remove'},isConnected:true,getAttribute:()=>src,remove:()=>removed++});
 Object.defineProperty(img,'src',{set(v){src=v;},get(){return src;}});
 h.handlers.get('error')({target:img});h.tick(1500);
 h.handlers.get('error')({target:img});assert.equal(removed,0);assert.equal(src,'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Lake.jpg/500px-Lake.jpg');
 h.handlers.get('error')({target:img});assert.equal(removed,0);assert.equal(src,'https://upload.wikimedia.org/wikipedia/en/thumb/a/ab/Lake.jpg/500px-Lake.jpg','then the wiki’s own upload folder');
 h.handlers.get('error')({target:img});assert.equal(removed,1,'then the card falls back to text');
});
test('a library image linked to the wrong upload folder tries the other one',()=>{
 const h=harness(),img=new h.Image();let src='https://upload.wikimedia.org/wikipedia/en/thumb/2/2d/Chameleon.jpg/960px-Chameleon.jpg';
 Object.assign(img,{dataset:{fallback:'remove',imageRetried:'1',imageSmaller:'1'},isConnected:true,getAttribute:()=>src,remove(){}});
 Object.defineProperty(img,'src',{set(v){src=v;},get(){return src;}});
 h.handlers.get('error')({target:img});assert.equal(src,'https://upload.wikimedia.org/wikipedia/commons/thumb/2/2d/Chameleon.jpg/960px-Chameleon.jpg');
});
test('a photo linked to any wiki’s own upload folder tries Commons',()=>{
 // Commons files with a local description page were once linked to the wiki's folder.
 for(const folder of ['wikipedia/zh','wikipedia/ar','wikipedia/pl','wikivoyage/de']){
  const h=harness(),img=new h.Image();let src=`https://upload.wikimedia.org/${folder}/thumb/9/9f/River.jpg/500px-River.jpg`;
  Object.assign(img,{dataset:{fallback:'media',imageRetried:'1',imageSmaller:'1'},isConnected:true,getAttribute:()=>src,remove(){}});
  Object.defineProperty(img,'src',{set(v){src=v;},get(){return src;}});
  h.handlers.get('error')({target:img});assert.equal(src,'https://upload.wikimedia.org/wikipedia/commons/thumb/9/9f/River.jpg/500px-River.jpg',folder);
 }
});
test('thumb.wikimedia.org retries a missing file in the other upload folder and preserves the query',()=>{
 for(const [folder,alternate] of [['wikipedia/commons','wikipedia/en'],['wikipedia/es','wikipedia/commons'],['wikivoyage/de','wikipedia/commons']]){
  const h=harness(),img=new h.Image();let removed=0;
  const url=(where,width)=>`https://thumb.wikimedia.org/${where}/thumb/9/9f/River.jpg/${width}px-River.jpg?utm_source=de.wikivoyage.org&utm_content=thumbnail`;
  let src=url(folder,960);
  Object.assign(img,{dataset:{fallback:'remove'},isConnected:true,getAttribute:()=>src,remove:()=>removed++});
  Object.defineProperty(img,'src',{set(v){src=v;},get(){return src;}});
  const fail=()=>h.handlers.get('error')({target:img});
  fail();h.tick(1500);assert.equal(src,url(folder,960));
  fail();assert.equal(src,url(folder,500));
  fail();assert.equal(src,url(alternate,500));assert.equal(removed,0);
  fail();assert.equal(removed,1,'only try the alternate folder once');
 }
});
test('a TIFF preview retries the smaller JPEG rendition of the same page',()=>{
 const h=harness(),img=new h.Image();
 const url=width=>'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d9/Edward_Christopher_Williams.tif/lossy-page1-'+width+'px-Edward_Christopher_Williams.tif.jpg?utm_content=thumbnail';
 Object.assign(img,{src:url(960),dataset:{fallback:'remove',imageRetried:'1'},isConnected:true,getAttribute:()=>img.src,remove:()=>assert.fail('removed before retry')});
 h.handlers.get('error')({target:img});
 assert.equal(img.src,url(500));
});
test('a hung image releases its background slot after the deadline',()=>{
 const h=harness();h.run('preloadQueueImages()');h.tick(15000);
 assert.equal(h.run('imageLoads'),4);assert.equal(h.started.length,8);
 assert.equal(h.started[0].src,'');
});

test('failed pictures keep their touch targets until the last lift or cancellation',()=>{
 const h=harness();
 function photo(){
  const img=new h.Image(),classes=new Set();
  return Object.assign(img,{dataset:{fallback:'media',imageRetried:'1'},isConnected:true,getAttribute:()=> 'https://image/photo',
   closest:name=>name==='.art-media'?{classList:classes}:classes.has(name.slice(1))?{}:null,
   remove(){this.isConnected=false;}});
 }
 const a=photo(),b=photo(),other=photo(),good=photo();
 const touch=(type,target,remaining=0)=>h.handlers.get(type)({target,targetTouches:Array(remaining)});
 for(const img of [a,b,good])touch('touchstart',img,1);
 for(const img of [a,b,other])h.handlers.get('error')({target:img});
 assert.ok(a.closest('.image-unavailable'));assert.equal(other.isConnected,false);
 touch('touchend',a,1);assert.ok(a.isConnected);
 touch('touchcancel',b);assert.equal(b.isConnected,false);assert.ok(a.isConnected);
 touch('touchend',a);assert.equal(a.isConnected,false);
 touch('touchend',good);assert.ok(good.isConnected);
 h.handlers.get('error')({target:good});assert.equal(good.isConnected,false);
});
test('an opening loads the next ten photos, and each move on adds five up to thirty',()=>{
 const h=harness();h.run('preloadQueueImages();preloadQueueImages()');
 assert.equal(h.run('imageTargets.length'),10,'refills at the first card do not count as moving');
 h.run('queue=Array.from({length:40},(_,i)=>({img:"https://image/more"+i}))');
 const ahead=['a','a','b','c','d','e','f'].map(id=>h.run(`getCurrentFeedCard().dataset={id:"${id}"};preloadQueueImages();imageTargets.length`));
 assert.deepEqual(ahead,[10,10,15,20,25,30,30]);
 assert.equal(h.run('imageTargets[0]'),'https://image/current','nearest first');
});
