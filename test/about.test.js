import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {changelog} from '../src/data/changelog.js';
const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('About card and crawlable page share complete content and valid links',()=>{
 const page=read('dist/about/index.html'),home=read('dist/index.html');
 const body=page.match(/<main class="about-copy">([\s\S]*?)<\/main>/)[1];
 // The reader's copy only waits to load the film poster until About opens.
 assert.ok(home.includes(body.replace(' poster="',' data-poster="')));assert.doesNotMatch(home,/ poster="/);assert.equal((home.match(/data-about-link/g)||[]).length,2);
 for(const feature of ['Collections','Wikivoyage','15 language','Ambient','Home-screen','Cached reading','no account','Mature topics','public data'])assert.ok(body.includes(feature));
 assert.match(body,/href="https:\/\/github\.com\/Golps\/WikiScroll"/,'the About page links to the source code');
 assert.ok(read('public/sitemap.xml').includes('https://wikiscroll.com/about/'));
 assert.ok(read('public/llms.txt').includes('https://wikiscroll.com/about/'));
});
test('About opens as a dialog, closes outside or with its button, and restores focus',()=>{
 const handlers={},links=[{focus(){this.focused=true},addEventListener(t,fn){this.click=fn}}];
 const dialog={open:false,showModal(){this.open=true},close(){this.open=false;handlers.close()},addEventListener(t,fn){handlers[t]=fn},getBoundingClientRect:()=>({left:10,right:300,top:10,bottom:400}),querySelector:()=>film};let close;
 const changelog={addEventListener(){},querySelectorAll:()=>[]};
 const film={paused:false,pause(){this.paused=true}};
 vm.runInNewContext(read('public/about.js'),{document:{querySelectorAll:selector=>selector==='[data-about-link]'?links:[],getElementById:id=>id==='aboutDialog'?dialog:id==='aboutClose'?{addEventListener(t,fn){close=fn}}:changelog}});
 const click={button:0,preventDefault(){this.prevented=true}};links[0].click(click);assert.ok(dialog.open);assert.ok(click.prevented);
 handlers.click({target:dialog,clientX:30,clientY:30});assert.ok(dialog.open);
 handlers.click({target:dialog,clientX:0,clientY:0});assert.equal(dialog.open,false);assert.ok(links[0].focused);
 assert.ok(film.paused,'closing About stops the film');
 links[0].click(click);close();assert.equal(dialog.open,false);
 links[0].click({...click,metaKey:true});assert.equal(dialog.open,false);
 let stopped=false;handlers.keydown({stopPropagation(){stopped=true}});assert.ok(stopped);
});

test('the reader loads the About film poster only when About opens',()=>{
 const links=[{focus(){},addEventListener(t,fn){this.click=fn}}],attrs={};
 const film={dataset:{poster:'/media/film-poster.jpg'},getAttribute:k=>attrs[k]??null,setAttribute:(k,v)=>attrs[k]=v,pause(){}};
 const dialog={showModal(){},close(){},addEventListener(){},querySelector:()=>film};
 vm.runInNewContext(read('public/about.js'),{document:{querySelectorAll:selector=>selector==='[data-about-link]'?links:[],getElementById:id=>id==='aboutDialog'?dialog:{addEventListener(){}}}});
 assert.equal(attrs.poster,undefined);
 links[0].click({button:0,preventDefault(){}});assert.equal(attrs.poster,'/media/film-poster.jpg');
});
test('Structured data dates are full ISO 8601 datetimes with a timezone',()=>{
 for(const file of ['dist/index.html','dist/about/index.html']){
  for(const [,json] of read(file).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)){
   const dates=[];JSON.parse(json,(key,value)=>{if(/date/i.test(key))dates.push([key,value]);return value});
   for(const [key,value] of dates){assert.match(value,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/,`${file} ${key}`);assert.ok(!Number.isNaN(Date.parse(value)),`${file} ${key}`)}
   if(file.includes('about'))assert.ok(dates.some(([key])=>key==='uploadDate'),'the About film keeps its uploadDate');
  }
 }
});

test('the changelog lists launches newest first, in the reader and in every language',()=>{
 const html=read('dist/index.html'),start=html.indexOf('id="changelogDialog"'),dialog=html.slice(start,html.indexOf('</dialog>',start));
 assert.equal((html.match(/data-open-changelog/g)||[]).length,2,'one link in each Settings panel');
 assert.equal((dialog.match(/<time /g)||[]).length,changelog.length);
 const dates=changelog.map(entry=>entry.date);
 assert.deepEqual(dates,[...dates].sort().reverse());
 for(const date of dates){assert.match(date,/^\d{4}-\d{2}-\d{2}$/);assert.equal(new Date(date).toISOString().slice(0,10),date);}
 const window={},context=vm.createContext({window});
 for(const file of fs.readdirSync(new URL('../public/translations/',import.meta.url)))vm.runInContext(read('public/translations/'+file),context);
 const strings=['Changelog','Close changelog',...changelog.flatMap(entry=>[entry.title,entry.text])];
 assert.equal(Object.keys(window.WS_TRANSLATIONS).length,14);
 for(const [lang,words] of Object.entries(window.WS_TRANSLATIONS))for(const text of strings)assert.ok(words[text],lang+' has no entry for: '+text);
});
test('the changelog opens from Settings with dates in the reader\'s language and restores focus',()=>{
 const click={button:0,preventDefault(){}},handlers={},time={dateTime:'2026-10-28',textContent:'October 28, 2026'};
 const link={focus(){this.focused=true},addEventListener(t,fn){this.click=fn}};
 const dialog={open:false,showModal(){this.open=true},close(){this.open=false;handlers.close()},addEventListener(t,fn){handlers[t]=fn},querySelectorAll:()=>[time]};
 const about={addEventListener(){},querySelector:()=>null},documentElement={lang:'en'};
 vm.runInNewContext(read('public/about.js'),{Intl,Date,document:{documentElement,querySelectorAll:selector=>selector==='[data-open-changelog]'?[link]:[],getElementById:id=>id==='changelogDialog'?dialog:id==='changelogClose'?{addEventListener(t,fn){this.click=fn;dialog.button=fn}}:about}});
 link.click(click);assert.ok(dialog.open);assert.equal(time.textContent,'October 28, 2026');
 dialog.button();assert.equal(dialog.open,false);assert.ok(link.focused);
 documentElement.lang='de';link.click(click);assert.equal(time.textContent,'28. Oktober 2026');
});
