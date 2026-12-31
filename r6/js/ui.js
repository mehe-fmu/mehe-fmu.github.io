// Shared pieces. Text from data only ever goes in as text nodes.
import { t, addWords } from './words.js';
import editWords from './words/edit.js';
import { STEPS, LATE_DAYS, str, saveOrThrow, reverse, diffChange, userId, file, fold, school as schoolOf, schoolsById } from './store.js';

addWords(editWords);

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, children);
  return el;
}
export function add(el, children) {
  for (const c of [children].flat(Infinity)) if (c !== null && c !== undefined && c !== false && c !== '') el.append(c instanceof Node ? c : String(c));
  return el;
}
export const fill = (el, ...children) => { el.replaceChildren(); return add(el, children); };

export const button = (label, props = {}) => h('button', { type: 'button', ...props, class: 'btn ' + (props.class || '') }, label);

let ids = 0;
export function field(label, control, hint) {
  control.id ||= 'f' + ++ids;
  const note = hint ? h('span', { class: 'hint', id: control.id + 'h' }, hint) : null;
  if (note) control.setAttribute('aria-describedby', note.id);
  return h('div', { class: 'field' }, h('label', { for: control.id }, label), control, note);
}
export const select = (options, value, props = {}) => {
  const el = h('select', props, options.map(([v, label]) => h('option', { value: v }, label)));
  el.value = value;
  return el;
};

const ARABIC = /[\u0600-\u06ff]/;
export const arabic = (text, tag = 'span', props = {}) => h(tag, { ...props, dir: 'auto', lang: ARABIC.test(str(text)) ? 'ar' : null }, str(text));

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), NUM = new Intl.NumberFormat('en-GB');
export const date = (d) => {
  const x = new Date(str(d) + 'T00:00:00');
  return Number.isNaN(+x) ? str(d) : DAY.format(x);
};
export const number = (n) => NUM.format(n);
const names = new Map();
export const stepName = (k) => names.get(k) || names.set(k, t(`steps.${k}.full`)).get(k);

// Ties an error message to its field until the field is changed.
export function invalid(control, message) {
  message.id ||= 'e' + ++ids;
  control.dataset.hint ??= control.getAttribute('aria-describedby') || '';
  control.setAttribute('aria-invalid', 'true');
  control.setAttribute('aria-describedby', (control.dataset.hint + ' ' + message.id).trim());
  control.addEventListener('input', () => {
    control.removeAttribute('aria-invalid');
    control.dataset.hint ? control.setAttribute('aria-describedby', control.dataset.hint) : control.removeAttribute('aria-describedby');
  }, { once: true });
}
export const partnerName = (a) => a.entity || t('common.unknown');
// For CDR the lot says more than the entity: "CDR, batch 5, lot 3", as far as it is known. Needs the "lots" section for lots named only by their id.
export function assignedName(a) {
  if (a.impl !== 'CDR') return partnerName(a);
  const lot = file('lots.json')[a.entity];
  const part = (key, v) => (str(v) ? t(key, { n: str(v).replace(/^(batch|lot)\s*/i, '') }) : null);
  return [t('edit.cdr'), part('edit.batch', a.batch ?? lot?.batch), part('edit.lot', a.lot ?? lot?.lot)].filter(Boolean).join(', ');
}

// The nine-step rail, drawn the same way everywhere.
export function rail(a, p) {
  const track = a.track || {};
  return h('span', { class: 'rail', role: 'img', 'aria-label': t('tracker.stepsDone', { n: p.count }) },
    STEPS.map((k, i) => h('i', { title: `${i + 1}. ${stepName(k)}`, class: track[k] ? (track[k].na ? 'd na' : 'd') : p.skipped.includes(k) ? 'miss' : i === p.next ? 'n' : null })));
}
// What the circles mean, and what "late" means: said once above a list.
export function legend() {
  const key = (cls, word) => h('span', { class: 'key' }, h('span', { class: 'rail', 'aria-hidden': 'true' }, h('i', { class: cls })), t(word));
  return h('div', { class: 'legend' },
    h('p', { class: 'keys' }, key('d', 'legend.done'), key('n', 'legend.next'), key(null, 'legend.todo'), key('miss', 'legend.missing'), key('d na', 'legend.notNeeded')),
    h('details', null, h('summary', null, t('legend.steps')), h('ol', null, STEPS.map((k) => h('li', null, stepName(k))))),
    h('p', null, t('legend.late', { n: LATE_DAYS })));
}
export const nextLine = (p) => h('span', { class: 'next' }, p.step ? t('today.nextStep', { step: stepName(p.step) }) : t('tracker.allDone'));
export const skippedLine = (p) => (p.skipped.length ? h('span', { class: 'flag' }, t('tracker.notRecordedSteps', { steps: p.skipped.map(stepName).join('; ') })) : null);

export function waitText(a, p) {
  if (p.closed) return h('span', { class: 'wait quiet' }, a.status);
  if (!p.step) return h('span', { class: 'wait ok' }, t('steps.done'));
  if (p.wait === null) return h('span', { class: 'wait quiet' }, t('today.noDateWait'));
  if (p.wait > LATE_DAYS) return h('span', { class: 'wait bad' }, t('wait.late', { n: p.wait }));
  return h('span', { class: 'wait warn' }, p.wait ? t('wait.days', { n: p.wait }) : t('wait.today'));
}

// ---- states
export const loading = (what, rows = 6) => h('div', { class: 'skeleton', role: 'status' },
  h('span', { class: 'sr' }, t('states.loading', { what })),
  Array.from({ length: rows }, () => h('div', { class: 'sk', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'))));
// A school name that has not arrived yet: the same height as the name.
export const pendingName = () => h('b', { class: 'pending' }, h('span', { class: 'sr' }, t('common.loading')));
export const empty = (text, action) => h('div', { class: 'empty' }, h('p', null, text), action);
export const problem = (text, retry) => h('div', { class: 'empty', role: 'alert' }, h('p', null, text), retry && button(t('common.tryAgain'), { onclick: retry }));

// A short message at the bottom of the screen, also read aloud.
let toastBox, toastTimer, holdsUndo = false;
export function toastRegion() {
  if (!toastBox?.isConnected) document.body.append((toastBox ||= h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' })));
  return toastBox;
}
let onTab = null;
// undo: { label, run } adds a button. The next Tab goes to it, and Tab again comes back.
export function toast(text, bad, undo) {
  clearToast();
  const act = undo && h('button', { type: 'button', class: 'btn', onclick: () => { clearToast(); undo.run(); } }, undo.label);
  holdsUndo = !!act;
  fill(toastRegion(), h('span', { class: bad ? 'bad' : null }, text, act));
  // An Undo does not run out while it has the focus or while a panel is open over the page.
  const expire = () => { if (act && (document.activeElement === act || document.querySelector('dialog[open]'))) toastTimer = setTimeout(expire, 5000); else clearToast(); };
  toastTimer = setTimeout(expire, undo ? 15000 : 6000);
  if (!act) return;
  let from = null;
  onTab = (e) => {
    if (e.key !== 'Tab' || document.querySelector('dialog[open]') || (from && document.activeElement !== act)) return;
    e.preventDefault();
    if (from) from.focus(); else { from = document.activeElement; act.focus(); }
  };
  document.addEventListener('keydown', onTab);
}
export function clearToast() {
  clearTimeout(toastTimer);
  document.removeEventListener('keydown', onTab);
  holdsUndo = false;
  if (toastBox) fill(toastBox);
}

// Opens a side panel. An Undo still on screen moves into the panel, so it can still be pressed.
export function openPanel(dialog) {
  drafts.after = null;
  if (!holdsUndo) clearToast();
  document.body.append(dialog);
  dialog.showModal();
  // At the top, so that it never covers the buttons at the bottom of the panel.
  const head = dialog.querySelector('.panel-head') || dialog.querySelector('h2');
  head ? head.after(toastRegion()) : dialog.prepend(toastRegion());
  dialog.addEventListener('close', releaseToast);
}
// Puts the message area back on the page (also before a panel is removed without closing).
export function releaseToast() { if (toastBox?.closest('dialog')) document.body.append(toastBox); }

// "school name (CERD 1)", safe inside an English sentence.
export const named = (school, cerd) => (school?.name ? '\u2068' + school.name + '\u2069 (' + t('tracker.cerd', { cerd }) + ')' : t('tracker.cerd', { cerd }));

// ---- saving with Undo
// Saves the changes and offers to put them back. said and undone are whole sentences that name what changed.
// Throws what store.saveOrThrow throws; a partial save throws { text, done }.
// What to say when some were saved (or, for an Undo, put back) and some were not.
export const partly = ({ saved, failed }, undoing) => t((undoing ? 'edit.undoPartly' : 'edit.partly') + (failed.some((f) => f.error === 'unknown') ? 'Unknown' : ''), { saved: saved.length, failed: failed.length, n: failed.length });
// undoing: these changes put something back, so a partial save is worded that way.
export async function saveWithUndo(changes, { said, undone, after, undoing } = {}) {
  const { saved, failed } = await saveOrThrow(changes);
  const done = saved.map((i) => changes[i]).filter(Boolean);
  // A change marked keep protects something else and is not taken back.
  if (done.length && said) toast(said, false, { label: t('bulk.undo'), run: async () => {
    try {
      const back = await saveOrThrow(done.filter((c) => !c.keep).map(reverse));
      if (back.failed.length) throw { text: partly(back, true) };
      toast(undone || t('edit.undone'));
      after?.();
    } catch (e) { toast(e.code === 'conflict' ? t('edit.undoConflict') : e.text || t('errors.server'), true); }
  } });
  if (failed.length) throw { text: partly({ saved, failed }, undoing), done };
  return done;
}

// ---- the edit panel
const asText = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
export const shownValue = (f, v) => {
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return f.emptyLabel || t('common.notRecorded');
  if (Array.isArray(v)) return v.map((row) => Object.values(row).join(', ')).join('; ');
  if (f.labels?.[v]) return f.labels[v];
  if (f.type === 'school' && schoolOf(v)) return named(schoolOf(v), v);
  if (f.type === 'date') return date(v);
  if ((f.type === 'int' || f.type === 'money') && typeof v === 'number') return (f.type === 'money' ? '$' : '') + number(v);
  return asText(v);
};

// One input for one value. What is typed is read back as text.
export function control(f, value) {
  const text = asText(value);
  let el;
  if (f.type === 'longtext') el = h('textarea', { rows: 3, maxlength: 2000, dir: 'auto' });
  else if (f.type === 'select' || f.type === 'yesno' || f.type === 'bool') {
    const options = [...(f.options || ['Yes', 'No'])];
    if (text && !options.includes(text)) options.push(text);
    el = h('select', null, h('option', { value: '' }, f.emptyLabel || t('common.notRecorded')), options.map((o) => h('option', { value: o }, f.labels?.[o] || o)));
  } else {
    // A value of another kind than the field (words in a number, part of a date) is shown as text, not lost.
    const type = f.type === 'date' ? 'date' : f.type === 'phone' ? 'tel' : f.type === 'link' ? 'url' : 'text';
    const numeric = ['int', 'money', 'decimal'].includes(f.type) && (!text || Number.isFinite(Number(text)));
    el = h('input', { type, maxlength: 2000, dir: type === 'text' && !numeric ? 'auto' : 'ltr', inputmode: numeric ? 'decimal' : null, autocomplete: 'off' });
    el.dataset.numeric = numeric ? '1' : '';
  }
  el.value = text;
  if (f.type === 'school') el.more = schoolChoice(el, text);
  // A date written in words ("May 2026") cannot go in a date box: it is shown beside it and kept unless a date is chosen.
  if (el.type === 'date' && text && el.value !== text) el.dataset.old = text;
  return el;
}
// Another school, by CERD or name: the box keeps the CERD. Text written before is left as it is.
function schoolChoice(el, before) {
  const id = 'schools-' + ++ids;
  const shown = h('span', { class: 'hint', dir: 'auto', role: 'status' });
  const say = () => {
    const s = schoolOf(el.value.trim()) || schoolOf(chosenSchool(el.value.trim()).value);
    fill(shown, s ? named(s, s.cerd) : el.value && el.value === before ? t('edit.freeText') : el.value ? t('edit.pickSchool') : null);
  };
  el.setAttribute('list', id);
  el.addEventListener('input', say);
  say();
  return [h('datalist', { id }, [...schoolsById().values()].map((s) => h('option', { value: s.cerd }, s.name))), shown];
}
// The CERD of what was typed: a number, or a name only one school has.
function chosenSchool(v, self) {
  let s = schoolOf(v);
  if (!s) { const same = [...schoolsById().values()].filter((x) => fold(x.name) === fold(v)); if (same.length === 1) s = same[0]; }
  return !s ? { error: t('edit.pickSchool') } : s.cerd === self ? { error: t('edit.itself') } : { value: s.cerd };
}
// What goes under a box: the school list, the school found, a date written in words.
export const extras = (el) => [el.more, oldDate(el)];
const oldDate = (el) => (el.dataset.old ? h('span', { class: 'hint', dir: 'auto' }, t('edit.oldDate', { value: el.dataset.old })) : null);
// The stored value for what was typed, or { error }.
export function parse(f, el) {
  const v = el.value.trim();
  if (v === '') return el.validity?.badInput ? { error: t('errors.date') } : { value: el.dataset.old || null };
  if (f.type === 'school') return chosenSchool(v, f.self);
  if (f.type === 'bool') return { value: v === 'true' };
  if (f.type === 'phone' && !/^[\d +\/-]{1,60}$/.test(v)) return { error: t('errors.phone') };
  if (el.dataset.numeric) {
    const n = Number(v.replace(/,/g, ''));
    return Number.isFinite(n) && n >= 0 && (f.type === 'decimal' || Number.isInteger(n)) ? { value: n } : { error: t(f.type === 'decimal' ? 'edit.number' : 'edit.wholeNumber') };
  }
  if (f.type === 'link' && !/^https:\/\/\S+$/i.test(v)) return { error: t('errors.link') };
  return { value: v };
}

// Rows of small values (assessments, works).
function listControl(f, value) {
  const box = h('div');
  const rows = [];
  const addRow = (data = {}, typed) => {
    const row = { data, inputs: f.columns.map((c) => [c, control(c, data[c.id])]) };
    if (typed) for (const [c, x] of row.inputs) x.value = typed[c.id] ?? '';
    const remove = button(t('edit.removeRow'), { class: 'plain', onclick: () => { rows.splice(rows.indexOf(row), 1); row.el.remove(); more.focus(); } });
    row.el = h('fieldset', null, h('legend', null, f.label), h('div', { class: 'row-fields' }, row.inputs.map(([c, el]) => add(field(c.label, el), extras(el)))), remove);
    rows.push(row);
    box.append(row.el);
  };
  const stored = Array.isArray(value) ? value.map((r) => (r && typeof r === 'object' ? r : {})) : [];
  for (const r of stored) addRow(r);
  const more = button(t('edit.addRow'), { onclick: () => { addRow(); rows.at(-1).inputs[0][1].focus(); } });
  return {
    el: h('div', { class: 'field' }, h('b', null, f.label), box, more),
    focus: () => (rows[0]?.inputs[0][1] || more).focus(),
    read: () => rows.map((r) => Object.fromEntries(r.inputs.map(([c, x]) => [c.id, x.value]))),
    write: (list) => { rows.splice(0); box.replaceChildren(); list.forEach((typed, i) => addRow(stored[i] || {}, typed)); },
    value() {
      const out = [];
      for (const r of rows) {
        const row = { ...r.data };
        for (const [c, x] of r.inputs) {
          if (x.value === (x.dataset.old ? '' : asText(r.data[c.id]))) continue;
          const p = parse(c, x);
          if (p.error) return { error: p.error, at: x };
          if (p.value === null) delete row[c.id]; else row[c.id] = p.value;
        }
        if (Object.keys(row).length) out.push(row);
      }
      return { value: out };
    },
  };
}

// A side panel that edits some values and saves them with Undo.
//  fields: [{ key, label, type, value, target: { file, cerd, id }, path, options, unit, hint, suggest, columns, required, readonly }]
//  build(values): the changes, for something new. Without it each field is compared with its value (diffChange).
//  extra(changes, values): changes to go with these. check(values): { key: message } or nothing.
//  said / undone: sentences naming what was saved. saved(values): after a save.
//  restore: what was typed before the session ended. reopen(typed): opens this panel again with it.
//  errors: { serverCode: [field key, message] }.
export function editPanel(spec) {
  const owner = userId(), message = h('div', { class: 'msg', role: 'alert' });
  let busy = false, lists = 0;
  const parts = spec.fields.map((f) => {
    const part = { f, base: f.value ?? null, note: h('p', { class: 'theirs', hidden: true, dir: 'auto' }) };
    if (f.type === 'list') Object.assign(part, listControl(f, part.base));
    else {
      const el = control(f, part.base);
      el.readOnly = !!f.readonly;
      part.input = el;
      part.el = add(field(f.unit ? f.label + ' (' + f.unit + ')' : f.label, el, f.hint), extras(el));
      if (f.suggest?.length && el.type === 'text') {
        const id = 'suggest-' + ++ids + '-' + ++lists;
        el.setAttribute('list', id);
        part.el.append(h('datalist', { id }, f.suggest.map((v) => h('option', { value: v }))));
      }
      Object.assign(part, { focus: () => el.focus(), read: () => el.value, write: (v) => { el.value = v; el.dispatchEvent(new Event('input')); } });
    }
    part.el.append(part.note);
    part.initial = JSON.stringify(part.read());
    return part;
  });
  const typed = () => Object.fromEntries(parts.map((p) => [p.f.key, p.read()]));
  const dirty = () => parts.some((p) => JSON.stringify(p.read()) !== p.initial);

  const submit = h('button', { type: 'submit', class: 'btn primary' }, spec.submit || t('common.save'));
  const cancel = button(t('common.cancel'), { onclick: () => close() });
  const keep = button(t('panel.keep'), { onclick: () => { drafts.after = null; discard.hidden = true; last.focus(); } });
  const discard = h('div', { class: 'discard', hidden: true, role: 'alertdialog', 'aria-label': t('panel.discardAsk') },
    h('p', null, t('panel.discardAsk')), button(t('panel.discard'), { class: 'danger', onclick: () => { const then = drafts.after; drafts.after = null; dialog.close(); then?.(); } }), keep);
  const form = h('form', { method: 'post', novalidate: true, onsubmit: (e) => { e.preventDefault(); send(); } },
    parts.map((p) => p.el), h('div', { class: 'edit-foot' }, message, discard, h('div', { class: 'actions' }, submit, cancel)));
  const dialog = h('dialog', { class: 'panel edit', 'aria-labelledby': 'edit-title' },
    h('div', { class: 'panel-head' }, h('h2', { id: 'edit-title' }, spec.title), button(t('common.close'), { class: 'plain', onclick: () => close() })),
    spec.name ? h('p', { class: 'panel-who', dir: 'auto' }, spec.name) : null, form);
  let last = submit;
  form.addEventListener('focusin', (e) => { if (e.target.matches('input,select,textarea')) last = e.target; });

  // Escape, Close, Cancel and Back never throw typed text away: only the Discard button does.
  function close() {
    if (busy) return;
    if (!discard.hidden) { drafts.after = null; discard.hidden = true; last.focus(); return; }
    if (dirty()) { discard.hidden = false; keep.focus(); return; }
    dialog.close();
  }
  dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  const take = () => {
    if (!busy && !dirty()) return null;
    const what = typed(), reopen = spec.reopen;
    return { owner, reopen: reopen && (() => reopen(what)) };
  };
  drafts.take = take;
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (drafts.take === take) drafts.take = null;
    // The page may have been drawn again while the panel was open: find the button by its mark.
    const mark = spec.opener?.dataset?.focus;
    (spec.opener?.isConnected ? spec.opener : (mark && document.querySelector(`[data-focus="${CSS.escape(mark)}"]`)) || document.getElementById('main'))?.focus();
  });

  async function send() {
    if (busy) return;
    fill(message);
    const values = {};
    let bad = null;
    const wrong = (p, text, at) => {
      p.note.hidden = false; fill(p.note, text);
      const target = at || p.input;
      if (target) invalid(target, p.note);
      bad ||= target || p;
    };
    for (const p of parts) {
      p.note.hidden = true;
      if (JSON.stringify(p.read()) === p.initial) values[p.f.key] = p.base;
      else {
        const r = p.value ? p.value() : parse(p.f, p.input);
        if (r.error) wrong(p, r.error, r.at); else values[p.f.key] = r.value;
      }
      if (p.f.required && (values[p.f.key] === null || values[p.f.key] === '')) wrong(p, t('edit.required'));
    }
    if (!bad) for (const [key, text] of Object.entries(spec.check?.(values) || {})) wrong(parts.find((p) => p.f.key === key), text);
    if (bad) { fill(message, h('p', { class: 'bad' }, t('edit.check'))); bad.focus(); return; }

    let changes;
    if (spec.build) changes = spec.build(values);
    else {
      const groups = new Map();
      for (const p of parts) {
        if (p.f.readonly) continue;
        const at = JSON.stringify(p.f.target);
        const g = groups.get(at) || groups.set(at, { target: p.f.target, before: {}, after: {} }).get(at);
        const path = p.f.path || p.f.key;
        g.before[path] = p.base; g.after[path] = values[p.f.key];
      }
      changes = [...groups.values()].map((g) => diffChange(g.target, g.before, g.after)).filter(Boolean);
    }
    if (changes.length) changes = spec.extra?.(changes, values) || changes;
    if (!changes.length) return fill(message, h('p', { class: 'warn' }, t('errors.nothing')));

    busy = true; discard.hidden = true;
    submit.disabled = cancel.disabled = true;
    fill(submit, t('common.saving'));
    clearToast(); // an earlier "saved" message must not stand beside what happens now
    try {
      await saveWithUndo(changes, { said: spec.said, undone: spec.undone });
      busy = false;
      dialog.close();
      spec.saved?.(values);
    } catch (e) {
      busy = false; submit.disabled = cancel.disabled = false;
      fill(submit, spec.submit || t('common.save'));
      // spec.errors says which field an error of the server belongs to.
      const [key, text] = spec.errors?.[e.code] || [];
      const lines = [h('p', { class: 'bad' }, text || e.text || t('errors.server'))];
      if (key) { const p = parts.find((x) => x.f.key === key); wrong(p, text || e.text); p.focus(); }
      else if (e.code === 'conflict') {
        // Show what the other person entered beside each field, and compare with that from now on.
        let first = null;
        for (const item of e.data?.items || []) {
          const c = changes[item.i];
          const p = c && parts.find((x) => x.f.target && x.f.target.file === c.file && x.f.target.id === c.id && x.f.target.cerd === c.cerd && (x.f.path || x.f.key) === item.path);
          if (!p) continue;
          p.base = item.now ?? null;
          p.note.hidden = false;
          fill(p.note, t('edit.theirs', { value: shownValue(p.f, p.base) }));
          first ||= p;
        }
        if (first) { lines.push(h('p', null, t('edit.again'))); first.focus(); first.el.scrollIntoView({ block: 'center' }); }
      }
      if (e.code === 'offline') lines.push(h('p', null, t('panel.kept')));
      fill(message, lines);
    }
  }

  openPanel(dialog);
  if (spec.restore) {
    for (const p of parts) if (p.f.key in spec.restore) p.write(spec.restore[p.f.key]);
    fill(message, h('p', { class: 'warn' }, t('edit.restored')));
  }
  (parts.find((p) => !p.f.readonly) || { focus: () => cancel.focus() }).focus();
  return { dialog, parts };
}

// Cells that a spreadsheet would run as a formula get a leading apostrophe, also after a ; or a tab
// inside the cell, where a spreadsheet with another list separator would start a new cell.
export function csv(rows) {
  const cell = (v) => {
    let s = String(v ?? '').replace(/([;\t\r\n])(\s*)(?=[=+\-@])/g, "$1$2'");
    if (/^\s*[=+\-@]|^[\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  return '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}
export function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Redraws a part of the page without losing the keyboard position.
export function keepFocus(root, draw) {
  const a = document.activeElement;
  const attr = a && root.contains(a) ? ['data-focus', 'data-rec', 'id'].find((n) => a.getAttribute(n)) : null;
  const value = attr && a.getAttribute(attr);
  draw();
  if (attr && !a.isConnected) root.querySelector(`[${attr}="${CSS.escape(value)}"]`)?.focus();
}

// An open panel registers here how to hand over what was typed, in case the session ends.
// after: where the person wanted to go, followed if they discard what the panel holds.
export const drafts = { take: null, after: null };

// ---- forms that are part of a page: typed text is not lost without asking
//  const g = guard(form, cancel)   form holds the inputs, already filled with what is stored. cancel is optional.
//  Cancel button: g.leave(cancel).   After a save: set the inputs, then g.done(). A removed form is forgotten.
// Menu, links, Back, Forward, sign out, reload, closing the tab and Escape in the form all ask first (core.js).
const guards = new Set();
export const unsaved = () => [...guards].find((g) => (g.box.isConnected ? g.dirty() : (guards.delete(g), false)));
export function guard(box, cancel) {
  const before = new Map();
  const value = (el) => (el.type === 'checkbox' || el.type === 'radio' ? String(el.checked) : el.value);
  const snap = () => { before.clear(); for (const el of box.querySelectorAll('input,textarea,select')) before.set(el, value(el)); };
  let question = null, last = null;
  const drop = () => { question?.remove(); question = null; };
  const g = {
    box,
    // A form no longer in the page has nothing to lose: it never blocks anything.
    dirty: () => box.isConnected && !box.closest('[hidden]') && [...before].some(([el, was]) => box.contains(el) && value(el) !== was),
    done: () => { drop(); snap(); },
    leave(then) {
      if (!g.dirty()) { g.done(); return then?.(); }
      // Asked again from the question itself (Escape): that means keep typing.
      if (question?.contains(document.activeElement)) return question.lastChild.click();
      drop();
      const keep = button(t('panel.keep'), { onclick: () => { drop(); (last?.isConnected ? last : box.querySelector('input,textarea,select'))?.focus(); } });
      question = h('div', { class: 'discard', role: 'alertdialog', 'aria-label': t('panel.discardAsk') }, h('p', null, t('panel.discardAsk')),
        button(t('panel.discard'), { class: 'danger', onclick: () => { for (const [el, was] of before) if (el.type === 'checkbox' || el.type === 'radio') el.checked = was === 'true'; else el.value = was; g.done(); then?.(); } }), keep);
      box.append(question);
      keep.focus();
      question.scrollIntoView({ block: 'nearest' });
    },
  };
  snap();
  // Inputs added later are noted when the person reaches them.
  const note = (e) => {
    if (!e.target.matches('input,textarea,select')) return;
    last = e.target;
    if (!before.has(e.target)) before.set(e.target, value(e.target));
  };
  box.addEventListener('focusin', note);
  box.addEventListener('pointerdown', note);
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !(g.dirty() || cancel)) return;
    e.preventDefault(); e.stopPropagation();
    question ? question.lastChild.click() : g.leave(cancel);
  });
  guards.add(g);
  return g;
}
// Keeps the focused control above the bars fixed at the bottom of the window.
export function uncover(el = document.activeElement) {
  // Controls only: a whole region that has the focus must not be scrolled to its end.
  if (!el?.matches?.('a,button,input,select,textarea,h2,[role=tab],ul[tabindex]') || el.closest('dialog,.bottom,.bulk,[popover]')) return;
  const tops = [...document.querySelectorAll('.bulk,.bottom')].filter((b) => b.offsetParent || getComputedStyle(b).position === 'fixed')
    .map((b) => b.getBoundingClientRect()).filter((r) => r.height).map((r) => r.top);
  const hidden = el.getBoundingClientRect().bottom + 8 - Math.min(innerHeight, ...tops);
  if (hidden > 0) window.scrollBy(0, hidden);
}
