// One school: a tab for each area the person may see, each edited on its own. Addresses: #/school/<cerd>/<area>.
import * as store from '../store.js';
import { h, fill, button, field, skippedLine, arabic, date, number, empty, toast, keepFocus, assignedName, stepName, named, shownValue, editPanel, openPanel, saveWithUndo, guard } from '../ui.js';
import { openRecord } from './record.js';
import { tag, damageTone, waitTone } from '../look.js';
import { pointOf, stillMap } from '../school-map.js';
import { api } from '../api.js';
import { t, addWords } from '../words.js';
import words from '../words/school.js';
import { FIELDS, GOVERNORATES, fieldById, valueOf, pathOf, targetOf, blank, mirrors, suggestions, shelterNow } from '../fields.js';
import { LINES, PARTS, COUNTS, COUNT_WORDS, ANSWERS, NOT_ASKED, formOf, lineOf, answerOf } from '../survey.js';
import { documentsBlock, mayView, ALL_TYPES } from '../docs.js';

addWords(words);

export const needs = ['facts', 'partners', 'cdr', 'lots', 'records', 'phones', 'settings'];
export const later = ['survey', 'docs'];
export const css = ['school', 'docs'];

const STATUSES = ['Assigned', 'Design', 'Tender', 'Under evaluation', 'Awarded (provisional)', 'Contracted', 'Works in progress', 'Suspended', 'Completed', 'Handed over', 'Cancelled'];
const IMPL = ['Partner / donor', 'CDR', 'MEHE direct'];
// What is stored for an assignment, in the order shown.
const A_FIELDS = [['entity', 'text'], ['impl', 'select'], ['status', 'select'], ['scope', 'text'], ['amount', 'money'], ['date', 'date'], ['fund', 'text'], ['contractor', 'text'],
  ['cat', 'text'], ['level', 'text'], ['batch', 'text'], ['lot', 'text'], ['pkg', 'text'], ['supervisor', 'text'], ['tenderNo', 'text'], ['tenderUrl', 'link'], ['note', 'longtext']];

// Partner and CDR assignments of a school may be changed with "assignments", or with the page they belong to.
const mayAssign = (file) => store.can('assignments', 2) || store.can(file === 'cdr' ? 'lots' : 'tracker', 2);
const implOptions = () => IMPL.filter((i) => mayAssign(i === 'CDR' ? 'cdr' : 'partners'));
// The five groups of CONTRACT 11.1: each is one tab here, with its sections under each other.
const GROUPS = store.GROUPS;
const SECTIONS = GROUPS.flatMap((g) => g.tabs);
const INVENTORY = ['furniture', 'equipment', 'labs'];
// Which tab of the page an address opens, and the section to bring into view.
function placeOf(at) {
  const group = GROUPS.find((g) => g.tabs.some((x) => x.id === at));
  if (group) return { tab: group.id, section: at };
  return { tab: ['documents', 'history'].includes(at) || GROUPS.some((g) => g.id === at) ? at : 'overview' };
}
// Sections that show every field, also the empty ones: they are inventories.
const EVERY = ['buildings', 'rooms', 'wash', 'energy'];
// The kinds of document each section keeps.
const SECTION_DOCS = { buildings: ['contract', 'deed', 'permit'], rooms: ['photo', 'plan', 'drawing', 'map'], damage: ['damage', 'photo'], works: ['boq', 'estimate'], costs: ['boq', 'estimate'], assignments: ['approval', 'letter', 'email'] };
// Buildings, in three parts and the history of the negotiation. A field in no list comes under the first.
const RENT_PARTS = [['building', ['own', 'ownSurvey', 'owner', 'area', 'cap_m', 'cap']], ['rent', ['rent_now', 'rent_start', 'rent_end', 'rent_paid', 'rent']],
  ['negotiation', ['rentStatus', 'rent_ask', 'rent_mof', 'rent_agreed', 'x.negotiation_outcome']], ['negotiationLog', ['rent_log']]];
// Headings inside a section. A field that is in no list comes under the group without a list.
const HEADINGS = {
  rooms: [['rooms', ['floors', 'rm_class', 'rm_lab', 'rm_teachers', 'rm_admin', 'rm_bath', 'rm_bath_acc', 'lab']], ['playgrounds', ['pg_covered', 'pg_open']]],
  energy: [['generator', ['gen', 'gen_kva', 'gen_state', 'gen_by', 'gen_date', 'generator']], ['solar', ['solar', 'solarSurvey', 'solarType', 'solar_kwp', 'solar_kwh', 'solar_state', 'solar_by', 'solar_date']],
    ['water', ['ro', 'ro_lph', 'ro_state', 'ro_by', 'ro_date', 'water_src', 'water_m3', 'drink_points']], ['otherEnergy', null]],
  students: [['current', ['students', 'students_am', 'students_pm', 'students_src']], ['sheet', ['sheet_am', 'sheet_pm']], ['other', null]],
};
// Which tab an older record of the old dashboard belongs to, by its path.
const olderTab = (path) => (/^tenure(\.|$)/.test(path) ? 'buildings' : /^(rooms(\.|$)|facilities\.lab$)/.test(path) ? 'rooms'
  : /^(infra\.gen|facilities\.(solar|kw))/.test(path) ? 'energy' : 'equipment');
const rowsOf = (cerd) => [...store.assignments(), ...store.cdrAssignments()].filter((r) => r.cerd === cerd).map((r) => ({ ...r, p: store.progress(r.a) }));
const nameOf = (cerd) => named(store.school(cerd), cerd);
const sectionTitle = (id) => (INVENTORY.includes(id) && SECTIONS.find((x) => x.id === id)?.title) || t('sections.' + id);
// The phone numbers are shown and edited with the contacts.
const fieldsOf = (section) => FIELDS.filter((f) => f.section === section || (section === 'identity' && f.section === 'phones'));
const https = (v) => (typeof v === 'string' && /^https:\/\/\S+$/i.test(v) ? v : null);
const out = (href, label, cls) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', class: cls }, label, h('span', { class: 'sr' }, ' (' + t('school.newTab') + ')'));

// A telephone link for each number written in the text.
function phones(text) {
  return String(text).split(/\s*[\/,;]\s*|\s+-\s+/).filter(Boolean).map((n, i) => {
    let digits = n.replace(/[^\d+]/g, ''), shown = n;
    // Seven digits beginning with 3 have lost their first zero: shown and dialled with it, stored as before.
    if (/^3\d{6}$/.test(digits)) { digits = '0' + digits; shown = n.replace('3', '03'); }
    return [i ? ', ' : null, digits.length >= 6 ? h('a', { href: 'tel:' + digits, class: 'tel', 'aria-label': t('school.call', { number: shown }) }, shown) : shown];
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
  const list = fieldsOf(section).filter((f) => store.can(f.area, 2)).filter((f) => !f.alias || !blank(valueOf(f, school))).filter((f) => !(f.readonly && blank(valueOf(f, school))) && (f.id === 'students' || !(f.readonly && f.file === 'facts')));
  const said = { section: sectionTitle(section), name: nameOf(cerd) };
  const { parts } = editPanel({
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
  // The total follows morning and afternoon while they are typed.
  const [total, am, pm] = ['students', 'students_am', 'students_pm'].map((key) => parts.find((p) => p.f.key === key)?.input);
  if (!total || !am || !pm) return;
  const add = () => { total.value = store.totalStudents({ students_am: am.value, students_pm: pm.value, students: school.students_stored }) ?? ''; };
  am.addEventListener('input', add);
  pm.addEventListener('input', add);
  add();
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
      options: type === 'select' ? (id === 'impl' ? implOptions() : options(id)) : null,
      value: id === 'impl' ? implOptions()[0] : id === 'status' ? 'Assigned' : null,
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
// Stored exactly as typed: the same save sent again. The server decides whether it is.
const sameSchool = (s, typed) => Object.entries(typed).every(([k, v]) => s[k] === v);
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
    check: ({ cerd: c, ...fact }) => (!/^(?=.*\d)[A-Za-z0-9]{1,12}$/.test(c) ? { cerd: t('errors.cerd') } : store.school(c) && !sameSchool(store.school(c), fact) ? { cerd: t('errors.existsSchool') } : null),
    errors: { conflict: ['cerd', t('errors.existsSchool')], exists: ['cerd', t('errors.existsSchool')], cerd: ['cerd'], area: ['caza'] },
    build: ({ cerd: c, ...fact }) => { made = c; return [{ file: 'facts', cerd: c, set: { '': fact }, was: { '': null } }]; },
    saved: (values) => {
      toast(t('school.created', { name: named(values, made) }));
      if (location.hash === '#/school/' + encodeURIComponent(made)) store.refresh();
      location.hash = '#/school/' + encodeURIComponent(made);
    },
  });
}

// ---- one assignment on screen: nine segments, and in words what is done, next, missing and not needed.
const stateOf = (a, p, k, i) => (a.track?.[k] ? (a.track[k].na ? 'na' : 'd') : p.skipped.includes(k) ? 'miss' : i === p.next ? 'n' : 'todo');
const STATE_WORD = { d: 'done', na: 'notNeeded', miss: 'missing', n: 'next', todo: 'todo' };
const stateWord = (s) => t('legend.' + STATE_WORD[s]);
const segments = (a, p) => h('span', { class: 's-segs', role: 'img', 'aria-label': t('tracker.stepsDone', { n: p.count }) },
  store.STEPS.map((k, i) => { const s = stateOf(a, p, k, i); return h('i', { class: s, title: `${i + 1}. ${stepName(k)}: ${stateWord(s)}` }); }));
const segKey = () => h('p', { class: 's-key' }, ['d', 'n', 'todo', 'miss', 'na'].map((s) => h('span', null, h('span', { class: 's-segs', 'aria-hidden': 'true' }, h('i', { class: s })), stateWord(s))));
const statusTone = (v) => (v === 'Completed' || v === 'Handed over' ? 'green' : v === 'Suspended' || v === 'Cancelled' ? 'amber' : v ? 'blue' : '');
function daysTag(p) {
  if (p.closed) return null;
  if (!p.step) return tag(t('steps.done'), 'green');
  if (p.wait === null) return tag(t('today.noDateWait'), '');
  const late = p.wait > store.LATE_DAYS;
  return tag(late ? t('wait.late', { n: p.wait }) : p.wait ? t('wait.days', { n: p.wait }) : t('wait.today'), waitTone(p.wait, store.LATE_DAYS));
}
function progressPart(r) {
  const a = r.a, p = r.p, notNeeded = store.STEPS.filter((k) => a.track?.[k]?.na);
  const last = p.lastStep ? ' ' + t('school.lastStep', { step: stepName(p.lastStep), date: date(p.since) }) : '';
  return [
    segments(a, p),
    h('p', { class: 's-next' }, p.step ? t('today.nextStep', { step: stepName(p.step) }) : t('tracker.allDone')),
    h('p', { class: 's-count quiet' }, t('school.stepsOf', { n: p.count, all: store.STEPS.length }) + last),
    skippedLine(p),
    notNeeded.length ? h('p', { class: 's-count quiet' }, t('school.notNeededSteps', { steps: notNeeded.map(stepName).join('; ') })) : null,
  ];
}

export function render(el, ctx) {
  const cerd = ctx.param, admin = ctx.admin;
  let map = null; // the small map, made once and kept while this school is open
  ctx.onLeave(() => map?.stop());
  let { tab, section: wanted } = placeOf(ctx.tab);
  const opened = new Set(); // sections with their empty fields shown
  const folded = new Map(); // parts of the survey lists that were opened or closed
  const past = h('section', { class: 'sec panel', id: 'sec-history' });
  el.className = 'page school';
  const seen = (id) => (id === 'identity' ? store.can('identity') || store.can('phones') : store.can(SECTIONS.find((x) => x.id === id)?.area || id));
  const sectionsOf = (id) => (GROUPS.find((g) => g.id === id)?.tabs || []).map((x) => x.id).filter(seen);
  const visible = (id) => (id === 'overview' || (id === 'history' ? admin : id === 'documents' ? ALL_TYPES.some(mayView) : sectionsOf(id).length > 0));
  const hrefOf = (id) => '#/school/' + encodeURIComponent(cerd) + (id === 'overview' ? '' : '/' + id);
  const titleOf = (id) => GROUPS.find((g) => g.id === id)?.title || t('school.tabs.' + id);
  const documents = (id) => (SECTION_DOCS[id] && store.school(cerd) ? documentsBlock(cerd, { types: SECTION_DOCS[id], ctx, key: id, onChange: () => draw() }) : null);

  function assignmentCard(r) {
    const a = r.raw;
    const facts = A_FIELDS.filter(([id]) => id !== 'entity' && id !== 'impl' && id !== 'status' && !blank(a[id]) && !(id === 'amount' && Number(a[id]) === 0)); // the sheet writes 0 for an amount nobody recorded
    const who = assignedName(r.a);
    return h('li', { class: 'assign' },
      h('div', { class: 'assign-head' }, h('h3', { dir: 'auto' }, who), a.impl && a.impl !== who ? h('span', { class: 'quiet' }, a.impl) : null,
        r.a.status ? tag(r.a.status, statusTone(r.a.status)) : null, h('span', { class: 's-days' }, daysTag(r.p))),
      h('div', { class: 'assign-rail' }, progressPart(r)),
      h('dl', { class: 'kv' }, facts.map(([id, type]) => h('div', { class: type === 'longtext' ? 'wide' : null }, h('dt', null, t('school.a.' + id)),
        h('dd', null, display({ type }, a[id]))))),
      h('details', { class: 'steps-done' }, h('summary', null, t('tracker.stepsDone', { n: r.p.count })),
        h('ul', null, store.STEPS.filter((k) => r.a.track[k]).map((k) => {
          const s = r.a.track[k];
          return h('li', null, stepName(k) + ': ' + (s.na ? t('panel.notNeeded') : s.d ? date(s.d) : t('common.noDate')), s.by ? [', ', arabic(s.by)] : null, s.n ? [', ', arabic(s.n)] : null);
        }))),
      mayAssign(r.file) ? h('div', { class: 'actions' },
        button(t('tracker.recordStep'), { class: 'primary', 'data-rec': r.key, 'data-focus': 'rec-' + r.key, 'aria-label': t('panel.recordFor', { school: r.school?.name || '', partner: who, cerd }), onclick: (e) => openRecord(r.key, e.currentTarget) }),
        button(t('school.edit'), { 'data-focus': 'edit-' + r.key, 'aria-label': t('school.editOf', { partner: who }), onclick: (e) => editAssignment(r.key, null, e.currentTarget) }),
        button(t('school.remove'), { class: 'danger', 'data-focus': 'del-' + r.key, 'aria-label': t('school.removeOf', { partner: who }), onclick: (e) => removeAssignment(r, e.currentTarget) })) : null);
  }

  function assignmentsBlock(rows) {
    const known = rows.filter((r) => Number(r.raw.amount) > 0);
    return h('section', { class: 'sec panel', id: 'sec-assignments' },
      h('div', { class: 'sec-head' }, h('h2', { tabindex: '-1', id: 'h-assignments' }, t('school.assignments')),
        implOptions().length ? button(t('school.add'), { class: 'primary', 'data-focus': 'add-assignment', onclick: (e) => addAssignment(cerd, null, e.currentTarget) }) : null),
      rows.length ? [segKey(), h('ul', { class: 'assigns' }, rows.map(assignmentCard))] : h('p', { class: 'quiet' }, t('school.noAssignments')),
      known.length ? h('p', { class: 'quiet' }, t('school.partnerSum', { sum: '$' + number(known.reduce((s, r) => s + Number(r.raw.amount), 0)), n: known.length, total: rows.length })) : null,
      documents('assignments'));
  }

  // On the Overview: one block per assignment.
  function assignmentsShort(rows) {
    if (!['assignments', 'today', 'tracker'].some((a) => store.can(a))) return null;
    const all = store.can('assignments') ? h('a', { href: hrefOf('assignments') }, t('school.allAssignments')) : null;
    if (!rows.length) return h('section', { class: 'panel s-job' }, h('h2', null, t('school.overviewAssignments')), h('p', { class: 'quiet' }, t('school.noAssignments')), all ? h('p', null, all) : null);
    return [rows.map((r) => h('section', { class: 'panel s-job' },
      h('div', { class: 'assign-head' }, h('h2', { dir: 'auto' }, assignedName(r.a)), r.a.status ? tag(r.a.status, statusTone(r.a.status)) : null, h('span', { class: 's-days' }, daysTag(r.p))),
      progressPart(r))),
      h('div', { class: 's-under' }, segKey(), all)];
  }

  // A list of small records: assessments and works.
  function recordList(f, rows) {
    return h('div', { class: 'wide' }, h('dt', null, f.label), h('dd', null, h('ol', { class: 'recs' }, rows.map((row) => h('li', null,
      f.columns.filter((c) => !blank(row?.[c.id])).map((c) => h('span', null, h('span', { class: 'quiet' }, c.label + ' '),
        c.type === 'link' ? (https(row[c.id]) ? out(row[c.id], t('school.openReport')) : String(row[c.id])) : arabic(shownValue(c, row[c.id])))))))));
  }

  // The school's folder, and a step to record when an assignment has a next one.
  function headButtons(school, rows) {
    const href = folderOf(school);
    const open = rows.filter((r) => r.p.waiting && mayAssign(r.file));
    const record = (e) => {
      const from = e.currentTarget;
      if (open.length === 1) return openRecord(open[0].key, from);
      const list = h('div', { class: 's-choose' });
      const dialog = h('dialog', { class: 'panel', 'aria-labelledby': 'choose-title' }, h('h2', { id: 'choose-title' }, t('school.chooseStep')), list,
        h('div', { class: 'actions' }, button(t('common.cancel'), { onclick: () => dialog.close() })));
      fill(list, open.map((r) => button(assignedName(r.a) + ': ' + stepName(r.p.step), { onclick: () => { dialog.close(); openRecord(r.key, from); } })));
      dialog.addEventListener('close', () => { dialog.remove(); if (!document.querySelector('dialog[open]')) from.focus(); });
      openPanel(dialog);
    };
    return h('div', { class: 's-actions' },
      href ? out(href, t('school.folder'), 'btn') : [h('span', { class: 'quiet' }, t('school.noFolder')),
        store.can('identity', 2) && !folderBase() ? button(t('school.addLink'), { 'data-focus': 'add-link', onclick: (e) => addLink(cerd, null, e.currentTarget) }) : null],
      open.length ? button(t('school.recordStep'), { class: 'primary', 'data-rec': open[0].key, 'data-focus': 'rec-head', onclick: record }) : null);
  }
  function reports(school) {
    const list = (store.can('damage') && Array.isArray(school.assess) ? school.assess : []).filter((a) => https(a?.link));
    return list.length ? h('div', { class: 's-actions' }, list.map((a, i) => out(a.link, t('school.report', { n: i + 1, who: a.consultant || '' }).trim(), 'btn'))) : null;
  }

  // Set by hand, or worked out from the recorded data: the value Priorities and the map use.
  function shelterCell(school) {
    const status = shelterNow(school), hand = !blank(valueOf(fieldById.get('shelterNow'), school));
    return [status || t('common.notRecorded'), status ? h('span', { class: 'quiet' }, ' (' + t(hand ? 'school.byHand' : 'school.fromData') + ')') : null];
  }
  function item(f, school) {
    const v = valueOf(f, school);
    if (f.id === 'shelterNow') return h('div', null, h('dt', null, f.label), h('dd', null, shelterCell(school)));
    if (f.type === 'list' && Array.isArray(v) && v.length) return recordList(f, v);
    const unit = f.unit && f.type !== 'money' && f.unit !== '\u00b0' && typeof v === 'number' ? ' ' + f.unit : null;
    return h('div', { class: f.type === 'longtext' || (typeof v === 'string' && v.length > 60) ? 'wide' : null }, h('dt', null, f.label),
      h('dd', { class: blank(v) ? 'quiet' : null }, blank(v) ? f.emptyLabel || t('common.notRecorded') : [display(f, v), unit]));
  }

  // ---- what the school reported in the survey: shown, never edited
  const quiet = (text) => h('span', { class: 'quiet' }, text);
  const monthOf = (form) => new Date(form.d + 'T00:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const reported = (form) => h('p', { class: 'hint' }, t('school.survey.sentence', { month: monthOf(form) }));
  // In use, not in use, needed: one small table for each part.
  function counts(id) {
    return Object.keys(PARTS).map((part) => {
      const lines = LINES.filter((l) => l.tab === id && l.part === part);
      if (!lines.length) return null;
      const table = h('table', { class: 'counts' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, t('school.survey.item')), COUNTS.map((c) => h('th', { scope: 'col' }, COUNT_WORDS[c])))),
        h('tbody', null, lines.map((l) => {
          const v = lineOf(cerd, l);
          return h('tr', null, h('th', { scope: 'row' }, l.label), v === NOT_ASKED ? h('td', { colspan: 3 }, quiet(t('school.survey.notAsked')))
            : COUNTS.map((c) => h('td', null, typeof v?.[c] === 'number' ? number(v[c]) : quiet(t('common.notRecorded')))));
        })));
      const main = part === 'main' || part === 'devices';
      if (main) return [h('h3', { class: 'group-head' }, PARTS[part]), table];
      return h('details', { class: 'part', open: folded.get(part), ontoggle: (e) => folded.set(part, e.currentTarget.open) }, h('summary', { 'data-focus': 'part-' + part }, PARTS[part]), table);
    });
  }
  function answers(id) {
    // Where the form did not ask, the second solar system is not listed line by line.
    const list = ANSWERS.filter((a) => a.tab === id && store.can(a.area)).map((a) => [a, answerOf(cerd, a)]);
    const have = list.filter(([a, v]) => v !== null && !(v === NOT_ASKED && a.id.startsWith('sol2_')));
    const none = list.filter(([, v]) => v === null).length;
    return [have.length ? h('dl', { class: 'kv' }, have.map(([a, v]) => h('div', { class: a.type === 'longtext' ? 'wide' : null }, h('dt', null, a.label),
      h('dd', null, v === NOT_ASKED ? quiet(t('school.survey.notAsked')) : arabic(a.plain ? String(v) : shownValue(a, v)))))) : null,
      none ? h('p', { class: 'quiet' }, t('school.survey.unanswered', { n: none })) : null];
  }
  function survey(id) {
    const inventory = INVENTORY.includes(id), asked = ANSWERS.some((a) => a.tab === id && store.can(a.area));
    if (!inventory && !asked) return null;
    const form = formOf(cerd);
    const body = !form ? h('p', { class: 'quiet' }, t('school.survey.noForm')) : [reported(form), inventory ? counts(id) : null, answers(id)];
    return inventory ? body : [h('h3', { class: 'group-head' }, t('school.survey.head')), body];
  }

  function rentParts(shown, school) {
    const listed = new Set(RENT_PARTS.flatMap(([, ids]) => ids));
    return h('div', { class: 'three' }, RENT_PARTS.map(([name, ids]) => {
      const some = [...ids.map((k) => shown.find((f) => f.id === k)).filter(Boolean), ...(name === 'building' ? shown.filter((f) => !listed.has(f.id)) : [])];
      return some.length ? h('div', { class: name === 'negotiationLog' ? 'log' : null }, h('h3', { class: 'group-head' }, t('school.groups.' + name)),
        h('dl', { class: 'rows' }, some.map((f) => item(f.id === 'rent_agreed' ? { ...f, emptyLabel: t('school.notAgreed') } : f, school)))) : null;
    }));
  }

  function sectionBlock(id, school) {
    const mine = fieldsOf(id).filter((f) => store.can(f.area) && f.id !== 'cerd');
    const list = mine.filter((f) => !((f.alias || f.readonly) && blank(valueOf(f, school))));
    const have = list.filter((f) => f.id === 'shelterNow' || !blank(valueOf(f, school)));
    const every = EVERY.includes(id), all = every || opened.has(id), shown = all ? list : have;
    const missing = every ? 0 : list.length - have.length;
    const groups = HEADINGS[id];
    let body;
    if (!shown.length) body = INVENTORY.includes(id) && !mine.length ? null : h('p', { class: 'quiet' }, t('school.nothing'));
    else if (id === 'buildings') body = rentParts(shown, school);
    else if (!groups) body = h('dl', { class: 'kv' }, shown.map((f) => item(f, school)));
    else {
      const listed = new Set(groups.flatMap(([, ids]) => ids || []));
      body = groups.map(([name, ids]) => {
        const some = ids ? ids.map((k) => shown.find((f) => f.id === k)).filter(Boolean) : shown.filter((f) => !listed.has(f.id));
        return some.length ? [h('h3', { class: 'group-head' }, t('school.groups.' + name)), h('dl', { class: 'kv' }, some.map((f) => item(f, school)))] : null;
      });
    }
    return h('section', { class: 'sec panel', id: 'sec-' + id },
      h('div', { class: 'sec-head' }, h('h2', { tabindex: '-1', id: 'h-' + id }, sectionTitle(id)),
        mine.some((f) => !f.readonly && store.can(f.area, 2)) ? button(t('school.edit'), { 'data-focus': 'sec-' + id, 'aria-label': t('school.editSection', { section: sectionTitle(id) }), onclick: (e) => openSection(cerd, id, null, e.currentTarget) }) : null),
      body,
      missing ? button(all ? t('school.hideEmpty') : t('school.showEmpty', { n: missing }), { class: 'plain', 'aria-expanded': String(all), 'data-focus': 'empty-' + id,
        onclick: () => { all ? opened.delete(id) : opened.add(id); draw(); } }) : null,
      survey(id),
      // Works and costs keep the same files: listed once.
      id === 'costs' && seen('works') ? null : documents(id));
  }

  // What the old dashboard recorded and no field holds: shown as it is, so that nothing seems lost.
  const olderOpen = new Set();
  function older(id) {
    if (!['buildings', 'rooms', 'energy', 'equipment'].includes(id)) return null;
    const record = store.file('records.json')[cerd], lines = [];
    const words = (k) => (/^\d+$/.test(k) ? String(Number(k) + 1) : k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim());
    const walk = (v, path, keys) => {
      if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (!/^(_?by|_?at|updatedAt|uid)$/.test(k)) walk(x, [...path, words(k)], [...keys, k]); }
      else if (!blank(v) && olderTab(keys.join('.')) === id) lines.push([path.join(', '), typeof v === 'boolean' ? t(v ? 'common.yes' : 'common.no') : String(v)]);
    };
    for (const key of ['tenure', 'facilities', 'infra', 'rooms']) walk(record?.[key], [key[0].toUpperCase() + key.slice(1)], [key]);
    if (!lines.length) return null;
    return h('details', { class: 'sec panel older', open: olderOpen.has(id), ontoggle: (e) => { e.currentTarget.open ? olderOpen.add(id) : olderOpen.delete(id); } },
      h('summary', { 'data-focus': 'older-' + id }, t('school.older', { n: lines.length })),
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
      fill(past, h('div', { class: 'sec-head' }, h('h2', { tabindex: '-1' }, t('school.history'))),
        list.length ? h('ol', { class: 'history' }, list.map((e) => h('li', null,
          h('p', null, h('b', null, e.at ? new Date(e.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : ''), ' ', h('span', { dir: 'auto' }, e.name || t('school.someone'))),
          e.text ? h('p', { dir: 'auto' }, e.text) : h('ul', null, (e.changes || []).map((c) => h('li', { dir: 'auto' },
            c.path === '' ? fieldLabel(c) + (c.new ? ': ' + said(c.new) : c.old ? ': ' + said(c.old) : '')
              : t('school.hChange', { field: fieldLabel(c), old: '\u2068' + saidOf(c, c.old) + '\u2069', new: '\u2068' + saidOf(c, c.new) + '\u2069' }))))))) : h('p', { class: 'quiet' }, t('school.noHistory')),
        h('p', { class: 'hint' }, t('school.historyMore')));
      past.querySelector('h2').focus();
    } catch (e) { more.disabled = false; toast(e.text || t('errors.server'), true); }
  }
  if (admin) {
    const show = button(t('school.showHistory'), { onclick: () => showHistory(show) });
    fill(past, h('div', { class: 'sec-head' }, h('h2', null, t('school.history'))), show);
  }

  const back = () => h('p', { class: 'back' }, h('a', { href: '#/list' }, t('school.all')));

  function orphan(rows) {
    const move = mayAssign('partners') && mayAssign('cdr');
    const seen = ['assignments', 'today', 'tracker'].some((a) => store.can(a)) ? rows : [];
    fill(el, back(), h('h1', null, seen.length ? t('school.orphanTitle') : t('tracker.cerd', { cerd })),
      seen.length ? [h('p', null, t(admin ? 'school.orphanText' : 'school.orphanView', { cerd })),
        h('div', { class: 'actions' }, admin ? button(t('school.create'), { class: 'primary', 'data-focus': 'create', onclick: (e) => addSchool({ cerd, opener: e.currentTarget }) }) : null,
          move ? button(t('school.move'), { 'data-focus': 'move', onclick: (e) => moveAll(cerd, ctx, e.currentTarget) }) : null),
        assignmentsBlock(seen)]
        : empty(t('school.notFound', { cerd }), admin ? button(t('school.addSchool'), { 'data-focus': 'create', onclick: (e) => addSchool({ cerd, opener: e.currentTarget }) }) : null));
  }

  // The facts at the top of the Overview, each only with its right.
  function facts(school) {
    const none = () => h('span', { class: 'quiet' }, t('common.notRecorded'));
    const record = store.file('records.json')[cerd];
    const cell = (name, value, note) => h('div', null, h('dt', null, t('school.f.' + name)), h('dd', { dir: 'auto' }, value), note ? h('dd', { class: 's-note' }, note) : null);
    const list = [];
    if (store.can('damage')) {
      const d = store.damageOf(school);
      list.push(cell('damage', d ? tag(t('today.damage.' + d.toLowerCase()), damageTone(d)) : tag(t('today.damage.missing'), '')));
    }
    if (store.can('buildings')) {
      const own = record?.tenure?.own || school.own;
      list.push(cell('building', blank(own) ? none() : shownValue(fieldById.get('own'), own)));
    }
    if (store.can('shelter')) {
      const status = shelterNow(school), hand = !blank(valueOf(fieldById.get('shelterNow'), school));
      list.push(cell('shelter', status ? tag(status, /vacated|^no/i.test(status) ? 'green' : 'amber') : none(), status ? t(hand ? 'school.byHand' : 'school.fromData') : null));
    }
    if (store.can('students')) list.push(cell('students', blank(school.students) ? none() : shownValue({ type: 'int' }, school.students)));
    if (store.can('rooms')) {
      const form = formOf(cerd), [used, unused] = ['cls_used', 'cls_unused'].map((id) => answerOf(cerd, ANSWERS.find((a) => a.id === id)));
      const value = typeof used !== 'number' ? (used === NOT_ASKED ? h('span', { class: 'quiet' }, t('school.survey.notAsked')) : none())
        : typeof unused === 'number' ? t('school.ofRooms', { n: number(used), all: number(used + unused) }) : number(used);
      list.push(cell('rooms', value, form ? t('school.survey.sentence', { month: monthOf(form) }) : t('school.survey.noForm')));
    }
    if (store.can('costs')) {
      const updated = record?.costOverride, cost = Number(updated || school.c_total);
      list.push(cell('cost', cost > 0 ? '$' + number(cost) : none(), cost > 0 && updated ? t('school.updatedCost') : null));
    }
    return list.length ? h('dl', { class: 'panel s-facts', 'aria-label': t('school.glance') }, list) : null;
  }

  // The map (with coordinates and the right), the principal, and the way to the map page.
  function side(school) {
    const at = store.can('map') ? pointOf(school) : null;
    const who = store.can('identity'), tel = store.can('phones');
    const number_ = tel ? valueOf(fieldById.get('director_tel'), school) : null;
    const spot = at ? at.lat + ',' + at.lng : '';
    if (map && map.spot !== spot) { map.stop(); map = null; }
    if (at && !map) map = { ...stillMap(at), spot };
    if (!at && !who && !tel) return null;
    return h('aside', { class: 'panel s-side', 'aria-label': t('school.sideLabel') },
      at ? map.node : null,
      h('div', { class: 's-who' },
        who || tel ? h('h2', null, t('school.principal')) : null,
        who ? h('p', null, blank(school.director) ? h('span', { class: 'quiet' }, t('common.notRecorded')) : arabic(school.director)) : null,
        tel ? h('p', null, blank(number_) ? h('span', { class: 'quiet' }, t('school.noPhone')) : h('span', { dir: 'ltr' }, phones(number_))) : null,
        at ? h('p', null, h('a', { href: '#/map/' + encodeURIComponent(school.cerd) }, t('school.openMap'))) : null));
  }

  function summary(school, rows) {
    const aside = side(school);
    return h('div', { class: 's-top' + (aside ? '' : ' one') }, h('div', { class: 's-main' }, facts(school), assignmentsShort(rows)), aside);
  }

  function overview(school) {
    return [
      h('p', { class: 'quiet s-hint' }, t('school.choosePart')),
      school.x?.merged_with ? h('p', null, t('labels.merged_with') + ': ', display(fieldById.get('x.merged_with'), school.x.merged_with)) : null,
      reports(school),
    ];
  }

  // Arrow keys, Home and End move along the tabs; Enter or Space opens the one that has the focus.
  function tabKeys(e) {
    const all = [...e.currentTarget.parentNode.children], at = all.indexOf(e.currentTarget);
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
    if (e.key === ' ') { e.preventDefault(); e.currentTarget.click(); }
    if (to === undefined) return;
    e.preventDefault();
    all[(to + all.length) % all.length].focus();
  }
  function tabList() {
    const shown = ['overview', ...GROUPS.map((g) => g.id), 'documents', 'history'].filter(visible);
    return h('div', { class: 'stabs', role: 'tablist', 'aria-label': t('school.tabsLabel') }, shown.map((id) => h('a', {
      role: 'tab', id: 'tab-' + id, href: hrefOf(sectionsOf(id)[0] || id), 'aria-selected': String(id === tab), 'aria-controls': 'school-panel',
      tabindex: id === tab || (!shown.includes(tab) && id === 'overview') ? '0' : '-1', 'data-focus': 'tab-' + id, onkeydown: tabKeys,
    }, titleOf(id))));
  }
  // On a phone the tabs are one row that scrolls: the open one is brought into view.
  function showTab() {
    const row = el.querySelector('.stabs'), on = row?.querySelector('[aria-selected=true]');
    if (on) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
  }

  // The section named in the address: into view, with the focus on its heading.
  function showSection() {
    const head = wanted && el.querySelector('#h-' + wanted);
    if (!head) return;
    head.focus({ preventScroll: true });
    const top = head.getBoundingClientRect().top;
    if (top < 0 || top > innerHeight / 2) head.closest('.sec').scrollIntoView({ block: 'start' });
  }

  function panel(school, rows) {
    if (!visible(tab) || (wanted && wanted !== tab && !seen(wanted))) return empty(t('states.noPermission'));
    if (tab === 'overview') return overview(school);
    if (tab === 'documents') return h('section', { class: 'sec panel all-docs' }, h('h2', { class: 'sr' }, titleOf(tab)), documentsBlock(cerd, { ctx, filter: true, onChange: () => draw() }));
    if (tab === 'history') return past;
    return sectionsOf(tab).map((id) => (id === 'assignments' ? assignmentsBlock(rows) : [sectionBlock(id, school), older(id)]));
  }

  function draw() {
    const school = store.school(cerd), rows = rowsOf(cerd);
    keepFocus(el, () => {
      if (!school) return orphan(rows);
      document.title = (school.name || cerd) + (tab === 'overview' ? '' : ', ' + titleOf(tab)) + ' · MEHE FMU';
      const over = tab === 'overview';
      const body = h('div', { id: 'school-panel', role: 'tabpanel', 'aria-labelledby': visible(tab) ? 'tab-' + tab : null, class: over ? 'plain-tab' : 's-sections' }, panel(school, rows));
      fill(el,
        back(),
        h('div', { class: 's-head' },
          h('div', null, arabic(school.name || t('tracker.cerd', { cerd }), 'h1'),
            h('p', { class: 'place' }, t('tracker.cerd', { cerd }), [school.town, school.caza, school.gov].filter(Boolean).map((x) => [', ', arabic(x)]), school.type ? ', ' + school.type : null),
            school.status ? h('p', { class: 'place' }, t('labels.status') + ': ', arabic(school.status)) : null),
          headButtons(school, rows)),
        over ? summary(school, rows) : null,
        h('div', { class: 'panel s-box' }, tabList(), over ? body : null),
        over ? null : body);
    });
    showTab();
  }
  draw();
  showSection();
  return {
    update: draw,
    // Another tab of this school (core.js calls this instead of drawing the page again).
    go(next) {
      // Chosen on the tabs themselves: the focus stays there.
      const onTabs = document.activeElement?.getAttribute('role') === 'tab' && el.contains(document.activeElement);
      ({ tab, section: wanted } = placeOf(next));
      draw();
      if (!onTabs) showSection();
      else if (el.querySelector('.s-box')?.getBoundingClientRect().top < 0) el.querySelector('.s-box').scrollIntoView({ block: 'start' });
      // A link inside the tab that was left is gone: the focus goes to the tab that is now open.
      if (!el.contains(document.activeElement)) el.querySelector('[role=tab][aria-selected=true]')?.focus({ preventScroll: true });
    },
  };
}
