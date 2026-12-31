// School documents (CONTRACT 11.4): the list of a school's files and the upload window. The files are on the
// ministry's documents site; docs.json says which there are. Uses css/docs.css.
import * as store from './store.js';
import { api, request, ApiError } from './api.js';
import { h, fill, button, field, select, arabic, date as day, number, toast, openPanel, drafts, keepFocus, saveWithUndo } from './ui.js';
import { t, addWords } from './words.js';
import words from './words/docs.js';

addWords(words);

// name: the words in the file's name, as the server writes them. areas: any of them gives the right.
const type = (name, areas, folder) => ({ name, areas: areas.split(' '), folder });
export const TYPES = {
  contract: type('Rent contract', 'buildings', '6 Ownership and rent/Contracts'),
  deed: type('Ownership deed', 'buildings', '6 Ownership and rent/Property certificates'),
  permit: type('Permit', 'buildings', '6 Ownership and rent/Permits'),
  damage: type('Damage report', 'damage', '2 Damage reports'),
  photo: type('Photo', 'damage rooms', '1 Photos'),
  boq: type('BoQ', 'works costs', '3 BoQs and estimates'),
  estimate: type('Cost estimate', 'works costs', '3 BoQs and estimates'),
  plan: type('Floor plan', 'rooms', '4 Drawings and maps'),
  drawing: type('Drawing', 'rooms', '4 Drawings and maps'),
  map: type('Map', 'rooms', '4 Drawings and maps'),
  approval: type('Approval', 'assignments', '5 Approvals and letters'),
  letter: type('Letter', 'assignments', '5 Approvals and letters'),
  email: type('Assignment email', 'assignments', '5 Approvals and letters'),
  other: type('Other document', 'identity', '0 To sort'),
};
export const ALL_TYPES = Object.keys(TYPES);
const EXTENSIONS = 'pdf doc docx xls xlsx jpg jpeg png heic dwg dxf msg eml'.split(' ');
const MOST = 25 * 1024 * 1024;
const LAST_DAY = '2099-12-31';
// A date box lets a year of five digits, or half a date, be typed.
const unreal = (el) => !!el.validity?.badInput || (!!el.value && !/^(19|20)\d\d-\d\d-\d\d$/.test(el.value));

export const mayView = (id) => !!TYPES[id] && TYPES[id].areas.some((a) => store.can(a));
export const mayAdd = (id) => !!TYPES[id] && TYPES[id].areas.some((a) => store.can(a, 2));
const words1 = (id) => t('docs.types.' + id);
const iso = (name) => '\u2068' + name + '\u2069'; // a name in Arabic stays readable inside an English sentence
const https = (v) => (typeof v === 'string' && /^https:\/\/\S+$/i.test(v) ? v : null);

// The test page only, with ?docs=on: a pretend documents site that keeps the files in memory.
const fake = () => !!window.FMU_FETCH && /[?&]docs=on\b/.test(location.search);
const pretend = new Map(); // cerd -> entries

export const docsOf = (cerd) => [...(store.file('docs.json')[cerd] || []), ...(fake() ? pretend.get(cerd) || [] : [])].filter((d) => d && mayView(d.type));

// Whether the documents site is connected: null, or { url }, as the signed-in answer says.
const connected = () => (fake() ? { url: 'https://documents.example.test/Schools' } : store.documents());

// The list is read again after a change.
async function reload() {
  try { await store.load(['docs']); await store.refresh(); } catch { /* the next check brings it */ }
}

const folderOf = (id, name, when) => TYPES[id].folder + (id === 'photo' ? '/' + (when || '…') : ['plan', 'drawing', 'map'].includes(id) && name ? (/\.(dwg|dxf)$/i.test(name) ? '/CAD' : '/PDF') : '');
const extension = (name) => (/\.([a-z0-9]+)$/i.exec(name || '')?.[1] || '').toLowerCase();
const sizeText = (n) => (n < 1024 * 1024 ? t('docs.sizeSmall', { n: number(Math.max(1, Math.round(n / 1024))) }) : t('docs.size', { n: number(Math.round(n / 104857.6) / 10) }));
function errorText(e) {
  const code = e.status === 413 ? 'size' : e.code;
  const key = 'docs.errors.' + code;
  return t(key) === key ? t('docs.errors.server') : t(key);
}

async function download(cerd, d, btn) {
  if (btn.disabled) return;
  btn.disabled = true;
  toast(t('docs.downloading', { name: iso(d.name) }));
  try {
    const data = fake() && pretend.get(cerd)?.includes(d) ? new Blob(['Example file']) : (await request('/docs/file/' + encodeURIComponent(cerd) + '/' + encodeURIComponent(d.id), { blob: true })).data;
    const url = URL.createObjectURL(data);
    const a = h('a', { href: url, download: d.name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) { toast(errorText(e), true); }
  btn.disabled = false;
}

// ---- the list
const filters = new Map(); // cerd -> the type chosen in the list of all documents
// types: what this block is about. filter: the list of all documents, with a choice by type.
export function documentsBlock(cerd, { types = ALL_TYPES, ctx, onChange, filter, key = filter ? 'all' : types[0] } = {}) {
  const box = h('div', { class: 'docblock' });
  const seen = types.filter(mayView);
  if (!seen.length) return box;
  const mine = seen.filter(mayAdd);
  const head = (...actions) => h('div', { class: 'doc-head' }, h('h3', { tabindex: '-1', id: 'docs-' + key }, t('docs.title')), h('div', { class: 'actions' }, actions));
  const draw = () => keepFocus(box, () => {
    const where = connected();
    if (where === null) return fill(box, head(), h('p', { class: 'quiet' }, t('docs.notConnected')));
    const chosen = filter && seen.includes(filters.get(cerd)) ? filters.get(cerd) : '';
    const list = docsOf(cerd).filter((d) => seen.includes(d.type) && (!chosen || d.type === chosen))
      .sort((a, b) => seen.indexOf(a.type) - seen.indexOf(b.type) || String(b.date || '').localeCompare(String(a.date || '')));
    // In a section every type has its line, also without a file. The list of all documents shows only files.
    const rows = filter ? list : seen.flatMap((id) => { const some = list.filter((d) => d.type === id); return some.length ? some : [{ type: id, missing: true }]; });
    const row = (d) => {
      const others = !d.missing && mayAdd(d.type) && ALL_TYPES.some((id) => id !== d.type && mayAdd(id));
      return h('tr', null,
        h('td', { class: 'd-folder' }, TYPES[d.type].folder.split('/').pop().replace(/^\d+ /, ''), h('small', null, words1(d.type))),
        h('td', { class: 'd-file' }, d.missing ? h('span', { class: 'quiet' }, t('docs.none'))
          : h('button', { type: 'button', class: 'linklike', 'data-focus': 'get-' + d.id, 'aria-label': t('docs.download', { name: iso(d.name) }), onclick: (e) => download(cerd, d, e.currentTarget) }, h('bdi', null, d.name))),
        h('td', { class: 'd-by' }, d.missing ? null : [arabic(d.byName || d.by), d.at ? ', ' + day(String(d.at).slice(0, 10)) : null]),
        h('td', { class: 'd-act' }, others ? button(t('docs.change'), { class: 'plain', 'data-focus': 'type-' + d.id, 'aria-label': t('docs.changeOf', { name: iso(d.name) }), onclick: (e) => changeType(cerd, d, e.currentTarget, after) }) : null));
    };
    const pick = filter ? field(t('docs.filter'), select([['', t('docs.allTypes')], ...seen.map((id) => [id, words1(id)])], chosen, { 'data-focus': 'docs-filter', onchange: (e) => { filters.set(cerd, e.target.value); draw(); } })) : null;
    fill(box,
      head(https(where.url) ? h('a', { class: 'btn', href: where.url.replace(/\/+$/, '') + '/' + encodeURIComponent(cerd), target: '_blank', rel: 'noopener noreferrer' }, t('docs.openFolder'), h('span', { class: 'sr' }, ' (' + t('docs.newTab') + ')')) : null,
        mine.length ? button(t('docs.upload'), { class: 'primary', 'data-focus': 'upload-' + key, onclick: (e) => openUpload(cerd, { types: mine, type: chosen && mine.includes(chosen) ? chosen : null, opener: e.currentTarget, onChange: after }) }) : null),
      pick,
      rows.length ? h('table', { class: 'doctable' }, h('thead', null, h('tr', null, ['folder', 'file', 'addedBy'].map((k) => h('th', { scope: 'col' }, t('docs.' + k))), h('th', { scope: 'col' }, h('span', { class: 'sr' }, t('docs.actions'))))),
        h('tbody', null, rows.map(row))) : h('p', { class: 'quiet' }, t('docs.noneAll')));
  });
  const after = () => { draw(); onChange?.(); };
  draw();
  return box;
}

// ---- the windows
// A side panel like the edit panel of ui.js: focus kept inside, Escape, and what was chosen is not lost without asking.
function panel({ title, who, opener, dirty, busy, take, body }) {
  const keep = button(t('panel.keep'), { onclick: () => { drafts.after = null; discard.hidden = true; last.focus(); } });
  const discard = h('div', { class: 'discard', hidden: true, role: 'alertdialog', 'aria-label': t('panel.discardAsk') },
    h('p', null, t('panel.discardAsk')), button(t('panel.discard'), { class: 'danger', onclick: () => { const then = drafts.after; drafts.after = null; dialog.close(); then?.(); } }), keep);
  const x = button(t('common.close'), { class: 'plain', onclick: () => close() });
  const dialog = h('dialog', { class: 'panel edit docs', 'aria-labelledby': 'doc-title' },
    h('div', { class: 'panel-head' }, h('h2', { id: 'doc-title' }, title), x), h('p', { class: 'panel-who' }, who), body, discard);
  let last = x;
  dialog.addEventListener('focusin', (e) => { if (!discard.contains(e.target)) last = e.target; });
  function close() {
    if (busy()) return;
    if (!discard.hidden) { drafts.after = null; discard.hidden = true; last.focus(); return; }
    if (dirty()) { discard.hidden = false; keep.focus(); discard.scrollIntoView({ block: 'nearest' }); return; }
    dialog.close();
  }
  dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  const mine = take && (() => (busy() || dirty() ? take() : null));
  drafts.take = mine;
  const mark = opener?.dataset?.focus;
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (drafts.take === mine) drafts.take = null;
    // The page may have been drawn again meanwhile: find the button by its mark.
    (opener?.isConnected ? opener : (mark && document.querySelector(`[data-focus="${CSS.escape(mark)}"]`)) || document.getElementById('main'))?.focus();
  });
  openPanel(dialog);
  return { dialog, close, discard, x };
}
const whoOf = (cerd) => { const s = store.school(cerd); return [s?.name ? arabic(s.name, 'bdi') : null, s?.name ? ', ' : null, t('tracker.cerd', { cerd })]; };

export async function openUpload(cerd, { types = ALL_TYPES, type: first, opener, onChange, restore } = {}) {
  if (!connected()) return toast(t('docs.notConnected'), true);
  const list = types.filter(mayAdd);
  if (!list.length || document.querySelector('dialog[open]')) return;

  const owner = store.userId();
  let kind = restore?.type || (list.length === 1 ? list[0] : list.includes(first) ? first : ''), chosen = null, busy = false, over = false;
  const firstKind = list.length === 1 ? list[0] : list.includes(first) ? first : '';

  const radios = list.map((id) => h('input', { type: 'radio', name: 'doc-type', value: id, checked: id === kind, onchange: () => { kind = id; radios.forEach((r) => r.removeAttribute('aria-invalid')); fill(typeNote); update(); } }));
  const typeNote = h('p', { class: 'bad', id: 'doc-type-note' });
  const typeSet = h('fieldset', { class: 'doc-types', 'aria-describedby': 'doc-type-note' }, h('legend', null, t('docs.what')),
    h('div', { class: 'choices' }, list.map((id, i) => h('label', { class: 'choice' }, radios[i], h('span', null, h('b', null, words1(id)), h('span', { class: 'quiet' }, t('docs.hints.' + id)))))), typeNote);

  const input = h('input', { type: 'file', hidden: true, accept: EXTENSIONS.map((x) => '.' + x).join(','), onchange: () => { if (input.files[0]) take(input.files[0]); input.value = ''; } });
  const pick = button(t('docs.chooseButton'), { onclick: () => input.click(), 'aria-describedby': 'doc-drag doc-file-note' });
  const drop = h('div', { class: 'drop' }, pick, h('p', { class: 'quiet', id: 'doc-drag' }, t('docs.drag')), input);
  const fileLine = h('div', { class: 'chosen-file', role: 'status' });
  const fileNote = h('p', { class: 'bad', id: 'doc-file-note', role: 'alert' });
  const fileSet = h('fieldset', null, h('legend', null, t('docs.choose')), drop, fileLine, fileNote);

  const when = h('input', { type: 'date', max: LAST_DAY, value: restore?.date || '', oninput: () => { clear(when, whenNote); update(); } });
  const end = h('input', { type: 'date', max: LAST_DAY, value: restore?.end || '', oninput: () => { clear(end, endNote); update(); } });
  const whenNote = h('p', { class: 'bad', id: 'doc-date-note' }), endNote = h('p', { class: 'bad', id: 'doc-end-note' });
  const whenBox = field(t('docs.docDate'), when), endBox = field(t('docs.ends'), end);
  whenBox.append(whenNote); endBox.append(endNote);
  const dateTitle = h('legend');
  const dates = h('fieldset', null, dateTitle, h('div', { class: 'row-fields' }, whenBox, endBox));

  const saveAs = h('p', { class: 'saveas', role: 'status' });
  const status = h('div', { class: 'sending', role: 'status' });
  const message = h('div', { class: 'msg', role: 'alert' });
  const submit = h('button', { type: 'submit', class: 'btn primary' }, t('docs.send'));
  const cancel = button(t('common.cancel'), { onclick: () => ui.close() });
  const form = h('form', { method: 'post', novalidate: true, onsubmit: (e) => { e.preventDefault(); send(); } },
    typeSet, fileSet, dates, saveAs, status, message, h('div', { class: 'actions' }, submit, cancel));

  const ui = panel({
    title: t('docs.upload'), who: whoOf(cerd), opener, body: form,
    busy: () => busy,
    dirty: () => !over && !!(chosen || when.value || end.value || kind !== firstKind),
    // After the session ended and the person signed in again, the window opens as it was.
    take: () => { const what = { type: kind, file: chosen, date: when.value, end: end.value }; return { owner, reopen: () => openUpload(cerd, { types, type: first, restore: what }) }; },
  });
  // A file dropped beside the box must not be opened by the browser in place of the page.
  for (const name of ['dragover', 'drop']) ui.dialog.addEventListener(name, (e) => e.preventDefault());
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer?.files?.[0]; if (f && !busy) take(f); });

  function clear(el, note) { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); fill(note); }
  function wrong(el, note, text) { el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', note.id); fill(note, text); }
  function take(f) {
    fill(message);
    const problem = !EXTENSIONS.includes(extension(f.name)) ? 'badExtension' : f.size > MOST ? 'tooBig' : !f.size ? 'emptyFile' : null;
    fill(fileNote, problem ? [arabic(f.name, 'bdi'), ': ', t('docs.' + problem)] : null);
    if (!problem) chosen = f;
    update();
  }
  function update() {
    fill(fileLine, chosen ? h('div', null, h('span', null, arabic(chosen.name, 'bdi'), ' ', h('span', { class: 'quiet' }, sizeText(chosen.size))),
      button(t('docs.remove'), { class: 'plain', onclick: () => { chosen = null; update(); pick.focus(); } })) : null);
    const contract = kind === 'contract';
    fill(dateTitle, t(contract ? 'docs.dates' : 'docs.dateOne'));
    fill(whenBox.querySelector('label'), t(contract ? 'docs.starts' : kind === 'photo' ? 'docs.visit' : kind === 'other' ? 'docs.optionalDate' : 'docs.docDate'));
    endBox.hidden = !contract;
    if (!kind || !chosen) return fill(saveAs);
    const name = [cerd, TYPES[kind].name, when.value].filter(Boolean).join(' ') + '.' + extension(chosen.name);
    const needs = !when.value && kind !== 'other';
    fill(saveAs, needs ? null : [t('docs.savedAs'), ' ', h('b', null, h('bdi', null, name)), ' ', t('docs.inFolder', { folder: folderOf(kind, name, when.value).replace(/\//g, ', ') }), h('span', { class: 'hint' }, t('docs.numbered'))]);
  }

  async function send() {
    if (busy) return;
    fill(message); clear(when, whenNote); clear(end, endNote); fill(typeNote);
    let bad = null;
    if (!kind) { fill(typeNote, t('docs.needType')); radios[0].setAttribute('aria-invalid', 'true'); bad = radios[0]; }
    if (!chosen) { fill(fileNote, t('docs.needFile')); bad ||= pick; } else fill(fileNote);
    if (unreal(when)) { wrong(when, whenNote, t('docs.badDate')); bad ||= when; }
    else if (!when.value && kind !== 'other') { wrong(when, whenNote, t('docs.needDate')); bad ||= when; }
    if (kind === 'contract' && unreal(end)) { wrong(end, endNote, t('docs.badDate')); bad ||= end; }
    else if (kind === 'contract' && end.value && end.value < when.value) { wrong(end, endNote, t('docs.endBefore')); bad ||= end; }
    if (bad) return bad.focus();
    if (!navigator.onLine) return fill(message, h('p', { class: 'bad' }, t('docs.errors.offline'), ' ', t('docs.kept')));

    const file = chosen, sent = { cerd, type: kind, file: 'file.' + extension(file.name), date: when.value || undefined, end: kind === 'contract' && end.value ? end.value : undefined };
    busy = true; ui.discard.hidden = true;
    const stop = [typeSet, fileSet, dates, submit, cancel, ui.x];
    stop.forEach((el) => { el.disabled = true; });
    fill(status, h('p', null, t('docs.sending', { name: iso(file.name) })), h('progress', { 'aria-label': t('docs.send') }));
    status.tabIndex = -1; status.focus(); status.scrollIntoView({ block: 'nearest' });
    let doc;
    try {
      doc = fake() ? await pretendUpload(sent, file) : (await request('/docs/upload', { file, extra: { 'X-Doc': header(sent) } })).data?.doc;
      if (!doc) throw new ApiError('unknown');
    } catch (e) {
      busy = false;
      stop.forEach((el) => { el.disabled = false; });
      fill(status);
      if (e.code === 'docs_index') await reload();
      fill(message, h('p', { class: 'bad' }, errorText(e), ' ', t('docs.kept')));
      return submit.focus();
    }
    await reload();
    busy = false; over = true;
    onChange?.();
    const name = iso(doc.name);
    if (sent.type === 'contract' && askDates(cerd, sent, name, ui)) return;
    ui.dialog.close();
    toast(t('docs.uploaded', { name }));
  }
  if (restore?.file) chosen = restore.file;
  update();
  (kind ? pick : radios[0]).focus();
}

// base64url of the JSON in UTF-8
const header = (v) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(v)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function pretendUpload(sent, file) {
  await new Promise((ok) => setTimeout(ok, 400));
  const mine = pretend.get(sent.cerd) || pretend.set(sent.cerd, []).get(sent.cerd);
  const base = [sent.cerd, TYPES[sent.type].name, sent.date].filter(Boolean).join(' '), ext = extension(sent.file);
  let name = base + '.' + ext;
  for (let i = 2; mine.some((d) => d.name === name); i++) name = `${base} ${i}.${ext}`;
  const doc = { id: 'pretend' + (mine.length + 1), type: sent.type, name, date: sent.date || null, end: sent.end || null, size: file.size, by: 'example', byName: 'Example person', at: store.today() };
  mine.push(doc);
  return doc;
}

// After a rent contract: its dates may become the school's contract dates. Returns false when there is nothing to ask.
function askDates(cerd, sent, name, ui) {
  const school = store.school(cerd);
  if (!school || !store.can('buildings', 2)) return false;
  const lines = [['rent_start', sent.date, t('docs.starts')], ['rent_end', sent.end, t('docs.ends').replace(/ \(.*/, '')]].filter(([k, v]) => v && school[k] !== v);
  if (!lines.length) return false;
  const message = h('div', { class: 'msg bad', role: 'alert' });
  const yes = button(t('docs.datesSave'), { class: 'primary', onclick: async () => {
    yes.disabled = no.disabled = true; fill(message);
    try {
      await saveWithUndo([{ file: 'facts', cerd, set: Object.fromEntries(lines.map(([k, v]) => [k, v])), was: Object.fromEntries(lines.map(([k]) => [k, store.school(cerd)[k] ?? null])) }],
        { said: t('docs.datesSaved'), undone: t('docs.datesUndone') });
      ui.dialog.close();
    } catch (e) { yes.disabled = no.disabled = false; fill(message, e.text || t('errors.server')); yes.focus(); }
  } });
  const no = button(t('docs.datesNo'), { onclick: () => ui.dialog.close() });
  ui.dialog.querySelector('form').replaceWith(h('div', null,
    h('h3', null, t('docs.datesTitle')), h('p', null, t('docs.datesText', { name })),
    h('ul', null, lines.map(([k, v, label]) => h('li', null, t('docs.datesLine', { label, value: day(v), now: school[k] ? day(school[k]) : t('common.notRecorded') })))),
    message, h('div', { class: 'actions' }, yes, no)));
  yes.focus();
  return true;
}

function changeType(cerd, d, opener, onChange) {
  const options = ALL_TYPES.filter((id) => id !== d.type && mayAdd(id));
  let busy = false, over = false;
  const chosen = select(options.map((id) => [id, words1(id)]), options[0], { onchange: () => needDate() });
  // A file without a date gets one when it becomes a kind that needs it.
  const when = h('input', { type: 'date' });
  const whenBox = d.date ? null : field(t('docs.docDate'), when);
  const needDate = () => { if (whenBox) whenBox.hidden = chosen.value === 'other'; };
  needDate();
  const message = h('div', { class: 'msg bad', role: 'alert' });
  const submit = h('button', { type: 'submit', class: 'btn primary' }, t('common.save'));
  const form = h('form', { method: 'post', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (busy) return;
    if (whenBox && !whenBox.hidden && !when.value) { fill(message, t('docs.needDate')); return when.focus(); }
    busy = true; submit.disabled = true; fill(message);
    try {
      let name = d.name;
      if (fake() && pretend.get(cerd)?.includes(d)) { d.type = chosen.value; d.name = d.name.replace(/^(\S+) .*?( \d{4}-\d\d-\d\d.*|\.[a-z]+)$/i, (m, c, rest) => c + ' ' + TYPES[chosen.value].name + rest); name = d.name; }
      else name = (await api('/docs/type', { cerd, id: d.id, type: chosen.value, date: when.value || undefined }))?.doc?.name || d.name;
      await reload();
      busy = false; over = true;
      onChange();
      ui.dialog.close();
      toast(t('docs.changed', { name: iso(name) }));
    } catch (err) { busy = false; submit.disabled = false; fill(message, errorText(err)); }
  } }, field(t('docs.newType'), chosen), whenBox, message, h('div', { class: 'actions' }, submit, button(t('common.cancel'), { onclick: () => ui.close() })));
  const ui = panel({ title: t('docs.changeTitle'), who: h('bdi', null, d.name), opener, body: form, busy: () => busy, dirty: () => !over && chosen.value !== options[0] });
  chosen.focus();
}
