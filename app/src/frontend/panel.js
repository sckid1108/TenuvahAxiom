// Side panel: History / Memory / Variables. Each list is persisted to its own JSON file by the backend.
// Memory and history values are calculator-syntax strings (what the helper returns as `exact`),
// so they can be typed back into any expression.
const Panel = (() => {
  const HISTORY_MAX = 500;
  const VAR_MAX = 500; // the backend's limit per request; a longer saved list keeps every entry but only the first 500 apply
  let history = [];   // newest first: { mode, op, expr, result, value, ts }
  let memory = [];    // newest first: { value, display }
  let variables = []; // { name, value }  (display previews are computed, not saved)
  let previews = {};  // name -> preview text or { error }
  let editing = null; // variable name being edited
  // A failed save says so in its pane, with Retry (it saves the list as it is then); it used to fail silently
  // (review 2026-12-02 #15). Load problems from the backend stay shown until the next start.
  const lists = () => ({ history, memory, variables });
  const statusEl = (name) => $(name + 'Status');
  function save(name, data) {
    return tiny.api.call('saveData', { name, data }).then(() => {
      if (statusEl(name).dataset.kind === 'save') { statusEl(name).replaceChildren(); delete statusEl(name).dataset.kind; }
    }, (e) => {
      if (statusEl(name).dataset.kind === 'load') return; // already says why this list isn't saved
      statusEl(name).dataset.kind = 'save';
      statusEl(name).replaceChildren(`Couldn't save your ${name}: ${e?.message || e} `,
        h('button', { textContent: 'Retry', onclick: () => save(name, lists()[name]) }));
    });
  }

  // ── Tabs ───────────────────────────────────────────────────────────────────
  const TABS = ['history', 'memory', 'variables'];
  function selectTab(name) {
    for (const t of TABS) {
      $('tab-' + t).setAttribute('aria-selected', String(t === name));
      $('pane-' + t).hidden = t !== name;
    }
  }
  for (const t of TABS) $('tab-' + t).addEventListener('click', () => selectTab(t));
  $('pane-history').closest('.sidepanel').querySelector('.tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const i = TABS.findIndex((t) => $('tab-' + t).getAttribute('aria-selected') === 'true');
    const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    selectTab(next); $('tab-' + next).focus();
  });

  // ── History ────────────────────────────────────────────────────────────────
  // Entries in calculator syntax are drawn as 2D math (user request); the rest (Programmer bases, conversions,
  // Physics, dates) stay text. Markup is cached per text so re-rendering 500 entries stays cheap.
  const MATH_MODES = new Set(['standard', 'scientific', 'symbolic']);
  const mathCache = new Map(); // text -> MathLive markup, '' = can't draw (shown as text)
  function mathOrText(text, className, math) {
    const el = h('span', { className });
    let html = math ? mathCache.get(text) : '';
    if (html === undefined) {
      try { html = MathLive.convertLatexToMarkup(MathInput.toLatex(text)); } catch { html = ''; }
      mathCache.set(text, html);
    }
    if (html) { el.innerHTML = html; el.classList.add('hist-math'); el.title = text; } else el.textContent = text;
    return el;
  }
  function renderHistory() {
    // Keep only markup the history still shows (review 2026-12-02 #19: deleted, cleared and evicted entries stayed)
    const shown = new Set(history.flatMap((e) => [e.expr, e.result]));
    for (const text of mathCache.keys()) if (!shown.has(text)) mathCache.delete(text);
    $('historyEmpty').hidden = history.length > 0;
    $('historyClear').hidden = history.length === 0;
    $('historyList').replaceChildren(...history.map((it, i) => h('li', {},
      h('button', { className: 'entry', title: 'Reuse', onclick: () => Shell.recall(it) },
        h('span', { className: 'sub' }, mathOrText(it.expr, '', MATH_MODES.has(it.mode)), it.op === 'evaluate' ? ' =' : ''),
        mathOrText(it.result, 'main' + (it.result.length > 24 ? ' small' : ''), MATH_MODES.has(it.mode))),
      h('div', { className: 'item-actions' },
        h('button', { textContent: 'Delete', title: 'Delete this entry', onclick: () => { history.splice(i, 1); renderHistory(); save('history', history); } })))));
  }
  function addHistory(entry) {
    history.unshift({ ...entry, ts: Date.now() });
    history.length = Math.min(history.length, HISTORY_MAX);
    // The backend refuses files over 2 MB (big matrices in Symbolic entries): drop the oldest so saving never stops.
    // Sized once, then per dropped entry (it re-serialized everything per drop); the 100 KB margin covers indentation.
    let size = JSON.stringify(history, null, 1).length;
    while (history.length > 1 && size > 1_900_000) size -= JSON.stringify(history.pop(), null, 1).length;
    renderHistory();
    save('history', history);
  }
  function clearHistory() { history = []; renderHistory(); save('history', history); }
  $('historyClear').addEventListener('click', clearHistory);

  // ── Memory (MS, M+, M−, MR, MC) ───────────────────────────────────────────
  function renderMemory() {
    $('memoryEmpty').hidden = memory.length > 0;
    $('memoryClear').hidden = memory.length === 0;
    $('memoryList').replaceChildren(...memory.map((m, i) => h('li', {},
      h('button', { className: 'entry', title: 'Recall into the expression', onclick: () => Shell.insert(m.value) },
        h('span', { className: 'main' + (m.display.length > 24 ? ' small' : ''), textContent: m.display })),
      h('div', { className: 'item-actions' },
        h('button', { textContent: 'MC', title: 'Clear this item', onclick: () => memoryOp('clearOne', null, i) }),
        h('button', { textContent: 'M+', title: 'Add current value', onclick: () => memoryOp('add', Shell.current(), i) }),
        h('button', { textContent: 'M−', title: 'Subtract current value', onclick: () => memoryOp('subtract', Shell.current(), i) })))));
  }
  // op: store | add | subtract | recall | clear | clearOne. cur = { value, display } or null.
  // One at a time: M+ waits for Python, and a second M+ (or MC) during that wait used the old value or left a hole.
  // (With nothing waiting it starts at once, so MS, MC and MR take effect immediately as before.)
  let memoryWait = null; // the M+/M− waiting for Python, and anything queued behind it
  function memoryOp(op, cur, index = 0) {
    const run = () => doMemory(op, cur, index), tail = memoryWait;
    const done = (tail ? tail.then(run) : run())
      .then(() => { $('memoryError').textContent = ''; }, (e) => { $('memoryError').textContent = e?.message || String(e); });
    if (tail || op === 'add' || op === 'subtract') { memoryWait = done; done.then(() => { if (memoryWait === done) memoryWait = null; }); }
    return done;
  }
  async function doMemory(op, cur, index) {
    if (op === 'clear') memory = [];
    else if (op === 'clearOne') memory.splice(index, 1);
    else if (op === 'recall') { if (memory[index]) Shell.insert(memory[index].value); return; }
    else if (!cur) return;
    else if (op === 'store' || !memory.length) memory.unshift({ ...cur });
    else if (memory[index]) {
      const sign = op === 'add' ? '+' : '-';
      const r = await compute({ op: 'evaluate', expr: `(${memory[index].value}) ${sign} (${cur.value})` });
      memory[index] = { value: r.exact, display: r.numeric ?? r.exact };
    }
    renderMemory();
    save('memory', memory);
  }
  $('memoryClear').addEventListener('click', () => memoryOp('clear'));
  // A keypad mode's MC MR M+ M− MS row; current() = the mode's current value.
  const memoryRow = (current) => h('div', { className: 'memrow', role: 'group', 'aria-label': 'Memory' },
    ...[['MC', 'clear', 'Clear all memory (Ctrl+L)'], ['MR', 'recall', 'Memory recall (Ctrl+R)'], ['M+', 'add', 'Memory add (Ctrl+P)'],
      ['M−', 'subtract', 'Memory subtract (Ctrl+Q)'], ['MS', 'store', 'Memory store (Ctrl+M)']]
      .map(([label, op, title]) => h('button', { textContent: label, title, onclick: () => memoryOp(op, current()) })));

  // ── Variables (CRUD; validated by the helper: names, syntax, cycles) ─────
  function renderVariables() {
    $('varEmpty').hidden = variables.length > 0;
    $('varError').textContent = variables.length > VAR_MAX ? `Only the first ${VAR_MAX} of ${variables.length} variables are used: delete some` : $('varError').textContent;
    $('varList').replaceChildren(...variables.map((v) => {
      const p = previews[v.name];
      const del = h('button', { className: 'icon', title: 'Delete', onclick: () => deleteVariable(v.name) });
      del.setAttribute('aria-label', `Delete ${v.name}`);
      del.innerHTML = '<svg><use href="#i-close"/></svg>';
      return h('li', { className: 'var-row' },
        h('button', { className: 'entry', title: 'Edit', onclick: () => editVariable(v.name) },
          h('span', { className: 'main', textContent: `${v.name} = ${v.value}` }),
          h('span', { className: 'sub', textContent: p?.error ? '⚠ ' + p.error : p ? '= ' + p : '' })),
        del);
    }));
  }
  // All previews in one request from one snapshot (review 2026-12-02 #18: one call per variable, each carrying the
  // whole table); a refresh that a newer one overtook is dropped.
  let previewGen = 0;
  async function refreshPreviews() {
    const gen = ++previewGen, next = {};
    try {
      const r = await compute({ op: 'checkVars' });
      for (const p of r.previews) next[p.name] = p.error ? { error: p.error } : p.numeric ?? p.exact;
    } catch (e) { for (const v of variables) next[v.name] = { error: e.message || String(e) }; }
    if (gen !== previewGen) return;
    previews = next;
    renderVariables();
  }
  function editVariable(name) {
    const v = variables.find((x) => x.name === name);
    editing = name;
    $('varName').value = v.name; $('varValue').value = v.value;
    $('varSave').textContent = 'Save'; $('varCancel').hidden = false; $('varError').textContent = '';
    $('varValue').focus();
  }
  // A new variable with its value filled in, for the user to name (Constants without a conventional symbol)
  function newVariable(value) { resetForm(); $('varError').textContent = ''; $('varValue').value = value; $('varName').focus(); }
  function resetForm() {
    editing = null;
    $('varName').value = ''; $('varValue').value = '';
    $('varSave').textContent = 'Add'; $('varCancel').hidden = true;
  }
  // replace: the variable this save replaces (the form's Edit); null adds a new one. Only the form passes it:
  // Constants' "+ Variable" used to overwrite whatever variable happened to be open for editing.
  let savingVariable = false;
  async function saveVariable(name, value, replace = null) {
    name = name.trim(); value = value.trim();
    if (!name || !value) throw new Error('Enter a name and a value');
    if (savingVariable) throw new Error('Still checking the previous variable');
    if (name !== replace && variables.some((v) => v.name === name)) throw new Error(`'${name}' already exists. Edit it instead.`);
    // Checked against the list as it would be (review 2026-12-02 #13: the 501st was saved, then every calculation was refused)
    if (!variables.some((v) => v.name === replace) && variables.length >= VAR_MAX) throw new Error(`You can have up to ${VAR_MAX} variables: delete one first`);
    savingVariable = true;
    try {
      await compute({ op: 'checkVar', name, value, vars: variables.filter((v) => v.name !== replace).slice(0, VAR_MAX) }); // throws the helper's message
    } finally { savingVariable = false; }
    const i = variables.findIndex((v) => v.name === replace);
    if (i >= 0) variables[i] = { name, value }; else variables.push({ name, value });
    save('variables', variables);
    if (replace != null && replace === editing) resetForm(); // (an Add from elsewhere leaves a half-typed form alone)
    document.dispatchEvent(new Event('variableschange')); // graphs redraw with the new value
    await refreshPreviews();
  }
  function deleteVariable(name) {
    variables = variables.filter((v) => v.name !== name);
    if (editing === name) resetForm();
    refreshPreviews();
    document.dispatchEvent(new Event('variableschange'));
    return save('variables', variables);
  }
  $('varForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('varError').textContent = '';
    try { const was = editing; await saveVariable($('varName').value, $('varValue').value, was); if (was == null) resetForm(); }
    catch (err) { $('varError').textContent = err.message || String(err); }
  });
  $('varCancel').addEventListener('click', () => { resetForm(); $('varError').textContent = ''; });
  // Previews depend on number settings (precision, format, angle).
  document.addEventListener('settingschange', ({ detail }) => { if (!['skin', 'theme'].includes(detail)) refreshPreviews(); });

  const ready = Promise.all([tiny.api.call('loadData'), settingsReady]).then(([data]) => {
    // (entries of the wrong shape, from a hand-edited or damaged file, would break every later render)
    const str = (...v) => v.every((s) => typeof s === 'string');
    history = data.history.filter((e) => e && str(e.expr, e.result));
    memory = data.memory.filter((m) => m && str(m.value, m.display));
    variables = data.variables.filter((v) => v && str(v.name, v.value));
    for (const [name, text] of Object.entries(data.problems ?? {})) { statusEl(name).dataset.kind = 'load'; statusEl(name).textContent = text; }
    renderHistory(); renderMemory(); renderVariables();
    refreshPreviews(); // not awaited: the splash waits for this ready, and each preview is a Python call (they fill in once it's up)
  });

  return {
    ready, selectTab, addHistory, clearHistory, memoryOp, memoryRow, saveVariable, deleteVariable, editVariable, newVariable,
    ans: null,
    variables: () => variables.slice(0, VAR_MAX).map(({ name, value }) => ({ name, value })),
    get history() { return history; }, get memory() { return memory; }, get previews() { return previews; },
    get mathCacheSize() { return mathCache.size; },
  };
})();
