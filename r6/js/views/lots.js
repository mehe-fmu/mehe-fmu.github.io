// CDR lots: what each lot is, who works on it and which schools are in it.
import { addWords, t } from '../words.js';
import words from '../words/lots.js';
import * as store from '../store.js';
import { tag } from '../look.js';
import { h, fill, button, field, arabic, date, number, empty, pendingName, toast, keepFocus, invalid, guard as guardForm } from '../ui.js';

addWords(words);
export const needs = ['lots', 'cdr'];
export const later = ['facts'];
export const css = ['lots'];

const f = { q: '', batch: '', status: '', firm: '' };
const open = new Set();
const EDIT = ['label', 'batch', 'lot', 'status', 'contractor', 'consultant', 'area', 'cdrNo', 'url', 'award', 'deadline', 'notes'];
const text = store.str;

function title(id, lot) {
  if (text(lot.label) || text(lot.name)) return text(lot.label) || text(lot.name);
  const batch = text(lot.batch).replace(/^batch\s*/i, ''), no = text(lot.lot).replace(/^lot\s*/i, '');
  return batch && no ? t('lots.batchLot', { batch, lot: no }) : t('lots.unnamed', { id });
}
// An assignment names its lot by batch and lot number; some name the lot itself.
function belongs(a, id, lot) {
  const has = (v) => v !== undefined && v !== null && v !== '';
  if (has(a.batch) && has(a.lot)) return String(a.batch) === String(lot.batch) && String(a.lot) === String(lot.lot);
  return a.lot === id || a.entity === id;
}

// Asks before text typed into a form on the page is thrown away: on cancel, another form, another page.
function keeper() {
  let form = null, shut = null;
  // Runs "then" at once when nothing would be lost (answers true), otherwise asks first.
  const leave = (then = () => {}) => {
    const go = () => { if (form?.box.isConnected) shut(); form = null; then(); };
    if (!form?.dirty()) { go(); return true; }
    form.leave(go);
    return false;
  };
  return { leave, watch(node, close) { form = guardForm(node); shut = close; } };
}
export function render(el, ctx) {
  let editing = null, loose = false;
  const guard = keeper();
  const shown = new Map();
  if (ctx.param) { open.add(ctx.param); Object.assign(f, { q: '', batch: '', status: '', firm: '' }); }

  const search = h('input', { type: 'search', autocomplete: 'off', dir: 'auto', value: f.q });
  search.addEventListener('input', () => { f.q = search.value; draw(); });
  const boxes = {};
  for (const key of ['batch', 'status', 'firm']) {
    boxes[key] = h('select', null);
    boxes[key].addEventListener('change', () => { f[key] = boxes[key].value; draw(); });
  }
  const clear = () => guard.leave(() => { for (const k in f) f[k] = ''; search.value = ''; draw(); search.focus(); });
  const reset = button(t('lots.clear'), { class: 'plain', onclick: clear });
  const count = h('p', { class: 'count', role: 'status' });
  const list = h('div', { class: 'lot-list' });
  el.append(h('h1', null, t('nav.lots')), h('p', { class: 'quiet' }, t('lots.intro')),
    h('div', { class: 'filters lot-filters' }, field(t('lots.search'), search), field(t('lots.batch'), boxes.batch), field(t('lots.status'), boxes.status), field(t('lots.firm'), boxes.firm)),
    count, reset, list);
  for (const box of [search, ...Object.values(boxes)]) box.parentElement.classList.add('pill');

  function options(key, values) {
    const all = [...new Set(values.filter(Boolean))].sort(store.compare);
    if (f[key] && !all.includes(f[key])) all.push(f[key]);
    const sig = JSON.stringify(all);
    if (boxes[key].dataset.sig !== sig) {
      boxes[key].dataset.sig = sig;
      fill(boxes[key], h('option', { value: '' }, t('lots.all')), all.map((v) => h('option', { value: v }, v)));
    }
    boxes[key].value = f[key];
  }

  function data() {
    const lots = Object.entries(store.file('lots.json')).filter(([, l]) => l && typeof l === 'object');
    lots.sort(([a, x], [b, y]) => (x.kind === 'consultancy') - (y.kind === 'consultancy') || store.compare(text(x.batch), text(y.batch)) || store.compare(text(x.lot), text(y.lot)) || store.compare(a, b));
    const rows = Object.entries(store.file('cdr.json')).flatMap(([cerd, l]) => (Array.isArray(l) ? l : []).filter(Boolean).map((a) => ({ cerd, a })));
    const used = new Set();
    const all = lots.map(([id, lot]) => {
      const mine = rows.filter((r) => belongs(r.a, id, lot));
      mine.forEach((r) => used.add(r));
      return { id, lot, name: title(id, lot), rows: mine.sort((a, b) => store.compare(a.cerd, b.cerd)) };
    });
    return { all, rest: rows.filter((r) => !used.has(r)).sort((a, b) => store.compare(a.cerd, b.cerd)) };
  }

  function schools(rows, key) {
    const ready = store.loaded('facts'), most = Math.min(shown.get(key) || 50, 300);
    const head = (k) => h('th', { scope: 'col' }, t(k));
    return h('div', { class: 'lot-schools' },
      h('table', { class: 'lot-table' },
        h('thead', null, h('tr', null, head('lots.school'), head('lots.caza'), store.can('damage') ? head('lots.damage') : null, head('lots.schoolStatus'))),
        h('tbody', null, rows.slice(0, most).map(({ cerd, a }) => {
          const s = store.school(cerd), damage = store.damageOf(s);
          return h('tr', null,
            h('td', null, h('a', { href: '#/school/' + encodeURIComponent(cerd), 'data-focus': `s-${key}-${cerd}` }, s ? arabic(s.name, 'b') : ready ? h('b', null, t('tracker.noMatchTitle')) : pendingName()),
              h('small', null, t('tracker.cerd', { cerd }))),
            h('td', { 'data-label': t('lots.caza') }, s?.caza ? arabic(s.caza) : h('span', { class: 'quiet' }, t('lots.none'))),
            store.can('damage') ? h('td', { 'data-label': t('lots.damage') }, damage ? t('today.damage.' + damage.toLowerCase()) : h('span', { class: 'quiet' }, t('today.damage.missing'))) : null,
            h('td', { 'data-label': t('lots.schoolStatus') }, text(a.status) || h('span', { class: 'quiet' }, t('lots.none'))));
        }))),
      rows.length > most ? h('p', { class: 'listfoot' }, h('span', { class: 'quiet' }, t('lots.showing', { shown: number(most), total: number(rows.length) })),
        most < 300 ? button(t('lots.more'), { 'data-focus': 'more-' + key, onclick: () => guard.leave(() => { shown.set(key, most + 50); draw(); }) }) : null) : null);
  }

  function card({ id, lot, name, rows }) {
    const cerds = new Set(rows.map((r) => r.cerd)).size;
    const fact = (k) => (text(lot[k]) ? [h('dt', null, t('lots.' + k)), h('dd', { dir: 'auto' }, k === 'deadline' ? date(lot[k]) : k === 'award' && Number.isFinite(Number(lot[k])) ? '$' + number(Number(lot[k])) : text(lot[k]))] : null);
    const url = /^https:\/\/\S+$/i.test(text(lot.url)) ? text(lot.url) : '';
    const isOpen = open.has(id);
    const show = isOpen ? t('lots.hide') : t('lots.schools', { n: cerds });
    return h('section', { class: 'lot panel', 'aria-labelledby': 'lot-' + id },
      h('div', { class: 'lot-head' }, h('h2', { id: 'lot-' + id, dir: 'auto' }, name), h('span', { class: 'lot-status' }, text(lot.status) ? tag(text(lot.status), '') : h('span', { class: 'quiet' }, t('lots.none')))),
      h('dl', null, ['contractor', 'consultant', 'area', 'cdrNo', 'award', 'deadline', 'notes'].map(fact),
        !text(lot.contractor) && !text(lot.consultant) ? [h('dt', null, t('lots.firm')), h('dd', { class: 'quiet' }, t('lots.none'))] : null),
      h('div', { class: 'lot-actions' },
        rows.length ? button(show, { 'aria-expanded': String(isOpen), 'data-focus': 'open-' + id, 'aria-label': `${show}, ${name}`, onclick: () => guard.leave(() => { isOpen ? open.delete(id) : open.add(id); draw(); }) })
          : h('span', { class: 'quiet' }, t('lots.noSchools')),
        url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', 'data-focus': 'url-' + id }, text(lot.cdrNo) ? t('lots.tender', { no: lot.cdrNo }) : t('lots.tenderPlain'), h('span', { class: 'sr' }, ', ' + name + ' ' + t('lots.newTab'))) : null,
        ctx.canEdit ? button(t('lots.edit'), { 'data-focus': 'edit-' + id, 'aria-label': `${t('lots.edit')}, ${name}`, onclick: () => edit(id) }) : null),
      isOpen && rows.length ? schools(rows, id) : null);
  }

  function draw() {
    if (editing) return; // a form with typed text is never redrawn under the person
    const { all, rest } = data();
    options('batch', all.map((x) => text(x.lot.batch)));
    options('status', all.map((x) => text(x.lot.status)));
    options('firm', all.flatMap((x) => [text(x.lot.contractor), text(x.lot.consultant)]));
    const q = store.fold(f.q).trim();
    const found = all.filter(({ lot, name, rows }) => (!f.batch || text(lot.batch) === f.batch) && (!f.status || text(lot.status) === f.status)
      && (!f.firm || text(lot.contractor) === f.firm || text(lot.consultant) === f.firm)
      && (!q || store.fold(name).includes(q) || rows.some((r) => store.fold(`${r.cerd} ${store.school(r.cerd)?.name || ''}`).includes(q))));
    const without = found.filter((x) => !text(x.lot.status)).length;
    fill(count, t('lots.count', { n: found.length, schools: t('common.school', { n: new Set(found.flatMap((x) => x.rows.map((r) => r.cerd))).size }) }), without ? '. ' + t('lots.noStatus', { n: without }) : '');
    reset.hidden = !Object.values(f).some(Boolean);
    for (const [key, box] of [['q', search], ...Object.entries(boxes)]) box.parentElement.classList.toggle('on', !!f[key]);
    keepFocus(list, () => fill(list,
      !all.length ? empty(t('lots.empty')) : !found.length ? empty(t('lots.noMatch'), button(t('lots.clear'), { onclick: clear })) : found.map(card),
      rest.length ? h('section', { class: 'lot panel' }, h('h2', null, t('lots.loose', { n: number(rest.length) })), h('p', { class: 'quiet' }, t('lots.looseText')),
        button(loose ? t('lots.hide') : t('lots.schools', { n: new Set(rest.map((r) => r.cerd)).size }), { 'aria-expanded': String(loose), 'data-focus': 'loose', onclick: () => guard.leave(() => { loose = !loose; draw(); }) }),
        loose ? schools(rest, '_loose') : null) : null));
  }

  const editButton = (id) => list.querySelector(`[data-focus="${CSS.escape('edit-' + id)}"]`);
  function edit(id) {
    if (editing) { guard.leave(() => edit(id)); return; }
    const lot = store.file('lots.json')[id] || {}, name = title(id, lot);
    const section = editButton(id)?.closest('.lot');
    if (!section) return;
    editing = id;
    const inputs = Object.fromEntries(EDIT.map((k) => [k, k === 'notes' ? h('textarea', { rows: 3, maxlength: 2000, dir: 'auto', value: text(lot[k]) })
      : h('input', { type: k === 'url' ? 'url' : 'text', maxlength: 2000, dir: 'auto', value: text(lot[k]) })]));
    const message = h('p', { class: 'bad', role: 'alert' });
    const submit = h('button', { type: 'submit', class: 'btn primary' }, t('lots.save'));
    const form = h('form', { class: 'lot-form', novalidate: true, 'aria-label': `${t('lots.edit')}, ${name}`, onsubmit: async (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      const set = {}, was = {};
      for (const k of EDIT) {
        let value = inputs[k].value.trim();
        if (value === text(lot[k]).trim()) continue;
        if (k === 'url' && value && !/^https:\/\/\S+$/i.test(value)) { fill(message, t('lots.badUrl')); invalid(inputs[k], message); inputs[k].focus(); return; }
        // batch and lot stay numbers where they are numbers
        if ((k === 'batch' || k === 'lot') && /^\d+$/.test(value)) value = Number(value);
        set[k] = value === '' ? null : value;
        was[k] = lot[k] ?? null;
      }
      if (!Object.keys(set).length) { fill(message, t('lots.nothing')); return; }
      submit.disabled = true;
      try {
        await store.saveOrThrow([{ file: 'lots', id, set, was }]);
        close();
        toast(t('lots.saved', { name }), false, { label: t('lots.undo', { name }), run: () => undo(id, name, set, was) });
      } catch (err) {
        submit.disabled = false;
        fill(message, err.code === 'conflict' ? t('lots.conflict') : err.text || t('errors.server'));
      }
    } },
      h('h3', { dir: 'auto' }, `${t('lots.edit')}: ${name}`),
      h('div', { class: 'lot-fields' }, EDIT.map((k) => field(t('lots.' + k), inputs[k]))),
      message, h('div', { class: 'actions' }, submit, button(t('common.cancel'), { onclick: () => guard.leave() })));
    form.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); guard.leave(); } });
    section.append(form);
    guard.watch(form, close);
    inputs.label.focus();
  }
  function close() {
    const id = editing;
    editing = null;
    list.querySelector('.lot-form')?.remove();
    draw();
    editButton(id)?.focus();
  }
  async function undo(id, name, set, was) {
    try {
      await store.saveOrThrow([{ file: 'lots', id, set: was, was: set }]);
      toast(t('lots.undone', { name }));
    } catch (e) { toast(e.code === 'conflict' ? t('edit.undoConflict') : e.text || t('errors.server'), true); }
  }

  draw();
  return { update: draw };
}
