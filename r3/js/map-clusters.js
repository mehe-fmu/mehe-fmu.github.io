// School clusters (the field mcluster): who belongs, who lies far from the group, and the soft shape around the rest.

// Map units: 1000 to a degree of latitude, so about 9 to a kilometre.
export const UNITS_KM = 1000 / 111;
const HUES = ['#2f64a6', '#7b3f98', '#0b7a85', '#a02c6c', '#4f6b17', '#4a4ab8'];

const median = (list) => {
  const a = [...list].sort((x, y) => x - y), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]).filter((q, i, a) => !i || q[0] !== a[i - 1][0] || q[1] !== a[i - 1][1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half([...p].reverse())];
}

// schools: [{ cluster, xy, x, y }]. Sets .far on the members that are left out of their shape.
export function buildClusters(schools) {
  const by = new Map();
  for (const p of schools) {
    p.far = false;
    if (!p.cluster) continue;
    (by.get(p.cluster) || by.set(p.cluster, []).get(p.cluster)).push(p);
  }
  const list = [...by].map(([name, members]) => {
    const on = members.filter((p) => p.xy);
    const c = { name, members, on, inside: on, far: [], hull: [], x: 0, y: 0, box: null, hue: HUES[0] };
    if (!on.length) return c;
    let mx = median(on.map((p) => p.x)), my = median(on.map((p) => p.y));
    const d = on.map((p) => Math.hypot(p.x - mx, p.y - my)), md = median(d);
    if (on.length > 2) {
      const limit = Math.max(3 * md, 5 * UNITS_KM);
      c.far = on.filter((p, i) => d[i] > limit);
      for (const p of c.far) p.far = true;
      c.inside = on.filter((p) => !p.far);
    }
    if (!c.inside.length) c.inside = on;
    c.x = c.inside.reduce((s, p) => s + p.x, 0) / c.inside.length;
    c.y = c.inside.reduce((s, p) => s + p.y, 0) / c.inside.length;
    c.hull = hull(c.inside.map((p) => [p.x, p.y]));
    const xs = c.hull.map((q) => q[0]), ys = c.hull.map((q) => q[1]);
    c.box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    return c;
  });
  // Neighbours get different colours, from few.
  const near = (a, b) => a.box && b.box && a.box[0] < b.box[2] + 25 && a.box[2] > b.box[0] - 25 && a.box[1] < b.box[3] + 25 && a.box[3] > b.box[1] - 25;
  const done = [];
  for (const c of [...list].sort((a, b) => a.x - b.x || a.y - b.y)) {
    const used = HUES.map((hue) => done.filter((o) => o.hue === hue && near(c, o)).reduce((s, o) => s + 1000 / (1 + Math.hypot(o.x - c.x, o.y - c.y)), 0));
    const least = Math.min(...used);
    const free = HUES.map((_, i) => i).filter((i) => used[i] === least);
    c.hue = HUES[free[done.length % free.length]];
    done.push(c);
  }
  return new Map(list.map((c) => [c.name, c]));
}

// The shape in screen pixels: the outline of the members, pushed out by a round margin of m pixels.
export function blob(c, k, ox, oy, m) {
  const pts = c.hull.map(([x, y]) => [x * k + ox, y * k + oy]), n = pts.length, path = new Path2D();
  if (!n) return path;
  if (n === 1) { path.arc(pts[0][0], pts[0][1], m, 0, 7); return path; }
  // The hull runs clockwise on the screen (y down), so the outward normal of an edge is (dy, -dx).
  const angle = (a, b) => Math.atan2(-(b[0] - a[0]), b[1] - a[1]);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    path.arc(p[0], p[1], m, angle(pts[(i + n - 1) % n], p), angle(p, pts[(i + 1) % n]), false);
  }
  path.closePath();
  return path;
}
