// Needs: what the schools say they need, next to what they have and do not use (CONTRACT 11.2).
// Read only. Survey values never enter the facts, the ranking or the Excel import.
import * as store from '../store.js';
import { h, fill, button, select, arabic, number, empty, keepFocus, toast } from '../ui.js';
import { t, addWords } from '../words.js';
import words from '../words/needs.js';
import { LINES, NOT_ASKED, lineOf, formOf } from '../survey.js';
import { writeXlsx } from '../xlsx.js';
import { filterRow } from '../filters.js';
import { dash } from '../look.js';

addWords(words);
export const needs = ['facts', 'survey'];
export const css = ['list', 'needs'];

const PARTS = ['main', 'teacher', 'kg', 'office', 'devices'];
const BY = ['gov', 'caza', 'cluster'];
const COUNTS = ['u', 'n', 'w'];
const HEADS = { u: 'needs.inUse', n: 'needs.notInUse', w: 'needs.needed' };
const SHOW = 50; // schools of a group shown at once
// What the page keeps between visits: the choices, the sorting, the open groups.
const kept = { by: 'gov', part: 'main', gov: '', caza: '', level: '', sort: 'group', down: false, open: new Set(), more: new Set() };

const linesOf = (part) => LINES.filter((l) => l.part === part);
const tabOf = (part) => (part === 'devices' ? 'equipment' : 'furniture');
const text = (v) => store.str(v).trim();
const groupKey = (s) => (kept.by === 'gov' ? text(s.gov) : kept.by === 'caza' ? text(s.caza) : text(s.mcluster));
const groupLabel = (raw) => raw || (kept.by === 'cluster' ? t('needs.noCluster') : t('common.notRecorded'));
const idOf = (raw) => raw || '';

// One row per school: its values for each line of the part (NOT_ASKED, null for no form, or { u, n, w }).
function rowsOf(schools, part) {
  const ls = linesOf(part);
  return schools.map((s) => {
    const form = formOf(s.cerd);
    const vals = ls.map((line) => lineOf(s.cerd, line));
    const numbers = (v) => v && v !== NOT_ASKED && COUNTS.some((c) => typeof v[c] === 'number');
    const hasNeed = vals.some((v) => v && v !== NOT_ASKED && typeof v.w === 'number');
    const need = hasNeed ? vals.reduce((sum, v) => sum + (v && v !== NOT_ASKED && typeof v.w === 'number' ? v.w : 0), 0) : null;
    return { s, vals, answered: vals.some(numbers), need, form: !!form?.equipment };
  });
}

// Totals of a group. A school that was not asked, or has no form, adds nothing: it is counted apart.
// unused: stock 'Not in use' of schools that do not report a need for the item.
function summarise(rows, part) {
  const cols = linesOf(part).map(() => ({ u: null, n: null, w: null, notAsked: 0, unused: null }));
  let answered = 0;
  for (const r of rows) {
    if (r.answered) answered++;
    r.vals.forEach((v, i) => {
      const c = cols[i];
      if (v === NOT_ASKED) { c.notAsked++; return; }
      if (!v) return;
      for (const k of COUNTS) if (typeof v[k] === 'number') c[k] = (c[k] ?? 0) + v[k];
      if (typeof v.n === 'number' && !(v.w > 0)) c.unused = (c.unused ?? 0) + v.n;
    });
  }
  return { m: rows.length, answered, cols };
}

// Sorting: blanks last in either direction, then by name.
function order(list, value, down, name) {
  const dir = down ? -1 : 1;
  return list.sort((x, y) => {
    const a = value(x), b = value(y);
    if (a === null || b === null) return (a === null) - (b === null) || store.compare(name(x), name(y));
    const d = typeof a === 'number' ? dir * (a - b) : dir * store.compare(String(a), String(b));
    return d || store.compare(name(x), name(y));
  });
}

export function render(el, ctx) {
  el.classList.add('needs-page');
  if (!ctx.can('equipment')) {
    el.append(h('div', { class: 'phead' }, h('h1', null, t('needs.title'))), empty(t('needs.noAccess')));
    return {};
  }
  const results = h('div', { class: 'results needs-results' });
  const count = h('p', { class: 'count', role: 'status' });

  // ---- choices and filters, built once; the options follow the data
  const byBox = select(BY.map((b) => [b, t('needs.by.' + b)]), kept.by, { id: 'needs-by' });
  const partBox = select(PARTS.map((p) => [p, t('needs.part.' + p)]), kept.part, { id: 'needs-part' });
  const govBox = select([], '', { id: 'needs-gov' });
  const cazaBox = select([], '', { id: 'needs-caza' });
  const levelBox = select([], '', { id: 'needs-level' });
  const changeWith = (node, fn) => node.addEventListener('change', () => { fn(node.value); draw(); });
  changeWith(byBox, (v) => { kept.by = v; });
  changeWith(partBox, (v) => { kept.part = v; kept.sort = 'group'; kept.down = false; });
  changeWith(govBox, (v) => { kept.gov = v; kept.caza = ''; });
  changeWith(cazaBox, (v) => { kept.caza = v; });
  changeWith(levelBox, (v) => { kept.level = v; });
  const bar = filterRow({
    onClear: () => { Object.assign(kept, { gov: '', caza: '', level: '' }); draw(); govBox.focus(); },
    pills: [
      { label: t('needs.groupBy'), control: byBox, choice: true }, { label: t('needs.items'), control: partBox, choice: true },
      { label: t('needs.gov'), control: govBox }, { label: t('needs.caza'), control: cazaBox }, { label: t('needs.level'), control: levelBox },
    ],
    right: [count],
  });
  const dashKey = h('p', { class: 'dashkey' }, t('look.dashKey'));
  const unusedLine = h('p', { class: 'dashkey needs-unused' });

  el.append(
    h('div', { class: 'head' },
      h('div', null, h('h1', null, t('needs.title')), h('p', { class: 'about' }, t('needs.about')), h('p', { class: 'source' }, t('needs.source'))),
      ctx.can('excel') ? h('div', { class: 'r' }, button(t('needs.export'), { onclick: (e) => exportExcel(e.currentTarget) })) : null),
    h('div', { class: 'panel tpanel' }, bar.el, results), dashKey, unusedLine);

  function options(node, values, value) {
    const list = [...new Set(values.filter(Boolean))].sort(store.compare);
    if (value && !list.includes(value)) list.push(value);
    const sig = JSON.stringify(list);
    if (node.dataset.sig !== sig) {
      node.dataset.sig = sig;
      fill(node, h('option', { value: '' }, t('needs.any')), list.map((v) => h('option', { value: v }, v)));
    }
    node.value = value;
  }

  // ---- the groups, the table and the schools of an open group
  let last = null; // what is on screen, for the export
  function draw() {
    const all = [...store.schoolsById().values()];
    options(govBox, all.map((s) => text(s.gov)), kept.gov);
    options(cazaBox, all.filter((s) => !kept.gov || text(s.gov) === kept.gov).map((s) => text(s.caza)), kept.caza);
    options(levelBox, all.map((s) => text(s.level)), kept.level);
    const picked = all.filter((s) => (!kept.gov || text(s.gov) === kept.gov) && (!kept.caza || text(s.caza) === kept.caza)
      && (!kept.level || text(s.level) === kept.level));
    const ls = linesOf(kept.part);
    const rows = rowsOf(picked, kept.part);
    const byRaw = new Map();
    for (const r of rows) { const k = groupKey(r.s); (byRaw.get(k) || byRaw.set(k, []).get(k)).push(r); }
    const groups = [...byRaw].map(([raw, rs]) => ({ raw, label: groupLabel(raw), rows: rs, agg: summarise(rs, kept.part) }));
    const valueOf = (g) => {
      if (kept.sort === 'group') return g.label;
      const [id, c] = kept.sort.split('.');
      const i = ls.findIndex((l) => l.id === id);
      return i < 0 ? null : g.agg.cols[i][c];
    };
    order(groups, valueOf, kept.down, (g) => g.label);
    const total = summarise(rows, kept.part);
    last = { groups, total, ls, rows };

    const schools = new Set(rows.map((r) => r.s.cerd)).size;
    fill(count, t('needs.groups', { n: groups.length }), ' · ', t('common.school', { n: number(schools) }));
    bar.sync();
    dashKey.hidden = !rows.length;
    const unused = ls.map((l, i) => [l.label, total.cols[i]]).filter(([, c]) => c.unused > 0 && c.w > 0)
      .map(([item, c]) => t('needs.unusedItem', { item, n: number(c.unused) }));
    unusedLine.hidden = !unused.length;
    unusedLine.textContent = unused.length ? t('needs.unusedLine', { list: unused.join('; ') }) : '';
    keepFocus(results, () => {
      const old = results.querySelector('.needs-scroll');
      const pos = old ? [old.scrollTop, old.scrollLeft] : null;
      if (!rows.length) { fill(results, empty(t('needs.empty'))); return; }
      const box = tableBox(groups, total, ls);
      fill(results, box);
      if (pos) [box.scrollTop, box.scrollLeft] = pos;
      // the second header row sits under the first one
      const thead = box.querySelector('thead');
      const first = thead.rows[0].offsetHeight;
      for (const th of thead.rows[1].cells) th.style.top = first + 'px';
    });
  }

  function sortButton(id, label) {
    return h('button', { type: 'button', class: 'sort', 'data-focus': 'sort-' + id, onclick: () => { kept.down = kept.sort === id && !kept.down; kept.sort = id; draw(); } },
      kept.sort === id ? h('span', { class: 'arrow', 'aria-hidden': 'true' }, kept.down ? '▼' : '▲') : null, label);
  }
  const sortAttr = (id) => (kept.sort === id ? (kept.down ? 'descending' : 'ascending') : null);

  // Classes of a cell of item i: a line where the item starts, a tint on every second item.
  const itemClass = (i, c) => (c === 0 ? ' start' : '') + (i % 2 ? ' alt' : '');

  function tableBox(groups, total, ls) {
    const part = kept.part;
    const head1 = h('tr', null,
      h('th', { scope: 'col', rowspan: 2, class: 'first', 'aria-sort': sortAttr('group') }, sortButton('group', t('needs.group'))),
      ls.map((l, i) => h('th', { scope: 'colgroup', colspan: 3, class: 'item' + itemClass(i, 0) }, h('span', { class: 'item-name' }, l.label,
        total.cols[i].notAsked ? h('span', { class: 'sub' }, t('needs.notAsked', { n: number(total.cols[i].notAsked) })) : null))));
    const head2 = h('tr', null, ls.flatMap((l, i) => COUNTS.map((c, j) => h('th', { scope: 'col', class: 'num' + itemClass(i, j), 'aria-sort': sortAttr(`${l.id}.${c}`) },
      sortButton(`${l.id}.${c}`, t(HEADS[c]))))));
    const body = h('tbody', null, totalRow(total, ls), groups.flatMap((g) => {
      const key = kept.by + '|' + idOf(g.raw);
      const open = kept.open.has(key);
      const rowGroup = h('tr', { class: 'group' },
        h('th', { scope: 'row', class: 'first' },
          h('button', { type: 'button', class: 'toggle', 'aria-expanded': String(open), 'data-focus': 'open-' + key,
            onclick: () => { open ? kept.open.delete(key) : kept.open.add(key); draw(); } },
          arabic(g.label, 'span'), h('span', { class: 'sub' }, t('needs.answered', { n: number(g.agg.answered), m: number(g.agg.m) })))),
        ls.flatMap((l, i) => cellsFor(g.agg.cols[i], i)));
      return [rowGroup, open ? schoolRows(g, ls, part, key) : null];
    }));
    return h('div', { class: 'needs-scroll', role: 'region', tabindex: '0', 'data-focus': 'table',
      'aria-label': t('needs.table', { part: t('needs.part.' + part), by: t('needs.by.' + kept.by) }) },
    fixedTable(ls, h('thead', null, head1, head2), body));
  }

  // Every number column has the same width. The table is as wide as its columns, never stretched.
  function fixedTable(ls, ...parts) {
    const cols = h('colgroup', null, h('col', { class: 'c-first' }), Array.from({ length: 3 * ls.length }, () => h('col', { class: 'c-num' })));
    const table = h('table', { class: 'needs-table' }, cols, ...parts);
    table.style.width = `calc(var(--first) + ${3 * ls.length} * var(--col))`; // set from script: the CSP refuses style attributes in markup
    return table;
  }

  // Three numbers for an item. A blank is a dash, never 0.
  function cellsFor(col, i) {
    return COUNTS.map((k, j) => h('td', { class: 'num' + itemClass(i, j) + (col[k] === null ? ' none' : '') },
      col[k] === null ? dash(t('common.notRecorded')) : number(col[k])));
  }
  function totalRow(total, ls) {
    return h('tr', { class: 'total' },
      h('th', { scope: 'row', class: 'first' }, h('span', null, t('needs.total')),
        h('span', { class: 'sub' }, t('needs.answered', { n: number(total.answered), m: number(total.m) }))),
      ls.flatMap((l, i) => cellsFor(total.cols[i], i)));
  }

  // The schools of a group: largest need first, at most SHOW unless 'Show all'.
  function schoolRows(g, ls, part, key) {
    const list = order(g.rows.slice(), (r) => r.need, true, (r) => r.s.name || r.s.cerd);
    const more = kept.more.has(key);
    const shown = more ? list : list.slice(0, SHOW);
    const rows = shown.map((r) => {
      const s = r.s;
      const reason = (v) => (!r.form ? 'needs.noForm' : v === NOT_ASKED ? 'needs.notAskedCell' : 'common.notRecorded');
      const cells = ls.flatMap((l, i) => {
        const v = r.vals[i];
        const ok = v && v !== NOT_ASKED;
        return COUNTS.map((c, j) => {
          const x = ok && typeof v[c] === 'number' ? v[c] : null;
          return h('td', { class: 'num' + itemClass(i, j) + (x === null ? ' none' : ''), 'data-label': t(HEADS[c]) },
            x !== null ? number(x) : v === NOT_ASKED || !r.form ? h('span', { class: 'quiet' }, t(reason(v))) : dash(t(reason(v))));
        });
      });
      return h('tr', { class: 'school' },
        h('td', { class: 'first' },
          h('a', { href: '#/school/' + encodeURIComponent(s.cerd) + '/' + tabOf(part), 'data-focus': 'school-' + s.cerd }, arabic(s.name || t('needs.cerd', { cerd: s.cerd }), 'span')),
          h('small', null, t('needs.cerd', { cerd: s.cerd }), s.caza ? [', ', arabic(s.caza)] : null, r.form ? null : [', ', t('needs.noForm')])),
        cells);
    });
    if (list.length > SHOW && !more) {
      rows.push(h('tr', { class: 'more' }, h('td', { class: 'first' },
        button(t('needs.showAll', { n: number(list.length) }), { 'data-focus': 'more-' + key, onclick: () => { kept.more.add(key); draw(); } })),
      ls.flatMap((l, i) => COUNTS.map((c, j) => h('td', { class: 'num' + itemClass(i, j) })))));
    }
    return rows;
  }

  // ---- Excel: sheet 1 the groups (and all schools), sheet 2 each school with its CERD
  async function exportExcel(go) {
    if (!last) return;
    go.disabled = true;
    try {
      const { groups, total, ls } = last;
      const numbers = (cols) => cols.flatMap((c) => COUNTS.map((k) => (c[k] === null ? '' : c[k])));
      const head = [t('needs.by.' + kept.by), t('needs.schools'), t('needs.answeredHead'), ...ls.flatMap((l) => COUNTS.map((c) => `${l.label}, ${t(HEADS[c])}`))];
      const sheetGroups = [head, [t('needs.total'), total.m, total.answered, ...numbers(total.cols)],
        ...groups.map((g) => [g.label, g.agg.m, g.agg.answered, ...numbers(g.agg.cols)])];
      const schoolHead = ['CERD', 'Name', 'Governorate', 'Caza', 'Cluster', 'Level', t('needs.by.' + kept.by), ...ls.flatMap((l) => COUNTS.map((c) => `${l.label}, ${t(HEADS[c])}`))];
      const schoolRowsOut = [];
      for (const g of groups) {
        const list = order(g.rows.slice(), (r) => r.need, true, (r) => r.s.name || r.s.cerd);
        for (const r of list) {
          const s = r.s;
          const vals = r.vals.flatMap((v) => COUNTS.map((c) => (v && v !== NOT_ASKED && typeof v[c] === 'number' ? v[c] : '')));
          schoolRowsOut.push([s.cerd, s.name, text(s.gov), text(s.caza), text(s.mcluster), text(s.level), g.label, ...vals]);
        }
      }
      const url = URL.createObjectURL(await writeXlsx([
        { name: t('needs.sheetGroups'), rows: sheetGroups },
        { name: t('needs.sheetSchools'), rows: [schoolHead, ...schoolRowsOut] },
      ], { compress: true }));
      const a = h('a', { href: url, download: `mehe-needs-${store.today()}.xlsx` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      toast(t('needs.exported', { n: groups.length }));
    } catch { toast(t('needs.exportFailed'), true); }
    go.disabled = false;
  }

  draw();
  return { update: () => { if (el.isConnected) draw(); } };
}
