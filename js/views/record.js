// Side panel: record one step of one assignment.
import * as store from '../store.js';
import { h, fill, button, field, select, rail, arabic, date, stepName, assignedName, pendingName, toast, named, openPanel, clearToast, invalid, drafts } from '../ui.js';
import { t } from '../words.js';

const find = (key) => (key.startsWith('cdr|') ? store.cdrAssignments() : store.assignments()).find((r) => r.key === key);

// The statuses a school can go back to when "Partner started works" is taken away. Used by bulk update too.
export const statusChoice = () => select(['Assigned', 'Under evaluation', 'Works in progress'].map((v) => [v, v]), 'Assigned');

// Says what was done to one step and offers to put it back.
function announce(step, value, change, name) {
  const said = t(!value ? 'panel.didClear' : value.na ? 'panel.didNotNeeded' : 'panel.didRecord', { step: stepName(step) }) + '. ' + name;
  toast(said, false, { label: t('bulk.undo'), run: async () => {
    try {
      await store.saveOrThrow([store.reverse(change)]);
      toast(t('panel.undone', { step: stepName(step) }) + '. ' + name);
    } catch (e) { toast(e.code === 'conflict' ? t('bulk.undoConflict') : e.text || t('errors.server'), true); }
  } });
}

// restore: what was typed when the session ended, and by whom.
export function openRecord(key, opener, restore) {
  let row = find(key);
  if (!row || (restore && restore.owner !== store.userId())) return;
  if (!store.can(row.file === 'cdr' ? 'lots' : 'tracker', 2) && !store.can('assignments', 2)) return; // the server would refuse
  const owner = store.userId();
  const { STEPS, str } = store;
  let step = restore?.step || store.progress(row.a).step || 'works';
  let base = null, initial = '', busy = false, saved = false;
  const place = [...document.querySelectorAll('#main [data-rec]')].indexOf(opener); // to come back to the same place

  const stepBox = select(STEPS.map((k, i) => [k, `${i + 1}. ${stepName(k)}`]), step);
  const dateBox = h('input', { type: 'date', max: '2100-12-31', min: '2000-01-01' });
  const byBox = h('input', { type: 'text', maxlength: 200, dir: 'auto' });
  const noteBox = h('textarea', { rows: 3, maxlength: 2000, dir: 'auto' });
  const byField = field(t('panel.acceptedBy'), byBox);
  const current = h('p', { class: 'current' });
  const warnings = h('div', { class: 'warnings', 'aria-live': 'polite' });
  const message = h('div', { class: 'msg', role: 'alert' });
  const railBox = h('div', { class: 'panel-rail' });
  const head = h('div', { class: 'panel-who' });
  const submit = h('button', { type: 'submit', class: 'btn primary' }, t('panel.submit'));
  const notNeeded = button(t('panel.notNeeded'), { onclick: () => send({ na: true, ...note() }) });
  const clear = button(t('panel.markNotDone'), { class: 'danger', onclick: () => send(null) });
  const cancel = button(t('common.cancel'), { onclick: () => close() });
  const keep = button(t('panel.keep'), { onclick: () => keepTyping() });
  const discard = h('div', { class: 'discard', hidden: true, role: 'alertdialog', 'aria-labelledby': 'discard-ask', 'aria-describedby': 'discard-ask' },
    h('p', { id: 'discard-ask' }, t('panel.discardAsk')),
    button(t('panel.discard'), { class: 'danger', onclick: () => { const then = drafts.after; drafts.after = null; dialog.close(); then?.(); } }), keep);
  const actions = h('div', { class: 'actions' }, submit, notNeeded, clear, cancel);
  const statusBox = statusChoice();
  const statusField = field(t('panel.statusAfter'), statusBox);
  let lastField = noteBox;

  const form = h('form', { method: 'post', novalidate: true, onsubmit: (e) => { e.preventDefault(); record(); } },
    field(t('panel.step'), stepBox), current,
    field(t('panel.date'), dateBox, t('panel.dateHint')), byField,
    field(t('panel.note'), noteBox, t('panel.noteHint')),
    warnings, message, discard, statusField, actions);

  const dialog = h('dialog', { class: 'panel', 'aria-labelledby': 'panel-title' },
    h('div', { class: 'panel-head' }, h('h2', { id: 'panel-title' }, t('panel.title')),
      button(t('common.close'), { class: 'plain', 'aria-label': t('panel.close'), onclick: () => close() })),
    head, railBox, form);
  form.addEventListener('focusin', (e) => { if (e.target.matches('input,select,textarea')) lastField = e.target; });

  const typed = () => JSON.stringify([stepBox.value, dateBox.value, byBox.value, noteBox.value]);
  function keepTyping() { drafts.after = null; discard.hidden = true; lastField.focus(); }
  // Escape, Close and Cancel never throw typed text away: only the Discard button does.
  function close() {
    if (busy) return;
    if (!discard.hidden) return keepTyping();
    if (typed() !== initial) { discard.hidden = false; keep.focus(); discard.scrollIntoView({ block: 'nearest' }); return; }
    dialog.close();
  }
  const note = () => (noteBox.value.trim() ? { n: noteBox.value.trim() } : {});

  const describe = (entry) => {
    if (!entry) return t('steps.todo');
    const parts = [entry.na ? t('panel.notNeeded') : str(entry.d) ? date(entry.d) : t('common.noDate')];
    if (str(entry.by)) parts.push(t('panel.acceptedBy') + ': ' + entry.by);
    if (str(entry.n)) parts.push(entry.n);
    return parts.join(', ');
  };

  function header() {
    const p = store.progress(row.a);
    fill(head,
      h('p', { class: 'panel-school' }, row.school ? arabic(row.school.name, 'b') : store.loaded('facts') ? h('b', null, t('tracker.noMatchTitle')) : pendingName()),
      h('p', { class: 'quiet' }, t('tracker.cerd', { cerd: row.cerd }) + ', ' + assignedName(row.a)));
    fill(railBox, rail(row.a, p));
  }

  function check() {
    const i = STEPS.indexOf(stepBox.value), track = row.a.track;
    const list = [];
    if (dateBox.value && dateBox.value > store.today()) list.push(t('panel.dateFuture'));
    if (!base && STEPS.slice(0, i).some((k) => !track[k])) list.push(t('panel.outOfOrder'));
    const later = STEPS.slice(0, i).filter((k) => track[k]?.d && dateBox.value && dateBox.value < track[k].d).pop();
    if (later) list.push(t('panel.beforeEarlier', { step: stepName(later), date: date(track[later].d) }));
    if (str(base?.d)) list.push(t('panel.alreadyDone', { date: date(base.d) }));
    fill(warnings, list.map((x) => h('p', { class: 'warn' }, x)));
  }

  function buttons() {
    clear.hidden = !base;
    notNeeded.hidden = !!base?.na;
    statusField.hidden = !(step === 'works' && base && row.a.status === 'Works in progress');
    fill(current, base ? t('panel.currently', { value: describe(base) }) : null);
  }
  function showStep() {
    step = stepBox.value;
    base = row.raw.track?.[step] ?? null;
    byField.hidden = step !== 'accept';
    dateBox.value = base ? str(base.d) : store.today();
    byBox.value = step === 'accept' ? str(base?.by) || row.a.entity : '';
    noteBox.value = str(base?.n);
    buttons();
    fill(message);
    check();
    initial = typed();
  }

  function needDate() {
    fill(message, h('p', { class: 'bad' }, t('panel.dateRequired')));
    invalid(dateBox, message);
    dateBox.focus();
  }
  function record() {
    const value = {};
    if (dateBox.value) value.d = dateBox.value;
    else if (dateBox.validity.badInput) return needDate();
    Object.assign(value, note());
    if (step === 'accept' && byBox.value.trim()) value.by = byBox.value.trim();
    // The server keeps a step only when it says something: a date, a note or who accepted.
    if (!Object.keys(value).length) return needDate();
    send(value);
  }

  async function send(value) {
    if (busy) return;
    busy = true;
    discard.hidden = true;
    const controls = [submit, notNeeded, clear, cancel];
    controls.forEach((b) => (b.disabled = true));
    fill(submit, t('panel.submitting'));
    fill(message);
    clearToast(); // the message of an earlier step must not stand beside what happens now
    try {
      // The change is built from what the person saw when they opened this step.
      const seen = { ...row, raw: { ...row.raw, track: { ...row.raw.track, [step]: base ?? undefined } } };
      const change = store.stepChange(seen, step, value, statusField.hidden ? '' : statusBox.value);
      await store.saveOrThrow([change]);
      busy = false; saved = true;
      dialog.close();
      announce(step, value, change, named(row.school, row.cerd));
    } catch (e) {
      busy = false;
      controls.forEach((b) => (b.disabled = false));
      fill(submit, t('panel.submit'));
      const lines = [h('p', { class: 'bad' }, e.text || t('errors.server'))];
      if (e.code === 'conflict') {
        const fresh = find(key);
        if (fresh) row = fresh;
        const theirs = e.data?.items?.find((x) => x.path === 'track.' + step);
        if (theirs) {
          base = theirs.now ?? null;
          lines.push(h('p', { class: 'theirs', dir: 'auto' }, t('panel.theirs', { value: describe(base) })));
        }
        buttons(); header(); check();
      }
      if (e.code === 'offline') lines.push(h('p', null, t('panel.kept')));
      fill(message, lines);
      message.scrollIntoView({ block: 'nearest' });
    }
  }

  // Hands over what was typed if the session ends while the panel is open.
  const take = () => (busy || typed() !== initial ? { owner, key, step: stepBox.value, date: dateBox.value, by: byBox.value, note: noteBox.value } : null);
  drafts.take = take;
  // The school's name may arrive after the panel is open.
  const off = store.on('change', () => {
    if (!dialog.isConnected) return off();
    row = { ...row, school: find(key)?.school || row.school };
    header();
  });

  stepBox.addEventListener('change', () => { showStep(); });
  dateBox.addEventListener('input', check);
  // Stopping the key itself keeps the browser from closing the panel on a second Escape.
  dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dialog.addEventListener('close', () => {
    dialog.remove();
    off();
    if (drafts.take === take) drafts.take = null;
    // After a save the row may have moved: stay at the same place in the list.
    const list = [...document.querySelectorAll('#main [data-rec]')];
    const back = (saved && place >= 0 ? list[Math.min(place, list.length - 1)] : null)
      || (opener?.isConnected ? opener : list.find((b) => b.dataset.rec === key)) || document.getElementById('main');
    back?.focus();
  });

  header(); showStep();
  if (restore) {
    dateBox.value = restore.date; byBox.value = restore.by; noteBox.value = restore.note;
    initial = ''; // still unsaved
    check();
    fill(message, h('p', { class: 'warn' }, t('panel.restored')));
  }
  openPanel(dialog);
  stepBox.focus();
}
