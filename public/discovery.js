/* First-launch gesture coach: one small pill under the header with an
   animated hand. It teaches scrolling first, then changes in place to swiping
   once the reader scrolls, and retires each gesture once the reader has made
   it. Navigation remains in app.js. */
(() => {
  const coach = document.getElementById('coach'), feed = document.getElementById('feed');
  const KEY = 'ws_coach';
  let timer = 0, current = '', swipeOn = true, learned = {};
  try { learned = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
  const rows = gesture => coach.querySelector(`[data-gesture="${gesture}"]`);
  const next = () => !learned.scroll ? 'scroll' : swipeOn && !learned.swipe ? 'swipe' : '';
  function hide() {
    clearTimeout(timer); current = '';
    coach.classList.remove('is-visible'); coach.setAttribute('aria-hidden', 'true');
  }
  // Where the picture sits beside the text (desktop, tablets and phones held
  // sideways), the hint sits in a small box at the top of the picture, so it
  // never covers the "Wikipedia" label or the title. Elsewhere it stays
  // centred under the header, over the top of the picture.
  let placedFor = null;
  const currentCard = () => typeof getCurrentFeedCard === 'function' ? getCurrentFeedCard() : null;
  function positionHint() {
    const header = document.querySelector?.('.hdr');
    const card = placedFor = currentCard();
    const media = card?.querySelector('.panel > .art-media')?.getBoundingClientRect();
    const title = card?.querySelector('.panel > .art-title')?.getBoundingClientRect();
    const beside = !!media && !!title && media.width > 0 && title.width > 0 &&
      (media.right <= title.left || media.left >= title.right);
    const below = header ? Math.round(header.getBoundingClientRect().bottom + 10) : null;
    // Place it where the article comes to rest, flush with the feed: one that
    // is still gliding in is drawn further down.
    const now = card?.getBoundingClientRect?.(), rest = feed.getBoundingClientRect?.();
    const dx = now && rest ? rest.left - now.left : 0, dy = now && rest ? rest.top - now.top : 0;
    coach.classList.toggle('on-picture', beside);
    coach.style.left = beside ? Math.round(media.left + dx + media.width / 2) + 'px' : '';
    coach.style.maxWidth = beside ? Math.round(media.width - 24) + 'px' : '';
    if (beside) coach.style.top = Math.max(below ?? 0, Math.round(media.top + dy + 12)) + 'px';
    else if (below !== null) coach.style.top = below + 'px';
  }
  // The header switches between one and two rows when rotating the cover.
  window.addEventListener('resize', () => { if (current) positionHint(); });
  function show(gesture) {
    if (!gesture) return hide();
    current = gesture;
    rows('scroll').hidden = gesture !== 'scroll'; rows('swipe').hidden = gesture !== 'swipe';
    positionHint();
    coach.classList.add('is-visible'); coach.removeAttribute('aria-hidden');
    clearTimeout(timer); timer = setTimeout(hide, 9000);
  }
  function learn(gesture) {
    if (!learned[gesture]) {
      learned[gesture] = 1;
      try { localStorage.setItem(KEY, JSON.stringify(learned)); } catch {}
    }
    if (current === gesture) show(next());
  }
  window.WSDiscoveryHint = {
    show({swipe = true} = {}) {
      swipeOn = swipe;
      if (feed.scrollTop > 36) return;
      show(next());
    },
    hide,
    learned: learn,
  };
  coach.addEventListener('click', hide);
  feed.addEventListener('scroll', () => {
    if (feed.scrollTop > 36) learn('scroll');
    // The next article can lay out differently (with or without a picture).
    if (current && currentCard() !== placedFor) positionHint();
  }, {passive:true});
  window.addEventListener('feed-reset', hide);
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
})();

/* Focus rings are for keyboard users. After a tap or click, a panel that moves
   focus to its first control (close button, About links) must not leave a lit
   square behind; any key press brings the rings back. */
(() => {
  const root = document.documentElement;
  const pointer = () => { if (!root.classList.contains('pointer-input')) root.classList.add('pointer-input'); };
  // Touch screens start in pointer mode: adding the class restyles the whole
  // page, which made the first tap after loading late by a frame or more.
  if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) pointer();
  addEventListener('pointerdown', pointer, {capture:true, passive:true});
  addEventListener('touchstart', pointer, {capture:true, passive:true});
  addEventListener('keydown', event => { if (!event.metaKey && !event.ctrlKey && !event.altKey) root.classList.remove('pointer-input'); }, true);
})();
