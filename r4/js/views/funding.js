// Funding: the gap first, then the funding sources, then needs by level and by area.
import { addWords, t, W } from '../words.js';
import words from '../words/funding.js';
addWords(words);
import * as store from '../store.js';
import * as sc from '../scoring.js';
import { tag, dash } from '../look.js';
import { h, fill, button, field, select, arabic, empty, toast, csv, download, keepFocus, invalid, date, stepName, guard } from '../ui.js';

export const needs = ['facts', 'records', 'partners', 'cdr', 'funds', 'settings'];
export const css = ['priorities', 'funding'];

const T = (k, v) => t('funding.' + k, v);
// Values written into the data, the same as in the old dashboard.
const ALSRC = 'Allocated from the Funding tab', PARTIAL = 'Partial package (e.g. minor tender)', FULL = 'Full level';
const view = { level: 4, part: false, by: 'gov', gov: '', caza: '' };
const amountOf = (v) => { const x = parseFloat(String(v || '').replace(/[^0-9.]/g, '')); return isNaN(x) ? null : x; };
// Tones only; the words say the status.
const FUND_TONE = { Confirmed: 'green', 'Under review': 'amber', 'Expression of interest': 'blue' };
const STAGE_TONE = { Design: 'blue', Tender: 'blue', 'Under evaluation': 'blue', 'Awarded (provisional)': 'blue', Contracted: 'blue', 'Works in progress': 'blue', Suspended: 'amber', Completed: 'green', 'Handed over': 'green', Cancelled: 'red' };
const levelName = (n, part) => T(n > 2 ? 'levelName' : part ? 'levelPart' : 'levelFull', { n, name: T('level.' + n) });
// The level as named inside a sentence.
const reach = (n, part) => (part && n < 3 ? T('reachPart', { name: T('reach.' + n) }) : T('reach.' + n));
const alv = (a) => (a.level ? String(a.level) + (/^Partial/.test(a.pkg || '') && a.level < 3 ? 'p' : '') : '');

export function render(el, ctx) {
  let E, chosen = '', indicatorsOpen = false;
  // An allocation is an assignment: it also needs the right to its side, partners or CDR.
  const mayAssign = (file) => ctx.canEdit && (store.can('assignments', 2) || store.can(file === 'cdr' ? 'lots' : 'tracker', 2));
  const mayAllocate = () => mayAssign('partners') || mayAssign('cdr');
  // A value of the wrong kind in the file must not stop the page.
  const tidy = (f) => ({ ...f, ...Object.fromEntries(['donor', 'prog', 'modality', 'status', 'start', 'end', 'geo', 'notes', 'name'].filter((k) => f[k] != null).map((k) => [k, store.str(f[k])])), levels: Array.isArray(f.levels) ? f.levels : [] });
  const openFunds = () => Object.entries(store.file('funds.json')).filter(([, f]) => f && typeof f === 'object').map(([id, f]) => ({ ...tidy(f), id }));
  const answer = h('section', { class: 'answer panel' }), pick = h('section', { class: 'controls panel' });
  const sources = h('section', { class: 'panel' }), editor = h('section', { class: 'editor' });
  const removal = h('section', { class: 'editor' });
  const allocation = h('section', { class: 'panel' }), allocForm = h('section', { class: 'editor' }), rest = h('div', { class: 'rest' });
  el.append(h('h1', null, T('title')), h('p', { class: 'quiet' }, T('intro')), answer, pick, sources, editor, allocation, removal, allocForm, rest);

  const data = () => {
    const records = store.file('records.json');
    E = sc.engine({ schools: [...store.schoolsById().values()], recordsOf: (c) => records[c], assignmentsOf: sc.assignmentsFrom(store.file('partners.json'), store.file('cdr.json')), funds: openFunds(), settings: store.file('settings.json') });
  };
  const inView = () => sc.filtered(E, { gov: view.gov, caza: view.caza });
  const n = () => view.level, part = () => view.part && view.level < 3;
  const stat = (label, value, note) => h('div', { class: 'stat' }, h('dt', null, label), h('dd', null, value), note ? h('dd', { class: 'note' }, note) : null);
  const cell = (label, cls, ...content) => h('td', { role: 'cell', class: cls, 'data-label': label }, h('div', null, content));
  const table = (label, heads, rows, foot) => h('table', { class: 'plan', role: 'table', 'aria-label': label },
    h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, heads.map(([x, cls]) => h('th', { role: 'columnheader', scope: 'col', class: cls }, x)))),
    h('tbody', { role: 'rowgroup' }, rows, foot));
  const money = (v) => sc.money(v);

  // ---- the answer
  function drawAnswer() {
    const list = inView(), dmg = list.filter(sc.isDamaged);
    const g = sc.needsByLevel(E, list).find((x) => x.level === n() && x.partial === part());
    const costed = g.n - g.none;
    const funds = E.funds, sum = (fs) => fs.reduce((a, f) => a + (+f.amount || 0), 0);
    const loose = list.flatMap((s) => E.assigns(s.cerd)).filter((a) => !a.fund && +a.amount);
    fill(answer,
      h('h2', { role: 'status' }, costed ? T('answer', { gap: money(g.gap), level: reach(n(), part()) }) : T('answerNone', { level: reach(n(), part()) })),
      h('p', null, T('basis', { n: sc.count(costed), total: sc.count(dmg.length) })),
      g.none ? h('p', { class: 'warn' }, T('notCosted', { n: g.none })) : null,
      h('dl', { class: 'stats' },
        stat(T('statCost'), costed ? money(g.cost) : '—', T('onSchools', { n: costed })),
        stat(T('statFin'), costed ? money(g.fin) : '—', T('counted')),
        stat(T('statGap'), costed ? money(g.gap) : '—', T('fullyFunded', { full: sc.count(g.full), part: sc.count(g.part), wait: sc.count(g.wait) })),
        stat(T('statEnv'), money(sum(funds.filter(sc.confirmed))), funds.some((f) => sc.POTENTIAL.includes(f.status)) ? T('potential', { sum: money(sum(funds.filter((f) => sc.POTENTIAL.includes(f.status)))) }) : T('noPotential'))),
      loose.length ? h('p', { class: 'quiet' }, T('loose', { sum: sc.fullMoney(loose.reduce((a, x) => a + (+x.amount || 0), 0)), n: sc.count(loose.length) })) : null);
  }
  function drawPick() {
    const uniq = (list) => [...new Set(list.filter(Boolean))].sort(store.compare).map((v) => [v, v]);
    const level = h('div', { class: 'types', role: 'group', 'aria-label': T('levelLabel') }, sc.LEVELS.map((x) => h('button', { type: 'button', 'data-focus': 'lv-' + x, 'aria-pressed': String(x === n()), onclick: () => { view.level = x; drawView(); } }, T('levelName', { n: x, name: T('level.' + x) }))));
    const pack = n() < 3 ? h('div', { class: 'types', role: 'group', 'aria-label': T('packageLabel') }, [true, false].map((p) => h('button', { type: 'button', 'data-focus': 'pk-' + p, 'aria-pressed': String(part() === p), onclick: () => { view.part = p; drawView(); } }, T(p ? 'partial' : 'full')))) : null;
    const gov = select([['', T('all')], ...uniq(E.schools.map((s) => s.gov))], view.gov, { 'data-focus': 'gov' });
    const caza = select([['', T('all')], ...uniq(E.schools.filter((s) => !view.gov || s.gov === view.gov).map((s) => s.caza))], view.caza, { 'data-focus': 'caza' });
    gov.addEventListener('change', () => { view.gov = gov.value; view.caza = ''; drawView(); });
    caza.addEventListener('change', () => { view.caza = caza.value; drawView(); });
    fill(pick, h('p', { class: 'label' }, T('levelLabel')), level, pack, h('p', { class: 'quiet' }, T('levelHelp.' + n())),
      h('div', { class: 'main-controls pills' }, [[T('gov'), gov], [T('caza'), caza]].map(([label, node]) => { const wrap = field(label, node); wrap.classList.toggle('on', !!node.value); return wrap; })));
  }

  // ---- funding sources
  function drawSources() {
    const funds = sc.sortFunds(E.funds);
    const add = ctx.canEdit ? button(T('add'), { class: 'primary', 'data-focus': 'add-fund', onclick: () => editFund(null) }) : null;
    if (!funds.length) { fill(sources, h('h2', null, T('noneTitle')), h('p', null, T(ctx.canEdit ? 'noneText' : 'noneViewer')), add); return; }
    const agg = new Map(funds.map((f) => [f.id, sc.fundAgg(E, f)]));
    const keys = ['envelope', 'allocated', 'contracted', 'spent', 'balance', 'schools'];
    const values = (f) => { const g = agg.get(f.id); return [+f.amount || 0, g.alloc, g.contr, g.spent, g.bal, g.schools]; };
    const nums = (list) => list.map((v, i) => cell(T('col.' + keys[i]), 'num', i === 5 ? sc.count(v) : money(v), i === 4 && v < 0 ? h('small', { class: 'bad' }, T(list[0] ? 'overBalance' : 'noEnvelope')) : null));
    const row = (f) => h('tr', { role: 'row', class: f.id === chosen ? 'in' : null },
      cell(T('col.donor'), 'school', h('button', { type: 'button', class: 'btn plain link', 'data-focus': 'fund-' + f.id, 'aria-expanded': String(f.id === chosen), onclick: () => choose(f.id === chosen ? '' : f.id) }, h('span', { dir: 'auto' }, f.donor || f.name || f.id)),
        h('small', { dir: 'auto' }, [f.prog, f.cdr ? T('viaCdr') : ''].filter(Boolean).join(', '))),
      cell(T('col.type'), '', f.modality || dash(T('noValue'))), cell(T('col.status'), '', f.status ? tag(f.status, FUND_TONE[f.status]) : dash(T('noValue'))), nums(values(f)));
    const total = (label, list) => (list.length ? h('tr', { role: 'row', class: 'total' }, cell('', 'school', h('b', null, label)), cell('', 'blank'), cell('', 'blank'),
      nums(list.map(values).reduce((a, v) => a.map((x, i) => x + v[i]), [0, 0, 0, 0, 0, 0]).map((v, i) => (i === 5 ? new Set(list.flatMap((f) => E.schools.filter((s) => E.assigns(s.cerd).some((a) => a.fund === f.id)).map((s) => s.cerd))).size : v)))) : null);
    const conf = funds.filter(sc.confirmed), other = funds.filter((f) => !sc.confirmed(f));
    fill(sources, h('div', { class: 'phead' }, h('h2', null, T('sources')), add), h('p', { class: 'quiet' }, T('sourcesHelp')),
      h('div', { class: 'results' }, table(T('sources'), [[T('col.donor')], [T('col.type')], [T('col.status')], ...keys.map((k) => [T('col.' + k), 'num'])],
        [conf.map(row), total(T('totalConfirmed'), conf)], [other.map(row), total(T('totalPotential'), other.filter((f) => sc.POTENTIAL.includes(f.status)))])),
      funds.some((f) => !f.modality || !f.status) ? h('div', { class: 'dashkey' }, t('look.dashKey')) : null);
  }
  function choose(id) {
    chosen = id; page.alloc = 0;
    fill(allocForm); fill(removal);
    keepFocus(el, () => { drawSources(); drawAllocation(); });
    if (id && mayAllocate()) allocationForm(null);
  }

  // ---- add and edit a source (administrators)
  const FIELDS = ['donor', 'prog', 'modality', 'status', 'amount', 'target', 'start', 'end', 'geo', 'notes', 'cdr', 'levels'];
  function editFund(id) {
    // The stored record as this person saw it: the guard of each field sent.
    let seen = id ? { ...store.file('funds.json')[id] } : {};
    const shown = tidy(seen);
    const get = {};
    const text = (k, props = {}) => { const i = h(k === 'notes' ? 'textarea' : 'input', { dir: 'auto', ...props, value: shown[k] ?? '' }); get[k] = () => i.value.trim() || null; return field(T(k), i); };
    const number = (k) => { const i = h('input', { inputmode: 'numeric', value: shown[k] != null ? sc.count(shown[k]) : '' }); get[k] = () => amountOf(i.value); return field(T(k), i); };
    const choice = (k, options, fallback) => { const s = select([['', T('none')], ...options.map((x) => [x, x])], shown[k] ?? fallback); get[k] = () => s.value || null; return field(T(k), s); };
    const cdr = h('input', { type: 'checkbox', checked: !!shown.cdr });
    get.cdr = () => cdr.checked;
    const levels = sc.LEVELS.map((x) => h('input', { type: 'checkbox', value: x, checked: shown.levels.includes(x) }));
    get.levels = () => levels.filter((b) => b.checked).map((b) => +b.value);
    const msg = h('div', { class: 'msg', role: 'alert' });
    const submit = h('button', { type: 'submit', class: 'btn primary' }, T(id ? 'save' : 'create'));
    const close = () => { fill(editor); (el.querySelector(id ? `[data-focus="fund-${CSS.escape(id)}"]` : '[data-focus=add-fund]'))?.focus(); };
    const donor = text('donor');
    // One id for this form: a new source sent again after a lost answer is the same one, not a second.
    const fid = id || 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    let opened = null; // what the form showed: only what this person changes is sent
    const read = () => Object.fromEntries(FIELDS.map((k) => [k, get[k]()]));
    const changedKeys = (next) => FIELDS.filter((k) => JSON.stringify(opened[k]) !== JSON.stringify(next[k]));
    const word = (v) => (v == null || v === '' ? T('noValue') : typeof v === 'number' ? sc.count(v) : [v].flat().join(', '));
    const actions = h('div', { class: 'actions' });
    const form = h('form', { method: 'post', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      const next = read();
      if (!next.donor) { fill(msg, h('p', { class: 'bad' }, T('needDonor'))); const i = donor.querySelector('input'); invalid(i, msg); i.focus(); return; }
      let change;
      if (id) {
        const keys = changedKeys(next);
        if (!keys.length) { fill(msg, h('p', null, T('nothing'))); return; }
        change = { file: 'funds', id, set: Object.fromEntries(keys.map((k) => [k, next[k]])), was: Object.fromEntries(keys.map((k) => [k, seen[k] ?? null])) };
      } else change = { file: 'funds', id: fid, set: { '': { id: fid, ...Object.fromEntries(Object.entries(next).filter(([, v]) => v !== null)) } }, was: { '': null } };
      submit.disabled = true;
      try {
        await store.saveOrThrow([change]);
        fill(editor);
        chosen = fid;
        data(); drawData();
        fill(allocForm); allocationForm(null);
        el.querySelector(`[data-focus="fund-${CSS.escape(fid)}"]`)?.focus();
        toast(T('savedSource', { donor: next.donor }), false, undoButton(T('undoSource', { donor: next.donor }), change));
      } catch (err) {
        submit.disabled = false;
        const items = (err.data?.items || []).filter((x) => x.path);
        const theirs = items.map((x) => h('p', { class: 'theirs', dir: 'auto' }, T('both', { field: T(x.path), theirs: word(x.now), yours: word(next[x.path]) })));
        fill(msg, h('p', { class: 'bad' }, err.text || t('errors.server')), theirs);
        // Only the fields just shown are accepted as seen: saving again replaces those, and nothing else.
        if (id && err.code === 'conflict') { for (const x of items) seen[x.path] = x.now; data(); drawData(); }
      }
    } },
    h('h2', { tabindex: '-1' }, id ? T('editSource', { donor: seen.donor || id }) : T('newSource')),
    h('div', { class: 'filters' }, donor, text('prog'), choice('modality', sc.MODALITY, 'Cash grant'), choice('status', sc.FUND_STATUS, id ? '' : 'Expression of interest'), number('amount'), number('target'),
      text('start', { type: 'date' }), text('end', { type: 'date' }), text('geo')),
    h('label', { class: 'check' }, cdr, h('span', null, T('cdr'))),
    h('fieldset', null, h('legend', null, T('levels')), levels.map((b, i) => h('label', { class: 'check' }, b, h('span', null, T('levelName', { n: i + 1, name: T('level.' + (i + 1)) }))))),
    text('notes', { rows: 2 }), msg, actions);
    fill(editor, form);
    opened = read();
    fill(actions, submit);
    const typed = guard(form, close);
    actions.append(cancelButton(typed, close));
    donor.querySelector('input').focus();
  }
  // Cancel with something typed asks first.
  function cancelButton(typed, close) { return button(T('cancel'), { onclick: () => typed.leave(close) }); }
  const undoButton = (label, change, back = store.reverse(change)) => ({ label, run: async () => {
    try { await store.saveOrThrow([back]); toast(T('undone', { what: label.replace(/^Undo /, '') })); } catch (e) { toast(e.code === 'conflict' ? t('edit.undoConflict') : e.text || t('errors.server'), true); }
    data(); drawData();
  } });

  // ---- allocations of one source
  const rowsOf = (id) => E.schools.flatMap((s) => E.assigns(s.cerd).filter((a) => a.fund === id).map((a) => ({ s, a }))).sort((x, y) => (+y.a.amount || 0) - (+x.a.amount || 0));
  const fileOf = (cerd, id) => ((store.file('cdr.json')[cerd] || []).some((a) => a.id === id) ? 'cdr' : 'partners');
  // Long tables are shown 100 rows at a time.
  const page = { alloc: 0, area: 0 };
  function pager(key, total, redraw) {
    page[key] = Math.max(0, Math.min(page[key], Math.ceil(total / 100) - 1));
    if (total <= 100) return null;
    // On the first or last page the pressed button is off: the keyboard moves to the other one.
    const go = (by) => { page[key] += by; keepFocus(el, redraw); if (!el.contains(document.activeElement) || document.activeElement.disabled) el.querySelector(`[data-focus="${key}-${by > 0 ? 'prev' : 'next'}"]`)?.focus(); };
    return h('nav', { class: 'pager', 'aria-label': T('pages') },
      button(T('prev'), { 'data-focus': key + '-prev', disabled: page[key] === 0, onclick: () => go(-1) }),
      h('span', null, T('range', { from: sc.count(page[key] * 100 + 1), to: sc.count(Math.min(total, page[key] * 100 + 100)), n: sc.count(total) })),
      button(T('next'), { 'data-focus': key + '-next', disabled: page[key] * 100 + 100 >= total, onclick: () => go(1) }));
  }
  function drawAllocation() {
    const f = E.byFund.get(chosen);
    if (!f) { fill(allocation); return; }
    const rows = rowsOf(f.id), g = sc.fundAgg(E, f), env = +f.amount || 0, nav = pager('alloc', rows.length, drawAllocation);
    fill(allocation,
      h('div', { class: 'phead' }, h('h2', { dir: 'auto' }, T('alloc', { donor: f.donor || f.name || f.id })), h('div', { class: 'actions' },
        ctx.canEdit ? button(T('edit'), { 'data-focus': 'edit-fund', onclick: () => editFund(f.id) }) : null, button(T('close'), { 'data-focus': 'close-fund', onclick: () => choose('') }))),
      h('p', null, T(g.alloc > env ? 'allocSumOver' : 'allocSum', { env: env ? sc.fullMoney(env) : T('noValue'), alloc: sc.fullMoney(g.alloc), left: sc.fullMoney(env - g.alloc), n: sc.count(g.schools) })),
      env && g.alloc > env ? h('p', { class: 'bad' }, T('over', { sum: sc.fullMoney(g.alloc - env) })) : null,
      !rows.length ? empty(T('noAlloc')) : h('div', { class: 'results' }, table(T('alloc', { donor: f.donor || f.id }), [[T('school')], [T('lvl')], [T('allocated'), 'num'], [T('impl')], [T('stage')], ...(mayAllocate() ? [['']] : [])],
        rows.slice(page.alloc * 100, page.alloc * 100 + 100).map(({ s, a }) => h('tr', { role: 'row' },
          cell('', 'school', h('a', { href: '#/school/' + encodeURIComponent(s.cerd) }, s.name ? arabic(s.name, 'b') : h('b', null, T('noName'))), h('small', null, T('cerd', { cerd: s.cerd }), s.caza ? [', ', arabic(s.caza)] : null)),
          cell(T('lvl'), '', T('alv.' + alv(a))), cell(T('allocated'), 'num', +a.amount ? sc.count(+a.amount) : dash(T('noValue'))),
          cell(T('impl'), '', W.funding.impls[a.impl] || a.impl || dash(T('noValue')), a.batch != null ? ', ' + T('lot', { b: a.batch, l: a.lot }) : ''), cell(T('stage'), '', a.status ? tag(a.status, STAGE_TONE[a.status]) : dash(T('noValue'))),
          mayAllocate() ? cell('', 'acts', mayAssign(fileOf(s.cerd, a.id)) ? [button(T('editOne'), { 'data-focus': 'ed-' + s.cerd + a.id, 'aria-label': T('editAria', { cerd: s.cerd }), onclick: () => allocationForm({ cerd: s.cerd, id: a.id }) }),
            button(T('removeOne'), { class: 'danger', 'data-focus': 'rm-' + s.cerd + a.id, 'aria-label': T('removeAria', { cerd: s.cerd }), onclick: () => askRemove(s.cerd, a.id) })] : null) : null)))),
      rows.some(({ a }) => !+a.amount || !a.impl || !a.status) ? h('div', { class: 'dashkey' }, t('look.dashKey')) : null,
      nav);
  }
  // The assignment the old rules would change: the one from this source, else a CDR one still without a source.
  const fromSource = (f, cerd) => E.assigns(cerd).find((a) => a.fund === f.id) || (f.cdr ? E.assigns(cerd).find((a) => a.impl === 'CDR' && !a.fund) : null);
  function allocationForm(editing) {
    const f = E.byFund.get(chosen);
    if (!f || !mayAllocate()) return;
    fill(removal);
    const old = editing ? E.assigns(editing.cerd).find((a) => a.id === editing.id) : null;
    if (editing && !old) return;
    // As the person saw it: when the form opened, or when the school was chosen.
    let before = old ? structuredClone(old) : null;
    let cerd = editing?.cerd || '';
    const school = h('input', { autocomplete: 'off', dir: 'auto', value: cerd, disabled: !!editing });
    const matches = h('div', { class: 'tags' }), has = h('p', { class: 'warn', role: 'status' });
    const look = () => {
      const now = cerd ? fromSource(f, cerd) : null;
      before = now ? structuredClone(now) : null;
      fill(has, before && +before.amount ? T('already', { sum: sc.fullMoney(+before.amount) }) : null);
    };
    school.addEventListener('input', () => {
      const q = store.fold(school.value).trim();
      cerd = store.school(q) ? q : '';
      look();
      const found = q.length < 2 ? [] : E.schools.filter((s) => String(s.cerd).startsWith(q) || store.fold(s.name).includes(q)).slice(0, 6);
      fill(matches, found.map((s) => h('button', { type: 'button', class: 'tag', onclick: () => { cerd = String(s.cerd); school.value = cerd; look(); fill(matches, h('span', { dir: 'auto' }, s.name)); amount.focus(); } },
        h('span', { dir: 'auto' }, T('pick', { name: s.name || T('noName'), cerd: s.cerd })))));
    });
    const amount = h('input', { inputmode: 'numeric', value: old ? sc.count(+old.amount || 0) : '' });
    const level = select(['', '1p', '1', '2p', '2', '3', '4'].map((k) => [k, T('alv.' + k)]), old ? alv(old) : '');
    // An assignment keeps its side: CDR work stays with CDR.
    const impls = Object.keys(W.funding.impls).filter((x) => (!old || (x === 'CDR') === (old.impl === 'CDR')) && mayAssign(x === 'CDR' ? 'cdr' : 'partners'));
    const impl = select(impls.map((x) => [x, T('impls.' + x)]), old ? old.impl || 'Partner / donor' : f.cdr ? 'CDR' : 'Partner / donor');
    const note = h('input', { dir: 'auto', maxlength: 2000, value: old?.note || '' });
    const opened = { amount: amountOf(amount.value), level: level.value, impl: impl.value, note: note.value };
    const msg = h('div', { class: 'msg', role: 'alert' });
    const submit = h('button', { type: 'submit', class: 'btn primary' }, T(editing ? 'saveAlloc' : 'addAlloc'));
    const actions = h('div', { class: 'actions' }, submit);
    const close = () => { allocationForm(null); allocForm.querySelector('input')?.focus(); };
    const say = (...content) => fill(msg, content);
    fill(allocForm, h('form', { method: 'post', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      const sum = amountOf(amount.value);
      const bad = (key, input) => { say(h('p', { class: 'bad' }, T(key))); invalid(input, msg); input.focus(); };
      if (!cerd || !store.school(cerd)) return bad('pickSchool', school);
      if (sum === null) return bad('needAmount', amount);
      const lv = level.value, levels = { level: lv ? parseInt(lv, 10) : null, pkg: lv && /p$/.test(lv) ? PARTIAL : FULL };
      let change;
      if (editing) {
        // Only what this person changed, guarded by what the form showed them.
        const next = {};
        if (sum !== opened.amount) next.amount = sum;
        if (lv !== opened.level) Object.assign(next, levels);
        if (impl.value !== opened.impl) next.impl = impl.value;
        if (note.value !== opened.note) next.note = note.value.trim() || null;
        change = update(cerd, before, next);
      } else {
        const now = fromSource(f, cerd);
        // Someone allocated this school after it was chosen here: show it before replacing it.
        if (now && now.id !== before?.id) {
          // Already stored as typed here (a save whose answer was lost): nothing left to do.
          const stored = now.fund === f.id && +now.amount === sum && (now.level ?? null) === levels.level && (!lv || now.pkg === levels.pkg) && now.impl === impl.value && (now.note || '') === note.value.trim();
          if (!stored) { look(); return say(h('p', { class: 'bad' }, T('justAdded', { sum: sc.fullMoney(+now.amount || 0) }))); }
          allocationForm(null); allocForm.querySelector('input')?.focus();
          return toast(T('savedAlloc', { cerd, sum: sc.fullMoney(sum) }));
        }
        if (before) {
          if (!mayAssign(fileOf(cerd, before.id))) return say(h('p', { class: 'bad' }, T('otherSide')));
          const next = { fund: f.id, amount: sum, ...levels, note: note.value.trim() || before.note || null };
          if ((impl.value === 'CDR') === (before.impl === 'CDR')) next.impl = impl.value;
          change = update(cerd, before, next);
        } else change = create(f, cerd, sum, levels, impl.value, note.value.trim());
      }
      if (!Object.keys(change.set).length) return say(h('p', null, T('nothing')));
      submit.disabled = true;
      try {
        await store.saveOrThrow([change]);
        data(); drawData(); allocationForm(null);
        allocForm.querySelector('input')?.focus();
        // The amount now stored: not the form's, when only something else was changed.
        const sum = +E.assigns(cerd).find((a) => a.id === change.id)?.amount || 0;
        toast(T('savedAlloc', { cerd, sum: sc.fullMoney(sum) }), false, undoButton(T('undoAlloc', { cerd, sum: sc.fullMoney(sum) }), change));
      } catch (err) {
        submit.disabled = false;
        data(); drawData();
        const items = err.data?.items || [];
        const word = (k, v) => (v == null || v === '' ? T('noValue') : k === 'amount' ? sc.fullMoney(+v) : String(v));
        say(h('p', { class: 'bad' }, err.text || t('errors.server')), items.map((x) => (x.path ? h('p', { class: 'theirs', dir: 'auto' }, T('both', { field: T('part.' + x.path), theirs: word(x.path, x.now), yours: word(x.path, change.set[x.path]) })) : h('p', { class: 'theirs' }, T('gone')))));
        // The fields just shown are now seen: saving again replaces those only.
        for (const x of items) if (x.path && before) before[x.path] = x.now;
      }
    } },
    h('h3', null, editing ? T('editAlloc', { cerd: editing.cerd }) : T('allocate')),
    h('div', { class: 'filters' }, field(T('find'), school), field(T('allocated'), amount), field(T('lvl'), level), field(T('impl'), impl), field(T('note'), note)),
    matches, has, h('p', { class: 'hint' }, T('exists')), msg, actions));
    const typed = guard(allocForm.firstChild, close);
    if (editing) actions.append(cancelButton(typed, close));
    if (editing) amount.focus();
  }
  // Changes to an assignment: only the fields that differ from what was seen.
  function update(cerd, seen, next) {
    const keys = Object.keys(next).filter((k) => (seen[k] ?? null) !== next[k]);
    return { file: fileOf(cerd, seen.id), cerd, id: seen.id, set: Object.fromEntries(keys.map((k) => [k, next[k]])), was: Object.fromEntries(keys.map((k) => [k, seen[k] ?? null])) };
  }
  function create(f, cerd, amount, levels, impl, note) {
    const id = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const item = { id, entity: f.cdr ? 'CDR' : f.donor, impl, fund: f.id, amount, ...levels, status: 'Assigned', date: store.today(), note: note || null, src: ALSRC };
    return { file: impl === 'CDR' ? 'cdr' : 'partners', cerd, id, set: { '': Object.fromEntries(Object.entries(item).filter(([, v]) => v !== null)) }, was: { '': null } };
  }
  // Removing asks first and says what is lost. Only an assignment made here can be deleted, and only
  // when the server would take every part of it back.
  const KEPT = 'id entity impl status scope note date amount fund contractor src cat level pkg batch lot supervisor tenderNo tenderUrl track updatedAt by'.split(' ');
  function askRemove(cerd, id) {
    const found = E.assigns(cerd).find((x) => x.id === id), f = E.byFund.get(chosen);
    if (!found || !f) return;
    const a = structuredClone(found), sum = sc.fullMoney(+a.amount || 0);
    const steps = store.STEPS.filter((k) => a.track?.[k]);
    const made = a.src === ALSRC && Object.entries(a).every(([k, v]) => KEPT.includes(k) || v === null || v === '');
    const who = { cerd, sum, donor: f.donor || f.id };
    const run = async (whole, pressed) => {
      const change = { file: fileOf(cerd, id), cerd, id, ...(whole ? { set: { '': null }, was: { '': a } } : { set: { fund: null, amount: 0 }, was: { fund: a.fund ?? null, amount: a.amount ?? null } }) };
      const back = whole ? { ...change, set: { '': Object.fromEntries(Object.entries(a).filter(([k, v]) => v !== null && k !== 'by' && k !== 'updatedAt')) }, was: { '': null } } : store.reverse(change);
      pressed.disabled = true;
      try {
        await store.saveOrThrow([change]);
        fill(removal); data(); drawData();
        el.querySelector('[data-focus=close-fund]')?.focus();
        toast(T(whole ? 'deleted' : 'removedAlloc', who), false, undoButton(T(whole ? 'undoDelete' : 'undoRemove', who), change, back));
      } catch (e) {
        fill(removal); data(); drawData();
        toast(e.text || t('errors.server'), true);
      }
    };
    const cancel = button(T('cancel'), { onclick: () => { fill(removal); el.querySelector(`[data-focus="${CSS.escape('rm-' + cerd + id)}"]`)?.focus(); } });
    fill(removal,
      h('h3', null, T('removeTitle', who)),
      h('p', null, T(made ? 'removeChoice' : 'removeOnly', { who: a.entity || T('noValue') })),
      h('p', null, steps.length ? T(made ? 'stepsLost' : 'stepsKept', { n: steps.length }) : T('noSteps')),
      steps.length ? h('ul', null, steps.map((k) => h('li', null, stepName(k) + (a.track[k].na ? ', ' + T('notNeeded') : a.track[k].d ? ', ' + date(a.track[k].d) : '')))) : null,
      a.note ? h('p', { dir: 'auto' }, T(made ? 'noteLost' : 'noteKept', { note: a.note })) : null,
      h('div', { class: 'actions' }, button(T('fundingOnly'), { class: 'primary', onclick: (e) => run(false, e.currentTarget) }),
        made ? button(T('deleteAll'), { class: 'danger', onclick: (e) => run(true, e.currentTarget) }) : null, cancel));
    removal.scrollIntoView({ block: 'nearest' });
    cancel.focus();
  }

  // ---- needs by level and by area, indicators, export
  function drawRest() {
    const list = inView();
    if (!list.some(sc.isDamaged)) { fill(rest, h('div', { class: 'panel' }, empty(T('noDamaged')))); return; }
    const cols = ['damaged', 'cost', 'fin', 'gap', 'full', 'part', 'wait', 'none'];
    const nums = (g) => [g.n, g.cost, g.fin, g.gap, g.full, g.part, g.wait, g.none].map((v, i) => cell(T('n.' + cols[i]), 'num' + (i === 3 ? ' strong' : ''), i > 0 && i < 4 ? (g.n === g.none ? T('noEstimate') : money(v)) : sc.count(v)));
    const heads = (first) => [...first.map((x) => [T('n.' + x)]), ...cols.map((x) => [T('n.' + x), 'num'])];
    const levels = sc.needsByLevel(E, list).map((g) => h('tr', { role: 'row', class: g.level === n() && g.partial === part() ? 'in' : null },
      cell('', 'school', h('button', { type: 'button', class: 'btn plain link', 'data-focus': 'row-' + g.level + g.partial, 'aria-label': T('use', { level: reach(g.level, g.partial) }), onclick: () => { view.level = g.level; view.part = g.partial; drawView(); } }, levelName(g.level, g.partial))),
      cell(T('n.from'), '', T('from.' + g.level + (g.partial ? 'p' : ''))), nums(g)));
    const by = select([['gov', T('gov')], ['caza', T('caza')], ['cl', T('cluster')]], view.by, { 'data-focus': 'by' });
    by.addEventListener('change', () => { view.by = by.value; keepFocus(el, drawRest); });
    const groups = sc.gapsByArea(E, list, view.by, n(), part());
    const nav = pager('area', groups.length, drawRest);
    const areas = groups.slice(page.area * 100, page.area * 100 + 100).map((g) => {
      const name = g.key || (view.by === 'cl' ? T('noCluster') : T('notRecorded'));
      return h('tr', { role: 'row' }, cell('', 'school', view.by !== 'cl' && g.key ? h('button', { type: 'button', class: 'btn plain link', 'data-focus': 'area-' + g.key, onclick: () => { if (view.by === 'gov') { view.gov = g.key; view.caza = ''; } else view.caza = g.key; drawView(); } }, arabic(name)) : arabic(name)), nums(g));
    });
    fill(rest,
      h('div', { class: 'panel results' }, h('h2', null, T('byLevel')), h('p', { class: 'quiet' }, T('byLevelHelp')), table(T('byLevel'), heads(['level', 'from']), levels)),
      h('div', { class: 'panel results' }, h('h2', null, T('byArea', { level: reach(n(), part()) })), h('p', { class: 'quiet' }, T('areaHelp')), h('div', { class: 'narrow' }, field(T('groupBy'), by)),
      table(T('byArea', { level: reach(n(), part()) }), heads(['area']), areas), nav),
      h('details', { class: 'box panel', open: indicatorsOpen, ontoggle: (e) => { indicatorsOpen = e.target.open; } }, h('summary', { 'data-focus': 'box-ind' }, T('indicators')),
        h('dl', { class: 'stats' }, sc.indicators(E, list, n(), part()).map(([k, value, note, vars]) => stat(T('ind.' + k), value, T('note_.' + note, { ...vars, level: reach(n(), part()) }))))),
      h('div', { class: 'actions' }, button(T('export'), { 'data-focus': 'csv', onclick: () => exportGaps(list.filter(sc.isDamaged)) })));
  }
  function exportGaps(list) {
    const level = view.level + (view.level < 3 ? (part() ? ' partial' : ' full') : '');
    const rows = list.map((s) => {
      const g = sc.schoolGap(E, s, n(), part()), c = (x, p) => sc.levelCost(E, s, x, p) ?? '';
      return [s.cerd, s.gov, s.caza, s.name, s.mcluster || '', s.damage, s.students || '', c(1, true), c(1), c(2, true), c(2), c(3), c(4), g.fin, g.pot, g.gap ?? '', T('st.' + g.st)];
    });
    download(`mehe-funding-gaps-level-${level.replace(' ', '-')}.csv`, csv([W.funding.csv.map((x) => x.replace('{level}', level)), ...rows]));
    toast(T('exported', { n: rows.length }));
  }

  // The forms are left alone so that nothing typed is lost.
  const drawData = () => keepFocus(el, () => { drawAnswer(); drawSources(); drawAllocation(); drawRest(); });
  const drawView = () => keepFocus(el, () => { drawPick(); drawAnswer(); drawRest(); });
  data();
  drawPick();
  drawData();
  return { update: () => { data(); drawData(); if (!pick.contains(document.activeElement)) drawPick(); } };
}
