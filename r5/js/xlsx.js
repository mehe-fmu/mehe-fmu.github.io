// Reading and writing spreadsheet files, without packages.
// readXlsx(arrayBuffer) -> Promise<{ sheets: [{ name, rows: [[...]], links: Map('r,c' -> address) }] }>
// readCsv(arrayBuffer) -> the same shape, one sheet.
// writeXlsx([{ name, rows }]) -> Blob (stored, not compressed). writeXlsx(sheets, { compress: true }) -> Promise<Blob>.
// Cells: string, number, boolean, or (writing only) Date for a date. Dates are read as 'YYYY-MM-DD', empty cells as ''.
// Text is always written as text: leading zeros stay and nothing runs as a formula.

import { DAMAGE } from './store.js';
import { FIELDS } from './fields.js';

// part and total: unpacked bytes. Larger files freeze the page long before they can be read.
export const LIMITS = { file: 30e6, part: 60e6, total: 120e6, rows: 100000, cols: 2000, cells: 1.5e6, links: 100000, sheets: 40 };

export class XlsxError extends Error {
  constructor(code, detail) { super(code + (detail ? ': ' + detail : '')); this.code = code; }
}
const fail = (code, detail) => { throw new XlsxError(code, detail); };

const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---- reading the container
function zipEntries(buf) {
  if (buf.byteLength > LIMITS.file) fail('too_big');
  const u = new Uint8Array(buf), v = new DataView(buf);
  if (u.length >= 8 && u[0] === 0xd0 && u[1] === 0xcf && u[2] === 0x11 && u[3] === 0xe0) fail('old_format'); // .xls or password
  if (u.length < 22 || u[0] !== 0x50 || u[1] !== 0x4b) fail('not_xlsx');
  let end = -1;
  for (let i = u.length - 22; i >= Math.max(0, u.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) fail('damaged', 'no end of archive');
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  if (count === 0xffff || p === 0xffffffff || count > 3000) fail('too_big', 'too many parts');
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (p + 46 > u.length || v.getUint32(p, true) !== 0x02014b50) fail('damaged', 'directory');
    const nameLen = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nameLen));
    entries.set(name.replace(/^\//, ''), {
      flags: v.getUint16(p + 8, true), method: v.getUint16(p + 10, true), crc: v.getUint32(p + 16, true),
      csize: v.getUint32(p + 20, true), usize: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true),
    });
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return { u, v, entries, used: 0 };
}

async function part(zip, name) {
  const e = zip.entries.get(name);
  if (!e) return null;
  const { u, v } = zip;
  if (e.flags & 1) fail('encrypted');
  if (e.usize > LIMITS.part) fail('too_big', name);
  if (e.at + 30 > u.length || v.getUint32(e.at, true) !== 0x04034b50) fail('damaged', name);
  const start = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true);
  if (start + e.csize > u.length) fail('damaged', name);
  let data = u.subarray(start, start + e.csize);
  if (e.method === 8) {
    const chunks = [];
    let size = 0;
    try {
      const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        // the sizes written in the file are not trusted: what really comes out is counted
        if (size > LIMITS.part || zip.used + size > LIMITS.total) { reader.cancel(); fail('too_big', name); }
        chunks.push(value);
      }
    } catch (err) { if (err instanceof XlsxError) throw err; fail('damaged', name); }
    data = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { data.set(c, at); at += c.length; }
  } else if (e.method !== 0) fail('damaged', 'compression');
  zip.used += data.length;
  if (zip.used > LIMITS.total) fail('too_big');
  if (crc32(data) !== e.crc) fail('damaged', name);
  return data;
}

async function xml(zip, name) {
  const bytes = await part(zip, name);
  if (!bytes) return null;
  const text = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(bytes);
  if (text.includes('<!DOCTYPE')) fail('damaged', 'document type');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) fail('damaged', name);
  return doc.documentElement;
}

const kids = (el, name) => (el ? [...el.children].filter((c) => c.localName === name) : []);
const kid = (el, name) => kids(el, name)[0] || null;
const unescape = (s) => s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
// The text of a shared or inline string: plain, or the runs of rich text. Phonetic hints are left out.
function richText(el) {
  let s = '';
  for (const c of el.children) {
    if (c.localName === 't') s += c.textContent;
    else if (c.localName === 'r') s += kid(c, 't')?.textContent || '';
  }
  return unescape(s);
}

async function relations(zip, file) {
  const slash = file.lastIndexOf('/'), dir = file.slice(0, slash + 1);
  const root = await xml(zip, `${dir}_rels/${file.slice(slash + 1)}.rels`);
  return new Map(kids(root, 'Relationship').map((r) => {
    const target = r.getAttribute('Target') || '', external = r.getAttribute('TargetMode') === 'External';
    let path = target;
    if (!external) {
      const out = [];
      for (const s of (target.startsWith('/') ? target.slice(1) : dir + target).split('/')) s === '..' ? out.pop() : s !== '.' && out.push(s);
      path = out.join('/');
    }
    return [r.getAttribute('Id'), { path, type: r.getAttribute('Type') || '' }];
  }));
}
const relId = (el) => [...el.attributes].find((a) => a.localName === 'id' && a.namespaceURI)?.value;

// Which cell styles show a date: built-in date formats, or a format with a day or a year in it.
function dateStyles(styles) {
  if (!styles) return [];
  const custom = new Map(kids(kid(styles, 'numFmts'), 'numFmt').map((f) => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') || '']));
  return kids(kid(styles, 'cellXfs'), 'xf').map((x) => {
    const id = Number(x.getAttribute('numFmtId'));
    if ((id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58)) return true;
    const code = (custom.get(id) || '').replace(/"[^"]*"|\\.|\[[^\]]*\]|_.|\*./g, '');
    return /[yd]/i.test(code) || (/mmm/i.test(code) && !/[hs]/i.test(code));
  });
}
function serialDate(n, base1904) {
  const days = Math.floor(n) + (base1904 ? 1462 : 0);
  if (days < 1 || days > 2958465) return n;
  // Excel counts a 29 February 1900 that never was
  return new Date(Date.UTC(1899, 11, days < 61 ? 31 : 30) + days * 864e5).toISOString().slice(0, 10);
}
function position(ref) {
  const m = /^([A-Z]{1,3})(\d{1,7})$/.exec(ref || '');
  if (!m) return null;
  let c = 0;
  for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
  return [Number(m[2]) - 1, c - 1];
}

export async function readXlsx(buffer) {
  if (typeof DecompressionStream !== 'function') fail('browser');
  const zip = zipEntries(buffer);
  const rootRels = await relations(zip, '');
  const bookPath = [...rootRels.values()].find((r) => r.type.endsWith('/officeDocument'))?.path || 'xl/workbook.xml';
  const book = await xml(zip, bookPath);
  if (!book || book.localName !== 'workbook') fail('not_xlsx');
  const rels = await relations(zip, bookPath);
  const typed = async (type) => { const r = [...rels.values()].find((x) => x.type.endsWith(type)); return r ? xml(zip, r.path) : null; };
  const shared = kids(await typed('/sharedStrings'), 'si').map(richText);
  const isDate = dateStyles(await typed('/styles'));
  const base1904 = /^(1|true)$/.test(kid(book, 'workbookPr')?.getAttribute('date1904') || '');
  const list = kids(kid(book, 'sheets'), 'sheet');
  if (list.length > LIMITS.sheets) fail('too_big', 'sheets');
  const sheets = [];
  let cells = 0;
  for (const s of list) {
    const path = rels.get(relId(s))?.path;
    const root = path ? await xml(zip, path) : null;
    if (!root || root.localName !== 'worksheet') continue; // a chart sheet has no cells
    const rows = [];
    let r = -1;
    for (const row of kids(kid(root, 'sheetData'), 'row')) {
      r = row.hasAttribute('r') ? Number(row.getAttribute('r')) - 1 : r + 1;
      let c = -1;
      for (let cell = row.firstElementChild; cell; cell = cell.nextElementSibling) {
        if (cell.localName !== 'c') continue;
        c = position(cell.getAttribute('r'))?.[1] ?? c + 1;
        const type = cell.getAttribute('t') || 'n';
        let value = '';
        if (type === 'inlineStr') { const is = kid(cell, 'is'); if (is) value = richText(is); }
        else {
          const v = kid(cell, 'v')?.textContent;
          if (v === undefined || v === '') continue;
          if (type === 's') { value = shared[Number(v)]; if (value === undefined) fail('damaged', 'shared text'); }
          else if (type === 'b') value = v === '1';
          else if (type === 'e') value = v;
          else if (type === 'str') value = unescape(v);
          else if (type === 'd') value = v.slice(0, 10);
          else {
            value = Number(v);
            if (!Number.isFinite(value)) value = v;
            else if (isDate[Number(cell.getAttribute('s') || 0)] && value >= 1) value = serialDate(value, base1904);
          }
        }
        if (value === '') continue;
        if (!(r >= 0 && r < LIMITS.rows)) fail('too_big', 'rows');
        if (c >= LIMITS.cols || ++cells > LIMITS.cells) fail('too_big', 'cells');
        while (rows.length <= r) rows.push([]);
        const line = rows[r];
        while (line.length < c) line.push('');
        line[c] = value;
      }
    }
    const links = new Map();
    const hyper = kids(kid(root, 'hyperlinks'), 'hyperlink');
    if (hyper.length) {
      const own = await relations(zip, path);
      let covered = 0;
      if (hyper.length > LIMITS.links) fail('too_big', 'links');
      for (const h of hyper) {
        const target = own.get(relId(h))?.path;
        const [a, b = a] = (h.getAttribute('ref') || '').split(':').map(position);
        if (!target || !a || !b) continue;
        for (let y = a[0]; y <= Math.min(b[0], rows.length - 1); y++) for (let x = a[1]; x <= Math.min(b[1], a[1] + 200); x++) { if (++covered > LIMITS.links) fail('too_big', 'links'); links.set(y + ',' + x, target); }
      }
    }
    sheets.push({ name: s.getAttribute('name') || '', rows, links });
  }
  if (!sheets.length) fail('not_xlsx');
  return { sheets };
}

export function readCsv(buffer) {
  if (buffer.byteLength > LIMITS.file) fail('too_big');
  const u = new Uint8Array(buffer);
  let text;
  if (u[0] === 0xff && u[1] === 0xfe) text = new TextDecoder('utf-16le').decode(u);
  else {
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(u); } catch { text = new TextDecoder('windows-1256').decode(u); } // Excel on an Arabic computer
  }
  text = text.replace(/^\ufeff/, '');
  if (text.includes('\u0000')) fail('not_xlsx');
  const first = text.slice(0, text.indexOf('\n') + 1 || undefined);
  const sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [], value = '', quoted = false, cells = 0;
  const cell = () => {
    // the apostrophe this site puts before a formula sign when it exports CSV is taken off again
    row.push(value.replace(/^'(?=\s*[=+\-@])/, ''));
    value = '';
    if (row.length > LIMITS.cols || ++cells > LIMITS.cells) fail('too_big', 'cells');
  };
  const line = () => { cell(); rows.push(row); row = []; if (rows.length > LIMITS.rows) fail('too_big', 'rows'); };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') { value += '"'; i++; }
      else if (i + 1 < text.length && !`${sep}\r\n`.includes(text[i + 1])) fail('damaged', 'quotes'); // the columns would shift
      else quoted = false;
    } else if (c === '"' && value === '') quoted = true;
    else if (c === sep) cell();
    else if (c === '\n') line();
    else if (c !== '\r') value += c;
  }
  if (quoted) fail('damaged', 'quotes');
  if (value !== '' || row.length) line();
  return { sheets: [{ name: 'CSV', rows, links: new Map() }] };
}

// ---- writing
const esc = (s) => s
  .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_')
  // characters XML cannot hold, and halves of a pair
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/\p{Surrogate}/gu, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\r/g, '&#13;');
function letters(i) {
  let s = '';
  for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
// styles: 0 plain, 1 text, 2 header, 3 date, 4 text that begins like a formula
const STYLES = `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts>`
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F5"/></patternFill></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
  + '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '<xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>'
  + '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" quotePrefix="1"/>'
  + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

function sheetXml(rows) {
  if (rows.length > 1048576) fail('too_big', 'rows');
  const widths = [], out = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    let line = `<row r="${r + 1}">`;
    for (let c = 0; c < row.length; c++) {
      const v = row[c];
      if (r < 300) widths[c] = Math.max(widths[c] || 8, v instanceof Date ? 12 : Math.min(String(v ?? '').length + 2, r ? 48 : 30));
      if (v === null || v === undefined || v === '') continue;
      const at = `r="${letters(c)}${r + 1}"`;
      if (typeof v === 'number' && Number.isFinite(v)) line += `<c ${at}><v>${v}</v></c>`;
      else if (typeof v === 'boolean') line += `<c ${at} t="b"><v>${v ? 1 : 0}</v></c>`;
      else if (v instanceof Date && !Number.isNaN(+v)) line += `<c ${at} s="3"><v>${Math.floor(+v / 864e5) + 25569}</v></c>`;
      else {
        const s = String(v).slice(0, 32767);
        line += `<c ${at} s="${r === 0 ? 2 : /^[=+\-@]/.test(s) ? 4 : 1}" t="inlineStr"><is><t xml:space="preserve">${esc(s)}</t></is></c>`;
      }
    }
    out.push(line + '</row>');
  }
  const cols = Array.from({ length: widths.length }, (_, i) => `<col min="${i + 1}" max="${i + 1}" width="${widths[i] || 8}" customWidth="1"/>`).join('');
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${out.join('')}</sheetData></worksheet>`;
}

function parts(sheets) {
  if (!sheets.length) fail('not_xlsx', 'no sheets');
  const used = new Set();
  const names = sheets.map((s, i) => {
    const base = String(s.name || '').replace(/[[\]:*?/\\]/g, ' ').replace(/^'|'$/g, '').trim().slice(0, 28) || `Sheet${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    used.add(name.toLowerCase());
    return name;
  });
  const each = (fn) => names.map((name, i) => fn(name, i + 1)).join('');
  return [
    ['[Content_Types].xml', `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>`
      + each((_, n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${TYPE}.worksheet+xml"/>`) + '</Types>'],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${each((name, n) => `<sheet name="${esc(name)}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${PKG}/relationships">${each((_, n) => `<Relationship Id="rId${n}" Type="${REL}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="rId${names.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows || [])]),
  ];
}

// files: [name, bytes as stored, original length, crc, method]
function zipBlob(files) {
  const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5), day = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const out = [], directory = [];
  let at = 0;
  for (const [name, data, size, crc, method] of files) {
    const n = new TextEncoder().encode(name);
    const head = (length, signature, shift) => {
      const b = new DataView(new ArrayBuffer(length));
      b.setUint32(0, signature, true);
      if (shift) b.setUint16(4, 20, true);
      b.setUint16(4 + shift, 20, true); b.setUint16(6 + shift, 0x0800, true); b.setUint16(8 + shift, method, true);
      b.setUint16(10 + shift, time, true); b.setUint16(12 + shift, day, true); b.setUint32(14 + shift, crc, true);
      b.setUint32(18 + shift, data.length, true); b.setUint32(22 + shift, size, true); b.setUint16(26 + shift, n.length, true);
      return b;
    };
    const central = head(46, 0x02014b50, 2);
    central.setUint32(42, at, true);
    directory.push(central.buffer, n);
    out.push(head(30, 0x04034b50, 0).buffer, n, data);
    at += 30 + n.length + data.length;
  }
  const length = directory.reduce((s, x) => s + x.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, length, true); end.setUint32(16, at, true);
  return new Blob([...out, ...directory, end.buffer], { type: `${TYPE}.sheet` });
}

export function writeXlsx(sheets, { compress = false } = {}) {
  const files = parts(sheets).map(([name, text]) => { const bytes = new TextEncoder().encode(text); return [name, bytes, bytes.length, crc32(bytes), 0]; });
  if (!compress || typeof CompressionStream !== 'function') { const blob = zipBlob(files); return compress ? Promise.resolve(blob) : blob; }
  return Promise.all(files.map(async ([name, bytes, size, crc]) => {
    const small = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    return [name, small, size, crc, 8];
  })).then(zipBlob);
}

// ---- the master sheet's columns, by name (tools/columns.json). "@a1" and so on are the repeated groups.
const SHEET = `CERD|k:cerd~longitude|k:lng~lattitude|k:lat~Province|k:gov~CASA|k:caza~مديرية|k:level~inclusif|x:inclusive_school~name|k:name~remarks|x:remarks_sheet~principal name|k:director~cell phone|p:director_tel~Schoo students capacity|k:cap_m~General Link|x:general_link~legal situation|k:legal~Status|k:status~Notes|k:notes_m~Remarks2|x:remarks_2~*|x:negotiation_outcome~Eligible for light reconstruction|k:light_recon~rehab 2023-2024|x:rehab_2023_2024~list for EMERGENCY|x:emergency_list~Status2|x:status_2~remarks (english)|k:remarks~remarks2 (arabic)|x:remarks_ar~UNICEF consultant assesment|k:dm_unicef~was shelter(gis)|x:was_shelter_gis~recommondation|x:recommendation~Shelter 2026|x:shelter_2026~Shelter 2026 4-3-2026|x:shelter_2026_mar04~SHELTER ADDED|x:shelter_added~PPD comparision|x:ppd_comparison~Shelter 2024|x:shelter_2024~Shelter 2026.|x:shelter_2026_list~No Longer Shelter|k:sh_nolonger~Decomission Works|k:decom~Decision 2026-2027|k:decision~Cluster|k:mcluster~Damage|k:dm_master~Occupation Status / الحالة الأمنية|k:occupation~تم الدمج مع|x:merged_with~2026 Active Shelter|k:shelter26~Capacity|x:shelter_capacity~Current IDP|k:idp~@a1~@a2~Current Kitchen|x:current_kitchen~Focal point|x:kitchen_focal_point~Total Shelters|x:total_shelters~Total IDPs|x:total_idps~School works|x:school_works~@w~S2R2 biding (22 schools)|x:s2r2_bidding~Cost Estimate per School|k:cost_s2r2~notes2|x:notes_2~Re-opened school 27-03-2026 ONSITE|k:reopened~Alternative school|x:alternative_school~CERD2|x:alternative_school_cerd~Re-opened school ONLINE|x:reopened_online~WARZONE|k:warzone~GRADE 12 ON-SITE|x:grade12_onsite~MORNING SHIFT|x:morning_shift~Total students AM|k:sheet_am~GRADE 12 STUDENTS|x:grade12_students~CERD (afternoon)|x:cerd_afternoon~AFTERNOON SHIFT|x:afternoon_shift~Total students PM|k:sheet_pm~DEVICES BY UNICEF|x:devices_unicef~LAPTOPS|x:laptops_unicef~RECEIVING DATE|x:laptops_unicef_received~TABLETS|x:tablets_unicef~RECEIVING DATE2|x:tablets_unicef_received~CONNECTIVITY|x:connectivity~HYBRID|x:hybrid~# of classes to be provided with Hybrid equipment: 2 classes per cycle except for cycle 4/ 1 class per grade|x:hybrid_classes~TLIF|x:tlif~STEM|x:stem~ICT KIT 1 DEC 2025|x:ict_kit_1_dec2025~ICT KIT 2 DEC 2025|x:ict_kit_2_dec2025~ICT KIT 3 DEC 2025|x:ict_kit_3_dec2025~LAPTOPS DEC 2025|x:laptops_dec2025~METAL CAB. 65W DEC 2025|x:metal_cabinet_65w_dec2025~METAL CAB. 18W DEC 2025|x:metal_cabinet_18w_dec2025~DISTRIBUTION YEAR|x:distribution_year~ICT KITS|x:ict_kits~LAPTOPS2|x:laptops_2~TABLETS UNDER DL FROM EU|x:tablets_eu_distance_learning~TABLETS UNDER TLIF2|x:tablets_tlif2~METAL CAB. 65W|x:metal_cabinet_65w~METAL CAB. 18W|x:metal_cabinet_18w~COMMENTS|x:comments`;
const PARTS = { a: ['consultant', 'date', 'category', 'dmg_type', 'ramp', 'toilet', 'link'], w: ['focal', 'approval', 'date', 'type'] };
const A1 = ['Consultant', 'Date of supervision', 'Category', 'Type of Damage', 'PWD Ramp', 'PWD toilet', 'Report Link'];
const A2 = ['Consultant2', 'Date of Supervision2', 'Category2', 'Type of Damage2', 'PWD ramp2', 'PWD toilet2', 'report link2'];
const W1 = ['Focal Point', 'Approval', 'Date', 'Type of Work'];
export const LIST = { a: 'assess', w: 'works' };
const group = (kind, n) => PARTS[kind].map((part, i) => ({ header: kind === 'w' ? W1[i] + (n > 1 ? ' ' + n : '') : n === 1 ? A1[i] : n === 2 ? A2[i] : A1[i] + n, kind, n, part }));
export function columns(assess = 2, works = 6) {
  const count = (kind, n) => Array.from({ length: n }, (_, i) => group(kind, i + 1));
  return SHEET.split('~').flatMap((item) => {
    if (item === '@a1') return count('a', assess).slice(0, 1).flat();
    if (item === '@a2') return count('a', assess).slice(1).flat();
    if (item === '@w') return count('w', works).flat();
    const [header, dest] = item.split('|'), [kind, key] = dest.split(':');
    return [{ header, kind, key }];
  });
}

// What the server lets an import change (server/worker.js).
export const FACT_KEYS = new Set('name gov caza district type lat lng own damage director level ops pm mcluster am_st dec am pm_st decision students_am students students_pm st_pm legal cap cap_m reopened dm_master dm_unicef dm_cdr dm_mehe dm_upd dm_conflict dm_missing sh24 sh26_list shelter26 sh_active sh_nolonger decom warzone yellow assessed25 group alt remarks cluster st25 st26 lang light_recon c_total c_total_sheet c_func c_war c_bbb c_ts c_tw internet solar consultant consultant_m category dmg_type laptops desktops tablets area ramp ramp_m structural toilet toilet_m lift lot notes_m idp occupation status cost_s2r2 total_derived rent src sheet_am sheet_pm'.split(' '));
export const NUMERIC = new Set('lat lng students students_am students_pm cap cap_m cost_s2r2 area desktops laptops tablets c_war c_func c_bbb c_total'.split(' '));
export const YES = new Set('sh_nolonger shelter26 sh_active reopened light_recon warzone'.split(' '));
export const DATES = new Set('laptops_unicef_received tablets_unicef_received'.split(' '));
export const TEXT_ONLY = new Set('alternative_school_cerd cerd_afternoon'.split(' '));
export const ALIAS = { consultant: 'consultant_m', category: 'category', dmg_type: 'dmg_type', ramp: 'ramp_m', toilet: 'toilet_m' };
export const GOVS = ['بيروت', 'جبل لبنان', 'الشمال', 'البقاع', 'بعلبك الهرمل', 'الجنوب', 'النبطية'];
export const NOTE_KEY = /^(n|note|notes(_\w+)?|remarks(_\w+)?|comments|decision|rent_log)$/; // these keep their line breaks, as on the server
export const PHONE = /(?<!بقيمة\s*)(?<![\d.,])(?:(?:\+|00)961[ \-]?)?(?:0?3|70|71|76|78|79|81|0[145789])[ \-/.]?\d{3}[ \-]?\d{3}(?![\d.,])(?!\s*[*×]\s*\d)/;

// A value as plain text, for comparing and showing.
export const norm = (v) => (v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, ' ').trim());

export function fullDate(v) {
  if (typeof v === 'number' && v > 20000 && v < 60000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 864e5).toISOString().slice(0, 10);
  const s = norm(v);
  let y, m, d, hit;
  if ((hit = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s))) [, y, m, d] = hit.map(Number);
  else if ((hit = /^(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4})$/.exec(s))) {
    const [a, b] = [Number(hit[1]), Number(hit[2])];
    y = Number(hit[3]);
    // only when day and month cannot be mixed up
    if (a === b) [d, m] = [a, b]; else if (a > 12 && b <= 12) [d, m] = [a, b]; else if (b > 12 && a <= 12) [d, m] = [b, a]; else return null;
  } else return null;
  const at = new Date(Date.UTC(y, m - 1, d));
  return y >= 1990 && y <= 2100 && at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? at.toISOString().slice(0, 10) : null;
}
// The way the site writes a value of this key, as the program that builds the data does.
export function forKey(key, v) {
  const s = norm(v);
  if (YES.has(key)) return /^(yes|x+)$/i.test(s) || (key === 'warzone' && /^w\.?z\.?$/i.test(s)) ? 'Yes' : v;
  if (key === 'ramp_m' || key === 'toilet_m') return /^yes/i.test(s) ? 'Yes' : /^no\b/i.test(s) ? 'No' : v;
  if (key === 'dm_master') return ['No Damage', 'Minor', 'Moderate', 'Severe', 'Destroyed'].find((w) => new RegExp(w, 'i').test(s))?.replace('No Damage', 'None') || (/[A-Za-z]/.test(s) ? v : null);
  if (key === 'damage' || key === 'dm_cdr' || key === 'dm_mehe') return DAMAGE.find((w) => w.toLowerCase() === s.toLowerCase()) || null;
  return v;
}

export const scalar = (v) => v !== null && typeof v !== 'object';
export const isDateColumn = (c) => c.part === 'date' || DATES.has(c.key);
const isLinkColumn = (c) => c.part === 'link' || c.key === 'general_link';

// ---- reading the cells of an imported sheet
export const squash = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
export const blank = (v) => v === undefined || v === null || /^\s*(#N\/A|NA|N\/A)?\s*$/i.test(String(v));
export const clean = (v, key) => String(v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u001f\u007f-\u009f]/g, (c) => (c === '\n' && NOTE_KEY.test(key) ? c : ' ')).trim();
const NUM = /^-?\d+(\.\d+)?(e-?\d+)?$/i;
export function same(a, b) {
  const x = norm(a), y = norm(b);
  return x === y || ((typeof a === 'number' || typeof b === 'number') && NUM.test(x) && NUM.test(y) && Math.abs(x - y) < 1e-9);
}
// One cell for one column. Returns null (nothing to say), { why } or { value }.
export function convert(c, raw, old, link) {
  if (isLinkColumn(c) && link) raw = /^https:\/\//i.test(link) ? link : link.replace(/^(\.\.\/)+(?=:[a-z]:\/)/i, 'https://meheadmin-my.sharepoint.com/');
  if (blank(raw) || same(raw, old)) return null;
  const key = c.part || c.key;
  if (isDateColumn(c)) { const d = fullDate(raw); return d === null ? { why: 'date' } : d === old ? null : { value: d }; }
  let v = typeof raw === 'string' ? clean(raw, key) : typeof raw === 'boolean' ? (raw ? 'Yes' : 'No') : raw;
  if (isLinkColumn(c) && !/^https:\/\/\S+$/i.test(String(v))) return { why: 'link' };
  if (c.kind === 'k') {
    v = forKey(c.key, v);
    if (v === null) return { why: 'damage' };
    if (NUMERIC.has(c.key) || typeof old === 'number') {
      const n = Number(String(v).replace(/,(?=\d{3}\b)/g, ''));
      if (String(v).trim() === '' || !Number.isFinite(n)) { if (NUMERIC.has(c.key)) return { why: 'number' }; }
      else v = n;
      if (NUMERIC.has(c.key) && c.key !== 'lat' && c.key !== 'lng' && v < 0) return { why: 'number' };
      if ((c.key === 'lat' && !(v >= 33 && v <= 34.75)) || (c.key === 'lng' && !(v >= 35 && v <= 36.7))) return { why: 'place' };
    } else v = String(v);
  } else if (c.kind === 'x') {
    if (TEXT_ONLY.has(c.key)) v = String(v);
    else if (typeof old === 'number' && NUM.test(String(v))) v = Number(v);
    else if (typeof old === 'string') v = String(v);
  } else v = String(v);
  if (typeof v === 'string' && v.length > 2000) return { why: 'long' };
  return same(v, old) ? null : { value: v };
}

// ---- the site's own columns: one header for every field, used by the export of all, the branch lists and the import
function fieldColumn(f) {
  const x = f.id.startsWith('x.');
  return { kind: f.file === 'phones' ? 'p' : f.file === 'records' ? 'r' : x ? 'x' : 'k', key: x ? f.id.slice(2) : f.id, f };
}
let headers = null, byHeader = null;
function makeHeaders() {
  const count = new Map(), master = new Map(columns(9, 30).map((c) => [c.header.toLowerCase(), c.part ? 'list' : c.kind + ':' + c.key]));
  for (const f of FIELDS) count.set(f.label.toLowerCase(), (count.get(f.label.toLowerCase()) || 0) + 1);
  headers = new Map();
  byHeader = new Map();
  for (const f of FIELDS) {
    // the field id in brackets where the label alone could mean something else
    const c = fieldColumn(f), label = f.label.toLowerCase();
    const header = count.get(label) > 1 || (master.has(label) && master.get(label) !== c.kind + ':' + c.key) ? `${f.label} [${f.id}]` : f.label;
    headers.set(f.id, header);
    if (f.type !== 'list') for (const h of [header, `${f.label} [${f.id}]`]) byHeader.set(h.toLowerCase(), c);
  }
}
// The header of a field's column in every file this site writes.
export function headerFor(id) { if (!headers) makeHeaders(); return headers.get(id) ?? id; }
// The column a header of that kind means, or null.
export function fieldOfHeader(head) { if (!byHeader) makeHeaders(); return byHeader.get(head.toLowerCase()) || null; }

const YES_WORDS = ['yes', 'true', '\u0646\u0639\u0645'], NO_WORDS = ['no', 'false', '\u0644\u0627'];
// One cell for one field, by the field's type. Nothing is guessed: null (nothing to say), { why, allowed? } or { value }.
export function convertField(f, raw, old, link) {
  if (f.type === 'link' && link) raw = link;
  if (blank(raw) || same(raw, old)) return null;
  const text = clean(raw, f.id.replace(/^x\./, ''));
  const word = text.toLowerCase();
  let v;
  if (f.type === 'yesno' || f.type === 'bool') {
    const yes = raw === true || YES_WORDS.includes(word);
    if (!yes && raw !== false && !NO_WORDS.includes(word)) return { why: 'yesno' };
    v = f.type === 'bool' ? yes : yes ? 'Yes' : 'No';
  } else if (f.type === 'select') {
    v = f.options.find((o) => o.toLowerCase() === word || f.labels?.[o]?.toLowerCase() === word);
    if (v === undefined) return { why: 'word', allowed: f.options.map((o) => f.labels?.[o] || o).join(', ') };
  } else if (f.type === 'int' || f.type === 'decimal' || f.type === 'money') {
    // Arabic digits are digits
    const s = text.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/,(?=\d{3}\b)/g, '');
    v = Number(s);
    const signed = f.id === 'lat' || f.id === 'lng' || f.id === 'alt';
    if (!/^-?\d+(\.\d+)?$/.test(s) || (v < 0 && !signed) || (f.type === 'int' && !Number.isInteger(v))) return { why: f.type === 'int' ? 'whole' : 'number' };
    if ((f.id === 'lat' && !(v >= 33 && v <= 34.75)) || (f.id === 'lng' && !(v >= 35 && v <= 36.7))) return { why: 'place' };
  } else if (f.type === 'date') {
    v = fullDate(raw);
    if (v === null) return { why: 'date' };
  } else {
    if (f.type === 'link' && !/^https:\/\/\S+$/i.test(text)) return { why: 'link' };
    if (text.length > 2000) return { why: 'long' };
    v = typeof old === 'number' && NUM.test(text) ? Number(text) : text;
  }
  return same(v, old) ? null : { value: v };
}

export function findHeader(sheets, known) {
  let best = null;
  for (const sheet of sheets) {
    for (let r = 0; r < Math.min(10, sheet.rows.length); r++) {
      const heads = sheet.rows[r].map(squash);
      if (!heads.some((x) => x.toUpperCase() === 'CERD')) continue;
      const hits = heads.filter((x) => known(x)).length;
      if (!best || hits > best.hits) best = { sheet, row: r, heads, hits };
    }
  }
  return best;
}

export const asDate = (v) => {
  if (typeof v !== 'string' || !/^(19|20)\d\d-\d\d-\d\d$/.test(v)) return v;
  const d = new Date(v);
  return !Number.isNaN(+d) && d.toISOString().startsWith(v) ? d : v;
};
