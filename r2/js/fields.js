// Every editable school field, aligned with tools/columns.json. Labels are in words/school.js.
// Field: { id, section, label, type, file: 'facts'|'phones'|'records', options?, unit?, help?, readonly?, alias?, columns? }
// Types: text, longtext, int, decimal, money, select, yesno, date, phone, link, list.
// Columns of the master sheet without an own key have the id "x.<name>". "alias" fields are copies the
// old dashboard keeps of another value: they are shown only when they hold something.
import words from './words/school.js';
import * as store from './store.js';
import { SHELTER, shelterStatus } from './scoring.js';
import { surveyValue } from './survey.js';
import { addWords, W } from './words.js';

addWords(words); // section titles and field labels, for every page that uses the fields

const L = words.labels;
export const GOVERNORATES = ['بيروت', 'جبل لبنان', 'الشمال', 'البقاع', 'بعلبك الهرمل', 'الجنوب', 'النبطية'];
const DAMAGE_WORDS = ['Destroyed', 'Severe', 'Moderate', 'Minor', 'None'];
const OPTIONS = {
  gov: GOVERNORATES, type: ['School', 'TVET'], own: ['Owned', 'Gifted', 'Rented', 'Other'],
  damage: DAMAGE_WORDS, dm_cdr: DAMAGE_WORDS, dm_mehe: DAMAGE_WORDS, dm_upd: DAMAGE_WORDS, dm_master: DAMAGE_WORDS,
  fundStatus: ['Not reviewed', 'Shortlisted', 'Approved', 'Funded', 'Works in progress', 'Completed', 'On hold', 'Not eligible'],
};
const UNITS = { lat: '°', lng: '°', area: 'm²', alt: 'm', gen_kva: 'kVA', solar_kwp: 'kWp', solar_kwh: 'kWh', ro_lph: 'litres per hour', water_m3: 'm³' };
const TYPES = { i: 'int', d: 'decimal', m: 'money', y: 'yesno', D: 'date', l: 'longtext', u: 'link', p: 'phone', k: 'school', b: 'bool' };
// r: shown, not edited here. a: alias.
const READONLY = ['cerd', 'students', 'caza_admin', 'edu_region', 'town', 'street', 'director_tel_previous', 'students_src', 'sheet_am', 'sheet_pm'];
// am, pm, am_st, pm_st are old copies of the values under ops. The survey values count before the facts, so they are
// shown when recorded.
const ALIAS = ['cap', 'sh_active', 'consultant_m', 'category', 'dmg_type', 'ramp_m', 'toilet_m', 'am', 'pm', 'am_st', 'pm_st',
  'ownSurvey', 'solarSurvey', 'generator', 'netSurvey', 'devDesktops', 'devLaptops', 'devTablets', 'devProjectors', 'devBoards',
  'progInclusive', 'progModel', 'progSufa', 'progStem', 'progTlif', 'progHybrid', 'progConnect'];

// "id:type"; a leading dot is a sheet column kept under x. No type means text.
// The sections are the areas of CONTRACT 10.2.
const SPEC = {
  identity: 'cerd name gov:s caza town street caza_admin edu_region district type:s level director legal status mcluster lat:d lng:d alt:i lang .inclusive_school .merged_with:k .general_link:u src',
  phones: 'director_tel:p school_tel:p focal_tel:p director_tel_previous:p',
  buildings: 'own:s rentStatus:s ownSurvey:s owner area:i cap_m:i cap:i rent_now:m rent_start:D rent_end:D rent_paid:D rent_ask:m rent_mof:m rent_agreed:m rent:m rent_log:l .negotiation_outcome',
  rooms: 'floors:i rm_class:i rm_lab:i rm_teachers:i rm_admin:i rm_bath:i rm_bath_acc:i pg_covered:i pg_open:i lab:y',
  wash: 'ramp:y toilet:y lift:y ramp_m:y toilet_m:y ws_toilets:s ws_handwash:i ws_sewage:s ws_note:l',
  energy: 'gen:y gen_kva:d gen_state:s gen_by gen_date:D generator:y solar:y solar_kwp:d solar_kwh:d solar_state:s solar_by solar_date:D solarType:s solarSurvey:y ro:y ro_lph:d ro_state:s ro_by ro_date:D water_src:s water_m3:d drink_points:i energy_note:l',
  damage: 'damage:s decision dm_cdr:s dm_mehe:s dm_upd:s dm_master:s dm_unicef dm_conflict dm_missing warzone:y yellow:y occupation structural:y assessed25:y group light_recon:y .recommendation consultant consultant_m category dmg_type assess:list',
  shelter: 'shelterNow:s ops.shelter:b shelter26:y sh_active:y sh24:y sh26_list sh_nolonger:y decom idp:i .shelter_capacity:i .was_shelter_gis .shelter_2024 .shelter_2026 .shelter_2026_mar04 .shelter_added .shelter_2026_list .ppd_comparison .current_kitchen .kitchen_focal_point .total_shelters:i .total_idps:i',
  students: 'students:i students_am:i students_pm:i students_src sheet_am:i sheet_pm:i staff:i st_pm:i st25:i st26:i ops.am:b ops.pm:b ops.am_st:i ops.pm_st:i ops.dec am pm am_st:i pm_st:i .morning_shift .afternoon_shift .cerd_afternoon .grade12_onsite .grade12_students:i reopened:y .reopened_online .alternative_school .alternative_school_cerd',
  equipment: 'labPcs:i labPcsWorking:i netSurvey:y devDesktops:i devLaptops:i devTablets:i devProjectors:i devBoards:i progInclusive:b progCampaign:b progModel:b progSufa:b progStem:b progTlif:b progHybrid:b progConnect:b desktops:i laptops:i tablets:i internet:y .connectivity .hybrid .hybrid_classes:i .tlif .stem .devices_unicef .laptops_unicef:i .laptops_unicef_received:D .tablets_unicef:i .tablets_unicef_received:D .ict_kit_1_dec2025 .ict_kit_2_dec2025 .ict_kit_3_dec2025 .laptops_dec2025 .metal_cabinet_65w_dec2025 .metal_cabinet_18w_dec2025 .distribution_year .ict_kits .laptops_2 .tablets_eu_distance_learning .tablets_tlif2 .metal_cabinet_65w .metal_cabinet_18w',
  works: '.school_works .rehab_2023_2024 .emergency_list .status_2 works:list',
  costs: 'c_total:m c_war:m c_func:m c_bbb:m c_ts:m c_tw:m cost_s2r2:m c_total_sheet total_derived:m costOverride:m fundStatus:s lot cluster .s2r2_bidding',
  notes: 'notes:l notes_m:l remarks:l .remarks_ar:l .remarks_sheet:l .remarks_2:l .notes_2:l .comments:l',
};
// Shown in one section but given out with another area: the funding status belongs to Priorities.
const AREA = { fundStatus: 'priorities' };
const column = (id, type, label = L[id]) => ({ id, type, label });
const COLUMNS = {
  assess: [column('consultant', 'text'), column('date', 'date'), column('category', 'text', L.ascat), column('dmg_type', 'text', L.asdmg), column('ramp', 'yesno', L.asramp), column('toilet', 'yesno', L.astoilet), column('link', 'link')],
  works: [column('focal', 'text'), column('approval', 'text'), column('date', 'date'), column('type', 'text', L.workType)],
};
// What lives in records.json, and where. Priorities and the map read these.
const PROGRAMMES = ['inclusive', 'campaign', 'model', 'sufa', 'stem', 'tlif', 'hybrid', 'connect'];
const DEVICES = ['desktops', 'laptops', 'tablets', 'projectors', 'boards'];
const capital = (k) => k[0].toUpperCase() + k.slice(1);
const RECORD_KEYS = {
  notes: 'notes', costOverride: 'costOverride', fundStatus: 'status', shelterNow: 'shelterUse.status',
  rentStatus: 'tenure.rentStatus', ownSurvey: 'tenure.own', lab: 'facilities.lab', labPcs: 'facilities.pcs', labPcsWorking: 'facilities.pcsWorking',
  solarType: 'facilities.solarType', solarSurvey: 'facilities.solar', netSurvey: 'infra.net.conn', generator: 'infra.gen.has',
  ...Object.fromEntries(DEVICES.map((k) => ['dev' + capital(k), 'infra.dev.' + k])),
  ...Object.fromEntries(PROGRAMMES.map((k) => ['prog' + capital(k), 'infra.prog.' + k])),
};
const STATE = ['Working', 'Needs repair', 'Not working'];
Object.assign(OPTIONS, { gen_state: STATE, solar_state: STATE, ro_state: STATE, ws_toilets: ['Good', 'Needs repair', 'Not usable'], ws_sewage: ['Public network', 'Septic tank', 'None'], water_src: ['Public network', 'Well', 'Trucked', 'Other'] });
OPTIONS.shelterNow = SHELTER;
OPTIONS.rentStatus = ['Under negotiation', 'Final'];
OPTIONS.solarType = ['Grid-connected', 'Hybrid'];
OPTIONS.ownSurvey = OPTIONS.own;

export const SECTIONS_UI = Object.keys(SPEC).map((id) => ({ id, title: words.sections[id] }));
export const FIELDS = Object.entries(SPEC).flatMap(([section, list]) => list.split(' ').map((token) => {
  const [name, code] = token.split(':');
  const x = name[0] === '.', key = x ? name.slice(1) : name;
  const f = { id: x ? 'x.' + key : key, section, area: AREA[key] || section, label: L[key] || key, type: code === 's' ? 'select' : code === 'list' ? 'list' : TYPES[code] || 'text', file: section === 'phones' ? 'phones' : key in RECORD_KEYS ? 'records' : 'facts' };
  if (OPTIONS[key]) f.options = OPTIONS[key];
  if (key === 'own' || key === 'ownSurvey') f.labels = W.own; // what is stored and what is read differ
  if (f.type === 'bool') { f.options = ['true', 'false']; f.labels = { true: W.common.yes, false: W.common.no }; }
  if (key === 'shelterNow') f.emptyLabel = words.school.follow;
  if (OPTIONS[key] === DAMAGE_WORDS) { f.labels = { None: W.today.damage.none }; f.emptyLabel = W.today.damage.missing; }
  if (f.type === 'money') f.unit = 'US dollars'; else if (UNITS[key]) f.unit = UNITS[key];
  if (READONLY.includes(key)) f.readonly = true;
  if (ALIAS.includes(key)) f.alias = true;
  if (COLUMNS[key] && f.type === 'list') f.columns = COLUMNS[key];
  return f;
}));
export const fieldById = new Map(FIELDS.map((f) => [f.id, f]));
// The area a value belongs to, by field id or by the path under which records.json keeps it. null: administrators only.
export const areaOf = (fieldId) => fieldById.get(fieldId)?.area || null;
export { AREAS } from './store.js';
// The area of one changed path of a school's entry.
const areaAt = (file, path) => FIELDS.find((f) => f.file === file && pathOf(f) === path)?.area || null;
const mayChange = (file, path) => store.can(areaAt(file, path), 2);
// Also by the path in the file, so that a saved change can be named.
for (const f of FIELDS) { const at = RECORD_KEYS[f.id]; if (at && !fieldById.has(at)) fieldById.set(at, f); }
// The path inside the school's entry of its file.
export const pathOf = (f) => (f.file === 'records' ? RECORD_KEYS[f.id] : f.id);
export function valueOf(f, school) {
  if (f.id === 'cerd') return school.cerd;
  if (f.file === 'survey') return surveyValue(f, school.cerd) ?? null; // the columns of survey.js, not in FIELDS
  const from = f.file === 'facts' ? school : store.file(f.file + '.json')[school.cerd];
  return pathOf(f).split('.').reduce((o, k) => o?.[k], from) ?? null;
}
export const blank = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
export const targetOf = (f, cerd) => ({ file: f.file, cerd });

// Whether the school is a shelter now: exactly what Priorities and the map use.
export const shelterNow = (school) => shelterStatus({ rec: (c) => store.file('records.json')[c] || {} }, school);

const marked = (v) => v != null && /^(x+|yes|y)$/i.test(String(v).trim());
// Changes that must go together: the copies the old dashboard keeps of one value.
export function mirrors(school, changes) {
  const out = [...changes];
  const facts = changes.find((c) => c.file === 'facts' && c.cerd === school.cerd);
  if (!facts) return out;
  const also = (path, value) => {
    if (blank(school[path]) || path in facts.set || store.same(school[path], value) || !mayChange('facts', path)) return;
    facts.set[path] = value; facts.was[path] = school[path];
  };
  if (facts.set.cap_m !== undefined) also('cap', facts.set.cap_m);
  if (facts.set.shelter26 !== undefined) also('sh_active', facts.set.shelter26);
  // A survey value recorded in the old dashboard counts before the fact: an edit of the fact changes it too.
  const record = store.file('records.json')[school.cerd] || {}, set = {}, was = {};
  const follow = (from, at, to = (v) => v) => {
    if (!(from in facts.set) || !mayChange('records', at)) return;
    const old = at.split('.').reduce((o, k) => o?.[k], record), next = facts.set[from] === null ? null : to(facts.set[from]);
    if (old === undefined || old === null || store.same(old, next) || changes.some((c) => c.file === 'records' && c.cerd === school.cerd && at in c.set)) return;
    set[at] = next; was[at] = old;
  };
  follow('solar', 'facilities.solar');
  follow('internet', 'infra.net.conn');
  for (const k of DEVICES) follow(k, 'infra.dev.' + k);
  for (const [x, k] of [['x.inclusive_school', 'inclusive'], ['x.stem', 'stem'], ['x.tlif', 'tlif'], ['x.hybrid', 'hybrid']]) follow(x, 'infra.prog.' + k, marked);
  for (const [k, word] of [['model', 'MODEL'], ['sufa', 'SUFA'], ['connect', 'CONNECTIVITY']]) follow('x.comments', 'infra.prog.' + k, (v) => String(v).toUpperCase().includes(word));
  if (Object.keys(set).length) out.push({ file: 'records', cerd: school.cerd, set, was });
  // A school that was not in the school list of December 2026 gets an entry there with its first value. So that
  // its shelter use does not change with it, the entry says "active" when the other data did. Undo leaves this.
  if (mayChange('facts', 'ops.shelter') && !school.ops && Object.keys(facts.set).some((k) => k.startsWith('ops.') && k !== 'ops.shelter') && !('ops.shelter' in facts.set)
    && [school.sh_active, school.shelter26, school.shelter].includes('Yes')) out.push({ file: 'facts', cerd: school.cerd, set: { 'ops.shelter': true }, was: { 'ops.shelter': null }, keep: true });
  const first = Array.isArray(facts.set.assess) ? facts.set.assess[0] : null;
  if (first) for (const [from, to] of [['consultant', 'consultant_m'], ['category', 'category'], ['dmg_type', 'dmg_type'], ['ramp', 'ramp_m'], ['toilet', 'toilet_m']]) if (!blank(first[from])) also(to, first[from]);
  // Ownership recorded in the old dashboard wins over the sheet there, so both are changed.
  const tenure = store.file('records.json')[school.cerd]?.tenure;
  if (facts.set.own !== undefined && tenure?.own && mayChange('records', 'tenure.own')) out.push({ file: 'records', cerd: school.cerd, set: { 'tenure.own': facts.set.own }, was: { 'tenure.own': tenure.own } });
  return out;
}

// Values already in use for a text field, offered while typing. Only for short lists.
export function suggestions(f) {
  if (f.type !== 'text' || f.file !== 'facts' || f.id.startsWith('ops.') || ['name', 'cerd', 'director'].includes(f.id)) return null;
  // Spellings that differ only in marks or spacing are offered once, in the most used form.
  const seen = new Map();
  for (const s of store.schoolsById().values()) {
    const v = valueOf(f, s);
    if (typeof v !== 'string' || !v || v.length >= 60) continue;
    const key = store.fold(v).replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || v;
    const forms = seen.get(key) || seen.set(key, new Map()).get(key);
    forms.set(v, (forms.get(v) || 0) + 1);
    if (seen.size > 100) return null;
  }
  return [...seen.values()].map((forms) => [...forms].sort((a, b) => b[1] - a[1])[0][0]).sort(store.compare);
}
