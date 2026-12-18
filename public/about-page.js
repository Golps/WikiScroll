/* /about/ in the reader's language: lang.js has picked it and started loading
   its dictionary; i18n.js translates the page with the About dialog's strings. */
(() => {
  const i18n = window.WSI18n;
  if (!i18n) return;
  const title = () => { document.title = i18n.translate('About WikiScroll'); };
  document.addEventListener('wsi18n:ready', title);
  i18n.setLanguage(window.WSTranslations?.lang || 'en');
  title();
})();
