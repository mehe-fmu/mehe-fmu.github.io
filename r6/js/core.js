// Start, sign-in screens, the shell and the router.
import { api, session, whenSignedOut, lockSends } from './api.js';
import * as store from './store.js';
import { h, add, fill, arabic, button, field, loading, problem, empty, toast, toastRegion, clearToast, releaseToast, uncover, invalid, drafts, unsaved } from './ui.js';
import { t } from './words.js';
import { icon, emblem, logo } from './look.js';

// Never run inside another site's frame.
if (window.top !== window.self) throw new Error('framed');

const app = document.getElementById('app');
const OFFLINE_LIMIT = 24 * 3600000; // how long a saved copy may be opened without reaching the server
let user = null, until = 0, cleanup = [], shell = null, routeNo = 0;
let shown = 0, returning = false; // the number of the history entry on screen; going back to it
let interrupted = null; // what was being typed when the session ended, with the id of who typed it
let current = null; // the page on screen, so that a page with its own sub-addresses is not drawn again
const ME_EVERY = 5 * 60000; // how often the person's access is read again while they stay signed in
let askedMe = 0, askingMe = null;
let stale = false; // the access changed while something was being typed: the menu and page are drawn again later
let heldOpen = false; // a form of the page without a guard is kept: only leaving or reloading ends it

const view = (file) => () => import(`./views/${file}.js`);
// A page may name its own style files; each is loaded once, before the page is drawn.
const styles = new Map();
const style = (name) => {
  if (!styles.has(name)) styles.set(name, new Promise((ok) => document.head.append(h('link', { rel: 'stylesheet', href: new URL(`../css/${name}.css`, import.meta.url).href, onload: ok, onerror: ok }))));
  return styles.get(name);
};
// Menu, grouped by task. Each entry: page, words, loader, area that must be visible to the person ('admin': administrators).
const NAV = [
  [null, [['today', 'nav.today', view('today'), 'today']]],
  ['nav.works', [['tracker', 'nav.tracker', view('tracker'), 'tracker'], ['lots', 'nav.lots', view('lots'), 'lots']]],
  ['schools', [['list', 'nav.list', view('list')]]], // "Schools": all schools and the five groups, opened and closed
  [null, [['map', 'nav.map', view('map'), 'map']]],
  ['nav.planning', [['priorities', 'nav.priorities', view('priorities'), 'priorities'], ['funding', 'nav.funding', view('funding'), 'funding'], ['needs', 'nav.needs', view('needs'), 'equipment']]],
  ['nav.data', [['gaps', 'nav.gaps', view('gaps'), 'gaps'], ['imports', 'nav.imports', view('imports'), 'excel'], ['people', 'nav.people', view('people'), 'admin'], ['activity', 'nav.activity', view('activity'), 'admin']]],
];
const ICON = { today: 'today', tracker: 'tracker', lots: 'lots', list: 'schools', map: 'map', priorities: 'prio', funding: 'fund', needs: 'needs', gaps: 'gaps', imports: 'xls', people: 'people', activity: 'act' };
// Pages reached from elsewhere than the menu.
const OTHER = { school: ['tracker.school', view('school'), 'list'], account: ['account.title', view('account'), ''], branch: ['nav.schools', view('branch'), ''] };
// The level of this area that lets a page show its editing. The list, people and activity: administrators.
const EDITS = { today: 'tracker', tracker: 'tracker', lots: 'lots', priorities: 'priorities', funding: 'funding', gaps: 'gaps', imports: 'excel' };
const isAdmin = () => user.role === 'admin';
const may = (area) => !area || (area === 'admin' ? isAdmin() : store.can(area));
const home = () => (store.can('today') ? '#/today' : store.can('tracker') ? '#/tracker' : '#/list');
// A group of the menu opens the tab this person used last there, else the first one they may see.
const tabsOf = (group) => group.tabs.filter((tab) => store.can(tab.area));
const tabKey = (group) => 'fmu.tab.' + user.id + '.' + group.id;
function groupHref(group) {
  const tabs = tabsOf(group);
  let last = null;
  try { last = localStorage.getItem(tabKey(group)); } catch { /* the first one */ }
  return '#/branch/' + (tabs.find((tab) => tab.id === last) || tabs[0]).id;
}
function rememberTab(group, tab) {
  try { localStorage.setItem(tabKey(group), tab); } catch { /* not remembered */ }
  document.querySelectorAll('[data-nav="group/' + group.id + '"]').forEach((a) => a.setAttribute('href', groupHref(group)));
}
const OPEN = 'fmu.schoolsOpen';
const schoolsOpen = () => { try { return localStorage.getItem(OPEN) !== 'no'; } catch { return true; } };
const stamp = (v) => (typeof v === 'number' ? v : Date.parse(v) || 0);
const stillGood = (u) => !!u && (!u.until || u.until > Date.now()) && Date.now() - (u.checked || 0) < OFFLINE_LIMIT;

// The page may only talk to the one server named in config.js and in the security line of index.html.
function misconfigured() {
  if (window.FMU_FETCH) return false; // the local test page
  try {
    const allowed = /connect-src ([^;"]+)/.exec(document.querySelector('meta[http-equiv="Content-Security-Policy"]').content)[1].trim();
    return !window.WORKER_URL || new URL(window.WORKER_URL).origin !== allowed;
  } catch { return true; }
}

function leavePage() {
  routeNo++;
  current = null;
  cleanup.forEach((fn) => fn()); cleanup = [];
  releaseToast(); // an Undo shown inside a panel stays
  document.querySelectorAll('dialog').forEach((d) => d.remove());
  drafts.take = null; // a removed panel has nothing left to hand over, to anyone
}

// ---- signed-out screens
function card(title, intro, ...rest) {
  leavePage(); shell = null;
  document.title = title + ' · MEHE FMU';
  const head = h('h1', { tabindex: '-1' }, title);
  fill(app, h('main', { class: 'gate' }, logo(), h('p', { class: 'unit' }, t('look.unit')), h('p', { class: 'sub quiet' }, t('look.dashboard')), head, intro ? h('p', { class: 'sub quiet' }, intro) : null, ...rest));
  app.removeAttribute('aria-busy');
  return head;
}

// A form that shows its own errors and cannot be sent twice. empty: what to say when a field is left empty.
function form(fields, label, busy, send, empty) {
  const msg = h('p', { class: 'msg bad', role: 'alert' });
  const go = h('button', { type: 'submit', class: 'btn primary wide' }, label);
  return h('form', {
    method: 'post', novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      const el = e.currentTarget, inputs = [...el.querySelectorAll('input[required]')];
      const blank = inputs.filter((i) => !i.value);
      if (blank.length) { fill(msg, empty || t('errors.fillAll')); blank.forEach((i) => invalid(i, msg)); blank[0].focus(); return; }
      go.disabled = true; fill(go, busy); fill(msg);
      try { await send(); } catch (err) {
        fill(msg, err.text || t('errors.server'));
        const bad = inputs.filter((i) => (err.code === 'login' ? i.type !== 'checkbox' : err.code?.startsWith(i.type)));
        bad.forEach((i) => invalid(i, msg));
      }
      go.disabled = false; fill(go, label);
    },
  }, fields, msg, go);
}
const input = (type, autocomplete, props = {}) => h('input', { type, autocomplete, required: true, ...props });
const keepBox = () => {
  const box = h('input', { type: 'checkbox' });
  return { box, row: h('label', { class: 'check' }, box, h('span', null, t('signin.keep'))) };
};
const sent = async (path, body, keep) => enter(await api(path, body), keep.box.checked);

function signIn(note) {
  const email = input('email', 'username'), password = input('password', 'current-password'), keep = keepBox();
  const head = card(t('signin.title'), note || t('signin.hint'),
    form([field(t('signin.email'), email), field(t('signin.password'), password), keep.row], t('signin.submit'), t('signin.submitting'),
      () => sent('/login', { email: email.value, password: password.value }, keep), t('errors.emptySignIn')),
    h('p', { class: 'quiet small' }, t('signin.noAccess')));
  head.classList.add('sr'); // the button below says it; the heading stays for screen readers
  email.focus();
}

function setUp() {
  const key = input('password', 'off'), email = input('email', 'username'), name = input('text', 'name'), password = input('password', 'new-password'), keep = keepBox();
  card(t('setup.title'), t('setup.text'),
    form([field(t('setup.key'), key), field(t('setup.email'), email), field(t('setup.name'), name), field(t('setup.password'), password, t('setup.passwordHint')), keep.row],
      t('setup.submit'), t('setup.submitting'),
      () => sent('/setup', { key: key.value, email: email.value, name: name.value, password: password.value }, keep)));
  key.focus();
}

async function invitation(code) {
  card(t('invite.title'), null, loading(t('invite.title'), 2));
  let person;
  try { person = (await api('/invite', { invite: code })).user; } catch (e) {
    card(t('invite.title'), null, problem(e.text, () => invitation(code)), button(t('signin.submit'), { onclick: () => { history.replaceState(null, '', location.pathname + location.search); signIn(); } }));
    return;
  }
  const who = input('email', 'username', { value: person.email, readonly: true }), password = input('password', 'new-password'), keep = keepBox();
  card(t('invite.title'), t('invite.text'),
    form([field(t('signin.email'), who), field(t('invite.password'), password, t('invite.passwordHint')), keep.row], t('invite.submit'), t('invite.submitting'),
      async () => { const r = await api('/invite/accept', { invite: code, password: password.value }); history.replaceState(null, '', location.pathname + location.search); await enter(r, keep.box.checked); }));
  password.focus();
}

async function signOut(note, expired) {
  const draft = expired ? drafts.take?.() : null;
  // Kept only for the person who typed it, and only across an ended session: signing out drops it.
  if (draft && user && draft.owner === user.id) interrupted = { userId: draft.owner, hash: location.hash, draft };
  else if (!expired) interrupted = null;
  leavePage();
  session.clear(); user = null; until = 0; shell = null; unstale(); clearToast();
  fill(app);
  await store.wipe();
  history.replaceState(null, '', location.pathname + location.search);
  signIn(note || t('signin.signedOut'));
}

// ---- signed in
// reply: what the server sends at sign-in, or { user } after a reload. keep is only given at sign-in.
async function enter(reply, keep, offline) {
  const before = session.user;
  if (reply.token) session.start(reply.token, keep);
  user = reply.user;
  if (reply.documents !== undefined) user.documents = reply.documents; // kept with the user, also for a start without the server
  until = stamp(reply.until) || (reply.token ? 0 : before?.until || 0);
  session.user = { ...user, until, checked: offline ? before.checked : Date.now() };
  askedMe = offline ? 0 : Date.now();
  unstale();
  await store.start(user);
  buildShell();
  const back = interrupted?.userId === user.id ? interrupted : null;
  interrupted = null;
  if (back) history.replaceState(null, '', back.hash || home());
  else if (!location.hash || location.hash.startsWith('#/invite')) history.replaceState(null, '', home());
  await route(true);
  if (back?.draft.reopen) await back.draft.reopen();
  else if (back?.draft.key) (await import('./views/record.js')).openRecord(back.draft.key, null, back.draft);
}

// ---- access that changes while signed in
// refused: the server has just refused a file, so it is asked at once; otherwise at most every few minutes.
function checkAccess(refused) {
  if (askingMe || !user || !shell) return;
  if (!refused && Date.now() - askedMe < ME_EVERY) return;
  askedMe = Date.now();
  askingMe = readAccess().finally(() => { askingMe = null; });
}
async function readAccess() {
  const token = session.token;
  const same = () => !!user && session.token === token;
  let me;
  // Without an answer nobody is signed out and nothing is erased. A removed account: the request itself signs out.
  try { me = await api('/me'); } catch { return; }
  if (!same() || me.user?.id !== user.id || store.accessKey(me.user) === store.accessKey()) return;

  const panels = [...document.querySelectorAll('dialog[open]')], form = heldForm();
  clearToast();
  if (!panels.length && !form) {
    // Everything read under the old access goes, from the screen, from memory and from this computer.
    leavePage(); shell = null; fill(app);
    await store.wipe();
    if (same()) await enter({ user: me.user, documents: me.documents });
    return;
  }
  // Something is open for typing: it stays with its text, nothing more is sent from it, and the rest of the page goes.
  stale = true;
  lockSends(true);
  heldOpen = !!form && !unsaved();
  cleanup.forEach((fn) => fn()); cleanup = []; // the old page is no longer drawn again
  routeNo++; current = null;
  form?.querySelector(':scope > h2 + p.quiet')?.remove(); // People: the mail address of the person being changed
  fill(shell.main, staleNote(), form);
  for (const panel of panels) {
    if (panel.querySelector('.stale')) continue;
    const head = panel.querySelector('.panel-head') || panel.querySelector('h2');
    head ? head.after(staleNote()) : panel.prepend(staleNote());
  }
  await store.wipe();
  if (!same()) return;
  user = { ...me.user, documents: me.documents };
  session.user = { ...user, until, checked: Date.now() };
  await store.start(user);
}
// The part of the page that holds typed text, if any: a guarded form, the password form, or weights on trial.
function heldForm() {
  const g = unsaved(), main = shell.main;
  if (g && main.contains(g.box)) return g.box.closest('.bulk') || g.box;
  const password = [...main.querySelectorAll('input[type=password]')].find((i) => i.value);
  return password?.form || main.querySelector('.shared [data-focus=save]')?.closest('.shared').parentElement || null;
}
const staleNote = () => h('div', { class: 'empty stale', role: 'alert' }, h('p', null, t('errors.stale')), button(t('states.reload'), { onclick: () => location.reload() }));
function unstale() { stale = false; heldOpen = false; lockSends(false); }
// While stale, one check before any form's own code: nothing is saved, and the panel or form says so again.
const HARMLESS = ['common.cancel', 'common.close', 'panel.keep', 'panel.discard', 'states.reload'];
for (const type of ['submit', 'click', 'change']) {
  document.addEventListener(type, (e) => {
    const place = stale && e.target.closest?.('dialog, #main');
    if (!place) return;
    if (type === 'click') {
      const pressed = e.target.closest('button');
      if (!pressed || HARMLESS.some((key) => pressed.textContent.trim() === t(key))) return;
    }
    e.preventDefault(); e.stopPropagation();
    const note = place.querySelector('.stale');
    if (type !== 'change' && note) { fill(note.firstChild, t('errors.stale')); note.scrollIntoView({ block: 'nearest' }); }
  }, true);
}
// Once nothing typed is left open, the menu and page are drawn under the new access.
for (const type of ['click', 'close', 'keydown']) {
  document.addEventListener(type, () => {
    if (stale) setTimeout(() => {
      if (!stale || !shell || heldOpen || document.querySelector('dialog[open]') || unsaved()) return;
      leavePage(); unstale(); clearToast(); buildShell(); route(true);
    });
  }, true);
}
store.on('refused', () => checkAccess(true));
store.on('check', () => checkAccess(false));

const link = ([id, key]) => h('a', { href: '#/' + id, 'data-nav': id }, icon(ICON[id]), h('span', null, t(key)));
// "Schools": a button that opens and closes the list of all schools and of the branches. The choice is remembered.
function schoolsGroup(id) {
  const kids = h('div', { class: 'kids', id, hidden: !schoolsOpen() }, link(['list', 'nav.allSchools']),
    h('div', { class: 'branches' }, store.GROUPS.filter((g) => tabsOf(g).length).map((g) => h('a', { href: groupHref(g), 'data-nav': 'group/' + g.id }, g.title))));
  const toggle = h('button', { type: 'button', class: 'schools-toggle', 'aria-expanded': String(!kids.hidden), 'aria-controls': id, onclick: () => {
    const open = kids.hidden;
    try { localStorage.setItem(OPEN, open ? 'yes' : 'no'); } catch { /* not remembered */ }
    document.querySelectorAll('.schools-toggle').forEach((b) => { b.setAttribute('aria-expanded', String(open)); document.getElementById(b.getAttribute('aria-controls')).hidden = !open; });
  } }, t('nav.schools'), h('span', { class: 'chevron', 'aria-hidden': 'true' }));
  return h('div', { class: 'group' }, toggle, kids);
}
const groups = (where) => NAV.map(([title, items]) => {
  if (title === 'schools') return schoolsGroup('schools-' + where);
  const shown = items.filter((i) => may(i[3]));
  return shown.length ? h('div', { class: 'group' }, title ? h('p', { class: 'group-title' }, t(title)) : null, shown.map(link)) : null;
});
// Signing out asks first, like every other way of leaving a form.
function askSignOut() {
  const form = unsaved();
  if (form) form.leave(askSignOut); else signOut();
}

// "Find any school by name or CERD", on every page. It needs only the basics (the school list).
let unfind = null;
const keys = new WeakMap(); // school -> its name and number, folded once
function finder(header, main, opener) {
  let found = [], at = 0, failed = '';
  const box = h('input', { type: 'search', role: 'combobox', 'aria-label': t('look.find'), 'aria-expanded': 'false', 'aria-controls': 'find-results', 'aria-autocomplete': 'list', placeholder: t('look.find'), autocomplete: 'off', spellcheck: 'false', dir: 'auto', enterkeyhint: 'go' });
  const list = h('ul', { id: 'find-results', role: 'listbox', 'aria-label': t('look.find') });
  const note = h('p', { 'aria-hidden': 'true' }), said = h('span', { class: 'sr', role: 'status' });
  const drop = h('div', { class: 'find-list', hidden: true }, list, note);
  const wrap = h('div', { class: 'find', role: 'search' }, box, drop, said);
  const say = (text) => { fill(note, text); note.hidden = !text; if (said.textContent !== text) fill(said, text); };
  const close = () => { drop.hidden = true; box.setAttribute('aria-expanded', 'false'); box.removeAttribute('aria-activedescendant'); fill(said); };
  const mark = () => {
    [...list.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === at)));
    const on = list.children[at];
    on ? box.setAttribute('aria-activedescendant', on.id) : box.removeAttribute('aria-activedescendant');
    on?.scrollIntoView({ block: 'nearest' });
  };
  function go(school) {
    const hash = '#/school/' + encodeURIComponent(school.cerd);
    box.value = ''; close(); header.classList.remove('searching'); box.blur();
    if (location.hash === hash) main.focus(); else location.hash = hash;
  }
  function draw() {
    const q = store.fold(box.value).trim();
    if (!q || document.activeElement !== box) return close();
    const ready = store.loaded('facts');
    const all = [...store.schoolsById().values()].map((s) => {
      let key = keys.get(s);
      if (key === undefined) keys.set(s, (key = store.fold(s.name)));
      return { s, rank: s.cerd === q ? 0 : s.cerd.startsWith(q) || key.startsWith(q) ? 1 : (s.cerd + ' ' + key).includes(q) ? 2 : 3 };
    }).filter((x) => x.rank < 3).sort((a, b) => a.rank - b.rank || store.compare(a.s.name, b.s.name));
    found = all.slice(0, 8).map((x) => x.s);
    at = Math.min(at, Math.max(0, found.length - 1));
    fill(list, found.map((s, i) => h('li', { id: 'find-' + i, role: 'option', onclick: () => go(s), onpointerdown: (e) => e.preventDefault() },
      s.name ? arabic(s.name, 'b') : null, h('small', null, t('tracker.cerd', { cerd: s.cerd }), s.caza ? [', ', arabic(s.caza)] : null))));
    say(all.length > 8 ? t('look.foundMore', { shown: 8, n: all.length }) : !ready ? failed || t('look.findWait') : all.length ? t('look.found', { n: all.length }) : t('look.findNone'));
    note.classList.toggle('sr', ready && all.length > 0 && all.length <= 8);
    drop.hidden = false; box.setAttribute('aria-expanded', 'true');
    mark();
  }
  const fetchSchools = () => { failed = ''; store.load(['facts']).then(draw).catch((e) => { failed = t(e.code === 'offline' ? 'errors.offline' : 'states.error'); draw(); }); };
  box.addEventListener('focus', fetchSchools);
  box.addEventListener('input', () => { at = 0; draw(); });
  box.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (drop.hidden) return draw();
      if (found.length) { at = (at + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length; mark(); }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!drop.hidden && found[at]) go(found[at]); else draw();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (!drop.hidden) return close();
      box.value = '';
      if (header.classList.contains('searching')) { header.classList.remove('searching'); opener.setAttribute('aria-expanded', 'false'); opener.focus(); }
    }
  });
  wrap.addEventListener('focusout', (e) => {
    if (wrap.contains(e.relatedTarget)) return;
    close();
    if (!box.value && e.relatedTarget !== opener) { header.classList.remove('searching'); opener.setAttribute('aria-expanded', 'false'); }
  });
  opener.addEventListener('click', () => {
    const open = header.classList.toggle('searching');
    opener.setAttribute('aria-expanded', String(open));
    if (open) box.focus(); else { box.value = ''; close(); }
  });
  unfind?.();
  unfind = store.on('change', () => { if (!drop.hidden) draw(); });
  return wrap;
}
const brand = () => h('div', { class: 'brand' }, emblem(), h('span', null, h('b', null, 'FMU'), h('span', null, t('look.unit'))));
const initials = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] || '').join('\u200c').toUpperCase();

function buildShell() {
  const userMenu = h('div', { class: 'menu user-menu', id: 'user-menu', popover: 'auto' },
    h('p', null, h('b', { dir: 'auto' }, user.name), h('span', { class: 'quiet' }, user.email), h('span', { class: 'quiet' }, t('people.roles.' + user.role))),
    h('p', null, h('a', { href: '#/account', onclick: () => userMenu.hidePopover() }, t('account.title'))),
    button(t('common.signOut'), { class: 'wide', onclick: () => { userMenu.hidePopover(); askSignOut(); } }));
  const more = h('div', { class: 'menu more-menu', id: 'more-menu', popover: 'auto' }, h('nav', { 'aria-label': t('nav.menu') }, groups('more')));
  more.addEventListener('click', (e) => { if (e.target.closest('a')) more.hidePopover(); });
  const main = h('main', { id: 'main', tabindex: '-1' });
  const banner = h('p', { class: 'banner', role: 'status', hidden: true }, t('states.offline'));
  const checked = h('span', { class: 'checked' });
  shell = { main, banner, checked };
  const opener = h('button', { type: 'button', class: 'find-open', 'aria-label': t('look.findShort'), 'aria-expanded': 'false' }, icon('search'));
  const header = h('header', { class: 'top' });
  add(header, [brand(), finder(header, main, opener), checked, opener,
    h('button', { type: 'button', class: 'user', popovertarget: 'user-menu', 'aria-label': t('nav.signedInAs', { name: user.name }) },
      h('span', { class: 'name', dir: 'auto' }, user.name), h('span', { class: 'av', 'aria-hidden': 'true' }, initials(user.name)))]);
  fill(app,
    h('a', { class: 'skip', href: '#main', onclick: (e) => { e.preventDefault(); main.focus(); } }, t('nav.skip')),
    h('aside', { class: 'side' }, brand(), h('nav', { 'aria-label': t('nav.menu') }, groups('side'))),
    header,
    banner, main, userMenu, more,
    h('nav', { class: 'bottom', 'aria-label': t('nav.menu') },
      store.can('today') ? link(['today', 'nav.today']) : null, store.can('tracker') ? link(['tracker', 'nav.tracker']) : null, link(['list', 'nav.schools']),
      h('button', { type: 'button', popovertarget: 'more-menu' }, icon('menu'), h('span', null, t('nav.menu')))));
  app.removeAttribute('aria-busy');
  toastRegion();
}

function status() {
  if (!shell) return;
  if (store.state.checkedAt && !store.state.offline) session.user = { ...user, until, checked: store.state.checkedAt };
  // Without the server, a saved copy is not shown for ever.
  if (store.state.offline && !stillGood(session.user)) { signOut(t('errors.needOnline')); return; }
  shell.banner.hidden = !store.state.offline;
  fill(shell.checked, store.state.checkedAt ? t('common.lastChecked', { time: new Date(store.state.checkedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) }) : null);
}
store.on('status', status);

const decode = (v) => { try { return decodeURIComponent(v || ''); } catch { return ''; } };

async function route(first) {
  const [, id = 'today', rawParam, rawSub] = location.hash.split('/');
  const param = decode(rawParam), sub = decode(rawSub);
  if (location.hash.startsWith('#/invite/')) return invitation(decodeURIComponent(location.hash.slice(9)));
  if (!user || !shell) return;
  // Something typed would be lost: go back to where it was typed, ask there, and only then go on.
  const at = history.state?.fmu ?? (first ? 0 : shown + 1); // no number yet: a new entry, from a link
  if (!first) {
    const panel = document.querySelector('dialog[open]');
    const inPanel = !!panel && !!drafts.take?.();
    const form = !inPanel && unsaved();
    if (inPanel || form) {
      const step = at - shown;
      history.replaceState({ fmu: at }, '');
      const onward = () => history.go(step);
      const ask = () => {
        if (!inPanel) return form.leave(onward);
        if (!panel.querySelector('.discard:not([hidden])')) panel.dispatchEvent(new Event('cancel', { cancelable: true }));
        drafts.after = onward;
      };
      if (!step) return ask();
      returning = ask;
      history.go(-step);
      return;
    }
  }
  shown = at;
  history.replaceState({ fmu: at }, '');
  if (stale) { unstale(); leavePage(); buildShell(); }
  // Another tab of the same school: the page draws it itself.
  if (current?.handle?.go && current.id === id && current.param === param) { current.handle.go(sub); return; }
  leavePage();
  const mine = routeNo;
  const found = NAV.flatMap(([, items]) => items).find((item) => item[0] === id);
  const other = Object.hasOwn(OTHER, id) ? OTHER[id] : null;
  const main = shell.main;
  const group = id === 'branch' ? store.GROUPS.find((g) => g.tabs.some((tab) => tab.id === param)) : null;
  const branch = group?.tabs.find((tab) => tab.id === param);
  const nav = branch ? 'group/' + group.id : other ? other[2] : id;
  document.querySelectorAll('[data-nav]').forEach((a) => (a.dataset.nav === nav ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));

  if ((!found && !other) || (id === 'branch' && !branch)) { history.replaceState(history.state, '', home()); return route(); }
  const title = branch ? branch.title : t(other ? other[0] : found[1]);
  document.title = title + ' · MEHE FMU';
  const show = (...content) => fill(main, h('h1', null, group ? group.title : title), ...content);
  const done = () => { status(); if (!first) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); } };
  if (branch && may(branch.area)) rememberTab(group, branch.id);
  // A refused page uses no files: the regular check must not go on asking for those of the page before.
  if (!may(branch ? branch.area : found?.[3])) { store.watch([]); show(empty(t('states.noPermission'))); return done(); }

  show(loading(title));
  done();
  try {
    const loader = other ? other[1] : found[2];
    let page;
    try { page = await loader(); } catch (e) {
      // The page's files could not be loaded, most likely because the website has been updated since it was opened.
      if (!navigator.onLine) throw Object.assign(e, { code: 'offline' });
      if (mine === routeNo) show(h('div', { class: 'empty', role: 'alert' }, h('p', null, t('states.newVersion')), button(t('states.reload'), { onclick: () => location.reload() })));
      return;
    }
    if (mine !== routeNo) return;
    await Promise.all((page.css || []).map(style));
    if (mine !== routeNo) return;
    store.watch([...page.needs, ...(page.later || [])]);
    await store.load(page.needs);
    if (mine !== routeNo) return;
    const content = h('div', { class: 'page' });
    fill(main, content);
    const ctx = {
      // canEdit: may this page edit. admin: for what only administrators have. tab: the part after the parameter.
      user, admin: isAdmin(), can: store.can, canEdit: branch ? store.can(branch.area, 2) : EDITS[id] ? store.can(EDITS[id], 2) : isAdmin(), param, tab: sub, title,
      onLeave: (fn) => cleanup.push(fn), signOut,
      renew: (reply) => { session.renew(reply.token); until = stamp(reply.until); session.user = { ...user, until, checked: Date.now() }; },
    };
    const handle = page.render(content, ctx);
    current = { id, param, handle };
    if (handle?.update) cleanup.push(store.on('change', handle.update));
    // What the list can do without for a moment is fetched after it is on screen.
    if (page.later) store.load(page.later).catch((e) => { if (mine === routeNo && user) toast(e.code === 'offline' ? t('errors.offline') : t('states.error'), true); });
    status();
  } catch (e) {
    if (mine !== routeNo || !user) return;
    show(problem(e.code === 'offline' ? t('errors.offline') : t('states.error'), () => route()));
  }
}

async function start() {
  if (misconfigured()) { card(t('config.title'), t('config.text')); return; }
  whenSignedOut(() => signOut(t('errors.signin'), true));
  window.addEventListener('hashchange', () => {
    // Back on the entry that holds the typed text: nothing is redrawn, only the question is asked.
    if (returning) { const ask = returning; returning = false; ask(); return; }
    route();
  });
  // Leaving the site with something typed asks first.
  window.addEventListener('beforeunload', (e) => { if (drafts.take?.() || unsaved()) e.preventDefault(); });
  // Signed out or signed in as someone else in another tab.
  window.addEventListener('storage', (e) => { if (e.key === session.key) location.reload(); });
  window.addEventListener('online', () => store.refresh());
  window.addEventListener('offline', () => { if (shell) shell.banner.hidden = false; });
  document.addEventListener('focusin', (e) => requestAnimationFrame(() => uncover(e.target)));

  if (location.hash.startsWith('#/invite/')) return route();
  fill(app, h('main', { class: 'gate' }, logo(), loading('MEHE FMU', 3)));
  if (session.token) {
    try { const me = await api('/me'); return await enter({ user: me.user, documents: me.documents }); } catch (e) {
      if (e.status === 401) return; // signOut has already shown the sign-in screen
      const cached = session.user;
      if (e.code === 'offline') return stillGood(cached) ? enter({ user: cached }, false, true) : signOut(t('errors.needOnline'));
      card('MEHE FMU', null, problem(e.text, start), button(t('common.signOut'), { onclick: () => signOut() }));
      return;
    }
  }
  try {
    session.clear();
    await store.wipe(); // no session: nothing from an earlier one stays on this device
    return (await api('/setup')).needed ? setUp() : signIn();
  } catch { signIn(); }
}

start();
