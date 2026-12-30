// Drawing helpers of the map page: the marks, the room a label needs, and the optional terrain pictures.
import { h } from './ui.js';

const UNKNOWN = '#fff';
// Each group has its own colour and, except damage (a light to dark scale), its own shape.
export const CATS = {
  damage: [['Destroyed', 'circle', '#7a2c11'], ['Severe', 'circle', '#b8572b'], ['Moderate', 'circle', '#db8b55'], ['Minor', 'circle', '#ebbd92'], ['None', 'square', '#2f9a57'], ['missing', 'circle', UNKNOWN]],
  own: [['Owned', 'circle', '#1D4E7A'], ['Rented', 'square', '#b8572b'], ['Gifted', 'triangle', '#1E6B45'], ['Other', 'diamond', '#7A4D8C'], ['unknown', 'circle', UNKNOWN]],
  step: [['mehe', 'square', '#8A5300'], ['partners', 'triangle', '#1D4E7A'], ['idle', 'diamond', '#1E6B45'], ['none', 'circle', UNKNOWN]],
  sel: [['in', 'diamond', '#1D4E7A'], ['out', 'circle', UNKNOWN]],
};

// One mark, drawn once per kind and size.
const sprites = new Map();
export const clearSprites = () => sprites.clear();
export function sprite(shape, colour, r, dpr, ring) {
  const key = [shape, colour, r, dpr, ring].join();
  let c = sprites.get(key);
  if (c) return c;
  const size = Math.ceil((r + 5) * 2);
  c = document.createElement('canvas');
  c.width = c.height = Math.ceil(size * dpr);
  c.css = size;
  const g = c.getContext('2d');
  g.scale(c.width / size, c.width / size);
  g.translate(size / 2, size / 2);
  const path = (s) => {
    g.beginPath();
    if (shape === 'square') g.rect(-s * 0.9, -s * 0.9, s * 1.8, s * 1.8);
    else if (shape === 'triangle') { g.moveTo(0, -s * 1.25); g.lineTo(s * 1.15, s * 0.85); g.lineTo(-s * 1.15, s * 0.85); g.closePath(); }
    else if (shape === 'diamond') { g.moveTo(0, -s * 1.3); g.lineTo(s * 1.3, 0); g.lineTo(0, s * 1.3); g.lineTo(-s * 1.3, 0); g.closePath(); }
    else g.arc(0, 0, s, 0, 7);
  };
  if (ring) { // the outlined group: a white gap, then a dark ring
    g.beginPath(); g.arc(0, 0, r + 3, 0, 7);
    g.fillStyle = '#fff'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#17212B'; g.stroke();
  }
  path(r);
  g.fillStyle = colour; g.fill();
  g.lineWidth = colour === UNKNOWN ? 1.5 : 1;
  g.strokeStyle = colour === UNKNOWN ? '#66727e' : '#17212B';
  g.stroke();
  sprites.set(key, c);
  return c;
}
export const swatch = (shape, colour) => {
  const s = sprite(shape, colour, 6, 2);
  const c = h('canvas', { class: 'map-swatch', width: s.width, height: s.height, 'aria-hidden': 'true' });
  c.getContext('2d').drawImage(s, 0, 0);
  return c;
};

// Words over the map never overlap each other: the first come keeps its place. marks: [school, x, y], r their size.
// With own given, the label also keeps off every other school's mark: it moves, or is left out.
const hides = (box, marks, r, own) => marks.some(([p, x, y]) => p !== own && x + r > box[0] && x - r < box[2] && y + r > box[1] && y - r < box[3]);
export function labeller(g, W, H, taken, visible, r) {
  return (text, x, y, font, colour_, centre, dx = 0, own = undefined) => {
    g.font = font;
    const w = g.measureText(text).width, x0 = centre ? x - w / 2 : x + dx;
    const moves = own === undefined ? [[0, 0]] : centre ? [[0, 0], [0, -20], [0, 20], [0, -38], [0, 38], [w / 2 + 14, 0], [-w / 2 - 14, 0]] : [[0, 0], [-w - 2 * dx, 0]];
    for (const [mx, my] of moves) {
      const left = x0 + mx, top = y + my;
      const b = [left - 3, top - 9, left + w + 3, top + 9];
      if (b[0] < 0 || b[2] > W || b[1] < 0 || b[3] > H || taken.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])
        || (own !== undefined && hides(b, visible, r, own))) continue;
      taken.push(b);
      g.lineWidth = 3.5; g.strokeStyle = 'rgba(255,255,255,.92)'; g.strokeText(text, left, top);
      g.fillStyle = colour_; g.fillText(text, left, top);
      return true;
    }
    return false;
  };
}

// Terrain pictures are fetched only once the switch is on. Returns the picture when it is ready to draw.
const pictures = new Map();
export function picture(name, ready, failed) {
  let img = pictures.get(name);
  if (!img) {
    img = new Image();
    img.onload = ready;
    img.onerror = () => { pictures.delete(name); failed(); };
    img.src = new URL(`../${name}`, import.meta.url).href;
    pictures.set(name, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}

// Every school of a small selection gets its number: beside its mark, or further out with a line back to it.
export function numberAll(g, marks, r, W, H, taken) {
  g.font = '600 13px "Segoe UI",Tahoma,sans-serif';
  g.textBaseline = 'middle'; g.textAlign = 'center';
  const free = (b) => b[0] >= 0 && b[2] <= W && b[1] >= 0 && b[3] <= H && !taken.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);
  const spots = [];
  for (const [rank, x, y] of [...marks].sort((a, b) => a[0] - b[0])) {
    const text = `#${rank}`, w = g.measureText(text).width / 2 + 2;
    let spot = null;
    for (let d = r + 10; !spot && d < 240; d += 9) {
      for (let a = 0; !spot && a < 16; a++) {
        const angle = -Math.PI / 2 + (a * Math.PI) / 8, lx = x + d * Math.cos(angle) * 1.3, ly = y + d * Math.sin(angle);
        const b = [lx - w, ly - 8, lx + w, ly + 8];
        if (free(b) && !marks.some(([, mx, my]) => mx + r > b[0] && mx - r < b[2] && my + r > b[1] && my - r < b[3])) spot = [text, x, y, lx, ly, b, d];
      }
    }
    spot ||= [text, x, y, x, y - r - 9, [x - w, y - r - 17, x + w, y - r - 1], 0];
    taken.push(spot[5]);
    spots.push(spot);
  }
  g.lineWidth = 1; g.strokeStyle = '#4A5763';
  for (const [, x, y, lx, ly, , d] of spots) {
    if (d <= r + 10) continue;
    g.beginPath(); g.moveTo(x, y); g.lineTo(lx, ly); g.stroke();
  }
  for (const [text, , , lx, ly] of spots) {
    g.lineWidth = 3.5; g.strokeStyle = '#fff'; g.strokeText(text, lx, ly);
    g.fillStyle = '#163C5E'; g.fillText(text, lx, ly);
  }
  g.textAlign = 'left';
}

// Runs before and after printing while the page is open.
export function onPrint(ctx, before, after) {
  addEventListener('beforeprint', before);
  addEventListener('afterprint', after);
  ctx.onLeave(() => { removeEventListener('beforeprint', before); removeEventListener('afterprint', after); });
}

// Mouse, fingers and keys on the map.
export function gestures(canvas, { pan, zoom, tap, stop, reset }) {
  const points = new Map();
  let from = null, dragged = false, touch = false;
  const local = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    stop();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    points.set(e.pointerId, local(e));
    if (points.size === 1) { from = local(e); dragged = false; touch = e.pointerType === 'touch'; } else dragged = true;
  });
  canvas.addEventListener('pointermove', (e) => {
    const before = points.get(e.pointerId);
    if (!before) return;
    const now = local(e);
    if (points.size === 1) {
      if (!dragged && Math.hypot(now[0] - from[0], now[1] - from[1]) < 6) return;
      pan(now[0] - (dragged ? before[0] : from[0]), now[1] - (dragged ? before[1] : from[1]));
      dragged = true;
      points.set(e.pointerId, now);
    } else {
      const two = () => { const [a, b] = [...points.values()]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) }; };
      const a = two();
      points.set(e.pointerId, now);
      const b = two();
      pan(b.x - a.x, b.y - a.y);
      if (a.d > 10 && b.d > 10) zoom(b.d / a.d, b.x, b.y);
    }
  });
  const lift = (e) => points.delete(e.pointerId);
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  // On the click, not on lifting: a card drawn earlier would slide under the finger and take the click that follows.
  canvas.addEventListener('click', (e) => { if (!dragged) tap(local(e), touch ? 20 : 10); });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [x, y] = local(e);
    zoom(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016)), x, y);
  }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const move = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[e.key];
    if (move) pan(...move);
    else if (e.key === '+' || e.key === '=') zoom(1.4);
    else if (e.key === '-' || e.key === '_') zoom(1 / 1.4);
    else if (e.key === '0' || e.key === 'Home') reset();
    else return;
    e.preventDefault();
  });
}