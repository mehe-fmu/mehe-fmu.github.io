// One picture of the map: base, cluster shapes, school marks, names. The same code draws the screen and the paper.
import { CATS, sprite, numberAll } from './map-draw.js';
import { keptBase } from './map-layers.js';
import { blob, UNITS_KM } from './map-clusters.js';
import { place, paintLabels, boxes, FACE } from './map-labels.js';

const INK = '#1c252e';
// Screen pixels to a kilometre from which a place of rank 1 to 5 is named.
const FROM = [0, 0, 2.6, 7, 13, 24];
const PLACE = [null, [700, 15], [600, 13.5], [600, 13], [500, 12.5], [500, 12]];
export const SCHOOL_NAMES = 100; // about 1 : 40,000 and closer

export const ppkOf = (k) => k * UNITS_KM;
const radius = (W, k, home) => Math.round(Math.min(9, (W < 500 ? 2.3 : 3) * Math.max(0.9, k / home) ** 0.3) * 2) / 2;

// Schools at the very same position fan out when zoomed in: the shift in pixels.
export function fan(p, k) {
  if (p.n < 2 || ppkOf(k) < 24) return [0, 0];
  const a = (2 * Math.PI * p.i) / p.n, r = Math.max(10, p.n * 2.6);
  return [r * Math.cos(a), r * Math.sin(a)];
}
export function screenAt(p, cam) {
  const [dx, dy] = fan(p, cam.k);
  return [(p.x - cam.cx) * cam.k + cam.W / 2 + dx, (p.y - cam.cy) * cam.k + cam.H / 2 + dy];
}

export const marginOf = (ppk) => Math.max(5, Math.min(22, 3 + ppk * 0.55));

export function painter() {
  const base = keptBase(), memo = new Map();
  let placedKey = '', placed = [];

  function candidates(S, cam, r) {
    const { k } = cam, ppk = ppkOf(k), on = S.on, list = [];
    const places = on.names ? S.data.places : [];
    const addPlaces = (rank) => {
      if (ppk < FROM[rank]) return;
      for (const p of places) {
        if (p.rank !== rank) continue;
        const [weight, size] = PLACE[rank];
        const lines = [{ text: p.ar, font: `${weight} ${size}px ${FACE}`, size, colour: rank > 3 ? '#2b343d' : INK }];
        if (rank < 3 && p.en && p.en !== p.ar && ppk < 30) lines.push({ text: p.en, font: `500 11px ${FACE}`, size: 11, colour: '#3f4b56' });
        list.push({ id: 'p' + p.ar + p.x + ',' + p.y, x: p.x * k, y: p.y * k, lines, at: 'side', dot: rank < 3 ? 3.4 : 2.4, marks: rank > 2 && ppk >= 12 });
      }
    };
    const addCluster = (c, chosen) => {
      const lines = [{ text: c.name, font: `700 ${chosen ? 14 : 13}px ${FACE}`, size: chosen ? 14 : 13, colour: c.hue }];
      if (chosen || ppk >= 11) lines.push({ text: S.clusterWords(c), font: `600 11.5px ${FACE}`, size: 11.5, colour: c.hue });
      list.push({ id: 'c' + c.name, x: c.x * k, y: c.y * k, lines, marks: true, force: true, cluster: c.name });
    };
    const chosen = S.clusters.get(S.selected) || null;
    if (chosen?.on.length) addCluster(chosen, true);
    addPlaces(1);
    if (S.ranks && !S.few && (ppk > 14 || S.drawList.length <= 60)) {
      for (let i = S.drawList.length - 1; i >= 0; i--) {
        const p = S.drawList[i], [dx, dy] = fan(p, k);
        list.push({ id: 'n' + p.cerd, x: p.x * k + dx, y: p.y * k + dy - r - 9, lines: [{ text: '#' + S.ranks.get(p.cerd).rank, font: `700 12.5px ${FACE}`, size: 12.5, colour: '#163C5E' }] });
      }
    }
    if (on.clusters && ppk >= 7) for (const c of S.clusters.values()) if (c !== chosen && c.on.length && S.shownClusters.has(c.name)) addCluster(c);
    if (on.bounds && ppk < 9) {
      const size = ppk < 5 ? 12.5 : 15;
      const city = new Set(places.filter((p) => p.rank < 3).map((p) => p.ar));
      for (const c of S.data.cazaNames) if (!city.has(c.name)) list.push({ id: 'z' + c.name, x: c.x * k, y: c.y * k, lines: [{ text: c.name, font: `600 ${size}px ${FACE}`, size, colour: '#6b4f7d' }] });
    }
    addPlaces(2); addPlaces(3); addPlaces(4);
    if (on.schools && ppk >= SCHOOL_NAMES) {
      for (let i = S.drawList.length - 1; i >= 0; i--) {
        const p = S.drawList[i], [dx, dy] = fan(p, k), name = p.s.name || '';
        if (!name) continue;
        list.push({ id: 's' + p.cerd, x: p.x * k + dx, y: p.y * k + dy, lines: [{ text: name.length > 38 ? name.slice(0, 37) + '…' : name, font: `600 12px ${FACE}`, size: 12, colour: '#163C5E' }], at: 'side', gap: r + 4, marks: true, own: p });
      }
    }
    addPlaces(5);
    return list;
  }

  return function paint(g, cam, S) {
    const { W, H, dpr, k } = cam, ppk = ppkOf(k), on = S.on;
    const ox = W / 2 - cam.cx * k, oy = H / 2 - cam.cy * k;
    base(g, cam, ppk, on, S.data);
    const r = radius(W, k, S.home);
    const chosen = S.clusters.get(S.selected) || null;
    const seen = (c, m) => c.box[2] * k + ox > -m && c.box[0] * k + ox < W + m && c.box[3] * k + oy > -m && c.box[1] * k + oy < H + m;

    const m = marginOf(ppk);
    g.lineJoin = 'round';
    if (on.clusters) {
      for (const c of S.clusters.values()) {
        if (!c.on.length || !S.shownClusters.has(c.name) || c === chosen || !seen(c, m)) continue;
        const path = blob(c, k, ox, oy, m);
        g.fillStyle = c.hue;
        g.globalAlpha = chosen ? 0.03 : ppk < 7 ? 0.07 : 0.11; g.fill(path);
        g.globalAlpha = chosen ? 0.25 : ppk < 7 ? 0.5 : 0.85;
        g.strokeStyle = c.hue; g.lineWidth = ppk < 7 ? 1 : 1.6; g.stroke(path);
      }
      g.globalAlpha = 1;
    }
    if (chosen?.on.length) {
      const path = blob(chosen, k, ox, oy, m + 2);
      g.fillStyle = chosen.hue; g.globalAlpha = 0.16; g.fill(path); g.globalAlpha = 1;
      g.strokeStyle = '#fff'; g.lineWidth = 6; g.stroke(path);
      g.strokeStyle = chosen.hue; g.lineWidth = 3; g.stroke(path);
    }

    const visible = [];
    if (on.schools) {
      const cats = new Map(CATS[S.colour].map((c) => [c[0], c]));
      for (const p of S.drawList) {
        const [x, y] = screenAt(p, cam);
        if (x < -12 || y < -12 || x > W + 12 || y > H + 12) continue;
        const id = S.catOf(p), c = cats.get(id), ring = S.group === id;
        const dim = (S.group && !ring) || (chosen && p.cluster !== chosen.name);
        const s = sprite(c[1], c[2], c[0] === 'missing' || c[0] === 'none' || c[0] === 'out' ? r - 0.5 : r, dpr, ring);
        if (dim) g.globalAlpha = 0.22;
        g.drawImage(s, x - s.css / 2, y - s.css / 2, s.css, s.css);
        if (dim) g.globalAlpha = 1;
        visible.push([p, x, y]);
      }
      // Members far from their group carry a dashed ring.
      if (on.clusters || chosen) {
        g.setLineDash([3, 2.5]);
        for (const [p, x, y] of visible) {
          if (!p.far || !(chosen ? p.cluster === chosen.name : ppk >= 14)) continue;
          g.beginPath(); g.arc(x, y, r + 5, 0, 7);
          g.lineWidth = 3.5; g.strokeStyle = '#fff'; g.stroke();
          g.lineWidth = 1.8; g.strokeStyle = S.clusters.get(p.cluster).hue; g.stroke();
        }
        g.setLineDash([]);
      }
    }

    // A small priority selection is numbered school by school; the other names keep off those numbers.
    let avoid = null;
    if (S.few && on.schools) {
      const taken = [...(S.blocked || [])], before = taken.length;
      numberAll(g, visible.map(([p, x, y]) => [S.ranks.get(p.cerd).rank, x, y]), r, W, H, taken);
      avoid = boxes();
      for (const b of taken.slice(before)) avoid.add(b);
    }

    if (S.marked?.xy) {
      const [x, y] = screenAt(S.marked, cam);
      g.beginPath(); g.arc(x, y, r + 6, 0, 7);
      g.lineWidth = 5; g.strokeStyle = '#fff'; g.stroke();
      g.lineWidth = 2.5; g.strokeStyle = '#1D4E7A'; g.stroke();
    }

    // Names are placed again only when the zoom or the content changes, never while the map is only moved.
    const key = [k.toPrecision(8), S.version, W < 500].join();
    if (key !== placedKey) {
      const marks = boxes();
      if (on.schools) for (const p of S.drawList) { const [dx, dy] = fan(p, k), x = p.x * k + dx, y = p.y * k + dy; marks.add([x - r, y - r, x + r, y + r], p); }
      placed = place(g, candidates(S, cam, r), marks, memo);
      placedKey = key;
    }
    const shown = paintLabels(g, placed, ox, oy, W, H, avoid);
    return { r, visible, names: shown };
  };
}
