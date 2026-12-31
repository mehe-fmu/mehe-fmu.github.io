// Partner tracker: every partner assignment, filtered, grouped or sorted, with bulk update and CSV export.
import * as store from '../store.js';
import { h, add, fill, button, field, select, rail, legend, nextLine, skippedLine, waitText, arabic, number, date, stepName, partnerName, pendingName, empty, toast, csv, download, keepFocus, uncover, invalid, guard, clearToast, partly } from '../ui.js';
import { openRecord, statusChoice } from './record.js';
import { t, addWords } from '../words.js';
import meaningWords from '../words/today-look.js';

addWords(meaningWords);
import { tag, waitTone } from '../look.js';

export const needs = ['partners'];
export const later = ['facts']; // names, filters by place and the unmatched list fill in when they arrive
const PAGE = 100;
const NONE = { q: '', gov: '', caza: '', partner: '', status: '', step: '', damage: '', type: '', skipped: '', days: '' };
const SCHOOL_ONLY = ['gov', 'caza', 'damage', 'type']; // cannot be applied to assignments with no school
const f = { ...NONE };
let order = 'partner', more = false;
const OPEN_UP_TO = 60; // with all partners shown, more rows than this start as closed groups
const opened = new Map(); // partner -> open or closed, as the person left it
let openedFor = '';

const { fold, compare } = store;
const partnerOf = (r) => partnerName(r.a);
// The waiting words as a label: red when late, amber after a week, green when all steps are done.
const waitTag = (a, p) => tag(waitText(a, p).textContent, p.closed ? '' : !p.step ? 'green' : waitTone(p.wait, store.LATE_DAYS));

function matches(r) {
  const s = r.school;
  for (const [k, v] of Object.entries(f)) {
    if (v === '' || (!s && SCHOOL_ONLY.includes(k))) continue;
    if (k === 'q' && !fold(`${r.cerd} ${s?.name || ''}`).includes(fold(v).trim())) return false;
    if ((k === 'gov' || k === 'caza' || k === 'type') && s[k] !== v) return false;
    if (k === 'damage' && (store.damageOf(s) || 'missing') !== v) return false;
    if (k === 'partner' && partnerOf(r) !== v) return false;
    if (k === 'status' && r.a.status !== v) return false;
    if (k === 'step' && (v === 'done' ? r.p.next >= 0 : r.p.step !== v)) return false;
    if (k === 'skipped' && !r.p.skipped.length) return false;
    if (k === 'days' && !(r.p.waiting && r.p.wait !== null && r.p.wait >= Number(v))) return false;
  }
  return true;
}

export function render(el, ctx) {
  const admin = ctx.canEdit;
  const selected = new Set();
  if (!ctx.can('damage')) f.damage = ''; // without it every school would count as not assessed
  let page = 0, rows = [], lost = [], ready = false;
  // Coming from "Check them" on Today: only the steps out of order, nothing else filtered.
  if (ctx.param === 'unrecorded') {
    Object.assign(f, NONE, { skipped: '1' });
    opened.clear(); // groups closed earlier must not hide what was asked for
    history.replaceState(history.state, '', '#/tracker');
  }

  // ---- filter bar, built once so that typing is never interrupted
  const changed = () => { page = 0; draw(); };
  const control = (key, label, node, event = 'change') => {
    node.value = f[key];
    node.addEventListener(event, () => { f[key] = node.value; if (key === 'gov') f.caza = ''; changed(); });
    const pill = field(label, node);
    pill.className = 'pill';
    return pill;
  };
  const search = h('input', { type: 'search', size: 24, autocomplete: 'off', dir: 'auto', placeholder: t('common.searchSchools') });
  const boxes = {
    gov: h('select', null), caza: h('select', null), partner: h('select', null), status: h('select', null), type: h('select', null),
    step: select([['', t('tracker.all')], ...store.STEPS.map((k) => [k, stepName(k)]), ['done', t('tracker.allDone')]], f.step),
    damage: select([['', t('tracker.all')], ...store.DAMAGE.map((d) => [d, t('today.damage.' + d.toLowerCase())]), ['missing', t('today.damage.missing')]], f.damage),
    skipped: select([['', t('tracker.all')], ['1', t('tracker.onlyOutOfOrder')]], f.skipped),
    days: h('input', { type: 'number', min: 0, max: 9999, inputmode: 'numeric' }),
  };
  const moreBox = h('div', { class: 'tags morefilters', id: 'more-filters', hidden: !more },
    control('status', t('tracker.status'), boxes.status), control('step', t('tracker.nextStepLabel'), boxes.step),
    ctx.can('damage') ? control('damage', t('fields.damage'), boxes.damage) : null, control('type', t('fields.type'), boxes.type),
    control('skipped', t('tracker.stepOrder'), boxes.skipped), control('days', t('tracker.minDays'), boxes.days, 'input'));
  const moreButton = button(t('common.moreFilters'), { class: 'pill', 'aria-expanded': String(more), 'aria-controls': 'more-filters', onclick: () => { more = !more; moreBox.hidden = !more; moreButton.setAttribute('aria-expanded', String(more)); } });
  const filterToggle = button(t('tracker.filters'), { class: 'filter-toggle', 'aria-expanded': 'false', 'aria-controls': 'filter-set', onclick: () => {
    const open = filterSet.classList.toggle('open'); filterToggle.setAttribute('aria-expanded', String(open)); } });
  const filterSet = h('div', { class: 'filter-set', id: 'filter-set' },
    h('div', { class: 'tags' }, control('gov', t('fields.gov'), boxes.gov), control('caza', t('fields.caza'), boxes.caza), control('partner', t('tracker.partner'), boxes.partner), moreButton,
      moreBox));
  const tags = h('div', { class: 'tags' });

  // Enter in the search box goes to the first result.
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); results.querySelector('[data-rec],.c-name a,.fold')?.focus(); } });
  // After selecting: from the top of the list, or from a ticked row, straight to the bulk fields.
  const toBulk = () => bulk?.focus();

  const orderButtons = [['partner', t('tracker.groupByPartner')], ['longest', t('tracker.sortLongest')]].map(([id, label]) =>
    button(label, { 'data-focus': 'order-' + id, 'data-order': id, onclick: () => { order = id; changed(); } }));
  const count = h('p', { class: 'count', role: 'status' });
  const undoBar = h('div', { class: 'undo', role: 'status' });
  const results = h('div', { class: 'results' });
  const folding = h('div', { class: 'folding', hidden: true },
    button(t('tracker.expandAll'), { class: 'plain', 'data-focus': 'expand', onclick: () => foldAll(true) }),
    button(t('tracker.collapseAll'), { class: 'plain', 'data-focus': 'collapse', onclick: () => foldAll(false) }));
  const orphanBox = h('section', { class: 'orphans' });

  el.append(
    h('div', { class: 'head' }, h('h1', null, t('tracker.title')), h('div', { class: 'r' }, button(t('tracker.export'), { onclick: exportCsv }))),
    h('div', { class: 'tags' }, control('q', t('common.search'), search, 'input'), filterToggle, filterSet, tags),
    h('div', { class: 'listhead' }, count, h('div', { class: 'seg', role: 'group', 'aria-label': t('tracker.arrange') }, orderButtons)),
    h('details', { class: 'trk-meaning' }, h('summary', null, t('todayPage.meaning')), legend()), folding, undoBar, results, orphanBox);

  // ---- bulk update (administrators)
  const bulk = admin ? buildBulk() : null;
  if (bulk) el.append(bulk.el);

  function options(node, values, key) {
    const list = [...new Set(values.filter(Boolean))].sort(compare);
    if (f[key] && !list.includes(f[key])) list.push(f[key]);
    const sig = JSON.stringify(list);
    if (node.dataset.sig !== sig) {
      node.dataset.sig = sig;
      fill(node, h('option', { value: '' }, t('tracker.all')), list.map((v) => h('option', { value: v, lang: /[\u0600-\u06ff]/.test(v) ? 'ar' : null }, v)));
    }
    node.value = f[key];
  }

  function draw() {
    ready = store.loaded('facts');
    const all = store.assignments().map((r) => ({ ...r, p: store.progress(r.a) }));
    const found = ready ? all.filter((r) => r.school) : all;
    const placed = found.filter((r) => r.school);
    options(boxes.gov, placed.map((r) => r.school.gov), 'gov');
    options(boxes.caza, placed.filter((r) => !f.gov || r.school.gov === f.gov).map((r) => r.school.caza), 'caza');
    options(boxes.partner, all.map(partnerOf), 'partner');
    options(boxes.status, all.map((r) => r.a.status), 'status');
    options(boxes.type, placed.map((r) => r.school.type), 'type');

    rows = found.filter(matches);
    lost = ready ? all.filter((r) => !r.school && matches(r)).sort(store.byWait) : [];
    rows.sort(order === 'partner' ? (a, b) => compare(partnerOf(a), partnerOf(b)) || store.byWait(a, b) : store.byWait);
    // Choosing another partner starts the groups afresh.
    if (openedFor !== f.partner) { openedFor = f.partner; opened.clear(); }
    // A row that is filtered out is never changed by a bulk update.
    const visible = new Set([...rows, ...lost].map((r) => r.key));
    for (const k of selected) if (!visible.has(k)) selected.delete(k);

    // A filter in use is highlighted.
    for (const [key, node] of [['q', search], ...Object.entries(boxes)]) node.parentElement?.classList.toggle('on', f[key] !== ''); // a control this person does not get has no parent
    keepFocus(el, () => {
      drawTags();
      orderButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.order === order)));
      drawRows();
      drawOrphans(ready && all.some((r) => !r.school));
    });
    bulk?.update();
    drawCount();
  }

  function drawCount() {
    fill(count,
      selected.size ? button(t('bulk.go'), { class: 'plain inline go', 'data-focus': 'go', onclick: toBulk }) : null,
      h('span', null, t('tracker.countAt', { assignments: t('common.assignment', { n: rows.length }), schools: t('common.school', { n: new Set(rows.map((r) => r.cerd)).size }) })),
      lost.length ? [' ', button(t('tracker.countOrphans', { n: lost.length }), {
        class: 'plain inline', 'data-focus': 'orphans',
        onclick: () => { const head = orphanBox.querySelector('h2'); head.focus(); head.scrollIntoView({ block: 'start' }); },
      })] : null);
  }

  const tagLabel = (k, v) => {
    const names = { q: t('common.search'), gov: t('fields.gov'), caza: t('fields.caza'), partner: t('tracker.partner'), status: t('tracker.status'), step: t('tracker.nextStepLabel'), damage: t('fields.damage'), type: t('fields.type'), skipped: t('tracker.stepOrder'), days: t('tracker.minDays') };
    const shown = k === 'step' || k === 'damage' || k === 'skipped' ? boxes[k].selectedOptions[0]?.textContent : v;
    return names[k] + ': ' + shown;
  };
  const active = () => Object.entries(f).filter(([, v]) => v !== '');
  function clearFilter(k) {
    for (const key of k ? [k] : Object.keys(NONE)) {
      f[key] = '';
      if (key === 'gov') f.caza = '';
      (key === 'q' ? search : boxes[key]).value = '';
    }
    changed();
    search.focus();
  }
  function drawTags() {
    const on = active();
    fill(tags, on.map(([k, v]) => h('button', { type: 'button', class: 'tag', 'data-focus': 'tag-' + k, 'aria-label': t('tracker.removeFilter', { filter: tagLabel(k, v) }), onclick: () => clearFilter(k) },
      h('span', { dir: 'auto' }, tagLabel(k, v)), h('span', { class: 'x', 'aria-hidden': 'true' }, '×'))),
      on.length ? button(t('common.clearFilters'), { class: 'plain', 'data-focus': 'clear', onclick: () => clearFilter() }) : null);
  }

  // ---- rows
  const tick = (label, checked, onchange, focus) => h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked, 'aria-label': label, 'data-focus': focus, onchange }));
  function toggle(list, on) { for (const r of list) on ? selected.add(r.key) : selected.delete(r.key); draw(); uncover(); }
  const schoolName = (r) => (r.school ? r.school.name : ready ? t('tracker.noMatchTitle') : '');

  function rowEl(r, partnerColumn) {
    const s = r.school;
    const name = schoolName(r) || t('tracker.cerd', { cerd: r.cerd });
    const status = r.a.status && r.a.status !== 'Assigned' ? r.a.status : '';
    return h('tr', { role: 'row', class: selected.has(r.key) ? 'on' : null },
      admin ? h('td', { role: 'cell', class: 'c-sel' }, tick(t('tracker.select', { school: name, partner: partnerOf(r) }), selected.has(r.key), (e) => toggle([r], e.target.checked), 'sel-' + r.key),
        selected.has(r.key) ? button(t('bulk.go'), { class: 'skipto', 'data-focus': 'go-' + r.key, onclick: toBulk }) : null) : null,
      h('td', { role: 'cell', class: 'c-name' },
        s || !ready ? h('a', { href: '#/school/' + encodeURIComponent(r.cerd), 'data-focus': 'school-' + r.key }, s ? arabic(s.name, 'b') : pendingName()) : h('b', null, name),
        h('small', null, t('tracker.cerd', { cerd: r.cerd }), s?.caza ? [', ', arabic(s.caza)] : null, status ? ', ' + status : null)),
      partnerColumn ? h('td', { role: 'cell', class: 'c-partner' }, partnerOf(r)) : null,
      h('td', { role: 'cell', class: 'c-steps' }, rail(r.a, r.p), nextLine(r.p), skippedLine(r.p)),
      h('td', { role: 'cell', class: 'c-wait' }, waitTag(r.a, r.p)),
      admin ? h('td', { role: 'cell', class: 'c-act' }, button(t('tracker.recordStep'), {
        'data-rec': r.key, 'aria-label': t('panel.recordFor', { school: name, partner: partnerOf(r), cerd: r.cerd }),
        onclick: (e) => openRecord(r.key, e.currentTarget),
      })) : null);
  }

  // ---- partner groups
  const isOpen = (p) => opened.get(p) ?? (f.partner !== '' || rows.length <= OPEN_UP_TO);
  const groups = () => {
    const map = new Map();
    for (const r of rows) (map.get(partnerOf(r)) || map.set(partnerOf(r), []).get(partnerOf(r))).push(r);
    return map;
  };
  // "12 assignments. Next step: BoQ sent to Engineering (2), Access permission (2). Suspended (2)"
  function summary(group) {
    const next = new Map(), other = new Map(); // other: closed or finished, so no next step
    for (const r of group) {
      const into = r.p.closed || !r.p.step ? other : next;
      const word = r.p.closed ? r.a.status : r.p.step ? stepName(r.p.step) : t('tracker.allDone');
      into.set(word, (into.get(word) || 0) + 1);
    }
    const tally = (map) => [...map].sort((a, b) => b[1] - a[1]).map(([name, n]) => t('tracker.tally', { name, n: number(n) })).join(', ');
    const waits = group.filter((r) => r.p.waiting && r.p.wait !== null).map((r) => r.p.wait);
    const late = waits.filter((w) => w > store.LATE_DAYS).length;
    return [t('common.assignment', { n: group.length }), next.size && t('tracker.groupNext', { steps: tally(next) }), other.size && tally(other),
      late && t('tracker.groupLate', { n: number(late) }), waits.length && t('tracker.groupLongest', { n: Math.max(...waits) })].filter(Boolean).join('. ');
  }
  let groupIds = 0;
  function groupRow(p, group, columns) {
    const open = isOpen(p);
    const chosen = group.filter((x) => selected.has(x.key)).length;
    const id = 'group-summary-' + ++groupIds;
    let box = null;
    if (admin) {
      box = tick(t('tracker.selectAllOf', { partner: p }), chosen === group.length, (e) => toggle(group, e.target.checked), 'group-' + p);
      box.firstChild.indeterminate = chosen > 0 && chosen < group.length;
    }
    return h('tr', { role: 'row', class: 'group-row' },
      admin ? h('td', { role: 'cell', class: 'c-sel' }, box) : null,
      h('th', { role: 'rowheader', colspan: columns - (admin ? 1 : 0), scope: 'colgroup' },
        h('button', { type: 'button', class: 'fold', 'aria-expanded': String(open), 'aria-describedby': id, 'data-focus': 'fold-' + p, onclick: () => { opened.set(p, !open); draw(); uncover(); } },
          h('span', { class: 'chevron', 'aria-hidden': 'true' }), arabic(p, 'b')),
        h('span', { class: 'quiet', id }, summary(group)),
        chosen ? h('span', { class: 'picked' }, t('tracker.selected', { n: chosen })) : null));
  }

  // What the eye reads under an open group's line. Hidden from screen readers, which have the table's own headings.
  const columnNames = () => h('tr', { class: 'col-head', 'aria-hidden': 'true' },
    admin ? h('td', { class: 'c-sel' }) : null,
    h('td', { class: 'c-name' }, t('tracker.school')), h('td', { class: 'c-steps' }, t('tracker.steps')), h('td', { class: 'c-wait' }, t('tracker.waiting')),
    admin ? h('td', { class: 'c-act' }) : null);

  // units: { r } is one row; { group, partner } is the line of a closed group.
  function table(units, grouped, label) {
    const partnerColumn = !grouped;
    const columns = 3 + (partnerColumn ? 1 : 0) + (admin ? 2 : 0);
    const body = [];
    const all = grouped ? groups() : null;
    let last = null;
    for (const u of units) {
      const p = u.r ? partnerOf(u.r) : u.partner;
      if (grouped && p !== last) {
        last = p;
        body.push(groupRow(p, all.get(p), columns));
        if (u.r) body.push(columnNames());
      }
      if (u.r) body.push(rowEl(u.r, partnerColumn));
    }
    // Selecting the page includes the schools inside its closed groups.
    const list = units.flatMap((u) => (u.r ? [u.r] : u.group));
    // Grouped: the top row keeps the names for screen readers only. They are shown under each open group, where the columns are.
    const head = (text) => h('th', { role: 'columnheader', scope: 'col' }, grouped ? h('span', { class: 'sr' }, text) : text);
    return h('table', { class: 'trk' + (admin ? ' admin' : '') + (grouped ? ' grouped' : ''), role: 'table', 'aria-label': label },
      h('thead', null, h('tr', { role: 'row' },
        admin ? h('th', { role: 'columnheader', class: 'c-sel' }, add(tick(t('tracker.selectPage'), list.length > 0 && list.every((r) => selected.has(r.key)), (e) => toggle(list, e.target.checked), 'page-' + label), h('span', { class: 'cards-only', 'aria-hidden': 'true' }, t('tracker.selectPage')))) : null,
        head(t('tracker.school')), partnerColumn ? head(t('tracker.partner')) : null, head(t('tracker.steps')), head(t('tracker.waiting')),
        admin ? h('th', { role: 'columnheader' }, h('span', { class: 'sr' }, t('tracker.recordStep'))) : null)),
      h('tbody', null, body));
  }

  // What the pages are made of: every row, or for a closed group just its line.
  function allUnits() {
    if (order !== 'partner') return rows.map((r) => ({ r }));
    return [...groups()].flatMap(([partner, group]) => (isOpen(partner) ? group.map((r) => ({ r })) : [{ partner, group }]));
  }
  function foldAll(open) {
    for (const p of groups().keys()) opened.set(p, open);
    page = 0;
    draw();
  }

  function drawRows() {
    folding.hidden = order !== 'partner' || !rows.length;
    if (!rows.length) {
      const n = active().length;
      fill(results, !store.assignments().length ? empty(t('tracker.emptyNone'))
        : n ? empty(t('tracker.emptyFilters', { n }), button(t('common.clearFilters'), { 'data-focus': 'clear2', onclick: () => clearFilter() }))
          : empty(t('states.noResults')));
      return;
    }
    const units = allUnits();
    page = Math.max(0, Math.min(page, Math.ceil(units.length / PAGE) - 1));
    const shown = units.slice(page * PAGE, (page + 1) * PAGE);
    const before = units.slice(0, page * PAGE).filter((u) => u.r).length;
    const inRows = units.filter((u) => u.r).length, onPage = shown.filter((u) => u.r).length;
    // The keyboard goes on to the first row of the new page.
    const go = (by) => { page += by; draw(); results.scrollIntoView({ block: 'start' }); results.querySelector('.c-name a,.fold')?.focus(); };
    fill(results, h('div', { class: 'panel' }, table(shown, order === 'partner', t('tracker.title'))),
      units.length > PAGE ? h('nav', { class: 'pager', 'aria-label': t('tracker.pages') },
        button(t('tracker.previous'), { 'data-focus': 'prev', disabled: page === 0, onclick: () => go(-1) }),
        h('span', null, t('tracker.range', { from: number(before + (onPage ? 1 : 0)), to: number(before + onPage), total: number(inRows) })),
        button(t('tracker.next'), { 'data-focus': 'next', disabled: (page + 1) * PAGE >= units.length, onclick: () => go(1) }),
        admin ? button(t('tracker.selectAll', { n: rows.length }), { class: 'plain', 'data-focus': 'all', onclick: () => toggle(rows, true) }) : null) : null);
  }

  function drawOrphans(any) {
    orphanBox.hidden = !any;
    if (!any) return;
    fill(orphanBox, h('h2', { tabindex: '-1', id: 'no-match' }, t('tracker.noMatchTitle') + ' (' + number(lost.length) + ')'), h('p', { class: 'quiet' }, t('tracker.noMatchText')),
      lost.length ? h('div', { class: 'panel' }, table(lost.slice(0, 100).map((r) => ({ r })), false, t('tracker.noMatchTitle'))) : empty(t('tracker.noMatchFiltered')));
  }

  function exportCsv() {
    const out = [...rows, ...lost].map((r) => {
      const track = r.a.track;
      return [partnerOf(r), r.cerd, schoolName(r), r.school?.gov || '', r.school?.caza || '', r.a.status,
        ...store.STEPS.map((k) => (track[k] ? (track[k].na ? t('panel.notNeeded') : track[k].d || t('steps.done')) : '')),
        track.accept?.by || '', r.p.step ? stepName(r.p.step) : t('tracker.allDone'), r.p.waiting && r.p.wait !== null ? r.p.wait : '', r.p.skipped.map(stepName).join('; ')];
    });
    const head = [t('tracker.partner'), t('fields.cerd'), t('fields.name'), t('fields.gov'), t('fields.caza'), t('tracker.status'), ...store.STEPS.map(stepName),
      t('panel.acceptedBy'), t('tracker.nextStepLabel'), t('tracker.daysWaiting'), t('tracker.outOfOrderShort')];
    download(`mehe-partner-tracker-${store.today()}.csv`, csv([head, ...out]));
    toast(t('tracker.exported', { n: out.length }));
  }

  // The last bulk save can be put back: the same save with "was" and "set" swapped.
  const resultText = (value, n) => t(!value ? 'bulk.cleared' : value.na ? 'bulk.marked' : 'tracker.bulkSaved', { n });
  function offerUndo(changes, value) {
    const message = h('div', { class: 'msg', role: 'alert' });
    const run = async (list, pressed) => {
      pressed.disabled = true;
      clearToast();
      try {
        const { saved, failed } = await store.saveOrThrow(list.map(store.reverse));
        if (failed.length) {
          line.remove(); // partly put back: what it said is no longer true
          throw { text: partly({ saved, failed }, true) };
        }
        // Rows left alone because someone else changed them stay named.
        if (list.length === changes.length) fill(undoBar); else { undo.remove(); line.remove(); }
        toast(t('bulk.undone', { n: saved.length }));
        pressed.remove();
        search.focus();
      } catch (e) {
        pressed.disabled = false;
        if (e.code !== 'conflict') return fill(message, h('p', { class: 'bad' }, e.text || t('errors.server')));
        const bad = new Set((e.data?.items || []).map((x) => x.i));
        const rest = list.filter((c, i) => !bad.has(i));
        const other = rest.length && rest.length < list.length ? button(t('bulk.undoOthers', { n: rest.length }), { onclick: () => run(rest, other) }) : null;
        fill(message, h('p', { class: 'bad' }, bad.size ? t('bulk.undoBlocked', { schools: list.filter((c, i) => bad.has(i)).map((c) => t('tracker.cerd', { cerd: c.cerd })).join(', ') }) : t('bulk.undoConflict')), other);
        other?.focus();
      }
    };
    const undo = button(t('bulk.undo'), { 'data-focus': 'undo', onclick: () => { fill(message); run(changes, undo); } });
    const line = h('p', null, resultText(value, changes.length));
    fill(undoBar, line, undo,
      button(t('common.close'), { class: 'plain', onclick: () => { fill(undoBar); search.focus(); } }), message);
    return undo;
  }

  function buildBulk() {
    const stepBox = select([['', t('bulk.choose')], ...store.STEPS.map((k, i) => [k, `${i + 1}. ${stepName(k)}`])], '');
    const dateBox = h('input', { type: 'date', value: store.today() });
    const noteBox = h('input', { type: 'text', maxlength: 2000, dir: 'auto' });
    const total = h('b', { role: 'status' });
    const noteField = field(t('panel.note'), noteBox);
    const typed = guard(noteField);
    const message = h('div', { class: 'msg', role: 'alert' });
    const confirm = h('div', { class: 'confirm', hidden: true });
    let picked = false; // the person chose the step, so it is not changed for them
    let selection = ''; // a confirmation belongs to the rows it listed
    const record = button(t('panel.submit'), { class: 'primary', 'data-focus': 'bulk-record', onclick: () => ask('done') });
    const skip = button(t('panel.notNeeded'), { onclick: () => ask('na') });
    const undoStep = button(t('panel.markNotDone'), { class: 'danger', onclick: () => ask('clear') });
    const clear = button(t('tracker.clearSelection'), { class: 'plain', onclick: () => typed.leave(() => { selected.clear(); noteBox.value = ''; fill(message); draw(); search.focus(); }) });
    // On a phone the bar stays small until the person asks for the fields.
    const openBar = button(t('tracker.changeSelected'), { class: 'bulk-toggle', 'aria-expanded': 'false', onclick: () => openBar.setAttribute('aria-expanded', String(node.classList.toggle('open'))) });
    const node = h('section', { class: 'bulk', hidden: true, 'aria-label': t('tracker.bulk') },
      h('div', { class: 'bulk-head' }, total, openBar), h('div', { class: 'bulk-fields' }, field(t('panel.step'), stepBox), field(t('panel.date'), dateBox), noteField),
      h('div', { class: 'actions' }, record, skip, undoStep, clear), confirm, message);
    for (const x of [stepBox, dateBox, noteBox]) x.addEventListener('input', () => { confirm.hidden = true; fill(message); if (x === stepBox) picked = stepBox.value !== ''; });

    // Keyboard focus is never left behind the bar.
    const pad = new ResizeObserver(() => {
      const bottom = document.querySelector('.bottom');
      const under = bottom && getComputedStyle(bottom).display !== 'none' ? bottom.offsetHeight : 0;
      document.documentElement.style.scrollPaddingBottom = node.offsetHeight ? node.offsetHeight + under + 16 + 'px' : '';
      uncover();
    });
    pad.observe(node);
    ctx.onLeave(() => { pad.disconnect(); document.documentElement.style.scrollPaddingBottom = ''; });

    const chosen = () => [...rows, ...lost].filter((r) => selected.has(r.key));
    function ask(kind) {
      fill(message);
      confirm.hidden = true;
      const step = stepBox.value;
      const fail = (key, target) => { fill(message, h('p', { class: 'bad' }, t(key))); invalid(target, message); node.classList.add('open'); target.focus(); };
      if (!step) return fail('bulk.chooseStep', stepBox);
      if (kind === 'done' && !dateBox.value) return fail('panel.dateRequired', dateBox);
      const list = kind === 'clear' ? chosen().filter((r) => r.a.track[step]) : chosen();
      if (!list.length) return fail('bulk.noneHave', stepBox);
      const value = kind === 'clear' ? null : kind === 'na' ? { na: true } : { d: dateBox.value };
      if (value && noteBox.value.trim()) value.n = noteBox.value.trim();

      const earlier = store.STEPS.slice(0, store.STEPS.indexOf(step));
      let missing = 0, replaced = 0;
      const warn = (text) => h('span', { class: 'warn', dir: 'auto' }, text);
      const schools = list.map((r) => {
        const gaps = kind === 'clear' ? [] : earlier.filter((k) => !r.a.track[k]);
        const after = kind === 'done' ? earlier.filter((k) => r.a.track[k]?.d > value.d).pop() : null;
        const had = r.a.track[step];
        const old = had ? (had.na ? t('panel.notNeeded') : had.d ? date(had.d) : t('common.noDate')) : '';
        if (gaps.length) missing++;
        if (had) replaced++;
        // A note is never lost without saying so: it is kept unless a new one was typed, or the step is removed.
        const lost = had?.n && (!value || (value.n && value.n !== had.n));
        return h('li', null,
          h('span', null, t('tracker.cerd', { cerd: r.cerd }) + ' '), r.school ? arabic(r.school.name) : t('tracker.noMatchTitle'),
          gaps.length ? warn(t('bulk.missing', { steps: gaps.map(stepName).join('; ') })) : null,
          after ? warn(t('panel.beforeEarlier', { step: stepName(after), date: date(r.a.track[after].d) })) : null,
          had ? warn(t(kind === 'clear' ? 'bulk.removes' : 'bulk.replaces', { value: old })) : null,
          lost ? warn(t(value ? 'bulk.noteReplaced' : 'bulk.noteRemoved', { note: had.n })) : had?.n ? h('span', { class: 'quiet', dir: 'auto' }, t('bulk.noteKept', { note: had.n })) : null);
      });
      const hadWorks = step === 'works' && kind !== 'done' && list.some((r) => r.a.status === 'Works in progress' && r.a.track.works);
      const statusBox = hadWorks ? statusChoice() : null;
      const question = kind === 'clear' ? t('bulk.confirmClear', { step: stepName(step), n: list.length })
        : t(kind === 'na' ? 'tracker.confirmNotNeeded' : 'tracker.confirmRecord', { step: stepName(step), n: list.length, date: kind === 'done' ? date(value.d) : '' });
      const cancel = button(t('common.cancel'), { onclick: () => { confirm.hidden = true; record.focus(); } });
      const yes = button(kind === 'clear' ? t('panel.markNotDone') : kind === 'na' ? t('panel.notNeeded') : t('panel.submit'),
        { class: kind === 'clear' ? 'danger' : 'primary', onclick: () => apply(list, step, value, yes, cancel, statusBox?.value) });
      fill(confirm,
        h('p', null, question),
        missing ? h('p', { class: 'warn' }, t('bulk.missingCount', { n: missing })) : null,
        replaced && kind !== 'clear' ? h('p', { class: 'warn' }, t('tracker.confirmReplace', { n: replaced })) : null,
        kind === 'done' && value.d > store.today() ? h('p', { class: 'warn' }, t('panel.dateFuture')) : null,
        h('ul', { class: 'chosen', tabindex: '0', 'aria-label': t('bulk.list') }, schools),
        statusBox ? field(t('panel.statusAfter'), statusBox) : null,
        h('div', { class: 'actions' }, yes, cancel));
      confirm.hidden = false;
      node.classList.add('open');
      (kind === 'clear' ? cancel : yes).focus();
    }

    async function apply(list, step, value, yes, cancel, status) {
      yes.disabled = cancel.disabled = record.disabled = skip.disabled = undoStep.disabled = true;
      fill(yes, t('panel.submitting'));
      let next = search;
      try {
        // Keep who accepted (the partner, unless it was already written down) and a note already there.
        const changes = list.map((r) => {
          let next = value && step === 'accept' && !value.na ? { ...value, by: r.a.track.accept?.by || r.a.entity } : value;
          if (next && !next.n && r.a.track[step]?.n) next = { ...next, n: r.a.track[step].n };
          return store.stepChange(r, step, next, r.a.status === 'Works in progress' && r.a.track.works ? status : '');
        });
        const { saved, failed } = await store.save(changes);
        const done = saved.map((i) => changes[i]).filter(Boolean);
        for (const c of done) selected.delete(c.cerd + '|' + c.id);
        if (done.length) next = offerUndo(done, value);
        if (failed.length) fill(message, h('p', { class: 'bad' }, t(failed.some((f) => f.error === 'unknown') ? 'tracker.partlyUnknown' : 'tracker.partlySaved', { saved: number(saved.length), failed: number(failed.length), n: failed.length })));
        else { selected.clear(); noteBox.value = ''; typed.done(); picked = false; toast(resultText(value, saved.length)); }
      } catch (e) {
        next = record;
        const theirs = (e.data?.items || []).slice(0, 5).map((x) => {
          const r = list[x.i];
          if (!r || !x.path.startsWith('track.')) return null;
          const now = x.now;
          return h('p', { class: 'theirs', dir: 'auto' }, t('tracker.cerd', { cerd: r.cerd }) + '. ' + t('panel.theirs', { value: now ? [now.na ? t('panel.notNeeded') : store.str(now.d) ? date(now.d) : t('common.noDate'), store.str(now.n)].filter(Boolean).join(', ') : t('steps.todo') }));
        });
        fill(message, h('p', { class: 'bad' }, e.text || t('errors.server')), theirs, e.code === 'offline' ? h('p', null, t('panel.kept')) : null);
      }
      record.disabled = skip.disabled = undoStep.disabled = false;
      confirm.hidden = true;
      draw();
      (selected.size ? record : next).focus();
    }

    return {
      el: node,
      focus() { node.classList.add('open'); openBar.setAttribute('aria-expanded', 'true'); confirm.hidden = true; stepBox.focus(); },
      update() {
        const now = [...selected].sort().join();
        if (now !== selection) { selection = now; confirm.hidden = true; }
        node.hidden = !selected.size;
        fill(total, t('tracker.selected', { n: selected.size }));
        if (!selected.size) { confirm.hidden = true; fill(message); node.classList.remove('open'); openBar.setAttribute('aria-expanded', 'false'); picked = false; return; }
        if (!picked) {
          const next = new Set(chosen().map((r) => r.p.step));
          stepBox.value = next.size === 1 ? [...next][0] || '' : '';
        }
      },
    };
  }

  draw();
  return { update: draw };
}
