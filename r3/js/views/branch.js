// One page for every tab under Schools (CONTRACT 10.4, 11): #/branch/<tab>. The columns come from fields.js and survey.js.
import * as store from '../store.js';
import { h, fill, button, field, select, arabic, number, shownValue, assignedName, stepName, empty, toast, keepFocus } from '../ui.js';
import { t, addWords } from '../words.js';
import words from '../words/branch.js';
import listWords from '../words/list.js';
import { FIELDS, valueOf, blank, shelterNow } from '../fields.js';
import { SURVEY_FIELDS, PARTS, NOT_ASKED, COUNTS, formOf, lineOf } from '../survey.js';
import { columns as sheetColumns, writeXlsx, asDate, headerFor } from '../xlsx.js';

addWords(listWords); // columns, sorting and the empty list are worded as on All schools
addWords(words);

export const needs = ['facts', 'records', 'phones', 'partners', 'cdr', 'lots', 'survey', 'docs'];
export const css = ['list', 'branch'];

const PAGE = 100;
// The columns shown at first, at most 9. Read-only copies and old aliases are left to the Columns button.
const FIRST = {
  identity: ['type', 'level', 'director', 'director_tel', 'school_tel', 'town', 'district', 'legal', 'status', 'mcluster', 'lang'],
  buildings: ['own', 'rentStatus', 'rent_now', 'rent_ask', 'rent_agreed', 'rent_end', 'documents'],
  rooms: ['sv.cls_used', 'sv.cls_unused', 'floors', 'rm_class', 'rm_lab', 'rm_bath', 'rm_bath_acc', 'pg_covered', 'pg_open'],
  furniture: ['desk2', 'table', 'board'].flatMap((line) => COUNTS.map((c) => 'sq.' + line + '.' + c)),
  equipment: ['sv.net', ...['laptop', 'tablet'].flatMap((line) => COUNTS.map((c) => 'sq.' + line + '.' + c))],
  labs: ['sv.lab', 'sv.lab_pcs', 'sv.lab_net', 'sv.bio', 'sv.chem', 'sv.phys', 'sv.library', 'sv.books'],
  wash: ['ramp', 'toilet', 'lift', 'ws_toilets', 'ws_handwash', 'ws_sewage', 'ws_note'],
  energy: ['sv.gen', 'sv.gen_ok', 'sv.sol', 'sv.sol_state', 'gen_kva', 'solar_kwp', 'ro'],
  damage: ['damage', 'decision', 'dm_cdr', 'dm_mehe', 'dm_upd', 'structural', 'assessed25', 'consultant', 'assess'],
  shelter: ['shelterNow', 'shelter26', 'idp', 'x.shelter_capacity', 'sh24', 'sh26_list', 'sh_nolonger', 'decom', 'x.total_idps'],
  students: ['students_am', 'students_pm', 'students', 'students_src', 'staff', 'reopened', 'x.grade12_students', 'x.cerd_afternoon'],
  works: ['works', 'x.school_works', 'x.rehab_2023_2024', 'x.emergency_list', 'x.status_2'],
  costs: ['c_total', 'c_war', 'c_func', 'c_bbb', 'c_ts', 'c_tw', 'cost_s2r2', 'costOverride', 'fundStatus'],
  notes: ['notes', 'notes_m', 'remarks', 'x.remarks_ar', 'x.remarks_sheet', 'x.comments'],
  assignments: ['who', 'impl', 'status', 'next', 'wait', 'scope', 'amount', 'date', 'fund'],
};
const BASICS = ['cerd', 'name', 'gov', 'caza']; // the first column and the filters
const NUMBERS = ['int', 'decimal', 'money'];
const SURVEY_ONLY = ['furniture', 'labs']; // nothing to edit there
const BUILDING_DOCS = ['contract', 'deed', 'permit'];
const HEADS = { rent_now: t('branch.heads.now'), rent_ask: t('branch.heads.ask'), rent_agreed: t('branch.heads.agreed'), 'sv.sol_state': t('branch.heads.solar') };
const RENT = ['rentStatus', 'rent_now', 'rent_ask', 'rent_agreed', 'rent_end']; // an owned school has no rent
const noValue = (v) => blank(v) || v === NOT_ASKED;
const tenureOf = (s) => store.file('records.json')[s.cerd]?.tenure || {};
const ownOf = (s) => tenureOf(s).own || s.own || '';
const kept = new Map(); // tab -> sorting, page and its own filters, for the way back from a school
const shared = { user: '', q: '', gov: '', caza: '', cluster: '', level: '' }; // stay from tab to tab
const SHARED = ['q', 'gov', 'caza', 'cluster', 'level'];

export function render(el, ctx) {
  const branch = ctx.param, assign = branch === 'assignments', buildings = branch === 'buildings';
  const group = store.GROUPS.find((g) => g.tabs.some((x) => x.id === branch)), tab = group.tabs.find((x) => x.id === branch);
  if (shared.user !== ctx.user.id) { kept.clear(); Object.assign(shared, { user: ctx.user.id, q: '', gov: '', caza: '', cluster: '', level: '' }); }
  const state = kept.get(branch) || kept.set(branch, { show: '', own: '', rent: '', ends: '', sort: 'name', down: false, page: 0, scroll: null, seen: '' }).get(branch);
  const stateOf = (key) => (SHARED.includes(key) ? shared : state);
  const sharedNow = () => JSON.stringify(SHARED.map((k) => shared[k]));
  // Filters changed on another tab: from the first page again.
  if (state.seen !== sharedNow()) { state.page = 0; state.scroll = null; state.seen = sharedNow(); }
  const canEdit = !assign && !SURVEY_ONLY.includes(branch) && (ctx.canEdit || (branch === 'identity' && ctx.can('phones', 2)));
  el.classList.add('branch');

  // ---- the columns
  const unit = (f) => (f.unit && f.type !== 'money' && f.unit !== '°' ? ' (' + f.unit + ')' : '');
  const fields = assign ? [] : [...FIELDS.filter((f) => f.section === branch || f.area === branch || (branch === 'identity' && f.section === 'phones')),
    ...SURVEY_FIELDS.filter((f) => f.section === branch)].filter((f) => ctx.can(f.area) && !BASICS.includes(f.id));
  const fieldColumn = (f) => ({
    id: f.id, field: f, label: f.label + unit(f), num: NUMBERS.includes(f.type), long: f.type === 'longtext', group: f.group, short: f.group ? f.short : null, over: f.answer ? t('branch.survey') : f.group,
    value: (r) => (f.id === 'shelterNow' ? shelterNow(r.s) : valueOf(f, r.s)),
    // the ownership recorded by the old dashboard counts first; the export keeps the fact, for the way back in
    shown: f.id === 'own' ? (r) => ownOf(r.s) : null,
    text: (v) => (f.type === 'list' && Array.isArray(v) ? t('school.records', { n: v.length }) : f.plain ? String(v) : shownValue({ ...f, emptyLabel: null }, v)),
  });
  // Files about a school's building: how many, or that there is none.
  const docsOf = (cerd) => (store.file('docs.json')[cerd] || []).filter((d) => BUILDING_DOCS.includes(d.type)).length;
  const documents = { id: 'documents', label: t('branch.documents'), value: (r) => (store.documents() ? docsOf(r.s.cerd) : t('branch.notConnected')), text: (v) => (typeof v !== 'number' ? v : v ? t('branch.files', { n: v }) : t('branch.missing')) };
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
  ] : [...fields.map(fieldColumn), ...(buildings ? [documents] : [])];
  const byId = new Map(columns.map((c) => [c.id, c]));
  const usual = (FIRST[branch] || []).filter((id) => byId.has(id)).slice(0, 9);
  const colsKey = 'fmu.branch.' + ctx.user.id + '.' + branch;
  let cols = usual;
  try { const saved = JSON.parse(localStorage.getItem(colsKey)); if (Array.isArray(saved)) cols = saved.filter((id) => byId.has(id)); } catch { /* the usual ones */ }

  // ---- the rows: one per school, or one per assignment. Built again only when the data changes.
  let all = null, present = null, source = '';
  function build() {
    const schools = [...store.schoolsById().values()];
    // Old copies are offered only when they hold something.
    present = new Set(columns.filter((c) => !c.field?.alias || schools.some((s) => !blank(valueOf(c.field, s)))).map((c) => c.id));
    source = sourceText();
    const by = new Map();
    if (assign) for (const r of [...store.assignments(), ...store.cdrAssignments()]) (by.get(r.cerd) || by.set(r.cerd, []).get(r.cerd)).push(r);
    all = [];
    for (const s of schools) {
      const base = { s, key: store.fold(s.cerd + ' ' + s.name) };
      if (assign) {
        const mine = by.get(s.cerd);
        if (!mine) all.push({ ...base, recorded: false });
        else for (const r of mine) all.push({ ...base, a: r.a, raw: r.raw, p: store.progress(r.a), recorded: true });
      } else all.push({ ...base, recorded: fields.some((f) => !noValue(valueOf(f, s))) });
    }
  }
  // When the schools reported: the first and the last month in the survey file.
  function sourceText() {
    const months = [...new Set(Object.values(store.file('survey.json')).map((x) => String(x?.d || '').slice(0, 7)).filter((m) => /^\d{4}-\d\d$/.test(m)))].sort();
    if (!months.length) return t('branch.sourceNoDate');
    const [a, b] = [months[0], months[months.length - 1]].map((m) => new Date(m + '-15').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }));
    return t('branch.source', { when: a === b ? a : t('branch.and', { a: a.slice(-4) === b.slice(-4) ? a.slice(0, -5) : a, b }) });
  }

  // ---- filter bar, built once so that typing is never interrupted
  const changed = () => { state.page = 0; draw(); };
  const boxes = {};
  const box = (key, label, node, event = 'change') => {
    node.value = stateOf(key)[key];
    node.addEventListener(event, () => {
      stateOf(key)[key] = node.value;
      if (key === 'gov') shared.caza = '';
      state.seen = sharedNow();
      changed();
    });
    boxes[key] = node;
    return field(label, node);
  };
  const search = h('input', { type: 'search', autocomplete: 'off', dir: 'auto', placeholder: t('common.searchSchools') });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); results.querySelector('tbody a')?.focus(); } });
  const filterToggle = button(t('tracker.filters'), { class: 'filter-toggle', 'aria-expanded': 'false', 'aria-controls': 'branch-set', onclick: () => filterToggle.setAttribute('aria-expanded', String(filterSet.classList.toggle('open'))) });
  const any = ['', t('list.any')];
  const filterSet = h('div', { class: 'filter-set', id: 'branch-set' }, h('div', { class: 'filters' },
    box('gov', t('fields.gov'), h('select', null)), box('caza', t('fields.caza'), h('select', null)),
    box('cluster', t('branch.cluster'), h('select', null)), box('level', t('branch.level'), h('select', null)),
    buildings ? [
      box('own', t('branch.ownership'), select([any, ...['Owned', 'Gifted', 'Rented', 'Other'].map((o) => [o, t('own.' + o)]), ['missing', t('own.none')]], '')),
      box('rent', t('branch.rentStatus'), select([any, ['Under negotiation', 'Under negotiation'], ['Final', 'Final'], ['missing', t('common.notRecorded')]], '')),
      box('ends', t('branch.ends'), select([any, ['soon', t('branch.endsSoon')], ['ended', t('branch.endsEnded')], ['none', t('branch.endsNone')]], '')),
    ] : null,
    box('show', t('branch.show'), select([['', t('branch.showAll')], ['missing', t('branch.showMissing')], ['recorded', t('branch.showRecorded')]], ''))));
  const count = h('p', { class: 'count' }), noneCount = h('p', { class: 'none-count' });
  const surveyNote = h('p', { class: 'survey-note', hidden: true });
  const results = h('div', { class: 'results slist branch-list' });

  // ---- the columns menu and sorting
  const columnsMenu = h('div', { class: 'menu columns-menu', id: 'branch-columns', popover: 'auto', 'aria-label': t('list.columns') });
  columnsMenu.addEventListener('toggle', (e) => { if (e.newState === 'open') drawColumns(); });
  const keepCols = (next) => {
    cols = next;
    try { localStorage.setItem(colsKey, JSON.stringify(cols)); } catch { /* not remembered */ }
    draw();
  };
  // By heading; the three counts of one item are switched on or off together.
  function drawColumns() {
    const sets = new Map();
    for (const c of columns.filter((c) => present.has(c.id))) {
      const f = c.field, heading = f?.line ? PARTS[f.part] : f?.answer ? t('branch.fromSurvey') : tab.title;
      const items = sets.get(heading) || sets.set(heading, new Map()).get(heading);
      const label = c.group || (f?.answer ? f.short : c.label);
      (items.get(label) || items.set(label, []).get(label)).push(c.id);
    }
    const check = ([label, ids]) => h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: ids.every((id) => cols.includes(id)), onchange: (e) => keepCols([...cols.filter((x) => !ids.includes(x)), ...(e.target.checked ? ids : [])]) }),
      h('span', null, label));
    fill(columnsMenu, h('p', { class: 'hint' }, t('branch.columnsHint')),
      button(t('list.defaults'), { onclick: () => { keepCols(usual); drawColumns(); } }),
      [...sets].map(([heading, items]) => h('fieldset', null, h('legend', null, heading), [...items].map(check))));
  }
  const shownCols = () => cols.filter((id) => present.has(id)).map((id) => byId.get(id));
  const nameCol = { id: 'name', label: t('branch.school'), value: (r) => r.s.name };
  const sortBox = h('select', null);
  sortBox.addEventListener('change', () => { state.sort = sortBox.value; state.down = false; changed(); });
  const reverseButton = button('↕', { 'aria-label': t('list.reverse'), title: t('list.reverse'), onclick: () => { state.down = !state.down; changed(); } });

  const tabs = h('nav', { class: 'subtabs', 'aria-label': t('branch.parts', { title: group.title }) },
    group.tabs.filter((x) => ctx.can(x.area)).map((x) => h('a', { href: '#/branch/' + x.id, 'aria-current': x.id === branch ? 'page' : null }, x.title)));
  el.append(
    h('h1', null, group.title), tabs,
    h('div', { class: 'phead' }, h('p', { class: 'about' }, t('branch.about.' + branch), ' ', t('branch.press')), h('div', { class: 'actions' },
      canEdit && ctx.can('excel', 2) ? h('a', { class: 'btn', href: '#/imports' }, t('branch.fill')) : null,
      assign && ctx.can('tracker') ? h('a', { class: 'btn', href: '#/tracker' }, t('branch.tracker')) : null,
      ctx.can('excel') ? button(t('branch.export'), { onclick: (e) => exportExcel(e.currentTarget) }) : null)),
    h('div', { class: 'searchrow' }, box('q', t('common.search'), search, 'input'), filterToggle),
    filterSet,
    h('div', { class: 'listhead' }, h('div', { class: 'counts', role: 'status' }, count, noneCount), h('div', { class: 'tools' },
      h('label', { class: 'sortby' }, h('span', null, t('list.sortBy')), sortBox), reverseButton,
      button(t('list.columns'), { popovertarget: 'branch-columns' }))),
    columnsMenu, surveyNote, results);
  // On a phone the row of tabs scrolls sideways: the open one is brought into view.
  requestAnimationFrame(() => { const on = tabs.querySelector('[aria-current]'); if (on) tabs.scrollLeft = on.offsetLeft - tabs.offsetLeft - 12; });

  // ---- drawing
  function options(node, values, key) {
    const list = [...new Set(values.filter(Boolean))].sort(store.compare);
    if (shared[key] && !list.includes(shared[key])) list.push(shared[key]);
    const sig = JSON.stringify(list);
    if (node.dataset.sig !== sig) {
      node.dataset.sig = sig;
      fill(node, h('option', { value: '' }, t('list.any')), list.map((v) => h('option', { value: v }, v)));
    }
    node.value = shared[key];
  }

  let rows = [];
  function sorted(list) {
    const col = state.sort === 'name' || !byId.has(state.sort) ? nameCol : byId.get(state.sort);
    const sortable = (v) => (Array.isArray(v) ? v.length || null : v === NOT_ASKED ? null : v);
    const keyed = list.map((r) => [sortable((col.shown || col.value)(r)), r]);
    // Rows without the value come last, in either direction.
    keyed.sort(([a, x], [b, y]) => (blank(a) - blank(b))
      || (blank(a) ? 0 : (state.down ? -1 : 1) * (typeof a === 'number' && typeof b === 'number' ? a - b : store.compare(String(a), String(b))))
      || store.compare(x.s.cerd, y.s.cerd));
    return keyed.map(([, r]) => r);
  }

  // The filters of the buildings tab.
  function buildingTest() {
    if (!buildings || !(state.own || state.rent || state.ends)) return () => true;
    const day = store.today(), later = new Date(day);
    later.setMonth(later.getMonth() + 6);
    const half = later.toISOString().slice(0, 10);
    return (s) => {
      const own = ownOf(s), rent = tenureOf(s).rentStatus || '', end = store.str(s.rent_end);
      return (!state.own || (state.own === 'missing' ? !own : own === state.own))
        && (!state.rent || (state.rent === 'missing' ? !rent : rent === state.rent))
        && (!state.ends || (state.ends === 'none' ? !end : state.ends === 'ended' ? !!end && end < day : end >= day && end <= half));
    };
  }

  const distinct = (list) => new Set(list.map((r) => r.s.cerd)).size;
  function draw() {
    if (!all) build();
    options(boxes.gov, all.map((r) => r.s.gov), 'gov');
    options(boxes.caza, all.filter((r) => !shared.gov || r.s.gov === shared.gov).map((r) => r.s.caza), 'caza');
    // Cluster and level are offered only to someone whose data holds them.
    const extra = [['cluster', 'mcluster'], ['level', 'level']].filter(([key, at]) => {
      const values = all.map((r) => store.str(r.s[at]));
      options(boxes[key], values, key);
      return !(boxes[key].parentElement.hidden = !values.some(Boolean));
    });
    const q = store.fold(shared.q).trim(), building = buildingTest();
    const base = all.filter((r) => (!q || r.key.includes(q)) && (!shared.gov || r.s.gov === shared.gov) && (!shared.caza || r.s.caza === shared.caza)
      && extra.every(([key, at]) => !shared[key] || store.str(r.s[at]) === shared[key]) && building(r.s));
    rows = sorted(state.show ? base.filter((r) => r.recorded === (state.show === 'recorded')) : base);
    const on = Object.entries(boxes).filter(([key, node]) => key !== 'q' && node.value).length;
    fill(filterToggle, on ? t('branch.filtersOn', { n: on }) : t('tracker.filters'));
    surveyNote.hidden = !(SURVEY_ONLY.includes(branch) || shownCols().some((c) => c.field?.survey));
    fill(surveyNote, source);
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
    for (const [key, node] of Object.entries(boxes)) { stateOf(key)[key] = ''; node.value = ''; }
    state.seen = sharedNow();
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
    const label = (c) => (HEADS[c.id] || (c.over ? c.field.short : c.label)); // shorter over the column than in the menu
    const head = (c, cls, more, content) => h('th', { scope: 'col', role: 'columnheader', 'aria-sort': state.sort === c.id ? (state.down ? 'descending' : 'ascending') : null, class: [cls || (c.num ? 'num' : ''), label(c).length <= 20 ? 'short' : ''].join(' ').trim() || null, ...more },
      h('button', { type: 'button', class: 'sort', 'data-focus': 'sort-' + c.id, onclick: () => { state.down = state.sort === c.id && !state.down; state.sort = c.id; changed(); } },
        content, state.sort === c.id ? h('span', { 'aria-hidden': 'true' }, state.down ? ' ▼' : ' ▲') : null));
    // The counts of one item stand under its name: then the heading has two lines.
    const two = chosen.some((c) => c.over), tall = two ? { rowspan: '2' } : {};
    const top = [head(nameCol, 'c-name', tall, nameCol.label)], sub = [];
    for (let i = 0; i < chosen.length;) {
      const c = chosen[i];
      if (!c.over) { top.push(head(c, null, tall, label(c))); i++; continue; }
      let n = 0;
      while (chosen[i + n]?.over === c.over) { const x = chosen[i + n++]; sub.push(head(x, null, {}, [h('span', { class: 'sr' }, x.over + ', '), label(x)])); }
      top.push(h('th', { scope: 'colgroup', role: 'columnheader', colspan: String(n), class: 'group-head' }, c.over));
      i += n;
    }
    if (canEdit) top.push(h('th', { class: 'c-edit', role: 'columnheader', ...tall }, h('span', { class: 'sr' }, t('branch.actions'))));
    const go = (by) => { state.page += by; draw(); results.scrollIntoView({ block: 'start' }); results.querySelector('tbody a')?.focus(); };
    const was = results.querySelector('.scroll');
    const at = was && was.dataset.page === String(page) ? [was.scrollTop, was.scrollLeft] : null;
    const scroll = h('div', { class: 'scroll', 'data-page': String(page), role: 'region', tabindex: '0', 'aria-label': t('branch.table', { title: tab.title }), 'data-focus': 'table' },
      h('table', { class: two ? 'sl two' : 'sl', role: 'table', 'aria-label': tab.title },
        h('thead', null, h('tr', { role: 'row' }, top), two ? h('tr', { role: 'row' }, sub) : null),
        h('tbody', null)));
    fill(results, scroll,
      rows.length > PAGE ? h('nav', { class: 'pager', 'aria-label': t('tracker.pages') },
        button(t('tracker.previous'), { 'data-focus': 'prev', disabled: page === 0, onclick: () => go(-1) }),
        h('span', null, t('tracker.range', { from: number(page * PAGE + 1), to: number(page * PAGE + shown.length), total: number(rows.length) })),
        button(t('tracker.next'), { 'data-focus': 'next', disabled: (page + 1) * PAGE >= rows.length, onclick: () => go(1) })) : null);
    const body = scroll.querySelector('tbody');
    const quiet = (c, label, words, span) => h('td', { role: 'cell', 'data-label': label, colspan: span ? String(span) : null, class: 'none' + (c.num ? ' num' : '') }, words);
    const cell = (c, r) => {
      const v = (c.shown || c.value)(r), label = c.group ? c.group + ', ' + c.short.toLowerCase() : c.label;
      if (c.field?.survey && !formOf(r.s.cerd)) return quiet(c, label, t('branch.noForm'));
      if (v === NOT_ASKED) return quiet(c, label, NOT_ASKED);
      if (blank(v)) {
        const own = buildings && RENT.includes(c.id) ? ownOf(r.s) : '';
        return quiet(c, label, own === 'Owned' || own === 'Gifted' ? t('branch.noRent')
          : c.id === 'rent_agreed' && tenureOf(r.s).rentStatus === 'Under negotiation' ? t('branch.notAgreed') : t('common.notRecorded'));
      }
      const text = c.text(v);
      return h('td', { role: 'cell', 'data-label': label, class: c.num ? 'num' : c.long ? 'c-long' : c.id === 'documents' && v === 0 ? 'bad' : null },
        c.field?.type === 'link' && /^https:\/\/\S+$/i.test(v) ? h('a', { href: v, target: '_blank', rel: 'noopener noreferrer' }, t('school.openLink'), h('span', { class: 'sr' }, ' (' + t('school.newTab') + ')'))
          : arabic(text, 'span', c.long ? { title: text } : {}));
    };
    // The cells of one row. An item the school's form does not ask about takes one cell for its counts.
    const cells = (r) => {
      if (!chosen.length) return null;
      // Nothing at all is said once. Buildings keep their cells, for "Documents" and "No rent".
      if (!r.recorded && !buildings && !chosen.some((c) => c.value(r) === NOT_ASKED)) {
        const noForm = chosen.every((c) => c.field?.survey) && !formOf(r.s.cerd);
        return h('td', { role: 'cell', class: noForm ? 'c-none quiet' : 'c-none', colspan: String(chosen.length) }, t(noForm ? 'branch.noForm' : 'common.notRecorded'));
      }
      const out = [];
      for (let i = 0; i < chosen.length; i++) {
        const c = chosen[i];
        if (c.group && lineOf(r.s.cerd, c.field.line) === NOT_ASKED) {
          let n = 1;
          while (chosen[i + n]?.group === c.group) n++;
          out.push(quiet(c, c.group, NOT_ASKED, n));
          i += n - 1;
        } else out.push(cell(c, r));
      }
      return out;
    };
    const row = (r) => {
      const s = r.s, mark = s.cerd + (r.a ? '-' + r.a.id : '');
      return h('tr', { role: 'row' },
        h('td', { class: 'c-name', role: 'cell' },
          h('a', { href: hrefOf(s), 'data-focus': 'school-' + mark, onclick: () => { state.scroll = [window.scrollY, scroll.scrollTop]; } }, arabic(s.name || t('tracker.cerd', { cerd: s.cerd }), 'b')),
          h('small', null, t('tracker.cerd', { cerd: s.cerd }), s.caza ? [', ', arabic(s.caza)] : null)),
        cells(r),
        canEdit ? h('td', { class: 'c-edit', role: 'cell' }, button(t('branch.edit'), { 'data-focus': 'edit-' + s.cerd, 'aria-label': t('branch.editOf', { school: s.name || s.cerd }), onclick: (e) => edit(s, e.currentTarget) })) : null);
    };
    // A few rows at once, the rest right after, unless someone is working inside the rows.
    const now = at || state.scroll || document.activeElement?.closest?.('.sl tbody') ? shown.length : 14;
    body.append(...shown.slice(0, now).map(row));
    if (at) [scroll.scrollTop, scroll.scrollLeft] = at;
    const mine = ++drawing;
    if (now < shown.length) requestAnimationFrame(() => setTimeout(() => { if (mine === drawing) body.append(...shown.slice(now).map(row)); }));
  }

  // ---- export: the rows on this page (all pages of them), every column of the tab, under the headers the import knows.
  function sheets() {
    const basic = [['CERD', (r) => r.s.cerd], ...['name', 'gov', 'caza'].map((k) => [headerFor(k), (r) => r.s[k]])];
    if (assign) {
      // marked, so that the import never takes an assignment's status or date for the school's
      const out = [[...basic.map(([head]) => head), ...columns.map((c) => t('branch.ofAssignment', { name: c.label }))]];
      for (const r of rows) out.push([...basic.map(([, v]) => v(r)), ...columns.map((c) => { const v = c.value(r); return c.id === 'date' && v ? asDate(v) : v ?? ''; })]);
      return [{ name: tab.title, rows: out }];
    }
    const list = [...basic];
    for (const f of fields) {
      if (!present.has(f.id)) continue;
      if (f.survey) { // under its full label, which the import does not know: survey values never come back as facts
        list.push([f.label, (r) => (formOf(r.s.cerd) ? valueOf(f, r.s) ?? '' : t('branch.noForm'))]);
        continue;
      }
      if (f.type === 'list') {
        const kind = f.id === 'assess' ? 'a' : 'w', most = Math.max(f.id === 'assess' ? 2 : 6, ...rows.map((r) => r.s[f.id]?.length || 0));
        for (const c of sheetColumns(most, most).filter((c) => c.kind === kind && c.n <= most)) {
          list.push([c.header, (r) => { const v = r.s[f.id]?.[c.n - 1]?.[c.part]; return c.part === 'date' && v ? asDate(v) : v ?? ''; }]);
        }
        continue;
      }
      list.push([headerFor(f.id), (r) => { const v = f.id === 'shelterNow' ? shelterNow(r.s) : valueOf(f, r.s); return v === null ? '' : f.labels?.[v] || (f.type === 'date' ? asDate(v) : typeof v === 'object' ? JSON.stringify(v) : v); }]);
    }
    return [{ name: tab.title, rows: [list.map(([head]) => head), ...rows.map((r) => list.map(([, v]) => v(r)))] }];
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
