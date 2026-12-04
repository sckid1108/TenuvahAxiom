// The user manual window (manual.html): the skin's colours, the view (manual.js), its resizable contents column,
// and the section to show — at open (backend manualStart) and whenever F1 / a manual link asks again (manual-show).
// Esc closes the window. Each shown section is reported back (manualShown) so the calculator's self-test can see it.
(async () => {
  const title = BRAND.product + ' — User manual';
  await tiny.win.setTitle(title); // before reporting: the backend finds the window by it to give it the app icon (winicon.js)
  const [skin, theme, sys] = await Promise.all([tiny.store.get('skin'), tiny.store.get('theme'), tiny.theme.get()]);
  const mode = theme === 'light' || theme === 'dark' ? theme : sys?.dark === false ? 'light' : 'dark';
  setSkinVars(BRAND.skins[skin] ? skin : BRAND.defaultSkin, mode); // ponytail: the skin at open; reopen after changing it
  const view = Manual.mount($('content'));
  splitter('manual', view);
  const show = (section) => {
    if (section) view.show(section);
    tiny.api.call('manualShown', { section: section ?? null, sections: Manual.SECTIONS.length, splitter: !!view.querySelector('.splitter'), title });
  };
  tiny.api.on('manual-show', ({ section }) => show(section));
  show(await tiny.api.call('manualStart'));
  view.querySelector('.mn-toc button')?.focus();
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') tiny.win.close(); });
})();
