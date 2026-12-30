// Schools on a map drawn here, without any outside map service. A canvas for the drawing, a list for access.
import * as store from '../store.js';
import { h, fill, button, field, select, rail, waitText, partnerName, arabic, number, date, empty, loading, problem, toast, keepFocus } from '../ui.js';
import { t, addWords } from '../words.js';
import words from '../words/map.js';
import { CATS, sprite, swatch, clearSprites, labeller, picture, gestures, numberAll, onPrint } from '../map-draw.js';

addWords(words);

export const needs = ['facts', 'partners'];
export const later = ['records', 'cdr', 'settings']; // only the priority selection reads these
export const css = ['map'];

const SEVERITY = { Destroyed: 5, Severe: 4, Moderate: 3, Minor: 2, None: 1, '': 0 };
const OWN = ['Owned', 'Rented', 'Gifted'];
const PAGE = 30, MOST = 300;
const FEW = 30; // a selection this small prints on one page, every school numbered
const NONE = '\u0000none'; // the partner filter value for schools without a partner

// Kept while the person is on other pages, so coming back shows the same place. No school data here.
const keep = { colour: 'damage', gov: '', caza: '', damage: '', partner: '', view: null, group: '', terrain: false };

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
  if (priorities) { keep.colour = 'sel'; keep.view = null; keep.group = ''; keep.gov = keep.caza = keep.damage = keep.partner = ''; }
  else if (keep.fromPriorities) { keep.colour = 'damage'; keep.view = null; keep.group = ''; }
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
    if (!gone) handle = build(holder, ctx, base, priorities, scoring);
  };
  begin();
  return { update: () => handle?.update() };
}

function build(holder, ctx, base, priorities, scoring) {
  const X = (lng) => (lng - base.LO0) * base.K * base.S, Y = (lat) => (base.LA1 - lat) * base.S;
  const paths = { land: new Path2D(base.land), leb: new Path2D(base.leb), lakes: new Path2D(base.lakes), rivers: new Path2D(base.rivers.join('')) };
  const HOME = { x0: X(35.05), x1: X(36.65), y0: Y(34.71), y1: Y(33.03) };
  const towns = base.towns.map(([name, lat, lng, level]) => ({ name, x: X(lng), y: Y(lat), level }));

  let all = [], byCerd = new Map(), filtered = [], drawList = [], cazaNames = [];
  let selection = null, selBy = new Map();
  let picked = null; // { cerd } a card, or { here: [cerd], x, y } schools at one spot
  let noXY = false, shown = PAGE, marked = '';
  let W = 0, H = 0, dpr = 1, home = 1, view = null, frame = 0, settle = 0, anim = 0;

  // ---- data
  function read() {
    const perSchool = new Map();
    for (const r of store.assignments()) (perSchool.get(r.cerd) || perSchool.set(r.cerd, []).get(r.cerd)).push(r.a);
    const stacks = new Map(), cazas = new Map();
    all = [...store.schoolsById().values()].map((s) => {
      const lat = Number(store.str(s.lat)), lng = Number(store.str(s.lng));
      const xy = lat > 32.9 && lat < 34.8 && lng > 35 && lng < 36.75;
      const list = perSchool.get(s.cerd) || [];
      const sides = list.map((a) => store.progress(a)).filter((p) => p.waiting).map((p) => p.side);
      const own = store.str(s.own);
      const p = {
        cerd: s.cerd, s, list, xy, x: xy ? X(lng) : 0, y: xy ? Y(lat) : 0, i: 0, n: 1,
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
    cazaNames = [...cazas.values()].map((c) => ({ name: c.name, x: c.x / c.n, y: c.y / c.n, n: c.n })).sort((a, b) => b.n - a.n);
    byCerd = new Map(all.map((p) => [p.cerd, p]));
    select_();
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
      && (!keep.damage || p.damage === keep.damage)
      && (!keep.partner || (keep.partner === NONE ? !p.list.length : p.list.some((a) => partnerName(a) === keep.partner))));
    // Last drawn is on top: the worst damage, the selection, and the outlined group.
    const layer = (p) => {
      const c = catOf(p);
      const base_ = keep.colour === 'damage' ? SEVERITY[p.damage === 'missing' ? '' : p.damage] : CATS[keep.colour].length - CATS[keep.colour].findIndex((x) => x[0] === c);
      return base_ + (c === keep.group ? 100 : 0);
    };
    drawList = filtered.filter((p) => p.xy).map((p) => [layer(p), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  }

  // ---- controls
  const find = h('input', { type: 'search', autocomplete: 'off', dir: 'auto' });
  const found = h('ul', { class: 'map-found', hidden: true });
  const foundNote = h('p', { class: 'quiet small', role: 'status' });
  const matches = () => {
    const q = store.fold(find.value).trim();
    if (!q) return [];
    const list = all.filter((p) => p.find.includes(q) && (!priorities || selBy.has(p.cerd)));
    return list.sort((a, b) => (b.cerd === q) - (a.cerd === q) || store.compare(a.s.name, b.s.name));
  };
  function suggest() {
    const list = matches();
    found.hidden = !list.length;
    fill(found, list.slice(0, 8).map((p) => h('li', null, h('button', { type: 'button', onclick: () => go(p) },
      arabic(p.s.name, 'b'), h('small', null, t('map.cerd', { cerd: p.cerd }))))));
    fill(foundNote, !find.value.trim() ? '' : !list.length ? t('map.searchNone') : list.length > 8 ? t('map.searchMore', { n: number(list.length) }) : '');
  }
  const go = (p) => { find.value = ''; suggest(); show(p.cerd, true); };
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

  const govSel = h('select'), cazaSel = h('select'), damageSel = h('select'), partnerSel = h('select');
  function options(control, values, value) {
    if (value && !values.some((v) => v[0] === value)) values.push([value, value]);
    fill(control, [['', t('map.all')], ...values].map(([v, label]) => h('option', { value: v }, label)));
    control.value = value;
  }
  function fillFilters() {
    const names = (list) => [...new Set(list.filter(Boolean))].sort(store.compare).map((v) => [v, v]);
    options(govSel, names(all.map((p) => p.s.gov)), keep.gov);
    options(cazaSel, names(all.filter((p) => !keep.gov || p.s.gov === keep.gov).map((p) => p.s.caza)), keep.caza);
    options(damageSel, CATS.damage.map(([id]) => [id, t('map.cats.' + id)]), keep.damage);
    options(partnerSel, [[NONE, t('map.notAssigned')], ...names(store.assignments().map((r) => partnerName(r.a)))], keep.partner);
  }
  const changed = (area) => () => {
    keep.gov = govSel.value; keep.caza = cazaSel.value; keep.damage = damageSel.value; keep.partner = partnerSel.value;
    if (area === 'gov') keep.caza = '';
    picked = null; shown = PAGE;
    fillFilters(); apply(); counts(); card();
    if (area) { const list = drawList.length && (keep.gov || keep.caza) ? drawList : null; fly(list ? fitTo(list) : homeView()); }
    draw(); listSoon();
  };
  govSel.addEventListener('change', changed('gov'));
  cazaSel.addEventListener('change', changed('caza'));
  damageSel.addEventListener('change', changed());
  partnerSel.addEventListener('change', changed());
  const clear = button(t('map.clear'), { onclick: () => { keep.gov = keep.caza = keep.damage = keep.partner = ''; fillFilters(); changed('gov')(); find.focus(); } });
  const filterSet = h('div', { class: 'filter-set map-filters', id: 'map-filters' },
    field(t('map.gov'), govSel), field(t('map.caza'), cazaSel), field(t('map.damageFilter'), damageSel), field(t('map.partner'), partnerSel), clear);
  const filterToggle = button(t('map.filters'), {
    class: 'filter-toggle', 'aria-expanded': 'false', 'aria-controls': 'map-filters',
    onclick: () => filterToggle.setAttribute('aria-expanded', String(filterSet.classList.toggle('open'))),
  });

  const modes = h('div', { class: 'seg', role: 'group', 'aria-label': t('map.colourBy') });
  const legendBox = h('div', { class: 'map-legend' });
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
    const per = new Map();
    for (const p of on) per.set(catOf(p), (per.get(catOf(p)) || 0) + 1);
    fill(legendBox,
      h('ul', { 'aria-label': t('map.legend') }, CATS[keep.colour].filter(([id]) => !(priorities && id === 'out')).map(([id, shape, c]) => h('li', null,
        h('button', { type: 'button', class: 'map-key', 'data-focus': 'key-' + id, 'aria-pressed': String(keep.group === id), onclick: () => { keep.group = keep.group === id ? '' : id; apply(); keepFocus(holder, counts); draw(); } },
          swatch(shape, c), h('span', null, t('map.cats.' + id)), h('b', null, number(per.get(id) || 0)))))),
      h('p', { class: 'quiet small' }, t('map.legendNote'), keep.colour === 'step' ? ' ' + t('map.stepNote') : null));
    fill(summaryLine, t('map.onMap', { n: number(on.length), total: number(filtered.length) }), ' ', missing ? t('map.noXY', { n: missing }) : null);
    if (!missing) noXY = false;
    noXYButton.hidden = !missing;
    fill(noXYButton, noXY ? t('map.noXYHide') : t('map.noXYShow', { n: number(missing) }));
  }

  // ---- the canvas
  const canvas = h('canvas', { class: 'map-canvas', tabindex: '0', role: 'application', 'aria-label': t('map.canvas') });
  const g = canvas.getContext('2d', { alpha: false });
  const scaleBar = h('i'), scaleWord = h('span');
  const approx = h('p', { class: 'map-approx', hidden: true }, t('map.approx'));
  const terrainBox = h('input', { type: 'checkbox', checked: keep.terrain, onchange: () => { keep.terrain = terrainBox.checked; draw(); } });
  const noTerrain = () => { keep.terrain = terrainBox.checked = false; toast(t('map.terrainError'), true); draw(); };
  const box = h('div', { class: 'map-box' }, canvas,
    h('div', { class: 'map-zoom' },
      button('+', { 'aria-label': t('map.zoomIn'), title: t('map.zoomIn'), onclick: () => step(1.6) }),
      button('−', { 'aria-label': t('map.zoomOut'), title: t('map.zoomOut'), onclick: () => step(1 / 1.6) }),
      button('⌂', { 'aria-label': t('map.reset'), title: t('map.reset'), onclick: () => fly(homeView()) })),
    h('div', { class: 'map-scale', 'aria-hidden': 'true' }, scaleBar, scaleWord), approx);

  const homeView = () => ({ cx: (HOME.x0 + HOME.x1) / 2, cy: (HOME.y0 + HOME.y1) / 2, k: home });
  const clamp = (v) => {
    v.k = Math.min(home * 90, Math.max(home * 0.7, v.k));
    v.cx = Math.min(HOME.x1 + 100, Math.max(HOME.x0 - 100, v.cx));
    v.cy = Math.min(HOME.y1 + 100, Math.max(HOME.y0 - 100, v.cy));
    return v;
  };
  function fitTo(points) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of points) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    return clamp({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, k: Math.min((W - 80) / Math.max(x1 - x0, 1), (H - 80) / Math.max(y1 - y0, 1), home * 14) });
  }
  const moved = () => { keep.view = view; draw(); listSoon(); };
  // Zoom by f keeping the point under (sx, sy) where it is.
  function zoom(f, sx = W / 2, sy = H / 2) {
    cancelAnimationFrame(anim);
    const k = Math.min(home * 90, Math.max(home * 0.7, view.k * f));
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

  // Where a school is on the screen. Schools at the very same position fan out when zoomed in.
  function at(p) {
    let x = (p.x - view.cx) * view.k + W / 2, y = (p.y - view.cy) * view.k + H / 2;
    if (p.n > 1 && view.k > home * 6) {
      const a = (2 * Math.PI * p.i) / p.n, r = Math.max(10, p.n * 2.6);
      x += r * Math.cos(a); y += r * Math.sin(a);
    }
    return [x, y];
  }
  const radius = () => Math.round(Math.min(7.5, (W < 500 ? 2.6 : 3.4) * Math.max(0.9, view.k / home) ** 0.3) * 2) / 2;

  const few = () => priorities && selection.items.length <= FEW;
  function draw() { frame ||= requestAnimationFrame(paint); }
  function paint() {
    frame = 0;
    if (!W || !view) return;
    const k = view.k, z = k / home;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#dbe6ee'; g.fillRect(0, 0, W, H);
    g.setTransform(k * dpr, 0, 0, k * dpr, (W / 2 - view.cx * k) * dpr, (H / 2 - view.cy * k) * dpr);
    g.lineJoin = 'round';
    g.fillStyle = '#e9ecee'; g.fill(paths.land);
    g.lineWidth = 1 / k; g.strokeStyle = '#98a6b3'; g.stroke(paths.land);
    g.fillRect(1500, -2000, 6000, 6000); g.fillRect(948, -2000, 600, 1810); g.fillRect(500, 2150, 6000, 2000); // inland beyond the supplied shape, not sea
    g.fillStyle = '#fff'; g.fill(paths.leb);
    if (keep.terrain) {
      const soft = picture('map-terrain.webp', draw, noTerrain);
      if (soft) g.drawImage(soft, 0, 0, base.W, base.H);
      const sharp = z >= 1.7 && picture('map-terrain-hi.webp', draw, noTerrain);
      if (sharp) g.drawImage(sharp, X(base.hi.lo0), Y(base.hi.la1), X(base.hi.lo1) - X(base.hi.lo0), Y(base.hi.la0) - Y(base.hi.la1));
    }
    g.strokeStyle = '#8fb4d1'; g.lineWidth = 1.4 / k; g.stroke(paths.rivers);
    g.fillStyle = '#dbe6ee'; g.fill(paths.lakes);
    g.strokeStyle = '#4A5763'; g.lineWidth = 1.5 / k; g.stroke(paths.leb);

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = radius(), cats = new Map(CATS[keep.colour].map((c) => [c[0], c]));
    const visible = [];
    for (const p of drawList) {
      const [x, y] = at(p);
      if (x < -12 || y < -12 || x > W + 12 || y > H + 12) continue;
      const id = catOf(p), c = cats.get(id), ring = keep.group === id;
      const dim = keep.group && !ring;
      const s = sprite(c[1], c[2], c[0] === 'missing' || c[0] === 'none' || c[0] === 'out' ? r - 0.5 : r, dpr, ring);
      if (dim) g.globalAlpha = 0.3;
      g.drawImage(s, x - s.css / 2, y - s.css / 2, s.css, s.css);
      if (dim) g.globalAlpha = 1;
      visible.push([p, x, y]);
    }

    // Words over the map never overlap each other: the first come keeps its place.
    approx.hidden = z < 3;
    const taken = [[W - 56, 0, W, 160], [0, H - 34, 140, H], ...(approx.hidden ? [] : [[W - 180, H - 34, W, H]])];
    const write = labeller(g, W, H, taken, visible, r);
    if (few()) numberAll(g, visible.map(([p, x, y]) => [selBy.get(p.cerd).rank, x, y]), r, W, H, taken);
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.lineJoin = 'round';
    for (const town of towns) {
      if (town.level > 1 && z < 1.4) continue;
      const x = (town.x - view.cx) * k + W / 2, y = (town.y - view.cy) * k + H / 2;
      if (x < 0 || y < 0 || x > W || y > H) continue;
      if (write(town.name, x, y, `600 ${town.level > 1 ? 13 : 14}px "Segoe UI",Tahoma,sans-serif`, '#17212B', false, 7)) {
        g.fillStyle = '#17212B'; g.fillRect(x - 2.5, y - 2.5, 5, 5);
      }
    }
    if (z > 2.2 && z < 14) {
      for (const c of cazaNames) write(c.name, (c.x - view.cx) * k + W / 2, (c.y - view.cy) * k + H / 2, '600 14px "Segoe UI",Tahoma,sans-serif', '#4A5763', true, 0, null);
    }
    if (priorities && !few() && (z > 3 || visible.length <= 60)) {
      for (let i = visible.length - 1, n = 0; i >= 0 && n < 120; i--, n++) {
        const [p, x, y] = visible[i];
        write('#' + selBy.get(p.cerd).rank, x, y - r - 9, '600 13px "Segoe UI",sans-serif', '#163C5E', true);
      }
    }
    if (z > 12) {
      for (let i = visible.length - 1, n = 0; i >= 0 && n < 40; i--, n++) {
        const [p, x, y] = visible[i];
        write(p.s.name.length > 40 ? p.s.name.slice(0, 39) + '…' : p.s.name, x, y, '13px "Segoe UI",Tahoma,sans-serif', '#17212B', false, r + 5, p);
      }
    }
    const chosen = marked && byCerd.get(marked);
    if (chosen?.xy) {
      const [x, y] = at(chosen);
      g.beginPath(); g.arc(x, y, r + 6, 0, 7);
      g.lineWidth = 5; g.strokeStyle = '#fff'; g.stroke();
      g.lineWidth = 2.5; g.strokeStyle = '#1D4E7A'; g.stroke();
    }

    const km = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100].find((n) => (n / 111) * base.S * k >= 60) || 100;
    const width = Math.round((km / 111) * base.S * k) + 'px', label = t('map.scale', { n: km });
    if (scaleBar.style.width !== width) scaleBar.style.width = width;
    if (scaleWord.textContent !== label) scaleWord.textContent = label;
  }

  gestures(canvas, { pan, zoom, tap: (at_, reach) => hit(at_, reach), stop: () => cancelAnimationFrame(anim), reset: () => fly(homeView()) });

  // Every school under the pointer: one opens its card, several are listed.
  function hit([sx, sy], reach) {
    const near = [];
    for (const p of drawList) {
      const [x, y] = at(p), d = Math.hypot(x - sx, y - sy);
      if (d <= reach) near.push([d, p]);
    }
    if (!near.length) { if (picked) close(); return; }
    near.sort((a, b) => a[0] - b[0]);
    if (near.length === 1) show(near[0][1].cerd, false, true);
    else {
      picked = { here: near.map((x) => x[1].cerd), x: sx, y: sy }; marked = '';
      card(true); draw();
    }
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
      if (!filtered.includes(p)) { keep.gov = keep.caza = keep.damage = keep.partner = ''; fillFilters(); apply(); counts(); }
      fly(clamp({ cx: p.x, cy: p.y, k: Math.max(view.k, home * (p.n > 1 ? 9 : 7)) }));
    }
    card(focus); draw();
  }
  function close() {
    picked = null; marked = ''; card(); draw();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    else canvas.focus({ preventScroll: true });
  }
  cardBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
  const damageWord = (p) => t('map.damageIs', { word: t('map.cats.' + p.damage) });
  function card(focus) {
    cardBox.hidden = !picked;
    if (!picked) { fill(cardBox); return; }
    const x = button('×', { class: 'plain map-close', 'data-focus': 'card-close', 'aria-label': t('map.close'), title: t('map.close'), onclick: close });
    let head;
    keepFocus(cardBox, () => {
      if (picked.here) {
        const list_ = picked.here.map((c) => byCerd.get(c)).filter(Boolean);
        head = h('h2', { tabindex: '-1' }, t('map.here', { n: list_.length }));
        fill(cardBox, h('div', { class: 'map-cardhead' }, head, x),
          button(t('map.zoomHere'), { 'data-focus': 'zoom-here', onclick: () => {
            const mx = view.cx + (picked.x - W / 2) / view.k, my = view.cy + (picked.y - H / 2) / view.k;
            fly(clamp({ cx: mx, cy: my, k: view.k * 3 }));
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
      fill(cardBox, h('div', { class: 'map-cardhead' }, head, x),
        h('p', { class: 'quiet' }, t('map.cerd', { cerd: p.cerd }), p.s.caza ? [', ', arabic(p.s.caza)] : null, item ? ', ' + t('map.rank', { n: item.rank }) : null),
        h('p', null, damageWord(p)),
        p.xy ? null : h('p', { class: 'warn small' }, t('map.noCoords')),
        p.list.length ? p.list.map((a) => {
          const where = store.progress(a);
          return h('div', { class: 'map-assign' }, h('p', null, h('b', { dir: 'auto' }, partnerName(a)), ' ', waitText(a, where)), rail(a, where));
        }) : h('p', { class: 'quiet' }, t('map.noAssignment')),
        h('p', null, h('a', { class: 'map-open', href: '#/school/' + encodeURIComponent(p.cerd), 'data-focus': 'card-open' }, t('map.open'))));
    });
    if (focus && head) {
      head.focus({ preventScroll: true });
      cardBox.scrollIntoView({ block: 'nearest' });
    }
  }

  // ---- the list of schools in view
  const listHead = h('h2', { class: 'map-listhead', role: 'status' });
  const listBox = h('div');
  let listed = '', printing = false; // what the list shows now; a small selection being printed
  function row(p, prefix = '') {
    const item = priorities ? selBy.get(p.cerd) : null;
    const c = CATS[keep.colour].find((x) => x[0] === catOf(p));
    return h('li', null, h('button', { type: 'button', 'data-focus': prefix + p.cerd, onclick: () => show(p.cerd, true) },
      swatch(c[1], c[2]),
      h('span', null, item ? h('span', { class: 'map-rank' }, t('map.rank', { n: item.rank })) : null, arabic(p.s.name || t('common.unknown'), 'b'),
        h('small', null, t('map.cerd', { cerd: p.cerd }), p.s.caza ? [', ', arabic(p.s.caza)] : null, h('span', { class: 'map-dmg' }, '. ', damageWord(p),
          keep.colour !== 'damage' ? '. ' + t('map.cats.' + catOf(p)) : null)))));
  }
  function list() {
    if (!view || !W) return;
    const inside = printing ? [...filtered] : noXY ? filtered.filter((p) => !p.xy) : filtered.filter((p) => {
      if (!p.xy) return false;
      const [x, y] = at(p);
      return x >= 0 && y >= 0 && x <= W && y <= H;
    });
    inside.sort(priorities ? (a, b) => selBy.get(a.cerd).rank - selBy.get(b.cerd).rank
      : (a, b) => SEVERITY[b.damage === 'missing' ? '' : b.damage] - SEVERITY[a.damage === 'missing' ? '' : a.damage] || store.compare(a.cerd, b.cerd));
    const end = Math.min(shown, inside.length, MOST);
    // A small move often leaves the same rows: then nothing is rebuilt.
    const same = [keep.colour, noXY, inside.length, ...inside.slice(0, end).map((p) => p.cerd)].join();
    if (same === listed) return;
    listed = same;
    fill(listHead, noXY ? t('map.noXYHead', { n: number(inside.length) }) : t('map.inView', { n: number(inside.length) }));
    keepFocus(listBox, () => fill(listBox,
      inside.length ? h('ul', { class: 'map-list' }, inside.slice(0, end).map((p) => row(p))) : empty(t('map.noneInView')),
      end < inside.length ? h('p', { class: 'listfoot' },
        h('span', { class: 'quiet' }, t('map.showing', { shown: number(end), total: number(inside.length) })),
        end < MOST ? button(t('map.more'), { 'data-focus': 'more', onclick: () => { shown += PAGE; list(); listBox.querySelectorAll('.map-list button')[end]?.focus(); } })
          : h('span', { class: 'quiet' }, t('map.narrow'))) : null));
  }
  // The list follows once the map has stopped, so that moving stays smooth.
  function listSoon() { clearTimeout(settle); settle = setTimeout(() => { if (!printing) { shown = PAGE; list(); } }, 220); }

  // ---- the priority selection: summary by area
  const summary = h('div');
  const openGov = new Set();
  function sums() {
    if (!priorities) return;
    holder.classList.toggle('map-few', few());
    const items = selection.items.map((i) => ({ ...i, p: byCerd.get(String(i.cerd)) })).filter((i) => i.p);
    const without = items.filter((i) => !i.p.xy).length;
    const group = (list_, key) => {
      const m = new Map();
      for (const i of list_) {
        const k = i.p.s[key] || '';
        const row_ = m.get(k) || m.set(k, { k, items: [], sum: 0, known: 0 }).get(k);
        row_.items.push(i);
        if (money(i.cost)) { row_.sum += Number(i.cost); row_.known++; }
      }
      return [...m.values()].sort((a, b) => b.items.length - a.items.length || store.compare(a.k, b.k));
    };
    const tr = (r, name, cls) => h('tr', { class: cls },
      h('th', { scope: 'row' }, name),
      h('td', null, number(r.items.length)),
      h('td', null, r.known ? '$' + number(Math.round(r.sum)) : t('map.noEstimate'),
        r.known && r.known < r.items.length ? h('small', { class: 'quiet' }, t('map.costMissing', { n: r.items.length - r.known })) : null));
    const fit = (r) => h('button', { type: 'button', class: 'map-area', 'data-focus': 'fit-' + r.items[0].cerd, onclick: () => {
      const on = r.items.map((i) => i.p).filter((p) => p.xy);
      if (on.length) { fly(fitTo(on)); box.scrollIntoView({ block: 'nearest' }); }
    } }, arabic(r.k || t('map.noGov')));
    const rows = group(items, 'gov').flatMap((r) => {
      const open = openGov.has(r.k);
      const toggle = h('button', { type: 'button', class: 'map-fold', 'data-focus': 'fold-' + r.items[0].cerd, 'aria-expanded': String(open), 'aria-label': t('map.cazasOf', { gov: r.k || t('map.noGov') }),
        onclick: () => { open ? openGov.delete(r.k) : openGov.add(r.k); keepFocus(summary, sums); } }, h('span', { class: 'chevron', 'aria-hidden': 'true' }));
      return [tr(r, [toggle, fit(r)]), ...(open ? group(r.items, 'caza').map((c) => tr(c, fit(c), 'map-caza')) : [])];
    });
    fill(summary,
      h('p', null, selection.label ? [h('b', { dir: 'auto' }, selection.label), '. '] : null, h('span', { class: 'map-selcount' }, t('map.selected', { n: selection.items.length })), without ? ' ' + t('map.selNoXY', { n: without }) : null),
      items.length ? [h('h2', null, t('map.summary')), h('table', { class: 'map-sum' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, t('map.area')), h('th', { scope: 'col' }, t('map.schools')), h('th', { scope: 'col' }, t('map.cost')))),
        h('tbody', null, rows))] : empty(selection.failed ? t('map.selError') : t('map.selEmpty')));
  }

  // ---- page
  const printed = h('p', { class: 'map-printed' });
  fill(holder, printed,
    priorities ? h('div', { class: 'actions map-actions' },
      button(t('map.back'), { class: 'primary', onclick: () => { location.hash = '#/priorities'; } }),
      button(t('map.showAll'), { onclick: () => { location.hash = '#/map'; } })) : null,
    h('div', { class: 'map-tools' },
      h('div', { class: 'map-search' }, field(t('map.search'), find), found, foundNote),
      filterToggle, filterSet),
    h('div', { class: 'map-colour' }, h('span', { class: 'map-colourby', 'aria-hidden': 'true' }, t('map.colourBy')), modes, h('label', { class: 'check map-terrain' }, terrainBox, h('span', null, t('map.terrain'))), button(t('map.print'), { class: 'plain map-print', onclick: () => window.print() })),
    legendBox,
    h('p', { class: 'map-under' }, summaryLine, noXYButton),
    h('div', { class: 'map-layout' }, box, cardBox, h('div', { class: 'map-side' }, priorities ? summary : null, listHead, listBox)));

  read();
  fillFilters(); apply(); counts(); sums();
  fill(listHead, t('map.inView', { n: number(filtered.filter((p) => p.xy).length) }));

  const size = () => {
    const w = canvas.clientWidth, hh = canvas.clientHeight;
    if (!w || !hh || onScreen || matchMedia('print').matches) return;
    W = w; H = hh; dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const before = home;
    home = Math.min((W - 16) / (HOME.x1 - HOME.x0), (H - 16) / (HOME.y1 - HOME.y0));
    if (keep.view) view = clamp({ ...keep.view, k: view ? view.k * (home / before) : keep.view.k });
    else view = priorities && drawList.length ? fitTo(drawList) : homeView();
    clearSprites();
    paint(); listSoon();
  };
  // Paper gets its own picture: a small selection is fitted whole onto a fixed size, with the full list under it.
  let onScreen = null;
  const canvasSize = () => { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); clearSprites(); };
  onPrint(ctx, () => {
    fill(printed, t('map.printed', { date: date(store.today()) }));
    if (!few() || !W || onScreen) return;
    onScreen = { W, H, dpr, home, view };
    W = 700; H = drawList.length > 15 ? 440 : 500; dpr = 2; home = Math.min((W - 16) / (HOME.x1 - HOME.x0), (H - 16) / (HOME.y1 - HOME.y0));
    view = drawList.length ? fitTo(drawList) : homeView();
    canvasSize(); paint();
    printing = true; shown = FEW; listed = ''; list();
  }, () => {
    if (!onScreen) return;
    ({ W, H, dpr, home, view } = onScreen); onScreen = null;
    canvasSize(); paint();
    printing = false; shown = PAGE; listed = ''; list();
  });
  const watcher = new ResizeObserver(size);
  watcher.observe(canvas);
  ctx.onLeave(() => { watcher.disconnect(); clearTimeout(settle); cancelAnimationFrame(anim); cancelAnimationFrame(frame); clearSprites(); });

  return {
    update() {
      read(); fillFilters(); apply(); listed = '';
      keepFocus(holder, () => { counts(); sums(); });
      card(); draw(); listSoon();
    },
  };
}
