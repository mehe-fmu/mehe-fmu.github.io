// People: who can sign in, invitations, sign-in links, access. Administrators only.
// The invitation code is shown once, in the page, and is never stored or logged.
import { api } from '../api.js';
import { h, fill, button, field, select, toast, invalid, problem, loading, empty, guard } from '../ui.js';
import { t, addWords } from '../words.js';
import words from '../words/people.js';

addWords(words);
export const needs = [];
export const css = ['people'];

const ROLES = ['admin', 'viewer'];
const msg = (e) => e?.text || t('states.error');
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function render(el, ctx) {
  let people = null;      // the list from the server
  let open = null;        // the one confirmation open: { id, kind, role, error }
  let busy = false;       // a change is being sent
  let refocus = null;     // data-focus value to return the keyboard to after a redraw

  const linkBox = h('section', { class: 'linkbox', hidden: true, 'aria-live': 'polite' });
  const listBox = h('section', { class: 'list' });
  // The invitation form keeps what was typed: menu, Back, Escape and Cancel ask first.
  let typed = null;
  const closeInvite = () => { addBox.hidden = true; toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); };
  const addBox = h('section', { class: 'invite', id: 'invite-form', hidden: true }, h('h2', { tabindex: '-1' }, t('people.invite')), addForm());
  typed = guard(addBox, closeInvite);
  const toggle = h('button', { type: 'button', class: 'btn', 'aria-expanded': 'false', 'aria-controls': 'invite-form' }, t('people.invite'));
  toggle.addEventListener('click', () => {
    if (!addBox.hidden) { typed.leave(closeInvite); return; }
    addBox.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    addBox.querySelector('h2').focus();
  });
  const rolesBox = h('section', null, h('h2', null, t('people.rolesTitle')), rolesTable());

  el.append(h('h1', null, t('people.title')), h('p', { class: 'quiet' }, t('people.intro')),
    h('div', { class: 'invite-bar' }, toggle), addBox, linkBox, listBox, rolesBox);
  ctx.onLeave(() => { fill(linkBox); linkBox.hidden = true; }); // the link does not stay on screen after leaving

  const admins = () => (people || []).filter((u) => u.role === 'admin' && u.active && u.ready);

  function stateOf(u) {
    if (!u.active) return { cls: 'bad', text: t('people.state.removed') };
    if (u.ready) return { cls: '', text: t('people.state.active') };
    if (u.invited) return { cls: '', text: t('people.state.invited', { date: day(u.invited) }) };
    return { cls: 'warn', text: t('people.state.expired') };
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
      h('div', { class: 'actions' }, button(t('people.done'), { onclick: () => { fill(linkBox); linkBox.hidden = true; addBox.querySelector('h2').focus(); } })));
    linkBox.hidden = false;
    linkBox.querySelector('h2').focus();
  }

  function addForm() {
    const name = h('input', { type: 'text', autocomplete: 'off', required: true, maxlength: 80 });
    const mail = h('input', { type: 'email', autocomplete: 'off', required: true, maxlength: 200 });
    const role = select(ROLES.map((r) => [r, t('people.roles.' + r)]), 'viewer');
    const message = h('p', { class: 'msg bad', role: 'alert' });
    const go = h('button', { type: 'submit', class: 'btn primary' }, t('people.inviteSubmit'));
    return h('form', {
      method: 'post', novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault();
        if (go.disabled) return;
        fill(message);
        const blank = [name, mail].filter((i) => !i.value.trim());
        if (blank.length) { fill(message, t('errors.fillAll')); blank.forEach((i) => invalid(i, message)); blank[0].focus(); return; }
        go.disabled = true; fill(go, t('common.saving'));
        try {
          const r = await api('/admin/users', { name: name.value.trim(), email: mail.value.trim(), role: role.value });
          people = r.users;
          const who = name.value.trim();
          name.value = mail.value = ''; role.value = 'viewer';
          typed?.done();
          showLink(who, r.invite);
          draw();
        } catch (err) {
          fill(message, msg(err));
          if (err.code === 'name') invalid(name, message);
          if (err.code === 'email' || err.code === 'exists') invalid(mail, message);
          if (err.code === 'role_name') invalid(role, message);
        }
        go.disabled = false; fill(go, t('people.inviteSubmit'));
      },
    }, field(t('people.name'), name), field(t('people.email'), mail), field(t('people.role'), role), message,
    h('div', { class: 'actions' }, go, button(t('common.cancel'), { onclick: () => typed.leave(closeInvite) })));
  }

  function rolesTable() {
    const yes = t('people.yes'), no = t('people.no');
    const rows = [['see', 1, 1], ['phones', 1, 1], ['edit', 1, 0], ['activity', 1, 0], ['manage', 1, 0]];
    return h('div', { class: 'table-wrap' }, h('table', { class: 'matrix' },
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, t('people.what')), h('th', { scope: 'col' }, t('people.roles.admin')), h('th', { scope: 'col' }, t('people.roles.viewer')))),
      h('tbody', null, rows.map(([k, a, v]) => h('tr', null, h('th', { scope: 'row' }, t('people.can.' + k)), h('td', null, a ? yes : no), h('td', null, v ? yes : no))))));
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
    const reason = [self && t('people.reasonSelf'), last && t('people.reasonLast')].filter(Boolean).join(' ');
    const st = stateOf(u);
    const isOpen = open && open.id === u.id;
    // Blocked actions stay in the tab order, so a keyboard user hears the reason; they do nothing.
    const act = (kind, label, extra = {}) => {
      const stop = blocked && kind !== 'restore';
      return button(label, {
        'data-focus': `${kind}-${u.id}`, 'aria-describedby': reason ? `why-${u.id}` : null, 'aria-disabled': stop ? 'true' : null, disabled: busy || null,
        onclick: () => { if (stop) return; open = { id: u.id, kind, role: u.role === 'admin' ? 'viewer' : 'admin' }; refocus = `q-${u.id}`; draw(); },
        ...extra,
      });
    };

    const actions = h('div', { class: 'acts' },
      act('role', t('people.changeRole')),
      act('link', t('people.newLink')),
      u.active ? act('remove', t('people.remove'), { class: 'danger' }) : act('restore', t('people.restore')));

    return h('li', { class: 'person' },
      h('div', { class: 'who' },
        h('b', { dir: 'auto' }, u.name),
        h('span', { class: 'quiet' }, u.email),
        h('span', { class: 'meta' }, t('people.roles.' + u.role)),
        h('span', { class: 'meta ' + st.cls }, st.text),
        reason ? h('span', { class: 'reason', id: `why-${u.id}` }, reason) : null),
      actions,
      isOpen ? confirmBox(u) : null);
  }

  function confirmBox(u) {
    const kind = open.kind, name = u.name;
    const sameRole = kind === 'role' && open.role === u.role;
    const text = {
      role: open.role === 'admin' ? t('people.askRoleAdmin', { name }) : t('people.askRoleViewer', { name }),
      link: t('people.askLink', { name }),
      remove: t('people.askRemove', { name }),
      restore: t('people.askRestore', { name }),
    }[kind];
    const label = { role: t('people.confirmRole'), link: t('people.confirmLink'), remove: t('people.confirmRemove'), restore: t('people.confirmRestore') }[kind];
    const done = { role: t('people.doneRole'), link: t('people.doneLink'), remove: t('people.doneRemove'), restore: t('people.doneRestore') }[kind];
    const send = async () => {
      const body = { id: u.id };
      if (kind === 'role') body.role = open.role;
      if (kind === 'link') body.invite = true;
      if (kind === 'remove') body.active = false;
      if (kind === 'restore') body.active = true;
      busy = true; open.error = ''; draw();
      try {
        const r = await api('/admin/users/update', body);
        people = r.users;
        open = null; busy = false;
        const target = people.find((x) => x.id === u.id) || u;
        if (r.invite) showLink(target.name, r.invite);
        toast(done);
        refocus = `${kind}-${u.id}`;
        draw();
      } catch (err) {
        // someone else may have changed this person: fetch the current state before showing the error
        try { people = (await api('/admin/users')).users; } catch { /* keep the old list */ }
        busy = false; if (open) { open.error = msg(err); refocus = `q-${u.id}`; }
        draw();
      }
    };
    const cancel = () => { const k = open.kind; open = null; refocus = `${k}-${u.id}`; draw(); };
    const roleSel = kind === 'role'
      ? field(t('people.newRole'), select(ROLES.map((r) => [r, t('people.roles.' + r)]), open.role, {
        'data-focus': `rolesel-${u.id}`,
        onchange: (e) => { open.role = e.target.value; refocus = `rolesel-${u.id}`; draw(); },
      }))
      : null;
    return h('div', { class: 'confirm', role: 'group', 'aria-label': label },
      roleSel,
      h('p', { tabindex: '-1', 'data-focus': `q-${u.id}` }, text), // focus starts on the question, never on the action
      open.error ? h('p', { class: 'msg bad', role: 'alert' }, open.error) : null,
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn primary' + (kind === 'remove' ? ' danger' : ''), 'data-focus': `confirm-${u.id}`, disabled: busy || sameRole || null, onclick: send }, busy ? t('common.saving') : label),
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
