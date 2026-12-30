// One page for every branch under Schools (CONTRACT 10.4): #/branch/<area>. The columns come from fields.js.
import * as store from '../store.js';
import { h, fill, button, field, select, arabic, number, shownValue, assignedName, stepName, empty, toast, keepFocus } from '../ui.js';
import { t, addWords } from '../words.js';
import words from '../words/branch.js';
import listWords from '../words/list.js';
import { FIELDS, valueOf, blank, shelterNow } from '../fields.js';
import { columns as sheetColumns, writeXlsx, asDate, headerFor } from '../xlsx.js';

addWords(listWords); // columns, sorting and the empty list are worded as on All schools
addWords(words);

export const needs = ['facts', 'records', 'phones', 'partners', 'cdr', 'lots'];
export const css = ['list', 'branch'];

const PAGE = 100;
// The columns shown at first, at most 9. Read-only copies and old aliases are left to the Columns button.
const FIRST = {
  identity: ['type', 'level', 'director', 'director_tel', 'school_tel', 'town', 'district', 'legal', 'status', 'mcluster', 'lang'],
  buildings: ['own', 'rentStatus', 'rent', 'area', 'cap_m'],
  rooms: ['floors', 'rm_class', 'rm_lab', 'rm_teachers', 'rm_admin', 'rm_bath', 'rm_bath_acc', 'pg_covered', 'pg_open'],
  wash: ['ramp', 'toilet', 'lift', 'ws_toilets', 'ws_handwash', 'ws_sewage', 'ws_note'],
  energy: ['gen', 'gen_kva', 'gen_state', 'solar', 'solar_kwp', 'solar_state', 'ro', 'ro_state', 'water_src'],
  damage: ['damage', 'decision', 'dm_cdr', 'dm_mehe', 'dm_upd', 'structural', 'assessed25', 'consultant', 'assess'],
  shelter: ['shelterNow', 'shelter26', 'idp', 'x.shelter_capacity', 'sh24', 'sh26_list', 'sh_nolonger', 'decom', 'x.total_idps'],
  students: ['students_am', 'students_pm', 'students', 'students_src', 'staff', 'reopened', 'x.grade12_students', 'x.cerd_afternoon'],
  equipment: ['desktops', 'laptops', 'tablets', 'internet', 'labPcs', 'labPcsWorking', 'x.connectivity', 'x.hybrid', 'x.stem'],
  works: ['works', 'x.school_works', 'x.rehab_2023_2024', 'x.negotiation_outcome', 'x.emergency_list', 'x.status_2'],
  costs: ['c_total', 'c_war', 'c_func', 'c_bbb', 'c_ts', 'c_tw', 'cost_s2r2', 'costOverride', 'fundStatus'],
  notes: ['notes', 'notes_m', 'remarks', 'x.remarks_ar', 'x.remarks_sheet', 'x.comments'],
  assignments: ['who', 'impl', 'status', 'next', 'wait', 'scope', 'amount', 'date', 'fund'],
};
const BASICS = ['cerd', 'name', 'gov', 'caza']; // the first column and the filters
const NUMBERS = ['int', 'decimal', 'money'];
const kept = new Map(); // branch -> filters, sorting and page, for the way back from a school

export function render(el, ctx) {
  const branch = ctx.param, assign = branch === 'assignments';
  const area = store.AREAS.find((a) => a.id === branch);
  const state = kept.get(branch) || kept.set(branch, { q: '', gov: '', caza: '', show: '', sort: 'name', down: false, page: 0, scroll: null }).get(branch);
  const canEdit = !assign && (ctx.canEdit || (branch === 'identity' && ctx.can('phones', 2)));
  el.classList.add('branch');

  // ---- the columns
  const unit = (f) => (f.unit && f.type !== 'money' && f.unit !== '°' ? ' (' + f.unit + ')' : '');
  const fields = assign ? [] : FIELDS.filter((f) => (f.section === branch || f.area === branch || (branch === 'identity' && f.section === 'phones'))
    && ctx.can(f.area) && !BASICS.includes(f.id));
  const fieldColumn = (f) => ({
    id: f.id, field: f, label: f.label + unit(f), num: NUMBERS.includes(f.type), long: f.type === 'longtext',
    value: (r) => (f.id === 'shelterNow' ? shelterNow(r.s) : valueOf(f, r.s)),
    text: (v) => (f.type === 'list' && Array.isArray(v) ? t('school.records', { n: v.length }) : shownValue({ ...f, emptyLabel: null }, v)),
  });
  const aColumn = (id, value, more) => ({ id, label: t('branch.a.' + id), value: (r) => (r.a ? value(r) : null), text: (v) => (typeof v === 'number' ? number(v) : String(v)), ...more });
  const columns = assign ? [
    aColumn('who', (r) => assignedName(r.a)),
    aColumn('impl', (r) => r.raw.impl),
    aColumn('status', (r) => r.a.status),
    aColumn('next', (r) => (r.p.step ? stepName(r.p.step) : t('tracker.allDone'))),
    aColumn('wait', (r) => (r.p.waiting ? r.p.wait : null), { num: true }),
    aColumn('scope', (r) => r.raw.scope, { long: true }),
    aColumn('amount', (r) => (Number(r.raw.amount) > 0 ? Number(r.raw.amount) : null), { num: true, text: (v) => '$' + number(v) }),
    aColumn('date', (r) => r.raw.date, { text: (v) => shownValue({ type: 'date' }, v) }),
    aColumn('fund', (r) => r.raw.fund),
    aColumn('contractor', (r) => r.raw.contractor),
    aColumn('batch', (r) => r.raw.batch),
    aColumn('lot', (r) => r.raw.lot),
  ] : fields.map(fieldColumn);
  const byId = new Map(columns.map((c) => [c.id, c]));
  const usual = (FIRST[branch] || []).filter((id) => byId.has(id)).slice(0, 9);
  const colsKey = 'fmu.branch.' + ctx.user.id + '.' + branch;
  let cols = usual;
  try { const saved = JSON.parse(localStorage.getItem(colsKey)); if (Array.isArray(saved)) cols = saved.filter((id) => byId.has(id)); } catch { /* the usual ones */ }

  // ---- the rows: one per school, or one per assignment. Built again only when the data changes.
  let all = null, present = null;
  function build() {
    const schools = [...store.schoolsById().values()];
    // Old copies are offered only when they hold something.
    present = new Set(columns.filter((c) => !c.field?.alias || schools.some((s) => !blank(valueOf(c.field, s)))).map((c) => c.id));
    const by = new Map();
    if (assign) for (const r of [...store.assignments(), ...store.cdrAssignments()]) (by.get(r.cerd) || by.set(r.cerd, []).get(r.cerd)).push(r);
    all = [];
    for (const s of schools) {
      const base = { s, key: store.fold(s.cerd + ' ' + s.name) };
      if (assign) {
        const mine = by.get(s.cerd);
        if (!mine) all.push({ ...base, recorded: false });
        else for (const r of mine) all.push({ ...base, a: r.a, raw: r.raw, p: store.progress(r.a), recorded: true });
      } else all.push({ ...base, recorded: fields.some((f) => !blank(valueOf(f, s))) });
    }
  }

  // ---- filter bar, built once so that typing is never interrupted
  const changed = () => { state.page = 0; draw(); };
  const boxes = {};
  const box = (key, label, node, event = 'change') => {
    node.value = state[key];
    node.addEventListener(event, () => { state[key] = node.value; if (key === 'gov') state.caza = ''; changed(); });
    boxes[key] = node;
    return field(label, node);
  };
  const search = h('input', { type: 'search', autocomplete: 'off', dir: 'auto', placeholder: t('common.searchSchools') });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); results.querySelector('tbody a')?.focus(); } });
  const filterToggle = button(t('tracker.filters'), { class: 'filter-toggle', 'aria-expanded': 'false', 'aria-controls': 'branch-set', onclick: () => filterToggle.setAttribute('aria-expanded', String(filterSet.classList.toggle('open'))) });
  const filterSet = h('div', { class: 'filter-set', id: 'branch-set' }, h('div', { class: 'filters' },
    box('gov', t('fields.gov'), h('select', null)), box('caza', t('fields.caza'), h('select', null)),
    box('show', t('branch.show'), select([['', t('branch.showAll')], ['missing', t('branch.showMissing')], ['recorded', t('branch.showRecorded')]], ''))));
  const count = h('p', { class: 'count' }), noneCount = h('p', { class: 'none-count' });
  const results = h('div', { class: 'results slist branch-list' });

  // ---- the columns menu and sorting
  const columnsMenu = h('div', { class: 'menu columns-menu', id: 'branch-columns', popover: 'auto', 'aria-label': t('list.columns') });
  columnsMenu.addEventListener('toggle', (e) => { if (e.newState === 'open') drawColumns(); });
  const keepCols = (next) => {
    cols = next;
    try { localStorage.setItem(colsKey, JSON.stringify(cols)); } catch { /* not remembered */ }
    draw();
  };
  function drawColumns() {
    fill(columnsMenu, h('p', { class: 'hint' }, t('branch.columnsHint')),
      button(t('list.defaults'), { onclick: () => { keepCols(usual); drawColumns(); } }),
      h('fieldset', null, h('legend', null, area.title), columns.filter((c) => present.has(c.id)).map((c) => h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: cols.includes(c.id), onchange: (e) => keepCols(e.target.checked ? [...cols, c.id] : cols.filter((x) => x !== c.id)) }),
        h('span', null, c.label)))));
  }
  const shownCols = () => cols.filter((id) => present.has(id)).map((id) => byId.get(id));
  const nameCol = { id: 'name', label: t('branch.school'), value: (r) => r.s.name };
  const sortBox = h('select', null);
  sortBox.addEventListener('change', () => { state.sort = sortBox.value; state.down = false; changed(); });
  const reverseButton = button('↕', { 'aria-label': t('list.reverse'), title: t('list.reverse'), onclick: () => { state.down = !state.down; changed(); } });

  el.append(
    h('div', { class: 'phead' }, h('h1', null, area.title), h('div', { class: 'actions' },
      canEdit && ctx.can('excel', 2) ? h('a', { class: 'btn', href: '#/imports' }, t('branch.fill')) : null,
      assign && ctx.can('tracker') ? h('a', { class: 'btn', href: '#/tracker' }, t('branch.tracker')) : null,
      ctx.can('excel') ? button(t('branch.export'), { onclick: (e) => exportExcel(e.currentTarget) }) : null)),
    h('p', { class: 'about' }, t('branch.about.' + branch), ' ', t('branch.press')),
    h('div', { class: 'searchrow' }, box('q', t('common.search'), search, 'input'), filterToggle),
    filterSet,
    h('div', { class: 'listhead' }, h('div', { class: 'counts', role: 'status' }, count, noneCount), h('div', { class: 'tools' },
      h('label', { class: 'sortby' }, h('span', null, t('list.sortBy')), sortBox), reverseButton,
      button(t('list.columns'), { popovertarget: 'branch-columns' }))),
    columnsMenu, results);

  // ---- drawing
  function options(node, values, key) {
    const list = [...new Set(values.filter(Boolean))].sort(store.compare);
    if (state[key] && !list.includes(state[key])) list.push(state[key]);
    const sig = JSON.stringify(list);
    if (node.dataset.sig !== sig) {
      node.dataset.sig = sig;
      fill(node, h('option', { value: '' }, t('list.any')), list.map((v) => h('option', { value: v }, v)));
    }
    node.value = state[key];
  }

  let rows = [];
  function sorted(list) {
    const col = state.sort === 'name' || !byId.has(state.sort) ? nameCol : byId.get(state.sort);
    const sortable = (v) => (Array.isArray(v) ? v.length || null : v);
    const keyed = list.map((r) => [sortable(col.value(r)), r]);
    // Rows without the value come last, in either direction.
    keyed.sort(([a, x], [b, y]) => (blank(a) - blank(b))
      || (blank(a) ? 0 : (state.down ? -1 : 1) * (typeof a === 'number' && typeof b === 'number' ? a - b : store.compare(String(a), String(b))))
      || store.compare(x.s.cerd, y.s.cerd));
    return keyed.map(([, r]) => r);
  }

  const distinct = (list) => new Set(list.map((r) => r.s.cerd)).size;
  function draw() {
    if (!all) build();
    options(boxes.gov, all.map((r) => r.s.gov), 'gov');
    options(boxes.caza, all.filter((r) => !state.gov || r.s.gov === state.gov).map((r) => r.s.caza), 'caza');
    const q = store.fold(state.q).trim();
    const base = all.filter((r) => (!q || r.key.includes(q)) && (!state.gov || r.s.gov === state.gov) && (!state.caza || r.s.caza === state.caza));
    rows = sorted(state.show ? base.filter((r) => r.recorded === (state.show === 'recorded')) : base);
    keepFocus(el, () => {
      const choices = [nameCol, ...shownCols()];
      fill(sortBox, choices.map((c) => h('option', { value: c.id }, c.label)));
      sortBox.value = choices.some((c) => c.id === state.sort) ? state.sort : 'name';
      fill(count, t('common.school', { n: number(distinct(rows)) }), assign ? ', ' + t('branch.assignmentCount', { n: rows.filter((r) => r.a).length }) : null);
      fill(noneCount, t(assign ? 'branch.noneAssigned' : 'branch.none', { n: number(base.filter((r) => !r.recorded).length), total: number(distinct(base)) }));
      drawRows();
    });
  }

  function clear() {
    for (const k of ['q', 'gov', 'caza', 'show']) { state[k] = ''; boxes[k].value = ''; }
    changed();
    search.focus();
  }

  const hrefOf = (s) => '#/school/' + encodeURIComponent(s.cerd) + '/' + branch;
  async function edit(s, opener) {
    (await import('./school.js')).openSection(s.cerd, branch, null, opener);
  }

  let drawing = 0;
  function drawRows() {
    drawing++;
    if (!rows.length) {
      fill(results, empty(store.schoolsById().size ? t('list.empty') : t('states.noResults'), button(t('common.clearFilters'), { onclick: clear })));
      return;
    }
    state.page = Math.max(0, Math.min(state.page, Math.ceil(rows.length / PAGE) - 1));
    const page = state.page, shown = rows.slice(page * PAGE, (page + 1) * PAGE);
    const chosen = shownCols();
    const head = (c, cls) => h('th', { scope: 'col', role: 'columnheader', 'aria-sort': state.sort === c.id ? (state.down ? 'descending' : 'ascending') : null, class: cls || (c.num ? 'num' : null) },
      h('button', { type: 'button', class: 'sort', 'data-focus': 'sort-' + c.id, onclick: () => { state.down = state.sort === c.id && !state.down; state.sort = c.id; changed(); } },
        c.label, state.sort === c.id ? h('span', { 'aria-hidden': 'true' }, state.down ? ' ▼' : ' ▲') : null));
    const go = (by) => { state.page += by; draw(); results.scrollIntoView({ block: 'start' }); results.querySelector('tbody a')?.focus(); };
    const was = results.querySelector('.scroll');
    const at = was && was.dataset.page === String(page) ? [was.scrollTop, was.scrollLeft] : null;
    const scroll = h('div', { class: 'scroll', 'data-page': String(page), role: 'region', tabindex: '0', 'aria-label': t('branch.table', { title: area.title }), 'data-focus': 'table' },
      h('table', { class: 'sl', role: 'table', 'aria-label': area.title },
        h('thead', null, h('tr', { role: 'row' }, head(nameCol, 'c-name'), chosen.map((c) => head(c)),
          canEdit ? h('th', { class: 'c-edit', role: 'columnheader' }, h('span', { class: 'sr' }, t('branch.actions'))) : null)),
        h('tbody', null)));
    fill(results, scroll,
      rows.length > PAGE ? h('nav', { class: 'pager', 'aria-label': t('tracker.pages') },
        button(t('tracker.previous'), { 'data-focus': 'prev', disabled: page === 0, onclick: () => go(-1) }),
        h('span', null, t('tracker.range', { from: number(page * PAGE + 1), to: number(page * PAGE + shown.length), total: number(rows.length) })),
        button(t('tracker.next'), { 'data-focus': 'next', disabled: (page + 1) * PAGE >= rows.length, onclick: () => go(1) })) : null);
    const body = scroll.querySelector('tbody');
    const cell = (c, r) => {
      const v = c.value(r);
      if (blank(v)) return h('td', { role: 'cell', 'data-label': c.label, class: 'none' + (c.num ? ' num' : '') }, t('common.notRecorded'));
      const text = c.text(v);
      return h('td', { role: 'cell', 'data-label': c.label, class: c.num ? 'num' : c.long ? 'c-long' : null },
        c.field?.type === 'link' && /^https:\/\/\S+$/i.test(v) ? h('a', { href: v, target: '_blank', rel: 'noopener noreferrer' }, t('school.openLink'), h('span', { class: 'sr' }, ' (' + t('school.newTab') + ')'))
          : arabic(text, 'span', c.long ? { title: text } : {}));
    };
    let last = '';
    const row = (r, i) => {
      const s = r.s, mark = s.cerd + (r.a ? '-' + r.a.id : '');
      return h('tr', { role: 'row' },
        h('td', { class: 'c-name', role: 'cell' },
          h('a', { href: hrefOf(s), 'data-focus': 'school-' + mark, onclick: () => { state.scroll = [window.scrollY, scroll.scrollTop]; } }, arabic(s.name || t('tracker.cerd', { cerd: s.cerd }), 'b')),
          h('small', null, t('tracker.cerd', { cerd: s.cerd }), s.caza ? [', ', arabic(s.caza)] : null)),
        !r.recorded ? (chosen.length ? h('td', { role: 'cell', class: 'c-none', colspan: chosen.length }, t('common.notRecorded')) : null) : chosen.map((c) => cell(c, r)),
        canEdit ? h('td', { class: 'c-edit', role: 'cell' }, button(t('branch.edit'), { 'data-focus': 'edit-' + s.cerd, 'aria-label': t('branch.editOf', { school: s.name || s.cerd }), onclick: (e) => edit(s, e.currentTarget) })) : null);
    };
    // A few rows at once, the rest right after, unless someone is working inside the rows.
    const now = at || state.scroll || document.activeElement?.closest?.('.sl tbody') ? shown.length : 14;
    body.append(...shown.slice(0, now).map(row));
    if (at) [scroll.scrollTop, scroll.scrollLeft] = at;
    const mine = ++drawing;
    if (now < shown.length) requestAnimationFrame(() => setTimeout(() => { if (mine === drawing) body.append(...shown.slice(now).map(row)); }));
  }

  // ---- export: the rows on this page (all pages of them), every column of the branch, under the headers the import knows.
  function sheets() {
    const basic = [['CERD', (r) => r.s.cerd], ...['name', 'gov', 'caza'].map((k) => [headerFor(k), (r) => r.s[k]])];
    if (assign) {
      // marked, so that the import never takes an assignment's status or date for the school's
      const out = [[...basic.map(([head]) => head), ...columns.map((c) => t('branch.ofAssignment', { name: c.label }))]];
      for (const r of rows) out.push([...basic.map(([, v]) => v(r)), ...columns.map((c) => { const v = c.value(r); return c.id === 'date' && v ? asDate(v) : v ?? ''; })]);
      return [{ name: area.title, rows: out }];
    }
    const list = [...basic];
    for (const f of fields) {
      if (!present.has(f.id)) continue;
      if (f.type === 'list') {
        const kind = f.id === 'assess' ? 'a' : 'w', most = Math.max(f.id === 'assess' ? 2 : 6, ...rows.map((r) => r.s[f.id]?.length || 0));
        for (const c of sheetColumns(most, most).filter((c) => c.kind === kind && c.n <= most)) {
          list.push([c.header, (r) => { const v = r.s[f.id]?.[c.n - 1]?.[c.part]; return c.part === 'date' && v ? asDate(v) : v ?? ''; }]);
        }
        continue;
      }
      list.push([headerFor(f.id), (r) => { const v = f.id === 'shelterNow' ? shelterNow(r.s) : valueOf(f, r.s); return v === null ? '' : f.labels?.[v] || (f.type === 'date' ? asDate(v) : typeof v === 'object' ? JSON.stringify(v) : v); }]);
    }
    return [{ name: area.title, rows: [list.map(([head]) => head), ...rows.map((r) => list.map(([, v]) => v(r)))] }];
  }
  async function exportExcel(go) {
    go.disabled = true;
    try {
      const url = URL.createObjectURL(await writeXlsx(sheets(), { compress: true }));
      const a = h('a', { href: url, download: `mehe-${branch}-${store.today()}.xlsx` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      toast(t(assign ? 'branch.exportedRows' : 'branch.exported', { n: rows.length }));
    } catch { toast(t('branch.exportFailed'), true); }
    go.disabled = false;
  }

  draw();
  // Back from a school: the same place in the list.
  if (state.scroll) {
    const [y, inner] = state.scroll;
    requestAnimationFrame(() => { window.scrollTo(0, y); const box2 = results.querySelector('.scroll'); if (box2) box2.scrollTop = inner; state.scroll = null; });
  }
  // Several files can arrive together: drawn once for all of them.
  let waiting = 0;
  return { update: () => { all = null; if (!waiting) waiting = requestAnimationFrame(() => { waiting = 0; if (el.isConnected) draw(); }); } };
}
