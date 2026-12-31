// Names on the map: the most important is placed first, a name that does not fit is left out, none overlap.
// Places are worked out in "map pixels" (map units times the zoom), so moving the map never re-shuffles them.

const ARABIC = /[\u0600-\u06ff]/;
export const FACE = '"Segoe UI",Tahoma,"Noto Naskh Arabic",sans-serif';
const widths = new Map();
export function textWidth(g, text, font) {
  const key = font + '\n' + text;
  let w = widths.get(key);
  if (w === undefined) {
    if (widths.size > 20000) widths.clear();
    g.font = font; g.direction = ARABIC.test(text) ? 'rtl' : 'ltr';
    widths.set(key, (w = g.measureText(text).width));
  }
  return w;
}

// Boxes [x0, y0, x1, y1] in a coarse grid, so that a test looks only at neighbours.
export function boxes(cell = 64) {
  const grid = new Map();
  const each = (b, fn) => {
    for (let i = Math.floor(b[0] / cell); i <= Math.floor(b[2] / cell); i++) {
      for (let j = Math.floor(b[1] / cell); j <= Math.floor(b[3] / cell); j++) if (fn(i * 100003 + j)) return true;
    }
    return false;
  };
  return {
    add(b, own) { const item = [b, own]; each(b, (k) => { (grid.get(k) || grid.set(k, []).get(k)).push(item); }); },
    hit(b, own) {
      return each(b, (k) => grid.get(k)?.some(([q, o]) => (own === undefined || o !== own) && b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]));
    },
  };
}

// Where a name may go around its point: centred on it, or right, left, above, below.
function spots(c, w, h) {
  const d = c.gap ?? 7;
  const side = [[d + w / 2, 0], [-d - w / 2, 0], [0, -d - h / 2], [0, d + h / 2]];
  if (c.at === 'side') return side;
  return [[0, 0], [0, -h - 4], [0, h + 4], [w / 2 + 12, 0], [-w / 2 - 12, 0]];
}

// list: [{ id, x, y, lines: [{ text, font, size, colour }], at, gap, marks, force, own, dot }] in order of importance.
// marks: boxes of the school marks. memo keeps the side each name took last time, which is tried first.
export function place(g, list, marks, memo) {
  const taken = boxes(), placed = [];
  for (const c of list) {
    let w = 0, h = 0;
    for (const l of c.lines) { w = Math.max(w, textWidth(g, l.text, l.font)); h += l.size + 3; }
    const all = spots(c, w, h), last = memo.get(c.id);
    const order = last ? [last, ...all.keys()].filter((v, i, a) => v < all.length && a.indexOf(v) === i) : [...all.keys()];
    const at = (i) => {
      const x = c.x + all[i][0], y = c.y + all[i][1];
      return { c, x, y, box: [x - w / 2 - 3, y - h / 2 - 1, x + w / 2 + 3, y + h / 2 + 1], i };
    };
    let found = null;
    for (const i of order) {
      const p = at(i);
      if (!taken.hit(p.box) && !(c.marks && marks.hit(p.box, c.own))) { found = p; break; }
    }
    if (!found && c.force) for (const i of order) { const p = at(i); if (!taken.hit(p.box)) { found = p; break; } }
    if (!found) continue;
    memo.set(c.id, found.i);
    taken.add(found.box);
    if (c.dot) taken.add([c.x - 3, c.y - 3, c.x + 3, c.y + 3]);
    placed.push(found);
  }
  return placed;
}

// Draws the placed names that are in sight. (ox, oy) turns map pixels into screen pixels.
export function paintLabels(g, placed, ox, oy, W, H, avoid) {
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const shown = [];
  for (const p of placed) {
    const b = [p.box[0] + ox, p.box[1] + oy, p.box[2] + ox, p.box[3] + oy];
    if (b[2] < 0 || b[0] > W || b[3] < 0 || b[1] > H || avoid?.hit(b)) continue;
    const x = p.x + ox;
    let y = b[1] + 1;
    if (p.c.dot) {
      g.beginPath(); g.arc(p.c.x + ox, p.c.y + oy, p.c.dot, 0, 7);
      g.fillStyle = '#fff'; g.fill(); g.lineWidth = 1.4; g.strokeStyle = '#28333d'; g.stroke();
    }
    for (const l of p.c.lines) {
      const mid = y + (l.size + 3) / 2;
      g.font = l.font; g.direction = ARABIC.test(l.text) ? 'rtl' : 'ltr';
      g.lineWidth = 3.5; g.strokeStyle = 'rgba(255,255,252,.93)'; g.strokeText(l.text, x, mid);
      g.fillStyle = l.colour; g.fillText(l.text, x, mid);
      y += l.size + 3;
    }
    shown.push([b, p.c]);
  }
  g.textAlign = 'left'; g.direction = 'ltr';
  return shown;
}
