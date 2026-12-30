// One school: everything recorded about it, edited section by section.
import * as store from '../store.js';
import { h, fill, button, field, rail, legend, nextLine, skippedLine, waitText, arabic, date, number, empty, toast, keepFocus, assignedName, stepName, named, shownValue, editPanel, openPanel, saveWithUndo, guard } from '../ui.js';
import { openRecord } from './record.js';
import { api } from '../api.js';
import { t, addWords } from '../words.js';
import words from '../words/school.js';
import { FIELDS, SECTIONS_UI, GOVERNORATES, fieldById, valueOf, pathOf, targetOf, blank, mirrors, suggestions, shelterNow } from '../fields.js';

addWords(words);

export const needs = ['facts', 'partners', 'cdr', 'lots', 'records', 'phones', 'settings'];
export const css = ['school'];

const STATUSES = ['Assigned', 'Design', 'Tender', 'Under evaluation', 'Awarded (provisional)', 'Contracted', 'Works in progress', 'Suspended', 'Completed', 'Handed over', 'Cancelled'];
const IMPL = ['Partner / donor', 'CDR', 'MEHE direct'];
// What is stored for an assignment, in the order shown.
const A_FIELDS = [['entity', 'text'], ['impl', 'select'], ['status', 'select'], ['scope', 'text'], ['amount', 'money'], ['date', 'date'], ['fund', 'text'], ['contractor', 'text'],
  ['cat', 'text'], ['level', 'text'], ['batch', 'text'], ['lot', 'text'], ['pkg', 'text'], ['supervisor', 'text'], ['tenderNo', 'text'], ['tenderUrl', 'link'], ['note', 'longtext']];

const rowsOf = (cerd) => [...store.assignments(), ...store.cdrAssignments()].filter((r) => r.cerd === cerd).map((r) => ({ ...r, p: store.progress(r.a) }));
const nameOf = (cerd) => named(store.school(cerd), cerd);
const sectionTitle = (id) => t('sections.' + id);
// The phone numbers are shown and edited with the contacts.
const fieldsOf = (section) => FIELDS.filter((f) => f.section === section || (section === 'identity' && f.section === 'phones'));
const https = (v) => (typeof v === 'string' && /^https:\/\/\S+$/i.test(v) ? v : null);
const out = (href, label, cls) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', class: cls }, label, h('span', { class: 'sr' }, ' (' + t('school.newTab') + ')'));

// A telephone link for each number written in the text.
function phones(text) {
  return String(text).split(/\s*[\/,;]\s*|\s+-\s+/).filter(Boolean).map((n, i) => {
    const digits = n.replace(/[^\d+]/g, '');
    return [i ? ', ' : null, digits.length >= 6 ? h('a', { href: 'tel:' + digits, class: 'tel', 'aria-label': t('school.call', { number: n }) }, n) : n];
  });
}
function display(f, v) {
  if (f.type === 'school' && store.school(v)) return h('a', { href: '#/school/' + encodeURIComponent(v) }, arabic(store.school(v).name), ' (' + t('tracker.cerd', { cerd: v }) + ')');
  if (f.type === 'phone') return h('span', { dir: 'ltr' }, phones(v));
  if (f.type === 'link') return https(v) ? out(v, t('school.openLink')) : String(v);
  return arabic(shownValue(f, v));
}

// ---- editing one section
export function openSection(cerd, section, restore, opener) {
  const school = store.school(cerd);
  if (!school) return;
  const list = fieldsOf(section).filter((f) => !f.alias || !blank(valueOf(f, school))).filter((f) => !(f.readonly && blank(valueOf(f, school))) && !(f.readonly && f.file === 'facts'));
  const said = { section: sectionTitle(section), name: nameOf(cerd) };
  editPanel({
    title: t('school.editSection', said), name: school.name, opener, restore,
    reopen: (typed) => openSection(cerd, section, typed),
    said: t('school.saved', said), undone: t('school.undone', said),
    fields: list.map((f) => ({
      ...f, key: f.id, value: valueOf(f, school), target: targetOf(f, cerd), path: pathOf(f), unit: f.unit === '°' ? null : f.unit,
      suggest: suggestions(f), required: f.id === 'name', self: cerd,
      columns: f.columns,
    })),
    // More than 60 fields of one school in one change is refused by the server.
    extra: (changes) => mirrors(store.school(cerd), changes).flatMap((c) => {
      const paths = Object.keys(c.set);
      return Array.from({ length: Math.ceil(paths.length / 60) }, (_, i) => {
        const some = paths.slice(i * 60, i * 60 + 60);
        return { ...c, set: Object.fromEntries(some.map((p) => [p, c.set[p]])), was: Object.fromEntries(some.map((p) => [p, c.was[p]])) };
      });
    }),
  });
}

// ---- the school's folder
// settings.documents.base, once all folders are on one ministry site; until then the link recorded for the school.
const folderBase = () => https(store.file('settings.json').documents?.base);
const folderOf = (school) => (folderBase() ? folderBase().replace(/\/+$/, '') + '/' + encodeURIComponent(school.cerd) : https(school.x?.general_link));
function addLink(cerd, restore, opener) {
  const f = fieldById.get('x.general_link'), said = { section: f.label, name: nameOf(cerd) };
  editPanel({
    title: t('school.addLink'), name: store.school(cerd).name, opener, restore, reopen: (typed) => addLink(cerd, typed),
    said: t('school.saved', said), undone: t('school.undone', said),
    fields: [{ ...f, key: f.id, value: valueOf(f, store.school(cerd)), target: targetOf(f, cerd), path: f.id, required: true }],
  });
}

// ---- assignments
const rowByKey = (key) => (key.startsWith('cdr|') ? store.cdrAssignments() : store.assignments()).find((r) => r.key === key);
const partnersKnown = () => [...new Set([...store.assignments(), ...store.cdrAssignments()].map((r) => r.a.entity).filter(Boolean))].sort(store.compare);
const aField = ([id, type], extra = {}) => ({ key: id, type, label: t('school.a.' + id), unit: type === 'money' ? 'US$' : null, ...extra });
const freshId = (entity, cerd) => ((entity.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'a') + '-' + cerd + '-' + Math.random().toString(36).slice(2, 7)).slice(0, 60);
const options = (id) => (id === 'status' ? STATUSES : IMPL);

export function addAssignment(cerd, restore, opener) {
  let partner = '';
  const said = () => ({ partner: '\u2068' + partner + '\u2069', name: nameOf(cerd) });
  const spec = {
    title: t('school.addTitle'), name: store.school(cerd)?.name || t('tracker.cerd', { cerd }), opener, restore, submit: t('school.add'),
    reopen: (typed) => addAssignment(cerd, typed),
    fields: A_FIELDS.map(([id, type]) => aField([id, type], {
      required: id === 'entity' || id === 'impl' || id === 'status',
      options: type === 'select' ? options(id) : null,
      value: id === 'impl' ? IMPL[0] : id === 'status' ? 'Assigned' : null,
      suggest: id === 'entity' ? partnersKnown() : null,
    })),
    build: (values) => {
      const item = { id: freshId(values.entity, cerd) };
      for (const [k, v] of Object.entries(values)) if (!blank(v)) item[k] = v;
      partner = values.entity;
      spec.said = t('school.added', said()); spec.undone = t('school.addedUndone', said());
      return [{ file: values.impl === 'CDR' ? 'cdr' : 'partners', cerd, id: item.id, set: { '': item }, was: { '': null } }];
    },
  };
  editPanel(spec);
}

export function editAssignment(key, restore, opener) {
  const row = rowByKey(key);
  if (!row) return;
  const said = { partner: '\u2068' + assignedName(row.a) + '\u2069', name: nameOf(row.cerd) };
  editPanel({
    title: t('school.editTitle'), name: assignedName(row.a) + ', ' + (row.school?.name || t('tracker.cerd', { cerd: row.cerd })), opener, restore,
    reopen: (typed) => editAssignment(key, typed),
    said: t('school.changed', said), undone: t('school.changedUndone', said),
    // Who implements decides which file the assignment is in, so it is not changed here.
    fields: A_FIELDS.filter(([id]) => id !== 'impl').map(([id, type]) => aField([id, type], {
      value: row.raw[id] ?? null, target: { file: row.file, cerd: row.cerd, id: row.a.id },
      options: type === 'select' ? options(id) : null, suggest: id === 'entity' ? partnersKnown() : null, required: id === 'entity',
    })),
  });
}

// A small question before something is taken away or moved. run() does it; its error is shown here.
function ask(title, body, yes, run, opener, danger) {
  const message = h('div', { class: 'msg bad', role: 'alert' });
  const go = button(yes, { class: danger ? 'danger' : 'primary', onclick: async () => {
    go.disabled = true;
    const answer = () => typed.done(); // what was typed is being used
    try { if ((await run(answer)) !== false) dialog.close(); else go.disabled = false; } catch (e) { go.disabled = false; fill(message, e.text || t('errors.server')); }
  } });
  const close = () => typed.leave(() => dialog.close());
  const cancel = button(t('common.cancel'), { onclick: () => close() });
  const dialog = h('dialog', { class: 'panel', 'aria-labelledby': 'ask-title' },
    h('h2', { id: 'ask-title' }, title), body, message, h('div', { class: 'actions' }, go, cancel));
  const typed = guard(dialog, () => dialog.close());
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dialog.addEventListener('close', () => {
    typed.done();
    dialog.remove();
    (opener?.isConnected ? opener : document.getElementById('main'))?.focus();
  });
  openPanel(dialog);
  return cancel;
}

function removeAssignment(row, opener) {
  const said = { partner: '\u2068' + assignedName(row.a) + '\u2069', name: nameOf(row.cerd) };
  ask(t('school.removeTitle'), h('p', null, t('school.removeAsk', said)), t('school.remove'), () => saveWithUndo(
    [{ file: row.file, cerd: row.cerd, id: row.a.id, set: { '': null }, was: { '': row.raw } }],
    { said: t('school.removed', said), undone: t('school.restored', said) },
  ), opener, true).focus();
}

// All assignments of a number with no school, taken to the right school in one save.
function moveAll(cerd, ctx, opener) {
  const input = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 20, list: 'move-list' });
  const target = h('p', { role: 'status' });
  const listed = h('datalist', { id: 'move-list' }, [...store.schoolsById().values()].map((s) => h('option', { value: s.cerd }, s.name)));
  input.addEventListener('input', () => {
    const s = store.school(input.value.trim());
    fill(target, s ? arabic(s.name, 'b') : input.value.trim() ? t('school.moveNone') : null);
  });
  ask(t('school.move'), h('div', null, h('p', null, t('school.moveHint')), field(t('school.moveTo'), input), listed, target), t('school.move'), async (used) => {
    const to = store.school(input.value.trim());
    if (!to) { input.focus(); fill(target, t('school.moveNone')); return false; }
    const rows = rowsOf(cerd);
    const changes = rows.flatMap((r) => {
      const taken = rowsOf(to.cerd).some((x) => x.a.id === r.a.id);
      const item = taken ? { ...r.raw, id: freshId(r.a.entity, to.cerd) } : r.raw;
      return [{ file: r.file, cerd: to.cerd, id: item.id, set: { '': item }, was: { '': null } }, { file: r.file, cerd, id: r.a.id, set: { '': null }, was: { '': r.raw } }];
    });
    used();
    await saveWithUndo(changes, { said: t('school.moved', { n: rows.length, name: nameOf(to.cerd) }), undone: t('school.movedBack', { cerd }) });
    location.hash = '#/school/' + encodeURIComponent(to.cerd);
  }, opener);
  input.focus();
}

// ---- a new school
export function addSchool({ cerd = '', restore, opener } = {}) {
  const cazas = [...new Set([...store.schoolsById().values()].map((s) => s.caza).filter(Boolean))].sort(store.compare);
  let made = '';
  editPanel({
    title: t('school.addSchool'), opener, restore, submit: t('school.create2'),
    reopen: (typed) => addSchool({ restore: typed }),
    fields: [
      { key: 'cerd', type: 'text', label: t('labels.cerd'), value: cerd || null, required: true, hint: t('school.createHint') },
      { key: 'name', type: 'text', label: t('labels.name'), required: true },
      { key: 'gov', type: 'select', label: t('labels.gov'), options: GOVERNORATES, required: true },
      { key: 'caza', type: 'text', label: t('labels.caza'), suggest: cazas, required: true },
      { key: 'type', type: 'select', label: t('labels.type'), options: fieldById.get('type').options, value: 'School', required: true },
    ],
    check: ({ cerd: c }) => (!/^(?=.*\d)[A-Za-z0-9]{1,12}$/.test(c) ? { cerd: t('errors.cerd') } : store.school(c) ? { cerd: t('errors.existsSchool') } : null),
    errors: { conflict: ['cerd', t('errors.existsSchool')], exists: ['cerd', t('errors.existsSchool')], cerd: ['cerd'], area: ['caza'] },
    build: ({ cerd: c, ...fact }) => { made = c; return [{ file: 'facts', cerd: c, set: { '': fact }, was: { '': null } }]; },
    saved: (values) => {
      toast(t('school.created', { name: named(values, made) }));
      if (location.hash === '#/school/' + encodeURIComponent(made)) store.refresh();
      location.hash = '#/school/' + encodeURIComponent(made);
    },
  });
}

export function render(el, ctx) {
  const cerd = ctx.param, admin = ctx.canEdit;
  const opened = new Set(); // sections with their empty fields shown
  const history = h('section', { class: 'sec', id: 'sec-history' });
  el.className = 'page school';

  function assignmentCard(r) {
    const a = r.raw;
    const facts = A_FIELDS.filter(([id]) => id !== 'entity' && id !== 'impl' && id !== 'status' && !blank(a[id]) && !(id === 'amount' && Number(a[id]) === 0)); // the sheet writes 0 for an amount nobody recorded
    const who = assignedName(r.a);
    return h('li', { class: 'assign' },
      h('div', { class: 'assign-head' }, h('h3', { dir: 'auto' }, who), h('span', { class: 'quiet' }, [a.impl, r.a.status].filter((x) => x && x !== who).join(', '))),
      h('div', { class: 'assign-rail' }, rail(r.a, r.p), nextLine(r.p), skippedLine(r.p), waitText(r.a, r.p)),
      h('dl', { class: 'kv' }, facts.map(([id, type]) => h('div', { class: type === 'longtext' ? 'wide' : null }, h('dt', null, t('school.a.' + id)),
        h('dd', null, display({ type }, a[id]))))),
      h('details', { class: 'steps-done' }, h('summary', null, t('tracker.stepsDone', { n: r.p.count })),
        h('ul', null, store.STEPS.filter((k) => r.a.track[k]).map((k) => {
          const s = r.a.track[k];
          return h('li', null, stepName(k) + ': ' + (s.na ? t('panel.notNeeded') : s.d ? date(s.d) : t('common.noDate')), s.by ? [', ', arabic(s.by)] : null, s.n ? [', ', arabic(s.n)] : null);
        }))),
      admin ? h('div', { class: 'actions' },
        button(t('tracker.recordStep'), { class: 'primary', 'data-rec': r.key, 'data-focus': 'rec-' + r.key, 'aria-label': t('panel.recordFor', { school: r.school?.name || '', partner: who, cerd }), onclick: (e) => openRecord(r.key, e.currentTarget) }),
        button(t('school.edit'), { 'data-focus': 'edit-' + r.key, 'aria-label': t('school.editOf', { partner: who }), onclick: (e) => editAssignment(r.key, null, e.currentTarget) }),
        button(t('school.remove'), { class: 'danger', 'data-focus': 'del-' + r.key, 'aria-label': t('school.removeOf', { partner: who }), onclick: (e) => removeAssignment(r, e.currentTarget) })) : null);
  }

  function assignmentsBlock(rows) {
    const known = rows.filter((r) => Number(r.raw.amount) > 0);
    return h('section', { class: 'sec', id: 'sec-assignments' },
      h('div', { class: 'sec-head' }, h('h2', { tabindex: '-1' }, t('school.assignments')),
        admin ? button(t('school.add'), { class: 'primary', 'data-focus': 'add-assignment', onclick: (e) => addAssignment(cerd, null, e.currentTarget) }) : null),
      rows.length ? [legend(), h('ul', { class: 'assigns' }, rows.map(assignmentCard))] : h('p', { class: 'quiet' }, t('school.noAssignments')),
      known.length ? h('p', { class: 'quiet' }, t('school.partnerSum', { sum: '$' + number(known.reduce((s, r) => s + Number(r.raw.amount), 0)), n: known.length, total: rows.length })) : null);
  }

  // A list of small records: assessments and works.
  function recordList(f, rows) {
    return h('div', { class: 'wide' }, h('dt', null, f.label), h('dd', null, h('ol', { class: 'recs' }, rows.map((row) => h('li', null,
      f.columns.filter((c) => !blank(row?.[c.id])).map((c) => h('span', null, h('span', { class: 'quiet' }, c.label + ' '),
        c.type === 'link' ? (https(row[c.id]) ? out(row[c.id], t('school.openReport')) : String(row[c.id])) : arabic(shownValue(c, row[c.id])))))))));
  }

  // One button for the school's folder, with the assessment reports beside it.
  function folder(school) {
    const href = folderOf(school);
    const reports = (Array.isArray(school.assess) ? school.assess : []).filter((a) => https(a?.link));
    return h('div', { class: 'docs' },
      href ? out(href, t('school.folder'), 'btn primary') : [h('span', { class: 'quiet' }, t('school.noFolder')),
        admin && !folderBase() ? button(t('school.addLink'), { 'data-focus': 'add-link', onclick: (e) => addLink(cerd, null, e.currentTarget) }) : null],
      reports.map((a, i) => out(a.link, t('school.report', { n: i + 1, who: a.consultant || '' }).trim(), 'btn')));
  }
  // Set by hand, or worked out from the recorded data: the value Priorities and the map use.
  function shelterCell(school) {
    const status = shelterNow(school), hand = !blank(valueOf(fieldById.get('shelterNow'), school));
    return [status || t('common.notRecorded'), status ? h('span', { class: 'quiet' }, ' (' + t(hand ? 'school.byHand' : 'school.fromData') + ')') : null];
  }

  function sectionBlock(id, school) {
    const list = fieldsOf(id).filter((f) => f.id !== 'cerd' && !(f.alias && blank(valueOf(f, school))) && !(f.readonly && blank(valueOf(f, school))));
    const have = list.filter((f) => f.id === 'shelterNow' || !blank(valueOf(f, school)));
    const missing = list.length - have.length, all = opened.has(id);
    const items = (all ? list : have).map((f) => {
      const v = valueOf(f, school);
      if (f.id === 'shelterNow') return h('div', null, h('dt', null, f.label), h('dd', null, shelterCell(school)));
      if (f.type === 'list' && Array.isArray(v) && v.length) return recordList(f, v);
      return h('div', { class: f.type === 'longtext' || (typeof v === 'string' && v.length > 60) ? 'wide' : null }, h('dt', null, f.label),
        h('dd', { class: blank(v) ? 'quiet' : null }, blank(v) ? f.emptyLabel || t('common.notRecorded') : display(f, v)));
    });
    return h('section', { class: 'sec', id: 'sec-' + id },
      h('div', { class: 'sec-head' }, h('h2', { tabindex: '-1' }, sectionTitle(id)),
        admin ? button(t('school.edit'), { 'data-focus': 'sec-' + id, 'aria-label': t('school.editSection', { section: sectionTitle(id) }), onclick: (e) => openSection(cerd, id, null, e.currentTarget) }) : null),
      items.length ? h('dl', { class: 'kv' }, items) : h('p', { class: 'quiet' }, t('school.nothing')),
      missing ? button(all ? t('school.hideEmpty') : t('school.showEmpty', { n: missing }), { class: 'plain', 'aria-expanded': String(all), 'data-focus': 'empty-' + id,
        onclick: () => { all ? opened.delete(id) : opened.add(id); draw(); } }) : null);
  }

  // What the old dashboard recorded and no field holds: shown as it is, so that nothing seems lost.
  let olderOpen = false;
  function older() {
    const record = store.file('records.json')[cerd], lines = [];
    const words = (k) => (/^\d+$/.test(k) ? String(Number(k) + 1) : k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim());
    const walk = (v, path) => {
      if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (!/^(_?by|_?at|updatedAt|uid)$/.test(k)) walk(x, [...path, words(k)]); }
      else if (!blank(v)) lines.push([path.join(', '), typeof v === 'boolean' ? t(v ? 'common.yes' : 'common.no') : String(v)]);
    };
    for (const key of ['tenure', 'facilities', 'infra', 'rooms']) walk(record?.[key], [key[0].toUpperCase() + key.slice(1)]);
    if (!lines.length) return null;
    return h('details', { class: 'sec older', open: olderOpen, ontoggle: (e) => { olderOpen = e.currentTarget.open; } },
      h('summary', { 'data-focus': 'older' }, t('school.older', { n: lines.length })),
      h('ul', null, lines.map(([name, value]) => h('li', null, name + ': ', arabic(value)))));
  }

  // ---- history (administrators)
  const fieldLabel = (c) => {
    if (c.path === '') return t(c.file === 'facts' ? 'school.hCreated' : c.new === null ? 'school.hRemoved' : 'school.hAdded');
    const [a, b] = c.path.split('.');
    if (c.file === 'partners' || c.file === 'cdr') {
      const who = [...store.assignments(), ...store.cdrAssignments()].find((r) => r.cerd === cerd && r.a.id === c.id)?.a.entity;
      const what = a === 'track' ? (b ? stepName(b) : t('tracker.steps')) : t('school.a.' + a);
      return who ? what + ' (\u2068' + who + '\u2069)' : what;
    }
    const own = FIELDS.find((f) => f.file === c.file && pathOf(f) === c.path);
    if (own) return own.label;
    const id = a === 'x' ? b : a;
    return t('labels.' + id) === 'labels.' + id ? c.path : t('labels.' + id);
  };
  const said = (v) => {
    if (v === null || v === undefined || v === '') return t('common.notRecorded');
    if (Array.isArray(v)) return t('school.records', { n: v.length });
    if (v === 'None') return t('today.damage.none');
    if (typeof v !== 'object') return /^\d{4}-\d{2}-\d{2}$/.test(v) ? date(v) : String(v);
    return [v.entity, v.name, v.na ? t('panel.notNeeded') : v.d, v.by, v.n].filter(Boolean).join(', ') || Object.values(v).filter((x) => typeof x !== 'object').join(', ');
  };
  const saidOf = (c, v) => (typeof v === 'boolean' ? t(v ? 'common.yes' : 'common.no') : /(^|\.)own$/.test(c.path) && t('own.' + v) !== 'own.' + v ? t('own.' + v) : said(v));
  async function showHistory(more) {
    more.disabled = true;
    try {
      const res = await api('/history?cerd=' + encodeURIComponent(cerd));
      const list = Array.isArray(res?.history) ? res.history : [];
      fill(history, h('div', { class: 'sec-head' }, h('h2', { tabindex: '-1' }, t('school.history'))),
        list.length ? h('ol', { class: 'history' }, list.map((e) => h('li', null,
          h('p', null, h('b', null, e.at ? new Date(e.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : ''), ' ', h('span', { dir: 'auto' }, e.name || t('school.someone'))),
          e.text ? h('p', { dir: 'auto' }, e.text) : h('ul', null, (e.changes || []).map((c) => h('li', { dir: 'auto' },
            c.path === '' ? fieldLabel(c) + (c.new ? ': ' + said(c.new) : c.old ? ': ' + said(c.old) : '')
              : t('school.hChange', { field: fieldLabel(c), old: '\u2068' + saidOf(c, c.old) + '\u2069', new: '\u2068' + saidOf(c, c.new) + '\u2069' }))))))) : h('p', { class: 'quiet' }, t('school.noHistory')),
        h('p', { class: 'hint' }, t('school.historyMore')));
      history.querySelector('h2').focus();
    } catch (e) { more.disabled = false; toast(e.text || t('errors.server'), true); }
  }
  if (admin) {
    const show = button(t('school.showHistory'), { onclick: () => showHistory(show) });
    fill(history, h('div', { class: 'sec-head' }, h('h2', null, t('school.history'))), show);
  }

  const back = () => h('p', { class: 'back' }, h('a', { href: '#/list' }, t('school.all')));

  function orphan(rows) {
    fill(el, back(), h('h1', null, rows.length ? t('school.orphanTitle') : t('tracker.cerd', { cerd })),
      rows.length ? [h('p', null, t(admin ? 'school.orphanText' : 'school.orphanView', { cerd })),
        admin ? h('div', { class: 'actions' }, button(t('school.create'), { class: 'primary', 'data-focus': 'create', onclick: (e) => addSchool({ cerd, opener: e.currentTarget }) }),
          button(t('school.move'), { 'data-focus': 'move', onclick: (e) => moveAll(cerd, ctx, e.currentTarget) })) : null,
        assignmentsBlock(rows)]
        : empty(t('school.notFound', { cerd }), admin ? button(t('school.addSchool'), { 'data-focus': 'create', onclick: (e) => addSchool({ cerd, opener: e.currentTarget }) }) : null));
  }

  function draw() {
    const school = store.school(cerd), rows = rowsOf(cerd);
    keepFocus(el, () => {
      if (!school) return orphan(rows);
      document.title = (school.name || cerd) + ' · MEHE FMU';
      const record = store.file('records.json')[cerd];
      const glance = [
        [t('fields.damage'), store.damageOf(school) ? [h('i', { class: 'swatch dmg-' + store.damageOf(school).toLowerCase(), 'aria-hidden': 'true' }), t('today.damage.' + store.damageOf(school).toLowerCase())] : t('today.damage.missing')],
        [t('labels.own'), shownValue(fieldById.get('own'), record?.tenure?.own || school.own)],
        [t('labels.status'), school.status],
        [t('labels.shelterNow'), shelterNow(school)],
        [t('labels.students'), blank(school.students) ? null : shownValue({ type: 'int' }, school.students)],
        [t('school.assignedTo'), rows.length ? [...new Set(rows.map((r) => assignedName(r.a)))].join(', ') : t('school.nobody')],
      ];
      const sections = SECTIONS_UI.filter((s) => s.id !== 'phones');
      fill(el,
        back(),
        arabic(school.name || t('tracker.cerd', { cerd }), 'h1'),
        h('p', { class: 'place' }, t('tracker.cerd', { cerd }), [school.town, school.caza, school.gov].filter(Boolean).map((x) => [', ', arabic(x)]), school.type ? ', ' + school.type : null),
        folder(school),
        h('dl', { class: 'glance', 'aria-label': t('school.glance') }, glance.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', { dir: 'auto', class: blank(v) || v === t('common.notRecorded') ? 'quiet' : null }, blank(v) ? t('common.notRecorded') : v)))),
        school.x?.merged_with ? h('p', null, t('labels.merged_with') + ': ', display(fieldById.get('x.merged_with'), school.x.merged_with)) : null,
        h('nav', { class: 'jump', 'aria-label': t('school.jump') }, [{ id: 'assignments' }, ...sections, ...(admin ? [{ id: 'history' }] : [])].map((s) => button(
          s.id === 'assignments' ? t('school.assignments') : s.id === 'history' ? t('school.history') : sectionTitle(s.id), {
            class: 'plain', onclick: () => { const x = el.querySelector('#sec-' + s.id); x.scrollIntoView({ block: 'start' }); x.querySelector('h2').focus({ preventScroll: true }); } }))),
        assignmentsBlock(rows),
        sections.map((s) => sectionBlock(s.id, school)),
        older(),
        admin ? history : null);
    });
  }
  draw();
  return { update: draw };
}
