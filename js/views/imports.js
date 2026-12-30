// Export everything to one Excel file; import a sheet, see every change, then save only what was accepted.
import { addWords, t, W } from '../words.js';
import words from '../words/imports.js';
import * as store from '../store.js';
import { FIELDS, valueOf as fieldValue, shelterNow } from '../fields.js';
import { h, fill, button, field, select, arabic, number, date, empty, loading, csv, download, stepName, partnerName, keepFocus, toast } from '../ui.js';
import { readXlsx, readCsv, writeXlsx, XlsxError, columns, LIST, norm, forKey, FACT_KEYS, ALIAS, GOVS, PHONE, squash, blank, clean, same, asDate, isDateColumn, convert, findHeader, scalar } from '../xlsx.js';

addWords(words);
export const needs = ['facts'];
export const later = ['partners', 'cdr', 'lots', 'phones'];
export const css = ['imports'];

// Every school as the files hold it (a save's "was"), and its file.
function rawFacts() {
  const out = new Map();
  out.shard = new Map();
  for (const shard of store.SHARDS) for (const [cerd, fact] of Object.entries(store.file(`facts/${shard}.json`))) { out.set(cerd, fact || {}); out.shard.set(cerd, shard); }
  return out;
}
const SHARD_OF_GOV = Object.fromEntries(GOVS.map((g, i) => [g, ['beirut', 'mount-lebanon', 'north', 'beqaa', 'baalbek-hermel', 'south', 'nabatieh'][i]]));

function valueOf(fact, phones, c, cerd) {
  let v;
  if (c.kind === 'p') v = phones[cerd]?.[c.key];
  else if (c.kind === 'k') v = c.key === 'cerd' ? cerd : fact[c.key];
  else if (c.kind === 'x') v = fact.x?.[c.key];
  else v = fact[LIST[c.kind]]?.[c.n - 1]?.[c.part];
  if (v === undefined || v === null) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  return isDateColumn(c) ? asDate(v) : v;
}
function schoolSheet(facts, phones) {
  let assess = 2, works = 6;
  for (const f of facts.values()) { assess = Math.max(assess, f.assess?.length || 0); works = Math.max(works, f.works?.length || 0); }
  const cols = columns(assess, works);
  const keys = new Set(cols.filter((c) => c.kind === 'k').map((c) => c.key));
  const xs = new Set(cols.filter((c) => c.kind === 'x').map((c) => c.key));
  const more = new Set(), moreX = new Set();
  for (const f of facts.values()) {
    for (const k of Object.keys(f)) if (!keys.has(k) && !['x', 'works', 'assess', 'cerd', 'ops'].includes(k)) more.add(k);
    for (const k of Object.keys(f.x || {})) if (!xs.has(k)) moreX.add(k);
  }
  for (const k of [...more].sort()) cols.push({ header: `${k} (site)`, kind: 'k', key: k });
  for (const k of [...moreX].sort()) cols.push({ header: `x.${k} (site)`, kind: 'x', key: k });
  const cerds = [...facts.keys()].sort(store.compare);
  // Shift list values, shelter use and survey values, with the site's own names. They are not read back on import.
  const site = FIELDS.filter((f) => f.id.startsWith('ops.') || (f.file === 'records' && !['notes', 'costOverride', 'fundStatus'].includes(f.id)));
  const written = (f, s) => { const v = f.id === 'shelterNow' ? shelterNow(s) : fieldValue(f, s); return v === null || v === undefined ? '' : f.labels?.[v] || (typeof v === 'object' ? JSON.stringify(v) : v); };
  return [[...cols.map((c) => c.header), ...site.map((f) => t('imports.siteOnly', { name: f.label }))],
    ...cerds.map((cerd) => { const s = { ...facts.get(cerd), cerd }; return [...cols.map((c) => valueOf(facts.get(cerd), phones, c, cerd)), ...site.map((f) => written(f, s))]; })];
}
const names = (facts, cerd) => facts.get(cerd)?.name || '';
function trackerSheet(facts) {
  const head = [t('tracker.partner'), 'CERD', t('fields.name'), t('fields.gov'), t('fields.caza'), t('tracker.status'), t('imports.scope'), t('imports.note'), t('imports.amount'), t('imports.fund'), t('imports.contractor'), ...store.STEPS.map(stepName), t('imports.nextStep'), t('imports.waiting')];
  return [head, ...store.assignments().map((r) => {
    const a = r.a, p = store.progress(a), f = facts.get(r.cerd) || {};
    return [partnerName(a), r.cerd, f.name || '', f.gov || '', f.caza || '', a.status, store.str(a.scope), store.str(a.note), a.amount ?? '', store.str(a.fund), store.str(a.contractor),
      ...store.STEPS.map((k) => { const s = a.track[k]; return !s ? '' : s.na ? t('panel.notNeeded') : s.d ? asDate(s.d) : t('steps.done'); }),
      p.step ? stepName(p.step) : t('tracker.allDone'), p.waiting && p.wait !== null ? p.wait : ''];
  })];
}
const cdrList = () => Object.entries(store.file('cdr.json')).flatMap(([cerd, list]) => (Array.isArray(list) ? list : []).map((a) => ({ cerd, a })));
function cdrSheet(facts) {
  const keys = ['batch', 'lot', 'contractor', 'supervisor', 'tenderNo', 'tenderUrl', 'scope', 'note', 'amount'];
  const head = ['CERD', t('fields.name'), t('fields.gov'), t('fields.caza'), t('tracker.partner'), t('tracker.status'), ...keys.map((k) => t('imports.' + k))];
  return [head, ...cdrList().map(({ cerd, a }) => {
    const f = facts.get(cerd) || {};
    return [cerd, f.name || '', f.gov || '', f.caza || '', store.str(a.entity), store.str(a.status), ...keys.map((k) => a[k] ?? '')];
  })];
}
function phoneSheet(facts, phones) {
  const keys = ['director_tel', 'school_tel', 'focal_tel', 'director_tel_previous'];
  return [['CERD', t('fields.name'), t('imports.directorTel'), t('imports.schoolTel'), t('imports.focalTel'), t('imports.previousTel')],
    ...Object.keys(phones).sort(store.compare).map((cerd) => [cerd, names(facts, cerd), ...keys.map((k) => store.str(phones[cerd]?.[k]))])];
}
function save(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function compareFile(book, facts, phones) {
  const all = columns(9, 30), exact = new Map(all.map((c) => [c.header, c]));
  const folded = new Map();
  for (const c of all) { const k = c.header.toLowerCase(); folded.set(k, folded.has(k) ? null : c); }
  const column = (head) => {
    const site = /^(x\.)?(\w+) \(site\)$/.exec(head);
    if (site) return { header: head, kind: site[1] ? 'x' : 'k', key: site[2], site: true };
    return exact.get(head) || (head.toLowerCase() === 'cerd' ? exact.get('CERD') : folded.get(head.toLowerCase())) || null;
  };
  const found = findHeader(book.sheets, column);
  if (!found) return null;
  const used = new Map(), unmatched = [];
  const dest = (c) => `${c.kind}:${c.n || ''}:${c.part || c.key}`;
  found.heads.forEach((head, i) => {
    const c = head && column(head);
    if (c && !used.has(dest(c))) used.set(dest(c), { ...c, i, header: head });
    else if (head) unmatched.push(c ? t('imports.repeated', { name: head }) : head);
    else if (found.sheet.rows.some((row) => !blank(row[i]))) unmatched.push(t('imports.noName', { n: i + 1 }));
  });
  const missing = columns().filter((c) => !used.has(dest(c))).map((c) => c.header);
  const cerdAt = used.get('k::cerd').i;
  const cols = [...used.values()].filter((c) => !(c.kind === 'k' && c.key === 'cerd'));

  const phoneSheetOf = book.sheets.find((s) => s !== found.sheet && s.rows[0]?.map(squash).includes(t('imports.schoolTel')));
  const extraPhones = new Map();
  if (phoneSheetOf) {
    const head = phoneSheetOf.rows[0].map(squash);
    const at = { director_tel: head.indexOf(t('imports.directorTel')), school_tel: head.indexOf(t('imports.schoolTel')), focal_tel: head.indexOf(t('imports.focalTel')) };
    for (const row of phoneSheetOf.rows.slice(1)) extraPhones.set(squash(row[head.indexOf('CERD')]), Object.fromEntries(Object.entries(at).map(([k, i]) => [k, row[i]])));
  }

  // A number that differs from a school's only by leading zeros or spaces is that school, once someone confirms it.
  const bare = (c) => c.replace(/\s+/g, '').replace(/^0+(?=.)/, '').toUpperCase();
  const known = new Map(), named = new Map();
  for (const [c, f] of facts) { known.set(bare(c), known.has(bare(c)) ? null : c); named.set(store.fold(f.name).trim(), c); }
  const out = { sheet: found.sheet.name, headerRow: found.row + 1, unmatched, missing, changes: [], news: [], asked: [], problems: [], same: 0,
    skipped: book.sheets.filter((s) => s !== found.sheet && s !== phoneSheetOf).map((s) => s.name) };
  const rows = [];
  const seen = new Map();
  const gone = new Map();
  const lose = (column, v) => { if (v !== undefined && v !== null && v !== '') (gone.get(column) || gone.set(column, []).get(column)).push(v); };
  for (let r = found.row + 1; r < found.sheet.rows.length; r++) {
    const row = found.sheet.rows[r];
    if (!row.some((v) => !blank(v))) continue;
    const written = squash(row[cerdAt]);
    const cerd = facts.has(written) ? written : known.get(bare(written)) || written.replace(/\s+/g, '');
    rows.push({ r, row, cerd, written });
    seen.set(bare(cerd), (seen.get(bare(cerd)) || 0) + 1);
  }
  for (const { r, row, cerd, written } of rows) {
    const bad = (header, value, why) => out.problems.push({ row: r + 1, cerd, column: header, value: norm(value).slice(0, 200), why });
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(cerd) || ['__proto__', 'constructor', 'prototype'].includes(cerd)) { bad('CERD', cerd, 'noCerd'); continue; }
    if (seen.get(bare(cerd)) > 1) { bad('CERD', cerd, 'twice'); continue; }
    const fact = facts.get(cerd), old = fact || {}, tel = phones[cerd] || {};
    const name = fact ? store.str(fact.name) : '';
    const mine = [], focal = [], groups = { a: new Map(), w: new Map() };
    const add = (file, path, header, before, value, more) => mine.push({ file, cerd, name, path, field: header, old: before, new: value, on: true, also: [], ...more });
    const strip = (c, raw) => {
      if ((c.part !== 'focal' && c.key !== 'kitchen_focal_point') || typeof raw !== 'string') return raw;
      const hit = PHONE.exec(raw);
      if (!hit) return raw;
      focal.push(hit[0]);
      return raw.replace(new RegExp(PHONE, 'g'), '').replace(/^[\s\-/,()]+|[\s\-/,()]+$/g, '');
    };
    const phoneValues = { director_tel: [], school_tel: [], focal_tel: [] };
    for (const c of cols) {
      const raw = row[c.i] ?? '';
      if (c.kind === 'p') { if (blank(raw)) lose(c.header, tel[c.key]); else phoneValues[c.key].push({ raw, header: c.header }); continue; }
      if (c.part) {
        if (blank(raw) && !found.sheet.links.has(r + ',' + c.i)) { lose(c.header, old[LIST[c.kind]]?.[c.n - 1]?.[c.part]); continue; }
        if (!groups[c.kind].has(c.n)) groups[c.kind].set(c.n, []);
        groups[c.kind].get(c.n).push({ c, raw });
        continue;
      }
      const before = c.kind === 'x' ? old.x?.[c.key] : old[c.key];
      if (before !== undefined && before !== null && !scalar(before)) { if (!blank(raw) && !same(raw, before)) bad(c.header, raw, 'fixed'); continue; }
      if (blank(raw)) lose(c.header, before);
      const res = convert(c, strip(c, raw), before, found.sheet.links.get(r + ',' + c.i));
      if (!res) continue;
      if (res.why) bad(c.header, raw, res.why);
      else if (c.kind === 'k' && !FACT_KEYS.has(c.key)) bad(c.header, raw, 'fixed');
      else add('facts', c.kind === 'x' ? 'x.' + c.key : c.key, c.header, before, res.value);
    }
    for (const kind of ['a', 'w']) {
      const list = Array.isArray(old[LIST[kind]]) ? old[LIST[kind]] : [];
      const taken = new Set();
      let last = -1;
      for (const n of [...groups[kind].keys()].sort((a, b) => a - b)) {
        const cells = groups[kind].get(n).map(({ c, raw }) => ({ c, raw, value: strip(c, raw), link: found.sheet.links.get(r + ',' + c.i) }));
        // Its own place. Where the school has fewer entries: the one that already says the same, or a new one.
        let index = n - 1;
        if (index >= list.length || taken.has(index)) {
          const at = list.findIndex((item, i) => !taken.has(i) && cells.every((x) => !convert(x.c, x.value, item?.[x.c.part], x.link)));
          index = at >= 0 ? at : Math.min(n - 1, Math.max(list.length, last + 1));
        }
        taken.add(index);
        last = Math.max(last, index);
        for (const { c, raw, value, link } of cells) {
          const before = list[index]?.[c.part];
          const res = convert(c, value, before, link);
          if (!res) continue;
          if (res.why) bad(c.header, raw, res.why);
          else add('facts', LIST[kind], c.header, before, res.value, { sub: { index, part: c.part } });
        }
      }
    }
    const extra = extraPhones.get(written) || {};
    for (const key of Object.keys(phoneValues)) if (!blank(extra[key])) phoneValues[key].push({ raw: extra[key], header: t('imports.' + { director_tel: 'directorTel', school_tel: 'schoolTel', focal_tel: 'focalTel' }[key]) });
    if (focal.length && !phoneValues.focal_tel.length && !tel.focal_tel) phoneValues.focal_tel.push({ raw: focal[0], header: t('imports.focalTel') });
    const digits = (v) => String(v).replace(/\D/g, '').replace(/^(00)?961/, '').replace(/^0+/, '');
    for (const [key, values] of Object.entries(phoneValues)) {
      const before = tel[key];
      // a number cell has lost its leading zero: the same digits are the same number
      const news = values.filter((v) => !same(v.raw, before) && !(typeof v.raw === 'number' && digits(v.raw) === digits(before || '')));
      if (!news.length) continue;
      if (new Set(news.map((v) => digits(v.raw))).size > 1) bad(news[0].header, '', 'twoValues');
      else if (!/^[\d +\-/]{1,60}$/.test(clean(news[0].raw, key))) bad(news[0].header, news[0].raw, 'phone');
      else add('phones', key, news[0].header, before, clean(news[0].raw, key));
    }
    const explicit = new Set(mine.filter((m) => m.file === 'facts' && !m.sub).map((m) => m.path));
    for (const m of [...mine]) {
      const follow = [];
      if (m.sub && m.path === 'assess' && m.sub.index === 0 && ALIAS[m.sub.part]) follow.push([ALIAS[m.sub.part], forKey(ALIAS[m.sub.part], m.new)]);
      if (m.path === 'shelter26') follow.push(['sh_active', m.new]);
      if (m.path === 'cap_m' && old.cap !== undefined) follow.push(['cap', m.new]);
      if (m.path === 'students_am' && old.students !== undefined && same(old.students, old.students_am)) follow.push(['students', m.new]);
      for (const [key, value] of follow) if (!explicit.has(key) && !same(old[key], value)) m.also.push({ path: key, old: old[key], new: value });
    }
    if (fact) {
      if (mine.length && cerd !== written) {
        for (const m of mine) { m.on = false; m.asked = true; }
        out.asked.push({ row: r + 1, written, cerd, name, changes: mine });
      }
      if (mine.length) out.changes.push(...mine); else out.same++;
      continue;
    }
    const made = {}, phone = {};
    for (const m of mine) {
      if (m.file === 'phones') phone[m.path] = m.new;
      else if (m.sub) { const list = (made[m.path] ||= []); (list[m.sub.index] ||= {})[m.sub.part] = m.new; }
      else if (m.path.startsWith('x.')) (made.x ||= {})[m.path.slice(2)] = m.new;
      else made[m.path] = m.new;
      for (const a of m.also) made[a.path] = a.new;
    }
    if (!made.name || !made.caza || !made.type || !GOVS.includes(made.gov) || !/^(?=.*\d)[A-Za-z0-9]{1,12}$/.test(cerd)) bad('CERD', cerd, 'newSchool');
    else out.news.push({ cerd, name: made.name, set: made, phones: phone, on: false, like: named.get(store.fold(made.name).trim()) });
  }
  // A column sorted on its own moves values between schools: nearly every value that leaves one turns up at another.
  const byColumn = new Map();
  for (const m of out.changes) (byColumn.get(m.field) || byColumn.set(m.field, []).get(m.field)).push(m);
  out.moved = [];
  for (const [column, list] of byColumn) {
    if (list.length < 10) continue;
    const net = new Map(), count = (v, d) => { const k = norm(v); net.set(k, (net.get(k) || 0) + d); };
    for (const m of list) { count(m.new, 1); count(m.old, -1); }
    for (const v of gone.get(column) || []) { count('', 1); count(v, -1); }
    let lost = 0;
    for (const n of net.values()) if (n < 0) lost -= n;
    if (lost > list.length / 10) continue;
    for (const m of list) { m.on = false; m.asked = true; }
    out.moved.push({ column, n: list.length, changes: list });
  }
  // Many columns at once: the school numbers themselves are out of line, so nothing in the file is ticked.
  if (out.moved.length > 3) {
    for (const m of out.changes) { m.on = false; m.asked = true; }
    out.moved = [{ column: ['CERD', ...out.moved.slice(0, 3).map((c) => c.column)].join(', '), n: new Set(out.changes.map((m) => m.cerd)).size, changes: out.changes }];
  }  return out;
}

function planSave(result, facts) {
  const items = [], bySchool = new Map();
  const itemFor = (file, cerd, space = 1) => {
    const key = file + '\n' + cerd;
    let item = bySchool.get(key);
    if (!item || Object.keys(item.set).length + space > 60) { item = { file, cerd, to: file === 'phones' ? 'phones' : facts.shard.get(cerd), set: {}, was: {}, n: {}, link: [] }; bySchool.set(key, item); items.push(item); }
    return item;
  };
  const lists = new Map();
  for (const m of result.changes) {
    if (!m.on) continue;
    let item;
    if (m.sub) {
      const key = m.cerd + '\n' + m.path;
      let entry = lists.get(key);
      if (!entry) {
        item = itemFor('facts', m.cerd, 8);
        const before = facts.get(m.cerd)?.[m.path];
        entry = { item, list: structuredClone(Array.isArray(before) ? before : []) };
        item.set[m.path] = entry.list; item.was[m.path] = before ?? null; item.n[m.path] = 0;
        lists.set(key, entry);
      }
      item = entry.item;
      while (entry.list.length <= m.sub.index) entry.list.push({});
      entry.list[m.sub.index][m.sub.part] = m.new;
      item.n[m.path]++;
    } else {
      item = itemFor(m.file, m.cerd, 1 + m.also.length);
      item.set[m.path] = m.new; item.was[m.path] = m.old ?? null; item.n[m.path] = 1;
    }
    for (const a of m.also) { item.set[a.path] = a.new; item.was[a.path] = a.old ?? null; item.n[a.path] = 0; }
    if (m.also.length) item.link.push([m.path, ...m.also.map((a) => a.path)]);
  }
  for (const s of result.news) {
    if (!s.on) continue;
    items.push({ file: 'facts', cerd: s.cerd, to: s.set.caza === 'عكار' ? 'akkar' : SHARD_OF_GOV[s.set.gov], alone: true, set: { '': s.set }, was: { '': null }, n: { '': 1 } });
    if (Object.keys(s.phones).length) items.push({ file: 'phones', cerd: s.cerd, for: s.cerd, to: 'phones', set: { ...s.phones }, was: Object.fromEntries(Object.keys(s.phones).map((k) => [k, null])), n: Object.fromEntries(Object.keys(s.phones).map((k) => [k, 0])) });
  }
  return inOrder(items);
}
const wire = ({ file, cerd, set, was }) => ({ file, cerd, set, was });
const countOf = (item) => Object.keys(item.set).reduce((s, k) => s + (item.n[k] || 0), 0);
// School files first (a new school exists before its phone numbers), one file after another.
const inOrder = (items) => items.sort((a, b) => (a.to === 'phones') - (b.to === 'phones') || store.compare(a.to, b.to));
// One save: changes of one file only, at most 100, because the server has little computing time per request.
function nextGroup(queue) {
  let size = 0, n = 0;
  while (n < queue.length && n < 100 && queue[n].to === queue[0].to && (!n || (!queue[n].alone && !queue[0].alone))) {
    size += JSON.stringify(wire(queue[n])).length * 1.6;
    if (n && size > 400000) break;
    n++;
  }
  return queue.splice(0, n);
}
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const tryLater = (code, status) => code === 'busy' || code === 'unknown' || status >= 500;
// Sends one group, and once more after a moment if the server was busy. Sending twice is safe:
// values that are already as sent count as saved.
async function send(chunk) {
  for (let turn = 0; ; turn++) {
    try {
      const res = await store.save(chunk.map(wire));
      if (turn || !res.failed.some((f) => tryLater(f.error))) return res;
    } catch (e) {
      if (turn || !tryLater(e.code, e.status)) throw e;
    }
    await pause(1500);
  }
}

// Saves the queue group by group. state collects what happened; stop() says whether to end before the next group.
async function saveAll(queue, state, tell, stop) {
  let again = 0;
  const drop = (item, path, now) => {
    const linked = (item.link || []).filter((g) => g.includes(path)).flat();
    for (const p of path === '' && !('' in item.set) ? Object.keys(item.set) : [path, ...linked]) {
      if (!(p in item.set)) continue;
      state.conflicts.push(p === path || path === '' ? { cerd: item.cerd, path: p, now } : { cerd: item.cerd, path: p, follows: path });
      delete item.set[p]; delete item.was[p];
    }
  };
  while (queue.length && !stop()) {
    let chunk = nextGroup(queue).filter((item) => !item.for || state.added.has(item.for) || !state.nophone.push(item.cerd)), error = null;
    for (let round = 0; chunk.length && round < 20 && !error; round++) {
      try {
        const { saved, failed } = await send(chunk);
        for (const i of saved) { state.done += countOf(chunk[i]); state.saved.push(chunk[i]); if ('' in chunk[i].set) state.added.add(chunk[i].cerd); }
        const back = [];
        for (const f of failed) {
          const item = chunk[f.i];
          if (f.error === 'conflict') for (const p of Object.keys(item.set)) state.conflicts.push({ cerd: item.cerd, path: p, now: null });
          else back.push(item);
        }
        chunk = [];
        if (back.length) {
          queue.unshift(...back);
          if (!saved.length || ++again > 3) error = { code: failed[0].error };
        }
      } catch (e) {
        if (e.code === 'conflict' && e.data?.items?.length) {
          // nothing of this group was written: leave the changed ones out and send the rest
          for (const x of e.data.items) if (chunk[x.i]) drop(chunk[x.i], x.path, x.now);
          chunk = chunk.filter((i) => Object.keys(i.set).length);
        } else if (e.status >= 400 && e.status < 500 && (chunk.length === 1 || Number.isInteger(e.data?.i)) && !['signin', 'role', 'too_many'].includes(e.code)) {
          const [item] = chunk.splice(e.data?.i || 0, 1);
          for (const p of Object.keys(item.set)) state.refused.push({ cerd: item.cerd, path: p, why: e.text, code: e.code });
        } else error = e;
      }
    }
    if (chunk.length) { error ||= { code: 'busy' }; queue.unshift(...chunk); }
    tell();
    if (error) return error;
    if (queue.length) await pause(250);
  }
  return null;
}
export function render(el, ctx) {
  const root = h('div', { class: 'imports' });
  el.append(h('h1', null, t('nav.imports')), root);

  const boxes = ['Schools', 'Tracker', 'Cdr', 'Phones'].map((id) => ({ id, box: h('input', { type: 'checkbox', checked: id !== 'Phones' }), text: h('span') }));
  const said = h('p', { class: 'quiet', role: 'status' });
  const go = button(t('imports.download'), { class: 'primary', onclick: exportFile });
  function counts() {
    const n = { Schools: rawFacts().size, Tracker: store.assignments().length, Cdr: cdrList().length, Phones: Object.keys(store.file('phones.json')).length };
    for (const b of boxes) fill(b.text, t('imports.sheet' + b.id, { n: store.loaded({ Schools: 'facts', Tracker: 'partners', Cdr: 'cdr', Phones: 'phones' }[b.id]) ? number(n[b.id]) : '…' }));
  }
  async function exportFile() {
    const on = Object.fromEntries(boxes.map((b) => [b.id, b.box.checked]));
    if (!Object.values(on).some(Boolean)) { fill(said, t('imports.chooseSheet')); return; }
    go.disabled = true;
    fill(said, t('imports.preparing'));
    try {
      await store.load(['facts', 'partners', 'cdr', 'phones', 'records']);
      const facts = rawFacts(), phones = store.file('phones.json');
      const sheets = [];
      if (on.Schools) sheets.push({ name: t('imports.nameSchools'), rows: schoolSheet(facts, on.Phones ? phones : {}) });
      if (on.Tracker) sheets.push({ name: t('imports.nameTracker'), rows: trackerSheet(facts) });
      if (on.Cdr) sheets.push({ name: t('imports.nameCdr'), rows: cdrSheet(facts) });
      if (on.Phones) sheets.push({ name: t('imports.namePhones'), rows: phoneSheet(facts, phones) });
      const blob = await writeXlsx(sheets, { compress: true });
      const name = `mehe-schools-${store.today()}.xlsx`;
      save(name, blob);
      fill(said, t('imports.exported', { name, size: blob.size > 1e6 ? (blob.size / 1e6).toFixed(1) + ' MB' : Math.ceil(blob.size / 1000) + ' KB' }));
    } catch (e) { fill(said, e.text || t('states.error')); }
    go.disabled = false;
  }
  root.append(h('section', { 'aria-labelledby': 'export-title' },
    h('h2', { id: 'export-title' }, t('imports.exportTitle')), h('p', { class: 'quiet' }, t('imports.exportText')),
    h('fieldset', null, h('legend', null, t('imports.what')), boxes.map((b) => h('label', { class: 'check' }, b.box, b.text))),
    go, said));
  counts();

  if (!ctx.canEdit) return { update: counts };

  const file = h('input', { type: 'file', accept: '.xlsx,.csv' });
  const area = h('div', { class: 'import-area' });
  let saving = false, stop = '', reading = 0;
  const warn = (e) => { if (saving) e.preventDefault(); };
  window.addEventListener('beforeunload', warn);
  ctx.onLeave(() => { window.removeEventListener('beforeunload', warn); if (saving) stop = 'left'; reading++; });
  file.addEventListener('change', () => { if (file.files[0]) read(file.files[0]); });
  root.append(h('section', { 'aria-labelledby': 'import-title' },
    h('h2', { id: 'import-title' }, t('imports.importTitle')), h('p', { class: 'quiet' }, t('imports.importText')),
    field(t('imports.file'), file), area));

  async function read(chosen) {
    const mine = ++reading;
    const fail = (key) => fill(area, h('p', { class: 'bad', role: 'alert' }, t('imports.errors.' + key)));
    fill(area, loading(t('imports.file'), 3), h('p', { role: 'status' }, t('imports.reading')));
    let book;
    try {
      if (chosen.size > 30e6) return fail('too_big');
      const buffer = await chosen.arrayBuffer();
      const magic = new Uint8Array(buffer.slice(0, 4));
      const zipOrOld = (magic[0] === 0x50 && magic[1] === 0x4b) || (magic[0] === 0xd0 && magic[1] === 0xcf);
      book = zipOrOld || /\.xls[xm]?$/i.test(chosen.name) ? await readXlsx(buffer) : readCsv(buffer);
    } catch (e) { return fail(e instanceof XlsxError ? e.code : 'unread'); }
    try {
      await store.load(['facts', 'phones']);
      await store.refresh();
    } catch { return fail('load'); }
    if (mine !== reading) return;
    const facts = rawFacts();
    let result;
    try { result = compareFile(book, facts, store.file('phones.json')); } catch (e) { console.error(e); return fail('unread'); }
    if (!result) return fail('noHeader');
    preview(result, facts);
  }

  const shown = (v) => (v === undefined || v === null || v === '' ? h('span', { class: 'quiet' }, t('imports.empty')) : arabic(typeof v === 'object' ? JSON.stringify(v) : /^\d{4}-\d\d-\d\d$/.test(v) ? date(v) : String(v)));

  function preview(result, facts) {
    let page = 0, only = '';
    const rows = () => (only ? result.changes.filter((m) => m.field === only) : result.changes);
    const table = h('div', { class: 'chg-box' }), problems = h('div');
    const accept = button('', { class: 'primary', onclick: start });
    const hint = h('span', { class: 'quiet' });
    const total = () => result.changes.filter((m) => m.on).length + result.news.filter((s) => s.on).length;
    function label() {
      const n = total();
      fill(accept, t('imports.accept', { n }));
      accept.disabled = !n;
      fill(hint, n ? null : t('imports.nothingTicked'));
    }
    const tick = (m, name) => h('input', { type: 'checkbox', checked: m.on, 'aria-label': name, onchange: (e) => { m.on = e.target.checked; label(); } });
    function draw() {
      const list = rows();
      page = Math.max(0, Math.min(page, Math.ceil(list.length / 100) - 1));
      const part = list.slice(page * 100, page * 100 + 100);
      const head = (k) => h('th', { scope: 'col' }, t(k));
      keepFocus(table, () => fill(table,
        h('table', { class: 'chg' },
          h('thead', null, h('tr', null, h('th', null, h('span', { class: 'sr' }, t('imports.changes'))), head('imports.school'), head('imports.field'), head('imports.old'), head('imports.new'))),
          h('tbody', null, part.map((m) => h('tr', null,
            h('td', { class: 'c-tick' }, h('label', { class: 'tick' }, tick(m, t('imports.tickOne', { field: m.field, cerd: m.cerd })))),
            h('td', { class: 'c-school' }, h('a', { href: '#/school/' + encodeURIComponent(m.cerd) }, arabic(m.name, 'b')), h('small', null, t('tracker.cerd', { cerd: m.cerd }))),
            h('td', { class: 'c-field', dir: 'auto' }, m.field, m.also.length ? h('small', null, t('imports.also', { fields: m.also.map((a) => W.fields[a.path] || a.path).join(', ') })) : null),
            h('td', { class: 'c-old', 'data-label': t('imports.old') }, shown(m.old)),
            h('td', { class: 'c-new', 'data-label': t('imports.new') }, h('b', null, shown(m.new))))))),
        list.length > 100 ? h('nav', { class: 'pager', 'aria-label': t('tracker.pages') },
          button(t('imports.previous'), { id: 'imp-prev', disabled: !page, onclick: () => { page--; draw(); } }),
          h('span', null, t('imports.range', { from: number(page * 100 + 1), to: number(page * 100 + part.length), total: number(list.length) })),
          button(t('imports.next'), { id: 'imp-next', disabled: page * 100 + 100 >= list.length, onclick: () => { page++; draw(); } })) : null));
    }
    const byField = new Map();
    for (const m of result.changes) byField.set(m.field, (byField.get(m.field) || 0) + 1);
    const filter = select([['', t('imports.allFields', { n: number(result.changes.length) })], ...[...byField].map(([f, n]) => [f, t('imports.fieldOption', { field: f, n: number(n) })])], '');
    filter.addEventListener('change', () => { only = filter.value; page = 0; draw(); });
    const setAll = (on) => { for (const m of rows()) if (!on || !m.asked) m.on = on; label(); draw(); };

    const badRows = new Set(result.problems.map((p) => p.row)).size;
    const why = (p) => t('imports.why.' + p.why);
    const fold = (key, items) => (items.length ? h('details', null, h('summary', null, t(key, { n: number(items.length) })), h('ul', { class: 'plainlist' }, items.map((x) => h('li', { dir: 'auto' }, x)))) : null);
    fill(problems, result.problems.length ? h('details', { open: result.problems.length <= 10 },
      h('summary', null, t('imports.problems', { n: number(result.problems.length) })),
      h('ul', { class: 'plainlist' }, result.problems.slice(0, 100).map((p) => h('li', { dir: 'auto' }, t('imports.problemRow', { row: p.row, cerd: p.cerd || '?', column: p.column, why: why(p) }), p.value ? [': ', arabic(p.value)] : null))),
      result.problems.length > 100 ? h('p', null, t('imports.moreProblems', { n: number(result.problems.length - 100) })) : null,
      button(t('imports.downloadProblems'), { onclick: () => download('mehe-import-not-understood.csv', csv([[t('imports.row'), 'CERD', t('imports.column'), t('imports.value'), t('imports.reason')], ...result.problems.map((p) => [p.row, p.cerd, p.column, p.value, why(p)])])) })) : null);

    const summary = h('p', { class: 'summary', tabindex: '-1', role: 'status' },
      [['changedCount', new Set(result.changes.map((m) => m.cerd)).size], ['newCount', result.news.length], ['sameCount', result.same], ['badCount', badRows]]
        .map(([k, n]) => h('b', { 'data-count': k }, t('imports.' + k, { n }))));
    const news = result.news.length ? h('fieldset', { class: 'news' }, h('legend', null, t('imports.newSchools')),
      h('p', { class: 'quiet' }, t('imports.newText')),
      result.news.slice(0, 200).map((s) => h('label', { class: 'check' }, tick(s, t('imports.newSchool', { name: s.name, cerd: s.cerd })), h('span', { dir: 'auto' }, t('imports.newSchool', { name: s.name, cerd: s.cerd }), s.like ? h('b', { class: 'warn' }, ' ' + t('imports.sameName', { cerd: s.like })) : null)))) : null;
    const asked = result.asked.length ? h('fieldset', { class: 'asked' }, h('legend', null, t('imports.confirmNumbers')),
      result.asked.slice(0, 200).map((a) => h('label', { class: 'check' },
        h('input', { type: 'checkbox', onchange: (e) => { for (const m of a.changes) m.on = e.target.checked; label(); draw(); } }),
        h('span', { dir: 'auto' }, t('imports.confirmNumber', { row: a.row, written: a.written, cerd: a.cerd, n: a.changes.length }), ' ', arabic(a.name))))) : null;

    const moved = result.moved.map((c) => h('div', { class: 'discard moved', role: 'alert' },
      h('p', { dir: 'auto' }, t('imports.movedColumn', { column: c.column, n: c.n })),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: (e) => { for (const m of c.changes) m.on = e.target.checked; label(); draw(); } }),
        h('span', null, t('imports.movedAccept', { n: c.changes.length })))));

    fill(area,
      h('p', { class: 'quiet' }, t('imports.fromSheet', { sheet: result.sheet, row: result.headerRow }), result.skipped.length ? ' ' + t('imports.otherSheets', { names: result.skipped.join(', ') }) : ''),
      summary, moved, fold('imports.unmatched', result.unmatched), fold('imports.missing', result.missing), problems, asked, news,
      result.changes.length ? [h('h3', null, t('imports.changes')),
        h('div', { class: 'chg-tools' }, field(t('imports.byField'), filter), button(t('imports.tickShown'), { onclick: () => setAll(true) }), button(t('imports.untickShown'), { onclick: () => setAll(false) })),
        table] : null,
      result.changes.length || result.news.length ? h('p', { class: 'accept' }, accept, ' ', hint) : empty(t('imports.noChanges')));
    if (result.changes.length) draw();
    label();
    summary.focus({ preventScroll: true });

    function start() {
      if (saving || !total()) return;
      const items = planSave(result, facts);
      file.disabled = true;
      run(items, { done: 0, total: items.reduce((s, i) => s + countOf(i), 0), saved: [], conflicts: [], refused: [], nophone: [], added: new Set() });
    }
  }

  async function run(queue, state) {
    saving = true; stop = '';
    const text = h('p', { role: 'status' }), bar = h('progress', { max: state.total || 1, value: state.done });
    const halt = button(t('imports.stop'), { onclick: () => { stop = 'asked'; halt.disabled = true; fill(halt, t('imports.stopping')); } });
    const tell = () => { bar.value = state.done; fill(text, t('imports.saving', { done: number(state.done), total: number(state.total) })); };
    fill(area, text, bar, halt);
    tell();
    halt.focus();
    const error = await saveAll(queue, state, tell, () => stop);
    saving = false;
    file.disabled = false;
    file.value = '';
    if (stop === 'left') { setTimeout(() => toast(t('imports.left', { done: state.done, total: state.total }), true), 600); return; }
    finish(queue, state, error);
  }

  function finish(queue, state, error) {
    const rest = queue.length;
    const n = { done: number(state.done), total: number(state.total) };
    // the server's texts say nothing was saved: not so once some groups are in
    const why = !error ? '' : ['signin', 'role', 'too_many'].includes(error.code) ? error.text : t('imports.noAnswer');
    const head = h('p', { class: error || rest ? 'bad' : 'ok', tabindex: '-1', role: 'alert' },
      error ? t('imports.broke', { why, ...n }) : rest ? t('imports.stopped', n) : t('imports.done', { n: state.done }));
    const lines = (key, items, line) => (items.length ? h('div', null, h('h3', null, t(key, { n: number(items.length) })),
      h('ul', { class: 'plainlist' }, items.slice(0, 200).map((x) => h('li', { dir: 'auto' }, t(x.follows ? 'imports.followsLine' : x.path === '' && (x.code || 'exists') === 'exists' ? 'imports.takenLine' : line, { why: x.why, cerd: x.cerd, field: x.path || t('imports.school'), other: x.follows, now: norm(x.now) || t('imports.empty') }))))) : null);
    const undoable = state.saved.filter((i) => !('' in i.set) && !i.for);
    const added = state.saved.filter((i) => '' in i.set).map((i) => i.cerd);
    const undoCount = undoable.reduce((s, i) => s + countOf(i), 0);
    const undone = h('div', { role: 'status' });
    const undo = undoCount ? button(t('imports.undo', { n: undoCount }), { onclick: () => putBack(undoable, undoCount, undo, undone) }) : null;
    fill(area, head,
      rest ? button(t('imports.saveRest'), { class: 'primary', onclick: () => run(queue, state) }) : null,
      lines('imports.conflicts', state.conflicts, 'imports.conflictLine'),
      lines('imports.refused', state.refused, 'imports.refusedLine'),
      lines('imports.noPhone', state.nophone.map((cerd) => ({ cerd })), 'imports.noPhoneLine'),
      added.length ? h('p', { class: 'quiet' }, t('imports.undoNew', { cerds: added.join(', ') })) : null,
      undo, undone);
    head.focus();
  }

  async function putBack(items, total, pressed, out) {
    pressed.disabled = true;
    const queue = inOrder(items.map((i) => ({ file: i.file, cerd: i.cerd, to: i.to, set: { ...i.was }, was: { ...i.set }, n: i.n })));
    const state = { done: 0, saved: [], conflicts: [], refused: [], nophone: [], added: new Set() };
    saving = true;
    const error = await saveAll(queue, state, () => {}, () => false);
    saving = false;
    const n = state.done;
    pressed.disabled = false;
    if (error) return fill(out, h('p', { class: 'bad' }, error.text || t('errors.server')));
    pressed.remove();
    fill(out, h('p', null, n === total ? t('imports.undone', { n }) : t('imports.undoPartly', { n: number(n), total: number(total) })));
  }

  return { update: counts };
}

