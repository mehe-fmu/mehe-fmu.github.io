// The data: loaded per section, kept in memory and in IndexedDB with its ETag.
// Only the files the open page uses are checked again, every minute while the page is visible.
import { api, request, session, ApiError } from './api.js';
import { t } from './words.js';

// One collator for every sort: building one per comparison is slow.
export const compare = new Intl.Collator('en', { numeric: true }).compare;
// For searching names: without case, vowel marks, the forms of alef, and with ة as ه and ى as ي.
export const fold = (v) => str(v).toLowerCase().normalize('NFKD').replace(/[\u064b-\u065f\u0670\u0300-\u036f]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

export const SHARDS = ['beirut', 'mount-lebanon', 'north', 'akkar', 'beqaa', 'baalbek-hermel', 'south', 'nabatieh'];
export const STEPS = ['assign', 'accept', 'access', 'boqIn', 'boqEng', 'engOk', 'signed', 'boqOk', 'works'];
export const PARTNER_STEPS = ['accept', 'boqIn', 'works'];
export const CLOSED = ['Completed', 'Suspended', 'Cancelled'];
export const LATE_DAYS = 30;
// fact.damage holds one of these words. Absent or anything else means "not assessed", never "no damage".
export const DAMAGE = ['Destroyed', 'Severe', 'Moderate', 'Minor', 'None'];
export const damageOf = (school) => (DAMAGE.includes(school?.damage) ? school.damage : '');
// Text from the data. A value of the wrong kind must never stop a page.
export const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

// ---- areas and levels (CONTRACT 10.1): 0 no access, 1 view, 2 edit. branch: listed under Schools. max: highest level.
const BRANCHES = ['identity', 'buildings', 'rooms', 'wash', 'energy', 'damage', 'shelter', 'students', 'equipment', 'works', 'costs', 'notes', 'assignments'];
export const AREAS = ['today', 'tracker', 'lots', 'identity', 'phones', 'buildings', 'rooms', 'wash', 'energy', 'damage', 'shelter', 'students', 'equipment', 'works', 'costs', 'notes', 'assignments', 'map', 'priorities', 'funding', 'gaps', 'excel']
  .map((id) => ({ id, title: t('areas.' + id), branch: BRANCHES.includes(id), max: id === 'map' || id === 'today' ? 1 : 2 }));
// The menu under Schools (CONTRACT 11.1): five groups, each with its tabs. area: the right that shows the tab.
export const GROUPS = [
  ['profile', 'identity buildings notes'], ['people', 'students shelter'], ['rooms', 'rooms furniture:equipment equipment labs:equipment'],
  ['energy', 'energy wash'], ['damage', 'damage works costs assignments'],
].map(([id, tabs]) => ({ id, title: t('groups.' + id), tabs: tabs.split(' ').map((token) => { const [tab, area = tab] = token.split(':'); return { id: tab, area, title: t('tabs.' + tab) }; }) }));
// The one place for access without "today" (a server from before Today had its own right):
// whoever had the tracker sees Today.
export const withToday = (access) => (!access || access.today !== undefined ? access : { ...access, today: access.tracker ? 1 : 0 });
// What a person may do. A server that does not send "access" yet: by the role.
function accessOf(u) {
  if (u.role === 'admin') return Object.fromEntries(AREAS.map((a) => [a.id, 2]));
  if (u.access && typeof u.access === 'object') return withToday(u.access);
  return u.role === 'viewer' ? Object.fromEntries(AREAS.map((a) => [a.id, a.id === 'excel' ? 0 : 1])) : {};
}
// null: documents are not connected; else { url }, as the signed-in answer says.
export const documents = () => user?.documents || null;
export const can = (area, level = 1) => !!user && (user.role === 'admin' ? level <= 2 : (user.access[area] || 0) >= level);
// Changes whenever what the person may see changes: stored data of another access is never shown.
// u: the person signed in, or the same person as the server describes them now.
export function accessKey(u = user) {
  if (!u) return '';
  const access = accessOf(u);
  return u.role + ':' + AREAS.map(({ id }) => (u.role === 'admin' ? 2 : Math.min(2, access[id] || 0))).join('');
}
// The areas for which a file is asked for at all (some pages show values of other areas, 10.2). null: everybody.
// The server decides what is in it; a file it refuses counts as empty.
const READS = {
  facts: null, settings: null, phones: ['phones'],
  records: ['buildings', 'rooms', 'energy', 'equipment', 'shelter', 'notes', 'costs', 'priorities', 'funding'],
  partners: ['today', 'tracker', 'assignments', 'map', 'priorities', 'funding'],
  cdr: ['lots', 'assignments', 'priorities', 'funding'],
  lots: ['lots'],
  funds: ['funding'], review: ['gaps'],
  survey: ['equipment', 'energy', 'rooms', 'damage'], docs: ['identity', 'buildings', 'rooms', 'damage', 'works', 'costs', 'assignments'],
};
// A server without these files yet: the same as an empty file.
const OPTIONAL = ['survey.json', 'docs.json'];
const DB = 'fmu';
const NEVER_STORED = ['phones.json']; // phone numbers stay in memory

const files = new Map(); // name -> { data, etag }
const FRESH = 30000; // a file checked this recently is not asked for again when another page opens
const checked = new Map(), pending = new Map(); // name -> time of the last answer; name -> the request under way
const listeners = new Set();
const refused = new Set(); // files the server has refused: one look at the person's access for each, not one a minute
let user = null, generation = 0, timer = 0, derived = null, schoolMap = null, database = null, watched = [];
export const userId = () => user?.id;

export const state = { checkedAt: null, offline: false };

// ---- IndexedDB (the site still works if the browser refuses it)
const done = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
function open() {
  database ||= new Promise((ok) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('files');
      req.onsuccess = () => { req.result.onversionchange = () => { req.result.close(); database = null; }; ok(req.result); };
      req.onerror = () => ok(null);
    } catch { ok(null); }
  });
  return database;
}
async function idb(mode, fn) {
  const db = await open();
  if (!db) return undefined;
  try { return await done(fn(db.transaction('files', mode).objectStore('files'))); } catch { return undefined; }
}
// Data is saved on the computer only for someone who chose "Keep me signed in".
const remember = (name, entry) => { if (session.kept && !NEVER_STORED.includes(name)) idb('readwrite', (s) => s.put(entry, name)); };
// The school list is built again only when a school file changes, not after every step that is saved.
const put = (name, entry) => { files.set(name, entry); derived = null; if (name.startsWith('facts/')) schoolMap = null; };

export async function wipe() {
  generation++;
  clearInterval(timer);
  files.clear(); checked.clear(); pending.clear(); refused.clear(); derived = null; schoolMap = null; user = null; watched = []; state.checkedAt = null; state.offline = false;
  const db = await open();
  if (db) { await idb('readwrite', (s) => s.clear()); db.close(); database = null; }
  try { indexedDB.deleteDatabase(DB); } catch { /* nothing to erase */ }
}

export async function start(u) {
  u.access = accessOf(u);
  const owner = await idb('readonly', (s) => s.get('owner'));
  user = u;
  const mine = u.id + ' ' + accessKey();
  if (owner !== undefined && (owner !== mine || !session.kept)) { await wipe(); user = u; }
  await idb('readwrite', (s) => s.put(mine, 'owner'));
  schedule();
}

function schedule() {
  clearInterval(timer);
  if (user && !document.hidden) timer = setInterval(refresh, 60000);
}
document.addEventListener('visibilitychange', () => {
  if (!user) return;
  schedule(); // stops while hidden
  if (!document.hidden) refresh(); // and checks once on return
});

// ---- loading
const may = (section) => !!user && section in READS && (!READS[section] || READS[section].some((a) => can(a)));
const namesFor = (section) => (section === 'facts' ? SHARDS.map((s) => `facts/${s}.json`) : [`${section}.json`]);
const namesOf = (sections) => sections.filter(may).flatMap(namesFor);

// Returns true when the file changed. A first load that is already under way is shared, not asked for twice.
function pull(name) {
  if (pending.has(name) && !files.has(name)) return pending.get(name);
  const ask = fetchFile(name);
  pending.set(name, ask);
  const over = () => { if (pending.get(name) === ask) pending.delete(name); };
  ask.then(over, over);
  return ask;
}
async function fetchFile(name) {
  const mine = generation, have = files.get(name);
  let res;
  try { res = await request('/data/' + name, { etag: have?.etag }); } catch (e) {
    if (e.code !== 'role' && !(e.status === 404 && OPTIONAL.includes(name))) throw e;
    res = { status: 200, data: {}, etag: null, refused: true, denied: e.code === 'role' };
  }
  // No longer allowed: the copy saved on this computer goes at once.
  if (res.denied && mine === generation) await idb('readwrite', (s) => s.delete(name));
  if (mine !== generation) return false;
  checked.set(name, Date.now());
  if (!res.denied) refused.delete(name);
  if (res.status === 304) return false;
  const entry = { data: res.data || {}, etag: res.etag };
  put(name, entry);
  if (!res.refused) remember(name, entry);
  emit('change'); // each file is shown as soon as it arrives
  if (res.denied && !refused.has(name)) { refused.add(name); emit('refused'); }
  return true;
}

async function revalidate(names) {
  if (!names.length) return;
  const mine = generation;
  const results = await Promise.allSettled(names.map(pull));
  if (mine !== generation) return;
  const failed = results.find((r) => r.status === 'rejected');
  state.offline = failed?.reason?.code === 'offline';
  if (!failed) state.checkedAt = Date.now();
  emit('status');
  if (failed) throw failed.reason;
}

// Waits only for files that are not here yet. The others are shown at once and checked in the background.
export async function load(sections) {
  const names = namesOf(sections);
  let fromCache = false;
  await Promise.all(names.filter((n) => !files.has(n)).map(async (n) => {
    const cached = await idb('readonly', (s) => s.get(n));
    if (cached && user && !files.has(n)) { put(n, cached); fromCache = true; }
  }));
  if (fromCache) emit('change');
  const missing = names.filter((n) => !files.has(n));
  const old = names.filter((n) => files.has(n) && !pending.has(n) && Date.now() - (checked.get(n) || 0) > FRESH);
  revalidate(old).catch(() => {}); // what is already here is checked in the background
  await revalidate(missing); // only what is not here yet is waited for
}

// The files the open page uses: the only ones the regular check asks about.
export function watch(sections) { watched = namesOf(sections); }
export function refresh() {
  if (!user) return Promise.resolve();
  emit('check'); // core.js looks, now and then, whether the person's access is still the same
  return revalidate(watched.filter((n) => files.has(n))).catch(() => {});
}
// A section the person may not read has nothing to wait for.
export const loaded = (section) => !may(section) || namesFor(section).every((n) => files.has(n));

export function on(event, fn) { const entry = { event, fn }; listeners.add(entry); return () => listeners.delete(entry); }
function emit(event) { for (const l of [...listeners]) if (l.event === event) l.fn(); }

// ---- reading
const cleanTrack = (track) => Object.fromEntries(STEPS.filter((k) => track?.[k] && typeof track[k] === 'object')
  .map((k) => [k, { d: str(track[k].d), n: str(track[k].n), by: str(track[k].by), na: track[k].na === true }]));

// 'Students, total' is morning plus afternoon. The stored "students" counts only when neither is known, and is never written.
const known = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v));
export function totalStudents(fact) {
  const am = fact?.students_am, pm = fact?.students_pm;
  return known(am) || known(pm) ? (known(am) ? Number(am) : 0) + (known(pm) ? Number(pm) : 0) : fact?.students;
}

function schoolList() {
  if (schoolMap) return schoolMap;
  schoolMap = new Map();
  for (const shard of SHARDS) {
    for (const [cerd, fact] of Object.entries(files.get(`facts/${shard}.json`)?.data || {})) {
      schoolMap.set(cerd, { ...fact, cerd, name: str(fact?.name), gov: str(fact?.gov), caza: str(fact?.caza), type: str(fact?.type), students: totalStudents(fact), students_stored: fact?.students });
    }
  }
  return schoolMap;
}
function build() {
  if (derived) return derived;
  const schools = schoolList();
  const rowsOf = (file, prefix) => {
    const rows = [];
    for (const [cerd, list] of Object.entries(files.get(file + '.json')?.data || {})) {
      for (const raw of Array.isArray(list) ? list : []) {
        if (!raw || typeof raw !== 'object') continue;
        // "a" is safe to show; "raw" is what the server holds, used to say what the person saw.
        const a = { ...raw, id: str(raw.id), entity: str(raw.entity), status: str(raw.status), track: cleanTrack(raw.track) };
        rows.push({ key: prefix + cerd + '|' + a.id, file, cerd, a, raw, school: schools.get(cerd) || null });
      }
    }
    return rows;
  };
  return (derived = { assignments: rowsOf('partners', ''), cdr: rowsOf('cdr', 'cdr|') });
}
export const schoolsById = () => schoolList();
export const school = (cerd) => schoolList().get(String(cerd)) || null;
export const assignments = () => build().assignments;
// CDR assignments (cdr.json), same row shape. Only filled on pages that load the "cdr" section.
export const cdrAssignments = () => build().cdr;
export const file = (name) => files.get(name)?.data || {};

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const dayNumber = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(s)); return m ? Date.UTC(+m[1], m[2] - 1, +m[3]) / 864e5 : NaN; };

// Where one assignment stands.
export function progress(a) {
  const track = a.track || {};
  const isDone = STEPS.map((k) => !!track[k]);
  const next = isDone.indexOf(false), last = isDone.lastIndexOf(true);
  const skipped = next >= 0 && last > next ? STEPS.slice(0, last).filter((k, i) => !isDone[i]) : [];
  let since = null, lastStep = null;
  for (const k of STEPS) {
    const d = track[k]?.d;
    if (!Number.isNaN(dayNumber(d)) && (!since || d >= since)) { since = d; lastStep = k; }
  }
  const wait = since ? Math.max(0, dayNumber(today()) - dayNumber(since)) : null;
  const closed = CLOSED.includes(a.status);
  const step = next < 0 ? null : STEPS[next];
  return { count: isDone.filter(Boolean).length, next, step, skipped, since, lastStep, wait, closed, waiting: !closed && next >= 0, side: step && (PARTNER_STEPS.includes(step) ? 'partners' : 'mehe') };
}

// Longest wait first; then waiting with no date; then those not waiting (all done, completed, suspended, cancelled).
const rank = (p) => (p.waiting ? p.wait ?? -1 : -2);
export const byWait = (a, b) => rank(b.p) - rank(a.p) || compare(a.cerd, b.cerd);

// ---- saving
// The change that records, or with value null removes, one step of one assignment.
// status: the status to set back when "Partner started works" is taken away.
export function stepChange(row, step, value, status) {
  const path = 'track.' + step;
  const change = { file: row.file || 'partners', cerd: row.cerd, id: row.a.id, set: { [path]: value }, was: { [path]: row.raw.track?.[step] ?? null } };
  // As in today's tracker: recording the start of works moves the assignment to "Works in progress".
  if (step === 'works' && value && !value.na && [undefined, null, '', 'Assigned', 'Under evaluation'].includes(row.raw.status)) {
    change.set.status = 'Works in progress';
    change.was.status = row.raw.status ?? null;
  }
  if (step === 'works' && (!value || value.na) && status && status !== row.raw.status) {
    change.set.status = status;
    change.was.status = row.raw.status ?? null;
  }
  return change;
}
// ---- building a change from what was there and what is wanted
const blank = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
const sorted = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);
// Two stored values that mean the same: empty is empty, key order does not count.
export const same = (a, b) => (blank(a) || blank(b) ? blank(a) && blank(b) : JSON.stringify(a, (k, v) => sorted(v)) === JSON.stringify(b, (k, v) => sorted(v)));
// target: { file, cerd, id }. before and after: { "dotted.path": value }. Returns null when nothing differs.
export function diffChange(target, before, after) {
  const change = { ...target, set: {}, was: {} };
  for (const path of Object.keys(after)) {
    if (same(before[path], after[path])) continue;
    change.set[path] = blank(after[path]) ? null : after[path];
    change.was[path] = before[path] ?? null;
  }
  return Object.keys(change.set).length ? change : null;
}
// The change that puts back what a saved change replaced.
export const reverse = (c) => ({ ...c, set: c.was, was: c.set });

// Takes what the server says it now holds: the whole assignment for each change.
// Returns the names of the files that need no download now. The server gives a new ETag only when the copy held
// here was the one it changed. Without one the OLD ETag is kept, so the next check downloads the file and a
// colleague's change to another school is never hidden.
function takeReply(res, chunk) {
  const current = new Set(), behind = [];
  // School files, records and phones: the reply holds the new value of each changed key.
  for (const i of res.saved) {
    const c = chunk[i];
    if (!c || !['facts', 'records', 'phones'].includes(c.file) || '' in c.set) continue;
    const name = namesFor(c.file).find((n) => c.file !== 'facts' || files.get(n)?.data[c.cerd]);
    const item = (res.items || []).find((x) => x.i === i), etag = res.etags?.[name], entry = files.get(name);
    if (!entry || !item || !etag) continue;
    const keys = item.keys || [Object.keys(c.set)[0].split('.')[0]];
    const next = { ...entry.data[c.cerd] };
    for (const k of keys) {
      const v = item.keys ? item.value?.[k] : item.value;
      if (v === null || v === undefined) delete next[k]; else next[k] = v;
    }
    const data = { ...entry.data, [c.cerd]: next };
    if (!Object.keys(next).length) delete data[c.cerd];
    put(name, { data, etag });
    remember(name, { data, etag });
    current.add(name);
  }
  for (const name of ['partners.json', 'cdr.json']) {
    const entry = files.get(name);
    const mine = res.saved.filter((i) => chunk[i] && chunk[i].file + '.json' === name);
    const items = mine.map((i) => (res.items || []).find((x) => x.i === i));
    if (!entry || !mine.length || items.some((x) => !x)) continue;
    const etag = res.etags?.[name] || entry.etag;
    const data = { ...entry.data };
    mine.forEach((i, k) => {
      const { cerd, id } = chunk[i], { value } = items[k];
      const list = (data[cerd] || []).filter((a) => a.id !== id || value);
      const at = list.findIndex((a) => a.id === id);
      if (value) at < 0 ? list.push(value) : (list[at] = value);
      list.length ? (data[cerd] = list) : delete data[cerd];
    });
    const next = { data, etag };
    put(name, next);
    remember(name, next);
    current.add(name);
    if (!res.etags?.[name]) behind.push(name); // somebody else wrote too: fetch their change now, without waiting
  }
  if (current.size) emit('change');
  if (behind.length) revalidate(behind).catch(() => {});
  return current;
}

// Returns { saved: [i], failed: [{i, error}] }. Throws ApiError when the whole request failed. Items can all be in "failed".
export async function save(changes) {
  const saved = [], failed = [], current = new Set();
  try {
    for (let start = 0; start < changes.length; start += 200) {
      const chunk = changes.slice(start, start + 200);
      // The ETags of the copies held here: the server gives back a new one only for a copy it recognises.
      const etags = Object.fromEntries(chunk.flatMap((c) => namesFor(c.file)).filter((n) => files.get(n)?.etag).map((n) => [n, files.get(n).etag]));
      try {
        const res = await api('/save', { items: chunk, etags });
        if (!Array.isArray(res?.saved)) throw new ApiError('unknown');
        saved.push(...res.saved.map((i) => start + i));
        for (const f of res.failed || []) failed.push({ i: start + f.i, error: f.error });
        for (const n of takeReply(res, chunk)) current.add(n);
      } catch (e) {
        current.clear();
        if (!saved.length) throw e;
        for (let i = start; i < changes.length; i++) failed.push({ i, error: e.code });
        break;
      }
    }
  } catch (e) {
    current.clear();
    throw e;
  } finally {
    // Where the reply did not bring the new values, read the file again (also after a conflict or a doubtful answer).
    // Of the school files only the one that holds the school is asked for again.
    const filesOf = (c) => {
      const own = c.file === 'facts' && !('' in c.set) && namesFor('facts').find((n) => files.get(n)?.data[c.cerd]);
      return own ? [own] : namesFor(c.file);
    };
    const names = [...new Set(changes.flatMap(filesOf))].filter((n) => files.has(n) && !current.has(n));
    if (user) await revalidate(names).catch(() => {});
  }
  return { saved, failed };
}

// The one rule for a save that may not have worked: with nothing saved it throws, with the code of the reason
// ("unknown" when that is so for any item). What it returns has at least one item saved.
export async function saveOrThrow(changes) {
  const res = await save(changes);
  if (res.saved.length || !res.failed.length) return res;
  const code = res.failed.some((f) => f.error === 'unknown') ? 'unknown' : res.failed[0].error;
  const error = new ApiError(code, 0, { items: res.failed.filter((f) => f.error === 'conflict' && f.path !== undefined) });
  if (code === 'exists') error.words = 'existsSchool';
  throw error;
}