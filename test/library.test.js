import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {spawnSync} from 'node:child_process';
import crypto from 'node:crypto';
import {readLocalFiles,trustedUploads,thumbURL,sqlRows,readTable,readPageProps,readLinkTargets,readCategoryLinks,readPages,topicCategories,cirrusReader,libraryCard,voyageCard,guideBanner,guidePhotoGaps,fillGuidePhoto,cardNeeds,cardSets,vitalLevels,buildLibrary,packSet,averageDailyViews,emptyProps,shorten,SETS,TOPICS,HELP,SHARD_SIZE,MINIMUM,MAX_FILES,MAX_BYTES,SLICE_CAP,BODY_CHARS,translateTitles,localRoots,placeIndex,placeHash,PLACE_CAP,PLACE_STYLE_CAP,voyageItems,GUIDE_RULES} from '../scripts/build-library.mjs';
import {LIMITS} from '../scripts/r2-guards.mjs';
import {roots} from '../worker/topics.js';
import {availableHelpTypes} from '../worker/needs.js';
import {TRAVEL_STYLES} from '../worker/travel.js';

const text='Lake Example is a freshwater lake in the north of the country, known for its clear water and its many islands. ';
const props=()=>emptyProps();
const table=(name,columns,rows)=>[`CREATE TABLE \`${name}\` (`,...columns.map(c=>`  \`${c}\` int(8) NOT NULL,`),'  PRIMARY KEY (`x`)',') ENGINE=InnoDB;',
 `INSERT INTO \`${name}\` VALUES `+rows.map(r=>'('+r.map(v=>v===null?'NULL':typeof v==='number'?v:`'${String(v).replace(/'/g,"\\'")}'`).join(',')+')').join(',')+';'];

test('thumbnail links follow the upload servers’ MD5 layout',()=>{
 const md5=crypto.createHash('md5').update('Lake_Example.jpg').digest('hex');
 assert.equal(thumbURL('Lake Example.jpg'),`https://upload.wikimedia.org/wikipedia/commons/thumb/${md5[0]}/${md5.slice(0,2)}/Lake_Example.jpg/960px-Lake_Example.jpg`);
 assert.match(thumbURL('Map.svg','wikipedia/en'),/^https:\/\/upload\.wikimedia\.org\/wikipedia\/en\/thumb\/.+\/960px-Map\.svg\.png$/);
 assert.match(thumbURL('Café (1).jpg'),/Caf%C3%A9_\(1\)\.jpg\/960px-Caf%C3%A9_\(1\)\.jpg$/);
 for(const bad of ['', null, 'Scan.pdf', 'Page.djvu', 'Clip.webm', 'a/b.jpg']) assert.equal(thumbURL(bad),'',String(bad));
});

test('SQL rows are read by column name, including escapes',async()=>{
 const line="INSERT INTO `page_props` VALUES (12,'page_image_free','Lake_Example.jpg',NULL),(12,'wikibase-shortdesc','Lake in the north, it\\'s \\\"clear\\\"',NULL),(14,'defaultsort','X, Y',0.5);";
 assert.deepEqual([...sqlRows(line)],[[12,'page_image_free','Lake_Example.jpg',null],[12,'wikibase-shortdesc','Lake in the north, it\'s "clear"',null],[14,'defaultsort','X, Y',0.5]]);
 const seen=[];
 const columns=await readTable(table('t',['b','a'],[[1,2]]),(row,c)=>seen.push(row[c.a]));
 assert.deepEqual(columns,{b:0,a:1});assert.deepEqual(seen,[2]);
 await assert.rejects(readTable(['INSERT INTO `t` VALUES (1);'],()=>{}),/no CREATE TABLE/);
 const rows=[];
 await readTable(['CREATE TABLE `t` (','  `a` int,','  `b` varbinary(9),',') ENGINE=InnoDB;','INSERT INTO `t` VALUES',"(1,'x;'),","(2,'it\\'s'),","(3,'z');",'UNLOCK TABLES;','INSERT INTO `t` VALUES (4,\'w\'),(5,\'v\');'],(row,c)=>rows.push([row[c.a],row[c.b]]));
 assert.deepEqual(rows,[[1,'x;'],[2,"it's"],[3,'z'],[4,'w'],[5,'v']],'one row per line after INSERT INTO … VALUES, as in newer dumps');
});

test('only the card-relevant page properties are kept',async()=>{
 const p=await readPageProps(table('page_props',['pp_page','pp_propname','pp_value','pp_sortkey'],[[1,'page_image_free','A.jpg',null],[1,'page_image','A.jpg',null],[2,'page_image','Logo.png',null],[3,'disambiguation','',null],[1,'wikibase-shortdesc','Lake',null],[1,'wikibase_item','Q1',null]]));
 assert.equal(p.free.get(1),'A.jpg');assert.equal(p.any.get(2),'Logo.png');assert.equal(p.desc.get(1),'Lake');assert.ok(p.disambiguation.has(3));
 assert.equal(p.desc.size+p.free.size+p.any.size+p.disambiguation.size,5,'wikibase_item and other properties are dropped');
});

test('the category tree and photo requests are read on both categorylinks schemas',async()=>{
 const pages=table('page',['page_id','page_namespace','page_title'],[[100,14,'Lakes_of_Lithuania'],[101,14,'Lakes'],[200,1,'Lake_Example'],[300,0,'Lake_Example'],[400,6,'Local_File.jpg']]);
 const old=await readCategoryLinks(table('categorylinks',['cl_from','cl_to','cl_type'],[[100,'Lakes','subcat'],[101,'Landforms','subcat'],[200,'Wikipedia_requested_photographs','page'],[300,'Lakes','page']]));
 const targets=await readLinkTargets(table('linktarget',['lt_id','lt_namespace','lt_title'],[[1,14,'Lakes'],[2,14,'Landforms'],[3,14,'Wikipedia_requested_photographs'],[4,10,'Infobox']]));
 assert.equal(targets.size,3,'only category targets are kept');
 const fresh=await readCategoryLinks(table('categorylinks',['cl_from','cl_type','cl_target_id'],[[100,'subcat',1],[101,'subcat',2],[200,'page',3],[300,'page',1]]),targets);
 for(const links of [old,fresh]){
  const {children,photoTitles,localFiles}=await readPages(pages,links);
  assert.deepEqual([...localFiles],['Local_File.jpg']);
  assert.deepEqual(children.get('Lakes'),['Lakes of Lithuania']);assert.deepEqual(children.get('Landforms'),['Lakes']);
  assert.deepEqual([...photoTitles],['Lake Example']);
 }
 await assert.rejects(readCategoryLinks(table('categorylinks',['cl_from','cl_type','cl_target_id'],[[1,'page',1]])),/--linktarget/);
 const emptied=await readCategoryLinks(table('categorylinks',['cl_from','cl_to','cl_type','cl_target_id'],[[100,'','subcat',1],[101,'','subcat',2],[200,'','page',3]]),targets);
 assert.deepEqual(emptied.edges,[100,'Lakes',101,'Landforms'],'an emptied cl_to next to cl_target_id reads the targets');assert.deepEqual([...emptied.photoTalk],[200]);
});

test('shared categories keep every parent and edge order while missing pages are skipped',async()=>{
 const pages=table('page',['page_id','page_namespace','page_title'],[
  [10,14,'ערים_בישראל'],[11,14,'São__Paulo'],[12,14,'Unused'],[13,0,'Article'],[14,1,'Talk_page'],[15,6,'Local_File.jpg'],
 ]);
 const edges=[11,'Cities_by_country',99,'Missing',10,'Cities_by_country',13,'Articles',
  10,'World_regions',14,'Talk',15,'Files',11,'Cities by country'];
 const {children,photoTitles,localFiles}=await readPages(pages,{edges,photoTalk:new Set([14])});
 assert.deepEqual([...children],[
  ['Cities by country',['São  Paulo','ערים בישראל','São  Paulo']],
  ['World regions',['ערים בישראל']],
 ]);
 assert.deepEqual([...photoTitles],['Talk page']);
 assert.deepEqual([...localFiles],['Local_File.jpg']);
 assert.deepEqual(topicCategories(children,{geo:['Cities by country'],history:['World regions']}).get('ערים בישראל'),[['geo',1],['history',1]]);
});

test('topics reach categories up to three levels below their roots, at the shortest distance',()=>{
 const children=new Map([['Islands',['Islands by country']],['Islands by country',['Islands of Greece','Islands']],['Islands of Greece',['Cyclades']],['Cyclades',['Too deep']]]);
 const reach=topicCategories(children,{geo:['Islands'],history:['Cyclades']});
 assert.deepEqual(reach.get('Islands'),[['geo',0]]);assert.deepEqual(reach.get('Cyclades'),[['geo',3],['history',0]]);
 assert.deepEqual(reach.get('Too deep'),[['history',1]],'four levels below a root is out of reach');
});

test('the bulk dump pairs each document with the page ID on its action line',()=>{
 const read=cirrusReader();
 assert.equal(read('{"index":{"_type":"_doc","_id":"42"}}'),null);
 assert.deepEqual(read('{"title":"X","namespace":0}'),{pageid:42,doc:{title:'X',namespace:0}});
 assert.equal(read('{"title":"Y","namespace":0,"page_id":7}').pageid,7,'a page_id field wins');
 assert.equal(read(''),null);
});

test('cards keep the Worker’s answer shape and refuse disambiguation, lists and other namespaces',()=>{
 const p=props();p.free.set(5,'Lake Example.jpg');p.desc.set(5,'Lake in the north');p.any.set(6,'Poster.jpg');
 const card=libraryCard(5,{namespace:0,title:'Lake Example',opening_text:text.repeat(20)},p);
 assert.deepEqual(Object.keys(card).sort(),['body','desc','id','img','src','title','url']);
 assert.equal(card.id,'w5');assert.equal(card.url,'https://en.wikipedia.org/wiki/Lake_Example');assert.match(card.img,/\/wikipedia\/commons\/thumb\/.+\/960px-/);
 assert.ok(card.body.length<=BODY_CHARS+1&&card.body.length>600,'introductions keep the live feed’s length');
 assert.match(libraryCard(6,{namespace:0,title:'Film',opening_text:text},p).img,/\/wikipedia\/en\/thumb\//,'non-free lead images are local to English Wikipedia');
 p.local=new Set(['Lake_Example.jpg']);
 assert.match(libraryCard(5,{namespace:0,title:'Lake Example',opening_text:text},p).img,/\/wikipedia\/en\/thumb\//,'a free image uploaded to English Wikipedia itself is local');
 assert.match(libraryCard(6,{namespace:0,title:'Film',opening_text:text},p).img,/\/wikipedia\/commons\/thumb\//,'with the file pages known, any other image is on Commons');
 assert.equal(libraryCard(7,{namespace:0,title:'No image',opening_text:text},p).img,'','an image is optional on the card itself');
 p.disambiguation.add(8);
 assert.equal(libraryCard(8,{namespace:0,title:'Mercury',opening_text:text},p),null);
 assert.equal(libraryCard(9,{namespace:4,title:'Wikipedia:About',opening_text:text},p),null);
 assert.equal(libraryCard(9,{namespace:0,title:'List of lakes',opening_text:text},p),null);
 assert.equal(libraryCard(9,{namespace:0,title:'Short',opening_text:'Too short.'},p),null);
 assert.equal(shorten('Short.'),'Short.');assert.ok(shorten('One sentence here. '.repeat(100)).endsWith('.'));
});

test('maintenance needs come from hidden categories and talk-page photo requests, in the live order',()=>{
 const doc={title:'Lake Example',category:['Lakes','All articles with unsourced statements','All stub articles','All articles lacking sources']};
 assert.deepEqual(cardNeeds(doc),['sources','unsourced','stub']);
 assert.deepEqual(cardNeeds(doc,new Set(['Lake Example'])),['sources','unsourced','images','stub']);
 assert.deepEqual(cardNeeds({title:'X'}),[]);
});

test('each page joins the depth, topic and Help sets the live feeds would draw it into',()=>{
 const levels=vitalLevels(['Water'],['Water','Lake']),reach=topicCategories(new Map([['Rivers',['Rivers of Europe']]]),{geo:['Rivers']});
 const card={id:'w1',src:'wiki',title:'Water',body:text,img:'https://upload.wikimedia.org/x/960px-a.jpg',url:'https://en.wikipedia.org/wiki/Water'};
 const sets=(doc,views,c=card)=>cardSets(doc,c,views,{levels,reach}).map(([set])=>set);
 assert.deepEqual(sets({title:'Water'},500),['wiki-en-1','wiki-en-3'],'Level 3 wins over Level 4');
 assert.deepEqual(sets({title:'Lakes',redirect:[{namespace:0,title:'Lake'}]},null),['wiki-en-2'],'vital titles match through redirects');
 assert.deepEqual(sets({title:'Pond'},null),[],'unknown readership joins no readership-based set');
 assert.deepEqual(sets({title:'Danube',category:['Rivers of Europe']},40),['wiki-en-3','topic-en-geo-3','topic-en-geo-4'],'topics use their own readership bands');
 assert.deepEqual(sets({title:'Danube',category:['Rivers']},2),['wiki-en-4','wiki-en-5','topic-en-geo-5']);
 assert.deepEqual(sets({title:'Brook',category:['Rivers of Europe']},2),['wiki-en-4','wiki-en-5','topic-en-geo-5'],'one level down is within reach of every depth');
 assert.deepEqual(sets({title:'Danube',category:['Rivers of Europe']},40,{...card,img:''}),['topic-en-geo-3','topic-en-geo-4'],'topic cards do not need an image; depth cards do');
 const help=cardSets({title:'Stub',category:['All stub articles','All articles needing additional references']},{...card,img:''},3,{levels,reach});
 assert.deepEqual(help.map(([set])=>set),['help-en-sources-5','help-en-detail-5']);
 assert.deepEqual(help[0][1].needs,['citations','stub']);assert.equal(help[0][1].topic,undefined);
 const tagged=cardSets({title:'Danube',category:['Rivers of Europe','All stub articles']},card,40,{levels,reach});
 assert.deepEqual(tagged.find(([s])=>s==='wiki-en-3')[1].needs,['stub'],'ordinary cards carry their maintenance tag');
 assert.equal(tagged.find(([s])=>s==='topic-en-geo-3')[1].topic,'geo');
 const combo=tagged.find(([s])=>s==='topic-en-geo-help-detail-3');
 assert.ok(combo,'a tagged topic card joins its topic and Help type set');assert.equal(combo[1].topic,'geo');assert.deepEqual(combo[1].needs,['stub']);
 assert.ok(!tagged.some(([s])=>s==='topic-en-geo-help-sources-3'),'only the Help types it needs');
});

test('a guide banner comes from its pagebanner template, never a default or continent one',()=>{
 assert.equal(guideBanner('{{pagebanner|Vilnius Old Town banner.jpg|caption=Old Town}}\nText'),'Vilnius Old Town banner.jpg');
 assert.equal(guideBanner('{{ Pagebanner | File:Kyoto banner.JPG }}'),'Kyoto banner.JPG');
 assert.equal(guideBanner('{{pagebanner|Pagebanner default.jpg}}'),'');
 assert.equal(guideBanner('{{pagebanner|Europe banner Alps.jpg}}'),'');
 assert.equal(guideBanner('{{pagebanner|caption=Only named}}'),'');
 assert.equal(guideBanner('{{pagebanner}}'),'');assert.equal(guideBanner(undefined),'');
});

test('guides without a lead photo take their banner, else the Wikipedia photo of the same place',async()=>{
 const guide=text.slice(0,60),doc=(title,extra)=>({namespace:0,title,opening_text:guide,...extra});
 const docs={1:doc('Harbour',{source_text:'{{pagebanner|Harbour banner.jpg}}\n'+guide,wikibase_item:'Q1'}),2:doc('Hill town',{wikibase_item:'Q2'}),3:doc('Lake',{wikibase_item:'Q3'}),4:doc('Old Town',{wikibase_item:'Q4'})};
 const p=props();p.free.set(4,'Old Town square.jpg');
 const voyage={props:p,lines:Object.entries(docs).flatMap(([id,d])=>[JSON.stringify({index:{_id:id}}),JSON.stringify(d)])};
 const gaps=await guidePhotoGaps(voyage);
 assert.deepEqual([...gaps.keys()].sort(),['Q2','Q3'],'only guides with no lead photo and no banner wait for Wikipedia');
 gaps.set('Q2','Hill town view.jpg');
 const fill=id=>{const card=voyageCard(Number(id),docs[id],p);return [fillGuidePhoto(card,docs[id],gaps),card.img];};
 const [how1,img1]=fill(1);assert.equal(how1,'banner');assert.match(img1,/wikipedia\/commons\/.*Harbour_banner\.jpg/);
 const [how2,img2]=fill(2);assert.equal(how2,'wikipedia');assert.match(img2,/wikipedia\/commons\/.*Hill_town_view\.jpg/);
 assert.deepEqual(fill(3),[false,''],'no match leaves the guide without a photo');
 const [how4,img4]=fill(4);assert.equal(how4,false);assert.match(img4,/Old_Town_square\.jpg/,'a lead photo is kept as it is');
});

test('travel guides skip phrasebooks and travel topics and need no image',()=>{
 const p=props(),guide=text.slice(0,60);
 const card=voyageCard(3,{namespace:0,title:'Vilnius',opening_text:guide},p);
 assert.equal(card.id,'v3');assert.equal(card.src,'how');assert.equal(card.url,'https://en.wikivoyage.org/wiki/Vilnius');assert.equal(card.img,'');
 assert.equal(voyageCard(4,{namespace:0,title:'Lithuanian phrasebook',opening_text:guide},p),null);
 assert.equal(voyageCard(4,{namespace:0,title:'Kalba',category:['Phrasebooks'],opening_text:guide},p),null);
 assert.equal(voyageCard(4,{namespace:0,title:'Travel topics',opening_text:guide},p),null);
 assert.equal(voyageCard(4,{namespace:0,title:'Культурное наследие России/Чувашия/Чебоксары',opening_text:guide},p),null,'a table of monuments is no guide');
 assert.equal(voyageCard(4,{namespace:0,title:'Burgos',opening_text:guide,source_text:'{{pagebanner}}\n{{wikificar|ciudad}}\n\n== Llegar =='},p),null,'a page with only a notice above its first heading is no guide');
 p.free.set(5,'Old Town.jpg');assert.match(voyageCard(5,{namespace:0,title:'Old Town',opening_text:guide},p).img,/wikipedia\/commons/);
});

test('a card opens with the article itself, and a short introduction is kept only where the dump’s own was long enough',()=>{
 const p=props(),notice='Cet article est une ébauche concernant un lac. Vous pouvez partager vos connaissances. ';
 const card=(title,opening_text,source_text,make=libraryCard)=>make(9,{namespace:0,title,opening_text,source_text},p);
 assert.equal(card('Lake Example',notice+text,`{{Ébauche|lac}}\n'''Lake Example''' ${text.slice(13)}`).body,text.trim());
 assert.equal(card('Lake Example',notice+'Lake Example est un lac.',"{{Ébauche|lac}}\n'''Lake Example''' est un [[lac]]."),null,'the notice no longer makes up the length');
 const star='浜辺美波（はまべ みなみ、2000年8月29日 - ）は、日本の女優。石川県出身。東宝芸能所属。';
 assert.equal(card('浜辺美波','この記事は存命人物の記事です。検証可能性を満たすために出典の追加をお願いしています。'.repeat(2)+star,"{{存命人物}}\n'''浜辺美波'''（はまべ みなみ、[[2000年]][[8月29日]] - ）は、日本の[[女優]]。[[石川県]]出身。[[東宝芸能]]所属。").body,star,'Japanese says as much in half the characters');
 assert.equal(card('浜辺美波',star,`'''${star}'''`),null,'an article that was too short stays out');
 assert.equal(card('Oslo','Disambiguazione – Per toponimi di identico nome, vedi Oslo (disambigua). Oslo è la capitale della Norvegia.',"{{Avviso|Per toponimi di identico nome, vedi [[Oslo (disambigua)]].}}\n'''Oslo''' è la capitale della [[Norvegia]].",voyageCard).body,'Oslo è la capitale della Norvegia.');
});

test('the set list covers every feed the site offers',()=>{
 assert.deepEqual(TOPICS,Object.keys(roots));assert.deepEqual(HELP,availableHelpTypes('en'));
 assert.equal(SETS.length,5+TOPICS.length*5+HELP.length*5+TOPICS.length*HELP.length*5+1+TRAVEL_STYLES.length);
 assert.equal(new Set(SETS).size,SETS.length);
});

test('a full build shuffles every card into exactly one shard per set and writes the manifest last',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'library-')),out=path.join(dir,'out'),tmp=path.join(dir,'tmp');fs.mkdirSync(out);fs.mkdirSync(tmp);
 const p=props(),lines=[],count=1250,views={3:500,4:5,5:1};
 for(let i=1;i<=count;i++){
  p.free.set(i,`Photo ${i}.jpg`);
  const depth=3+i%3,title=i<=600?`Vital ${i}`:`Article ${i}`;
  lines.push(JSON.stringify({index:{_id:String(i)}}),JSON.stringify({namespace:0,title,opening_text:text,popularity_score:views[depth]/1e6,category:['Islands',...(i%5?[]:['All stub articles'])],...(i===7?{wikibase_item:'Q7'}:{})}));
 }
 lines.push(JSON.stringify({index:{_id:'99999'}}),JSON.stringify({namespace:0,title:'Unknown',opening_text:text}));p.free.set(99999,'U.jpg');
 // Town 0 has its own banner, Town 1 shares a Wikidata item with Wikipedia's article 7,
 // Town 2 has only a default banner and no match, so it stays without a photo.
 const guideExtras={0:{source_text:'{{pagebanner|Town 0 banner.jpg|caption=Harbour}}\n'+text,wikibase_item:'Q99'},1:{wikibase_item:'Q7'},2:{source_text:'{{pagebanner|Pagebanner default.jpg}}\n'+text,wikibase_item:'Q404'}};
 const voyage={props:props(),lines:Array.from({length:150},(_,i)=>[JSON.stringify({index:{_id:String(i+1)}}),JSON.stringify({namespace:0,title:'Town '+i,opening_text:text,...guideExtras[i],...(i===3?{wikibase_item:'Q3'}:{})})]).flat(),facts:new Map([['Q3',{kinds:['island']}]])};
 const level3=Array.from({length:550},(_,i)=>`Vital ${i+1}`),level4=Array.from({length:600},(_,i)=>`Vital ${i+1}`);
 const minimum={...MINIMUM};for(const set of Object.keys(MINIMUM))MINIMUM[set]=1;
 try{
  const result=await buildLibrary({lines,props:p,dailyTotal:1e6,levels:vitalLevels(level3,level4),reach:topicCategories(new Map(),{geo:['Islands']}),voyage,outDir:out,tmpDir:tmp,build:'20261025'});
  assert.equal(result.pages,count+1);assert.equal(result.unknown,1);assert.equal(result.guides,150);
  assert.equal(result.guideBanners,1);assert.equal(result.guideWikipedia,1);assert.equal(result.guidesWithout,148);
  const manifest=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(out,'current.json'))));
  assert.equal(manifest.v,1);assert.equal(manifest.base,'20261025/');assert.equal(manifest.shardSize,SHARD_SIZE);assert.deepEqual(Object.keys(manifest.sets),SETS);
  const seen=Object.fromEntries(SETS.map(s=>[s,new Set()]));
  for(const set of SETS){
   const folder=path.join(out,'20261025',set),files=fs.existsSync(folder)?fs.readdirSync(folder):[];
   assert.deepEqual(files.sort(),Array.from({length:manifest.sets[set]},(_,i)=>i+'.json').sort(),set);
   for(const name of files){
    const cards=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(folder,name))));
    assert.ok(cards.length===SHARD_SIZE||files.length===1);
    for(const c of cards){assert.ok(!seen[set].has(c.id),'no card repeats within a set');seen[set].add(c.id);if(set.startsWith('topic-'))assert.equal(c.topic,'geo');if(set.startsWith('help-'))assert.ok(c.needs.length);}
   }
  }
  // One shard holds a sample of the 150 guides, so check whichever filled guides it kept.
  const guides=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(out,'20261025','how-en','0.json'))));
  for(const c of guides){
   if(c.title==='Town 0')assert.match(c.img,/wikipedia\/commons\/.*Town_0_banner\.jpg/,'a guide takes its own banner');
   if(c.title==='Town 1')assert.match(c.img,/wikipedia\/commons\/.*Photo_7\.jpg/,'or the Wikipedia photo of the same place');
   if(c.title==='Town 2')assert.equal(c.img,'','default banners never count');
  }
  assert.equal(manifest.sets['wiki-en-1'],5,'550 Level 3 cards make five full shards');
  assert.ok(!seen['wiki-en-2'].has('w1'),'Level 3 articles are Popular, not Known');
  assert.ok(manifest.sets['topic-en-geo-1']>0&&manifest.sets['help-en-detail-4']>0,'topic and Help sets are built');assert.equal(manifest.sets['how-en'],1);
  assert.equal(manifest.tripStyles,2);assert.equal(manifest.guideRules,GUIDE_RULES);assert.equal(manifest.sets['how-en-island'],1);assert.equal(manifest.sets['how-en-city'],0);
  assert.deepEqual(JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(out,'20261025','how-en-island','0.json')))).map(c=>[c.title,c.styles]),[['Town 3',['island']]],'a style set holds only its own guides');
  const order=[...seen['wiki-en-3']].map(id=>Number(id.slice(1)));
  assert.ok(order.some((id,i)=>i&&id<order[i-1]),'cards are shuffled, not in dump order');
 }finally{Object.assign(MINIMUM,minimum);fs.rmSync(dir,{recursive:true,force:true});}
});

test('a shard cannot be empty or mix Wikipedia and Wikivoyage editions', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-edition-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const out = path.join(dir, 'out');
  const wiki = {src: 'wiki', url: 'https://en.wikipedia.org/wiki/Island'};
  const guide = {src: 'how', url: 'https://en.wikivoyage.org/wiki/Island'};
  const pack = (set, cards) => {
    fs.mkdirSync(path.join(dir, set), {recursive: true});
    fs.writeFileSync(path.join(dir, set, '0.ndjson.gz'), zlib.gzipSync(cards.map(c => JSON.stringify(c)).join('\n')));
    return packSet(dir, set, out);
  };
  await assert.rejects(pack('wiki-en-3', [wiki, {...wiki, url: 'https://it.wikipedia.org/wiki/Isola'}]), /wrong-edition/);
  await assert.rejects(pack('how-en-city', [guide, wiki]), /wrong-edition/);
  await assert.rejects(pack('topic-en-geo-3', [guide]), /wrong-edition/);
  assert.equal(fs.existsSync(out), false);
  assert.equal((await pack('how-en-beach', [])).count, 0, 'an unused set needs no shard');
  assert.equal((await pack('how-en', [guide])).cards, 1);
  assert.equal((await pack('wiki-en-3', [wiki])).cards, 1);
});

test('a thin build fails before anything is written for upload',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'library-'));
 try{
  await assert.rejects(buildLibrary({lines:[],props:props(),dailyTotal:1e6,levels:new Map(),outDir:dir,tmpDir:dir,build:'20261025'}),/Too few cards/);
  assert.equal(fs.existsSync(path.join(dir,'current.json')),false);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('upload guards leave room for five weekly builds and the weekly swap',()=>{
 assert.ok(MAX_FILES*5<LIMITS.r2ClassAPerMonth/2,'five builds take at most half of R2\'s included writes a month; the workflow\'s write limit guards the total');
 assert.ok(MAX_BYTES*2<LIMITS.r2Bytes,'old and new builds overlap during the swap');
 assert.ok(SLICE_CAP>=SHARD_SIZE*100,'topic and Help slices stay large pools');
});

test('daily views average the last week of English Wikipedia totals',async()=>{
 let asked;
 const avg=await averageDailyViews(async url=>{asked=url;return {items:[3,4,4,4,4,4,5].map(n=>({views:n*1e6}))};},Date.UTC(2026,9,28));
 assert.equal(avg,4e6);assert.match(asked,/aggregate\/en\.wikipedia\/all-access\/user\/daily\/2026102000\/2026102600$/);
 assert.equal(await averageDailyViews(async()=>null),null);
});

test('a one-day spike in total views does not inflate the daily average',async()=>{
 // Dutch Wikipedia, 2026-11-22 to 2026-11-28: one day of automated traffic.
 const week=[2883151,2521166,2350367,16156291,2399582,2473325,2760686];
 const avg=await averageDailyViews(async()=>({items:week.map(views=>({views}))}),Date.UTC(2026,10,30),'nl');
 assert.equal(Math.round(avg),Math.round((week.reduce((a,b)=>a+b,0)-16156291)/6));
 // A week with a busy weekend keeps every day.
 const busy=[2988295,2626136,2519834,2564352,2514283,2573904,3648749];
 assert.equal(await averageDailyViews(async()=>({items:busy.map(views=>({views}))}),Date.UTC(2026,10,30),'nl'),busy.reduce((a,b)=>a+b,0)/7);
});

test('the image table names real local uploads, not File: pages that describe Commons files',async()=>{
 const names=await readLocalFiles(table('image',['img_name','img_size'],[['Film_poster.jpg',100],['Local_photo.png',200]]));
 assert.deepEqual([...names].sort(),['Film_poster.jpg','Local_photo.png']);
 const p=props();p.free.set(5,'Panther_chameleon.jpg');p.local=names;
 assert.match(libraryCard(5,{namespace:0,title:'Panther chameleon',opening_text:text},p).img,/\/wikipedia\/commons\/thumb\//,'a free image with only a local description page stays on Commons');
});
test('the image table is trusted at any size once its names have File: pages here',()=>{
 const pages=new Set(['Film_poster.jpg','Local_photo.png','Featured_Commons_picture.jpg']),few=new Set(['Film_poster.jpg','Local_photo.png']);
 assert.equal(trustedUploads(few,pages),few,'a wiki with few uploads of its own');
 assert.equal(trustedUploads(new Set(),new Set(['Commons_notes.jpg'])).size,0,'a wiki that uploads nothing');
 assert.equal(trustedUploads(new Set(),new Set(Array.from({length:5000},(_,i)=>`File_${i}.jpg`))),null,'an empty table beside thousands of File: pages is misread');
 assert.equal(trustedUploads(new Set(['12345','67890']),pages),null,'names without File: pages are misread');
 assert.equal(trustedUploads(null,pages),null,'no table');
});

test('English titles follow interlanguage links, through renames and redirects', async () => {
  const urls = [];
  const fetchJSON = async url => {
    urls.push(url);
    return {query: {normalized: [{from: 'lake example', to: 'Lake example'}], redirects: [{from: 'Lake example', to: 'Lake Example'}],
      pages: [{title: 'Lake Example', langlinks: [{lang: 'de', title: 'Beispielsee'}]}, {title: 'Unlinked'}]}};
  };
  const found = await translateTitles(['lake example', 'Unlinked'], 'de', fetchJSON);
  assert.deepEqual([...found], [['lake example', 'Beispielsee']]);
  assert.match(urls[0], /lllang=de/);
  assert.equal(await translateTitles(['X'], 'de', async () => null), null, 'a failed lookup is not an empty answer');
});

test('topic roots become the linked local categories', async () => {
  assert.equal(await localRoots('en'), roots);
  const fetchJSON = async url => {
    const titles = new URLSearchParams(url.split('?')[1]).get('titles').split('|');
    return {query: {pages: titles.map((title, i) => ({title, ...(i % 2 ? {} : {langlinks: [{title: 'Kategorie:' + title.slice(9) + ' (de)'}]})}))}};
  };
  const local = await localRoots('de', fetchJSON);
  assert.deepEqual(Object.keys(local), Object.keys(roots));
  for (const list of Object.values(local)) for (const root of list) assert.match(root, /^[^:]+ \(de\)$/, 'namespace dropped');
});

test('shared topic roots reach populated categories and their local equivalents',async()=>{
 const examples=[['architecture','Sacral architecture','Sakralarchitektur'],['arts','Film','Film'],['music','Musical notation','Notenschrift']];
 const children=new Map(examples.map(([,title])=>[title,[title+' by country']]));
 const reach=topicCategories(children);
 const links=new Map(examples.map(([,title,linked])=>['Category:'+title,'Kategorie:'+linked]));
 const local=await localRoots('de',async url=>{
  const titles=new URL(url).searchParams.get('titles').split('|');
  return {query:{pages:titles.filter(t=>links.has(t)).map(title=>({title,langlinks:[{title:links.get(title)}]}))}};
 });
 for(const [topic,title,linked] of examples){
  assert.deepEqual(reach.get(title+' by country'),[[topic,1]]);
  assert.ok(local[topic].includes(linked));
 }
});

test('the place index files each guide under every place above it', () => {
  const card = (id, title) => ({id: 'v' + id, src: 'how', title, body: 'x'});
  const titles = new Map([[1, 'Japan'], [2, 'Kansai'], [3, 'Kyoto'], [4, 'Georgia (country)'], [5, 'Tbilisi']]);
  const parents = new Map([[2, 1], [3, 2], [5, 4]]);
  const cards = new Map([[2, card(2, 'Kansai')], [3, card(3, 'Kyoto')], [5, card(5, 'Tbilisi')]]);
  const {files, places, keys} = placeIndex({titles, parents, cards}, () => 0);
  const all = Object.assign({}, ...files), find = key => files[placeHash(key, files.length)][key];
  assert.deepEqual(find('japan').cards.map(c => c.title).sort(), ['Kansai', 'Kyoto'], 'a region page without its own card still lists its guides');
  assert.equal(find('kansai').cards[0].title, 'Kansai', 'the place itself comes first');
  assert.deepEqual(find('georgia').cards.map(c => c.title), ['Tbilisi'], 'the name without its qualifier');
  assert.equal(find('georgia (country)').title, 'Georgia (country)');
  assert.equal(places, 5);assert.equal(keys, Object.keys(all).length);
  const many = new Map(Array.from({length: PLACE_CAP + 50}, (_, i) => [100 + i, card(100 + i, 'Town ' + i)]));
  const big = placeIndex({titles: new Map([[1, 'Japan'], ...[...many.keys()].map(id => [id, 'Town ' + id])]), parents: new Map([...many.keys()].map(id => [id, 1])), cards: many});
  assert.equal(big.files[placeHash('japan', big.files.length)].japan.cards.length, PLACE_CAP);
});

test('each place keeps a share of every trip style inside it', () => {
  const titles = new Map([[1, 'Japan']]), parents = new Map(), cards = new Map();
  for (let i = 0; i < PLACE_CAP * 2; i++) { const id = 100 + i; titles.set(id, 'Town ' + i); parents.set(id, 1); cards.set(id, {id: 'v' + id, src: 'how', title: 'Town ' + i, body: 'x', ...(i % 20 === 0 ? {styles: ['island']} : {})}); }
  const index = placeIndex({titles, parents, cards}, Math.random);
  const japan = index.files[placeHash('japan', index.files.length)].japan.cards;
  assert.equal(japan.filter(card => card.styles?.includes('island')).length, Math.min(PLACE_STYLE_CAP, PLACE_CAP * 2 / 20), 'rare styles are topped up past the random sample');
  assert.ok(japan.length > PLACE_CAP && japan.length <= PLACE_CAP + PLACE_STYLE_CAP);
});

test('every guide item is collected for its Wikidata facts', async () => {
  const lines = ['{"index":{"_id":1}}', '{"title":"A","namespace":0,"wikibase_item":"Q1"}', '{"index":{"_id":2}}', '{"title":"B","namespace":0}', '{"index":{"_id":3}}', '{"title":"C","namespace":0,"wikibase_item":"Q1"}'];
  assert.deepEqual(await voyageItems({lines}), ['Q1']);
});

test('Wikivoyage breadcrumbs are read from page properties', async () => {
  const props = await readPageProps(table('page_props', ['pp_page', 'pp_propname', 'pp_value', 'pp_sortkey'], [[5, 'geocrumb-is-in', '4', null], [6, 'geocrumb-is-in', '', null]]));
  assert.deepEqual([...props.parent], [[5, 4]]);
});

test('a scheduled library run uploads; only a manual dry run skips the upload', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/card-library.yml', import.meta.url), 'utf8');
  const upload = workflow.match(/- name: Upload, then switch the site to the new build\n(?:\s*(?:#.*|id: .*)\n)*\s*if: (.+)\n/);
  assert.ok(upload, 'upload step has a condition');
  // A schedule has no inputs, and GitHub treats null != false as false.
  assert.doesNotMatch(upload[1], /inputs\.upload\s*!=\s*false/);
  assert.match(upload[1], /github\.event_name != 'workflow_dispatch' \|\| inputs\.upload/);
});

test('a scheduled build that is not uploaded fails, and uploads are read back from the site', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/card-library.yml', import.meta.url), 'utf8');
  assert.match(workflow, /- name: Upload, then switch the site to the new build\n\s+id: upload\n/);
  const check = workflow.match(/- name: Check the site serves the new build\n(?:\s*#.*\n)*\s*if: (.+)\n\s*run: \|\n([\s\S]*?)(?=\n {6}- |\n\S|$)/);
  assert.ok(check, 'the check step follows the upload');
  assert.match(check[1], /github\.event_name == 'schedule' \|\| steps\.upload\.outcome == 'success'/);
  assert.match(check[1], /steps\.live\.outputs\.skip != 'true'/);
  assert.match(check[2], /steps\.upload\.outcome \}\}" != "success"[\s\S]*exit 1/);
  assert.match(check[2], /cards\.wikiscroll\.com\/v1\/\$LANG_CODE\/current\.json/);
});

test('a dump is used only once Wikimedia marks it complete', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/card-library.yml', import.meta.url), 'utf8');
  const find = workflow.match(/- name: Find the newest complete dump\n[\s\S]*?(?=\n {6}- name:)/)[0];
  // The marker is checked before the folder's files are accepted.
  assert.ok(find.indexOf(`grep -q 'href="_SUCCESS"'`) > 0 && find.indexOf(`grep -q 'href="_SUCCESS"'`) < find.indexOf('date=$date'));
  assert.match(find, /not marked complete\."; continue; fi/);
  const travel = workflow.match(/- name: Download page tables and Wikivoyage\n[\s\S]*?(?=\n {6}- name:)/)[0];
  assert.match(travel, /\[ -n "\$voyage" \] && ! grep -q 'href="_SUCCESS"' <<< "\$listing"; then .*exit 1; fi/);
});

test('an absent Wikivoyage dump cannot erase a live guide set, even across rule changes', async () => {
  const {shrunk} = await import('../scripts/library-size.mjs');
  const wiki = {'wiki-en-3': 12000};
  for (const size of [1, 230]) {
    const live = {guideRules: 2, sets: {...wiki, 'how-en': size}};
    for (const next of [{sets: wiki}, {sets: {...wiki, 'how-en': 0}}, {guideRules: 3, sets: wiki}]) {
      assert.match(shrunk(live, next)[0], /^how-en has 0% /);
    }
    assert.deepEqual(shrunk(live, {guideRules: 3, sets: {...wiki, 'how-en': 1}}), []);
  }
  assert.deepEqual(shrunk({sets: {...wiki, 'how-en': 0}}, {sets: wiki}), []);
});

test('a build much smaller than the live library is not published', async () => {
  const {shrunk, readManifest} = await import('../scripts/library-size.mjs');
  const live = {sets: {'wiki-en-3': 12085, 'wiki-en-4': 22438, 'wiki-en-1': 8, 'how-en': 300, 'topic-en-space-3': 47}};
  assert.deepEqual(shrunk(live, {sets: {...live.sets, 'wiki-en-3': 11900, 'wiki-en-1': 3, 'topic-en-space-3': 20, 'how-en-city': 40}}), [], 'weekly drift, small sets and new sets pass');
  // A third of a dump passes the builder's own minimums but not this.
  const partial = shrunk(live, {sets: {'wiki-en-3': 4000, 'wiki-en-4': 7500, 'wiki-en-1': 8, 'how-en': 300, 'topic-en-space-3': 47}});
  assert.equal(partial.length, 3); assert.match(partial[0], /^The library has 34% /); assert.match(partial[1], /^wiki-en-3 has 33% /);
  assert.match(shrunk(live, {sets: {...live.sets, 'how-en': 0}})[0], /^how-en has 0% /, 'one large set lost');
  assert.match(shrunk(live, {sets: {'wiki-en-3': 12085, 'wiki-en-4': 22438}})[0], /^how-en has 0% /, 'a set missing from the new build');
  assert.deepEqual(shrunk(null, {sets: {'wiki-ko-3': 900}}), [], 'a first build has nothing to compare with');
  // The Obscure set swings with Wikimedia's weekly readership; only the whole library is compared for it.
  const hindi = {sets: {'wiki-hi-3': 900, 'wiki-hi-4': 620, 'wiki-hi-5': 117}};
  assert.deepEqual(shrunk(hindi, {sets: {...hindi.sets, 'wiki-hi-5': 24}}), [], 'a smaller Obscure set alone passes');
  assert.match(shrunk(hindi, {sets: {'wiki-hi-3': 300, 'wiki-hi-4': 200, 'wiki-hi-5': 117}})[0], /^The library has /, 'a partial dump is still caught');
  // Articles change depth with that week's readership (Dutch Space, 21 December
  // 2026), so a topic or Help type is compared over all its depths.
  const dutch = {sets: {'topic-nl-space-3': 20, 'topic-nl-space-4': 55, 'topic-nl-space-5': 60, 'help-nl-sources-4': 90, 'help-nl-sources-5': 40, 'topic-nl-space-help-sources-4': 30, 'topic-nl-space-help-sources-5': 30}};
  assert.deepEqual(shrunk(dutch, {sets: {'topic-nl-space-3': 28, 'topic-nl-space-4': 25, 'topic-nl-space-5': 80, 'help-nl-sources-4': 50, 'help-nl-sources-5': 78, 'topic-nl-space-help-sources-4': 18, 'topic-nl-space-help-sources-5': 41}}), [], 'articles that only changed depth pass');
  assert.deepEqual(shrunk(dutch, {sets: {...dutch.sets, 'topic-nl-space-3': 0, 'topic-nl-space-4': 25}}).map(reason => reason.split(' has')[0]), ['topic-nl-space'], 'a topic that lost articles is caught');
  assert.match(shrunk(dutch, {sets: {...dutch.sets, 'topic-nl-space-help-sources-4': 5, 'topic-nl-space-help-sources-5': 5}})[0], /^topic-nl-space-help-sources has 17% /);
  // Guides picked by other rules can't be compared; the next build can.
  const russian = {sets: {'wiki-ru-3': 900, 'how-ru': 63}};
  assert.deepEqual(shrunk(russian, {guideRules: 2, sets: {'wiki-ru-3': 900, 'how-ru': 27}}), []);
  assert.match(shrunk({guideRules: 2, sets: russian.sets}, {guideRules: 2, sets: {'wiki-ru-3': 900, 'how-ru': 27}})[0], /^how-ru has 43% /);
  assert.equal(shrunk(live, null).length, 1);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-size-'));
  const write = (name, value, gzip) => { const file = path.join(dir, name); fs.writeFileSync(file, gzip ? zlib.gzipSync(JSON.stringify(value)) : JSON.stringify(value)); return file; };
  const liveFile = write('live.json', live, true);
  assert.deepEqual(readManifest(liveFile), live);
  const run = next => spawnSync(process.execPath, ['scripts/library-size.mjs', liveFile, next], {encoding: 'utf8'});
  const ok = run(write('same.json', live, true));
  assert.equal(ok.status, 0); assert.match(ok.stdout, /as large as the live one/);
  const small = run(write('small.json', {sets: {'wiki-en-3': 100}}, false));
  assert.equal(small.status, 1); assert.match(small.stderr, /^Not uploading: /); assert.match(small.stderr, /"force"/);
  const compare = file => spawnSync(process.execPath, ['scripts/library-size.mjs', file, liveFile], {encoding: 'utf8'});
  const first = compare('-');
  assert.equal(first.status, 0); assert.match(first.stdout, /No live build/);
  assert.equal(compare(path.join(dir, 'absent.json')).status, 1, 'a failed live download is not a first build');
  for (const value of [null, {}, {sets: []}, {sets: {}}, {sets: {good: 5, broken: 'unknown'}}]) {
    assert.equal(compare(write('bad.json', value, true)).status, 1, 'a malformed live manifest stops the upload');
  }
  assert.equal(run(path.join(dir, 'absent.json')).status, 1, 'an unreadable new manifest is never published');
  // The upload step runs it before anything is written, except on a forced run.
  const workflow = fs.readFileSync(new URL('../.github/workflows/card-library.yml', import.meta.url), 'utf8');
  const upload = workflow.match(/- name: Upload, then switch the site to the new build\n[\s\S]*?(?=\n {6}- name:)/)[0];
  const check = upload.indexOf('node scripts/library-size.mjs');
  assert.ok(check > 0 && check < upload.indexOf('aws s3 sync') && check < upload.indexOf('echo "{\\"writes\\"'));
  assert.match(upload, /if \[ "\$\{\{ inputs\.force \}\}" != "true" \]; then\s+liveFile=-\s+if \[ "\$hasLive" = true \]; then\s+liveFile=.*\n\s+aws s3 cp "s3:\/\/\$R2_BUCKET\/\$prefix\/current\.json"[^|\n]*\n/);
});

test('a failed shard upload is retried, and a build that still fails is removed before the switch', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/card-library.yml', import.meta.url), 'utf8');
  assert.match(workflow, /\n  AWS_RETRY_MODE: standard\n  AWS_MAX_ATTEMPTS: '\d+'\n/);
  const upload = workflow.match(/- name: Upload, then switch the site to the new build\n[\s\S]*?(?=\n {6}- name:)/)[0];
  const sync = upload.indexOf('aws s3 sync'), retry = upload.indexOf('for try in 1 2 3; do'), failed = upload.indexOf('if [ "$synced" != true ]; then');
  const remove = upload.indexOf('aws s3 rm "s3://$R2_BUCKET/$prefix/$build" --recursive'), manifest = upload.indexOf('"s3://$R2_BUCKET/$prefix/current.json" --endpoint-url "$R2_ENDPOINT" --only-show-errors \\\n');
  assert.ok(retry > 0 && retry < sync && sync < failed && failed < remove && remove < manifest, 'retry the sync, and clean up a failed one, before the manifest switch');
  // Never the live build: the site may still be reading it.
  assert.match(upload.slice(failed, remove), /if \[ -n "\$live" \] && \[ "\$live" != "\$build" \]; then/);
  assert.match(upload.slice(remove, manifest), /exit 1\n\s+fi\n/);
});

test('a refused delete of the old build is retried and never fails a library that is already live', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/card-library.yml', import.meta.url), 'utf8');
  const upload = workflow.match(/- name: Upload, then switch the site to the new build\n[\s\S]*?(?=\n {6}- name:)/)[0];
  const manifest = upload.indexOf('"s3://$R2_BUCKET/$prefix/current.json" --endpoint-url "$R2_ENDPOINT" --only-show-errors \\\n');
  const cleanup = upload.slice(upload.indexOf('sleep 330'));
  assert.ok(manifest > 0 && manifest < upload.indexOf('sleep 330'));
  assert.match(cleanup, /for try in 1 2 3; do/);
  assert.match(cleanup, /if \[ "\$old" != "\$build" \] && ! aws s3 rm /, 'a failed delete is noted, not fatal');
  assert.match(cleanup, /::warning::/);
  assert.doesNotMatch(cleanup.slice(0, cleanup.indexOf('::warning::')), /exit 1/);
});
