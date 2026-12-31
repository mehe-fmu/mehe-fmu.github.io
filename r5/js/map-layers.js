// The base map: relief, water, roads and boundaries. It works with what is there: without map-geo.js and
// map-terrain.js it falls back to the outlines of map-base.js and the two terrain pictures.

// Every flat list [x, y, x, y, ...] found inside v.
function flats(v, out = []) {
  if (!Array.isArray(v)) return out;
  if (typeof v[0] === 'number') { if (v.length >= 4) out.push(v); } else for (const x of v) flats(x, out);
  return out;
}
const trace = (path, pts, close) => {
  path.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length - 1; i += 2) path.lineTo(pts[i], pts[i + 1]);
  if (close) path.closePath();
};

// Lines are kept by square of the map, so that only what is in sight is drawn.
const CELL = 120;
function cells() {
  const map = new Map();
  return {
    add(pts) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < pts.length - 1; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]); }
      const key = Math.floor((x0 + x1) / 2 / CELL) + ',' + Math.floor((y0 + y1) / 2 / CELL);
      let c = map.get(key);
      if (!c) map.set(key, (c = { path: new Path2D(), box: [x0, y0, x1, y1] }));
      c.box = [Math.min(c.box[0], x0), Math.min(c.box[1], y0), Math.max(c.box[2], x1), Math.max(c.box[3], y1)];
      trace(c.path, pts);
    },
    stroke(g, v) { for (const c of map.values()) if (c.box[0] < v[2] && c.box[2] > v[0] && c.box[1] < v[3] && c.box[3] > v[1]) g.stroke(c.path); },
    get size() { return map.size; },
  };
}

// The middle of the largest ring, for the name of an area.
function middle(rings) {
  let best = null;
  for (const r of rings) {
    let a = 0, x = 0, y = 0;
    for (let i = 0, j = r.length - 2; i < r.length - 1; j = i, i += 2) {
      const f = r[j] * r[i + 1] - r[i] * r[j + 1];
      a += f; x += (r[j] + r[i]) * f; y += (r[j + 1] + r[i + 1]) * f;
    }
    if (a && (!best || Math.abs(a) > best.a)) best = { a: Math.abs(a), x: x / (3 * a), y: y / (3 * a) };
  }
  return best;
}

function areas(list) {
  const path = new Path2D(), names = [];
  for (const [ar, en, rings] of list || []) {
    const all = flats(rings);
    for (const r of all) trace(path, r, true);
    const m = middle(all);
    if (m) names.push({ name: ar || en, x: m.x, y: m.y, n: m.a });
  }
  return { path, names: names.sort((a, b) => b.n - a.n) };
}

export function readGeo(geo, X, Y) {
  const roads = [cells(), cells(), cells()], rivers = cells(), water = new Path2D();
  for (const [cls, line] of geo.roads || []) for (const pts of flats(line)) roads[Math.min(3, Math.max(1, cls)) - 1].add(pts);
  for (const pts of flats(geo.rivers)) rivers.add(pts);
  for (const pts of flats(geo.water)) trace(water, pts, true);
  const cz = areas(geo.cazas), gv = areas(geo.govs);
  return {
    places: (geo.places || []).map(([ar, en, lat, lng, rank]) => ({ ar: ar || en, en: en || '', x: X(lng), y: Y(lat), rank: rank || 5 })),
    roads, rivers, water, cazas: cz.path, cazaNames: cz.names, govs: gv.path,
    credits: [geo.credits || []].flat().map((c) => (typeof c === 'string' ? c : c?.text || c?.name || '')).filter(Boolean),
  };
}

// Which tiles exist, as "level/col_row", whatever shape the list comes in.
export function readTiles(mod) {
  const found = new Set();
  const walk = (v, level) => {
    if (typeof v === 'string') {
      const m = /(?:(\d+)\/)?(\d+)_(\d+)(?:\.webp)?$/.exec(v);
      if (m && (m[1] ?? level) !== undefined) found.add(`${m[1] ?? level}/${m[2]}_${m[3]}`);
    } else if (Array.isArray(v)) {
      if (v.length === 3 && v.every((n) => typeof n === 'number')) found.add(`${v[0]}/${v[1]}_${v[2]}`);
      else for (const x of v) walk(x, level);
    } else if (v && typeof v === 'object') for (const [key, x] of Object.entries(v)) walk(x, /^\d+$/.test(key) ? key : level);
  };
  for (const v of Object.values(mod)) walk(v);
  return found;
}

// Both are fetched when the map opens and never waited for: the map is drawn without them and again with them.
// The map data is large, so the list of tiles does not wait for it. Each gives null when the file is not there.
let geoWanted = null, tilesWanted = null;
export const loadGeo = (X, Y) => (geoWanted ||= import('./map-geo.js').then((m) => readGeo(m.default || m, X, Y)).catch(() => null));
// The set of tiles also carries the credit the terrain's licence asks for.
export const loadTiles = () => (tilesWanted ||= import('./map-terrain.js')
  .then((m) => Object.assign(readTiles(m), { credits: (m.default || m).credits || '' }))
  .then((found) => (found.size ? found : null)).catch(() => null));

// Pictures (tiles) are fetched when first needed. The listener redraws when one arrives.
const pictures = new Map();
let listener = () => {};
export let arrived = 0; // grows with every picture that came in, so a kept drawing knows it is old
export const onPicture = (fn) => { listener = fn; };
// The folder of the terrain and map pictures: named by the page (a release keeps its js one folder deeper), else above js/.
const shared = () => {
  const meta = document.querySelector('meta[name="fmu-root"]');
  return meta ? new URL(meta.content, document.baseURI) : new URL('../', import.meta.url);
};
export function picture(path, ask = true) {
  let img = pictures.get(path);
  if (!img && ask) {
    img = new Image();
    img.onload = () => { arrived++; listener(); };
    img.onerror = () => { img.bad = true; };
    img.src = new URL(path, shared()).href;
    pictures.set(path, img);
    if (pictures.size > 200) pictures.delete(pictures.keys().next().value);
  }
  return img && img.complete && img.naturalWidth ? img : null;
}

const SPAN = 2200; // map units covered by the one tile of level 0
function terrain(g, data, v, scale) {
  const { tiles, base, X, Y } = data;
  if (!tiles) {
    const soft = picture('map-terrain.webp');
    if (soft) g.drawImage(soft, 0, 0, base.W, base.H);
    const sharp = scale > 1.2 && picture('map-terrain-hi.webp');
    if (sharp) g.drawImage(sharp, X(base.hi.lo0), Y(base.hi.la1), X(base.hi.lo1) - X(base.hi.lo0), Y(base.hi.la0) - Y(base.hi.la1));
    return;
  }
  const level = Math.min(4, Math.max(0, Math.ceil(Math.log2((scale * SPAN) / 512) - 0.35))), size = SPAN / 2 ** level;
  for (let c = Math.max(0, Math.floor(v[0] / size)); c * size < v[2]; c++) {
    for (let r = Math.max(0, Math.floor(v[1] / size)); r * size < v[3]; r++) {
      const has = tiles.has(`${level}/${c}_${r}`);
      const img = has && picture(`terrain/${level}/${c}_${r}.webp`);
      if (img) { g.drawImage(img, c * size, r * size, size + 0.6 / scale, size + 0.6 / scale); continue; }
      // Until it arrives, or where it does not exist: the same ground from a coarser tile.
      for (let up = 1; up <= level; up++) {
        const d = 2 ** up, pc = Math.floor(c / d), pr = Math.floor(r / d), key = `${level - up}/${pc}_${pr}`;
        if (!tiles.has(key)) continue;
        const parent = picture(`terrain/${key}.webp`, up === level || !has);
        if (!parent) continue;
        const part = parent.naturalWidth / d;
        g.drawImage(parent, (c % d) * part, (r % d) * part, part, part, c * size, r * size, size + 0.6 / scale, size + 0.6 / scale);
        break;
      }
    }
  }
}

// cam: { W, H, dpr, k, cx, cy }. ppk: screen pixels to a kilometre. on: the ticked layers.
export function drawBase(g, cam, ppk, on, data) {
  const { W, H, dpr, k, cx, cy } = cam, { geo, paths } = data;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#c9dce9'; g.fillRect(0, 0, W, H);
  g.setTransform(k * dpr, 0, 0, k * dpr, (W / 2 - cx * k) * dpr, (H / 2 - cy * k) * dpr);
  const v = [cx - W / 2 / k, cy - H / 2 / k, cx + W / 2 / k, cy + H / 2 / k];
  const px = 1 / k; // one screen pixel in map units
  g.lineJoin = 'round'; g.lineCap = 'round';
  // Neighbouring land. The rectangles stand for what lies beyond the supplied shape.
  g.fillStyle = '#e8e9e4'; g.fill(paths.land);
  g.lineWidth = px; g.strokeStyle = '#9fb4c4'; g.stroke(paths.land);
  g.fillRect(1500, -2000, 6000, 6000); g.fillRect(948, -2000, 600, 1810); g.fillRect(500, 2150, 6000, 2000);
  // The country: from the governorates when the map data is in, else the rough outline. Stroking first and filling
  // over it leaves only the outer half of the line, so no inner borders show when the boundaries are switched off.
  const country = geo ? geo.govs : paths.leb;
  if (!geo) { g.fillStyle = '#f3f2ea'; g.fill(paths.leb); } else {
    g.strokeStyle = '#54445f'; g.lineWidth = px * 3.6; g.stroke(country);
    g.fillStyle = '#f3f2ea'; g.fill(country);
  }
  if (on.terrain) {
    g.imageSmoothingQuality = 'high';
    // Toned down, more so when very close, where the relief is only a soft background.
    g.globalAlpha = ppk > 60 ? 0.55 : 0.78;
    terrain(g, data, v, k * dpr);
    g.globalAlpha = 1;
  }
  // Everything outside the country steps back.
  const outside = new Path2D(); outside.rect(-4000, -4000, 12000, 12000); outside.addPath(country);
  g.fillStyle = on.terrain ? 'rgba(244,244,240,.42)' : 'rgba(225,227,222,.35)'; g.fill(outside, 'evenodd');

  // Water
  g.strokeStyle = '#6fa3c9'; g.fillStyle = '#c9dce9';
  if (geo) {
    g.fill(geo.water, 'evenodd'); g.lineWidth = px * 0.8; g.stroke(geo.water);
    g.lineWidth = px * (ppk > 12 ? 1.8 : 1.1); geo.rivers.stroke(g, v);
  } else {
    g.lineWidth = px * 1.4; g.stroke(paths.rivers); g.fill(paths.lakes);
  }

  // Roads by class, the smaller ones only when there is room.
  if (on.roads && geo) {
    const bold = ppk > 40 ? 1.7 : ppk > 12 ? 1.25 : ppk > 5 ? 0.9 : 0.65;
    const styles = [[2.8, '#b4623a', '#f6c56f', 0], [2.1, '#a08a55', '#fbe7a3', 4.5], [1.6, '#9a9a92', '#ffffff', 13]];
    for (const casing of [true, false]) {
      for (let i = 2; i >= 0; i--) {
        const [w, edge, core, from] = styles[i];
        if (ppk < from || (casing && ppk < 6 && i)) continue;
        g.strokeStyle = casing ? edge : core;
        g.lineWidth = px * (w * bold + (casing ? 1.4 : 0));
        geo.roads[i].stroke(g, v);
      }
    }
  }

  // Boundaries: caza, governorate, country.
  if (on.bounds && geo) {
    g.setLineDash([px * 5, px * 3]);
    g.strokeStyle = 'rgba(92,70,110,.65)'; g.lineWidth = px * (ppk > 8 ? 1.3 : 0.9); g.stroke(geo.cazas);
    g.setLineDash([]);
    g.strokeStyle = 'rgba(92,70,110,.8)'; g.lineWidth = px * 1.7; g.stroke(geo.govs);
  }
  if (!geo) {
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = px * 4; g.stroke(paths.leb);
    g.strokeStyle = '#54445f'; g.lineWidth = px * 1.6; g.stroke(paths.leb);
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// The base drawn a little larger than the view and kept, so that moving the map only shifts a picture.
export function keptBase() {
  const c = document.createElement('canvas'), g = c.getContext('2d', { alpha: false });
  let key = '', at = null;
  const M = 160;
  return (target, cam, ppk, on, data) => {
    const want = [cam.W, cam.H, cam.dpr, cam.k, arrived, on.terrain, on.roads, on.bounds, !!data.geo, !!data.tiles].join();
    if (want !== key || Math.abs((cam.cx - at.cx) * cam.k) > M || Math.abs((cam.cy - at.cy) * cam.k) > M) {
      const big = { ...cam, W: cam.W + 2 * M, H: cam.H + 2 * M };
      const w = Math.round(big.W * cam.dpr), h = Math.round(big.H * cam.dpr);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      drawBase(g, big, ppk, on, data);
      key = want; at = { cx: cam.cx, cy: cam.cy };
    }
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.drawImage(c, Math.round((-M - (cam.cx - at.cx) * cam.k) * cam.dpr), Math.round((-M - (cam.cy - at.cy) * cam.k) * cam.dpr));
    target.setTransform(cam.dpr, 0, 0, cam.dpr, 0, 0);
  };
}
