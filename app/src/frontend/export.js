// Export History, Memory and Variables (File menu): PDF (WebView2 print to PDF of a print-only report,
// vector text), Markdown, Excel (.xlsx built by app/resources/python/xlsx.py on the standard library).
const Export = (() => {
  const KINDS = { pdf: 'PDF', md: 'Markdown', xlsx: 'Excel' };
  const stamp = (ts) => (ts ? new Date(ts).toLocaleString() : '');

  function data() {
    const modeName = (id) => Shell.MODES.find((m) => m.id === id)?.name ?? id ?? '';
    const preview = (name) => { const p = Panel.previews[name]; return p?.error ? '⚠ ' + p.error : p ?? ''; };
    return {
      title: `${BRAND.product} — history`,
      exported: new Date().toLocaleString(),
      sheets: [
        // text: columns Excel must keep as written (an expression or definition like 001011 or 2^53+1 isn't a number)
        { name: 'History', header: ['Mode', 'Expression', 'Result', 'Time'], text: [0, 1, 3],
          rows: Panel.history.map((e) => [modeName(e.mode), e.expr ?? '', e.result ?? '', stamp(e.ts)]) },
        { name: 'Memory', header: ['Value'], rows: Panel.memory.map((m) => [m.display ?? m.value ?? '']) },
        { name: 'Variables', header: ['Name', 'Definition', 'Value'], text: [0, 1], rows: Panel.variables().map((v) => [v.name, v.value, preview(v.name)]) },
      ],
    };
  }

  // Markdown table cells: escape the pipe and backslash, keep line breaks inside the cell.
  const cell = (s) => String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
  function markdown(d) {
    const out = [`# ${d.title}`, '', `Exported ${d.exported}`];
    for (const s of d.sheets) {
      out.push('', `## ${s.name}`, '');
      if (!s.rows.length) { out.push('_(empty)_'); continue; }
      out.push(`| ${s.header.join(' | ')} |`, `|${s.header.map(() => ' --- |').join('')}`);
      for (const r of s.rows) out.push(`| ${r.map(cell).join(' | ')} |`);
    }
    return out.join('\n') + '\n';
  }

  function fillReport(d) {
    $('report').replaceChildren(h('h1', { textContent: d.title }), h('p', { className: 'muted', textContent: 'Exported ' + d.exported }),
      ...d.sheets.flatMap((s) => [h('h2', { textContent: s.name }), s.rows.length
        ? h('table', {}, h('thead', {}, h('tr', {}, ...s.header.map((t) => h('th', { textContent: t })))),
          h('tbody', {}, ...s.rows.map((r) => h('tr', {}, ...r.map((c) => h('td', { textContent: c }))))))
        : h('p', { className: 'muted', textContent: '(empty)' })]));
  }

  // path: from the save dialog, or given (tests). Returns the path written, or null if cancelled.
  async function run(kind, path) {
    if (!KINDS[kind]) throw new Error('Unknown export format');
    path ??= await tiny.dialog.saveFile({ types: [kind], name: `${BRAND.product} history.${kind}` });
    if (!path) return null;
    if (!path.toLowerCase().endsWith('.' + kind)) path += '.' + kind;
    const d = data();
    if (kind === 'md') await tiny.api.call('writeExport', { path, text: markdown(d) });
    else if (kind === 'xlsx') {
      const r = await compute({ op: 'xlsx', expr: '', sheets: d.sheets.map((s) => ({ name: s.name, rows: [s.header, ...s.rows].map((row) => row.map(String)),
        text_columns: s.text ?? [] })) });
      await tiny.api.call('writeExport', { path, b64: r.b64 });
    } else {
      fillReport(d);
      try { await tiny.win.printToPDF(path); } finally { $('report').replaceChildren(); }
    }
    return path;
  }

  tiny.menu.on((id) => {
    const kind = id.startsWith('export-') ? id.slice(7) : null;
    if (KINDS[kind]) run(kind).catch((e) => tiny.dialog.alert(`${KINDS[kind]} export failed`, e.message || String(e)));
  });

  return { run, markdown };
})();
