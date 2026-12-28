import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
function fn(name,next){return source.slice(source.indexOf('function '+name+'('),source.indexOf(next,source.indexOf('function '+name+'(')));}
test('saved topics are restored to selected and accessible state on both surfaces',()=>{
 const chips=['science','food','science','food'].map(id=>({dataset:{tid:id},selected:false,attrs:{},classList:{toggle(name,on){this.owner.selected=on;}},setAttribute(k,v){this.attrs[k]=v;}}));
 chips.forEach(c=>c.classList.owner=c);
 const context=vm.createContext({document:{querySelectorAll:()=>chips},curTopics:new Set(['science']),updateTopicBadge(){},syncHelpUI(){}});
 vm.runInContext(fn('syncTopicUI','function toggleTopic'),context);vm.runInContext('syncTopicUI()',context);
 assert.deepEqual(chips.map(c=>c.selected),[true,false,true,false]);
 assert.deepEqual(chips.map(c=>c.attrs['aria-pressed']),['true','false','true','false']);
 context.curTopics.clear();vm.runInContext('syncTopicUI()',context);assert.ok(chips.every(c=>!c.selected));
 assert.match(fn('loadPersistedState','function saveLiked'),/new Set\(savedTopics.filter[^]*?syncTopicUI\(\)/);
});
test('language switch updates a deep-link language so refresh cannot revert the selection',()=>{
 let replaced;let saves=0,resets=0;const context=vm.createContext({LANGS:[{c:'en'},{c:'es'}],curLang:'en',location:{href:'https://wikiscroll.com/?a=w123&lang=en'},URL,window:{history:{replaceState:(_,__,url)=>replaced=url.href}},applyLangUI(){},loadToday(){},warmStarterPool(){},saveSettings(){saves++;},syncActivityDisplay(){},resetFeed(){resets++;}});
 vm.runInContext(fn('setLang',"document.getElementById('langBtn')"),context);
 vm.runInContext('setLang("es")',context);assert.equal(context.curLang,'es');assert.equal(replaced,'https://wikiscroll.com/?a=w123&lang=es');assert.equal(resets,1);assert.equal(saves,1);
 vm.runInContext('setLang("bogus")',context);assert.equal(context.curLang,'es');assert.equal(resets,1);
 vm.runInContext('setLang("es")',context);assert.deepEqual([resets,saves],[1,2],'the current language is kept, with the reader\'s place in the feed');
});
test('choosing the current depth again keeps the reader\'s place in the feed',()=>{
 let saves=0,resets=0;const context=vm.createContext({depthLevel:3,DEPTH_LABELS:{},saveSettings(){saves++;},syncAllToggles(){},toast(){},resetFeed(){resets++;}});
 vm.runInContext(fn('setDepth','document.querySelectorAll'),context);
 vm.runInContext('setDepth("3")',context);assert.deepEqual([context.depthLevel,resets,saves],[3,0,1]);
 vm.runInContext('setDepth("5")',context);assert.deepEqual([context.depthLevel,resets,saves],[5,1,2]);
});
test('cards do not present excerpt reading-time estimates as article reading times',()=>{
 assert.doesNotMatch(source,/function readingTime\(/);
 assert.doesNotMatch(source,/class="read-time"/);
 assert.doesNotMatch(fs.readFileSync(new URL('../public/atlas.js',import.meta.url),'utf8'),/updateExcerptTime/);
});
test('direct Wikipedia and Wikivoyage skip disambiguation and keep descriptions, including on guides without thumbnails',async()=>{
 const requests=[];
 const context=vm.createContext({fillGeneration:1,travelFilters:{},curLang:'en',depthLevel:3,curTopics:new Set(['technology']),
  stripHtml:s=>s,shuffled:a=>a,fetchOne:async url=>{
   requests.push(url);
   const params=new URL(url).searchParams,props=params.get('prop').split('|');
   const page={title:'A remote destination',extract:'Discover winding lanes, local markets and walking trails in this quiet destination.',pageviews:{a:20}};
   if(url.includes('wikipedia.org'))page.thumbnail={source:'https://upload.wikimedia.org/example.jpg'};
   if(props.includes('description'))page.description='Small town';
   const marked=props.includes('pageprops')&&params.get('ppprop')==='disambiguation';
   return {query:{pages:{7:{...page,pageid:7},8:{...page,pageid:8,...(marked?{pageprops:{disambiguation:''}}:{})}}}};
  }});
 const slice=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
 vm.runInContext(slice('const VOYAGE_LANGS','// The server')+slice('const MIN_EXTRACT','// ── OFFLINE DETECTION')+slice('// ── ARTICLE VALIDATORS','// ── PREFETCH QUEUE'),context);
 const wiki=await context.fetchWikiRandom(),voyage=await context.fetchVoyage();
 assert.deepEqual([...wiki,...voyage].map(a=>[a.id,a.desc]),[['w7','Small town'],['v7','Small town']]);
 assert.equal(voyage[0].img,'');assert.equal(voyage[0].src,'how');
 assert.equal(requests.length,2);
 for(const url of requests){assert.match(url,/generator=random/);assert.doesNotMatch(url,/categorymembers/);}
});

test('Ambient preference closes active reading and persists its disabled state',()=>{
 let closes=0,saves=0,syncs=0;
 const c=vm.createContext({ambientEnabled:true,Event,window:{dispatchEvent(){}},closeAmbient:()=>closes++,saveSettings:()=>saves++,syncAllToggles:()=>syncs++});
 vm.runInContext(fn('setAmbient','function setSwipe'),c);
 c.setAmbient(false);assert.equal(c.ambientEnabled,false);assert.equal(closes,1);assert.equal(saves,1);assert.equal(syncs,1);
 c.setAmbient(true);assert.equal(c.ambientEnabled,true);assert.equal(closes,1);assert.equal(saves,2);
});

test('turning the keyboard hints off hides the bar at once',()=>{
 const classes=new Set(['show']),bar={classList:{remove:name=>classes.delete(name)}};
 const c=vm.createContext({kbBarEnabled:true,saveSettings(){},syncAllToggles(){},document:{getElementById:id=>id==='kbBar'?bar:null}});
 vm.runInContext(source.match(/^function setKbBar\(.*$/m)[0],c);
 c.setKbBar(true);assert.ok(classes.has('show'));
 c.setKbBar(false);assert.ok(!classes.has('show'));
});
