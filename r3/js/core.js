// Start, sign-in screens, the shell and the router.
import { api, session, whenSignedOut } from './api.js';
import * as store from './store.js';
import { h, fill, button, field, loading, problem, empty, toast, toastRegion, clearToast, releaseToast, uncover, invalid, drafts, unsaved } from './ui.js';
import { t } from './words.js';

// Never run inside another site's frame.
if (window.top !== window.self) throw new Error('framed');

const app = document.getElementById('app');
const OFFLINE_LIMIT = 24 * 3600000; // how long a saved copy may be opened without reaching the server
let user = null, until = 0, cleanup = [], shell = null, routeNo = 0;
let shown = 0, returning = false; // the number of the history entry on screen; going back to it
let interrupted = null; // what was being typed when the session ended, with the id of who typed it
let current = null; // the page on screen, so that a page with its own sub-addresses is not drawn again

const view = (file) => () => import(`./views/${file}.js`);
// A page may name its own style files; each is loaded once, before the page is drawn.
const styles = new Map();
const style = (name) => {
  if (!styles.has(name)) styles.set(name, new Promise((ok) => document.head.append(h('link', { rel: 'stylesheet', href: new URL(`../css/${name}.css`, import.meta.url).href, onload: ok, onerror: ok }))));
  return styles.get(name);
};
// Menu, grouped by task. Each entry: page, words, loader, area that must be visible to the person ('admin': administrators).
const NAV = [
  [null, [['today', 'nav.today', view('today'), 'tracker']]],
  ['nav.works', [['tracker', 'nav.tracker', view('tracker'), 'tracker'], ['lots', 'nav.lots', view('lots'), 'lots']]],
  ['schools', [['list', 'nav.list', view('list')]]], // "Schools": all schools and the five groups, opened and closed
  [null, [['map', 'nav.map', view('map'), 'map']]],
  ['nav.planning', [['priorities', 'nav.priorities', view('priorities'), 'priorities'], ['funding', 'nav.funding', view('funding'), 'funding'], ['needs', 'nav.needs', view('needs'), 'equipment']]],
  ['nav.data', [['gaps', 'nav.gaps', view('gaps'), 'gaps'], ['imports', 'nav.imports', view('imports'), 'excel']]],
  ['nav.admin', [['people', 'nav.people', view('people'), 'admin'], ['activity', 'nav.activity', view('activity'), 'admin']]],
];
// Pages reached from elsewhere than the menu.
const OTHER = { school: ['tracker.school', view('school'), 'list'], account: ['account.title', view('account'), ''], branch: ['nav.schools', view('branch'), ''] };
// The level of this area that lets a page show its editing. The list, people and activity: administrators.
const EDITS = { today: 'tracker', tracker: 'tracker', lots: 'lots', priorities: 'priorities', funding: 'funding', gaps: 'gaps', imports: 'excel' };
const isAdmin = () => user.role === 'admin';
const may = (area) => !area || (area === 'admin' ? isAdmin() : store.can(area));
const home = () => (store.can('tracker') ? '#/today' : '#/list');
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
  fill(app, h('main', { class: 'gate' }, h('p', { class: 'brand' }, 'MEHE FMU'), head, intro ? h('p', { class: 'quiet' }, intro) : null, ...rest));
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
  card(t('signin.title'), note || t('signin.hint'),
    form([field(t('signin.email'), email), field(t('signin.password'), password), keep.row], t('signin.submit'), t('signin.submitting'),
      () => sent('/login', { email: email.value, password: password.value }, keep), t('errors.emptySignIn')),
    h('p', { class: 'quiet small' }, t('signin.noAccess')));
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
  session.clear(); user = null; until = 0; shell = null; clearToast();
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

const link = ([id, key]) => h('a', { href: '#/' + id, 'data-nav': id }, t(key));
// "Schools": a button that opens and closes the list of all schools and of the branches. The choice is remembered.
function schoolsGroup(id) {
  const kids = h('div', { class: 'kids', id, hidden: !schoolsOpen() }, link(['list', 'nav.allSchools']),
    store.GROUPS.filter((g) => tabsOf(g).length).map((g) => h('a', { href: groupHref(g), 'data-nav': 'group/' + g.id }, g.title)));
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
  fill(app,
    h('a', { class: 'skip', href: '#main', onclick: (e) => { e.preventDefault(); main.focus(); } }, t('nav.skip')),
    h('aside', { class: 'side' }, h('p', { class: 'brand' }, 'MEHE FMU'), h('nav', { 'aria-label': t('nav.menu') }, groups('side'))),
    h('header', { class: 'top' }, h('p', { class: 'brand' }, 'MEHE FMU'), checked,
      h('button', { type: 'button', class: 'btn plain user', popovertarget: 'user-menu', 'aria-label': t('nav.signedInAs', { name: user.name }) }, h('span', { dir: 'auto' }, user.name))),
    banner, main, userMenu, more,
    h('nav', { class: 'bottom', 'aria-label': t('nav.menu') },
      store.can('tracker') ? [link(['today', 'nav.today']), link(['tracker', 'nav.tracker'])] : null, link(['list', 'nav.schools']),
      h('button', { type: 'button', popovertarget: 'more-menu' }, t('nav.menu'))));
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
  if (!may(branch ? branch.area : found?.[3])) { show(empty(t('states.noPermission'))); return done(); }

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
  fill(app, h('main', { class: 'gate' }, h('p', { class: 'brand' }, 'MEHE FMU'), loading('MEHE FMU', 3)));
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
