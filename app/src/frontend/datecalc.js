// Date calculation — Microsoft Calculator's scope: the difference between two dates, or add/subtract
// years, months and days. Calendar math is in UTC (no DST surprises); adding months clamps to the end
// of the month (31 Jan + 1 month = 28/29 Feb), like Windows.
const DateCalc = (() => {
  const DAY = 86400000;
  // Date.UTC maps years 0–99 to 1900–1999; setUTCFullYear doesn't.
  const utc = (y, m, d) => { const t = new Date(0); t.setUTCFullYear(y, m, d); return t.getTime(); };
  const MIN = utc(1, 0, 1), MAX = utc(9999, 11, 31);
  const parse = (iso) => { const [y, m, d] = iso.split('-').map(Number); return utc(y, m - 1, d); };
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const daysIn = (y, m) => new Date(utc(y, m + 1, 0)).getUTCDate();
  function addMonths(t, n) {
    const d = new Date(t), y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
    const ty = y + Math.floor(m / 12), tm = ((m % 12) + 12) % 12;
    return utc(ty, tm, Math.min(d.getUTCDate(), daysIn(ty, tm)));
  }
  // Whole months first (largest n with from + n months <= to), then weeks and days of what's left.
  function difference(a, b) {
    let [from, to] = a <= b ? [a, b] : [b, a];
    let months = Math.max(0, (new Date(to).getUTCFullYear() - new Date(from).getUTCFullYear()) * 12
      + new Date(to).getUTCMonth() - new Date(from).getUTCMonth() + 1);
    while (months > 0 && addMonths(from, months) > to) months--;
    const rest = Math.round((to - addMonths(from, months)) / DAY);
    return { years: Math.floor(months / 12), months: months % 12, weeks: Math.floor(rest / 7), days: rest % 7, total: Math.round((to - from) / DAY) };
  }
  const shift = (t, sign, { years = 0, months = 0, days = 0 }) => addMonths(t, sign * (years * 12 + months)) + sign * days * DAY;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  function describe(d) {
    if (d.total === 0) return 'Same dates';
    const parts = [['year', d.years], ['month', d.months], ['week', d.weeks], ['day', d.days]].filter(([, n]) => n).map(([w, n]) => plural(n, w));
    return parts.join(', ');
  }
  const longDate = (t) => new Intl.DateTimeFormat(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(t);

  // ── UI ─────────────────────────────────────────────────────────────────────
  const section = h('section', { className: 'mode datecalc', hidden: true });
  section.dataset.mode = 'date';
  $('content').append(section);
  const kind = h('select', { id: 'dtKind', 'aria-label': 'Calculation' }, new Option('Difference between dates', 'diff'), new Option('Add or subtract days', 'add'));
  const date = (id, label) => h('label', { className: 'dt-field' }, label, h('input', { id, type: 'date', required: true }));
  const num = (id, label) => h('label', { className: 'dt-field dt-num' }, label, h('input', { id, type: 'number', min: 0, max: 999, value: 0, inputMode: 'numeric' }));
  const radio = (value, label, checked) => h('label', { className: 'dt-radio' }, h('input', { type: 'radio', name: 'dtOp', value, checked }), label);
  const diffBox = h('div', { className: 'dt-group' }, date('dtFrom', 'From'), date('dtTo', 'To'));
  const addBox = h('div', { className: 'dt-group', hidden: true }, date('dtStart', 'From'),
    h('div', { className: 'dt-ops' }, radio('add', 'Add', true), radio('sub', 'Subtract', false)),
    h('div', { className: 'dt-nums' }, num('dtYears', 'Years'), num('dtMonths', 'Months'), num('dtDays', 'Days')));
  const out = h('div', { className: 'dt-result', 'aria-live': 'polite' }, h('div', { className: 'sy-head', id: 'dtLabel' }), h('div', { id: 'dtMain', className: 'dt-main' }), h('div', { id: 'dtSub', className: 'muted' }));
  section.append(h('div', { className: 'dt-card' }, kind, diffBox, addBox, out));

  let current = null;
  const now = new Date(), today = iso(utc(now.getFullYear(), now.getMonth(), now.getDate()));
  for (const id of ['dtFrom', 'dtTo', 'dtStart']) $(id).value = today;

  function update() {
    const diff = kind.value === 'diff';
    diffBox.hidden = !diff; addBox.hidden = diff;
    if (diff) {
      if (!$('dtFrom').value || !$('dtTo').value) { // a cleared date: no answer, nothing for memory (review 2026-12-02 #14)
        current = null; $('dtMain').textContent = ''; $('dtSub').textContent = ''; return;
      }
      const d = difference(parse($('dtFrom').value), parse($('dtTo').value));
      $('dtLabel').textContent = 'Difference';
      $('dtMain').textContent = describe(d);
      $('dtSub').textContent = d.total && (d.years || d.months || d.weeks) ? plural(d.total, 'day') : '';
      current = { value: String(d.total), display: plural(d.total, 'day') };
    } else {
      if (!$('dtStart').value) { current = null; $('dtMain').textContent = ''; $('dtSub').textContent = ''; return; }
      const n = (id) => Math.min(999, Math.max(0, Math.trunc(Number($(id).value) || 0)));
      const sign = section.querySelector('input[name="dtOp"]:checked').value === 'sub' ? -1 : 1;
      const t = shift(parse($('dtStart').value), sign, { years: n('dtYears'), months: n('dtMonths'), days: n('dtDays') });
      $('dtLabel').textContent = 'Date';
      $('dtMain').textContent = Number.isFinite(t) && t >= MIN && t <= MAX ? longDate(t) : 'Date out of range';
      $('dtMain').dataset.iso = Number.isFinite(t) ? iso(t) : '';
      $('dtSub').textContent = '';
      current = null;
    }
    tiny.store.set('dateKind', kind.value);
  }
  section.addEventListener('input', update);
  const ready = tiny.store.get('dateKind').then((k) => { if (k === 'add' || k === 'diff') kind.value = k; update(); });

  return {
    section, ready,
    set(values) { for (const [id, v] of Object.entries(values)) { if (id === 'op') section.querySelector(`input[value="${v}"]`).checked = true; else $(id).value = v; } update(); },
    current: () => current,
    onShow: () => (kind.value === 'diff' ? $('dtFrom') : $('dtStart')).focus(),
  };
})();
