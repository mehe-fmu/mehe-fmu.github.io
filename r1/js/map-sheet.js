// The printed page: one landscape sheet with title, date, map, legend, scale, north arrow and sources.
import { sprite } from './map-draw.js';
import { FACE } from './map-labels.js';

export const SHEET = { W: 1062, H: 724, top: 50, foot: 22, gap: 14 };
export const mapSize = (wide) => ({ w: SHEET.W - (wide ? 360 : 232) - SHEET.gap, h: SHEET.H - SHEET.top - SHEET.foot });

const ARABIC = /[\u0600-\u06ff]/;

// Words from the left edge x, cut to max with an ellipsis.
function say(g, text, x, y, size, weight = 400, colour = '#17212B', max = Infinity) {
  g.font = `${weight} ${size}px ${FACE}`;
  let s = String(text);
  g.direction = 'ltr';
  if (g.measureText(s).width > max) {
    while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1);
    s += '…';
  }
  g.textAlign = 'left'; g.fillStyle = colour; g.fillText(s, x, y);
  return g.measureText(s).width;
}
function wrap(g, text, x, y, size, max, colour) {
  g.font = `400 ${size}px ${FACE}`;
  let line = '';
  for (const word of String(text).split(' ')) {
    if (line && g.measureText(line + ' ' + word).width > max) { say(g, line, x, y, size, 400, colour); y += size + 3; line = word; } else line = line ? line + ' ' + word : word;
  }
  if (line) { say(g, line, x, y, size, 400, colour); y += size + 3; }
  return y;
}

export function symbol(g, kind, x, y, colour) {
  g.save();
  if (kind === 'cluster') {
    g.beginPath(); g.ellipse(x, y, 10, 7, 0, 0, 7);
    g.fillStyle = 'rgba(47,100,166,.14)'; g.fill(); g.strokeStyle = '#2f64a6'; g.lineWidth = 1.6; g.stroke();
  } else if (kind === 'far') {
    g.setLineDash([3, 2.5]); g.beginPath(); g.arc(x, y, 7, 0, 7); g.strokeStyle = '#2f64a6'; g.lineWidth = 1.8; g.stroke();
  } else {
    const line = (w, c, dash) => { g.setLineDash(dash || []); g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.moveTo(x - 11, y); g.lineTo(x + 11, y); g.stroke(); };
    if (kind === 'caza') line(1.4, '#5c466e', [5, 3]);
    else if (kind === 'river') line(1.8, '#6fa3c9');
    else { const [edge, core] = colour; line(4.4, edge); line(2.6, core); }
  }
  g.restore();
}

// info: { title, sub, map (canvas), wide, legend: [[shape, colour, label, n]], symbols: [[kind, label, colour]],
//         headings, list: [[rank, name, more]], table: [[area, schools, cost]], km, kmPx, note, sources: [text] }
export function sheet(info) {
  const { W, H, top, foot } = SHEET, size = mapSize(info.wide);
  const c = document.createElement('canvas');
  c.width = W * 2; c.height = H * 2;
  const g = c.getContext('2d');
  g.scale(2, 2);
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.textBaseline = 'middle';
  say(g, info.title, 0, 15, 22, 700, '#163C5E', size.w);
  say(g, info.sub, 0, 37, 12, 400, '#4A5763', W - 40);
  g.drawImage(info.map, 0, top, size.w, size.h);
  g.strokeStyle = '#4A5763'; g.lineWidth = 1; g.strokeRect(0.5, top + 0.5, size.w - 1, size.h - 1);

  const x = size.w + SHEET.gap, width = W - x;
  // North arrow
  g.save(); g.translate(W - 18, 22);
  g.beginPath(); g.moveTo(0, -16); g.lineTo(8, 10); g.lineTo(0, 4); g.closePath(); g.fillStyle = '#17212B'; g.fill();
  g.beginPath(); g.moveTo(0, -16); g.lineTo(-8, 10); g.lineTo(0, 4); g.closePath(); g.lineWidth = 1.2; g.strokeStyle = '#17212B'; g.stroke();
  g.restore();
  say(g, 'N', W - 23, 41, 13, 700);

  let y = top + 8;
  const head = (text) => { say(g, text, x, y, 13, 700, '#163C5E'); y += 18; };
  head(info.headings.legend);
  const two = info.wide;
  const items = [
    ...info.legend.map(([shape, colour, label, n]) => ['mark', label, n, shape, colour]),
    ...info.symbols.map(([kind, label, colour]) => [kind, label, null, null, colour]),
  ];
  const rows = two ? Math.ceil(items.length / 2) : items.length;
  items.forEach(([kind, label, n, shape, colour], i) => {
    const cx = x + (two && i >= rows ? width / 2 : 0), cy = y + (two ? i % rows : i) * 17;
    if (kind === 'mark') {
      const s = sprite(shape, colour, 5, 2);
      g.drawImage(s, cx + 11 - s.css / 2, cy - s.css / 2, s.css, s.css);
    } else symbol(g, kind, cx + 11, cy, colour);
    say(g, n === null ? label : `${label}: ${n}`, cx + 27, cy, 11.5, 400, '#17212B', (two ? width / 2 : width) - 29);
  });
  y += rows * 17 + 10;

  // Scale bar, two halves
  say(g, info.headings.scale, x, y, 13, 700, '#163C5E'); y += 16;
  g.fillStyle = '#17212B'; g.fillRect(x, y, info.kmPx / 2, 6);
  g.lineWidth = 1; g.strokeStyle = '#17212B'; g.strokeRect(x + 0.5, y + 0.5, info.kmPx, 6);
  say(g, '0', x, y + 16, 11); say(g, info.km, x + info.kmPx - 10, y + 16, 11);
  y += 36;

  if (info.list?.length) {
    head(info.headings.list);
    const step = Math.min(17, Math.max(12.5, (H - foot - y - 4) / info.list.length));
    info.list.forEach(([rank, name, more], i) => {
      const cy = y + i * step;
      say(g, '#' + rank, x, cy, 11, 700, '#163C5E');
      g.font = `600 11px ${FACE}`; g.direction = ARABIC.test(name) ? 'rtl' : 'ltr';
      const nameW = Math.min(g.measureText(name).width, width - 150);
      say(g, name, x + 30, cy, 11, 600, '#17212B', width - 150);
      say(g, more, x + 36 + nameW, cy, 10.5, 400, '#4A5763', width - 36 - nameW);
    });
  } else if (info.table?.length) {
    head(info.headings.table);
    for (const [area, n, cost] of info.table) {
      if (y > H - foot - 8) break;
      say(g, area, x, y, 11.5, 600, '#17212B', width - 130);
      say(g, n, x + width - 122, y, 11.5);
      say(g, cost, x + width - 92, y, 11.5, 400, '#17212B', 92);
      y += 16;
    }
  }

  // Sources at the foot of the sheet, small: with the terrain's credit they take two lines.
  wrap(g, info.sources.join('. ') + (info.note ? '. ' + info.note : ''), 0, H - 16, 9, W, '#4A5763');
  return c;
}
