// What the schools reported about themselves in September and October 2026 (survey.json, CONTRACT section 11).
// Read only: never mixed with the facts, never part of a ranking.
import * as store from './store.js';

// Items counted three times: in use, not in use, needed. survey.json keeps them in this order for each form.
export const ITEMS = {
  p: ['kg_chair', 'kg_table', 'kg3_chair', 'kg3_table', 'kg_toys', 'kg_shelf', 'kg_cab2', 'kg_books', 'kg_tchair', 'kg_ttable', 'kg_tcab',
    'c1_desk', 'c2_desk', 'c12_tdesk', 'c12_tchair', 'c3_desk', 'c3_tchair', 'c3_tdesk', 'ad_desk', 'ad_chair', 'ad_pc', 'ad_cab',
    'laptop', 'desktop', 'tablet', 'printer', 'projector', 'smart'],
  s: ['kg_chair', 'kg_table', 'kg3_chair', 'kg3_table', 'kg_toys', 'kg_shelf', 'kg_cab2', 'kg_books', 'kg_tchair', 'kg_ttable', 'kg_tcab',
    'c1_table', 'c1_chair', 'c2_table', 'c2_chair', 'c12_tdesk', 'c12_tchair', 'c12_board', 'c12_notice', 'c12_cab',
    'c3_table', 'c3_chair', 'c3_tchair', 'c3_tdesk', 'c3_board', 'c3_notice', 'c3_cab',
    'se_table', 'se_chair', 'se_arm', 'se_tchair', 'se_tdesk', 'se_board', 'se_notice', 'se_cab',
    'ad_desk', 'ad_chair', 'ad_pc', 'ad_cab', 'ad_filing', 'ad_wood', 'ad_guest', 'ad_meet', 'ad_mchair', 'ad_wboard',
    'laptop', 'desktop', 'tablet', 'printer', 'projector', 'smart', 'copier_c', 'copier', 'printer_c'],
};
export const COUNTS = ['u', 'n', 'w'];
export const COUNT_WORDS = { u: 'In use', n: 'Not in use', w: 'Needed' };

// What the pages show: one line adds up the items of several school levels. tab: the page, part: the heading on it.
export const LINES = [
  ['desk2', 'Two-seat desks', 'furniture', 'main', 'c1_desk c2_desk c3_desk'],
  ['table', 'Student tables', 'furniture', 'main', 'c1_table c2_table c3_table se_table'],
  ['chair', 'Student chairs', 'furniture', 'main', 'c1_chair c2_chair c3_chair se_chair'],
  ['armchair', 'Chairs with writing arm', 'furniture', 'main', 'se_arm'],
  ['board', 'Whiteboards', 'furniture', 'main', 'c12_board c3_board se_board'],
  ['tdesk', 'Teacher desks', 'furniture', 'teacher', 'c12_tdesk c3_tdesk se_tdesk'],
  ['tchair', 'Teacher chairs', 'furniture', 'teacher', 'c12_tchair c3_tchair se_tchair'],
  ['notice', 'Notice boards', 'furniture', 'teacher', 'c12_notice c3_notice se_notice'],
  ['cab', 'Classroom cupboards', 'furniture', 'teacher', 'c12_cab c3_cab se_cab'],
  ['kgchair', 'Kindergarten chairs', 'furniture', 'kg', 'kg_chair kg3_chair'],
  ['kgtable', 'Kindergarten tables', 'furniture', 'kg', 'kg_table kg3_table'],
  ['kgtoys', 'Toy shelves', 'furniture', 'kg', 'kg_toys'],
  ['kgshelf', 'General shelves', 'furniture', 'kg', 'kg_shelf'],
  ['kgcab2', 'Two-door cupboards', 'furniture', 'kg', 'kg_cab2'],
  ['kgbooks', 'Book displays', 'furniture', 'kg', 'kg_books'],
  ['kgtchair', 'Teacher chairs, kindergarten', 'furniture', 'kg', 'kg_tchair'],
  ['kgttable', 'Teacher tables, kindergarten', 'furniture', 'kg', 'kg_ttable'],
  ['kgtcab', 'Teacher metal cupboards, kindergarten', 'furniture', 'kg', 'kg_tcab'],
  ['addesk', 'Office desks', 'furniture', 'office', 'ad_desk'],
  ['adchair', 'Office chairs', 'furniture', 'office', 'ad_chair'],
  ['adpc', 'Computer desks', 'furniture', 'office', 'ad_pc'],
  ['adcab', 'Metal cupboards', 'furniture', 'office', 'ad_cab'],
  ['adfiling', 'Metal filing cabinets', 'furniture', 'office', 'ad_filing'],
  ['adwood', 'Wooden cupboards', 'furniture', 'office', 'ad_wood'],
  ['adguest', 'Guest chairs', 'furniture', 'office', 'ad_guest'],
  ['admeet', 'Meeting tables', 'furniture', 'office', 'ad_meet'],
  ['admchair', 'Meeting chairs', 'furniture', 'office', 'ad_mchair'],
  ['adwboard', 'Movable whiteboards', 'furniture', 'office', 'ad_wboard'],
  ['laptop', 'Laptops', 'equipment', 'devices', 'laptop'],
  ['desktop', 'Desktop computers', 'equipment', 'devices', 'desktop'],
  ['tablet', 'Tablets', 'equipment', 'devices', 'tablet'],
  ['projector', 'Projectors', 'equipment', 'devices', 'projector'],
  ['smart', 'Interactive boards', 'equipment', 'devices', 'smart'],
  ['printer', 'Printers', 'equipment', 'devices', 'printer'],
  ['printer_c', 'Colour printers', 'equipment', 'devices', 'printer_c'],
  ['copier', 'Copiers', 'equipment', 'devices', 'copier'],
  ['copier_c', 'Colour copiers', 'equipment', 'devices', 'copier_c'],
].map(([id, label, tab, part, items]) => ({ id, label, tab, part, items: items.split(' ') }));
export const PARTS = { main: 'Classroom furniture', teacher: 'Teacher furniture, boards and cupboards', kg: 'Kindergarten furniture', office: 'Office and meeting furniture', devices: 'Devices' };

// Single answers. area: the right that shows them, and the key they are stored under. s: asked in the secondary form only.
const YES = ['Yes', 'No'], STATE = ['Fully equipped', 'Partly equipped', 'Not equipped'];
const SOLAR = (p, s, n) => [
  [p, 'Solar system' + n, 'energy', 'energy', ['In use', 'Not working', 'Being installed', 'Planned', 'None'], s],
  [p + '_state', 'Condition of the solar system' + n, 'energy', 'energy', ['Excellent', 'Good', 'Fair', 'Needs maintenance'], s],
  [p + '_panels', 'Solar panels' + n, 'energy', 'energy', 'int', s], [p + '_year', 'Year installed' + n, 'energy', 'energy', 'year', s],
  [p + '_by', 'Installed or paid by' + n, 'energy', 'energy', 'text', s], [p + '_for', 'What it supplies' + n, 'energy', 'energy', 'text', s],
  [p + '_hours', 'Hours of solar power a day' + n, 'energy', 'energy', 'decimal', s], [p + '_inv', 'Inverter, kW' + n, 'energy', 'energy', 'decimal', true],
  [p + '_acid', 'Acid batteries' + n, 'energy', 'energy', 'int', true], [p + '_lith', 'Lithium battery, kWh' + n, 'energy', 'energy', 'decimal', true]];
export const ANSWERS = [
  ...SOLAR('sol', false, ''), ...SOLAR('sol2', true, ', second system'),
  ['gen', 'Own generator', 'energy', 'energy', YES], ['gen_ok', 'Generator works', 'energy', 'energy', YES],
  ['net', 'Internet', 'equipment', 'equipment', YES], ['net_q', 'Internet quality', 'equipment', 'equipment', ['Excellent', 'Good', 'Acceptable', 'Poor', 'Very poor']],
  ['net_ok', 'Fast enough for teaching', 'equipment', 'equipment', ['Yes', 'To some extent', 'No']], ['net_where', 'Where there is internet', 'equipment', 'equipment', 'text'],
  ['net_need', 'Needs an internet service', 'equipment', 'equipment', YES], ['net_better', 'Needs better or wider internet', 'equipment', 'equipment', YES],
  ['lab', 'Computer lab', 'equipment', 'labs', ['Yes', 'Yes, in use', 'Yes, not in use', 'No']], ['lab_pcs', 'Computers in the lab', 'equipment', 'labs', 'int'],
  ['lab_net', 'Internet in the computer lab', 'equipment', 'labs', ['Yes', 'Partly', 'No']],
  ['bio', 'Biology lab', 'equipment', 'labs', YES, true], ['bio_state', 'Biology lab, equipment', 'equipment', 'labs', STATE, true],
  ['chem', 'Chemistry lab', 'equipment', 'labs', YES, true], ['chem_state', 'Chemistry lab, equipment', 'equipment', 'labs', STATE, true],
  ['phys', 'Physics lab', 'equipment', 'labs', YES, true], ['phys_state', 'Physics lab, equipment', 'equipment', 'labs', STATE, true],
  ['library', 'Library', 'equipment', 'labs', YES, true], ['books', 'Books in the library', 'equipment', 'labs', 'int', true],
  ['cls_used', 'Classrooms in use', 'rooms', 'rooms', 'int', true], ['cls_unused', 'Classrooms not in use', 'rooms', 'rooms', 'int', true],
  ['usable', 'School building, as reported', 'damage', 'damage', ['Usable', 'Partly destroyed', 'Destroyed']], ['usable_note', 'Note on the building', 'damage', 'damage', 'longtext'],
].map(([id, label, area, tab, type, secondary]) => ({ id, label, area, tab, type: Array.isArray(type) ? 'select' : type === 'year' ? 'int' : type, plain: type === 'year', options: Array.isArray(type) ? type : null, secondary: !!secondary }));

export const NOT_ASKED = 'Not asked';
export const formOf = (cerd) => store.file('survey.json')[cerd] || null;

// One line of a school: { u, n, w }, each a number or null. null: no form, or no right. NOT_ASKED: not a question of that form.
export function lineOf(cerd, line) {
  const form = formOf(cerd);
  if (!form?.equipment) return null;
  const at = line.items.map((id) => ITEMS[form.k].indexOf(id)).filter((i) => i >= 0);
  if (!at.length) return NOT_ASKED;
  const sum = (c) => { const v = at.map((i) => form.equipment.q?.[i]?.[c]).filter((x) => typeof x === 'number'); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
  return { u: sum(0), n: sum(1), w: sum(2) };
}
export function answerOf(cerd, a) {
  const form = formOf(cerd);
  if (!form?.[a.area]) return null;
  if (a.secondary && form.k === 'p') return NOT_ASKED;
  return form[a.area][a.id] ?? null;
}

// The same as columns: shaped like the entries of fields.js, read only, in a list of their own so that Excel import,
// Data gaps and the ranking never meet them. section is the tab.
export const SURVEY_FIELDS = [
  ...LINES.flatMap((line) => COUNTS.map((c) => ({ id: `sq.${line.id}.${c}`, section: line.tab, area: 'equipment', label: `${line.label}, ${COUNT_WORDS[c].toLowerCase()}`, group: line.label, part: line.part, short: COUNT_WORDS[c], type: 'int', file: 'survey', readonly: true, survey: true, line, count: c }))),
  ...ANSWERS.map((a) => ({ id: 'sv.' + a.id, section: a.tab, area: a.area, label: a.label + ' (school survey)', short: a.label, type: a.type, plain: a.plain, options: a.options, file: 'survey', readonly: true, survey: true, answer: a })),
];
export function surveyValue(f, cerd) {
  if (f.answer) return answerOf(cerd, f.answer);
  const v = lineOf(cerd, f.line);
  return v && v !== NOT_ASKED ? v[f.count] : v;
}
