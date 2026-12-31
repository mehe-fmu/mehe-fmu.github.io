// People: who can sign in, what each may see and change (CONTRACT 10), invitations and sign-in links. Administrators only.
// The invitation code is shown once, in the page, and is never stored or logged.
import { api } from '../api.js';
import { h, fill, button, field, select, toast, invalid, problem, loading, empty, guard } from '../ui.js';
import { AREAS } from '../fields.js';
import { withToday } from '../store.js';
import { t, addWords } from '../words.js';
import words from '../words/people.js';
import { tag } from '../look.js';

addWords(words);
export const needs = [];
export const css = ['people'];

const msg = (e) => (e?.code === 'access' ? t('people.badAccess') : e?.text || t('states.error'));
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

// The lines indented under Schools. Phone numbers are not a page of their own but belong there.
const underSchools = (a) => a.branch || a.id === 'phones';
const every = (level, skip) => Object.fromEntries(AREAS.filter((a) => a.id !== skip).map((a) => [a.id, Math.min(level, a.max)]));
const PRESETS = {
  viewer: every(1, 'excel'),
  editor: every(2),
  buildings: { identity: 1, buildings: 2, rooms: 1, wash: 1, map: 1, excel: 2 },
  engineer: { identity: 1, rooms: 2, wash: 2, energy: 2, damage: 2, map: 1, excel: 2 },
  nothing: {},
};
const sameAccess = (a, b) => AREAS.every(({ id }) => (a[id] || 0) === (b[id] || 0));
const presetOf = (access) => Object.keys(PRESETS).find((k) => sameAccess(PRESETS[k], access)) || 'own';
const levelWord = (n) => t('people.level.' + n);

// Pages that also show values of other areas, read only (CONTRACT 10.2). page: the areas it shows.
const SHARED = {
  today: [], // its own sentence, below
  tracker: ['assignments'],
  lots: ['assignments'],
  map: ['damage', 'buildings', 'identity', 'assignments'],
  priorities: ['identity', 'buildings', 'damage', 'costs', 'students', 'shelter', 'equipment', 'energy', 'wash', 'assignments'],
  funding: ['damage', 'costs', 'students', 'assignments'],
};
const list = (items) => (items.length < 2 ? items.join('') : t('people.and', { first: items.slice(0, -1).join(', '), last: items[items.length - 1] }));
function sharedSentence(page, access) {
  if (!access[page]) return '';
  if (page === 'today') return access.tracker ? '' : t('people.todayOnly');
  // partners and their steps are already seen by whoever has Today or the tracker
  const missing = (SHARED[page] || []).filter((a) => !access[a] && !(page === 'map' && a === 'assignments' && (access.today || access.tracker)));
  if (!missing.length) return '';
  const own = words.people.shared[page] || {}; // the page shows only a part of the area
  return t('people.sharedLine', { page: t('areas.' + page), what: list(missing.map((a) => own[a] || t('people.shared.names.' + a))) });
}

// One short line: what a person can do.
function summaryLine(u) {
  if (u.role === 'admin') return t('people.line.admin');
  const access = withToday(u.access || {});
  const preset = presetOf(access);
  if (preset === 'nothing') return t('people.line.nothing');
  if (preset === 'viewer') return t('people.line.viewer');
  if (preset === 'editor') return t('people.line.editor');
  // Excel is a tool, not a part of the data: said after the parts, unless it is all there is
  const excel = AREAS.some((a) => a.id !== 'excel' && access[a.id]) ? access.excel : 0;
  const at = (n) => AREAS.filter((a) => access[a.id] === n && !(excel && a.id === 'excel')).map((a) => a.title);
  const tail = excel ? ' ' + t('people.line.excel' + excel) : '';
  const edits = at(2), views = at(1);
  // two names are parted by ";" because the names themselves hold "and" and commas
  const named = (items) => (items.length <= 2 ? items.join('; ') : t('people.line.andMore', { first: items[0], n: items.length - 1 }));
  if (!edits.length) return t('people.line.views', { what: named(views) }) + tail;
  return t('people.line.edits', { what: named(edits) }) + (views.length ? ' ' + t('people.line.viewsMore', { n: views.length }) : '') + tail;
}

export function render(el, ctx) {
  let people = null;      // the list from the server
  let open = null;        // the one confirmation open: { id, kind, error }
  let editor = null;      // the access editor, while it is open
  let busy = false;       // a change is being sent
  let refocus = null;     // data-focus value to return the keyboard to after a redraw

  const linkBox = h('section', { class: 'linkbox panel', hidden: true, 'aria-live': 'polite' });
  const listBox = h('section', { class: 'list panel' });
  const editBox = h('div', { class: 'editbox' });
  const toggle = button(t('people.invite'), { onclick: () => openEditor(null) });
  const overview = h('div', null,
    h('p', { class: 'quiet' }, t('people.intro')), h('div', { class: 'invite-bar' }, toggle), linkBox, listBox);

  el.append(h('h1', null, t('people.title')), overview, editBox);
  ctx.onLeave(() => { fill(linkBox); linkBox.hidden = true; }); // the link does not stay on screen after leaving

  const admins = () => (people || []).filter((u) => u.role === 'admin' && u.active && u.ready);

  function stateOf(u) {
    if (!u.active) return { tone: 'red', text: t('people.state.removed') };
    if (u.ready) return { tone: 'green', text: t('people.state.active') };
    if (u.invited) return { tone: 'blue', text: t('people.state.invited', { date: day(u.invited) }) };
    return { tone: 'amber', text: t('people.state.expired') };
  }

  // Shows the link once. It lives only in this box until Done, leaving the page, or the next link.
  function showLink(name, code) {
    if (!code) return;
    const url = location.href.split('#')[0] + '#/invite/' + code;
    const box = h('input', { type: 'text', readonly: true, value: url, 'aria-label': t('people.linkLabel'), onfocus: (e) => e.target.select() });
    const copy = async () => {
      try { await navigator.clipboard.writeText(url); toast(t('people.copied')); }
      catch { box.focus(); box.select(); toast(t('people.copyFailed'), true); }
    };
    fill(linkBox,
      h('h2', { tabindex: '-1' }, t('people.linkTitle', { name })),
      h('p', null, t('people.inviteNote')),
      h('p', { class: 'quiet' }, t('people.noEmail')),
      h('div', { class: 'copy' }, box, button(t('people.copy'), { class: 'primary', onclick: copy })),
      h('div', { class: 'actions' }, button(t('people.done'), { onclick: () => { fill(linkBox); linkBox.hidden = true; toggle.focus(); } })));
    linkBox.hidden = false;
    linkBox.querySelector('h2').focus();
  }

  // ---- the access editor, for a change (u) and for an invitation (null)
  function openEditor(u) {
    open = null; draw();
    fill(linkBox); linkBox.hidden = true;
    const before = u ? { admin: u.role === 'admin', access: u.role === 'admin' ? {} : { ...withToday(u.access || {}) } } : null;
    const start = before || { admin: false, access: PRESETS.viewer };
    const radio = (name, value, checked, label, cls) => h('label', { class: cls },
      h('input', { type: 'radio', name, 'data-level': value, checked }), h('span', null, label));

    const name = u ? null : h('input', { type: 'text', autocomplete: 'off', required: true, maxlength: 80 });
    const mail = u ? null : h('input', { type: 'email', autocomplete: 'off', required: true, maxlength: 200 });
    const who = () => (u ? u.name : name.value.trim());

    const kind = h('fieldset', { class: 'kind' }, h('legend', null, t('people.kind')),
      radio('acc-kind', null, !start.admin, t('people.kindMember'), 'choice'),
      radio('acc-kind', 'admin', start.admin, t('people.kindAdmin'), 'choice'));

    const preset = select([...Object.keys(PRESETS), 'own'].map((k) => [k, t('people.preset.' + k)]), presetOf(start.access), {});
    const groups = new Map(), notes = new Map();

    const line = (a) => {
      const labelId = 'acc-l-' + a.id, noteId = 'acc-n-' + a.id;
      const note = h('span', { class: 'note', id: noteId, 'aria-live': 'polite' });
      const seg = h('div', { class: 'levels', role: 'radiogroup', 'aria-labelledby': labelId, 'aria-describedby': noteId },
        Array.from({ length: a.max + 1 }, (_, n) => radio('acc-' + a.id, n, (start.access[a.id] || 0) === n, levelWord(n), 'level')));
      groups.set(a.id, seg);
      notes.set(a.id, note);
      return h('li', { class: underSchools(a) ? 'sub' : null },
        h('div', { class: 'part' }, h('span', { id: labelId }, a.title),
          a.id === 'excel' ? h('span', { class: 'hint' }, t('people.excelHint')) : null,
          a.id === 'today' ? h('span', { class: 'hint' }, t('people.todayHint')) : null, note),
        seg);
    };

    const all = (n) => button(levelWord(n), {
      'aria-label': t('people.allTo', { level: levelWord(n) }),
      onclick: () => { AREAS.filter(underSchools).forEach((a) => check(a.id, n)); changed(); },
    });
    const schoolsLine = h('li', { class: 'schools' },
      h('div', { class: 'part' }, h('span', null, t('nav.schools')), h('span', { class: 'hint' }, t('people.perBranch'))),
      h('div', { class: 'allset', role: 'group', 'aria-label': t('people.setAll') }, h('span', { class: 'hint' }, t('people.setAll')), [0, 1, 2].map(all)));
    const items = [];
    let headed = false;
    for (const a of AREAS) {
      if (underSchools(a) && !headed) { headed = true; items.push(schoolsLine); }
      items.push(line(a));
    }

    const parts = h('div', { class: 'parts' },
      h('div', { class: 'preset' }, field(t('people.presetLabel'), preset, t('people.basics'))),
      h('ul', { class: 'acc', 'aria-label': t('people.partsLabel') }, items));
    const message = h('p', { class: 'msg bad', role: 'alert' });
    const summary = h('div', { class: 'summary-slot' });

    const check = (id, n) => { const r = groups.get(id).querySelector(`input[data-level="${n}"]`); if (r) r.checked = true; };
    const read = () => ({
      admin: kind.querySelector('input:checked').dataset.level === 'admin',
      access: Object.fromEntries(AREAS.map((a) => [a.id, Number(groups.get(a.id).querySelector('input:checked').dataset.level)]).filter(([, n]) => n)),
    });
    function show() {
      const now = read();
      parts.hidden = now.admin;
      if (top) top.hidden = now.admin; // with no list between them, one pair of buttons is enough
      preset.value = presetOf(now.access);
      for (const a of AREAS) {
        const text = sharedSentence(a.id, now.access);
        if (notes.get(a.id).textContent !== text) notes.get(a.id).textContent = text;
      }
    }
    function changed() { fill(summary); fill(message); show(); }

    preset.addEventListener('change', () => {
      const set = PRESETS[preset.value];
      if (set) AREAS.forEach((a) => check(a.id, set[a.id] || 0));
      changed();
    });

    const heading = h('h2', { tabindex: '-1' }, u ? t('people.editTitle', { name: u.name }) : t('people.invite'));
    const saveLabel = u ? t('people.save') : t('people.inviteSubmit');
    const actions = () => h('div', { class: 'actions' },
      h('button', { type: 'submit', class: 'btn primary' }, saveLabel),
      button(t('common.cancel'), { onclick: () => g.leave(close) }));

    const top = u ? actions() : null;
    const form = h('form', {
      method: 'post', novalidate: true, class: 'access panel',
      onsubmit: (e) => { e.preventDefault(); review(); },
    },
    heading,
    u ? h('p', { class: 'quiet' }, u.email) : h('div', { class: 'newperson' }, field(t('people.name'), name), field(t('people.email'), mail)),
    top,
    kind, h('p', { class: 'quiet adminnote' }, t('people.adminNote')), parts, message, actions(), summary);
    form.addEventListener('change', (e) => { if (e.target.type === 'radio') changed(); });
    form.addEventListener('input', (e) => { if (e.target === name || e.target === mail) fill(summary); });

    function close() {
      editor = null;
      fill(editBox);
      overview.hidden = false;
      (u ? listBox.querySelector(`[data-focus="access-${CSS.escape(u.id)}"]`) : toggle)?.focus();
    }

    // Before anything is sent: what will change, and a second look where it matters.
    function review() {
      if (busy) return;
      fill(summary); fill(message);
      if (!u) {
        const blank = [name, mail].filter((i) => !i.value.trim());
        if (blank.length) { fill(message, t('errors.fillAll')); blank.forEach((i) => invalid(i, message)); blank[0].focus(); return; }
      }
      const after = read();
      const lines = changesBetween(before, after);
      if (u && !lines.length) { fill(message, t('people.noChange')); message.scrollIntoView({ block: 'nearest' }); return; }
      const toAdmin = after.admin && !before?.admin;
      const toNothing = !after.admin && !Object.keys(after.access).length && !!before && (before.admin || Object.values(before.access).some(Boolean));
      const demoted = toNothing && before.admin; // meant, perhaps: say what happens rather than ask as if by mistake
      const warning = toAdmin ? t('people.askAdmin', { name: who() }) : toNothing ? t(demoted ? 'people.askDemoted' : 'people.askNothing', { name: who() }) : '';
      const label = toAdmin ? t('people.confirmAdmin') : toNothing && !demoted ? t('people.confirmNothing') : u ? t('people.confirmSave') : t('people.inviteSubmit');
      const error = h('p', { class: 'msg bad', role: 'alert' });
      const go = button(label, { class: 'primary' + (warning && !demoted ? ' danger' : ''), onclick: () => send(after, go, label, error) });
      const title = h('h3', { tabindex: '-1' }, u ? t('people.summaryTitle', { name: who() }) : t('people.summaryNew', { name: who() }));
      const shared = after.admin ? [] : Object.keys(SHARED).map((p) => sharedSentence(p, after.access)).filter(Boolean);
      const box = h('div', { class: 'summary' + (warning ? ' risky' : ''), role: 'group', 'aria-label': t('people.summaryLabel') },
        title,
        warning ? h('p', { class: 'warning', tabindex: '-1' }, warning) : null,
        h('ul', null, lines.map((l) => h('li', null, l))),
        shared.map((s) => h('p', { class: 'quiet' }, s)),
        error,
        h('div', { class: 'actions' }, go,
          button(t('people.back'), { onclick: back })));
      box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); back(); } });
      fill(summary, box);
      // focus starts on the text, never on the action
      (box.querySelector('.warning') || title).focus();
      box.scrollIntoView({ block: 'nearest' });
    }

    function back() {
      if (busy) return;
      fill(summary);
      [...form.querySelectorAll('[type=submit]')].find((b) => b.offsetParent)?.focus();
    }

    function changesBetween(was, now) {
      const out = [];
      if (now.admin) { if (!was?.admin) out.push(t('people.change.toAdmin')); return out; }
      if (was?.admin) out.push(t('people.change.fromAdmin'));
      const old = was && !was.admin ? was.access : {};
      for (const a of AREAS) {
        const from = old[a.id] || 0, to = now.access[a.id] || 0;
        if (from === to) continue;
        out.push(!was || was.admin ? t('people.change.new', { part: a.title, to: levelWord(to) })
          : t('people.change.line', { part: a.title, from: levelWord(from), to: levelWord(to) }));
      }
      if ((!was || was.admin) && !Object.keys(now.access).length) out.push(t('people.change.none'));
      return out;
    }

    async function send(after, go, label, error) {
      if (busy) return;
      busy = true; go.disabled = true; fill(go, t('common.saving')); fill(error);
      const person = who();
      const rights = after.admin ? { role: 'admin' } : { role: 'member', access: { ...after.access, today: after.access.today || 0 } };
      try {
        const r = u ? await api('/admin/users/update', { id: u.id, ...rights })
          : await api('/admin/users', { name: person, email: mail.value.trim(), ...rights });
        busy = false;
        people = r.users;
        if (editor !== form) return;
        g.done();
        draw();
        close();
        if (u) toast(t('people.doneAccess', { name: person }));
        else showLink(person, r.invite);
      } catch (err) {
        busy = false;
        // someone else may have changed this person: fetch the current state
        try { people = (await api('/admin/users')).users; draw(); } catch { /* keep the old list */ }
        go.disabled = false; fill(go, label);
        fill(error, msg(err));
        if (!u && (err.code === 'name')) invalid(name, error);
        if (!u && (err.code === 'email' || err.code === 'exists')) invalid(mail, error);
      }
    }

    editor = form;
    fill(editBox, form);
    overview.hidden = true;
    show();
    const g = guard(form, close); // menu, Back, Escape and Cancel ask before anything chosen is lost
    heading.focus();
  }

  async function load() {
    fill(listBox, loading(t('people.title'), 4));
    try { people = (await api('/admin/users')).users; draw(); }
    catch (e) { fill(listBox, problem(msg(e), load)); }
  }

  function row(u) {
    const self = u.id === ctx.user.id;
    const last = u.role === 'admin' && u.active && u.ready && admins().length === 1;
    const blocked = self || last;
    const reason = self ? t('people.reasonSelf') : last ? t('people.reasonLast') : '';
    const st = stateOf(u);
    const isOpen = open && open.id === u.id;
    // Blocked actions stay in the tab order, so a keyboard user hears the reason; they do nothing.
    const act = (kind, label, extra = {}, run) => {
      const stop = blocked && kind !== 'restore';
      return button(label, {
        'data-focus': `${kind}-${u.id}`, 'aria-describedby': reason ? `why-${u.id}` : null, 'aria-disabled': stop ? 'true' : null, disabled: busy || null,
        'aria-label': t('people.actFor', { action: label, name: u.name }),
        onclick: () => { if (stop) return; if (run) return run(); open = { id: u.id, kind }; refocus = `q-${u.id}`; draw(); },
        ...extra,
      });
    };

    const actions = h('div', { class: 'acts' },
      act('access', t('people.changeAccess'), {}, () => openEditor(u)),
      act('link', t('people.newLink')),
      u.active ? act('remove', t('people.remove'), { class: 'danger' }) : act('restore', t('people.restore')));

    return h('li', { class: 'person' },
      h('div', { class: 'who' },
        h('b', { dir: 'auto' }, u.name),
        h('span', { class: 'quiet' }, u.email)),
      h('span', { class: 'can' }, summaryLine(u)),
      h('span', { class: 'state' }, tag(st.text, st.tone)),
      actions,
      reason ? h('p', { class: 'reason', id: `why-${u.id}` }, reason) : null,
      isOpen ? confirmBox(u) : null);
  }

  function confirmBox(u) {
    const kind = open.kind, name = u.name;
    const text = { link: t('people.askLink', { name }), remove: t('people.askRemove', { name }), restore: t('people.askRestore', { name }) }[kind];
    const label = { link: t('people.confirmLink'), remove: t('people.confirmRemove'), restore: t('people.confirmRestore') }[kind];
    const done = { link: t('people.doneLink'), remove: t('people.doneRemove'), restore: t('people.doneRestore') }[kind];
    const send = async () => {
      const body = { id: u.id };
      if (kind === 'link') body.invite = true;
      if (kind === 'remove') body.active = false;
      if (kind === 'restore') body.active = true;
      busy = true; open.error = ''; draw();
      try {
        const r = await api('/admin/users/update', body);
        people = r.users;
        open = null; busy = false;
        const target = people.find((x) => x.id === u.id) || u;
        refocus = `${kind === 'remove' ? 'restore' : kind === 'restore' ? 'remove' : kind}-${u.id}`;
        draw();
        if (r.invite) showLink(target.name, r.invite);
        toast(done);
      } catch (err) {
        // someone else may have changed this person: fetch the current state before showing the error
        try { people = (await api('/admin/users')).users; } catch { /* keep the old list */ }
        busy = false; if (open) { open.error = msg(err); refocus = `q-${u.id}`; }
        draw();
      }
    };
    const cancel = () => { const k = open.kind; open = null; refocus = `${k}-${u.id}`; draw(); };
    return h('div', { class: 'confirm', role: 'group', 'aria-label': label, onkeydown: (e) => { if (e.key === 'Escape' && !busy) { e.preventDefault(); cancel(); } } },
      h('p', { tabindex: '-1', 'data-focus': `q-${u.id}` }, text), // focus starts on the question, never on the action
      open.error ? h('p', { class: 'msg bad', role: 'alert' }, open.error) : null,
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn primary' + (kind === 'remove' ? ' danger' : ''), 'data-focus': `confirm-${u.id}`, disabled: busy || null, onclick: send }, busy ? t('common.saving') : label),
        button(t('common.cancel'), { 'data-focus': `cancel-${u.id}`, onclick: cancel })));
  }

  function draw() {
    if (!people) return;
    const n = people.length;
    fill(listBox,
      h('h2', null, t('people.listTitle', { n })),
      n ? h('ul', { class: 'people' }, people.map(row)) : empty(t('people.none')));
    if (refocus) { listBox.querySelector(`[data-focus="${CSS.escape(refocus)}"]`)?.focus(); refocus = null; }
  }

  load();
}
