import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const read=f=>fs.readFileSync(new URL('../public/'+f,import.meta.url),'utf8');
const classes=()=>{const set=new Set();return {add:n=>set.add(n),remove:n=>set.delete(n),contains:n=>set.has(n),toggle:(n,on)=>(on?set.add(n):set.delete(n),on)}};

test('sharing falls back to copy on failure, reports copy failure, and quietly honors cancellation',async()=>{
 const code=app.slice(app.indexOf('async function doShare'),app.indexOf('// ── TOPICS'));
 const messages=[],copies=[];const navigator={share:async()=>{throw Error('Unavailable')},clipboard:{writeText:async url=>copies.push(url)}};
 const c=vm.createContext({navigator,window:{},deepLinkUrl:()=> 'https://wikiscroll.com/?a=w1',toast:m=>messages.push(m)});vm.runInContext(code,c);
 await c.doShare({id:'w1'});assert.equal(copies.length,1);assert.equal(messages[0],'Link copied!');
 navigator.share=async()=>{throw Object.assign(Error(),{name:'AbortError'})};await c.doShare({id:'w1'});assert.equal(messages.length,1);assert.equal(copies.length,1);
 delete navigator.share;navigator.clipboard.writeText=async()=>{throw Error('Denied')};await c.doShare({id:'w1'});assert.match(messages[1],/Could not share/);
});

test('gesture coach shows one gesture at a time, moves from scroll to swipe, and remembers each',()=>{
 const events={},attrs={},store={};let timer;
 const rows={scroll:{hidden:false},swipe:{hidden:false}};
 const coach={classList:classes(),style:{},setAttribute:(k,v)=>attrs[k]=v,removeAttribute:k=>delete attrs[k],addEventListener:(e,f)=>events[e]=f,querySelector:q=>rows[q.match(/"(\w+)"/)[1]]};
 const feed={scrollTop:0,addEventListener:(e,f)=>events['feed'+e]=f};
 const localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>store[k]=v};
 const header={getBoundingClientRect:()=>({bottom:118})};
 const load=()=>{const window={addEventListener(){}};vm.runInNewContext(read('discovery.js'),{document:{getElementById:id=>id==='coach'?coach:feed,querySelector:q=>q==='.hdr'?header:null,addEventListener(){},documentElement:{classList:classes()}},window,localStorage,addEventListener(){},setTimeout:f=>{timer=f;return 1},clearTimeout(){}});return window.WSDiscoveryHint;};
 let coachApi=load();
 coachApi.show({swipe:true});assert.ok(coach.classList.contains('is-visible'));assert.equal(coach.style.top,'128px','sits under the header');
 assert.equal(rows.scroll.hidden,false);assert.equal(rows.swipe.hidden,true,'one gesture at a time');
 timer();assert.equal(attrs['aria-hidden'],'true');
 coachApi.show({swipe:true});coachApi.learned('swipe');assert.equal(rows.scroll.hidden,false,'swiping early leaves the scroll tip up');
 delete store.ws_coach;coachApi=load();
 coachApi.show({swipe:true});feed.scrollTop=80;events.feedscroll();
 assert.ok(coach.classList.contains('is-visible'));assert.equal(rows.scroll.hidden,true);assert.equal(rows.swipe.hidden,false,'scrolling turns the pill into the swipe tip');
 coachApi.learned('swipe');assert.ok(!coach.classList.contains('is-visible'));feed.scrollTop=0;
 coachApi=load();coachApi.show({swipe:true});assert.ok(!coach.classList.contains('is-visible'),'nothing left to teach');
 delete store.ws_coach;coachApi=load();coachApi.show({swipe:false});feed.scrollTop=80;events.feedscroll();assert.ok(!coach.classList.contains('is-visible'),'no swipe tip when swiping is off');feed.scrollTop=0;
 delete store.ws_coach;coachApi=load();coachApi.show({swipe:true});events.click();assert.ok(!coach.classList.contains('is-visible'),'tap dismisses');
});

test('beside a picture the first-visit hint sits on the picture, clear of the label and title',()=>{
 const events={},rows={scroll:{hidden:false},swipe:{hidden:false}};
 const coach={classList:classes(),style:{},setAttribute(){},removeAttribute(){},addEventListener(){},querySelector:q=>rows[q.match(/"(\w+)"/)[1]]};
 const feed={scrollTop:0,addEventListener:(e,f)=>events['feed'+e]=f};
 const box=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
 const card=parts=>({querySelector:q=>{const r=parts[q.replace('.panel > .','')];return r?{getBoundingClientRect:()=>r}:null}});
 // 1440x900 desktop: picture column on the left, label and title on the right.
 const wide=card({'art-media':box(100,162,617,678),'art-title':box(789,195,551,50)});
 // Phone held upright: picture above the title.
 const tall=card({'art-media':box(22,134,346,133),'art-title':box(22,300,346,55)});
 // Arabic and Hebrew mirror the columns.
 const mirrored=card({'art-media':box(723,162,617,678),'art-title':box(100,195,551,50)});
 const noPicture=card({'art-title':box(270,345,900,50)});
 let now=wide;
 const window={addEventListener(){}};
 vm.runInNewContext(read('discovery.js'),{document:{getElementById:id=>id==='coach'?coach:feed,querySelector:q=>q==='.hdr'?{getBoundingClientRect:()=>({bottom:132})}:null,addEventListener(){},documentElement:{classList:classes()}},
  window,localStorage:{getItem:()=>null,setItem(){}},addEventListener(){},setTimeout:()=>1,clearTimeout(){},getCurrentFeedCard:()=>now});
 const hint=window.WSDiscoveryHint;
 hint.show({swipe:true});
 assert.ok(coach.classList.contains('on-picture'),'boxed on the picture');
 assert.deepEqual([coach.style.left,coach.style.maxWidth,coach.style.top],['409px','593px','174px'],'centred on the picture, inside its top edge');
 now=tall;feed.scrollTop=20;events.feedscroll();
 assert.ok(!coach.classList.contains('on-picture'));
 assert.deepEqual([coach.style.left,coach.style.maxWidth,coach.style.top],['','','142px'],'an article laid out upright puts the hint back under the header');
 now=mirrored;feed.scrollTop=24;events.feedscroll();
 assert.deepEqual([coach.classList.contains('on-picture'),coach.style.left],[true,'1032px'],'a mirrored layout follows the picture to the right');
 now=noPicture;feed.scrollTop=28;events.feedscroll();
 assert.deepEqual([coach.classList.contains('on-picture'),coach.style.left,coach.style.top],[false,'','142px'],'an article without a picture keeps the centred hint');
 hint.hide();now=wide;feed.scrollTop=30;events.feedscroll();
 assert.equal(coach.style.left,'','a hidden hint is not moved');
 // The next article is still gliding in, drawn a page lower than where it lands.
 const gliding=card({'art-media':box(100,1062,617,678),'art-title':box(789,1095,551,50)});
 gliding.getBoundingClientRect=()=>box(0,900,1440,900);feed.getBoundingClientRect=()=>box(0,0,1440,900);
 now=gliding;feed.scrollTop=0;hint.show({swipe:true});
 assert.deepEqual([coach.classList.contains('on-picture'),coach.style.left,coach.style.top],[true,'409px','174px'],'placed where the gliding article lands');
});

test('failed map lookup clears the old destination and keeps the failure visible',async()=>{
 const overlay={classList:classes()},loading={classList:classes(),querySelector:()=>label},label={textContent:''};let removed=false,view;
 const map={setView:(coords,zoom)=>{view={coords,zoom};return map},invalidateSize(){}};
 const c=vm.createContext({mapRequest:0,mapMarker:{remove(){removed=true}},mapInstance:map,mapTiles:{setUrl(){}},cartoTileURL:()=>'',closeAllPanels(){},closeBurger(){},ensureMapLibrary:async()=>{},geocodePlace:async()=>null,setTimeout:f=>{f();return 1},console,document:{getElementById:id=>id==='mapOverlay'?overlay:id==='mapLoading'?loading:{},body:{classList:classes()}}});
 vm.runInContext(app.slice(app.indexOf('function showMap('),app.indexOf('function closeMap')),c);
 await c.openMap({title:'Unresolvable destination',url:'https://en.wikivoyage.org'});
 assert.ok(removed);assert.equal(c.mapMarker,null);assert.deepEqual(Array.from(view.coords),[20,0]);assert.equal(view.zoom,2);assert.match(label.textContent,/Could not locate/);assert.equal(loading.classList.contains('hidden'),false);
});

test('Collect in Saved Articles opens the collection chooser as a modal dialog', () => {
  const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const code = source.slice(source.indexOf('function openCollectionChooser('));
  const stub = () => { const found = {}, listeners = {}; return {style: {}, hidden: false, listeners, append() {}, replaceChildren() {}, addEventListener(type, fn) { listeners[type] = fn; }, setCustomValidity() {}, focus() {}, querySelector: s => (found[s] ||= stub())}; };
  const dialog = Object.assign(stub(), {showModal() { this.opened = true; }});
  const appended = [];
  const c = vm.createContext({cloneUiTemplate:()=>dialog,document: {createElement: () => dialog, body: {append: node => appended.push(node)}},
    liked: new Map([['w1', {id: 'w1', title: 'Nautilus'}]]), collections: [{name: 'Sea life', ids: []}], addToCollection() {}, setTimeout});
  vm.runInContext(code + ';openCollectionChooser("w1")', c);
  assert.deepEqual(appended, [dialog], 'the dialog is added to the page');
  assert.equal(dialog.opened, true, 'and shown as a modal');
  let stopped = false; dialog.listeners.keydown({stopPropagation() { stopped = true; }});
  assert.ok(stopped, 'Escape inside the dialog does not also close the Saved Articles panel');
});


test('cloned dialog shells scope root ARIA references and input labels per instance',()=>{
 const node=(id,attrs={})=>({id,getAttribute:key=>attrs[key]??null,setAttribute:(key,value)=>attrs[key]=value,attrs});
 const roots=[];
 const template={content:{firstElementChild:{cloneNode(){
  const title=node('title'),input=node('name'),label=node('',{for:'name'}),root=node('',{'aria-labelledby':'title','aria-describedby':'external title'});
  root.querySelectorAll=selector=>selector==='[id]'?[title,input]:[label];root.children={title,input,label};roots.push(root);return root;
 }}}};
 const c=vm.createContext({document:{getElementById:()=>template}});
 vm.runInContext('let uiTemplateSequence=0;'+app.slice(app.indexOf('function cloneUiTemplate('),app.indexOf('function openCollectionChooser(')),c);
 const first=c.cloneUiTemplate('template'),second=c.cloneUiTemplate('template');
 assert.equal(first.attrs['aria-labelledby'],first.children.title.id);
 assert.equal(first.attrs['aria-describedby'],'external '+first.children.title.id);
 assert.equal(first.children.label.attrs.for,first.children.input.id);
 assert.notEqual(first.children.input.id,second.children.input.id);
});

test('focus rings hide after a tap or click and return on any key press',()=>{
 const listeners={},root={classList:classes()};
 vm.runInNewContext(read('discovery.js').slice(read('discovery.js').indexOf('/* Focus rings')),{document:{documentElement:root},addEventListener:(e,f)=>listeners[e]=f});
 listeners.pointerdown();assert.ok(root.classList.contains('pointer-input'));
 listeners.keydown({metaKey:false,ctrlKey:false,altKey:false});assert.ok(!root.classList.contains('pointer-input'));
 listeners.touchstart();listeners.keydown({metaKey:true});assert.ok(root.classList.contains('pointer-input'),'shortcuts do not count as keyboard navigation');
 const css=fs.readFileSync(new URL('../src/styles/discovery.css',import.meta.url),'utf8');
 assert.match(css,/\.pointer-input :focus, \.pointer-input :focus-visible \{ outline: none !important; \}/);
});

test('sharing an article sends the link alone so apps show its preview',async()=>{
 const code=app.slice(app.indexOf('async function doShare'),app.indexOf('// ── TOPICS'));
 const shared=[];
 const c=vm.createContext({navigator:{share:async data=>{shared.push(data)}},deepLinkUrl:()=> 'https://wikiscroll.com/?a=w1',toast(){}});vm.runInContext(code,c);
 await c.doShare({id:'w1',title:'Octopus'});
 assert.equal(JSON.stringify(shared),'[{"url":"https://wikiscroll.com/?a=w1"}]');
 assert.doesNotMatch(app,/WSShareCard|files:/);
});

test('settings choices share one hover and settings opens at the top',()=>{
 const css=fs.readFileSync(new URL('../src/styles/settings.css',import.meta.url),'utf8');
 for (const sel of ['.reading-size-choices button:not(.on):hover','.help-type-grid button:hover','.depth-step:not(.active):hover','.sp-about-links .about-link:hover']) assert.ok(css.includes(sel),sel);
 assert.match(app,/function openSettings\(\)  \{\n  const panel = document\.getElementById\('settingsPanel'\);\n  if \(panel\.scrollTop\) panel\.scrollTop = 0;/);
 assert.match(app,/#burgerMenu \.burger-inner'\); if \(inner\?\.scrollTop\) inner\.scrollTop = 0;\n  document\.body\.classList\.add\('settings-open'\)/,'the reset comes first, while layout is still clean');
});

test('an opening drawer list shows its first screenful at once and the rest after the slide',()=>{
 const code=app.slice(app.indexOf('const drawerListRest = new WeakMap();'),app.indexOf('// ── COLLECTIONS'));
 const timers=[];const c=vm.createContext({WeakMap,setTimeout:(f,ms)=>(timers.push({f,ms}),timers.length),clearTimeout:id=>{if(timers[id-1])timers[id-1].f=()=>{};}});
 vm.runInContext(code,c);
 const list={innerHTML:'',insertAdjacentHTML(where,html){assert.equal(where,'beforeend');this.innerHTML+=html;}};
 const rows=Array.from({length:30},(_,i)=>'<i>'+i+'</i>');
 c.fillDrawerList(list,'<h>',rows,'<t>',true);
 assert.equal(list.innerHTML,'<h>'+rows.slice(0,8).join(''),'only the first screenful is built before the slide');
 assert.ok(timers[0].ms>=380,'the rest waits for the slide (--motion-open)');
 timers[0].f();assert.equal(list.innerHTML,'<h>'+rows.slice(0,20).join(''),'the rest arrives in small batches');
 timers[1].f();assert.equal(list.innerHTML,'<h>'+rows.join('')+'<t>');
 c.fillDrawerList(list,'',rows.slice(0,3),'<t>',true);assert.equal(list.innerHTML,rows.slice(0,3).join('')+'<t>');
 c.fillDrawerList(list,'',rows,'',true);c.fillDrawerList(list,'',rows,'',false);timers.at(-1).f();
 assert.equal(list.innerHTML,rows.join(''),'a full rebuild cancels a pending remainder');
 assert.match(app,/document\.getElementById\('lp'\)\.classList\.add\('open'\);\n  document\.getElementById\('spBackdrop'\)\.classList\.add\('open'\);\n  renderLikedList\(true\);/);
 assert.match(app,/if \(key === likedListKey && c\.childElementCount\) return;/,'reopening Saved with nothing changed builds nothing');
});

test('in English the translation observer only labels new feed cards',()=>{
 const src=read('i18n.js');
 assert.match(src,/if\(!dictionaries\[language\]\)\{[\s\S]*?getElementsByClassName\('card'\)[\s\S]*?return;\n    \}/);
});
