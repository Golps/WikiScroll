// Share only the selected snapshot; nothing is uploaded from other collections.
function encodeSnapshot(value){return btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function snapshotItems(){
 const col=collections[activeCollection];if(!col)return [];
 return col.ids.map(id=>liked.get(id)).filter(Boolean).map(a=>{
  const lang=new URL(a.url).hostname.split('.')[0];
  return {id:wireId(a.id),lang};
 });
}
function renderCollectionShare(){
 let box=document.getElementById('collectionShare');
 if(!box){box=document.createElement('div');box.id='collectionShare';document.getElementById('collTabs').after(box);}
 box.replaceChildren();if(activeCollection===null||!collections[activeCollection])return;
 const items=snapshotItems();if(!items.length)return;
 const note=document.createElement('p');note.textContent='Share a snapshot. Anyone with the link can read these articles.';
 const button=document.createElement('button');button.className='feature-action';button.textContent='Share collection';
 // Keep the shared URL small even when all 30 introductions are long.
 const encoded=items.length>30?'':encodeSnapshot({v:2,name:collections[activeCollection].name.slice(0,80),items});
 if(items.length>30||encoded.length>12000){note.textContent='Shareable collections support up to 30 articles. Create a smaller collection to share.';button.disabled=true;}
 button.onclick=async()=>{const url='https://wikiscroll.com/collection?c='+encoded;
 try{if(navigator.share)await navigator.share({title:collections[activeCollection].name,url});else{await navigator.clipboard.writeText(url);toast('Collection link copied');}}catch(e){if(e.name!=='AbortError')toast('Could not share. Try again.');}};
 const preview=document.createElement('a');preview.textContent='Preview collection';preview.href='/collection?c='+encoded;preview.target='_blank';preview.rel='noopener';preview.className='collection-preview';
 box.append(note,button);if(!button.disabled)box.append(preview);
}
// A trip style is answered by the card library (fetchLibraryTravel in app.js),
// which tags every guide by what its place is. A place alone searches live,
// and when the live search can't answer, the library's place index stands in
// and keeps serving this filter. The live search answers a style only when the
// library can't (an older library, an unknown place, a failed download).
const travelFromLibrary=async generation=>(await fetchLibraryTravel(generation))||[];
async function fetchFilteredTravel(){
 const generation=fillGeneration,lang=voyageLang();
 if(travelExhausted)return [];
 const place=String(travelFilters.place||'').trim().slice(0,80),style=travelFilters.style||'';
 // Indexed places have independent cursors. If a place index or style shard
 // failed, follow the live cursor (including retry at zero) until it ends
 // or a live failure sends the search back to the index below.
 if(place&&libraryTravel.key)return travelFromLibrary(generation);
 if(style&&!travelOffset&&!travelRetries){
  const cards=await fetchLibraryTravel(generation);
  if(cards||generation!==fillGeneration)return cards||[];
 }
 // A page of results can hold no guides about the place while later pages do,
 // so look a little further before leaving it to the next refill.
 for(let page=0;page<3&&!travelExhausted&&generation===fillGeneration;page++){
  const {data,invalid,fallback}=await travelPage(generation,lang,place,style,travelOffset);
  if(generation!==fillGeneration)return [];
  if(invalid){travelInvalid=true;travelExhausted=true;return [];}
  if(!data)return fallback&&place?travelFromLibrary(generation):[];
  if(data.ambiguous)return ambiguousTravel(data.ambiguous);
  // An incomplete page (some guides' text was late, or more guides need their
  // opening text than one answer may read: 8, worker/extracts.js) is asked for
  // again until complete; transient failures never skip the rest of a page.
  // Each refill has a small request ceiling, and the end card waits until then.
  if(data.retry!=null){travelRetries++;travelOffset=data.retry;}
  else{travelRetries=0;travelOffset=data.next??travelOffset;travelExhausted=data.next===null;}
  if(typeof data.suggestion==='string')travelSuggestion=data.suggestion;
  const seen=new Set([...feedSeen,...articles.map(a=>a.id),...queue.map(a=>a.id)]);
  const result=(data.articles||[]).filter(a=>!seen.has(a.id));
  if(result.length)return result;
  if(travelRetries)await new Promise(resolve=>setTimeout(resolve,800));
 }
 return [];
}
// Shared by the normal live search and the unindexed places of a mixed
// search. Only the former can fall back to the index, avoiding recursion.
async function travelPage(generation,lang,place,style,offset){
 if(Date.now()<workerCooldownUntil)return {fallback:true};
 // Count each live page, including lookahead through sparse results. Leave
 // the cursor intact for the next refill when this one has spent its budget.
 if(fillBudget){if(!fillBudget.remaining)return {};fillBudget.remaining--;}
 const params=new URLSearchParams({lang,place,style,offset:String(offset)});
 const controller=new AbortController();supplyControllers.add(controller);
 const timer=setTimeout(()=>controller.abort(),10000);
 try{
  const response=await fetch('/api/travel?'+params,{signal:controller.signal,cache:'no-store'});
  if(generation!==fillGeneration)return {};
  supplyUnreachable=false;
  if(response.status===400)return {invalid:true};
  if(!response.ok){
   if(response.status===429||response.status===503)await noteWorkerCooldown(response,generation,workerSourceKey('how',lang));
   return {fallback:response.status>=500||response.status===429};
  }
  return {data:await response.json()};
 }catch{
  // If the index also fails, boot can restore this exact travel filter.
  if(generation===fillGeneration)supplyUnreachable=true;
  return {fallback:true};
 }
 finally{clearTimeout(timer);supplyControllers.delete(controller);}
}
// When a travel filter runs out, the feed ends on a card that says so and
// offers the next step: the same place in any style, all destinations, or new
// filters. It never switches to unrelated guides on its own, and it never
// just stops without a word.
const TRAVEL_STYLE_LABELS={city:'Big cities',town:'Small towns',island:'Islands',beach:'Beaches',mountain:'Mountains',park:'National parks',hiking:'Hiking',diving:'Diving',heritage:'World Heritage'};
function showTravelEnd(){
 const feed=document.getElementById('feed');
 const found=!!feed.querySelector('.card[data-id]');
 let card=feed.querySelector('.travel-end');
 if(!card){card=document.createElement('div');card.className='card travel-end';feed.appendChild(card);}
 const place=travelFilters.place||'',style=travelFilters.style||'';
 card.innerHTML=`<div class="err"><div class="err-ico">${uiIcon("discovery")}</div><h2 class="err-ttl">${found?"No more matching guides":'No matching guides'}</h2><div class="err-msg">${found?"You've seen every guide that matches your travel filters.":'Nothing on Wikivoyage matches your travel filters.'}</div><p class="travel-end-filter"></p><div class="travel-end-actions"></div></div>`;
 if(travelInvalid){
  card.querySelector('.err-ttl').textContent='Change filters';
  card.querySelector('.err-msg').textContent=travelInvalid.name
   ? 'Several places share this name. Add a region in parentheses or enter the full guide title.'
   : 'Enter one to three places separated by commas.';
 }
 const filter=card.querySelector('.travel-end-filter');
 if(place){const name=document.createElement('span');name.className='travel-end-place';name.dir='auto';name.textContent=travelInvalid?.name||place;filter.append(name);}
 if(place&&style)filter.append(' · ');
 if(style){const label=document.createElement('span');label.textContent=TRAVEL_STYLE_LABELS[style]||style;filter.append(label);}
 const actions=card.querySelector('.travel-end-actions'),add=(label,run)=>{const b=document.createElement('button');b.type='button';b.className='err-btn';b.textContent=label;b.onclick=run;actions.append(b);};
 if(travelInvalid?.name){
  const names=travelPlaceNames(place);
  for(const title of travelInvalid.choices.slice(0,3)){
   if(typeof title!=='string')continue;
   const next=names.map(name=>travelFold(name)===travelFold(travelInvalid.name)?title:name).join(', ');
   if(next.length<=80&&travelPlaces(title).length===1&&travelPlaces(title)[0]===travelFold(title))
    add(title,()=>{setTravelFilters({place:next,style});resetFeed();});
  }
  add('Change filters',openTravelFilters);
  return;
 }
 if(!found&&travelSuggestion&&place)add('Search for “'+travelSuggestion+'”',()=>{setTravelFilters({place:travelSuggestion,style});resetFeed();});
 if(place&&style)add('Try any trip style',()=>continueTravel({place,style:''}));
 add('Explore all destinations',()=>continueTravel({place:'',style:''}));
 add('Change filters',openTravelFilters);
}
function setTravelFilters(filters){travelFilters=filters;lsSet('ws_travel_filters',travelFilters);syncTravel();}
// Keep going from where the reader is: the end card becomes a loading card,
// and new guides are added after it (cards already seen are skipped).
function continueTravel(filters){
 setTravelFilters(filters);travelOffset=0;travelExhausted=false;travelInvalid=false;libraryTravel.key='';travelSuggestion='';travelRetries=0;
 const card=document.querySelector('#feed .travel-end');
 if(!card||!document.querySelector('#feed .card[data-id]')){resetFeed();return;}
 travelContinuing=true;
 card.innerHTML=`<div class="spin-wrap"><div class="spin h"></div><div class="spin-lbl">Loading destinations…</div></div>`;
 fillQueue().then(ensureFeedAhead);
}
function openTravelFilters(){
 const desktop=document.getElementById('settingsBtn')?.offsetParent!==null;
 if(desktop)openSettings();else openBurger();
 setTimeout(()=>document.querySelector(`${desktop?'#settingsPanel':'.burger-inner'} .travel-filters input[name="place"]`)?.focus(),350);
}
// Rebuild the feed while the drawer still covers it, then close the drawer two
// frames later. Doing both in one frame cost the close animation its first
// frames and made the drawer jump shut.
function changeFeedThenClose(change){
 change();
 requestAnimationFrame(()=>requestAnimationFrame(()=>{closeAllPanels();closeBurger();}));
}
// The trip style is one quiet row in the travel filters; tapping it opens a
// sheet of every style, grouped, with its icon. Picking one closes the sheet;
// tapping the chosen style again goes back to any style. The choice applies
// with the rest of the filters (Explore destinations).
function showTripStyle(form){
 const style=form.elements.style.value,pick=form.querySelector('.travel-style-pick');
 pick.querySelector('.travel-style-name').textContent=TRAVEL_STYLE_LABELS[style]||'Any style';
 pick.querySelector('use').setAttribute('href','/images/ui-icons.svg?v=5#trip-'+(style||'any'));
}
function openTripStyles(form){
 const dlg=cloneUiTemplate('tripStyleTemplate'),current=form.elements.style.value;
 // Styles this edition's library has no guide for are left out.
 const lang=voyageLang(),manifest=libraryFor(lang).manifest,known=manifest?.tripStyles===TRIP_STYLES_VERSION;
 dlg.querySelectorAll('.trip-chip').forEach(chip=>{
  const style=chip.dataset.style;
  chip.setAttribute('aria-pressed',String(style===current));
  if(style&&known&&manifest.sets[`how-${lang}-${style}`]===0)chip.hidden=true;
  chip.onclick=()=>{form.elements.style.value=style===current?'':style;showTripStyle(form);dlg.close();};
 });
 dlg.querySelectorAll('.trip-group').forEach(group=>{group.hidden=![...group.querySelectorAll('.trip-chip')].some(chip=>!chip.hidden);});
 dlg.querySelector('.trip-sheet-close').onclick=()=>dlg.close();
 // A tap on the dimmed page around the sheet closes it too.
 dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close();});
 dlg.addEventListener('keydown',e=>e.stopPropagation());
 dlg.addEventListener('close',()=>{form.querySelector('.travel-style-pick').focus({preventScroll:true});setTimeout(()=>dlg.remove(),400);});
 document.body.append(dlg);dlg.showModal();
 dlg.querySelector('.trip-chip[aria-pressed="true"]')?.focus({preventScroll:true});
}
function validateTravelForm(input){
 if(validTravelPlace(input.value.trim()))return true;
 const message='Enter one to three places separated by commas.';
 input.setCustomValidity(window.WSI18n?.translate(message)||message);
 input.reportValidity();
 input.setCustomValidity('');
 return false;
}
function installTravelFilters(){
 document.querySelectorAll('.travel-filters').forEach(form=>{
 // The ⓘ button shows how place search works, including several places.
 const info=form.querySelector('.travel-info'),help=form.querySelector('.travel-help');
 info.onclick=()=>{help.hidden=!help.hidden;info.setAttribute('aria-expanded',String(!help.hidden));};
 form.querySelector('.travel-style-pick').onclick=()=>openTripStyles(form);
 form.onsubmit=e=>{e.preventDefault();if(!validateTravelForm(form.elements.place))return;travelFilters={place:form.elements.place.value.trim(),style:tripStyle(form.elements.style.value)};lsSet('ws_travel_filters',travelFilters);syncTravel();changeFeedThenClose(()=>{if(curMode!=='how')setMode('how');else resetFeed();});};
 form.querySelector('.travel-clear').onclick=()=>{const filtered=travelFilters.place||travelFilters.style;travelFilters={place:'',style:''};lsSet('ws_travel_filters',travelFilters);syncTravel();if(filtered&&curMode==='how')changeFeedThenClose(resetFeed);};
 });
 syncTravel();
}
function syncTravel(){document.querySelectorAll('.travel-filters').forEach(f=>{f.elements.place.value=travelFilters.place||'';f.elements.style.value=travelFilters.style||'';showTripStyle(f);});}
installTravelFilters();
// Import is a deliberate save action, never triggered just by opening a link.
// Persist both parts before showing success or closing the import dialog.
function saveImportedCollection(data) {
 refreshSavedState();
 let name=data.name;while(collections.some(c=>c.name.toLowerCase()===name.toLowerCase()))name+=' (copy)';
 const ids=[],nextLiked=new Map(liked),added=[];
 for(const a of data.items){
  const key=a.lang==='en'?a.id:a.lang+':'+a.id;ids.push(key);
  if(!isLocalSave(nextLiked.get(key))){
   const {lang,...item}=a,saved={...item,id:key,src:a.id[0]==='v'?'how':'wiki',img:a.img||'',url:`https://${lang}.${a.id[0]==='v'?'wikivoyage':'wikipedia'}.org/?curid=${a.id.slice(1)}`};
   nextLiked.set(key,saved);added.push(saved);
  }
 }
 if(!saveLiked(nextLiked))return collectionSaveFailed();
 const col={name,ids};
 const saved=saveCollections([...collections,col]);
 // Until we adopt nextLiked, saveLiked() can restore the previous snapshot.
 // If rollback also fails, reflect the articles that did reach storage.
 if(!saved&&saveLiked())return collectionSaveFailed();
 liked=nextLiked;
 if(saved){collections.push(col);activeCollection=collections.length-1;}
 added.forEach(a=>{clearRemoval(a.id);IDB.put(a);});
 updateBadge();syncSavedButtons();renderLikedList();
 if(!saved)return collectionSaveFailed();
 toast('Collection saved');return true;
}
const importCode=new URL(location.href).searchParams.get('importCollection');
if(importCode){
 (async()=>{try{
 if(importCode.length>12000)throw Error();
 const response=await fetch('/api/collection?c='+encodeURIComponent(importCode),{cache:'no-store'});
 if(!response.ok)throw Error();
 const data=await response.json();
 const dlg=cloneUiTemplate('collectionImportTemplate');
 const heading=dlg.querySelector('h2');heading.textContent='Save “'+data.name+'”?';
 const note=dlg.querySelector('.collection-import-note');note.textContent=data.items.length===1?'Add 1 article to a new collection on this device.':`Add ${data.items.length} articles to a new collection on this device.`;
 const save=dlg.querySelector('.feature-action'),cancel=dlg.querySelector('.source-close');
 save.onclick=()=>{if(saveImportedCollection(data))dlg.close();};
 cancel.onclick=()=>dlg.close();dlg.addEventListener('keydown',e=>e.stopPropagation());dlg.addEventListener('close',()=>setTimeout(()=>dlg.remove(),400));document.body.append(dlg);dlg.showModal();
 }catch{toast('Could not verify this collection. Please reopen the link to try again.');}})();
 const clean=new URL(location.href);clean.searchParams.delete('importCollection');window.history.replaceState(null,'',clean);
}
