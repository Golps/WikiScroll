/* Presentation-only enhancements. Feed data, persistence and gesture physics live in app.js. */
(() => {
  const themeButton=document.getElementById('headerTheme');
  themeButton.addEventListener('click',()=>setTheme(!lightMode));
  // Keep mode labels accessible without changing the existing source-switch behavior.
  function sourceState() {
    themeButton.setAttribute('aria-pressed',String(lightMode));
    document.getElementById('wBtn').setAttribute('aria-pressed',curMode === 'wiki');
    document.getElementById('hBtn').setAttribute('aria-pressed',curMode === 'how');
    document.querySelector('meta[name="theme-color"][media="(prefers-color-scheme: dark)"]').content = lightMode ? '#ffffff' : '#101418';
    document.querySelector('meta[name="theme-color"][media="(prefers-color-scheme: light)"]').content = lightMode ? '#ffffff' : '#101418';
  }
  sourceState();
  new MutationObserver(sourceState).observe(document.body,{attributes:true,attributeFilter:['class']});
  // Label new live notifications for screen readers.
  new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
    if (node.nodeType === 1 && node.classList.contains('toast')) node.setAttribute('role','status');
  }))).observe(document.body,{childList:true});
  document.getElementById('offlineBanner').setAttribute('role','status');
})();
// Closed drawers must not remain in the keyboard or screen-reader navigation order.
for (const panel of document.querySelectorAll('#burgerMenu,#topicSheet,#lp,#hp,#settingsPanel')) {
  const sync = () => { panel.inert = !panel.classList.contains('open'); };
  sync(); new MutationObserver(sync).observe(panel,{attributes:true,attributeFilter:['class']});
}
// An open drawer receives keyboard focus and keeps it out of the feed behind
// its backdrop (the header stays reachable). When it closes, focus returns to
// the control that opened it, unless the app already moved focus on purpose
// (Escape focuses the feed so arrow keys keep working). The map and Ambient
// Mode work the same way, but they cover the header too.
{
  const drawers = [...document.querySelectorAll('#burgerMenu,#topicSheet,#lp,#hp,#settingsPanel,#mapOverlay,#ambientOverlay')];
  const coversHeader = drawer => drawer.id === 'mapOverlay' || drawer.id === 'ambientOverlay';
  const allowed = open => coversHeader(open) ? 'dialog' : '.hdr, dialog';
  const focusable = 'button:not([disabled]), a[href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';
  // Reading an offline copy leaves Saved or History open underneath Ambient.
  const overlays = drawers.filter(coversHeader);
  const isOpen = drawer => drawer.classList.contains('open');
  const openDrawer = () => overlays.find(isOpen) || drawers.find(isOpen);
  let current = null, trigger = null;
  const sync = () => {
    const open = openDrawer() || null;
    if (open && open !== current) {
      if (!current) trigger = document.activeElement;
      if (!open.contains(document.activeElement)) open.querySelector(focusable)?.focus({preventScroll: true});
    } else if (!open && current) {
      const active = document.activeElement;
      const lost = !active || active === document.body || drawers.some(drawer => drawer.contains(active));
      if (lost && trigger?.isConnected && !trigger.closest('[inert]')) {
        // Folding can replace the header control while its drawer stays open.
        if (trigger.id === 'burgerBtn' && !trigger.getClientRects().length) trigger = document.getElementById('settingsBtn');
        else if (['settingsBtn','topicsBtn','likesBtn'].includes(trigger.id) && !trigger.getClientRects().length) trigger = document.getElementById('burgerBtn');
        trigger.focus({preventScroll: true});
      }
      trigger = null;
    }
    current = open;
  };
  for (const drawer of drawers) new MutationObserver(sync).observe(drawer, {attributes: true, attributeFilter: ['class']});
  document.addEventListener('focusin', event => {
    const open = openDrawer();
    if (open && !open.contains(event.target) && !event.target.closest(allowed(open))) open.querySelector(focusable)?.focus({preventScroll: true});
  });
}
// Menu buttons tell assistive technology whether the panel they open is showing.
for (const [buttonId, panelId] of [['langBtn','langDd'],['burgerBtn','burgerMenu'],['settingsBtn','settingsPanel'],['likesBtn','lp'],['topicsBtn','topicSheet'],['burgerLangBtn','burgerLangGrid'],['burgerTopicsBtn','burgerTopics']]) {
  const button = document.getElementById(buttonId), panel = document.getElementById(panelId);
  if (!button || !panel) continue;
  button.setAttribute('aria-controls', panelId);
  const sync = () => button.setAttribute('aria-expanded', String(panel.classList.contains('open')));
  sync(); new MutationObserver(sync).observe(panel,{attributes:true,attributeFilter:['class']});
}
// A hidden desktop language picker must not keep blocking feed gestures.
matchMedia('(width <= 767px)').addEventListener('change', event => {
  const picker = document.getElementById('langDd');
  if (!event.matches || !picker.classList.contains('open')) return;
  const focused = picker.parentElement.contains(document.activeElement);
  picker.classList.remove('open');
  if (focused) document.getElementById('burgerBtn').focus({preventScroll: true});
});
// Only the card on screen is in the Tab order. Otherwise Tab walks through the
// buttons of every card rendered ahead and scrolls the feed to each of them.
function syncCardFocus(feed = document.getElementById('feed')) {
  const current = getCurrentFeedCard('.card');
  for (const card of feed.querySelectorAll('.card'))
    for (const control of card.querySelectorAll('button, a[href], [role="button"]'))
      if (card !== current) control.tabIndex = -1;
      else if (control.matches('[data-image-inspect]')) control.tabIndex = 0;
      else control.removeAttribute('tabindex');
}
{
  const feed = document.getElementById('feed');
  let frame = 0;
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; syncCardFocus(feed); }); };
  feed.addEventListener('scroll', schedule, {passive: true});
  new MutationObserver(schedule).observe(feed, {childList: true});
  schedule();
}

// Match excerpt length to whole lines of the available space, without inner scrolling.
function fitExcerptBody(target) {
  const lines = Math.max(0, Math.min(innerWidth <= 767 ? 10 : 12, Math.floor(target.clientHeight / parseFloat(getComputedStyle(target).lineHeight))));
  target.style.setProperty('--excerpt-lines', Math.max(1, lines));
  if (target.firstElementChild) target.firstElementChild.style.visibility = lines ? 'visible' : 'hidden';
  chooseExcerpt(target, lines);
  const fact = target.closest('.card.is-fact');
  if (fact) placeLamp(fact);
}
const excerptObserver = new ResizeObserver(entries => {
  for (const {target} of entries) fitExcerptBody(target);
});
const observedExcerpts = new WeakSet();
function fitExcerpts() {
  document.querySelectorAll('#feed .art-body').forEach(body => {
    if (!body.dataset.fitted) {
      body.dataset.fitted = 'true';
      const text = document.createElement('span'); text.className = 'excerpt-fit';
      body.dataset.fullExcerpt = body.textContent;
      while(body.firstChild) text.appendChild(body.firstChild);
      body.appendChild(text);
    }
    if (!observedExcerpts.has(body)) {
      excerptObserver.observe(body);
      observedExcerpts.add(body);
    }
  });
}
new MutationObserver(records => {
  // ResizeObserver holds its observed elements. Release removed cards so long
  // discovery sessions do not retain their detached images and event handlers.
  for (const record of records) for (const node of record.removedNodes) {
    if (node.nodeType !== 1 || node.isConnected) continue;
    const bodies = [...node.querySelectorAll('.art-body')];
    if (node.matches('.art-body')) bodies.push(node);
    for (const body of bodies) {
      excerptObserver.unobserve(body);
      observedExcerpts.delete(body);
    }
  }
  fitExcerpts();
}).observe(document.getElementById('feed'), {childList:true,subtree:true});
fitExcerpts();

function chooseExcerpt(body, lines) {
  const span=body.firstElementChild, full=body.dataset.fullExcerpt || '';
  if (!span || !full) return;
  const clean=full.replace(/\s+/g,' ').trim();
  // A fact's explanation is never cut. Without room the headline steps down a
  // size first (the observer then measures again); the last resort is no text.
  const fact=body.closest('.is-fact');
  if(fact){
    span.textContent=clean;
    if(span.scrollHeight<=lines*parseFloat(getComputedStyle(body).lineHeight)+1)return;
    if(fact.classList.contains('fact-tight'))span.textContent='';
    else fact.classList.add('fact-tight');
    return;
  }
  if (!lines) return;
  const segments=typeof Intl.Segmenter==='function' ? Array.from(new Intl.Segmenter(curLang,{granularity:'sentence'}).segment(clean),x=>x.segment.trim()) : clean.match(/[^.!?。！？]+[.!?。！？]+(?:\s|$)/g)||[clean];
  // Introductions longer than the source limit end in a cut-off fragment ("…").
  if(segments.length>1&&/(\.\.\.|…)$/.test(segments.at(-1)))segments.pop();
  const height=lines*parseFloat(getComputedStyle(body).lineHeight)+1;
  let best='';
  for(const sentence of segments){
    const candidate=(best+' '+sentence).trim();span.textContent=candidate;
    if(span.scrollHeight>height)break;
    best=candidate;
  }
  if(best && /[.!?。！？][”'"）)]*$/.test(best)){span.textContent=best;return;}
  fitOpening(span, clean, () => span.scrollHeight > height);
}

// An unusually long first sentence: prefer whole words, including in languages
// without spaces. If even the first word is too long, fit as much of it as possible.
function fitOpening(target, text, overflows) {
  const segment = granularity => Array.from(new Intl.Segmenter(curLang, {granularity}).segment(text), part => part.segment);
  const fit = parts => {
    let lo = 0, hi = parts.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      target.textContent = parts.slice(0, mid).join('').trimEnd() + '…';
      if (overflows()) hi = mid - 1; else lo = mid;
    }
    return parts.slice(0, lo).join('').trimEnd();
  };
  const canSegment = typeof Intl.Segmenter === 'function';
  const words = canSegment ? segment('word') : text.match(/\S+\s*/g) || [];
  const prefix = fit(words) || fit(canSegment ? segment('grapheme') : Array.from(text));
  target.textContent = prefix.replace(/[,;:]$/, '') + '…';
}

// Ambient mode shows the whole sentences that fit the screen, like the cards:
// no hidden scrolling and no text cut off mid-line on small screens.
const ambientOverlay = document.getElementById('ambientOverlay');
const ambientContent = ambientOverlay.querySelector('.ambient-content');
const ambientExcerpt = document.getElementById('ambientExcerpt');
let ambientFull = '';
function fitAmbient() {
  if (!ambientOverlay.classList.contains('open') || !ambientFull) return;
  const overflows = () => ambientContent.scrollHeight > ambientContent.clientHeight + 1;
  const clean = ambientFull.replace(/\s+/g, ' ').trim();
  const sentences = typeof Intl.Segmenter === 'function' ? Array.from(new Intl.Segmenter(curLang, {granularity: 'sentence'}).segment(clean), x => x.segment.trim()) : clean.match(/[^.!?。！？]+[.!?。！？]+(?:\s|$)/g) || [clean];
  // Introductions longer than the source limit end in a cut-off fragment ("…").
  if (sentences.length > 1 && /(\.\.\.|…)$/.test(sentences.at(-1))) sentences.pop();
  ambientExcerpt.textContent = sentences.join(' ');
  if (!overflows()) return;
  let best = '';
  for (const sentence of sentences) {
    ambientExcerpt.textContent = (best + ' ' + sentence).trim();
    if (overflows()) break;
    best = ambientExcerpt.textContent;
  }
  if (best) { ambientExcerpt.textContent = best; return; }
  fitOpening(ambientExcerpt, clean, overflows);
}
new MutationObserver(() => {
  if (!ambientOverlay.classList.contains('open')) { ambientFull = ''; return; }
  if (!ambientFull) { ambientFull = ambientExcerpt.textContent; fitAmbient(); }
}).observe(ambientOverlay, {attributes: true, attributeFilter: ['class']});
addEventListener('resize', fitAmbient);
addEventListener('reading-preference-change', () => {
  requestAnimationFrame(() => {
    document.querySelectorAll('#feed .art-body').forEach(fitExcerptBody);
    fitAmbient();
  });
});

// Dismiss only genuine backdrop clicks, preserving interaction inside the dialog.
const sourceDialog = document.getElementById('sourceDialog');
sourceDialog.addEventListener('click', event => {
  if (event.target !== sourceDialog) return;
  const bounds = sourceDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) sourceDialog.close();
});

// Put the active source's statistics first on both settings surfaces.
for (const [counter, parent] of [['streakCount','.burger-inner'],['dkStreakCount','#settingsPanel']]) {
 const section=document.getElementById(counter).closest(counter==='streakCount'?'.burger-row':'.sp-section');
 section.classList.add('platform-stats');
 const label=document.createElement('p');label.className='stats-source';
 section.prepend(label);
 const container=document.querySelector(parent);
 if(counter==='dkStreakCount')container.querySelector('.sp-hdr').after(section);else container.prepend(section);
}
syncActivityDisplay();

// Keep the same article visible when rotation, window resizing or folding
// changes card height. No feed reset or network reload is needed.
function installViewportContinuity(feed,win=window){
  let anchor=getCurrentFeedCard(),frame=0,resizing=false;
  feed.addEventListener('scroll',()=>{if(!resizing)anchor=getCurrentFeedCard();},{passive:true});
  win.addEventListener('feed-reset',()=>{anchor=null;});
  win.addEventListener('resize',()=>{
    resizing=true;if(frame)cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{
      // The touch handler preserves the exact offset through toolbar resizes.
      // Snapping here would show the whole card for one frame before it resumes.
      // The vertical pager knows its destination before the scroll event arrives.
      if(typeof feedPagerCard!=='undefined'&&feedPagerCard?.isConnected&&feed.contains(feedPagerCard))anchor=feedPagerCard;
      if(anchor?.isConnected&&feed.contains(anchor)&&feed.style.scrollSnapType!=='none'){
        const snap=feed.style.scrollSnapType;feed.style.scrollSnapType='none';
        feed.scrollTop=feedCardTop(anchor);feed.style.scrollSnapType=snap;
      }
      resizing=false;frame=0;anchor=getCurrentFeedCard();
    });
  });
}
installViewportContinuity(document.getElementById('feed'));
