// Shell: hamburger navigation, modes, side panel docking/flyout, keyboard shortcuts.
// A mode module exposes { current(), insert(text), recall(entry), onShow() }.
const Shell = (() => {
  const MODES = [
    { id: 'standard', name: 'Standard', group: 'Calculator', key: '1', module: Standard },
    { id: 'scientific', name: 'Scientific', group: 'Calculator', key: '2', module: Scientific },
    { id: 'graphing', name: 'Graphing', group: 'Calculator', key: '3', module: Graphing },
    { id: 'programmer', name: 'Programmer', group: 'Calculator', key: '4', module: Programmer },
    { id: 'date', name: 'Date calculation', group: 'Calculator', key: '5', module: DateCalc },
    { id: 'symbolic', name: 'Symbolic solver', group: 'Math', key: '6', module: Symbolic },
    { id: 'physics', name: 'Physics', group: 'Science', key: '7', module: Physics },
    { id: 'constants', name: 'Constants', group: 'Science', key: '8', module: Constants },
    { id: 'conversion', name: 'Conversion', group: 'Converter', key: '9', module: Conversion },
  ];
  const DEFAULT_MODE = 'graphing';
  let mode = null;
  const narrow = matchMedia('(max-width: 999px)');

  // ── Navigation drawer ──────────────────────────────────────────────────────
  const nav = $('nav');
  for (const group of [...new Set(MODES.map((m) => m.group))]) {
    nav.append(h('h2', { textContent: group }));
    for (const m of MODES.filter((x) => x.group === group)) {
      const b = h('button', { onclick: () => setMode(m.id) }, h('span', { textContent: m.name }), h('span', { className: 'key', textContent: 'Alt+' + m.key }));
      b.dataset.mode = m.id;
      nav.append(b);
    }
  }

  // A popover (index.html): the hamburger toggles it, a click outside or Esc closes it.
  const openNav = () => nav.showPopover();
  const closeNav = () => nav.hidePopover();
  nav.addEventListener('toggle', (e) => { if (e.newState === 'open') nav.querySelector('[aria-current="page"]')?.focus(); });

  function setMode(id) {
    const m = MODES.find((x) => x.id === id) ?? MODES.find((x) => x.id === DEFAULT_MODE);
    // Blur before hiding: a math field hidden while focused never hears about it, still thinks it has focus,
    // and its next focus() is a no-op (Alt+2 into Scientific's equation view left the caret on the page).
    document.activeElement?.blur?.();
    mode = m;
    for (const s of document.querySelectorAll('.mode')) s.hidden = s.dataset.mode !== m.id;
    for (const b of nav.querySelectorAll('button[data-mode]')) {
      if (b.dataset.mode === m.id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    $('modeTitle').textContent = m.name;
    $('miniToggle').hidden = m.id !== 'standard'; // Keep on top is a Standard-mode feature (as in Windows)
    tiny.store.set('mode', m.id);
    closeNav();
    m.module?.onShow?.();
  }
  // Help → User manual / F1: its own window (manual.html), opened or brought forward at a section, so it can stay
  // open beside the calculator (mini mode too). Its Try it buttons fill this window (manual.js, backend manualTry).
  const openManual = (section) => tiny.api.call('openManual', { section: section ?? null });
  tiny.menu.on((id) => {
    if (id === 'help-manual') openManual();
    if (id.startsWith('mode-') && !mini) setMode(id.slice(5)); // Tools → a mode (mini mode has no menu bar anyway)
  });

  // ── Side panel: docked when wide (shown/hidden, remembered), flyout when narrow ──
  // The toggle icon is always in the top bar. Wide: it shows/hides the docked panel. Narrow: it opens the flyout.
  const panel = $('sidepanel');
  let docked = false; // wide-window preference, persisted as 'panelDocked'; hidden until the user shows it (user request)
  const isOpen = () => (narrow.matches ? panel.classList.contains('open') : docked);
  function setPanelOpen(open) {
    if (narrow.matches) panel.classList.toggle('open', open);
    else { docked = open; $('app').classList.toggle('panel-hidden', !open); tiny.store.set('panelDocked', open); }
    $('panelToggle').setAttribute('aria-expanded', String(isOpen()));
    window.dispatchEvent(new Event('resize')); // let Plotly and keypads fit the new width
  }
  $('panelToggle').addEventListener('click', () => setPanelOpen(!isOpen()));
  narrow.addEventListener('change', () => { panel.classList.remove('open'); $('panelToggle').setAttribute('aria-expanded', String(isOpen())); });
  // Ctrl+H: open on History; if History is already showing, close.
  function showPanelTab(tab) {
    const showing = isOpen() && $('tab-' + tab).getAttribute('aria-selected') === 'true';
    Panel.selectTab(tab);
    setPanelOpen(!showing);
  }
  tiny.store.get('panelDocked').then((v) => {
    docked = v === true;
    $('app').classList.toggle('panel-hidden', !docked);
    $('panelToggle').setAttribute('aria-expanded', String(isOpen()));
  });

  // Click outside closes the flyout.
  document.addEventListener('pointerdown', (e) => {
    if (narrow.matches && panel.classList.contains('open') && !panel.contains(e.target) && !$('panelToggle').contains(e.target)) setPanelOpen(false);
  });

  // ── Mini mode: Standard only, always on top, compact (Microsoft Calculator's "Keep on top") ──
  let mini = false, miniQueue = Promise.resolve();
  // Queued: a second toggle while the window is still resizing must not overtake the first.
  const setMini = (on) => (miniQueue = miniQueue.then(() => applyMini(on), () => applyMini(on)));
  async function applyMini(on) {
    if (on === mini) return;
    mini = on;
    if (on) { if (mode.id !== 'standard') setMode('standard'); closeNav(); panel.classList.remove('open'); }
    $('app').classList.toggle('mini', on);
    $('miniToggle').setAttribute('aria-pressed', String(on));
    $('miniToggle').title = on ? 'Back to full view (Alt+Down)' : 'Keep on top (Alt+Up)';
    $('miniToggle').querySelector('use').setAttribute('href', on ? '#i-full' : '#i-pin');
    if (on) await applyMinSize(true); // Linux (GTK) clamps setSize to the current minimum: lower it before shrinking
    try { await tiny.api.call('setMini', { on }); } catch (e) {
      // the window didn't switch: put the page back too (it sat in the mini layout at full size)
      mini = !on;
      $('app').classList.toggle('mini', mini);
      $('miniToggle').setAttribute('aria-pressed', String(mini));
      reportError('mini mode: ' + (e?.message || e));
    } finally { await applyMinSize(mini); }
    window.dispatchEvent(new Event('resize'));
    mode.module?.onShow?.();
  }
  // Toggles decide at their turn in the queue, so two quick clicks mean on-then-off.
  const toggleMini = () => (miniQueue = miniQueue.then(() => applyMini(!mini), () => applyMini(!mini)));
  $('miniToggle').addEventListener('click', toggleMini);
  tiny.menu.on((id) => { if (id === 'mini') toggleMini(); });

  // ── Keyboard shortcuts (Windows Calculator compatible) ────────────────────
  const MEMORY_KEYS = { m: 'store', p: 'add', q: 'subtract', r: 'recall', l: 'clear' };
  document.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    // Physical key first (works on any keyboard layout); typed digit as fallback (synthetic input has no code).
    const digit = /^Digit[1-9]$/.test(e.code) ? e.code.slice(5) : /^[1-9]$/.test(e.key) ? e.key : null;
    if (e.altKey && !e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault(); setMini(e.key === 'ArrowUp');
    } else if (e.altKey && !e.ctrlKey && digit) {
      e.preventDefault();
      if (mini) return; // mini mode is Standard only
      setMode(MODES.find((m) => m.key === digit)?.id);
    } else if (e.ctrlKey && !e.altKey && e.shiftKey && k === 'd') {
      e.preventDefault(); Panel.clearHistory();
    } else if (e.ctrlKey && !e.altKey && !e.shiftKey && k === 'h') {
      e.preventDefault(); showPanelTab('history');
    } else if (e.ctrlKey && !e.altKey && !e.shiftKey && k === ',') {
      e.preventDefault(); showSettings();
    } else if (e.ctrlKey && !e.altKey && !e.shiftKey && MEMORY_KEYS[k] && mode?.module?.current) {
      e.preventDefault(); Panel.memoryOp(MEMORY_KEYS[k], mode.module.current());
    } else if (e.key === 'F1') {
      e.preventDefault(); openManual();
    } else if (e.key === 'Escape') {
      if (nav.matches(':popover-open')) closeNav();
      else if (narrow.matches && panel.classList.contains('open')) setPanelOpen(false);
    }
  });

  // Resizable left columns (dom.js splitter; the manual window has its own).
  for (const [id, sel] of [['graphing', '.graphing'], ['physics', '.physics']]) splitter(id, document.querySelector(sel));

  const ready = tiny.store.get('mode').then((saved) => setMode(saved ?? DEFAULT_MODE));

  return {
    ready, setMode, MODES, openNav, closeNav, setPanelOpen, setMini, openManual,
    get mode() { return mode.id; }, get mini() { return mini; },
    current: () => mode?.module?.current?.() ?? null,
    insert: (text) => mode?.module?.insert?.(text),
    recall(entry) { setMode(entry.mode); MODES.find((m) => m.id === entry.mode)?.module?.recall?.(entry); if (narrow.matches) setPanelOpen(false); },
  };
})();
