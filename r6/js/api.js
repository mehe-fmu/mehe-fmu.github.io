// Talks to the server. window.FMU_FETCH replaces fetch in tests.
import { t } from './words.js';

const TOKEN = 'fmu.token', USER = 'fmu.user';
const memory = new Map();
const read = (where, key) => { try { return window[where].getItem(key); } catch { return null; } };
const write = (where, key, v) => { try { v === null ? window[where].removeItem(key) : window[where].setItem(key, v); return true; } catch { return false; } };

// "Keep me signed in" uses localStorage. Otherwise the session lasts as long as this tab (sessionStorage).
export const session = {
  key: TOKEN,
  get token() { return read('sessionStorage', TOKEN) || read('localStorage', TOKEN) || memory.get(TOKEN) || ''; },
  get kept() { return !read('sessionStorage', TOKEN) && !!read('localStorage', TOKEN); },
  start(token, keep) {
    this.clear();
    if (!write(keep ? 'localStorage' : 'sessionStorage', TOKEN, token)) memory.set(TOKEN, token);
  },
  renew(token) { this.start(token, this.kept); },
  clear() { memory.clear(); for (const where of ['localStorage', 'sessionStorage']) { write(where, TOKEN, null); write(where, USER, null); } },
  // Who is signed in, when the session ends and when the server was last reached.
  get user() { try { return JSON.parse(read('sessionStorage', USER) || read('localStorage', USER)); } catch { return null; } },
  set user(u) { write(this.kept ? 'localStorage' : 'sessionStorage', USER, JSON.stringify(u)); },
};

// The server's error codes and the words for them. Codes spelled the same in both are listed once.
const WORDS = {
  ...Object.fromEntries(('signin login invite email name password role exists self nothing token storage busy full origin server json ' +
    'conflict offline stale unknown cerd date duplicate file id impl items link method path value was required area phone').split(' ').map((c) => [c, c])),
  too_many: 'tooManyWait', setup_key: 'setupKey', not_set_up: 'notSetUp', already_set_up: 'alreadySetUp', role_name: 'roleName',
  not_found: 'notFound', too_big: 'tooBig', password_short: 'passwordShort', password_easy: 'passwordEasy', last_admin: 'lastAdmin',
  no_school: 'noSchool', phone_field: 'phoneField', step_empty: 'stepEmpty', too_long: 'tooLong', not_saved: 'server',
};

export class ApiError extends Error {
  constructor(code, status = 0, data = null) { super(code); this.code = code; this.status = status; this.data = data; }
  get text() { return t('errors.' + (this.words || WORDS[this.code] || 'server')); }
}

let onSignedOut = () => {};
export const whenSignedOut = (fn) => { onSignedOut = fn; };

// The access changed while the page stayed open: nothing more is sent from it (core.js sets this).
let locked = false;
export const lockSends = (on) => { locked = on; };

// Returns { status, data, etag }. A 304 has no data.
// file: a file sent as it is, with its own headers. blob: the answer is a file.
export async function request(path, { body, etag, file, extra, blob } = {}) {
  if (locked && (body !== undefined || file)) throw new ApiError('stale');
  const headers = { ...extra };
  const sent = session.token;
  if (sent) headers.Authorization = 'Bearer ' + sent;
  if (etag) headers['If-None-Match'] = etag;
  const init = { headers, cache: 'no-store' };
  if (body !== undefined) { init.method = 'POST'; headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  if (file) { init.method = 'POST'; headers['Content-Type'] = 'application/octet-stream'; init.body = file; }
  if (AbortSignal.timeout) init.signal = AbortSignal.timeout(file || blob ? 180000 : 30000);

  let res, data = null;
  const send = window.FMU_FETCH || window.fetch.bind(window);
  // A save that was sent but got no readable answer may or may not have happened: say so.
  const doubtful = (path === '/save' || path === '/docs/upload' || path === '/docs/type') && navigator.onLine;
  try {
    res = await send((window.WORKER_URL || '') + path, init);
  } catch {
    throw new ApiError(doubtful ? 'unknown' : 'offline');
  }
  if (blob && res.ok) return { status: res.status, data: await res.blob() };
  if (res.status !== 304) {
    // Cloudflare answers 503 with a page of its own when the server could not run: nothing was saved.
    try { data = await res.json(); } catch { throw new ApiError(doubtful && res.status !== 503 ? 'unknown' : 'server', res.status); }
  }
  if (res.ok || res.status === 304) return { status: res.status, data, etag: res.headers.get('ETag') };
  const code = (data && data.error) || 'server';
  if (res.status === 401 && code === 'signin' && sent && sent === session.token) onSignedOut();
  const error = new ApiError(code, res.status, data);
  // From a save, "exists" is about a school number, not an email.
  if (path === '/save' && code === 'exists') error.words = 'existsSchool';
  throw error;
}

export const api = async (path, body) => (await request(path, { body })).data;
