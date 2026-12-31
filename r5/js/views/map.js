// Schools on a map drawn here, without any outside map service. A canvas for the drawing, a list for access.
import * as store from '../store.js';
import { h, fill, button, field, rail, waitText, partnerName, arabic, number, date, empty, loading, problem, toast, keepFocus } from '../ui.js';
import { t, addWords } from '../words.js';
import words from '../words/map.js';
import { CATS, swatch, clearSprites, gestures, onPrint } from '../map-draw.js';
import { loadGeo, loadTiles, onPicture } from '../map-layers.js';
import { buildClusters, blob, UNITS_KM } from '../map-clusters.js';
import { painter, screenAt, ppkOf, marginOf } from '../map-scene.js';
import { sheet, mapSize, symbol } from '../map-sheet.js';

addWords(words);

export const needs = ['facts', 'partners'];
export const later = ['records', 'cdr', 'settings']; // only the priority selection reads these
export const css = ['map'];

const SEVERITY = { Destroyed: 5, Severe: 4, Moderate: 3, Minor: 2, None: 1, '': 0 };
const OWN = ['Owned', 'Rented', 'Gifted'];
const PAGE = 30, MOST = 300;
const FEW = 30; // a selection this small is numbered school by school, on screen and on paper
const NONE = '\u0000none'; // the partner filter value for schools without a partner
const FILTERS = ['gov', 'caza', 'cluster', 'damage', 'partner'];
const LAYERS = ['terrain', 'names', 'clusters', 'roads', 'bounds', 'schools'];
const ROADS = [['#b4623a', '#f6c56f'], ['#a08a55', '#fbe7a3'], ['#8d8d85', '#ffffff']];

// Kept while the person is on other pages, so coming back shows the same place. No school data here.
const keep = {
  colour: 'damage', gov: '', caza: '', cluster: '', damage: '', partner: '', view: null, group: '', selected: '',
  layers: Object.fromEntries(LAYERS.map((id) => [id, true])), filtersOpen: null, legendOpen: null,
};
const clearFilters = () => { for (const id of FILTERS) keep[id] = ''; };

let baseWanted = null;
// The shapes are asked for only when the map opens.
const loadBase = () => (baseWanted ||= import('../map-base.js').then((m) => m.default)
  .catch((e) => { baseWanted = null; throw e; }));
// The scoring rules, with everything they read, so the map picks the same schools as the Priorities page.
const loadScoring = async () => (await Promise.all([import('../scoring.js'), store.load(later)]))[0];

const money = (v) => (typeof v === 'number' || (typeof v === 'string' && v !== '')) && Number.isFinite(Number(v));

export function render(el, ctx) {
  const priorities = ctx.param === 'priorities' && ctx.can('priorities');
  if (keep.colour === 'sel' && !ctx.can('priorities')) keep.colour = 'damage';
  const fresh = () => { keep.view = null; keep.group = keep.selected = ''; };
  if (priorities) { keep.colour = 'sel'; fresh(); clearFilters(); }
  else if (keep.fromPriorities) { keep.colour = 'damage'; fresh(); }
  keep.fromPriorities = priorities;

  let gone = false;
  ctx.onLeave(() => { gone = true; });

  const title = h('h1', null, t(priorities ? 'map.prioritiesTitle' : 'map.title'));
  const holder = h('div', null, loading(t('map.loading'), 4));
  el.classList.add('map-page');
  el.append(title, holder);

  let handle = null;
  const begin = async () => {
    let base, scoring = null;
    try {
      base = await loadBase();
      if (priorities || keep.colour === 'sel') scoring = await loadScoring();
    } catch {
      if (!gone) fill(holder, problem(t(base ? 'map.selError' : 'states.error'), () => { fill(holder, loading(t('map.loading'), 4)); begin(); }));
      return;
    }
    if (!gone) handle = build(holder, ctx, title, base, priorities, scoring);
  };
  begin();
  return { update: () => handle?.update() };
}

function build(holder, ctx, title, base, priorities, scoring) {
  const X = (lng) => (lng - base.LO0) * base.K * base.S, Y = (lat) => (base.LA1 - lat) * base.S;
  // Public geography, fetched after the map is on screen. geoWaited: it has arrived, or is known to be missing.
  let geo = null, geoWaited = false;
  const paths = { land: new Path2D(base.land), leb: new Path2D(base.leb), lakes: new Path2D(base.lakes), rivers: new Path2D(base.rivers.join('')) };
  const HOME = { x0: X(35.05), x1: X(36.65), y0: Y(34.71), y1: Y(33.03) };
  // What the base map draws from. Places and caza names come from the map data, or else from the schools.
  const data = { base, paths, geo, tiles: null, X, Y, places: [], cazaNames: [] };

  let all = [], byCerd = new Map(), filtered = [], drawList = [], clusters = new Map(), shownClusters = new Set();
  let selection = null, selBy = new Map(), schoolCazas = [];
  let picked = null; // { cerd } a card, or { here: [cerd], x, y } schools at one spot
  let noXY = false, shown = PAGE, marked = '', version = 0;
  let onShown = new Map(); // per cluster, the schools on the map that the filters let through
  const phone = matchMedia('(max-width:699px)'); // there the card is a sheet over the lower part of the window
  let W = 0, H = 0, dpr = 1, home = 1, view = null, frame = 0, settle = 0, anim = 0, drawn = null;
  const times = []; // the last frame times in ms, for measuring
  // #/map/<cerd>: the school to open once the map has its size, and the one the address still names.
  let wanted = priorities ? '' : ctx.param || '', aimed = '';

  // ---- data
  const middle = (list) => { const a = [...list].sort((x, y) => x - y); return a[a.length >> 1]; };
  // Without map data: each town of the school list is named where the middle of its schools is.
  function townPlaces() {
    const towns = new Map();
    for (const p of all) {
      const name = store.str(p.s.town).trim();
      if (!name || !p.xy) continue;
      (towns.get(name) || towns.set(name, []).get(name)).push(p);
    }
    const cities = base.towns.map(([name, lat, lng, level]) => ({ ar: name, en: '', x: X(lng), y: Y(lat), rank: level }));
    return [...cities, ...[...towns].map(([name, list]) => ({
      ar: name, en: '', x: middle(list.map((p) => p.x)), y: middle(list.map((p) => p.y)), rank: list.length >= 12 ? 3 : list.length >= 4 ? 4 : 5,
    })).sort((a, b) => a.rank - b.rank)];
  }
  function read() {
    const perSchool = new Map();
    for (const r of store.assignments()) (perSchool.get(r.cerd) || perSchool.set(r.cerd, []).get(r.cerd)).push(r.a);
    const stacks = new Map(), cazas = new Map();
    all = [...store.schoolsById().values()].map((s) => {
      const lat = Number(store.str(s.lat)), lng = Number(store.str(s.lng));
      const xy = lat > 32.9 && lat < 34.8 && lng > 35 && lng < 36.75;
      const list = perSchool.get(s.cerd) || [];
      const sides = list.map((a) => store.progress(a)).filter((p) => p.waiting).map((p) => p.side);
      const own = store.str(s.own), cluster = store.str(s.mcluster).trim();
      const p = {
        cerd: s.cerd, s, list, xy, x: xy ? X(lng) : 0, y: xy ? Y(lat) : 0, i: 0, n: 1, cluster, far: false,
        damage: store.damageOf(s) || 'missing',
        own: OWN.includes(own) ? own : own ? 'Other' : 'unknown',
        step: !list.length ? 'none' : sides.includes('mehe') ? 'mehe' : sides.length ? 'partners' : 'idle',
        find: store.fold(`${s.cerd} ${s.name}`),
      };
      if (xy) {
        const key = lat.toFixed(5) + ' ' + lng.toFixed(5);
        const stack = stacks.get(key) || stacks.set(key, []).get(key);
        stack.push(p);
        if (s.caza) {
          const c = cazas.get(s.caza) || cazas.set(s.caza, { name: s.caza, x: 0, y: 0, n: 0 }).get(s.caza);
          c.x += p.x; c.y += p.y; c.n++;
        }
      }
      return p;
    });
    for (const stack of stacks.values()) stack.forEach((p, i) => { p.i = i; p.n = stack.length; });
    byCerd = new Map(all.map((p) => [p.cerd, p]));
    clusters = buildClusters(all);
    if (keep.selected && !clusters.has(keep.selected)) keep.selected = '';
    schoolCazas = [...cazas.values()].map((c) => ({ name: c.name, x: c.x / c.n, y: c.y / c.n, n: c.n })).sort((a, b) => b.n - a.n);
    names();
    select_();
  }
  // Place and caza names: from the map data, or from the schools when there is none. None while it is on its way,
  // so that names do not appear and then change.
  function names() {
    data.places = !geoWaited ? [] : geo?.places.length ? geo.places : townPlaces();
    data.cazaNames = !geoWaited ? [] : geo?.cazaNames.length ? geo.cazaNames : schoolCazas;
  }
  // The same question the Priorities page asks; it keeps its choices in this tab, without school data.
  function select_() {
    selection = null; selBy = new Map();
    if (!scoring) return;
    let state = {};
    try { state = JSON.parse(sessionStorage.getItem('fmu.priorities')) || {}; } catch { /* the choices start again */ }
    const records = store.file('records.json');
    try {
      // As the Priorities page reads them.
      const d = scoring.defaultState();
      selection = scoring.selection(store.file('settings.json'), [...store.schoolsById().values()], scoring.assignmentsFrom(store.file('partners.json'), store.file('cdr.json')),
        { ...d, ...state, k3: { ...d.k3, ...state.k3 } }, (cerd) => records[cerd]);
      selBy = new Map(selection.items.map((i) => [String(i.cerd), i]));
    } catch (e) {
      console.error(e);
      selection = { label: '', items: [], failed: true };
    }
  }

  const catOf = (p) => (keep.colour === 'sel' ? (selBy.has(p.cerd) ? 'in' : 'out') : p[keep.colour]);
  function apply() {
    filtered = all.filter((p) => (!priorities || selBy.has(p.cerd))
      && (!keep.gov || p.s.gov === keep.gov) && (!keep.caza || p.s.caza === keep.caza)
      && (!keep.cluster || p.cluster === keep.cluster)
      && (!keep.damage || p.damage === keep.damage)
      && (!keep.partner || (keep.partner === NONE ? !p.list.length : p.list.some((a) => partnerName(a) === keep.partner))));
    // Last drawn is on top: the worst damage, the selection, and the outlined group.
    const layer = (p) => {
      const c = catOf(p);
      const base_ = keep.colour === 'damage' ? SEVERITY[p.damage === 'missing' ? '' : p.damage] : CATS[keep.colour].length - CATS[keep.colour].findIndex((x) => x[0] === c);
      return base_ + (c === keep.group ? 100 : 0) + (keep.selected && p.cluster === keep.selected ? 200 : 0);
    };
    drawList = filtered.filter((p) => p.xy).map((p) => [layer(p), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    shownClusters = new Set(filtered.map((p) => p.cluster));
    onShown = new Map();
    for (const p of drawList) onShown.set(p.cluster, (onShown.get(p.cluster) || 0) + 1);
    version++;
  }
  // What a cluster's name on the map says below it: the schools that are on the map.
  const clusterWords = (c) => (priorities || FILTERS.some((id) => keep[id])
    ? t('map.shownOf', { x: onShown.get(c.name) || 0, n: c.on.length }) : t('map.nSchools', { n: c.on.length }));

  // ---- controls
  const find = h('input', { type: 'search', autocomplete: 'off', dir: 'auto' });
  const found = h('ul', { class: 'map-found', hidden: true });
  const foundNote = h('p', { class: 'quiet small', role: 'status' });
  const matches = () => {
    const q = store.fold(find.value).trim();
    if (!q) return [];
    const groups = [...clusters.values()].filter((c) => store.fold(c.name).includes(q) && (!priorities || c.members.some((p) => selBy.has(p.cerd))))
      .sort((a, b) => store.compare(a.name, b.name)).map((c) => ({ cluster: c }));
    const list = all.filter((p) => p.find.includes(q) && (!priorities || selBy.has(p.cerd)));
    list.sort((a, b) => (b.cerd === q) - (a.cerd === q) || store.compare(a.s.name, b.s.name));
    return list[0]?.cerd === q ? [{ school: list[0] }, ...groups, ...list.slice(1).map((p) => ({ school: p }))] : [...groups, ...list.map((p) => ({ school: p }))];
  };
  function suggest() {
    const list = matches();
    found.hidden = !list.length;
    fill(found, list.slice(0, 8).map((m) => h('li', null, h('button', { type: 'button', onclick: () => go(m) },
      arabic(m.school ? m.school.s.name : m.cluster.name, 'b'),
      h('small', null, m.school ? t('map.cerd', { cerd: m.school.cerd }) : t('map.clusterHit', { n: m.cluster.members.length }))))));
    fill(foundNote, !find.value.trim() ? '' : !list.length ? t('map.searchNone') : list.length > 8 ? t('map.searchMore', { n: number(list.length) }) : '');
  }
  function go(m) {
    find.value = ''; suggest();
    if (m.school) show(m.school.cerd, true); else choose(m.cluster.name, true);
  }
  find.addEventListener('input', suggest);
  find.addEventListener('keydown', (e) => {
    const list = matches();
    if (e.key === 'Enter' && list.length) { e.preventDefault(); go(list[0]); }
    if (e.key === 'ArrowDown') { e.preventDefault(); found.querySelector('button')?.focus(); }
  });
  found.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const items = [...found.querySelectorAll('button')], i = items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1);
      (items[i] || find).focus();
    }
    if (e.key === 'Escape') { find.value = ''; suggest(); find.focus(); }
  });

  const selects = Object.fromEntries(FILTERS.map((id) => [id, h('select')]));
  function options(control, values, value) {
    if (value && !values.some((v) => v[0] === value)) values.push([value, value]);
    fill(control, [['', t('map.all')], ...values].map(([v, label]) => h('option', { value: v }, label)));
    control.value = value;
  }
  const activeCount = () => FILTERS.filter((id) => keep[id]).length;
  function fillFilters() {
    const names = (list) => [...new Set(list.filter(Boolean))].sort(store.compare).map((v) => [v, v]);
    const inGov = all.filter((p) => !keep.gov || p.s.gov === keep.gov);
    options(selects.gov, names(all.map((p) => p.s.gov)), keep.gov);
    options(selects.caza, names(inGov.map((p) => p.s.caza)), keep.caza);
    options(selects.cluster, names(inGov.filter((p) => !keep.caza || p.s.caza === keep.caza).map((p) => p.cluster)), keep.cluster);
    options(selects.damage, CATS.damage.map(([id]) => [id, t('map.cats.' + id)]), keep.damage);
    options(selects.partner, [[NONE, t('map.notAssigned')], ...names(store.assignments().map((r) => partnerName(r.a)))], keep.partner);
    clusterField.hidden = !clusters.size;
    for (const id of FILTERS) selects[id].parentElement.classList.toggle('on', !!keep[id]);
    fill(filterToggle, activeCount() ? t('map.filtersOn', { n: activeCount() }) : t('map.filters'));
  }
  const changed = (area) => () => {
    for (const id of FILTERS) keep[id] = selects[id].value;
    if (area === 'gov') keep.caza = keep.cluster = '';
    if (area === 'caza') keep.cluster = '';
    if (area) keep.selected = '';
    picked = null; marked = ''; shown = PAGE;
    fillFilters(); apply(); counts(); card();
    if (area) fly(drawList.length && (keep.gov || keep.caza || keep.cluster) ? fitTo(drawList, keep.cluster ? 3 : 12) : homeView());
    draw(); listSoon();
  };
  selects.gov.addEventListener('change', changed('gov'));
  selects.caza.addEventListener('change', changed('caza'));
  selects.cluster.addEventListener('change', changed('cluster'));
  selects.damage.addEventListener('change', changed());
  selects.partner.addEventListener('change', changed());
  const clear = button(t('map.clear'), { onclick: () => { clearFilters(); keep.selected = ''; fillFilters(); changed('gov')(); find.focus(); } });
  const clusterField = field(t('map.cluster'), selects.cluster);
  const filterSet = h('div', { class: 'map-filters', id: 'map-filters' },
    field(t('map.gov'), selects.gov), field(t('map.caza'), selects.caza), clusterField, field(t('map.damageFilter'), selects.damage), field(t('map.partner'), selects.partner), clear);
  for (const id of FILTERS) selects[id].parentElement.classList.add('pill');
  const filterToggle = button(t('map.filters'), { class: 'map-filtertoggle', 'aria-controls': 'map-filters', onclick: () => { keep.filtersOpen = !keep.filtersOpen; folds(); measure(); } });
  keep.filtersOpen ??= !matchMedia('(max-width:699px)').matches;
  function folds() {
    filterSet.hidden = !keep.filtersOpen;
    filterToggle.setAttribute('aria-expanded', String(keep.filtersOpen));
  }

  const modes = h('div', { class: 'seg', role: 'group', 'aria-label': t('map.colourBy') });
  const summaryLine = h('p', { class: 'map-counts', role: 'status' });
  const noXYButton = button('', { class: 'plain map-noxy', onclick: () => { noXY = !noXY; shown = PAGE; counts(); list(); } });

  async function colour(id) {
    if (id === 'sel' && !scoring) {
      try { scoring = await loadScoring(); select_(); } catch { toast(t('map.selError'), true); return; }
    }
    if (id === 'sel' && selection?.failed) toast(t('map.selError'), true);
    keep.colour = id; keep.group = ''; apply(); keepFocus(holder, counts); draw(); listSoon();
  }
  function counts() {
    fill(modes, Object.keys(CATS).filter((id) => id !== 'sel' || ctx.can('priorities')).map((id) => button(t('map.modes.' + id), { 'data-focus': 'mode-' + id, 'aria-pressed': String(keep.colour === id), onclick: () => colour(id) })));
    const on = filtered.filter((p) => p.xy), missing = filtered.length - on.length;
    fill(summaryLine, t('map.onMap', { n: number(on.length), total: number(filtered.length) }), ' ', missing ? t('map.noXY', { n: missing }) : null);
    if (!missing) noXY = false;
    noXYButton.hidden = !missing;
    fill(noXYButton, noXY ? t('map.noXYHide') : t('map.noXYShow', { n: number(missing) }));
    legend();
  }

  // ---- legend: only what the map shows at this moment, with the number of schools in sight
  const legendBody = h('div', { class: 'map-legendbody', id: 'map-legendbody' });
  const legendToggle = h('button', { type: 'button', class: 'map-legendtoggle', 'aria-controls': 'map-legendbody', onclick: () => { keep.legendOpen = !keep.legendOpen; foldLegend(); } }, t('map.legend'));
  const legendBox = h('div', { class: 'map-legend map-over' }, legendToggle, legendBody);
  const foldLegend = () => { legendBody.hidden = !keep.legendOpen; legendToggle.setAttribute('aria-expanded', String(keep.legendOpen)); };
  keep.legendOpen ??= !matchMedia('(max-width:699px)').matches;
  foldLegend();
  const inSight = (p) => { const [x, y] = screenAt(p, cam()); return x >= 0 && y >= 0 && x <= W && y <= H; };
  // What is shown now: the colour groups with their counts, and the lines and shapes.
  function shownNow(c) {
    const per = new Map(), sight = [];
    for (const p of drawList) {
      const [x, y] = screenAt(p, c);
      if (x >= 0 && y >= 0 && x <= c.W && y <= c.H) { sight.push(p); per.set(catOf(p), (per.get(catOf(p)) || 0) + 1); }
    }
    const cats = keep.layers.schools ? CATS[keep.colour].filter(([id]) => (per.get(id) || keep.group === id) && !(priorities && id === 'out'))
      .map(([id, shape, col]) => [id, shape, col, t('map.cats.' + id), per.get(id) || 0]) : [];
    const ppk = ppkOf(c.k), symbols = [];
    if ((keep.layers.clusters && clusters.size) || keep.selected) symbols.push(['cluster', t('map.legendCluster')]);
    if ((keep.layers.clusters || keep.selected) && ppk >= 14 && keep.layers.schools && sight.some((p) => p.far)) symbols.push(['far', t('map.far')]);
    if (keep.layers.bounds && geo?.cazaNames.length) symbols.push(['caza', t('map.legendCaza')]);
    if (keep.layers.roads && geo) {
      symbols.push(['road', t('map.road1'), ROADS[0]]);
      if (ppk >= 4.5) symbols.push(['road', t('map.road2'), ROADS[1]]);
      if (ppk >= 13) symbols.push(['road', t('map.road3'), ROADS[2]]);
    }
    symbols.push(['river', t('map.river')]);
    return { cats, symbols };
  }
  let legendWas = '';
  function legend() {
    if (!view || !W) return;
    const { cats, symbols } = shownNow(cam());
    const same = JSON.stringify([cats, symbols.map((s) => s[0] + s[1]), keep.group]);
    if (same === legendWas) return;
    legendWas = same;
    keepFocus(legendBody, () => fill(legendBody,
      cats.length ? h('ul', { 'aria-label': t('map.legend') }, cats.map(([id, shape, col, label, n]) => h('li', null,
        h('button', { type: 'button', class: 'map-key', 'data-focus': 'key-' + id, 'aria-pressed': String(keep.group === id), title: t('map.legendNote'), onclick: () => { keep.group = keep.group === id ? '' : id; apply(); legend(); draw(); } },
          swatch(shape, col), h('span', null, label), h('b', null, number(n)))))) : null,
      h('ul', { class: 'map-symbols' }, symbols.map(([kind, label, col]) => {
        const c = h('canvas', { width: 52, height: 32, 'aria-hidden': 'true' }), g = c.getContext('2d');
        g.scale(2, 2); symbol(g, kind, 13, 8, col);
        return h('li', null, c, h('span', null, label));
      })),
      keep.colour === 'step' ? h('p', { class: 'quiet small' }, t('map.stepNote')) : null));
  }

  // ---- layers
  const layerPanel = h('fieldset', { class: 'map-layers', id: 'map-layers', hidden: true });
  // A layer whose data is not there is shown greyed, with the reason.
  function layerList() {
    keepFocus(layerPanel, () => fill(layerPanel, h('legend', null, t('map.layers')), LAYERS.map((id) => {
      const missing = (id === 'roads' || id === 'bounds') && !geo ? t(geoWaited ? 'map.noData' : 'map.stillLoading')
        : id === 'clusters' && !all.some((p) => p.cluster) ? t('map.noData') : '';
      const box_ = h('input', { type: 'checkbox', 'data-focus': 'layer-' + id, checked: keep.layers[id] && !missing, disabled: missing ? true : null, onchange: () => { keep.layers[id] = box_.checked; version++; draw(); legend(); list(); showCredits(); } });
      return h('label', { class: 'check' }, box_, h('span', null, t('map.layer.' + id), missing ? h('small', { class: 'quiet' }, ' ' + missing) : null));
    })));
  }
  const layerButton = button(t('map.layers'), { class: 'map-layerbutton', 'aria-expanded': 'false', 'aria-controls': 'map-layers', onclick: () => openLayers(layerPanel.hidden) });
  function openLayers(open) { layerPanel.hidden = !open; layerButton.setAttribute('aria-expanded', String(open)); }
  const layerBox = h('div', { class: 'map-layerbox' }, layerButton, layerPanel);
  layerBox.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !layerPanel.hidden) { e.preventDefault(); openLayers(false); layerButton.focus(); } });

  // ---- the canvas
  const canvas = h('canvas', { class: 'map-canvas', tabindex: '0', role: 'application', 'aria-label': t('map.canvas') });
  const g = canvas.getContext('2d', { alpha: false });
  const scaleBar = h('i'), scaleWord = h('span');
  const tip = h('div', { class: 'map-tip', hidden: true, 'aria-hidden': 'true' });
  const sources = () => (geo?.credits.length ? geo.credits : [t('map.approx'), t('map.sourceBase')]);
  const credits = h('p', { class: 'map-credits' });
  // While the terrain is shown its licence asks for its credit: a short line that opens the full text.
  const terrainCredit = () => (keep.layers.terrain && data.tiles?.credits) || '';
  let creditsOpen = false;
  function showCredits() {
    const line = sources().join(' · '), full = terrainCredit();
    if (!full) { fill(credits, line); return; }
    keepFocus(credits, () => fill(credits, h('button', {
      type: 'button', 'data-focus': 'credits', 'aria-expanded': String(creditsOpen),
      onclick: () => { creditsOpen = !creditsOpen; showCredits(); },
    }, creditsOpen ? `${line}. ${full}` : `${line}, ${t('map.terrainShort')}`)));
  }
  const waiting = h('p', { class: 'map-waiting', role: 'status' }, t('map.namesLoading'));
  const box = h('div', { class: 'map-box' }, canvas,
    h('div', { class: 'map-controls' }, layerBox,
      h('div', { class: 'map-zoom' },
        button('+', { 'aria-label': t('map.zoomIn'), title: t('map.zoomIn'), onclick: () => step(1.8) }),
        button('−', { 'aria-label': t('map.zoomOut'), title: t('map.zoomOut'), onclick: () => step(1 / 1.8) }),
        button('⌂', { 'aria-label': t('map.reset'), title: t('map.reset'), onclick: () => { choose(''); fly(homeView()); } }))),
    legendBox, tip,
    h('div', { class: 'map-corner' }, waiting, h('div', { class: 'map-scale', 'aria-hidden': 'true' }, scaleBar, scaleWord), credits));

  const cam = () => ({ W, H, dpr, k: view.k, cx: view.cx, cy: view.cy });
  const homeView = () => ({ cx: (HOME.x0 + HOME.x1) / 2, cy: (HOME.y0 + HOME.y1) / 2, k: home });
  // The closest view is about one kilometre across.
  const kMax = () => Math.max(home * 8, Math.min(W, H) / UNITS_KM);
  const limit = (k) => Math.min(kMax(), Math.max(home * 0.7, k));
  const clamp = (v) => {
    v.k = limit(v.k);
    v.cx = Math.min(HOME.x1 + 100, Math.max(HOME.x0 - 100, v.cx));
    v.cy = Math.min(HOME.y1 + 100 + under() / v.k, Math.max(HOME.y0 - 100, v.cy));
    return v;
  };
  // The view that shows all the points, never closer than "across" kilometres.
  function fitTo(points, across = 12, u = under()) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of points) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const k = limit(Math.min((W - 110) / Math.max(x1 - x0, 1), Math.max(H - u - 110, 60) / Math.max(y1 - y0, 1), Math.min(W, H - u) / (across * UNITS_KM)));
    return clamp({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 + u / 2 / k, k });
  }
  // How many pixels of the map, from its bottom edge, the sheet covers.
  function under() {
    if (!side.classList.contains('sheet')) return 0;
    return Math.max(0, Math.min(H * 0.8, canvas.getBoundingClientRect().bottom - side.getBoundingClientRect().top));
  }
  // With the sheet open the map goes to the top of the window, so that as much of it as possible stays in sight.
  function reveal() {
    if (side.classList.contains('sheet')) window.scrollBy({ top: box.getBoundingClientRect().top - 4, behavior: 'instant' });
  }
  // A spot of the screen that the sheet hides is moved up into what is left of the map.
  function bring([, y]) {
    const u = under();
    if (u && (y > H - u - 30 || y < 20)) fly(clamp({ k: view.k, cx: view.cx, cy: view.cy + (y - (H - u) / 2) / view.k }), 250);
  }
  const moved = () => { keep.view = view; tip.hidden = true; draw(); listSoon(); };
  // Zoom by f keeping the point under (sx, sy) where it is.
  function zoom(f, sx = W / 2, sy = H / 2) {
    cancelAnimationFrame(anim);
    const k = limit(view.k * f);
    const mx = view.cx + (sx - W / 2) / view.k, my = view.cy + (sy - H / 2) / view.k;
    view = clamp({ k, cx: mx - (sx - W / 2) / k, cy: my - (sy - H / 2) / k });
    moved();
  }
  const step = (f) => fly(clamp({ cx: view.cx, cy: view.cy, k: view.k * f }), 160);
  const pan = (dx, dy) => { cancelAnimationFrame(anim); view = clamp({ k: view.k, cx: view.cx - dx / view.k, cy: view.cy - dy / view.k }); moved(); };
  function fly(to, ms = 450) {
    cancelAnimationFrame(anim);
    if (!view || matchMedia('(prefers-reduced-motion: reduce)').matches) { view = to; moved(); return; }
    const from = view, start = performance.now();
    const next = (now) => {
      const u = Math.min(1, Math.max(0, (now - start) / ms)), e = u * (2 - u);
      view = { cx: from.cx + (to.cx - from.cx) * e, cy: from.cy + (to.cy - from.cy) * e, k: from.k * (to.k / from.k) ** e };
      moved();
      if (u < 1) anim = requestAnimationFrame(next);
    };
    anim = requestAnimationFrame(next);
  }

  const few = () => priorities && selection.items.length <= FEW;
  const scene = painter();
  const state = () => ({
    data, on: keep.layers, home, colour: keep.colour, catOf, group: keep.group, drawList, clusters, shownClusters,
    selected: keep.selected, marked: marked ? byCerd.get(marked) : null, ranks: priorities ? selBy : null, few: few(), version, clusterWords,
  });
  // Screen areas that the controls cover, so that the numbers of a small selection keep clear of them.
  const covered = () => [[W - 110, 0, W, 190], [0, H - (keep.legendOpen ? 230 : 44), keep.legendOpen ? 190 : 90, H]];
  function draw() { frame ||= requestAnimationFrame(paint); }
  function paint() {
    frame = 0;
    if (!W || !view) return;
    const start = performance.now();
    drawn = scene(g, cam(), { ...state(), blocked: covered() });
    times.push(performance.now() - start); if (times.length > 120) times.shift();
    canvas.dataset.ms = times[times.length - 1].toFixed(1);
    const km = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100].find((n) => n * UNITS_KM * view.k >= 60) || 100;
    const width = Math.round(km * UNITS_KM * view.k) + 'px', label = km < 1 ? t('map.scaleM', { n: km * 1000 }) : t('map.scale', { n: km });
    if (scaleBar.style.width !== width) scaleBar.style.width = width;
    if (scaleWord.textContent !== label) scaleWord.textContent = label;
  }
  onPicture(draw);

  // ---- pointing and pressing
  const schoolsAt = (sx, sy, reach) => {
    if (!keep.layers.schools) return [];
    const near = [], c = cam();
    for (const p of drawList) {
      const [x, y] = screenAt(p, c), d = Math.hypot(x - sx, y - sy);
      if (d <= reach) near.push([d, p]);
    }
    return near.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  };
  // The cluster under the pointer: its name, or the smallest shape around that spot.
  function clusterAt(sx, sy) {
    const named = drawn?.names.find(([b, c]) => c.cluster && sx >= b[0] && sx <= b[2] && sy >= b[1] && sy <= b[3]);
    if (named) return named[1].cluster;
    if (!keep.layers.clusters) return '';
    const k = view.k, ox = W / 2 - view.cx * k, oy = H / 2 - view.cy * k, m = marginOf(ppkOf(k));
    let best = '', size = Infinity;
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
    for (const c of clusters.values()) {
      if (!c.on.length || !shownClusters.has(c.name)) continue;
      const area = (c.box[2] - c.box[0] + 1) * (c.box[3] - c.box[1] + 1);
      if (area < size && g.isPointInPath(blob(c, k, ox, oy, m), sx, sy)) { best = c.name; size = area; }
    }
    g.restore();
    return best;
  }
  function hit([sx, sy], reach) {
    openLayers(false);
    const near = schoolsAt(sx, sy, reach);
    // With the sheet open, a tap on the map closes it, unless it is on a school or on another cluster's name.
    if (!near.length && side.classList.contains('sheet')) {
      const named = drawn?.names.find(([b, c]) => c.cluster && sx >= b[0] && sx <= b[2] && sy >= b[1] && sy <= b[3])?.[1].cluster;
      if (!named || named === keep.selected) { if (picked) close(); if (keep.selected) choose(''); return; }
    }
    if (near.length === 1) show(near[0].cerd, false, true);
    else if (near.length) {
      picked = { here: near.map((p) => p.cerd), x: view.cx + (sx - W / 2) / view.k, y: view.cy + (sy - H / 2) / view.k }; marked = '';
      card(true); reveal(); bring([sx, sy]); draw();
    } else {
      const name = clusterAt(sx, sy);
      if (name) choose(name === keep.selected ? '' : name);
      else if (picked) close();
      else if (keep.selected) choose('');
    }
  }
  function hover(at_) {
    let text = '', where = '';
    if (at_) {
      const [p] = schoolsAt(at_[0], at_[1], 9);
      if (p) { text = p.s.name || t('map.cerd', { cerd: p.cerd }); where = [p.far && keep.layers.clusters ? t('map.far') : '', t('map.cats.' + catOf(p))].filter(Boolean).join(' · '); }
      else { const name = clusterAt(at_[0], at_[1]); if (name) { text = name; where = clusterWords(clusters.get(name)); } }
    }
    canvas.classList.toggle('pointing', !!text);
    tip.hidden = !text;
    if (!text) return;
    fill(tip, arabic(text, 'b'), h('small', null, where));
    tip.style.left = Math.min(at_[0] + 14, W - tip.offsetWidth - 4) + 'px';
    tip.style.top = Math.max(4, at_[1] - tip.offsetHeight - 8) + 'px';
  }
  const back = () => { if (picked) { close(); return true; } if (keep.selected) { choose(''); return true; } return false; };
  gestures(canvas, { pan, zoom, tap: hit, hover, back, stop: () => cancelAnimationFrame(anim), reset: () => fly(homeView()) });

  // ---- choosing a cluster
  function choose(name, travel = true) {
    if (keep.selected === name && !name) return;
    keep.selected = name; picked = null; marked = ''; shown = PAGE; noXY = false;
    // A cluster hidden by a filter would be chosen without being seen, so the filters give way.
    if (name && !filtered.some((p) => p.cluster === name)) { clearFilters(); fillFilters(); }
    apply(); counts();
    const c = clusters.get(name);
    card(!!name && phone.matches); reveal();
    if (c?.inside.length && travel) fly(fitTo(c.inside, 3));
    draw(); listed = ''; list();
  }

  // ---- card
  const cardBox = h('section', { class: 'map-card', hidden: true });
  let opener = null;
  function show(cerd, travel, focus = true) {
    const p = byCerd.get(cerd);
    if (!p) return;
    if (document.activeElement && !cardBox.contains(document.activeElement)) opener = document.activeElement;
    picked = { cerd }; marked = cerd;
    if (travel && p.xy) {
      // A school hidden by a filter would fly to an empty spot, so the filters give way.
      if (!filtered.includes(p)) { clearFilters(); fillFilters(); apply(); counts(); }
    }
    card(focus); reveal();
    if (travel && p.xy) {
      const k = limit(Math.max(view.k, (p.n > 1 ? 40 : 28) / UNITS_KM));
      fly(clamp({ cx: p.x, cy: p.y + under() / 2 / k, k }));
    } else if (p.xy) bring(screenAt(p, cam()));
    draw();
  }
  function close() {
    picked = null; marked = ''; card(); draw();
    // An opener that is gone or hidden by the sheet cannot take the focus back.
    if (opener?.isConnected && opener.offsetParent) opener.focus({ preventScroll: true });
    else (cardBox.querySelector('h2') || canvas).focus({ preventScroll: true });
  }
  function escape(e) {
    if (e.key !== 'Escape' || cardBox.hidden) return;
    e.preventDefault();
    if (picked) close(); else { choose(''); canvas.focus({ preventScroll: true }); }
  }
  const damageWord = (p) => t('map.damageIs', { word: t('map.cats.' + p.damage) });
  const closer = (label, onclick) => button('×', { class: 'plain map-close', 'data-focus': 'card-close', 'aria-label': label, title: label, onclick });
  function card(focus) {
    // The address names a school only while that school's card is open.
    if (aimed && picked?.cerd !== aimed) { aimed = ''; history.replaceState(history.state, '', '#/map'); }
    cardBox.hidden = !picked && !keep.selected;
    side.classList.toggle('sheet', !cardBox.hidden && phone.matches);
    side.classList.toggle('sheet-cluster', !picked);
    side.style.setProperty('--map-nav', (document.querySelector('.bottom')?.offsetHeight || 0) + 'px');
    if (cardBox.hidden) { fill(cardBox); return; }
    let head;
    keepFocus(cardBox, () => {
      if (!picked) {
        const c = clusters.get(keep.selected);
        if (!c) { cardBox.hidden = true; return; }
        head = h('h2', { tabindex: '-1' }, t('map.clusterTitle'), ' ', arabic(c.name));
        const bad = CATS.damage.map(([id]) => [id, c.members.filter((p) => p.damage === id).length]).filter(([, n]) => n);
        fill(cardBox, h('div', { class: 'map-cardhead' }, head, closer(t('map.clusterClear'), () => { choose(''); canvas.focus({ preventScroll: true }); })),
          h('p', null, t('map.nSchools', { n: c.members.length }), '. ', bad.map(([id, n]) => `${t('map.cats.' + id)}: ${n}`).join(', ') + '.'),
          c.far.length ? h('p', { class: 'warn small' }, t('map.farCount', { n: c.far.length })) : null,
          c.members.length > c.on.length ? h('p', { class: 'warn small' }, t('map.noPosition', { n: c.members.length - c.on.length })) : null);
        return;
      }
      const x = closer(t('map.close'), close);
      if (picked.here) {
        const list_ = picked.here.map((c) => byCerd.get(c)).filter(Boolean);
        head = h('h2', { tabindex: '-1' }, t('map.here', { n: list_.length }));
        fill(cardBox, h('div', { class: 'map-cardhead' }, head, x),
          button(t('map.zoomHere'), { 'data-focus': 'zoom-here', onclick: () => {
            fly(clamp({ cx: picked.x, cy: picked.y, k: view.k * 3 }));
            picked = null; card(); canvas.focus({ preventScroll: true });
          } }),
          h('ul', { class: 'map-list' }, list_.slice(0, 20).map((p) => row(p, 'here-'))),
          list_.length > 20 ? h('p', { class: 'quiet small' }, t('map.firstHere', { n: 20 })) : null);
        return;
      }
      const p = byCerd.get(picked.cerd);
      if (!p) { cardBox.hidden = true; return; }
      head = h('h2', { tabindex: '-1' }, arabic(p.s.name));
      const item = selBy.get(p.cerd);
      const link = (tab, label) => h('a', { class: 'map-open', href: '#/school/' + encodeURIComponent(p.cerd) + tab, 'data-focus': 'card-open' + tab }, label);
      fill(cardBox, h('div', { class: 'map-cardhead' }, head, x),
        h('p', { class: 'quiet' }, t('map.cerd', { cerd: p.cerd }), p.s.caza ? [', ', arabic(p.s.caza)] : null, item ? ', ' + t('map.rank', { n: item.rank }) : null),
        h('p', null, damageWord(p)),
        p.cluster ? h('p', null, button(t('map.clusterOf', { name: p.cluster }), { class: 'plain map-tocluster', 'data-focus': 'card-cluster', onclick: () => choose(p.cluster) })) : null,
        p.far ? h('p', { class: 'warn small' }, t('map.farNote')) : null,
        p.xy ? null : h('p', { class: 'warn small' }, t('map.noCoords')),
        p.list.length ? p.list.map((a) => {
          const where = store.progress(a);
          return h('div', { class: 'map-assign' }, h('p', null, h('b', { dir: 'auto' }, partnerName(a)), ' ', waitText(a, where)), rail(a, where));
        }) : h('p', { class: 'quiet' }, t('map.noAssignment')),
        h('p', { class: 'map-links' }, link('', t('map.open')), ctx.can('damage') ? link('/damage', t('map.openDamage')) : null));
    });
    if (focus && head) {
      head.focus({ preventScroll: true });
      cardBox.scrollTop = 0;
      if (!phone.matches) cardBox.scrollIntoView({ block: 'nearest' });
    }
  }

  // ---- the list of schools in view, or of the chosen cluster
  const listHead = h('h2', { class: 'map-listhead', role: 'status' });
  const listBox = h('div', { class: 'map-listbox' });
  let listed = ''; // what the list shows now
  function row(p, prefix = '') {
    const item = priorities ? selBy.get(p.cerd) : null;
    const c = CATS[keep.colour].find((x) => x[0] === catOf(p));
    return h('li', null, h('button', { type: 'button', 'data-focus': prefix + p.cerd, onclick: () => show(p.cerd, true) },
      swatch(c[1], c[2]),
      h('span', null, item ? h('span', { class: 'map-rank' }, t('map.rank', { n: item.rank })) : null, arabic(p.s.name || t('common.unknown'), 'b'),
        h('small', null, t('map.cerd', { cerd: p.cerd }), p.s.caza ? [', ', arabic(p.s.caza)] : null, h('span', { class: 'map-dmg' }, '. ', damageWord(p),
          keep.colour !== 'damage' ? '. ' + t('map.cats.' + catOf(p)) : null)),
        p.far && keep.layers.clusters ? h('small', { class: 'map-far' }, t('map.far')) : null)));
  }
  function list() {
    if (!view || !W) return;
    legend();
    const inside = noXY ? filtered.filter((p) => !p.xy) : keep.selected ? filtered.filter((p) => p.cluster === keep.selected) : filtered.filter((p) => p.xy && inSight(p));
    inside.sort(priorities ? (a, b) => selBy.get(a.cerd).rank - selBy.get(b.cerd).rank
      : (a, b) => SEVERITY[b.damage === 'missing' ? '' : b.damage] - SEVERITY[a.damage === 'missing' ? '' : a.damage] || store.compare(a.cerd, b.cerd));
    const end = Math.min(shown, inside.length, MOST);
    // A small move often leaves the same rows: then nothing is rebuilt.
    const same = [keep.colour, keep.selected, keep.layers.clusters, noXY, inside.length, ...inside.slice(0, end).map((p) => p.cerd)].join();
    if (same === listed) return;
    listed = same;
    fill(listHead, noXY ? t('map.noXYHead', { n: number(inside.length) }) : t(keep.selected ? 'map.inCluster' : 'map.inView', { n: number(inside.length) }));
    keepFocus(listBox, () => fill(listBox,
      inside.length ? h('ul', { class: 'map-list' }, inside.slice(0, end).map((p) => row(p))) : empty(t('map.noneInView')),
      end < inside.length ? h('p', { class: 'listfoot' },
        h('span', { class: 'quiet' }, t('map.showing', { shown: number(end), total: number(inside.length) })),
        end < MOST ? button(t('map.more'), { 'data-focus': 'more', onclick: () => { shown += PAGE; list(); listBox.querySelectorAll('.map-list button')[end]?.focus(); } })
          : h('span', { class: 'quiet' }, t('map.narrow'))) : null));
  }
  // The list follows once the map has stopped, so that moving stays smooth.
  function listSoon() { clearTimeout(settle); settle = setTimeout(() => { shown = PAGE; list(); }, 220); }

  // ---- the priority selection: summary by area
  const summary = h('div');
  const openGov = new Set();
  const grouped = (list_, key) => {
    const m = new Map();
    for (const i of list_) {
      const k = i.p.s[key] || '';
      const row_ = m.get(k) || m.set(k, { k, items: [], sum: 0, known: 0 }).get(k);
      row_.items.push(i);
      if (money(i.cost)) { row_.sum += Number(i.cost); row_.known++; }
    }
    return [...m.values()].sort((a, b) => b.items.length - a.items.length || store.compare(a.k, b.k));
  };
  const chosenItems = () => selection.items.map((i) => ({ ...i, p: byCerd.get(String(i.cerd)) })).filter((i) => i.p);
  const costText = (r) => (r.known ? '$' + number(Math.round(r.sum)) : t('map.noEstimate'));
  function sums() {
    if (!priorities) return;
    const items = chosenItems();
    const without = items.filter((i) => !i.p.xy).length;
    const tr = (r, name, cls) => h('tr', { class: cls },
      h('th', { scope: 'row' }, name),
      h('td', null, number(r.items.length)),
      h('td', null, costText(r),
        r.known && r.known < r.items.length ? h('small', { class: 'quiet' }, t('map.costMissing', { n: r.items.length - r.known })) : null));
    const fit = (r) => h('button', { type: 'button', class: 'map-area', 'data-focus': 'fit-' + r.items[0].cerd, onclick: () => {
      const on = r.items.map((i) => i.p).filter((p) => p.xy);
      if (on.length) { fly(fitTo(on)); box.scrollIntoView({ block: 'nearest' }); }
    } }, arabic(r.k || t('map.noGov')));
    const rows = grouped(items, 'gov').flatMap((r) => {
      const open = openGov.has(r.k);
      const toggle = h('button', { type: 'button', class: 'map-fold', 'data-focus': 'fold-' + r.items[0].cerd, 'aria-expanded': String(open), 'aria-label': t('map.cazasOf', { gov: r.k || t('map.noGov') }),
        onclick: () => { open ? openGov.delete(r.k) : openGov.add(r.k); keepFocus(summary, sums); } }, h('span', { class: 'chevron', 'aria-hidden': 'true' }));
      return [tr(r, [toggle, fit(r)]), ...(open ? grouped(r.items, 'caza').map((c) => tr(c, fit(c), 'map-caza')) : [])];
    });
    fill(summary,
      h('p', null, selection.label ? [h('b', { dir: 'auto' }, selection.label), '. '] : null, h('span', { class: 'map-selcount' }, t('map.selected', { n: selection.items.length })), without ? ' ' + t('map.selNoXY', { n: without }) : null),
      items.length ? [h('h2', null, t('map.summary')), h('table', { class: 'map-sum' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, t('map.area')), h('th', { scope: 'col' }, t('map.schools')), h('th', { scope: 'col' }, t('map.cost')))),
        h('tbody', null, rows))] : empty(selection.failed ? t('map.selError') : t('map.selEmpty')));
  }

  // ---- paper: one landscape sheet, drawn when printing starts
  const pageRule = new CSSStyleSheet();
  pageRule.replaceSync('@page{size:landscape;margin:8mm}');
  let paper = null;
  // The paper shows what the screen shows: the same middle, with everything in sight kept in.
  function printCam() {
    const listIt = few() && drawList.length > 0;
    const size = mapSize(listIt);
    const c = { W: size.w, H: size.h, dpr: 2, k: view.k * Math.min(size.w / W, size.h / H), cx: view.cx, cy: view.cy };
    if (listIt) Object.assign(c, (({ W: w0, H: h0 }) => { [W, H] = [size.w, size.h]; const v = fitTo(drawList, 12, 0); [W, H] = [w0, h0]; return v; })({ W, H }));
    return { c, listIt };
  }
  function makeSheet() {
    const { c, listIt } = printCam();
    const picture = document.createElement('canvas');
    picture.width = c.W * 2; picture.height = c.H * 2;
    const pageHome = Math.min((c.W - 16) / (HOME.x1 - HOME.x0), (c.H - 16) / (HOME.y1 - HOME.y0));
    painter()(picture.getContext('2d', { alpha: false }), c, { ...state(), home: pageHome, marked: null });
    const now = shownNow(c), km = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].reverse().find((n) => n * UNITS_KM * c.k <= 150) || 0.1;
    const filters = FILTERS.filter((id) => keep[id]).map((id) => `${t('map.' + (id === 'damage' ? 'damageFilter' : id))}: ${id === 'damage' ? t('map.cats.' + keep[id]) : keep[id] === NONE ? t('map.notAssigned') : keep[id]}`);
    const inPicture = drawList.filter((p) => { const [x, y] = screenAt(p, c); return x >= 0 && y >= 0 && x <= c.W && y <= c.H; }).length;
    return sheet({
      title: keep.selected ? `${t('map.clusterTitle')} ${keep.selected}` : t(priorities ? 'map.prioritiesTitle' : 'map.printTitle'),
      sub: [t('map.printed', { date: date(store.today()) }), t('map.colouredBy', { mode: t('map.modes.' + keep.colour) }), t('map.schoolsShown', { n: number(inPicture) }),
        priorities && selection.label ? selection.label : '', ...filters].filter(Boolean).join('  ·  '),
      map: picture, wide: listIt,
      legend: now.cats.map(([, shape, col, label, n]) => [shape, col, label, number(n)]), symbols: now.symbols,
      headings: { legend: t('map.legend'), scale: t('map.scaleHead'), list: t('map.selList'), table: t('map.summaryGov') },
      list: listIt ? [...drawList].sort((a, b) => selBy.get(a.cerd).rank - selBy.get(b.cerd).rank).map((p) => [selBy.get(p.cerd).rank, p.s.name || '', `${p.cerd} ${p.s.caza || ''}`]) : null,
      table: priorities && !listIt ? grouped(chosenItems(), 'gov').map((r) => [r.k || t('map.noGov'), number(r.items.length), costText(r)]) : null,
      km: km < 1 ? t('map.scaleM', { n: km * 1000 }) : t('map.scale', { n: km }), kmPx: km * UNITS_KM * c.k,
      note: geo ? '' : t('map.approx'), sources: [...(geo?.credits.length ? geo.credits : [t('map.sourceBase')]), terrainCredit()].filter(Boolean),
    });
  }
  function unprint() {
    paper?.remove(); paper = null;
    document.body.classList.remove('map-printing');
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== pageRule);
  }
  onPrint(ctx, () => {
    if (!view || !W) return;
    unprint();
    const picture = makeSheet();
    picture.setAttribute('role', 'img');
    picture.setAttribute('aria-label', t(priorities ? 'map.prioritiesTitle' : 'map.printTitle'));
    paper = h('div', { class: 'map-sheet' }, picture);
    document.body.append(paper);
    document.body.classList.add('map-printing');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, pageRule];
  }, unprint);
  // The tiles the paper needs are asked for first, and given a moment to arrive.
  async function print() {
    makeSheet();
    await new Promise((done) => setTimeout(done, data.tiles ? 700 : 200));
    window.print();
  }

  // ---- page
  const side = h('div', { class: 'map-side panel' }, cardBox, priorities ? summary : null,
    h('p', { class: 'map-under' }, summaryLine, noXYButton), listHead, listBox);
  side.addEventListener('keydown', escape);
  const refit = () => card();
  phone.addEventListener('change', refit);
  ctx.onLeave(() => phone.removeEventListener('change', refit));
  fill(holder,
    priorities ? h('div', { class: 'actions map-actions' },
      button(t('map.back'), { class: 'primary', onclick: () => { location.hash = '#/priorities'; } }),
      button(t('map.showAll'), { onclick: () => { location.hash = '#/map'; } })) : null,
    h('div', { class: 'map-bar' }, title,
      h('div', { class: 'map-search' }, field(t('map.search'), find), found, foundNote),
      filterToggle,
      h('div', { class: 'map-colour' }, h('span', { class: 'map-colourby', 'aria-hidden': 'true' }, t('map.colourBy')), modes),
      button(t('map.print'), { class: 'map-print', onclick: print })),
    filterSet,
    h('div', { class: 'map-layout' }, box, side));
  find.placeholder = t('map.search');

  // The map takes what is left of the window under the controls.
  function measure() {
    const top = box.getBoundingClientRect().top + window.scrollY;
    holder.style.setProperty('--map-top', Math.round(top) + 'px');
  }
  read();
  layerList(); showCredits();
  folds(); fillFilters(); apply(); counts(); sums(); card();
  fill(listHead, t('map.inView', { n: number(filtered.filter((p) => p.xy).length) }));
  measure();

  const size = () => {
    const w = canvas.clientWidth, hh = canvas.clientHeight;
    if (!w || !hh || paper || matchMedia('print').matches) return;
    W = w; H = hh; dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const before = home;
    home = Math.min((W - 16) / (HOME.x1 - HOME.x0), (H - 16) / (HOME.y1 - HOME.y0));
    if (keep.view) view = clamp({ ...keep.view, k: view ? view.k * (home / before) : keep.view.k });
    else view = priorities && drawList.length ? fitTo(drawList) : homeView();
    keep.view = view;
    clearSprites();
    paint(); listSoon();
    const cerd = wanted;
    wanted = '';
    if (byCerd.get(cerd)?.xy) { show(cerd, true); aimed = cerd; }
  };
  const watcher = new ResizeObserver(size);
  watcher.observe(canvas);
  // Coast and schools are on screen first; relief, roads, boundaries and names join when their files are in.
  let left = false;
  ctx.onLeave(() => { left = true; });
  const redo = () => { version++; legendWas = ''; showCredits(); draw(); legend(); };
  loadTiles().then((tiles) => { if (!left && tiles) { data.tiles = tiles; redo(); } });
  loadGeo(X, Y).then((found) => {
    if (left) return;
    geo = data.geo = found; geoWaited = true;
    waiting.hidden = true;
    names(); layerList(); redo();
  });
  addEventListener('resize', measure);
  ctx.onLeave(() => {
    watcher.disconnect(); removeEventListener('resize', measure); onPicture(() => {});
    clearTimeout(settle); cancelAnimationFrame(anim); cancelAnimationFrame(frame); clearSprites();
  });

  return {
    update() {
      read(); layerList(); fillFilters(); apply(); listed = legendWas = '';
      keepFocus(holder, () => { counts(); sums(); });
      card(); draw(); listSoon();
    },
  };
}
