// The small still map of one school's surroundings. The map modules are fetched only after the page is on screen.
import { h, fill } from './ui.js';
import { t, addWords } from './words.js';
import words from './words/map.js';

addWords(words);

const SIZE = 45; // screen pixels to a kilometre

// Inside Lebanon, as on the map page. null: no usable coordinates.
export function pointOf(school) {
  const lat = parseFloat(school?.lat), lng = parseFloat(school?.lng);
  return lat > 32.9 && lat < 34.8 && lng > 35 && lng < 36.75 ? { lat, lng } : null;
}

// { node, stop() }. The node may be taken out of the page and put back: it is drawn again when it has a width.
export function stillMap({ lat, lng }) {
  const canvas = h('canvas', { class: 's-map', role: 'img', 'aria-label': t('school.mapOf') });
  const credits = h('p', { class: 's-credits' });
  const node = h('div', { class: 's-mapbox' }, canvas, credits);
  let gone = false, draw = () => {}, open = false;
  const watcher = new ResizeObserver(() => draw());

  async function load() {
    const [{ drawBase, loadGeo, loadTiles, onPicture }, { UNITS_KM }, base] = await Promise.all([
      import('./map-layers.js'), import('./map-clusters.js'), import('./map-base.js').then((m) => m.default)]);
    if (gone) return;
    const X = (v) => (v - base.LO0) * base.K * base.S, Y = (v) => (base.LA1 - v) * base.S;
    const data = { base, X, Y, geo: null, tiles: null, paths: { land: new Path2D(base.land), leb: new Path2D(base.leb), lakes: new Path2D(base.lakes), rivers: new Path2D(base.rivers.join('')) } };
    // The credit as on the map page: the terrain's licence text opens from a short line.
    const credit = () => {
      const line = (data.geo?.credits.length ? data.geo.credits : [t('map.approx'), t('map.sourceBase')]).join(' · ');
      const full = data.tiles?.credits;
      if (!full) return fill(credits, line);
      const had = credits.contains(document.activeElement);
      const more = h('button', { type: 'button', 'aria-expanded': String(open), onclick: () => { open = !open; credit(); } }, open ? `${line}. ${full}` : `${line}, ${t('map.terrainShort')}`);
      fill(credits, more);
      if (had) more.focus();
    };
    draw = () => {
      const W = canvas.clientWidth, H = canvas.clientHeight;
      if (gone || !W || !H) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      const g = canvas.getContext('2d'), k = SIZE / UNITS_KM;
      drawBase(g, { W, H, dpr, k, cx: X(lng), cy: Y(lat) }, SIZE, { terrain: true, roads: true, bounds: true }, data);
      g.beginPath(); g.arc(W / 2, H / 2, 10, 0, 7);
      g.fillStyle = '#1D4E7A'; g.fill();
      g.lineWidth = 4; g.strokeStyle = '#fff'; g.stroke();
      canvas.dataset.drawn = data.geo ? 'full' : 'outline';
    };
    onPicture(() => draw());
    const redo = () => { credit(); draw(); };
    redo();
    loadTiles().then((tiles) => { if (tiles && !gone) { data.tiles = tiles; redo(); } });
    loadGeo(X, Y).then((geo) => { if (geo && !gone) { data.geo = geo; redo(); } });
  }
  // Two frames: the page is painted before anything of the map is asked for.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!gone) load().then(() => watcher.observe(canvas)).catch((e) => { console.warn(e); node.hidden = true; });
  }));
  return { node, stop() { gone = true; watcher.disconnect(); import('./map-layers.js').then((m) => m.onPicture(() => {})).catch(() => {}); } };
}
