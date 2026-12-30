// Activity: the latest changes, newest first, grouped by day. Administrators only.
import { api } from '../api.js';
import * as store from '../store.js';
import { h, fill, button, field, problem, loading, empty, stepName } from '../ui.js';
import { fieldById } from '../fields.js';
import { t, addWords } from '../words.js';
import words from '../words/activity.js';

addWords(words);
export const needs = [];
export const later = ['facts']; // school names arrive after the list is on screen
export const css = ['activity'];

const LOAD = 60;          // the server sends the newest 60 commits
const SHORT = 40;         // values longer than this are not written out
const STEPS = ['assign', 'accept', 'access', 'boqIn', 'boqEng', 'engOk', 'signed', 'boqOk', 'works'];
const ITEM = { facts: 'activity.item.school', partners: 'activity.item.assignment', cdr: 'activity.item.assignment', lots: 'activity.item.lot', funds: 'activity.item.fund', records: 'activity.item.record', phones: 'activity.item.phones' };

const msg = (e) => e?.text || t('states.error');
const roleName = (r) => t(r === 'admin' ? 'activity.roleAdmin' : 'activity.roleViewer');
const DAY = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const CLOCK = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const DATE = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

// A value written out in words, only when it is short. Phone values were saved as "changed".
function short(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'object') return '';
  const s = String(v);
  if (ISO_DAY.test(s)) return DATE(s);
  return s.length <= SHORT ? s : '';
}
const schoolName = (cerd) => (cerd ? store.school(cerd)?.name || t('activity.cerdName', { cerd }) : '');
const tailOf = (cerd) => (cerd ? ', ' + t('activity.forSchool', { school: schoolName(cerd) }) : '');
const labelOf = (path) => fieldById.get(path)?.label || path;

// One change of a save, as one sentence in words.
function sentence(c) {
  const tail = tailOf(c.cerd), path = c.path || '', file = c.file;
  if (file === 'review') return t('activity.review', { state: c.new ? t('activity.reviewDone') : t('activity.reopened'), tail });
  // a whole item made or removed
  if (path === '') {
    const item = t(ITEM[file] || 'activity.item.other');
    return t(c.new === null || c.new === undefined ? 'activity.removedItem' : 'activity.addedItem', { item, tail });
  }
  // a step of the tracker
  const m = /^track\.(\w+)$/.exec(path);
  if (m && STEPS.includes(m[1])) {
    const step = stepName(m[1]), v = c.new;
    if (v === null || v === undefined) return t('activity.removedStep', { step, tail });
    if (v.na) return t('activity.notNeeded', { step, tail });
    if (v.d) return t('activity.recorded', { step, date: DATE(v.d), tail });
    return t('activity.changedStep', { step, tail });
  }
  // any other field
  const label = labelOf(path), nv = short(c.new), ov = short(c.old);
  if (c.new === 'changed') return t('activity.changed', { label, tail });
  if (c.new === null || c.new === undefined || c.new === '') return ov ? t('activity.cleared', { label, old: ov, tail }) : t('activity.changed', { label, tail });
  if (nv && ov) return t('activity.changedFrom', { label, old: ov, new: nv, tail });
  if (nv) return t('activity.set', { label, new: nv, tail });
  return t('activity.changed', { label, tail });
}

// An account change (no school) from the commit line the server sends, with the name of who made it.
function accountSentence(what, who) {
  const line = String(what || '').split('\n')[0];
  if (line.startsWith('First administrator: ')) return t('activity.firstAdmin', { name: line.slice(21) });
  const after = who && line.startsWith(who + ' ') ? line.slice(who.length + 1) : line;
  let x;
  if ((x = /^added (.+) as (admin|viewer)$/.exec(after))) return t('activity.added', { name: x[1], role: roleName(x[2]) });
  if ((x = /^changed (.+?): (.+)$/.exec(after))) {
    const parts = x[2].split(', ').map((p) => {
      const r = /^role (admin|viewer)$/.exec(p);
      if (r) return t('activity.role', { role: roleName(r[1]) });
      return { 'access removed': t('activity.removed'), 'access restored': t('activity.restored'), 'new sign-in link': t('activity.newLink') }[p] || p;
    });
    return t('activity.changedUser', { name: x[1], what: parts.join(', ') });
  }
  if (after === 'changed their password') return t('activity.password');
  if (after === 'signed out everywhere') return t('activity.signedOut');
  if (after === 'set a password') return t('activity.setPassword');
  return line;
}

// The sentences of one entry: first one shown, the rest unfolded.
function sentencesOf(e) {
  if (!e.changes.length) return [accountSentence(e.what, e.name)];
  return e.changes.map(sentence);
}

export function render(el, ctx) {
  let entries = [];   // newest first, each with its sentences and its user id
  let users = [];     // { id, name, email }
  const who = h('select', { 'data-focus': 'person' });
  const sought = h('input', { type: 'search', autocomplete: 'off', dir: 'auto' });
  const from = h('input', { type: 'date', 'data-focus': 'from' });
  const to = h('input', { type: 'date', 'data-focus': 'to' });
  const clear = button(t('activity.clearDates'), { 'data-focus': 'clear', onclick: () => { from.value = ''; to.value = ''; draw(); from.focus(); } });
  const count = h('p', { class: 'quiet' });
  const results = h('div', { class: 'results', 'aria-live': 'polite' });
  who.addEventListener('change', draw);
  sought.addEventListener('input', draw);
  from.addEventListener('change', draw);
  to.addEventListener('change', draw);

  el.append(h('h1', null, t('activity.title')), h('p', { class: 'quiet' }, t('activity.intro')),
    h('div', { class: 'filters' }, field(t('activity.person'), who), field(t('activity.search'), sought),
      field(t('activity.from'), from), field(t('activity.to'), to)),
    h('div', { class: 'filter-actions' }, clear),
    count, results);

  // The day of a change on this computer's calendar, as YYYY-MM-DD.
  const dayOf = (iso) => { const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

  function draw() {
    const pick = who.value, q = sought.value.trim().toLowerCase();
    const rows = entries.map((e) => ({ e, lines: e.lines }))
      .filter(({ e, lines }) => (!pick || e.u === pick)
        && (!from.value || dayOf(e.at) >= from.value)
        && (!to.value || dayOf(e.at) <= to.value)
        && (!q || `${e.name} ${e.cerd} ${lines.join(' ')}`.toLowerCase().includes(q)));
    const total = entries.length;
    count.textContent = rows.length === total
      ? (total >= LOAD ? t('activity.older', { n: total }) : t('activity.all', { n: total }))
      : t('activity.showing', { shown: rows.length, total });
    if (!total) { fill(results, empty(t('activity.none'))); return; }
    if (!rows.length) { fill(results, empty(t('activity.noMatch'))); return; }
    const groups = [];
    for (const row of rows) {
      const key = new Date(row.e.at).toDateString();
      let g = groups.find((y) => y.key === key);
      if (!g) groups.push((g = { key, label: DAY(row.e.at), items: [] }));
      g.items.push(row);
    }
    fill(results, groups.map((g) => h('section', { class: 'day' },
      h('h2', null, g.label),
      h('ol', { class: 'log' }, g.items.map(({ e, lines }) => {
        const cerds = [...new Set(e.changes.map((c) => c.cerd).filter(Boolean))];
        const more = lines.length - 1 + (e.more || 0);
        return h('li', null,
          h('time', { datetime: e.at }, CLOCK(e.at)),
          h('b', { dir: 'auto' }, e.name || t('activity.someone')),
          more > 0
            ? h('details', { class: 'more' }, h('summary', null, lines[0], ' ', t('activity.andMore', { n: more })),
              h('ul', null, lines.slice(1).map((s) => h('li', { dir: 'auto' }, s))),
              e.more ? h('p', { class: 'quiet' }, t('activity.notShown', { n: e.more })) : null)
            : h('span', { dir: 'auto' }, lines[0]),
          cerds.length === 1 ? h('a', { href: '#/school/' + encodeURIComponent(cerds[0]) }, t('activity.openSchool')) : null);
      })))));
  }

  async function load() {
    fill(results, loading(t('activity.title'), 5));
    try {
      const [people, log] = await Promise.all([api('/admin/users'), api('/admin/activity')]);
      users = people.users;
      entries = log.activity.map((a) => {
        const e = { at: a.at, u: a.u || '', name: a.name || '', what: a.what, changes: a.changes || [], more: a.more || 0 };
        if (!e.name && a.u) e.name = users.find((x) => x.id === a.u)?.name || '';
        e.lines = sentencesOf(e);
        return e;
      });
      const keep = who.value;
      fill(who, h('option', { value: '' }, t('activity.everyone')),
        users.map((u) => h('option', { value: u.id }, u.name + ' (' + u.email + ')')));
      who.value = keep;
      draw();
    } catch (e) { fill(results, problem(msg(e), load)); }
  }

  load();
  return { update: () => { if (entries.length) { entries.forEach((e) => { e.lines = sentencesOf(e); }); draw(); } } };
}
