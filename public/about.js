/* The About and Changelog cards, both opened from the links at the end of Settings. */
(() => {
 function card(dialog,close,links,opening,closing){
  let trigger=null;
  links.forEach(link=>link.addEventListener('click',event=>{
   if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button!==0)return;
   if(!dialog.showModal)return;
   event.preventDefault();trigger=link;
   opening();
   dialog.showModal();dialog.scrollTop=0;
  }));
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  close.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',event=>{if(event.target!==dialog)return;const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();});
  dialog.addEventListener('close',()=>{closing?.();trigger?.focus({preventScroll:true});});
 }
 const about=document.getElementById('aboutDialog'),film=about.querySelector('.about-film video');
 card(about,document.getElementById('aboutClose'),document.querySelectorAll('[data-about-link]'),()=>{
  if(film?.dataset?.poster&&!film.getAttribute('poster'))film.setAttribute('poster',film.dataset.poster);
 },()=>film?.pause());
 const changelog=document.getElementById('changelogDialog');
 card(changelog,document.getElementById('changelogClose'),document.querySelectorAll('[data-open-changelog]'),()=>{
  const day=new Intl.DateTimeFormat(document.documentElement.lang||'en',{dateStyle:'long',timeZone:'UTC'});
  changelog.querySelectorAll('time').forEach(time=>{time.textContent=day.format(new Date(time.dateTime));});
 });
})();
