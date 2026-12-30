import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {LANGS} from '../worker/languages.js';
import assert from 'node:assert/strict';
import {decodeCollection,collectionResponse} from '../worker/collections.js';
const previewImage='https://wikiscroll.com/images/og-discovery-v12.png';
const c={v:1,name:'A curious weekend',items:[{id:'w123',lang:'en',title:'Mountains & sea',body:'A place to explore.'}]};
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
test('collection snapshot round trips Unicode',()=>assert.deepEqual(decodeCollection(encode({...c,name:'Café & coast'})),{...c,name:'Café & coast'}));
test('collection rejects external URLs, malformed IDs and oversized links',()=>{assert.throws(()=>decodeCollection(encode({...c,items:[{...c.items[0],id:'https://evil.test'}]})));assert.throws(()=>decodeCollection('x'.repeat(12001)));assert.throws(()=>decodeCollection(encode({...c,items:[]})));});
test('legacy collection images serve the static PNG without forwarding or caching collection data',async()=>{
 const requests=[];
 const env={ASSETS:{fetch:async request=>{
  requests.push(request.url);
  return new Response(new Uint8Array([137,80,78,71]),{headers:{'Cache-Control':'public,max-age=86400'}});
 }}};
 const url='https://wikiscroll.com/collection.png?v=46&c='+encode({...c,name:'<img>'});
 const response=await collectionResponse(new Request(url),{},env);
 assert.equal(response.status,200);
 assert.equal(response.headers.get('Content-Type'),'image/png');
 assert.deepEqual(requests,[previewImage]);
 assert.equal((await response.arrayBuffer()).byteLength,4);
 assert.equal(response.headers.get('Cache-Control'),'no-store');
});
test('legacy collection image failures stay out of public caches',async()=>{
 const request=new Request('https://wikiscroll.com/collection.png?c='+encode(c));
 const denied=await collectionResponse(request,{},{},{charge:()=>false});
 assert.equal(denied.status,503);
 assert.equal(denied.headers.get('Retry-After'),'5');
 assert.equal(denied.headers.get('Cache-Control'),'no-store');
 const missing=await collectionResponse(request,{},{ASSETS:{
  fetch:async()=>new Response(null,{status:404,headers:{'Cache-Control':'public,max-age=3600'}})
 }});
 assert.equal(missing.status,404);
 assert.equal(missing.headers.get('Cache-Control'),'no-store');
});
test('invalid shared collection returns 400, HEAD returns no body',async()=>{assert.equal((await collectionResponse(new Request('https://wikiscroll.com/collection?c=bad'),{})).status,400);const res=await collectionResponse(new Request('https://wikiscroll.com/collection?c='+encode(c),{method:'HEAD'}),{});assert.equal(await res.text(),'');});

// A shared list outlives some of its articles: Wikipedia deletes pages, and a
// deleted page can never be verified again.
function wikimedia(pages,{down=false}={}){
 const calls=[];
 const fetcher=async address=>{
  calls.push(String(address));if(down)return new Response('unavailable',{status:500});
  const ids=new URL(address).searchParams.get('pageids').split('|');
  return Response.json({query:{pages:Object.fromEntries(ids.map(id=>[id,pages[id]??{pageid:Number(id),missing:''}]))}});
 };
 return {calls,fetcher};
}
const edgeCache=()=>{const values=new Map();return {values,default:{async match(k){return values.get(k.url)?.clone();},async put(k,v){values.set(k.url,v.clone());}}};};
const page=(id,title,ns=0)=>({pageid:id,ns,title,extract:`${title} is a verified article with an introduction long enough to show.`});
const shared={v:1,name:'Field notes',items:[{id:'w11',lang:'en',title:'Supplied one',body:'Supplied.'},{id:'w22',lang:'en',title:'Supplied two',body:'Supplied.'},{id:'w33',lang:'en',title:'Supplied three',body:'Supplied.'}]};
async function withWikimedia(source,run){
 const oldFetch=globalThis.fetch,oldCaches=globalThis.caches,store=edgeCache();
 globalThis.fetch=source.fetcher;globalThis.caches=store;
 const tasks=[],ctx={waitUntil:p=>tasks.push(p)},env={WORK_LIMIT:{limit:async()=>({success:true})}};
 try{return await run((path,code=encode(shared))=>collectionResponse(new Request('https://wikiscroll.com'+path+'?c='+code),ctx,env),async()=>{await Promise.all(tasks);});}
 finally{globalThis.fetch=oldFetch;globalThis.caches=oldCaches;}
}
test('a collection of one article is worded as one',async()=>{
 await withWikimedia(wikimedia({11:page(11,'Alder')}),async(get,settle)=>{
  const response=await get('/collection',encode({...shared,items:shared.items.slice(0,1)}));await settle();
  const html=await response.text();
  assert.match(html,/content="1 article to explore: Alder\."/);assert.match(html,/a collection of 1 article on WikiScroll/);assert.match(html,/<small>1 DISCOVERY<\/small>/);
 });
});
test('a collection with a deleted article shows the rest and says one is missing',async()=>{
 const source=wikimedia({11:page(11,'Alder'),33:page(33,'Cedar')});
 await withWikimedia(source,async(get,settle)=>{
  const response=await get('/collection');await settle();
  assert.equal(response.status,200);const html=await response.text();
  assert.match(html,/Alder/);assert.match(html,/Cedar/);assert.doesNotMatch(html,/Supplied/);
  assert.match(html,/2 DISCOVERIES/);assert.match(html,/One article from this list is no longer on Wikipedia or Wikivoyage and is not shown\./);
  const link=html.match(/importCollection=([\w-]+)/)[1];
  assert.deepEqual(decodeCollection(link),{v:2,name:shared.name,items:[{id:'w11',lang:'en'},{id:'w33',lang:'en'}]},'old links produce a compact import for just the remaining articles');
  const before=source.calls.length;
  const data=await (await get('/api/collection')).json();await settle();
  assert.deepEqual(data.items.map(a=>a.id),['w11','w33']);assert.equal(data.omitted,1);
  assert.equal(source.calls.length,before,'the answer, missing article included, is reused');
 });
});
test('a page moved out of the article namespace counts as missing; a complete list has no note',async()=>{
 await withWikimedia(wikimedia({11:page(11,'Alder'),22:page(22,'Draft:Birch',118),33:page(33,'Cedar')}),async(get,settle)=>{
  const html=await (await get('/collection')).text();await settle();
  assert.match(html,/2 DISCOVERIES/);assert.doesNotMatch(html,/Birch/);
 });
 await withWikimedia(wikimedia({11:page(11,'Alder'),22:page(22,'Birch'),33:page(33,'Cedar')}),async(get,settle)=>{
  const response=await get('/api/collection');await settle();const data=await response.json();
  assert.equal(data.items.length,3);assert.equal('omitted' in data,false);
  assert.doesNotMatch(await (await get('/collection')).text(),/not shown/);
 });
});
test('a collection whose every article is gone answers 404, and an unanswered lookup still asks to retry',async()=>{
 await withWikimedia(wikimedia({}),async(get,settle)=>{
  const response=await get('/collection');await settle();
  assert.equal(response.status,404);assert.equal(response.headers.has('Retry-After'),false);assert.match(await response.text(),/no longer on Wikipedia/);
 });
 // Wikimedia failing is not the same as an article being gone.
 await withWikimedia(wikimedia({},{down:true}),async(get,settle)=>{
  const response=await get('/collection');await settle();
  assert.equal(response.status,503);assert.ok(response.headers.has('Retry-After'));
 });
});

function assertPreviewImage(html){
 const png=readFileSync(new URL('../public'+new URL(previewImage).pathname,import.meta.url));
 assert.equal(png.toString('ascii',12,16),'IHDR');
 assert.ok(html.includes('property="og:image" content="'+previewImage+'"'));
 // PNG's IHDR stores the width and height as big-endian integers.
 assert.equal(Number(html.match(/property="og:image:width" content="(\d+)"/)?.[1]),png.readUInt32BE(16));
 assert.equal(Number(html.match(/property="og:image:height" content="(\d+)"/)?.[1]),png.readUInt32BE(20));
}
test('the reader declares the actual dimensions of the static preview image',()=>{
 assertPreviewImage(readFileSync(new URL('../src/components/ReaderHead.astro',import.meta.url),'utf8'));
});

test('a 30-article multilingual collection shares, previews and imports using only its name and references',async()=>{
 const name='世界の発見'.repeat(16);
 const items=[...LANGS].flatMap(lang=>[{id:'w123',lang},{id:lang==='en'?'v456':'w456',lang}]);
 const liked=new Map(items.map(({id,lang})=>{
  const key=lang==='en'?id:lang+':'+id;
  return [key,{id:key,title:'Saved title',body:'本'.repeat(240),url:'https://'+lang+(id[0]==='v'?'.wikivoyage.org/':'.wikipedia.org/')}];
 }));
 const features=readFileSync(new URL('../public/features.js',import.meta.url),'utf8');
 const box={replaceChildren(){},append(...nodes){this.preview=nodes.find(node=>node.href);}};
 const document={getElementById:()=>box,createElement:()=>({})};
 runInNewContext(features.slice(0,features.indexOf('\n}',features.indexOf('function renderCollectionShare('))+2)+'\nrenderCollectionShare();',{
  document,activeCollection:0,collections:[{name,ids:[...liked.keys()]}],liked,
  URL,TextEncoder,btoa,wireId:key=>key.split(':').at(-1),
 });
 assert.ok(box.preview,'the reader must offer the full collection for sharing');
 const code=new URL(box.preview.href,'https://wikiscroll.com').searchParams.get('c');
 assert.deepEqual(JSON.parse(Buffer.from(code,'base64url')),{v:2,name,items});
 const sourcePage=id=>({...page(id,'Verified '+id),extract:'文'.repeat(240),thumbnail:{source:'https://upload.wikimedia.org/'+('x'.repeat(150))+'.jpg'}});
 await withWikimedia(wikimedia({123:sourcePage(123),456:sourcePage(456)}),async(get,settle)=>{
  const response=await get('/collection',code);await settle();
  assert.equal(response.status,200);const html=await response.text();
  assert.match(html,/30 DISCOVERIES/);
  assert.ok(html.includes('rel="canonical" href="https://wikiscroll.com/collection?c='+code+'"'));
  assert.ok(html.includes('property="og:url" content="https://wikiscroll.com/collection?c='+code+'"'));
  assertPreviewImage(html);
  assert.ok(html.includes('name="twitter:image" content="'+previewImage+'"'));
  assert.doesNotMatch(html,/\/collection\.png/);
  const link=html.match(/importCollection=([\w-]+)/)[1];
  assert.equal(link,code,'verified titles, excerpts and image URLs must not inflate the import link');
  const imported=await get('/api/collection',link);await settle();
  assert.equal(imported.status,200);const data=await imported.json();
  assert.deepEqual(data.items.map(({id,lang})=>({id,lang})),items);
  assert.ok(data.items.every(a=>a.title.startsWith('Verified ')&&a.body.length===240&&a.img));
 });
});

test('compact links enforce the same edition, page ID, size and uniqueness limits',()=>{
 const item={id:'w123',lang:'en'};
 const snapshot={v:2,name:'A list',items:[item]};
 for(const items of [[],[item,item],[{...item,lang:'zz'}],[{...item,id:'w0'}],Array.from({length:31},(_,i)=>({...item,id:'w'+(i+1)}))]){
  assert.throws(()=>decodeCollection(encode({...snapshot,items})));
 }
 assert.throws(()=>decodeCollection(encode({...snapshot,v:3})));
 assert.throws(()=>decodeCollection(encode({...snapshot,v:1})));
 assert.deepEqual(decodeCollection(encode({...snapshot,items:[{...item,title:'Ignored',body:'Ignored'}]})),snapshot);
});
