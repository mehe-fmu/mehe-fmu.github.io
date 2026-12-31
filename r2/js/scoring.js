// Priority scoring, KfW Phase III and funding needs: the rules of the old dashboard, ported as pure functions.
// The results must stay identical (tests/scoring.html compares them). Odd cases are kept on purpose.
import { t, addWords } from './words.js';
import words from './words/scoring.js';
addWords(words);

const T = (k, v) => t('priorities.' + k, v);
export const money = (v) => { if (v == null || isNaN(v)) return '—'; if (v < 0) return '-' + money(-v); const a = Math.abs(v); if (a >= 1e6) return '$' + (v / 1e6).toFixed(a >= 1e8 ? 0 : 2) + 'M'; if (a >= 1e3) return '$' + (v / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K'; return '$' + Math.round(v); };
export const count = (v) => (v == null || isNaN(v) ? '—' : Math.round(v).toLocaleString('en-US'));
export const fullMoney = (v) => (v == null ? '—' : (v < 0 ? '-$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US'));
export const percent = (a, b) => { if (!b) return '—'; const r = a / b * 100; return r > 0 && r < 1 ? '<1%' : Math.round(r) + '%'; };

// ---- priority types: [factor, default weight]
const type = (k, unit, budget, factors) => ({ k, unit, budget, factors: factors.map(([f, d]) => ({ k: f, d })) });
export const TYPES = [
  type('rehab', null, 20000000, [['sev', 30], ['stu', 25], ['eff', 15], ['own', 10], ['str', 10], ['acc', 10], ['shl', 0]]),
  type('furn', 15000, 1000000, [['loss', 25], ['stu', 25], ['ready', 15], ['shx', 15], ['crowd', 10], ['own', 10], ['acc', 0]]),
  type('ict', 25000, 1000000, [['nolab', 30], ['ratio', 20], ['stu', 20], ['lvl', 10], ['net', 10], ['ready', 10], ['own', 0]]),
  type('solar', 30000, 1000000, [['nosol', 30], ['stu', 20], ['own', 20], ['roof', 10], ['shl', 10], ['pwr', 10], ['acc', 0]]),
  type('kfw3', null, 0, []),
];
export const typeOf = (k) => TYPES.find((p) => p.k === k) || TYPES[0];
export const STATUSES = ['Not reviewed', 'Shortlisted', 'Approved', 'Funded', 'Works in progress', 'Completed', 'On hold', 'Not eligible'];
export const SHELTER = ['Active shelter', 'Former shelter (vacated)', 'Not used as a shelter'];
const SEV = { Destroyed: 1, Severe: .75, Moderate: .5, Minor: .25 };

// ---- weights and unit costs saved for the team (settings.weights)
// Read: byType.<type>, else <type>, else for rehabilitation the flat or "weights" object of the old dashboard.
const object = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
export function savedWeights(settings, key) {
  const w = object(settings?.weights) || {};
  const src = object(w.byType?.[key]) || object(w[key]) || (key === 'rehab' ? (object(w.weights)?.sev !== undefined ? w.weights : w) : {});
  return Object.fromEntries(typeOf(key).factors.map((f) => [f.k, src[f.k] !== undefined && src[f.k] !== null && Number.isFinite(+src[f.k]) ? +src[f.k] : f.d]));
}
export const savedUnit = (settings, key) => settings?.weights?.unitCost?.[key] ?? typeOf(key).unit;

// ---- the data the rules read
export function assignmentsFrom(partners, cdr) {
  return (cerd) => [...(Array.isArray(partners?.[cerd]) ? partners[cerd] : []), ...(Array.isArray(cdr?.[cerd]) ? cdr[cerd] : [])].filter((a) => a && typeof a === 'object');
}
// settings.schoolOrder (CERD list) keeps the order of the old dashboard, which decides between equal scores.
export function engine({ schools, recordsOf, assignmentsOf, funds = [], settings = {} }) {
  let list = [...schools];
  if (Array.isArray(settings.schoolOrder)) {
    const at = new Map(settings.schoolOrder.map((c, i) => [String(c), i]));
    list.sort((a, b) => (at.get(String(a.cerd)) ?? 1e9) - (at.get(String(b.cerd)) ?? 1e9));
  }
  const cache = new Map();
  const none = {};
  return {
    schools: list, settings, funds, byFund: new Map(funds.map((f) => [f.id, f])),
    rec: (c) => recordsOf?.(c) || none,
    assigns: (c) => { let a = cache.get(c); if (!a) cache.set(c, (a = assignmentsOf?.(c) || [])); return a; },
    longList: new Set((settings.kfw?.longList || []).map(String)),
    shortList: new Set((settings.kfw?.shortList || []).map(String)),
    // The district table of the grant agreement, [[caza, percent]] in its own order: private, never in this code.
    table: (Array.isArray(settings.kfw?.table) ? settings.kfw.table : []).filter((x) => Array.isArray(x) && typeof x[0] === 'string' && Number.isFinite(x[1])),
  };
}

// ---- facts about one school
export const isDamaged = (s) => !!(s.damage && s.damage !== 'None');
export const ownOf = (E, s) => { const x = E.rec(s.cerd).tenure; return (x && x.own) || s.own || null; };
export const facOf = (E, s) => E.rec(s.cerd).facilities || {};
export const labOf = (E, s) => facOf(E, s).lab || null;
export const solarOf = (E, s) => facOf(E, s).solar || s.solar || null;
export const solarTypeOf = (E, s) => (solarOf(E, s) === 'Yes' ? facOf(E, s).solarType || null : null);
export const statusOf = (E, cerd) => E.rec(cerd).status || 'Not reviewed';
export const costOf = (E, s) => E.rec(s.cerd).costOverride || s.c_total || null;
export const entitiesOf = (E, cerd) => [...new Set(E.assigns(cerd).map((x) => x.entity).filter(Boolean))];
export const allocOf = (E, cerd) => E.assigns(cerd).reduce((a, x) => a + (+x.amount || 0), 0);
function shelterSheet(s) {
  const was = s.sh_active === 'Yes' || s.shelter26 === 'Yes' || s.shelter === 'Yes';
  if (s.ops) { if (s.ops.shelter) return 'Active shelter'; return (was || s.sh24 || s.sh_nolonger || s.sh26_list) ? 'Former shelter (vacated)' : null; }
  if (was) return 'Active shelter';
  if (s.sh24 || s.sh_nolonger || s.sh26_list) return 'Former shelter (vacated)';
  return null;
}
export const shelterStatus = (E, s) => { const o = E.rec(s.cerd).shelterUse; return (o && o.status) || shelterSheet(s); };
const shelterOf = (E, s) => shelterStatus(E, s) === 'Active shelter';
function accOf(s) { const o = String(s.occupation || '').toLowerCase(); if (o.startsWith('occupied')) return 'Occupied'; if (o.includes('near')) return 'Near occupation'; if (s.yellow === 'Yes') return 'Below yellow line'; return 'Accessible'; }
const ownScore = (o) => (o === 'Owned' ? 1 : (o === 'Gifted' || o === 'Municipal' || o === 'Endowment') ? .7 : o === 'Mix' ? .6 : o === 'Rented' ? .3 : .5);
const accScore = (s) => { const a = accOf(s); return a === 'Occupied' ? 0 : a === 'Near occupation' ? .4 : a === 'Below yellow line' ? .6 : 1; };
export function worksReady(E, s) {
  const A = E.assigns(s.cerd), status = statusOf(E, s.cerd);
  if (!isDamaged(s) || A.some((a) => a.status === 'Completed' || a.status === 'Handed over') || status === 'Completed') return 1;
  if (A.some((a) => a.status === 'Works in progress') || status === 'Works in progress') return .6;
  return .2;
}
export function devicesOf(E, s) { const f = facOf(E, s); return (+f.pcsWorking || +f.pcs || 0) + (+s.laptops || 0) + (+s.desktops || 0) + (+s.tablets || 0); }

// ---- facilities and programmes, used by the filters only. x.* are the master sheet columns.
const marked = (v) => v != null && /^(x+|yes|y)$/i.test(String(v).trim());
export function programmesOf(E, s) {
  const r = E.rec(s.cerd).infra?.prog || {}, x = s.x || {}, note = String(x.comments || '').toUpperCase();
  const sheet = { inclusive: marked(x.inclusive_school), campaign: false, model: note.includes('MODEL'), sufa: note.includes('SUFA'), stem: marked(x.stem), tlif: marked(x.tlif), hybrid: marked(x.hybrid), connect: note.includes('CONNECTIVITY') };
  return Object.fromEntries(Object.keys(sheet).map((k) => [k, k in r ? !!r[k] : sheet[k]]));
}
function facilityMatch(E, s, k) {
  const lab = labOf(E, s), solar = solarOf(E, s), kind = solarTypeOf(E, s), infra = E.rec(s.cerd).infra || {};
  const net = infra.net?.conn !== undefined ? infra.net.conn : (s.internet === 'Yes' || marked(s.x?.connectivity)) ? 'Yes' : null;
  const gen = infra.gen?.has;
  if (k === 'lab-yes') return lab === 'Yes';
  if (k === 'lab-no') return lab === 'No';
  if (k === 'lab-unk') return !lab;
  if (k === 'sol-grid') return kind === 'Grid-connected';
  if (k === 'sol-hyb') return kind === 'Hybrid';
  if (k === 'sol-unk') return solar === 'Yes' && !kind;
  if (k === 'sol-no') return solar === 'No';
  if (k === 'sol-na') return !solar;
  if (k === 'net-yes') return net === 'Yes';
  if (k === 'net-no') return net === 'No';
  if (k === 'net-unk') return !net;
  if (k === 'gen-yes') return gen === 'Yes';
  if (k === 'gen-no') return gen === 'No';
  if (k === 'gen-unk') return !gen;
  if (k === 'dev-none') {
    const d = infra.dev || ((s.desktops != null || s.laptops != null || s.tablets != null) ? s : null);
    return !d || !['desktops', 'laptops', 'tablets', 'projectors', 'boards'].reduce((a, key) => a + (+d[key] || 0), 0);
  }
  return true;
}

// ---- filters (state.filters; an empty value means "all")
export function filtered(E, filters = {}) {
  const f = filters, q = String(f.q || '').trim().toLowerCase();
  return E.schools.filter((s) => {
    if (f.gov && s.gov !== f.gov) return false;
    if (f.caza && s.caza !== f.caza) return false;
    if (f.dmg === 'damaged' && !isDamaged(s)) return false;
    if (f.dmg === 'na' && s.damage) return false;
    if (f.dmg && f.dmg !== 'damaged' && f.dmg !== 'na' && s.damage !== f.dmg) return false;
    if (f.own) {
      const o = ownOf(E, s), rs = (E.rec(s.cerd).tenure || {}).rentStatus;
      if (f.own === 'na') { if (o) return false; } else if (f.own === 'rent-neg') { if (o !== 'Rented' || rs !== 'Under negotiation') return false; }
      else if (f.own === 'rent-final') { if (o !== 'Rented' || rs !== 'Final') return false; } else if (f.own === 'rent-unk') { if (o !== 'Rented' || rs) return false; }
      else if (o !== f.own) return false;
    }
    if (f.type && (s.type || 'School') !== f.type) return false;
    if (f.dec && statusOf(E, s.cerd) !== f.dec) return false;
    if (f.cl && s.mcluster !== f.cl) return false;
    if (f.impl) {
      const A = E.assigns(s.cerd);
      if (f.impl.startsWith('lot:')) { const [b, l] = f.impl.slice(4).split('-'); if (!A.some((a) => String(a.batch) === b && String(a.lot) === l)) return false; }
      else if (f.impl === 'none') { if (A.length) return false; } else if (!A.some((a) => (a.impl || 'Partner / donor') === f.impl)) return false;
    }
    if (f.prog && !programmesOf(E, s)[f.prog]) return false;
    if (f.fac && !facilityMatch(E, s, f.fac)) return false;
    if (f.ops) {
      const o = s.ops, k = f.ops;
      if (k === 'nolist') { if (o) return false; } else if (!o) return false;
      else if (!(k === 'am' ? o.am === true : k === 'pm' ? !!o.pm : k === 'ampm' ? o.am === true && !!o.pm : k === 'amonly' ? o.am === true && !o.pm : k === 'noam' ? o.am !== true : k === 'sh' ? !!o.shelter : k === 'nosh' ? !o.shelter : true)) return false;
    }
    if (f.shl === 'none' && shelterStatus(E, s)) return false;
    if (f.shl && f.shl !== 'none' && shelterStatus(E, s) !== f.shl) return false;
    if (f.ent === 'any' && !E.assigns(s.cerd).length) return false;
    if (f.ent === 'none' && E.assigns(s.cerd).length) return false;
    if (f.ent && f.ent !== 'any' && f.ent !== 'none' && !entitiesOf(E, s.cerd).includes(f.ent)) return false;
    if (q && /^\d+$/.test(q)) { if (String(s.cerd) !== q) return false; }
    else if (q) {
      const h = [s.name, s.cerd, s.district, s.caza, s.gov, s.mcluster, ...Object.values(s.x || {})].map((v) => v || '').join(' ').toLowerCase();
      if (!h.includes(q)) return false;
    }
    return true;
  });
}

// ---- scoring
function rankMap(list, fn) {
  const vals = list.map(fn).filter((v) => v != null).sort((a, b) => a - b), n = vals.length;
  return (v) => {
    if (v == null || !n) return null;
    let lo = 0, hi = n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (vals[m] < v) lo = m + 1; else hi = m; }
    return n > 1 ? lo / (n - 1) : 1;
  };
}
const byScore = (a, b) => b.score - a.score || (b.s.students || 0) - (a.s.students || 0);
// weights: { factor: n }. Every candidate with its factor values (0 to 1) and score (0 to 100, one decimal).
export function scored(E, list, key, weights) {
  const W = weights, tot = Object.values(W).reduce((a, b) => a + b, 0) || 1;
  const done = (s, f) => {
    let sc = 0;
    for (const k in W) sc += W[k] * (f[k] ?? 0);
    return { s, f, score: Math.round(sc / tot * 1000) / 10 };
  };
  if (key === 'rehab') {
    const cands = list.filter(isDamaged);
    const rStu = rankMap(cands, (s) => s.students || null);
    const eff = (s) => (costOf(E, s) && s.students ? s.students / costOf(E, s) : null);
    const rEff = rankMap(cands, eff);
    return cands.map((s) => done(s, {
      sev: SEV[s.damage] || 0, stu: rStu(s.students || null) ?? 0, eff: rEff(eff(s)) ?? .5, own: ownScore(ownOf(E, s)),
      str: s.structural === 'Yes' ? 1 : s.structural === 'No' ? 0 : .3, acc: accScore(s), shl: shelterOf(E, s) ? 1 : 0,
    })).sort(byScore);
  }
  const cands = list.filter((s) => s.damage !== 'Destroyed');
  const rStu = rankMap(cands, (s) => s.students || null);
  // Two shifts use the same rooms: the busier one counts, or the total when neither is known.
  const busy = (s) => Math.max(+s.students_am || 0, +s.students_pm || 0) || s.students;
  const crowd = (s) => (busy(s) && (s.cap_m || s.cap) ? busy(s) / (s.cap_m || s.cap) : null);
  const rCrowd = rankMap(cands, crowd);
  const ratio = (s) => (s.students ? s.students / Math.max(1, devicesOf(E, s)) : null);
  const rRatio = rankMap(cands, ratio);
  return cands.map((s) => {
    const lab = labOf(E, s), sol = solarOf(E, s), fac = facOf(E, s), sh = shelterStatus(E, s);
    return done(s, {
      stu: rStu(s.students || null) ?? 0, own: ownScore(ownOf(E, s)), acc: accScore(s), ready: worksReady(E, s),
      loss: ({ Severe: 1, Moderate: .75, Minor: .5, None: .2 })[s.damage] ?? .3,
      shx: sh === 'Former shelter (vacated)' ? 1 : sh === 'Active shelter' ? .4 : 0,
      crowd: rCrowd(crowd(s)) ?? .5,
      nolab: lab === 'No' ? 1 : lab === 'Yes' ? (((fac.pcsWorking ?? fac.pcs) != null && +(fac.pcsWorking ?? fac.pcs) < 10) ? .6 : 0) : .5,
      ratio: rRatio(ratio(s)) ?? 0,
      lvl: (s.type === 'TVET' || s.level === 'ثانوي') ? 1 : s.level ? .6 : .5,
      net: s.internet === 'Yes' ? 1 : s.internet === 'No' ? 0 : .5,
      nosol: sol === 'No' ? 1 : sol === 'Yes' ? 0 : .5,
      roof: s.structural === 'No' ? 1 : s.structural === 'Yes' ? 0 : .5,
      shl: shelterOf(E, s) ? 1 : 0,
      pwr: lab === 'Yes' ? 1 : lab === 'No' ? .3 : .5,
    });
  }).sort(byScore);
}

export const defaultState = () => ({ type: 'rehab', weights: {}, budget: {}, unit: {}, onlyCosted: true, exclAssigned: false, filters: {}, k3: { src: 'table', strict: false, view: 'ev', top: '50' } });
export const weightsFor = (E, state, key = state.type) => state.weights?.[key] || savedWeights(E.settings, key);
export const unitFor = (E, state, key = state.type) => state.unit?.[key] ?? savedUnit(E.settings, key);
export const budgetFor = (state, key = state.type) => state.budget?.[key] ?? typeOf(key).budget;

// The ranked list and what the budget pays for: from the top, a school that no longer fits is passed over.
export function rank(E, state) {
  const key = typeOf(state.type).k, weights = weightsFor(E, state, key), budget = budgetFor(state, key), unit = typeOf(key).unit ? unitFor(E, state, key) : null;
  const inView = filtered(E, state.filters);
  let rows = scored(E, inView, key, weights);
  const candidates = rows.length;
  if (key === 'rehab' && state.onlyCosted) rows = rows.filter((r) => costOf(E, r.s));
  const noCost = key === 'rehab' ? candidates - (state.onlyCosted ? rows.length : rows.filter((r) => costOf(E, r.s)).length) : 0;
  const before = rows.length;
  if (state.exclAssigned) rows = rows.filter((r) => !E.assigns(r.s.cerd).length);
  let left = budget, cum = 0, funded = 0, students = 0, noStudents = 0;
  rows.forEach((r, i) => {
    r.rank = i + 1;
    r.cost = typeOf(key).unit ? unit : costOf(E, r.s);
    const c = r.cost || 0;
    r.funded = false;
    if (c && c <= left) { r.funded = true; left -= c; cum += c; funded++; students += r.s.students || 0; if (!r.s.students) noStudents++; }
    r.cum = cum;
    r.status = statusOf(E, r.s.cerd);
  });
  return { type: key, weights, unit, budget, rows, spent: budget - left, left, funded, students, noStudents, noCost, assignedOut: before - rows.length, inView: inView.length };
}

// ---- KfW Phase III. The IPC figures are published; the agreement's own table comes from settings.kfw.
// IPC Acute Food Insecurity, share in Phase 3+ per district. null = not reported.
export const IPC_PERIODS = [['ipc1', 'current'], ['ipc2', 'projection'], ['ipc3', 'current'], ['ipc4', 'projection'], ['ipc5', 'current'], ['ipc6', 'projection']].map(([k, kind]) => ({ k, kind }));
const IPC = [['عكار', [40, 45, 30, 32, 27, 31]], ['المنية الضنية', [37, 42, 26, 27, 23, 24]], ['المنية', [37, 42, 26, 27, 23, 24]], ['الضنية', [37, 42, 26, 27, 23, 24]], ['طرابلس', [37, 42, 19, 22, 13, 14]], ['زغرتا', [19, 19, 15, 14, 12, 8]], ['بشري', [6, 6, 15, 14, 12, 8]], ['الكورة', [11, 11, 11, 10, 8, 5]], ['البترون', [7, 8, 11, 10, 8, 5]],
  ['جبيل', [11, 6, 11, 10, 6, 6]], ['كسروان', [11, 6, 6, 6, 6, 6]], ['المتن', [16, 11, 12, 12, 6, 7]], ['بعبدا', [29, 29, 25, 27, 17, 18]], ['عاليه', [19, 14, 15, 14, 11, 12]], ['الشوف', [22, 17, 15, 13, 12, 13]], ['جزين', [6, 6, 7, 6, 12, 13]], ['بيروت', [27, 21, 12, 7, 6, 7]],
  ['البقاع الغربي', [30, 33, 29, 28, 24, null]], ['زحلة', [39, 39, 31, 32, 22, 24]], ['راشيا', [25, 25, 19, 23, 11, 12]], ['حاصبيا', [22, 22, 19, 23, 11, 12]], ['بعلبك', [50, 50, 34, 37, 33, 36]], ['الهرمل', [48, 48, 34, 37, 33, 36]],
  ['صيدا', [32, 27, 19, 22, 17, 18]], ['صور', [51, 51, 22, 26, 16, 21]], ['النبطية', [51, 51, 25, 30, 16, 21]], ['بنت جبيل', [51, 51, 25, 30, 21, 21]], ['مرجعيون', [51, 51, 25, 30, 21, 21]]];
export const SOURCES = ['table', ...IPC_PERIODS.map((p) => p.k)];
export const sourceLabel = (k) => (k === 'table' || !SOURCES.includes(k) ? T('source.table') : T('source.ipc', { period: T('period.' + k) }) + (IPC_PERIODS.find((p) => p.k === k).kind === 'projection' ? T('source.projection') : ''));
export const DISTRICTS = [['Akkar', 'عكار'], ['Minieh-Danniyeh', 'المنية الضنية'], ['Tripoli', 'طرابلس'], ['Zgharta', 'زغرتا'], ['Bcharre', 'بشري'], ['Koura', 'الكورة'], ['Batroun', 'البترون'], ['Jbeil', 'جبيل'], ['Kesrouan', 'كسروان'], ['Metn', 'المتن'], ['Baabda', 'بعبدا'], ['Aley', 'عاليه'], ['Chouf', 'الشوف'], ['Jezzine', 'جزين'], ['Beirut', 'بيروت'], ['West Bekaa', 'البقاع الغربي'], ['Zahle', 'زحلة'], ['Rashaya', 'راشيا'], ['Hasbaya', 'حاصبيا'], ['Baalbek', 'بعلبك'], ['Hermel', 'الهرمل'], ['Saida', 'صيدا'], ['Tyre (Sour)', 'صور'], ['Nabatieh', 'النبطية'], ['Bint Jbeil', 'بنت جبيل'], ['Marjayoun', 'مرجعيون']];
const PHASE1 = new Set(['Mount Lebanon', 'North', 'Beqaa']);
const GOV = { 'جبل لبنان': 'Mount Lebanon', 'الشمال': 'North', 'البقاع': 'Beqaa', 'الجنوب': 'South', 'النبطية': 'Nabatieh', 'بيروت': 'Beirut', 'عكار': 'Akkar', 'بعلبك الهرمل': 'Baalbek-Hermel' };
const norm = (x) => String(x || '').replace(/[\s\/\-_.،,]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
function find(table, s) {
  const c = norm(s.caza_admin || s.caza);
  if (!c) return undefined;
  const exact = table.find(([k]) => norm(k) === c);
  if (exact) return exact[1];
  const inside = table.find(([k]) => c.includes(norm(k)));
  return inside ? inside[1] : undefined;
}
export function povertyOf(s, table = []) {
  const p = find(table, s), i = find(IPC, s);
  return { table: p ?? null, ...Object.fromEntries(IPC_PERIODS.map((x, j) => [x.k, i ? i[j] ?? null : null])) };
}
export const povertyPoints = (p) => (p == null ? 0 : p > 40 ? 3 : p >= 25 ? 2 : p > 14 ? 1 : 0);
function governorate(s) {
  const c = norm(s.caza_admin || s.caza);
  if (c.includes(norm('عكار'))) return 'Akkar';
  if (c.includes(norm('بعلبك')) || c.includes(norm('الهرمل'))) return 'Baalbek-Hermel';
  return GOV[s.gov] || s.gov || null;
}
// The first two works approvals of the sheet, then every assignment.
function otherFunding(E, s) {
  const out = [];
  for (const w of (Array.isArray(s.works) ? s.works : []).slice(0, 2)) {
    if (w?.focal && w.type && /تأهيل/.test(String(w.type))) out.push(T('why.approved', { focal: w.focal, ref: w.approval || T('why.noRef') }));
  }
  for (const a of E.assigns(s.cerd)) out.push(T('why.assigned', { who: a.entity || a.impl || T('why.anEntity') }) + (a.status ? ' (' + String(a.status).toLowerCase() + ')' : ''));
  return out;
}
export function evaluate(E, s, src = 'table', strict = false) {
  const pin = povertyOf(s, E.table)[src] ?? null, own = ownOf(E, s), grp = governorate(s), ll = E.longList.has(String(s.cerd)), sl = E.shortList.has(String(s.cerd));
  const stored = 'students_stored' in s ? s.students_stored : s.students; // KfW counts the morning: never the total
  const am = +(s.students_am || stored || 0) || 0, pm = +(s.students_pm || 0) || 0, cap = +(s.cap_m || s.cap || 0) || 0;
  const fails = [], checks = [];
  if ((s.type || 'School') !== 'School') fails.push(T('why.tvet'));
  if (grp === 'Beirut') fails.push(T('why.beirut'));
  if (own === 'Rented') { if (ll) checks.push(T('why.ownConflict')); else fails.push(T('why.rented')); }
  else if (!['Owned', 'Gifted'].includes(own)) checks.push(T('why.ownConfirm'));
  if (pin == null) checks.push(T('why.noPoverty', { source: sourceLabel(src) }));
  else if (pin <= 14) fails.push(T('why.lowPoverty', { pct: pin, source: sourceLabel(src) }));
  if (am && cap) { if (am <= cap) (strict ? fails : checks).push(T('why.notCrowded', { am: count(am), cap: count(cap), pct: Math.round(am / cap * 100) })); }
  else checks.push(T('why.noCapacity'));
  const fund = otherFunding(E, s);
  if (fund.length) checks.push(T('why.otherFunding', { list: fund.join('; ') }));
  if (s.damage === 'Destroyed') checks.push(T('why.destroyed'));
  const tot = am + pm;
  const pts = { pov: povertyPoints(pin), ds: pm > 0 ? 2 : 0, gov: grp && grp !== 'Beirut' && !PHASE1.has(grp) ? 2 : 0, dem: tot >= 400 ? 2 : tot >= 200 ? 1 : 0 };
  return { s, pin, own, grp, am, pm, cap, fails, checks, pts, score: pts.pov + pts.ds + pts.gov + pts.dem, status: fails.length ? 'x' : checks.length ? 'v' : 'ok', ll, sl };
}
export const VIEWS = ['ev', 'ok', 'x', 'll', 'sl'];
const inK3View = { ev: (r) => r.status !== 'x', ok: (r) => r.status === 'ok', x: (r) => r.status === 'x', ll: (r) => r.ll, sl: (r) => r.sl };
export function kfw(E, state) {
  const k3 = { ...defaultState().k3, ...state.k3 };
  if (!SOURCES.includes(k3.src)) k3.src = 'table';
  let all = filtered(E, state.filters).map((s) => evaluate(E, s, k3.src, k3.strict));
  if (state.exclAssigned) all = all.filter((r) => !E.assigns(r.s.cerd).length);
  const counts = Object.fromEntries(VIEWS.map((v) => [v, all.filter(inK3View[v]).length]));
  const list = all.filter(inK3View[k3.view] || inK3View.sl).sort((a, b) => (a.status === 'x') - (b.status === 'x') || b.score - a.score || (b.pin || 0) - (a.pin || 0) || b.pts.ds - a.pts.ds || (b.am + b.pm) - (a.am + a.pm));
  list.forEach((r, i) => { r.rank = i + 1; });
  const have = new Set(E.schools.map((s) => String(s.cerd)));
  const missing = (set) => [...set].filter((c) => !have.has(c));
  return { ...k3, all, counts, list, shown: k3.top === 'all' ? list : list.slice(0, +k3.top), missingLong: missing(E.longList), missingShort: missing(E.shortList) };
}

// One row per school, the same shape for every type, for the parity check.
export function compareRows(result) {
  return result.all
    ? result.list.map((r) => ({ cerd: String(r.s.cerd), rank: r.rank, score: r.score, funded: null, status: r.status, reasons: [...r.fails, ...r.checks].join('; ') }))
    : result.rows.map((r) => ({ cerd: String(r.s.cerd), rank: r.rank, score: r.score, funded: r.funded, status: r.status, reasons: Object.keys(result.weights).map((k) => k + '=' + Math.round(r.f[k] * 100)).join(' ') }));
}

// What the map shows at #/map/priorities. recordsOf is needed for the same result as the page
// (ownership, facilities, shelter use, cost overrides); without it school.record is used.
export function selection(settings, schools, assignmentsOf, state, recordsOf) {
  const list = [...schools];
  const bySchool = new Map(list.map((s) => [s.cerd, s.record]));
  const E = engine({ schools: list, settings, assignmentsOf, recordsOf: recordsOf || ((c) => bySchool.get(c)) });
  const st = { ...defaultState(), ...state };
  if (st.type === 'kfw3') {
    const r = kfw(E, st);
    return { label: T('selection.kfw', { source: sourceLabel(r.src) }), items: r.shown.map((x) => ({ cerd: String(x.s.cerd), rank: x.rank, cost: null })) };
  }
  const r = rank(E, st);
  return { label: T('selection.funded', { type: T('type.' + r.type), budget: money(r.budget) }), items: r.rows.filter((x) => x.funded).map((x) => ({ cerd: String(x.s.cerd), rank: x.rank, cost: x.cost })) };
}

// ---- funding
export const LEVELS = [1, 2, 3, 4];
export const POTENTIAL = ['Expression of interest', 'Under review'];
export const MODALITY = ['Cash grant', 'Direct implementation', 'In-kind'];
export const FUND_STATUS = ['Expression of interest', 'Under review', 'Confirmed', 'Closed'];
export const confirmed = (f) => f.status === 'Confirmed' || f.status === 'Closed';
export function levelCost(E, s, n, part) {
  const w = s.c_war, f = s.c_func, ts = s.c_ts, tw = s.c_tw;
  if (part && n === 1) return tw ?? null;
  if (part && n === 2) return (tw != null || ts != null) ? (tw || 0) + (ts || 0) : null;
  if (n === 1) return w != null ? w : (s.c_tw ?? null);
  if (n === 2) return (w != null || ts != null) ? (w || 0) + (ts || 0) : null;
  if (n === 3) return (w != null || f != null) ? (w || 0) + (f || 0) : null;
  return costOf(E, s);
}
const counted = (E, a) => { const f = a.fund ? E.byFund.get(a.fund) : null; return !a.fund || !f || confirmed(f); };
export function schoolFin(E, s) {
  let fin = 0, pot = 0;
  for (const a of E.assigns(s.cerd)) { const x = +a.amount || 0; if (counted(E, a)) fin += x; else pot += x; }
  const cap = costOf(E, s);
  return { fin: cap ? Math.min(fin, cap) : fin, pot };
}
export function schoolGap(E, s, n, part) {
  const c = levelCost(E, s, n, part), { fin, pot } = schoolFin(E, s);
  if (c == null) return { cost: null, fin, pot, gap: null, st: 'none' };
  return { cost: c, fin: Math.min(fin, c), pot, gap: Math.max(0, c - fin), st: fin >= c && c > 0 ? 'full' : fin > 0 ? 'part' : 'wait' };
}
export function fundAgg(E, f) {
  let alloc = 0, contr = 0, spent = 0;
  const schools = new Set();
  for (const s of E.schools) for (const a of E.assigns(s.cerd)) {
    if (a.fund !== f.id) continue;
    alloc += +a.amount || 0; contr += +a.contractVal || 0; spent += +a.spent || 0; schools.add(s.cerd);
  }
  return { alloc, contr, spent, bal: (+f.amount || 0) - alloc, schools: schools.size };
}
export const sortFunds = (funds) => [...funds].sort((a, b) => FUND_STATUS.indexOf(b.status) - FUND_STATUS.indexOf(a.status) || (b.amount || 0) - (a.amount || 0));
const totals = () => ({ n: 0, cost: 0, fin: 0, gap: 0, full: 0, part: 0, wait: 0, none: 0 });
function addGap(t0, g) {
  t0.n++;
  if (g.cost == null) { t0.none++; return t0; }
  t0.cost += g.cost; t0.fin += g.fin; t0.gap += g.gap; t0[g.st]++;
  return t0;
}
export const VARIANTS = [[1, true], [1, false], [2, true], [2, false], [3, false], [4, false]];
export const needsByLevel = (E, list) => { const dmg = list.filter(isDamaged); return VARIANTS.map(([n, part]) => ({ level: n, partial: part, ...dmg.reduce((a, s) => addGap(a, schoolGap(E, s, n, part)), totals()) })); };
// by: 'gov', 'caza' or 'cl'. The area key '' means not recorded.
export function gapsByArea(E, list, by, n, part) {
  const groups = new Map();
  for (const s of list.filter(isDamaged)) {
    const k = (by === 'gov' ? s.gov : by === 'caza' ? s.caza : s.mcluster) || '';
    addGap(groups.get(k) || groups.set(k, { key: k, ...totals() }).get(k), schoolGap(E, s, n, part));
  }
  return [...groups.values()].sort((a, b) => b.gap - a.gap);
}
// The seven indicators: [key, value, words key of the explanation, its numbers] (words/funding.js, note_).
export function indicators(E, list, n, part) {
  const dmg = list.filter(isDamaged), costed = dmg.filter((s) => levelCost(E, s, n, part) != null), level = n + (part && n < 3 ? ' partial' : '');
  let env = 0, alloc = 0, cashAlloc = 0, cashSpent = 0;
  for (const f of E.funds.filter(confirmed)) { const g = fundAgg(E, f); env += +f.amount || 0; alloc += g.alloc; if (f.modality === 'Cash grant') { cashAlloc += g.alloc; cashSpent += g.spent; } }
  let cost = 0, fin = 0, full = 0, students = 0;
  for (const s of costed) { const g = schoolGap(E, s, n, part); cost += g.cost; fin += g.fin; if (g.st === 'full') full++; students += s.students || 0; }
  let base = 0, final = 0;
  for (const s of E.schools) for (const a of E.assigns(s.cerd)) if (a.contractVal && a.finalCost) { base += +a.contractVal; final += +a.finalCost; }
  const estimated = dmg.filter((s) => costOf(E, s)).length;
  return [
    ['estimates', percent(estimated, dmg.length), 'estimates', { n: count(estimated), total: count(dmg.length) }],
    ['allocation', percent(alloc, env), env ? 'allocation' : 'allocationNone', { a: money(alloc), b: money(env) }],
    ['spending', percent(cashSpent, cashAlloc), cashAlloc ? 'spending' : 'spendingNone', { a: money(cashSpent), b: money(cashAlloc) }],
    ['coverage', percent(fin, cost), 'coverage', { a: money(fin), b: money(cost), level }],
    ['schools', percent(full, dmg.length), 'schools', { n: count(full), total: count(dmg.length), level }],
    ['perSchool', costed.length ? money(cost / costed.length) : '—', students ? 'perStudent' : 'perLevel', { a: students ? money(cost / students) : '', level }],
    ['variance', base ? money(final - base) : '—', base ? 'variance' : 'varianceNone', { pct: base ? (final >= base ? '+' : '') + Math.round((final - base) / base * 100) : '', a: money(base) }],
  ];
}
