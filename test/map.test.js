import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import worker from '../worker/index.js';
const source=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
test('map credentials come from Worker-rendered configuration, never a hardcoded production key',()=>{
 const start=source.indexOf('const CARTO_BASEMAP_KEY'),end=source.indexOf('let mapInstance',start);
 const c=vm.createContext({encodeURIComponent,document:{querySelector:()=>({content:'configured-map-key'})}});
 vm.runInContext(source.slice(start,end),c);
 assert.ok(c.cartoTileURL(false).endsWith('?key=configured-map-key'));
 assert.doesNotMatch(source,/cb1_[A-Za-z0-9_]+/);
 const home=fs.readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
 assert.match(home,/<meta name="carto-basemap-key" content="">/);
});
test('the Worker injects only a validated map key into the reader metadata',async()=>{
 const original=globalThis.HTMLRewriter;
 globalThis.HTMLRewriter=class {
   on(selector,handler){assert.equal(selector,'meta[name="carto-basemap-key"]');this.handler=handler;return this;}
   async transform(response){
     let value='';this.handler.element({setAttribute(name,v){assert.equal(name,'content');value=v;}});
     return new Response((await response.text()).replace('content=""',`content="${value}"`),response);
   }
 };
 const env={ASSETS:{fetch:async()=>new Response('<meta name="carto-basemap-key" content="">',{headers:{'Content-Type':'text/html'}})}};
 try{
   const good=await worker.fetch(new Request('https://wikiscroll.com/'),{...env,CARTO_BASEMAP_KEY:'configured-map-key'},{waitUntil(){}});
   assert.match(await good.text(),/content="configured-map-key"/);
   const bad=await worker.fetch(new Request('https://wikiscroll.com/'),{...env,CARTO_BASEMAP_KEY:'"><script>bad</script>'},{waitUntil(){}});
   assert.equal(await bad.text(),'<meta name="carto-basemap-key" content="">');
 }finally{globalThis.HTMLRewriter=original;}
});
test('CARTO key is encoded and both theme styles use authenticated raster endpoints',()=>{
 const start=source.indexOf('function cartoTileURL('),end=source.indexOf('let mapInstance',start);
 const context=vm.createContext({encodeURIComponent});vm.runInContext(source.slice(start,end),context);
 for(const [dark,style] of [[true,'dark_all'],[false,'voyager']]){
  const url=context.cartoTileURL(dark,'test&key=value');
  assert.match(url,new RegExp('/rastertiles/'+style+'/'));
  assert.ok(url.endsWith('?key=test%26key%3Dvalue'));
 }
});
test('a map opened again after a theme change shows tiles of the new theme',()=>{
 const start=source.indexOf('function showMap('),end=source.indexOf('async function openMap',start);
 const made=[],views=[];let light=false;
 const map={setView(center,zoom){views.push([...center,zoom]);return map;}};
 const layer={urls:[],setUrl(url){this.urls.push(url);},addTo(){return layer;}};
 const c=vm.createContext({window:{},mapInstance:null,mapTiles:null,cartoTileURL:dark=>dark?'dark':'voyager',document:{body:{classList:{contains:name=>name==='light'&&light}}},
  L:{map:()=>{made.push('map');return map;},tileLayer:url=>{layer.urls.push(url);return layer;},control:{zoom:()=>({addTo(){}})}}});
 vm.runInContext(source.slice(start,end),c);c.smoothMapZoom=()=>{};
 c.showMap({},[48,2],5);light=true;c.showMap({},[20,0],2);
 assert.deepEqual(layer.urls,['dark','voyager']);
 assert.deepEqual([made.length,JSON.stringify(views)],[1,'[[48,2,5],[20,0,2]]'],'one map, moved to each place');
});
test('map resources load only on demand, share one request and retry after failure',async()=>{
 const nodes=[];const context=vm.createContext({Promise,Error,L:{},setTimeout:()=>1,clearTimeout(){},document:{createElement:tag=>({tag,remove(){this.removed=true}}),head:{appendChild:el=>nodes.push(el)}}});
 const start=source.indexOf('let mapLibraryPromise='),end=source.indexOf('async function openMap',start);vm.runInContext(source.slice(start,end),context);
 assert.equal(nodes.length,0);
 const first=context.ensureMapLibrary();assert.equal(first,context.ensureMapLibrary());assert.equal(nodes.length,2);
 nodes[0].onerror();nodes[1].onload();await assert.rejects(first);assert.ok(nodes.every(n=>n.removed));
 const retry=context.ensureMapLibrary();assert.equal(nodes.length,4);nodes[2].onload();nodes[3].onload();await retry;await context.ensureMapLibrary();assert.equal(nodes.length,4);
 const html=fs.readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');assert.doesNotMatch(html,/<(?:link|script)[^>]*leaflet/);
});

const zoomSource=source.slice(source.indexOf('function smoothMapZoom('),source.indexOf('async function openMap'));
test('a wheel event zooms by what the device meant, and never more than a level',()=>{
 const c=vm.createContext({devicePixelRatio:2});vm.runInContext(zoomSource,c);
 const by=ev=>c.mapWheelZoom({deltaMode:0,ctrlKey:false,...ev});
 assert.ok(Math.abs(by({ctrlKey:true,deltaY:-100*Math.log(1.5),wheelDeltaY:120})-Math.log2(1.5))<1e-9,'a pinch follows the fingers');
 assert.ok(Math.abs(by({deltaY:-9,wheelDeltaY:27})-.05)<1e-9,'a two-finger scroll is gradual');
 assert.ok(Math.abs(by({deltaY:-40,wheelDeltaY:120})-40/180)<1e-9,'also where its ticks look like a notch');
 for(const ev of [{deltaY:-100,wheelDeltaY:120},{deltaY:-50,wheelDeltaY:60},{deltaMode:1,deltaY:-3}])assert.equal(by(ev),1,'a mouse notch is one level');
 assert.equal(by({deltaY:4.000244140625,wheelDeltaY:-12}),-.25,'a slow notch on a Mac is noticeable');
 assert.equal(by({ctrlKey:true,deltaY:900}),-1);
});
function zoomHarness(reduced=false){
 // One dimension of world is enough: pixels = place * 2^zoom.
 const P=(x,y=0)=>({x,y,subtract:o=>P(x-o.x,y-o.y),add:o=>P(x+o.x,y+o.y),divideBy:n=>P(x/n,y/n),multiplyBy:n=>P(x*n,y*n),equals:o=>x===o.x&&y===o.y});
 const frames=[],heard={},ends=[];let zoom=5,center=P(10,10),now=0;
 const map={getZoom:()=>zoom,getCenter:()=>center,getMinZoom:()=>1,getMaxZoom:()=>19,getSize:()=>P(800,600),dragging:{moving:()=>false},
  setView([lat,lng],z){center=P(lat,lng);zoom=z;return map;},invalidateSize(){},
  project:(p,z)=>p.multiplyBy(2**z),unproject:(p,z)=>p.divideBy(2**z),_stop(){return map;},_moveStart(){},_moveEnd(){ends.push(zoom);},_move(c,z){center=c;zoom=z;},
  containerPointToLatLng:at=>center.multiplyBy(2**zoom).add(at).subtract(P(400,300)).divideBy(2**zoom),mouseEventToContainerPoint:ev=>P(ev.x,ev.y)};
 const c=vm.createContext({window:{matchMedia:()=>({matches:reduced})},L:{},mapUserMoved:false,devicePixelRatio:2,requestAnimationFrame:f=>frames.push(f),cancelAnimationFrame(){frames.length=0;}});
 vm.runInContext(zoomSource,c);
 c.smoothMapZoom(map,{_setZoomTransform(){},_update(){}},{addEventListener:(type,f)=>{heard[type]=f;}});
 const nextFrame=()=>frames.shift()(now+=16);
 const settle=()=>{const seen=[zoom];while(frames.length){nextFrame();seen.push(zoom);}return seen;};
 const wheel=(deltaY,ctrlKey=true)=>{let kept=0;heard.wheel({deltaMode:0,ctrlKey,deltaY,x:100,y:50,preventDefault(){kept++;},stopPropagation(){}});assert.equal(kept,1);};
 return {c,map,frames,heard,ends,nextFrame,settle,wheel,at:P(100,50)};
}
test('the map glides to its zoom around the pointer and quick presses add up',()=>{
 const {map,frames,ends,nextFrame,settle,wheel,at}=zoomHarness();
 const place=map.containerPointToLatLng(at);
 for(let i=0;i<10;i++){wheel(-3);nextFrame();}
 const seen=settle(),held=map.containerPointToLatLng(at),zoom=map.getZoom();
 assert.ok(Math.abs(zoom-(5+30/(100*Math.LN2)))<1e-9,'rests where the fingers stopped, at '+zoom);
 assert.ok(seen.every((z,i)=>!i||z>=seen[i-1]&&z-seen[i-1]<.1),'no jumps and no steps back');
 assert.ok(Math.hypot(held.x-place.x,held.y-place.y)*2**zoom<.001,'the place under the pointer stays');
 map.zoomIn();map.zoomIn();map.zoomIn();settle();assert.equal(map.getZoom(),8,'three presses, three whole levels');
 map.setZoom(map.getZoom());assert.equal(frames.length,0,'the same zoom moves nothing');
 map.zoomOut();nextFrame();map._stop();settle();
 assert.ok(map.getZoom()<8&&map.getZoom()>7&&ends.at(-1)===map.getZoom(),'a drag stops the glide where it is');
 frames.length=0;map.zoomOut(30);settle();assert.equal(map.getZoom(),1);
});
test('opening timers stop centering the pin after a captured wheel zoom',async()=>{
 const {c,map,wheel,settle,at}=zoomHarness();
 const timers=new Map();
 const el={classList:{add(){},remove(){},contains:()=>true},querySelector:()=>({})};
 const marker={addTo(){return this;},bindPopup(){return this;},openPopup(){}};
 Object.assign(c,{mapInstance:map,mapRequest:0,mapMarker:null,document:{getElementById:()=>el},
  ensureMapLibrary:async()=>{},geocodePlace:async()=>({lat:10,lng:10}),showMap(){},
  closeAllPanels(){},closeBurger(){},esc:x=>x,L:{divIcon(){},marker:()=>marker},
  setTimeout:(fn,ms)=>ms===50?fn():timers.set(ms,fn)});
 vm.runInContext(source.slice(source.indexOf('async function openMap('),source.indexOf('function closeMap(')),c);
 await c.openMap({title:'Test',url:'https://example.org/'});
 timers.get(100)();
 map.setView([0,0],5);wheel(0);timers.get(350)();
 assert.equal(map.getCenter().x,10,'an ignored wheel does not cancel initial centering');
 // A wheel over the popup is consumed in capture and never bubbles to the canvas.
 const place=map.containerPointToLatLng(at);
 wheel(-30);settle();timers.get(700)();
 assert.ok(map.getZoom()>5);
 const drift=map.containerPointToLatLng(at).subtract(place);
 assert.ok(Math.hypot(drift.x,drift.y)*2**map.getZoom()<.001,'the final opening timer leaves the pointer anchored');
});
test('reduced motion applies wheel and trackpad zoom in one frame',()=>{
 const {map,wheel,heard,settle}=zoomHarness(true);
 wheel(-180,false);
 assert.deepEqual(settle(),[5,6]);
 wheel(-100*Math.LN2);
 assert.deepEqual(settle(),[6,7]);
 heard.gesturestart();
 heard.gesturechange({scale:2,x:100,y:50});
 assert.deepEqual(settle(),[7,8]);
 map.zoomOut();
 assert.deepEqual(settle(),[8,7]);
});
