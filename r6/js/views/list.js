// All schools: search, filters, chosen columns, change one field for many, export.
import * as store from '../store.js';
import { h, fill, button, field, select, arabic, number, date, assignedName, named, empty, toast, csv, download, keepFocus, invalid, control, parse, extras, guard, shownValue, saveWithUndo, clearToast } from '../ui.js';
import { t, addWords } from '../words.js';
import words from '../words/list.js';
import { filterRow, cellTag } from '../filters.js';
import { dash } from '../look.js';
import { FIELDS, SECTIONS_UI, fieldById, valueOf, pathOf, blank, mirrors, suggestions, shelterNow } from '../fields.js';
import { SHELTER } from '../scoring.js';

addWords(words);

export const needs = ['facts'];
export const later = ['partners', 'cdr', 'lots', 'records', 'phones'];
export const css = ['list'];

const PAGE = 100, LIST_MAX = 250;
const USUAL = ['gov', 'damage', 'own', 'students', 'assigned'];
const KEYS = ['q', 'gov', 'caza', 'damage', 'own', 'type', 'shelter', 'assigned', 'cluster', 'shift', 'solar', 'internet', 'cost', 'missing'];
const MISSING = ['damage', 'own', 'lat', 'students', 'cap_m', 'level', 'legal', 'director', 'director_tel', 'mcluster', 'area', 'solar', 'internet', 'decision'];
const NONE = Object.fromEntries(KEYS.map((k) => [k, '']));

const f = { ...NONE };
let only = null; // a set of CERD numbers sent by another page
let sort = 'name', down = false, page = 0, more = false, scrollAt = null, lastTick = null;
const selected = new Set();

const get = (id, s) => valueOf(fieldById.get(id), s);
const yesNo = (v) => (blank(v) ? 'missing' : /^(yes|x+)$/i.test(String(v).trim()) ? 'Yes' : 'No');
const damageName = (d) => t('today.damage.' + (d === 'missing' ? 'missing' : d.toLowerCase()));
// Only what the person's areas hold is offered: a hidden value must never read as "not recorded".
const BASIC = ['cerd', 'name', 'gov', 'caza', 'type', 'status', 'x.merged_with'];
const seesField = (id) => BASIC.includes(id) || (fieldById.has(id) && store.can(fieldById.get(id).area));
// "Assigned to" comes from two files: shown only to who receives both.
const seesAssigned = () => store.can('assignments') || ((store.can('today') || store.can('tracker')) && store.can('lots'));
const FILTER_OF = { damage: 'damage', own: 'own', shelter: 'shelterNow', cluster: 'mcluster', shift: 'students_am', solar: 'solar', internet: 'internet', cost: 'c_total' };
const seesFilter = (k) => (k === 'assigned' ? seesAssigned() : !FILTER_OF[k] || seesField(FILTER_OF[k]));

export function render(el, ctx) {
  // What this person may change for many schools at once. Without any, there is nothing to tick.
  const editable = FIELDS.filter((x) => !x.readonly && !x.alias && x.type !== 'list' && x.type !== 'phone' && x.id !== 'name' && store.can(x.area, 2));
  const bulkOn = editable.length > 0;
  const colsKey = 'fmu.cols.' + ctx.user.id;
  let cols = USUAL;
  try { const kept = JSON.parse(localStorage.getItem(colsKey)); if (Array.isArray(kept)) cols = [...new Set(kept.map((c) => (c === 'cost' ? 'c_total' : c)))]; } catch { /* the usual ones */ }
  let rows = [], partners = new Map();

  // A link to the list filtered by damage: #/list/damage=<Destroyed|Severe|Moderate|Minor|None|missing>.
  const linked = /^\??damage=(.+)$/.exec(ctx.param || '')?.[1];
  if (linked && seesFilter('damage') && [...store.DAMAGE, 'missing'].includes(linked)) {
    Object.assign(f, NONE, { damage: linked });
    only = null; page = 0; scrollAt = null; selected.clear();
    history.replaceState(history.state, '', '#/list'); // back from a school keeps what was changed since
  }

  // Another page may ask for a list: sessionStorage['fmu.list'] = { filters }.
  try {
    const wanted = JSON.parse(sessionStorage.getItem('fmu.list'))?.filters;
    sessionStorage.removeItem('fmu.list');
    if (wanted) {
      Object.assign(f, NONE);
      for (const k of KEYS) if (typeof wanted[k] === 'string') f[k] = wanted[k];
      only = Array.isArray(wanted.cerds) ? new Set(wanted.cerds.map(String)) : null;
      page = 0; selected.clear();
    }
  } catch { /* nothing asked */ }
  for (const k of KEYS) if (!seesFilter(k)) f[k] = '';
  if (f.missing && !seesField(f.missing)) f.missing = '';

  // ---- columns: the fields, and two made from several values
  const COLS = new Map([['cerd', { id: 'cerd', label: t('labels.cerd'), value: (s) => s.cerd }]]);
  if (seesAssigned()) COLS.set('assigned', { id: 'assigned', label: t('list.assignedCol'), value: (s) => (partners.get(s.cerd) || []).join(', ') });
  for (const x of FIELDS) if (!COLS.has(x.id) && x.id !== 'name' && seesField(x.id)) COLS.set(x.id, { ...x, value: (s) => valueOf(x, s) });
  // The column shows what counts, not only what was set by hand.
  if (seesField('shelterNow')) COLS.set('shelterNow', { ...fieldById.get('shelterNow'), emptyLabel: null, value: shelterNow });
  const cellText = (c, v) => {
    if (blank(v) && c.emptyLabel) return c.emptyLabel;
    if (blank(v)) return c.id === 'assigned' && store.loaded('partners') ? t('school.nobody') : '';
    if (c.type === 'list') return t('school.records', { n: v.length });
    if (c.id === 'damage') return damageName(v);
    if (c.type === 'school') return store.school(v) ? named(store.school(v), v) : String(v);
    return c.type === 'date' ? date(v) : shownValue(c, v);
  };

  // ---- filtering
  function matches(s) {
    if (only && !only.has(s.cerd)) return false;
    if (f.q && !store.fold(s.cerd + ' ' + s.name).includes(store.fold(f.q).trim())) return false;
    if (f.gov && s.gov !== f.gov) return false;
    if (f.caza && s.caza !== f.caza) return false;
    if (f.type && s.type !== f.type) return false;
    if (f.damage && (store.damageOf(s) || 'missing') !== f.damage) return false;
    if (f.own && (get('own', s) || 'missing') !== f.own) return false;
    // The same value as Priorities uses. Yes and missing are what other pages may still send.
    if (f.shelter && (shelterNow(s) || 'none') !== ({ Yes: SHELTER[0], missing: 'none' }[f.shelter] || f.shelter)) return false;
    if (f.solar && yesNo(s.solar) !== f.solar) return false;
    if (f.internet && yesNo(s.internet) !== f.internet) return false;
    if (f.assigned && partners.has(s.cerd) !== (f.assigned === 'yes')) return false;
    if (f.cluster && s.mcluster !== f.cluster) return false;
    if (f.shift) {
      const pm = Number(s.students_pm) > 0 || yesNo(s.x?.afternoon_shift) === 'Yes';
      const known = pm || !blank(s.students_am) || !blank(s.x?.morning_shift);
      if (f.shift === 'pm' ? !pm : f.shift === 'am' ? pm || !known : known) return false;
    }
    // The same rule as in Data gaps: a school has a cost when it has a total.
    if (f.cost && !blank(s.c_total) !== (f.cost === 'with')) return false;
    if (f.missing && fieldById.has(f.missing) && !blank(get(f.missing, s))) return false;
    return true;
  }

  // ---- filter bar, built once so that typing is never interrupted
  const changed = () => { page = 0; draw(); };
  const boxes = {};
  const box = (key, node, event = 'change') => {
    node.value = f[key];
    node.addEventListener(event, () => { f[key] = node.value; if (key === 'gov') f.caza = ''; changed(); });
    boxes[key] = node;
    return node;
  };
  const pill = (key, node, extra, event) => ({ label: t('list.f.' + key), control: box(key, node, event), extra, off: !seesFilter(key) });
  const any = ['', t('list.any')];
  const yn = () => select([any, ['Yes', t('list.yes')], ['No', t('list.no')], ['missing', t('list.missingValue')]], '');
  const search = h('input', { type: 'search', autocomplete: 'off', dir: 'auto', placeholder: t('common.searchSchools') });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); results.querySelector('tbody a')?.focus(); } });
  const count = h('p', { class: 'count', role: 'status' });
  const undoBar = h('div', { class: 'undo', role: 'status' });

  const results = h('div', { class: 'results slist' });

  // ---- the columns menu and sorting
  const columnsMenu = h('div', { class: 'menu columns-menu', id: 'columns-menu', popover: 'auto', 'aria-label': t('list.columns') });
  columnsMenu.addEventListener('toggle', (e) => { if (e.newState === 'open') drawColumns(); });
  function keepCols(next) {
    cols = next;
    try { localStorage.setItem(colsKey, JSON.stringify(cols)); } catch { /* not remembered */ }
    draw();
  }
  function drawColumns() {
    const tick = (c) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: cols.includes(c.id), 'data-focus': 'col-' + c.id,
      onchange: (e) => keepCols(e.target.checked ? [...cols, c.id] : cols.filter((x) => x !== c.id)) }), h('span', null, c.label));
    const group = (title, list) => h('fieldset', null, h('legend', null, title), list.map(tick));
    fill(columnsMenu, h('p', { class: 'hint' }, t('list.columnsHint')),
      button(t('list.defaults'), { onclick: () => { keepCols(USUAL); drawColumns(); } }),
      group(t('list.title'), ['cerd', 'assigned'].map((id) => COLS.get(id)).filter(Boolean)),
      SECTIONS_UI.map((s) => { const list = [...COLS.values()].filter((c) => c.section === s.id && c.id !== 'cerd'); return list.length ? group(s.title, list) : null; }));
  }
  const sortBox = h('select', null);
  sortBox.addEventListener('change', () => { sort = sortBox.value; down = false; changed(); });
  const reverseButton = button('↕', { 'aria-label': t('list.reverse'), title: t('list.reverse'), onclick: () => { down = !down; changed(); } });

  const bar = filterRow({
    search: box('q', search, 'input'),
    open: { more, onMore: (on) => { more = on; } },
    onClear: () => clearFilter(),
    pills: [
      pill('gov', h('select', null)), pill('caza', h('select', null)),
      pill('damage', select([any, ...store.DAMAGE.map((d) => [d, damageName(d)]), ['missing', damageName('missing')]], '')),
      pill('own', select([any, ...fieldById.get('own').options.map((o) => [o, t('own.' + o)]), ['missing', t('own.none')]], '')),
      pill('type', h('select', null), true),
      pill('shelter', select([any, ...SHELTER.map((v) => [v, v]), ['none', t('list.missingValue')]], ''), true),
      pill('assigned', select([any, ['yes', t('list.assigned.yes')], ['no', t('list.assigned.no')]], ''), true),
      pill('cluster', h('select', null), true),
      pill('shift', select([any, ['pm', t('list.shift.pm')], ['am', t('list.shift.am')], ['missing', t('list.shift.missing')]], ''), true),
      pill('solar', yn(), true), pill('internet', yn(), true),
      pill('cost', select([any, ['with', t('list.cost.with')], ['without', t('list.cost.without')]], ''), true),
      pill('missing', select([any, ...MISSING.filter(seesField).map((id) => [id, t('list.missing', { field: t('labels.' + id).toLowerCase() })])], ''), true),
    ],
    right: [count, h('label', { class: 'sortby' }, h('span', null, t('list.sortBy')), sortBox), reverseButton,
      button(t('list.columns'), { popovertarget: 'columns-menu' })],
  });
  const dashKey = h('p', { class: 'dashkey' }, t('look.dashKey'));

  el.append(
    h('div', { class: 'head' }, h('h1', null, t('list.title')), h('div', { class: 'r' },
      ctx.admin ? button(t('school.addSchool'), { class: 'primary', 'data-focus': 'add-school', onclick: async (e) => { const opener = e.currentTarget; (await import('./school.js')).addSchool({ opener }); } }) : null,
      button(t('list.export'), { onclick: exportCsv }))),
    undoBar, h('div', { class: 'panel tpanel' }, bar.el, results), dashKey, columnsMenu);
  const bulk = bulkOn ? buildBulk() : null;
  if (bulk) el.append(bulk.el);

  function options(node, values, key) {
    const list = [...new Set(values.filter(Boolean))].sort(store.compare);
    if (f[key] && !list.includes(f[key])) list.push(f[key]);
    const sig = JSON.stringify(list);
    if (node.dataset.sig !== sig) {
      node.dataset.sig = sig;
      fill(node, h('option', { value: '' }, t('list.any')), list.map((v) => h('option', { value: v }, v)));
    }
    node.value = f[key];
  }

  const shownCols = () => cols.map((id) => COLS.get(id)).filter(Boolean);
  const nameCol = { id: 'name', label: t('tracker.school'), value: (s) => s.name };
  const sortChoices = () => [...new Set([nameCol, ...shownCols(), COLS.get('cerd'), COLS.get('caza')].filter(Boolean))];

  function draw() {
    const all = [...store.schoolsById().values()];
    partners = new Map();
    for (const r of [...store.assignments(), ...store.cdrAssignments()]) {
      const list = partners.get(r.cerd) || partners.set(r.cerd, []).get(r.cerd);
      if (!list.includes(assignedName(r.a))) list.push(assignedName(r.a));
    }
    options(boxes.gov, all.map((s) => s.gov), 'gov');
    options(boxes.caza, all.filter((s) => !f.gov || s.gov === f.gov).map((s) => s.caza), 'caza');
    options(boxes.type, all.map((s) => s.type), 'type');
    options(boxes.cluster, all.filter((s) => (!f.gov || s.gov === f.gov) && (!f.caza || s.caza === f.caza)).map((s) => (typeof s.mcluster === 'string' ? s.mcluster : '')), 'cluster');

    rows = all.filter(matches);
    const col = sort === 'name' ? nameCol : COLS.get(sort) || nameCol;
    const keyed = rows.map((s) => [col.value(s), s]);
    // Schools without the value come last, in either direction.
    keyed.sort(([a, x], [b, y]) => (blank(a) - blank(b)) || (blank(a) ? 0 : (down ? -1 : 1) * (typeof a === 'number' && typeof b === 'number' ? a - b : store.compare(String(a), String(b)))) || store.compare(x.cerd, y.cerd));
    rows = keyed.map(([, s]) => s);
    const visible = new Set(rows.map((s) => s.cerd));
    for (const c of selected) if (!visible.has(c)) selected.delete(c);

    keepFocus(el, () => {
      bar.sync(only ? [{ key: 'cerds', text: t('list.cerds', { n: only.size }), remove: () => { only = null; changed(); search.focus(); } }] : []);
      const choices = sortChoices();
      fill(sortBox, choices.map((c) => h('option', { value: c.id }, c.label)));
      sortBox.value = choices.some((c) => c.id === sort) ? sort : 'name';
      fill(count, rows.length === all.length ? t('list.count', { n: number(rows.length) }) : t('list.countOf', { n: number(rows.length), total: number(all.length) }));
      drawRows();
    });
    bulk?.update();
  }

  const active = () => [...KEYS.filter((k) => f[k] !== ''), ...(only ? ['cerds'] : [])];
  function clearFilter() {
    only = null;
    for (const key of KEYS) { f[key] = ''; boxes[key].value = ''; }
    changed();
    search.focus();
  }

  // ---- rows
  const tick = (label, checked, onchange, focus) => h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked, 'aria-label': label, 'data-focus': focus, onclick: onchange }));
  const toggle = (list, on) => { for (const s of list) on ? selected.add(s.cerd) : selected.delete(s.cerd); draw(); };

  function pick(s, e) {
    const a = rows.findIndex((x) => x.cerd === lastTick), b = rows.indexOf(s);
    lastTick = s.cerd;
    toggle(e.shiftKey && a >= 0 ? rows.slice(Math.min(a, b), Math.max(a, b) + 1) : [s], e.target.checked);
  }

  let drawing = 0;
  function drawRows() {
    drawing++;
    dashKey.hidden = !rows.length;
    if (!rows.length) {
      fill(results, empty(store.schoolsById().size ? t('list.empty') : t('states.noResults'), active().length ? button(t('common.clearFilters'), { onclick: () => clearFilter() }) : null));
      return;
    }
    page = Math.max(0, Math.min(page, Math.ceil(rows.length / PAGE) - 1));
    const shown = rows.slice(page * PAGE, (page + 1) * PAGE);
    const chosen = shownCols();
    const head = (c) => h('th', { scope: 'col', role: 'columnheader', 'aria-sort': sort === c.id ? (down ? 'descending' : 'ascending') : null, class: c.type === 'int' || c.type === 'money' ? 'num' : null },
      h('button', { type: 'button', class: 'sort', 'data-focus': 'sort-' + c.id, onclick: () => { down = sort === c.id && !down; sort = c.id; changed(); } }, c.label, sort === c.id ? h('span', { 'aria-hidden': 'true' }, down ? ' ▼' : ' ▲') : null));
    const go = (by) => { page += by; draw(); results.scrollIntoView({ block: 'start' }); results.querySelector('tbody a')?.focus(); };
    const was = results.querySelector('.scroll');
    const at = was && was.dataset.page === String(page) ? [was.scrollTop, was.scrollLeft] : null;
    const scroll = h('div', { class: 'scroll', 'data-page': String(page), role: 'region', tabindex: '0', 'aria-label': t('list.table', { title: t('list.title') }), 'data-focus': 'table' }, h('table', { class: 'sl' + (bulkOn ? ' admin' : ''), role: 'table', 'aria-label': t('list.title') },
        h('thead', null, h('tr', { role: 'row' },
          bulkOn ? h('th', { class: 'c-sel', role: 'columnheader' }, tick(t('tracker.selectPage'), shown.every((s) => selected.has(s.cerd)), (e) => toggle(shown, e.target.checked), 'page'), h('span', { class: 'cards-only', 'aria-hidden': 'true' }, t('tracker.selectPage'))) : null,
          head(nameCol), chosen.map(head))),
        h('tbody', null)));
    fill(results, scroll, pager(shown));
    const body = results.querySelector('tbody');
    const row = (s) => h('tr', { role: 'row', class: selected.has(s.cerd) ? 'on' : null },
          bulkOn ? h('td', { class: 'c-sel', role: 'cell' }, tick(t('list.selectSchool', { school: s.name || s.cerd }), selected.has(s.cerd), (e) => pick(s, e), 'sel-' + s.cerd)) : null,
          h('td', { class: 'c-name', role: 'cell' }, h('a', { href: '#/school/' + encodeURIComponent(s.cerd), 'data-focus': 'school-' + s.cerd, onclick: () => { scrollAt = [window.scrollY, scroll.scrollTop]; } }, arabic(s.name || t('tracker.cerd', { cerd: s.cerd }), 'b')),
            h('small', null, t('tracker.cerd', { cerd: s.cerd }), s.caza ? [', ', arabic(s.caza)] : null)),
          chosen.map((c) => {
            const v = c.value(s), text = cellText(c, v);
            return h('td', { role: 'cell', 'data-label': c.label, class: (c.type === 'int' || c.type === 'money' ? 'num' : '') + (text ? '' : ' none') },
              !text ? dash(t('common.notRecorded')) : (!blank(v) && cellTag(c.id, v, text)) || arabic(text));
          }));
    // Someone working inside the rows needs them all at once.
    const now = at || scrollAt !== null || document.activeElement?.closest?.('.sl tbody') || lastTick ? shown.length : 12;
    body.append(...shown.slice(0, now).map(row));
    if (at) [scroll.scrollTop, scroll.scrollLeft] = at;
    const mine = ++drawing;
    if (now < shown.length) requestAnimationFrame(() => setTimeout(() => { if (mine === drawing) body.append(...shown.slice(now).map(row)); }));
    function pager() {
      return h('nav', { class: 'pager', 'aria-label': t('tracker.pages') },
        rows.length > PAGE ? [button(t('tracker.previous'), { 'data-focus': 'prev', disabled: page === 0, onclick: () => go(-1) }),
          h('span', null, t('tracker.range', { from: number(page * PAGE + 1), to: number(page * PAGE + shown.length), total: number(rows.length) })),
          button(t('tracker.next'), { 'data-focus': 'next', disabled: (page + 1) * PAGE >= rows.length, onclick: () => go(1) })] : null,
        bulkOn ? button(t('list.selectAll', { n: rows.length }), { class: 'plain', 'data-focus': 'all', onclick: () => toggle(rows, true) }) : null);
    }
  }
  function exportCsv() {
    // CERD, name and caza stand in the table under the name: they are always in the file.
    const chosen = shownCols().filter((c) => c.id !== 'cerd');
    if (COLS.has('caza') && !chosen.some((c) => c.id === 'caza')) chosen.splice(chosen.findIndex((c) => c.id === 'gov') + 1, 0, COLS.get('caza'));
    const raw = (c, s) => {
      const v = c.value(s);
      if (blank(v) && c.emptyLabel) return c.emptyLabel;
    if (blank(v)) return c.id === 'assigned' && store.loaded('partners') ? t('school.nobody') : '';
      if (c.type === 'list') return v.map((r) => Object.values(r).join(' ')).join('; ');
      return c.labels?.[v] || v;
    };
    download(`mehe-schools-${store.today()}.csv`, csv([[t('labels.cerd'), t('fields.name'), ...chosen.map((c) => c.label)], ...rows.map((s) => [s.cerd, s.name, ...chosen.map((c) => raw(c, s))])]));
    toast(t('tracker.exported', { n: rows.length }));
  }

  // ---- change one field for the selected schools
  function offerUndo(changes, label) {
    const message = h('div', { class: 'msg', role: 'alert' });
    let todo = changes.filter((c) => !c.keep);
    const undo = button(t('bulk.undo'), { 'data-focus': 'undo', onclick: async () => {
      undo.disabled = true; fill(message);
      clearToast();
      try {
        await saveWithUndo(todo.map(store.reverse), { undoing: true });
        if (todo.length === changes.filter((c) => !c.keep).length) fill(undoBar); else { undo.remove(); line.remove(); }
        toast(t('list.undoneN', { field: label, n: new Set(todo.map((c) => c.cerd)).size }));
        search.focus();
      } catch (e) {
        undo.disabled = false;
        if (e.done) line.remove(); // partly put back: what it said is no longer true
        const bad = [...new Set((e.data?.items || []).map((x) => todo[x.i]?.cerd).filter(Boolean))];
        const rest = todo.filter((c) => !bad.includes(c.cerd));
        const other = bad.length && rest.length ? button(t('list.undoOthers', { n: rest.length }), { onclick: () => { todo = rest; other.remove(); undo.click(); } }) : null;
        fill(message, h('p', { class: 'bad' }, bad.length ? t('bulk.undoBlocked', { schools: bad.slice(0, 20).map((c) => t('tracker.cerd', { cerd: c })).join(', ') }) : e.code === 'conflict' ? t('bulk.undoConflict') : e.text || t('errors.server')), other);
        other?.focus();
      }
    } });
    const line = h('p', null, t('list.changed', { field: label, n: new Set(changes.map((c) => c.cerd)).size }));
    fill(undoBar, line, undo,
      button(t('common.close'), { class: 'plain', onclick: () => { fill(undoBar); search.focus(); } }), message);
    return undo;
  }

  function buildBulk() {
    const fieldBox = h('select', null, h('option', { value: '' }, t('list.choose')),
      SECTIONS_UI.map((s) => { const list = editable.filter((x) => x.section === s.id); return list.length ? h('optgroup', { label: s.title }, list.map((x) => h('option', { value: x.id }, x.label))) : null; }));
    const valueBox = h('div');
    const total = h('b', { role: 'status' });
    const message = h('div', { class: 'msg', role: 'alert' });
    const confirm = h('div', { class: 'confirm', hidden: true });
    let input = null, selection = '';
    const typed = guard(valueBox);
    const reset = () => { confirm.hidden = true; fill(message); };
    fieldBox.addEventListener('change', () => {
      reset(); input = null; typed.done(); fill(valueBox);
      const x = fieldById.get(fieldBox.value);
      if (!x) return;
      input = control(x, null);
      const list = suggestions(x);
      const part = field(t('list.value') + (x.unit ? ' (' + x.unit + ')' : ''), input, t('list.clearValue'));
      if (list?.length && input.tagName === 'INPUT' && x.type !== 'school') { input.setAttribute('list', 'bulk-suggest'); part.append(h('datalist', { id: 'bulk-suggest' }, list.map((v) => h('option', { value: v })))); }
      input.addEventListener('input', reset);
      part.append(...extras(input).filter(Boolean));
      fill(valueBox, part);
    });
    const review = button(t('list.review'), { class: 'primary', 'data-focus': 'review', onclick: ask });
    const openBar = button(t('tracker.changeSelected'), { class: 'bulk-toggle', 'aria-expanded': 'false', onclick: () => openBar.setAttribute('aria-expanded', String(node.classList.toggle('open'))) });
    const node = h('section', { class: 'bulk', hidden: true, 'aria-label': t('list.bulk') },
      h('div', { class: 'bulk-head' }, total, openBar),
      h('div', { class: 'bulk-fields' }, field(t('list.field'), fieldBox), valueBox),
      h('div', { class: 'actions' }, review, button(t('tracker.clearSelection'), { class: 'plain', onclick: () => typed.leave(() => { selected.clear(); reset(); draw(); search.focus(); }) })),
      confirm, message);

    function ask() {
      reset();
      const x = fieldById.get(fieldBox.value);
      if (!x) { fill(message, h('p', { class: 'bad' }, t('list.chooseFirst'))); invalid(fieldBox, message); fieldBox.focus(); return; }
      const r = parse(x, input);
      if (r.error) { fill(message, h('p', { class: 'bad' }, r.error)); invalid(input, message); input.focus(); return; }
      const list = rows.filter((s) => selected.has(s.cerd));
      const todo = [];
      for (const s of list) {
        const change = store.diffChange({ file: x.file, cerd: s.cerd }, { [pathOf(x)]: valueOf(x, s) }, { [pathOf(x)]: r.value });
        if (change) todo.push({ s, old: valueOf(x, s), changes: mirrors(s, [change]) });
      }
      if (!todo.length) { fill(message, h('p', { class: 'warn' }, t('list.same'))); return; }
      const say = (v) => (blank(v) ? t('common.notRecorded') : shownValue(x, v));
      const tally = new Map();
      for (const { old } of todo) tally.set(say(old), (tally.get(say(old)) || 0) + 1);
      const yes = button(t('list.confirm', { n: todo.length }), { class: 'primary', onclick: () => apply(x, todo, yes) });
      const cancel = button(t('common.cancel'), { onclick: () => { confirm.hidden = true; review.focus(); } });
      fill(confirm,
        h('p', { dir: 'auto' }, t('list.ask', { field: x.label, value: say(r.value), n: todo.length })),
        list.length > todo.length ? h('p', { class: 'quiet' }, t('list.skipped', { n: list.length - todo.length })) : null,
        h('p', { class: 'quiet', dir: 'auto' }, t('list.now', { list: [...tally].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, n]) => t('tracker.tally', { name, n })).join(', ') })),
        h('ul', { class: 'chosen', tabindex: '0', 'aria-label': t('bulk.list') }, todo.slice(0, LIST_MAX).map(({ s, old }) => h('li', null,
          h('span', null, t('tracker.cerd', { cerd: s.cerd })), arabic(s.name), h('span', { class: 'quiet', dir: 'auto' }, t('list.line', { old: say(old), new: say(r.value) }))))),
        todo.length > LIST_MAX ? h('p', { class: 'quiet' }, t('list.more', { n: todo.length - LIST_MAX })) : null,
        h('div', { class: 'actions' }, yes, cancel));
      confirm.hidden = false;
      node.classList.add('open');
      yes.focus();
    }

    async function apply(x, todo, yes) {
      yes.disabled = true; fill(yes, t('common.saving'));
      const changes = todo.flatMap((p) => p.changes);
      let next = review;
      try {
        await saveWithUndo(changes, {});
        next = offerUndo(changes, x.label);
        typed.done();
        selected.clear();
        toast(t('list.changed', { field: x.label, n: todo.length }));
      } catch (e) {
        if (e.done?.length) { next = offerUndo(e.done, x.label); for (const c of e.done) selected.delete(c.cerd); }
        fill(message, h('p', { class: 'bad' }, e.text || t('errors.server')));
      }
      confirm.hidden = true;
      draw();
      (selected.size ? review : next).focus();
    }

    return {
      el: node,
      update() {
        const now = [...selected].sort().join();
        if (now !== selection) { selection = now; confirm.hidden = true; }
        node.hidden = !selected.size;
        fill(total, t('tracker.selected', { n: number(selected.size) }));
        if (!selected.size) { reset(); node.classList.remove('open'); openBar.setAttribute('aria-expanded', 'false'); }
      },
    };
  }

  draw();
  // Back from a school: the same place in the list.
  if (scrollAt !== null) {
    const [y, inner] = scrollAt;
    requestAnimationFrame(() => { window.scrollTo(0, y); const box2 = results.querySelector('.scroll'); if (box2) box2.scrollTop = inner; scrollAt = null; });
  }
  return { update: draw };
}
