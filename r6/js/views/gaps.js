// Gaps: review lists to work through, missing information, and assignments with no school.
import { addWords, t, W } from '../words.js';
import words from '../words/gaps.js';
import * as store from '../store.js';
import { request } from '../api.js';
import { FIELDS, areaOf } from '../fields.js';
import { h, fill, button, field, select, arabic, number, date, empty, loading, toast, keepFocus, invalid, guard as guardForm } from '../ui.js';
import { progress, tag } from '../look.js';

addWords(words);
export const needs = ['facts'];
export const later = ['partners', 'cdr', 'phones'];
export const css = ['gaps'];

// 'other' takes every kind not named here, so that no entry disappears.
const KINDS = ['suspicious_date', 'moved_far', 'far_from_caza', 'legal_vs_own', 'sheet_changed', 'students', 'other'];
const kindOf = (entry) => (KINDS.includes(entry.kind) ? entry.kind : 'other');
// An entry shows values: it is for those who see their areas (the server's rule). An unknown field: administrators only.
const KIND_AREAS = { legal_vs_own: ['identity', 'buildings'], moved_far: ['identity'], far_from_caza: ['identity'] };
const sees = (entry) => [...(Object.hasOwn(KIND_AREAS, entry.kind) ? KIND_AREAS[entry.kind] : []),
  ...store.str(entry.field).split(',').map((p) => p.trim()).map((p) => areaOf(p.startsWith('x.') ? p : p.split(/[.[]/)[0]))].every((a) => store.can(a));
// Which area each count of missing information is about.
const MISSING_AREA = { coordinates: 'identity', director: 'identity', phone: 'phones', cost: 'costs', damage: 'damage', students: 'students' };
let kind = KINDS[0], showDone = false;

const has = (v) => v !== undefined && v !== null && String(v).trim() !== '';
const value = (v) => (has(v) ? arabic(typeof v === 'object' ? JSON.stringify(v) : isoDate(v) ? date(v) : v === 'None' ? t('today.damage.none') : String(v)) : h('span', { class: 'quiet' }, t('gaps.empty')));
const equal = (a, b) => String(a ?? '').trim() === String(b ?? '').trim() || (has(a) && has(b) && Number(a) === Number(b));
// What the record holds now, when that is no longer what the entry was made about; otherwise null.
function changedSince(entry, fact, list) {
  if (!has(entry.value)) return null;
  const name = store.str(entry.field);
  if (name === 'lat,lng') {
    const [lat, lng] = String(entry.value).split(',');
    return equal(lat, fact.lat) && equal(lng, fact.lng) ? null : [`${fact.lat ?? ''},${fact.lng ?? ''}`];
  }
  const x = list.find((y) => (y.list ? name.endsWith('.' + y.part) : y.key === name));
  return !x || equal(entry.value, current(fact, x)) ? null : [current(fact, x)];
}
const label = (key) => W.fields[key] || W.fields[{ dmg_type: 'dmgType', type: 'workType' }[key]] || key;
const isoDate = (v) => /^\d{4}-\d\d-\d\d$/.test(v);
const rawFact = (cerd) => {
  for (const shard of store.SHARDS) { const all = store.file(`facts/${shard}.json`); if (Object.hasOwn(all, cerd)) return all[cerd]; }
  return null;
};

// How the list page is asked for the same schools; without an entry here, their numbers are sent.
const LIST_FILTER = { director: { missing: 'director' }, students: { missing: 'students' }, damage: { damage: 'missing' } };
const MISSING = {
  coordinates: (s) => !has(s.lat) || !has(s.lng),
  director: (s) => !has(s.director),
  phone: (s, tel) => !['director_tel', 'school_tel', 'focal_tel'].some((k) => has(tel[s.cerd]?.[k])),
  cost: (s) => !s.c_total, // the same as scoring's costOf without the override
  damage: (s) => !store.damageOf(s),
  students: (s) => !has(s.students),
};

// What can be corrected for one entry: [{ name, list, index, part }] or [{ name, key }]
function targets(entry, fact) {
  const name = store.str(entry.field);
  const list = /^(assess|works)(?:\[(\d+)\])?\.(\w+)$/.exec(name);
  if (list) {
    const [, key, n, part] = list;
    const items = Array.isArray(fact[key]) ? fact[key] : [];
    let index = n ? Number(n) : items.findIndex((x) => x?.[part] === entry.value); // the list counts from 0
    if (index < 0 && items.length === 1) index = 0;
    return index >= 0 && index < items.length ? [{ name: `${label(part)} (${label(key)} ${index + 1})`, list: key, index, part }] : [];
  }
  // The morning or the afternoon number; the total is never typed.
  const keys = entry.kind === 'students' ? (/^students_(am|pm)$/.test(name) ? [name] : ['students_am', 'students_pm'])
    : entry.kind === 'legal_vs_own' ? ['legal', 'own'] : entry.kind === 'far_from_caza' ? ['lat', 'lng', 'caza']
    : entry.kind === 'moved_far' || name === 'lat' || name === 'lng' ? ['lat', 'lng'] : /^\w+$/.test(name) && !/_tel|works|assess|^x$/.test(name) ? [name] : [];
  return keys.filter((key) => key !== 'students').map((key) => ({ name: label(key), key })); // the total is worked out, not corrected
}
const current = (fact, x) => (x.list ? fact[x.list]?.[x.index]?.[x.part] : fact[x.key]);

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
  // done: the form is finished with, saved or closed, and is forgotten.
  return { leave, done() { form?.done(); form = null; }, watch(node, close) { form = guardForm(node); shut = close; } };
}
export function render(el, ctx) {
  let tab = ['check', 'missing', 'noschool'].includes(ctx.param) ? ctx.param : 'check';
  let shown = 25, open = null, failed = false, alive = true, direct = null; // open: the entry whose form is in view
  const guard = keeper();
  // Assignments with no school come from two files: with only one of them the number would be wrong.
  const both = ['assignments', 'priorities', 'funding'].some((a) => store.can(a)) || ((store.can('today') || store.can('tracker')) && store.can('lots'));
  const TABS = ['check', 'missing', ...(both ? ['noschool'] : [])];
  if (!TABS.includes(tab)) tab = 'check';
  ctx.onLeave(() => { alive = false; });
  const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': t('gaps.tabs') });
  const panel = h('div', { class: 'gap-panel', role: 'tabpanel', id: 'gap-panel' });
  el.append(h('h1', null, t('nav.gaps')), h('p', { class: 'quiet' }, t('gaps.intro')), tabs, panel);

  // The list is read through the store for who may; otherwise straight from the server.
  async function loadReview(again) {
    try {
      await store.load(['review']);
      if (!store.loaded('review') && (!direct || again)) direct = (await request('/data/review.json')).data || {};
      failed = false;
    } catch { failed = true; }
    if (alive) draw();
  }
  const entries = () => {
    const data = store.loaded('review') ? store.file('review.json') : direct;
    return data ? Object.entries(data).filter(([, e]) => e && sees(e)).map(([id, e]) => ({ ...e, id, cerd: store.str(e.cerd) })).sort((a, b) => store.compare(a.cerd, b.cerd) || store.compare(a.id, b.id)) : null;
  };
  const orphans = () => {
    const partner = store.assignments().filter((r) => !r.school).map((r) => ({ cerd: r.cerd, who: r.a.entity, status: r.a.status, kind: 'partner' }));
    const cdr = Object.entries(store.file('cdr.json')).filter(([cerd]) => !store.school(cerd))
      .flatMap(([cerd, list]) => (Array.isArray(list) ? list : []).map((a) => ({ cerd, who: store.str(a.entity) || [a.batch, a.lot].filter(has).join(' / '), status: store.str(a.status), kind: 'cdr' })));
    return [...partner, ...cdr].sort((a, b) => store.compare(a.cerd, b.cerd));
  };
  const find = (focus) => panel.querySelector(`[data-focus="${CSS.escape(focus)}"]`);

  function choose(id) {
    guard.leave(() => {
      tab = id; shown = 25;
      history.replaceState(history.state, '', '#/gaps/' + id);
      draw();
      tabs.querySelector('#gtab-' + id).focus();
    });
  }
  tabs.addEventListener('keydown', (e) => {
    const n = TABS.length, at = TABS.indexOf(tab);
    const to = { ArrowLeft: at + n - 1, ArrowRight: at + 1, Home: 0, End: n - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); choose(TABS[to % n]); }
  });

  function draw() {
    if (open) return; // never redraw a form someone is typing in
    const list = entries(), lost = store.loaded('partners') && store.loaded('cdr') ? orphans() : null;
    const left = list ? list.filter((e) => !e.done).length : null;
    keepFocus(el, () => {
      fill(tabs, [['check', t('gaps.tabCheck', { n: left === null ? '…' : number(left) })], ['missing', t('gaps.tabMissing')], ['noschool', t('gaps.tabNoSchool', { n: lost ? number(lost.length) : '…' })]]
        .filter(([id]) => TABS.includes(id)).map(([id, text]) => h('button', { type: 'button', role: 'tab', id: 'gtab-' + id, 'data-focus': 'gtab-' + id, 'aria-controls': 'gap-panel', 'aria-selected': String(id === tab), tabindex: id === tab ? '0' : '-1', onclick: () => choose(id) }, text)));
      panel.setAttribute('aria-labelledby', 'gtab-' + tab);
      fill(panel, tab === 'check' ? checkTab(list) : tab === 'missing' ? missingTab() : orphanTab(lost));
    });
  }

  // ---- review lists
  function progressBar(done, total) {
    const bar = progress(done, total);
    bar.setAttribute('aria-label', t('gaps.progress', { done, total }));
    return bar;
  }
  function checkTab(list) {
    if (!list) return failed ? empty(t('gaps.unavailable'), button(t('common.tryAgain'), { onclick: () => loadReview(true) })) : loading(t('gaps.loading'), 4);
    const total = list.length, done = list.filter((e) => e.done).length;
    const mine = list.filter((e) => kindOf(e) === kind);
    const rows = mine.filter((e) => showDone || !e.done);
    const box = h('input', { type: 'checkbox', checked: showDone, 'data-focus': 'showdone', onchange: (e) => { const on = e.target.checked; e.target.checked = showDone; guard.leave(() => { showDone = on; shown = 25; draw(); }); } });
    return [
      h('p', null, h('b', null, t('gaps.progress', { done: number(done), total: number(total) }))),
      progressBar(done, total),
      h('div', { class: 'kinds', role: 'group', 'aria-label': t('gaps.lists') }, KINDS.filter((k) => k !== 'other' || kind === k || list.some((e) => kindOf(e) === k)).map((k) => {
        const all = list.filter((e) => kindOf(e) === k);
        return button(t('gaps.kindCount', { name: t('gaps.kinds.' + k), done: number(all.filter((e) => e.done).length), total: number(all.length) }),
          { class: 'pill' + (k === kind ? ' on' : ''), 'data-focus': 'kind-' + k, 'aria-pressed': String(k === kind), onclick: () => guard.leave(() => { kind = k; shown = 25; draw(); }) });
      })),
      h('h2', null, t('gaps.kinds.' + kind)), h('p', { class: 'quiet' }, t('gaps.kindText.' + kind)),
      h('label', { class: 'check' }, box, h('span', null, t('gaps.showDone'))),
      rows.length ? h('ul', { class: 'gap-list' }, rows.slice(0, shown).map(item)) : empty(t(mine.length ? 'gaps.allDone' : 'gaps.noEntries')),
      rows.length > shown ? h('p', { class: 'listfoot' }, h('span', { class: 'quiet' }, t('gaps.showing', { shown: number(shown), total: number(rows.length) })),
        shown < 300 ? button(t('gaps.more'), { 'data-focus': 'more', onclick: () => guard.leave(() => { shown += 25; draw(); }) }) : null) : null,
    ];
  }

  function item(e) {
    const fact = rawFact(e.cerd), school = store.school(e.cerd);
    const can = fact ? targets(e, fact) : [];
    const fixable = can.some((x) => store.can(areaOf(x.list || x.key), 2));
    const students = e.kind === 'students', source = store.str(fact?.students_src);
    const row = (name, v) => [h('dt', null, name), h('dd', null, v)];
    const at = (name) => `${t(name)}, ${t('tracker.cerd', { cerd: e.cerd })}`;
    return h('li', { class: 'panel', 'data-id': e.id },
      h('div', { class: 'gap-who' }, school ? arabic(school.name, 'b') : h('b', null, t('tracker.noMatchTitle')),
        h('small', null, t('tracker.cerd', { cerd: e.cerd }), school?.caza ? [', ', arabic(school.caza)] : null)),
      h('dl', null,
        e.field ? row(t('gaps.field'), can.length === 1 ? can[0].name : store.str(e.field).split('.').map((p) => label(p.replace(/\[\d+\]/, ''))).join(', ')) : null,
        has(e.value) ? row(students ? (source.startsWith('Clusters') ? source : t('gaps.clusters')) : t('gaps.listed'), value(e.value)) : null,
        has(e.other) ? row(t(students ? 'gaps.sheet' : 'gaps.other'), value(e.other)) : null,
        can.map((x) => row(can.length > 1 ? `${t('gaps.now')}: ${x.name}` : t('gaps.now'), value(current(fact, x)))),
        e.note ? row(t('gaps.note'), arabic(e.note)) : null),
      e.done ? h('p', null, tag(t('gaps.checked', { date: date(store.str(e.done.at).slice(0, 10)) }), 'green'), e.done.n ? [': ', arabic(e.done.n)] : null) : null,
      fact ? null : h('p', { class: 'warn' }, t('gaps.noSchool')),
      h('div', { class: 'gap-actions' },
        fact ? h('a', { href: '#/school/' + encodeURIComponent(e.cerd), 'data-focus': 'open-' + e.id, 'aria-label': at('gaps.openSchool') }, t('gaps.openSchool')) : null,
        ctx.canEdit && fixable ? button(t('gaps.correct'), { 'data-focus': 'fix-' + e.id, 'aria-label': at('gaps.correct'), onclick: (ev) => { const li = ev.currentTarget.closest('li'); guard.leave(() => correct(e, li)); } }) : null,
        ctx.canEdit && !e.done ? button(t('gaps.mark'), { class: 'primary', 'data-focus': 'mark-' + e.id, 'aria-label': at('gaps.mark'), onclick: (ev) => { const li = ev.currentTarget.closest('li'); guard.leave(() => mark(e, li)); } }) : null,
        ctx.canEdit && e.done ? button(t('gaps.unmark'), { 'data-focus': 'unmark-' + e.id, 'aria-label': at('gaps.unmark'), onclick: () => guard.leave(() => setDone(e, null)) }) : null));
  }

  // A small form under one entry. back: the control that opened it.
  function form(li, id, back, content, submitText, sendIt) {
    // after another form was closed the list may have been drawn again
    li = li.isConnected ? li : panel.querySelector('li[data-id="' + CSS.escape(id) + '"]');
    open = id;
    const message = h('p', { class: 'bad', role: 'alert' });
    const submit = h('button', { type: 'submit', class: 'btn primary' }, submitText);
    const cancel = button(t('common.cancel'), { onclick: () => guard.leave(() => find(back)?.focus()) });
    const node = h('form', { class: 'gap-form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      fill(message);
      try { await sendIt((text, control) => { fill(message, text); if (control) { invalid(control, message); control.focus(); } submit.disabled = false; }); }
      catch (err) { submit.disabled = false; fill(message, err.code === 'conflict' ? t('gaps.conflict') : err.text || t('errors.server')); }
    } }, content, message, h('div', { class: 'actions' }, submit, cancel));
    node.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); cancel.click(); } });
    li.append(node);
    guard.watch(node, () => { close(); draw(); });
    node.querySelector('input,select,textarea').focus();
  }
  function close() { open = null; guard.done(); panel.querySelector('.gap-form')?.remove(); }

  async function save(change) {
    await store.saveOrThrow([change]);
  }

  function correct(e, li) {
    const fact = rawFact(e.cerd), all = targets(e, fact), list = all.filter((x) => store.can(areaOf(x.list || x.key), 2));
    const inputs = list.map((x) => {
      const now = current(fact, x), key = x.part || x.key;
      const def = FIELDS.find((d) => d.id === key);
      if (def?.options && !x.list) return select([['', t('gaps.empty')], ...[...new Set([...def.options, ...(has(now) ? [String(now)] : [])])].map((o) => [o, o === 'None' ? t('today.damage.none') : o])], has(now) ? String(now) : '');
      // a date is always picked: the server takes no other new dates
      if (key === 'date') return h('input', { type: 'date', value: isoDate(now) ? now : '' });
      return h('input', { type: 'text', maxlength: 2000, dir: 'auto', value: has(now) ? String(now) : '', inputmode: typeof now === 'number' ? 'decimal' : null });
    });
    const since = changedSince(e, fact, all);
    const moved = since && h('div', { class: 'since warn', role: 'alert' }, h('p', null, t('gaps.since')), h('p', null, t('gaps.listed') + ': ', value(e.value)), h('p', null, t('gaps.now') + ': ', value(since[0])));
    form(li, e.id, 'fix-' + e.id, [moved, list.map((x, i) => field(x.name, inputs[i]))], t('gaps.save'), async (refuse) => {
      const set = {}, was = {}, lists = {}, changed = [];
      for (const [i, x] of list.entries()) {
        const now = current(fact, x), key = x.part || x.key;
        let next = inputs[i].value.trim();
        const before = key === 'date' && !isoDate(now) ? '' : has(now) ? String(now).trim() : ''; // an old written date is left alone
        if (next === before) continue;
        if (next !== '' && (typeof now === 'number' || key === 'lat' || key === 'lng')) {
          const n = Number(next);
          if (!Number.isFinite(n) || n < 0) return refuse(t('gaps.badNumber'), inputs[i]);
          if ((key === 'lat' && !(n >= 33 && n <= 34.75)) || (key === 'lng' && !(n >= 35 && n <= 36.7))) return refuse(t('gaps.badPlace'), inputs[i]);
          next = n;
        }
        changed.push(x.name);
        if (x.list) {
          lists[x.list] ||= structuredClone(fact[x.list]);
          if (next === '') delete lists[x.list][x.index][x.part]; else lists[x.list][x.index][x.part] = next;
          set[x.list] = lists[x.list]; was[x.list] = fact[x.list];
        } else { set[x.key] = next === '' ? null : next; was[x.key] = now ?? null; }
      }
      if (!changed.length) return refuse(t('gaps.nothing'));
      const change = { file: 'facts', cerd: e.cerd, set, was }, name = changed.join(', ');
      await save(change);
      close(); draw();
      find('mark-' + e.id)?.focus();
      toast(t('gaps.corrected', { field: name, cerd: e.cerd }), false, { label: t('gaps.undoCorrection', { field: name }), run: async () => {
        try { await save(store.reverse(change)); toast(t('gaps.undone', { field: name, cerd: e.cerd })); }
        catch (err) { toast(err.code === 'conflict' ? t('edit.undoConflict') : err.text || t('errors.server'), true); }
        draw();
      } });
    });
  }

  function mark(e, li) {
    const note = h('input', { type: 'text', maxlength: 2000, dir: 'auto' });
    form(li, e.id, 'mark-' + e.id, field(t('gaps.markNote'), note), t('gaps.saveMark'), () => setDone(e, { n: note.value.trim() }));
  }
  // done: what to store (the server adds who and when), or null to take the check away.
  async function setDone(e, done, undoing) {
    try {
      await save({ file: 'review', id: e.id, set: { done }, was: { done: e.done ?? null } });
    } catch (err) {
      if (done) throw err; // shown in the form
      toast(err.code === 'conflict' ? t(undoing ? 'edit.undoConflict' : 'gaps.conflict') : err.text || t('errors.server'), true);
      return;
    }
    close(); draw();
    (showDone ? find('unmark-' + e.id) : panel.querySelector('[data-focus^="mark-"]') || find('showdone'))?.focus();
    if (done) {
      toast(t('gaps.marked', { cerd: e.cerd }), false, { label: t('gaps.undoMark', { cerd: e.cerd }), run: () => {
        const now = entries()?.find((x) => x.id === e.id);
        if (now?.done) guard.leave(() => setDone(now, null, true));
      } });
    } else toast(t('gaps.unmarked', { cerd: e.cerd }));
  }

  // ---- missing information
  function missingTab() {
    const schools = [...store.schoolsById().values()], tel = store.file('phones.json');
    return [h('p', { class: 'quiet' }, t('gaps.missingText', { n: number(schools.length) })),
      h('ul', { class: 'missing-list panel' }, Object.entries(MISSING).filter(([key]) => store.can(MISSING_AREA[key])).map(([key, test]) => {
        const waiting = key === 'phone' && !store.loaded('phones');
        const without = waiting ? [] : schools.filter((s) => test(s, tel));
        const n = without.length;
        return h('li', null, h('b', null, t('gaps.missing.' + key)),
          h('span', null, waiting ? t('gaps.phonesWait') : t('gaps.countOf', { n: number(n), total: number(schools.length) })),
          n ? button(t('gaps.show'), { 'data-focus': 'show-' + key, 'data-missing': key, 'aria-label': t('gaps.showLabel', { what: t('gaps.missing.' + key) }), onclick: () => {
            try { sessionStorage.setItem('fmu.list', JSON.stringify({ filters: LIST_FILTER[key] || { cerds: without.map((s) => s.cerd) } })); } catch { /* the list opens unfiltered */ }
            location.hash = '#/list';
          } }) : h('span'));
      }))];
  }

  // ---- assignments with no school
  function orphanTab(rows) {
    if (!rows) return loading(t('gaps.tabNoSchool', { n: '…' }), 3);
    if (!rows.length) return empty(t('gaps.orphanNone'));
    const head = (k) => h('th', { scope: 'col' }, t(k));
    return [h('p', { class: 'quiet' }, t('gaps.orphanText')),
      h('div', { class: 'orphan-box panel' }, h('table', { class: 'orphan-table' },
        h('thead', null, h('tr', null, head('gaps.cerd'), head('gaps.who'), head('gaps.status'), head('gaps.kind'))),
        h('tbody', null, rows.slice(0, 300).map((r) => h('tr', null, h('td', { dir: 'auto' }, r.cerd), h('td', { dir: 'auto' }, r.who || t('common.unknown')), h('td', null, tag(r.status || t('common.notRecorded'), '')), h('td', null, t('gaps.' + r.kind))))))),
      store.can('tracker') ? h('p', null, h('a', { href: '#/tracker' }, t('gaps.tracker'))) : null];
  }

  draw();
  loadReview();
  const stop = store.on('change', () => { if (alive) draw(); });
  ctx.onLeave(stop);
}
