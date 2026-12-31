// Priorities: the answer first, then the settings that lead to it, then the ranked list.
import { addWords, t, W } from '../words.js';
import words from '../words/priorities.js';
addWords(words);
import * as store from '../store.js';
import * as sc from '../scoring.js';
import { tag, damageTone, dash } from '../look.js';
import { h, fill, button, field, select, arabic, empty, toast, csv, download, keepFocus, invalid, date } from '../ui.js';

export const needs = ['facts', 'records', 'partners', 'cdr', 'settings'];
export const css = ['priorities'];

const KEY = 'fmu.priorities', PAGE = 100;
const T = (k, v) => t('priorities.' + k, v);
let state = null;
const load = () => {
  let kept = {};
  try { kept = JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { /* start afresh */ }
  const d = sc.defaultState();
  return { ...d, ...kept, k3: { ...d.k3, ...kept.k3 } };
};
const keep = () => { try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch { /* the map then shows the defaults */ } };
const nameOf = (s) => (s.name ? arabic(s.name, 'b') : h('b', null, T('noName')));
const damageText = (d) => (!d ? T('notAssessed') : d === 'None' ? T('noDamage') : store.DAMAGE.includes(d) ? t('today.damage.' + d.toLowerCase()) : d);
const ownText = (o) => (o ? (W.priorities.own[o] || o) : T('unknownOwner'));
const TONE = { Shortlisted: 'blue', Approved: 'blue', Funded: 'green', 'Works in progress': 'blue', Completed: 'green', 'On hold': 'amber', 'Not eligible': 'red' };
const dashKey = () => h('div', { class: 'dashkey' }, t('look.dashKey'));
const same = (a, b) => Object.keys(b).every((k) => a[k] === b[k]);
// A score bar without inline styles (the page's security rules refuse them).
function meter(v) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), rect = document.createElementNS(ns, 'rect');
  svg.setAttribute('viewBox', '0 0 100 8'); svg.setAttribute('preserveAspectRatio', 'none');
  rect.setAttribute('width', v); rect.setAttribute('height', '8'); svg.append(rect);
  return svg;
}

export function render(el, ctx) {
  state = load();
  let E, page = 0;
  const open = new Set(), openBox = new Set();
  const types = h('div', { class: 'types', role: 'group', 'aria-label': T('typeLabel') });
  const answer = h('section', { class: 'answer panel' }), controls = h('section', { class: 'controls panel' });
  const results = h('div', { class: 'results panel' }), after = h('div', null);
  el.append(h('h1', null, T('title')), h('p', { class: 'quiet' }, T('intro')), types, answer, controls, results, after);

  const data = () => {
    const records = store.file('records.json');
    E = sc.engine({ schools: [...store.schoolsById().values()], recordsOf: (c) => records[c], assignmentsOf: sc.assignmentsFrom(store.file('partners.json'), store.file('cdr.json')), settings: store.file('settings.json') });
  };
  const box = (id, summary, ...content) => h('details', { class: 'box', open: openBox.has(id), ontoggle: (e) => (e.target.open ? openBox.add(id) : openBox.delete(id)) },
    h('summary', { 'data-focus': 'box-' + id }, summary), content);
  const check = (label, checked, onchange, focus, hint) => h('div', null,
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked, 'data-focus': focus, onchange: (e) => onchange(e.target.checked) }), h('span', null, label)),
    hint ? h('p', { class: 'hint' }, hint) : null);
  const changed = (all) => { page = 0; keep(); if (all) draw(); else drawResults(); };
  // The team values as they are stored, and as they were when this trial began: a colleague's save must not be lost.
  const stored = (type) => { const w = store.file('settings.json').weights; return { ['byType.' + type]: w?.byType?.[type] ?? null, ['unitCost.' + type]: w?.unitCost?.[type] ?? null }; };
  const inTrial = (type) => !!state.weights[type] || state.unit[type] !== undefined;
  const beforeTrial = (type) => { if (!inTrial(type)) (state.base ||= {})[type] = stored(type); };

  const filterValues = (k) => {
    const schools = E.schools, f = state.filters;
    const uniq = (list) => [...new Set(list.filter(Boolean).map(String))].sort(store.compare);
    const plain = (list) => list.map((v) => [v, v]);
    if (k === 'gov') return plain(uniq(schools.map((s) => s.gov)));
    if (k === 'caza') return plain(uniq(schools.filter((s) => !f.gov || s.gov === f.gov).map((s) => s.caza)));
    if (k === 'cl') return plain(uniq(schools.map((s) => s.mcluster)));
    if (k === 'dmg') return [['damaged', T('damaged')], ...store.DAMAGE.map((d) => [d, damageText(d)]), ['na', T('notAssessed')]];
    if (k === 'type') return plain(['School', 'TVET']);
    if (k === 'dec') return plain(sc.STATUSES);
    if (k === 'shl') return [...plain(sc.SHELTER), ['none', T('shlNone')]];
    if (k === 'own' || k === 'ops' || k === 'fac' || k === 'prog') return Object.entries(W.priorities[k]);
    if (k === 'ent') return [['any', T('entAny')], ['none', T('entNone')], ...plain(uniq(schools.flatMap((s) => E.assigns(s.cerd).map((a) => a.entity))))];
    const lots = uniq(schools.flatMap((s) => E.assigns(s.cerd).filter((a) => a.batch != null).map((a) => a.batch + '-' + a.lot)));
    return [['CDR', T('implCdr')], ['Partner / donor', T('implPartner')], ['MEHE direct', T('implMehe')], ['none', T('implNone')], ...lots.map((x) => { const [b, l] = x.split('-'); return ['lot:' + x, T('lot', { b, l })]; })];
  };
  function setFilter(k, v) {
    if (v) state.filters[k] = v; else delete state.filters[k];
    if (k === 'gov') delete state.filters.caza;
    changed(true);
  }
  function filterBox() {
    const active = Object.entries(state.filters).filter(([, v]) => v);
    const search = h('input', { type: 'search', autocomplete: 'off', dir: 'auto', 'data-focus': 'f-q', value: state.filters.q || '' });
    const searchField = field(T('f.q'), search);
    searchField.classList.toggle('on', !!search.value);
    search.addEventListener('input', () => { if (search.value) state.filters.q = search.value; else delete state.filters.q; searchField.classList.toggle('on', !!search.value); changed(false); });
    const boxes = Object.keys(W.priorities.f).slice(1).map((k) => {
      const options = filterValues(k);
      if (state.filters[k] && !options.some(([v]) => v === state.filters[k])) options.push([state.filters[k], state.filters[k]]);
      const node = select([['', T('all')], ...options], state.filters[k] || '', { 'data-focus': 'f-' + k });
      node.addEventListener('change', () => setFilter(k, node.value));
      const wrap = field(T('f.' + k), node);
      wrap.classList.toggle('on', !!state.filters[k]);
      return wrap;
    });
    const tags = active.map(([k, v]) => {
      const label = T('f.' + k) + ': ' + (k === 'q' ? v : (filterValues(k).find(([x]) => x === v) || [v, v])[1]);
      return h('button', { type: 'button', class: 'tag', 'data-focus': 'tag-' + k, 'aria-label': T('remove', { filter: label }), onclick: () => setFilter(k, '') }, h('span', { dir: 'auto' }, label), h('span', { class: 'x', 'aria-hidden': 'true' }, '×'));
    });
    const unread = ['model', 'sufa', 'connect'].includes(state.filters.prog) && !store.can('notes') && !E.schools.some((s) => s.x?.comments);
    return [unread ? h('p', { class: 'warn' }, T('noComments')) : null,
      box('filters', T('filters', { n: active.length }), h('div', { class: 'filters' }, searchField, boxes)),
      tags.length ? h('div', { class: 'tags' }, tags, button(T('clear'), { class: 'plain', 'data-focus': 'clear', onclick: () => { state.filters = {}; changed(true); } })) : null];
  }

  const stat = (label, value, note) => h('div', { class: 'stat' }, h('dt', null, label), h('dd', null, value), note ? h('dd', { class: 'note' }, note) : null);
  function pager(total) {
    page = Math.max(0, Math.min(page, Math.ceil(total / PAGE) - 1));
    if (total <= PAGE) return null;
    const go = (by) => { page += by; drawResults(); results.scrollIntoView({ block: 'start' }); results.querySelector('td a')?.focus(); };
    return h('nav', { class: 'pager', 'aria-label': T('pages') },
      button(T('prev'), { 'data-focus': 'prev', disabled: page === 0, onclick: () => go(-1) }),
      h('span', null, T('range', { from: sc.count(page * PAGE + 1), to: sc.count(Math.min(total, (page + 1) * PAGE)), n: sc.count(total) })),
      button(T('next'), { 'data-focus': 'next', disabled: (page + 1) * PAGE >= total, onclick: () => go(1) }));
  }
  const why = (cerd, label, aria) => h('button', { type: 'button', class: 'btn why', 'data-focus': 'why-' + cerd, 'aria-expanded': String(open.has(cerd)), 'aria-label': aria,
    onclick: () => { const was = open.has(cerd); open.clear(); if (!was) open.add(cerd); drawResults(); } }, label);
  const cell = (label, cls, ...content) => h('td', { role: 'cell', class: cls, 'data-label': label }, h('div', null, content));
  const table = (label, heads, rows) => h('table', { class: 'plan', role: 'table', 'aria-label': label },
    h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, heads.map(([x, cls]) => h('th', { role: 'columnheader', scope: 'col', class: cls }, x)))),
    h('tbody', { role: 'rowgroup' }, rows));
  const schoolCell = (s, extra) => cell('', 'school', h('a', { href: '#/school/' + encodeURIComponent(s.cerd), 'data-focus': 's-' + s.cerd }, nameOf(s)),
    h('small', null, T('cerd', { cerd: s.cerd }), s.caza ? [', ', arabic(s.caza)] : null, extra));
  const toMap = () => { keep(); location.hash = '#/map/priorities'; };
  const actions = (n, mapOff, csvLabel, exportFn, more) => h('div', { class: 'actions' },
    store.can('map') ? button(T('showMap'), { class: 'primary', 'data-focus': 'map', disabled: mapOff, onclick: toMap }) : null,
    button(csvLabel, { 'data-focus': 'csv', disabled: !n, onclick: exportFn }), more);

  const extraHead = { furn: 'col.ready', ict: 'col.lab', solar: 'col.solar' };
  function extraText(s, type) {
    if (type === 'ict') {
      const lab = sc.labOf(E, s), f = sc.facOf(E, s), n = sc.devicesOf(E, s), pcs = f.pcsWorking ?? f.pcs;
      return (lab === 'Yes' ? (pcs != null ? T('labPcs', { n: pcs }) : T('lab')) : lab === 'No' ? T('noLab') : T('labUnknown')) + ', ' + (n ? T('devices', { n: sc.count(n) }) : T('noDevices'));
    }
    if (type === 'solar') {
      const on = sc.solarOf(E, s), kind = sc.solarTypeOf(E, s);
      return on === 'Yes' ? (kind ? T('solarType', { type: kind.toLowerCase() }) : T('solarYes')) : on === 'No' ? T('solarNo') : T('solarUnknown');
    }
    const shelter = sc.shelterStatus(E, s), ready = sc.worksReady(E, s);
    const word = T(ready === 1 ? 'readyYes' : ready === .6 ? 'readyNow' : 'readyNo');
    return word + (shelter === 'Active shelter' ? ', ' + T('shelterActive') : shelter === 'Former shelter (vacated)' ? ', ' + T('shelterFormer') : '');
  }
  function breakdown(r, res, columns) {
    const total = Object.values(res.weights).reduce((a, b) => a + b, 0) || 1;
    return h('tr', { role: 'row', class: 'detail' }, h('td', { role: 'cell', colspan: columns },
      h('table', { class: 'parts', 'aria-label': T('scoreTable', { cerd: r.s.cerd }) },
        h('thead', null, h('tr', null, ['factorCol', 'valueCol', 'weightCol', 'pointsCol'].map((k) => h('th', { scope: 'col' }, T(k))))),
        h('tbody', null, sc.typeOf(res.type).factors.map(({ k }) => h('tr', null,
          h('th', { scope: 'row' }, T(`factor.${res.type}.${k}`), h('small', null, T('help.' + k))),
          h('td', null, Math.round(r.f[k] * 100)), h('td', null, res.weights[k]), h('td', null, (res.weights[k] * r.f[k] / total * 100).toFixed(1))))),
        h('tfoot', null, h('tr', null, h('th', { scope: 'row', colspan: 3 }, T('total')), h('td', null, r.score.toFixed(1)))))));
  }
  function drawScored() {
    const res = sc.rank(E, state), type = res.type, extra = extraHead[type], unit = res.unit;
    fill(answer,
      h('h2', { role: 'status' }, T('answer', { funded: T('funded', { n: res.funded }), spent: sc.money(res.spent), budget: sc.money(res.budget) })),
      h('dl', { class: 'stats' },
        stat(T('statRanked'), sc.count(res.rows.length), T('inView', { total: sc.count(res.inView) })),
        stat(T('statNot'), sc.count(res.rows.length - res.funded), res.rows.length > res.funded ? T('notFits') : null),
        stat(T('statLeft'), sc.money(res.left), unit !== null ? T('unitEach', { unit: sc.money(unit) }) : null),
        stat(T('statStudents'), sc.count(res.students), res.noStudents ? T('noStudents', { n: res.noStudents }) : T('allStudents'))),
      res.noCost ? h('p', { class: 'warn' }, T(state.onlyCosted ? 'noCostOut' : 'noCostIn', { n: res.noCost })) : null,
      res.assignedOut ? h('p', { class: 'quiet' }, T('assignedOut', { n: res.assignedOut })) : null,
      actions(res.rows.length, !res.funded, T('exportRank'), () => exportRank(res)));
    if (!res.rows.length) { fill(results, empty(E.schools.length ? T('none') : T('noSchools'))); return; }
    const nav = pager(res.rows.length);
    const heads = [[T('col.rank'), 'num'], [T('col.school')], [T('col.score')], [T('col.damage')], [T('col.owner')], ...(extra ? [[T(extra)]] : []), [T('col.students'), 'num'],
      [T(unit !== null ? 'col.assumed' : 'col.cost'), 'num'], [T('col.budget'), 'num'], [T('col.status')]];
    fill(results, h('h2', null, T('ranked')), table(T('ranked'), heads, res.rows.slice(page * PAGE, (page + 1) * PAGE).flatMap((r) => {
      const s = r.s, who = sc.entitiesOf(E, s.cerd).join(', ');
      const row = h('tr', { role: 'row', class: r.funded ? 'in' : null },
        cell(T('col.rank'), 'num', r.rank), schoolCell(s),
        cell(T('col.score'), '', h('span', { class: 'score' }, h('span', { class: 'bar', 'aria-hidden': 'true' }, meter(r.score)), why(String(s.cerd), r.score.toFixed(1), T('whyScore', { score: r.score.toFixed(1) })))),
        cell(T('col.damage'), '', tag(damageText(s.damage), damageTone(s.damage))), cell(T('col.owner'), '', ownText(sc.ownOf(E, s))),
        extra ? cell(T(extra), '', extraText(s, type)) : null,
        cell(T('col.students'), 'num', s.students ? sc.count(s.students) : dash(T('notRecorded'))),
        cell(T(unit !== null ? 'col.assumed' : 'col.cost'), 'num', r.cost ? sc.money(r.cost) : T('noCost')),
        cell(T('col.budget'), 'num', r.funded ? sc.money(r.cum) : h('span', { class: 'quiet' }, T('notFunded'))),
        cell(T('col.status'), '', tag(r.status, TONE[r.status]), who ? h('small', { dir: 'auto' }, who) : null));
      return open.has(String(s.cerd)) ? [row, breakdown(r, res, heads.length)] : [row];
    })), res.rows.slice(page * PAGE, (page + 1) * PAGE).some((r) => !r.s.students) ? dashKey() : null, nav);
  }
  function exportRank(res) {
    const rows = res.rows.map((r) => {
      const s = r.s, f = sc.facOf(E, s);
      return [r.rank, r.score, s.cerd, s.name, s.gov, s.caza, s.damage, ownText(sc.ownOf(E, s)), s.students, r.cost, T(r.funded ? 'csv.yes' : 'csv.no'), r.status, sc.entitiesOf(E, s.cerd).join('; '), sc.allocOf(E, s.cerd),
        sc.shelterStatus(E, s) || '', sc.labOf(E, s) || '', f.pcs || '', sc.solarOf(E, s) || '', sc.solarTypeOf(E, s) || '', (E.rec(s.cerd).docs || []).length];
    });
    download(`mehe-priority-ranking-${res.type}.csv`, csv([W.priorities.csv.rank, ...rows]));
    toast(T('exported', { n: rows.length }));
  }

  function scoredControls(type) {
    const info = sc.typeOf(type), weights = sc.weightsFor(E, state, type), saved = sc.savedWeights(E.settings, type);
    const amount = (label, value, focus, set) => {
      const input = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', 'data-focus': focus, value: sc.count(value) });
      const msg = h('p', { class: 'msg bad', role: 'alert' });
      input.addEventListener('change', () => {
        const digits = input.value.replace(/[^0-9.]/g, ''), n = +digits;
        if (!digits || isNaN(n)) { fill(msg, T('badNumber')); invalid(input, msg); return; }
        beforeTrial(type); set(n); changed(true);
      });
      return h('div', null, field(label, input), msg);
    };
    const summary = () => info.factors.map(({ k }) => `${T(`factor.${type}.${k}`)} ${sc.weightsFor(E, state, type)[k]}`).join(', ');
    const summaryText = h('span', null, T('weights', { summary: summary() }));
    const shared = h('div', { class: 'shared' });
    const drawShared = () => {
      const trial = inTrial(type), theirs = trial && state.base?.[type] && JSON.stringify(state.base[type]) !== JSON.stringify(stored(type));
      shared.classList.toggle('trial', trial);
      fill(shared, h('p', { role: 'status' }, T(trial ? 'trialValues' : 'savedValues')),
        theirs ? h('p', { class: 'warn' }, T('theirs', { summary: info.factors.map(({ k }) => T(`factor.${type}.${k}`) + ' ' + sc.savedWeights(store.file('settings.json'), type)[k]).join(', ') })) : null,
        trial && ctx.canEdit ? button(T('save'), { class: 'primary', 'data-focus': 'save', onclick: (e) => save(type, e.currentTarget) }) : null,
        trial ? button(T('revert'), { 'data-focus': 'revert', onclick: () => { delete state.weights[type]; delete state.unit[type]; changed(true); controls.querySelector('[data-focus=box-weights]')?.focus(); } }) : null);
    };
    drawShared();
    const sliders = info.factors.map(({ k }) => {
      const out = h('output', null, weights[k]);
      const input = h('input', { type: 'range', min: 0, max: 100, step: 1, value: weights[k], 'data-focus': 'w-' + k, id: 'w-' + k, 'aria-describedby': 'wh-' + k });
      input.addEventListener('input', () => {
        beforeTrial(type);
        const next = { ...sc.weightsFor(E, state, type), [k]: +input.value };
        if (same(next, saved)) delete state.weights[type]; else state.weights[type] = next;
        fill(out, input.value); fill(summaryText, T('weights', { summary: summary() })); drawShared(); soon();
      });
      return h('div', { class: 'weight' }, h('label', { for: input.id }, T(`factor.${type}.${k}`)), out, input, h('span', { class: 'hint', id: 'wh-' + k }, T('help.' + k)));
    });
    return [h('div', { class: 'main-controls' },
      amount(T('budget'), sc.budgetFor(state, type), 'budget', (n) => { state.budget[type] = n; }),
      info.unit ? amount(T('unit'), sc.unitFor(E, state, type), 'unit', (n) => { if (n === sc.savedUnit(E.settings, type)) delete state.unit[type]; else state.unit[type] = n; }) : null,
      h('div', { class: 'options' },
        type === 'rehab' ? check(T('onlyCosted'), state.onlyCosted, (v) => { state.onlyCosted = v; changed(false); }, 'costed') : null,
        check(T('exclAssigned'), state.exclAssigned, (v) => { state.exclAssigned = v; changed(false); }, 'excl'))),
    shared,
    box('weights', summaryText, h('p', { class: 'quiet' }, T('weightsHelp')), h('div', { class: 'weights' }, sliders),
      button(T('defaults'), { 'data-focus': 'defaults', onclick: () => {
        beforeTrial(type);
        const next = Object.fromEntries(info.factors.map((f) => [f.k, f.d]));
        if (same(next, saved)) delete state.weights[type]; else state.weights[type] = next;
        changed(true);
      } })),
    filterBox()];
  }

  // Weights and unit cost become the team's: only administrators, with Undo.
  async function save(type, pressed) {
    const set = { ['byType.' + type]: sc.weightsFor(E, state, type) };
    if (state.unit[type] !== undefined) set['unitCost.' + type] = state.unit[type];
    const seen = state.base?.[type] || stored(type);
    const was = Object.fromEntries(Object.keys(set).map((path) => [path, seen[path]]));
    const change = { file: 'settings', id: 'weights', set, was }, label = T('type.' + type);
    const failed = (e, undoing) => { data(); if (e.code === 'conflict') { draw(); (state.base ||= {})[type] = stored(type); keep(); } else draw(); toast(undoing && e.code === 'conflict' ? t('edit.undoConflict') : e.text || t('errors.server'), true); };
    pressed.disabled = true;
    try {
      await store.saveOrThrow([change]);
      delete state.weights[type]; delete state.unit[type];
      data(); changed(true);
      controls.querySelector('[data-focus=box-weights]')?.focus();
      toast(T('saved'), false, { label: T('undo', { type: label }), run: async () => {
        try { await store.saveOrThrow([store.reverse(change)]); data(); draw(); toast(T('undone', { type: label })); } catch (e) { failed(e, true); }
      } });
    } catch (e) { failed(e); }
  }

  // ---- KfW Phase III
  function drawKfw() {
    const res = sc.kfw(E, state), k3 = state.k3, label = sc.sourceLabel(res.src);
    const missing = (test) => sc.count(res.all.filter(test).length);
    const lists = [[E.longList, res.missingLong, T('longName')], [E.shortList, res.missingShort, T('shortName')]];
    fill(answer,
      h('h2', { role: 'status' }, T('k3answer', { n: res.counts.ev })),
      h('p', null, T('k3sub', { total: sc.count(res.all.length), source: label })),
      h('div', { class: 'views', role: 'group', 'aria-label': T('viewsLabel') }, sc.VIEWS.map((v) => h('button', { type: 'button', 'data-focus': 'view-' + v, 'aria-pressed': String(v === res.view), onclick: () => { k3.view = v; changed(false); } },
        h('b', null, sc.count(res.counts[v])), h('span', null, T('view.' + v))))),
      res.src === 'table' && !E.table.length ? h('p', { class: 'warn' }, T('tableMissing')) : null,
      h('p', { class: 'quiet' }, T('k3missing', { total: sc.count(res.all.length), pov: missing((r) => r.pin == null), cap: missing((r) => !r.am || !r.cap), own: missing((r) => !r.own) })),
      lists.map(([set, gone, name]) => (!set.size ? h('p', { class: 'warn' }, T('listMissing', { list: name }), set === E.longList ? ' ' + T('longMissing') : null) : gone.length ? h('p', { class: 'warn' }, T('listUnknown', { n: gone.length, list: name, cerds: gone.join(', ') })) : null)),
      actions(res.list.length, !res.shown.length, T('exportList'), () => exportKfw(res), button(T('printList'), { 'data-focus': 'print', disabled: !res.shown.length, onclick: () => window.print() })),
      h('p', { class: 'printhead' }, T('printHead', { view: T('view.' + res.view), n: sc.count(res.shown.length), source: label, date: date(store.today()) })));
    if (!res.list.length) { fill(results, empty(T('k3none'))); return; }
    const nav = pager(res.shown.length);
    const heads = [[T('col.rank'), 'num'], [T('col.school')], [T('k3col.score')], [T('k3col.status')], [T('k3col.gov')], [T('k3col.poverty'), 'num'], [T('col.owner')], [T('k3col.students'), 'num'], [T('k3col.capacity'), 'num'], [T('k3col.reasons')]];
    fill(results, h('p', { class: 'quiet' }, T('inList', { n: res.list.length, shown: sc.count(res.shown.length) })),
      table(T('view.' + res.view), heads, res.shown.slice(page * PAGE, (page + 1) * PAGE).flatMap((r) => {
        const s = r.s, cerd = String(s.cerd), reasons = [...r.fails, ...r.checks];
        const row = h('tr', { role: 'row', class: r.status === 'x' ? null : 'in' },
          cell(T('col.rank'), 'num', r.rank), schoolCell(s, [r.ll ? h('b', null, ' · ' + T('onLong')) : null, r.sl ? h('b', null, ' · ' + T('onShort')) : null]),
          cell(T('k3col.score'), '', why(cerd, r.score + '/9', T('k3why', { score: r.score }))),
          cell(T('k3col.status'), '', tag(T('k3status.' + r.status), { ok: 'green', v: 'amber', x: 'red' }[r.status])),
          cell(T('k3col.gov'), '', r.grp || dash(T('notRecorded'))),
          cell(T('k3col.poverty'), 'num', r.pin == null ? T('notReported') : r.pin + '%'),
          cell(T('col.owner'), '', ownText(r.own)),
          cell(T('k3col.students'), 'num', r.am ? sc.count(r.am) : dash(T('notRecorded')), r.pm ? ' / ' + sc.count(r.pm) : ''),
          cell(T('k3col.capacity'), 'num', r.cap ? sc.count(r.cap) + (r.am ? ' · ' + Math.round(r.am / r.cap * 100) + '%' : '') : dash(T('notRecorded'))),
          cell(T('k3col.reasons'), 'reasons', reasons.length ? h('ul', null, reasons.map((x) => h('li', { dir: 'auto' }, x))) : t('common.none')));
        if (!open.has(cerd)) return [row];
        const all = sc.povertyOf(s, E.table), caza = s.caza_admin || s.caza;
        return [row, h('tr', { role: 'row', class: 'detail' }, h('td', { role: 'cell', colspan: heads.length },
          h('p', null, T('k3parts', r.pts)),
          h('p', null, h('b', null, T('povAll')), caza ? [' (', arabic(caza), ')'] : null),
          h('ul', null, sc.SOURCES.map((k) => h('li', { class: k === res.src ? 'chosen-source' : null }, sc.sourceLabel(k) + ': ' + (all[k] == null ? T('notReported') : all[k] + '%'))))))];
      })), res.shown.slice(page * PAGE, (page + 1) * PAGE).some((r) => !r.grp || !r.am || !r.cap) ? dashKey() : null, nav);
  }
  function kfwControls() {
    const k3 = state.k3;
    const src = select(sc.SOURCES.map((k) => [k, sc.sourceLabel(k)]), k3.src, { 'data-focus': 'src' });
    src.addEventListener('change', () => { k3.src = src.value; changed(true); });
    const top = select(['15', '30', '50', '100', 'all'].map((n) => [n, n === 'all' ? T('allRows') : T('top', { n })]), k3.top, { 'data-focus': 'top' });
    top.addEventListener('change', () => { k3.top = top.value; changed(false); });
    return [h('div', { class: 'main-controls' }, field(T('povertySrc'), src, T('povertyHelp')), field(T('show'), top),
      h('div', { class: 'options' },
        check(T('strict'), k3.strict, (v) => { k3.strict = v; changed(false); }, 'strict', T('strictHelp')),
        check(T('exclAssigned'), state.exclAssigned, (v) => { state.exclAssigned = v; changed(false); }, 'excl'))),
    filterBox(), howMade()];
  }
  function howMade() {
    const list = (items) => h('ul', null, items.map((x) => h('li', null, x)));
    const ref = E.settings.kfw?.agreement;
    return box('criteria', T('criteria'), h('h3', null, T('easyTitle')), list(W.priorities.easy), h('p', null, ref ? [h('span', { dir: 'auto' }, [ref.title, ref.number].filter(Boolean).join(', ')), '. '] : null, T('criteriaIntro')), h('h3', null, T('eligibility')), list(W.priorities.rules), h('h3', null, T('points')), list(W.priorities.pointRules), h('p', { class: 'quiet' }, T('finalList')));
  }
  function kfwAfter() {
    const src = state.k3.src;
    const pov = h('table', { class: 'pov' },
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, T('district')), sc.SOURCES.map((k) => h('th', { scope: 'col', class: k === src ? 'chosen-source' : null }, sc.sourceLabel(k).replace('IPC Phase 3+, ', 'IPC '))))),
      h('tbody', null, sc.DISTRICTS.map(([en, ar]) => {
        const all = sc.povertyOf({ caza: ar }, E.table);
        return h('tr', null, h('th', { scope: 'row' }, en, ' ', arabic(ar, 'span', { class: 'quiet' })),
          sc.SOURCES.map((k) => h('td', { class: k === src ? 'chosen-source' : all[k] != null && all[k] <= 14 ? 'quiet' : null }, all[k] == null ? '—' : all[k] + '%')));
      })));
    return [box('pov', T('povTable'), h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': T('povTable') }, pov), h('p', { class: 'quiet' }, T('povNote')))];
  }
  function exportKfw(res) {
    const head = [...W.priorities.csv.kfw.map((x) => x.replace('{source}', sc.sourceLabel(res.src))), ...sc.SOURCES.map((k) => sc.sourceLabel(k) + ' %')];
    const rows = res.list.map((r) => {
      const all = sc.povertyOf(r.s, E.table), yes = T('csv.yes');
      return [r.rank, r.score, T('k3status.' + r.status), r.s.cerd, r.s.name, r.grp, r.s.caza, r.pin, ownText(r.own), r.am || '', r.pm || '', r.cap || '', r.ll ? yes : '', r.sl ? yes : '', r.pts.pov, r.pts.ds, r.pts.gov, r.pts.dem,
        [...r.fails, ...r.checks].join('; '), ...sc.SOURCES.map((k) => all[k] ?? '')];
    });
    download('mehe-kfw-phase3-priority.csv', csv([head, ...rows]));
    toast(T('exported', { n: rows.length }));
  }

  // While a slider moves: the table is dimmed at once and drawn in the next frame.
  let waiting = false;
  const soon = () => {
    results.setAttribute('aria-busy', 'true');
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => setTimeout(() => { waiting = false; results.removeAttribute('aria-busy'); changed(false); }));
  };
  const drawResults = () => keepFocus(el, () => (sc.typeOf(state.type).k === 'kfw3' ? drawKfw() : drawScored()));
  function draw() {
    const type = sc.typeOf(state.type).k;
    keepFocus(el, () => {
      fill(types, sc.TYPES.map((x) => h('button', { type: 'button', 'data-focus': 'type-' + x.k, 'aria-pressed': String(x.k === type), onclick: () => { state.type = x.k; open.clear(); changed(true); } }, T('type.' + x.k))),
        type === 'kfw3' ? null : h('p', { class: 'quiet' }, T('candidates.' + type)));
      fill(controls, type === 'kfw3' ? kfwControls() : scoredControls(type));
      fill(after, type === 'kfw3' ? kfwAfter() : null);
      drawResults();
    });
  }

  data();
  draw();
  return { update: () => { data(); draw(); } };
}
