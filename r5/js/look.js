// The look: icons, the ministry's marks, labels, progress bars (CONTRACT 12). No style attributes in markup.
import { h } from './ui.js';
import { t } from './words.js';

const ICONS = {
  today: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', tracker: 'M5 5h14M5 12h14M5 19h9M3 5h.01M3 12h.01M3 19h.01',
  lots: 'M4 20V9l8-5 8 5v11zM9 20v-6h6v6', schools: 'M3 10l9-6 9 6M5 10v10h14V10M10 20v-5h4v5', map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14',
  prio: 'M5 20V11M12 20V4M19 20v-6', fund: 'M4 7h16v12H4zM4 11h16M15 15h2', needs: 'M6 3h9l4 4v14H6zM9 12h6M9 16h6',
  gaps: 'M12 4l9 16H3zM12 10v4M12 17h.01', xls: 'M12 3v12M8 11l4 4 4-4M4 19h16',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M3 20c0-4 3-6 6-6s6 2 6 6M16 5a3 3 0 0 1 0 6M18 14c2 1 3 3 3 6',
  act: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18', menu: 'M4 6h16M4 12h16M4 18h16', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M16 16l5 5',
  close: 'M6 6l12 12M18 6L6 18',
};
const SVG = 'http://www.w3.org/2000/svg';
// Names: today tracker lots schools map prio fund needs gaps xls people act menu search close.
export function icon(name) {
  const svg = document.createElementNS(SVG, 'svg'), path = document.createElementNS(SVG, 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(k, v);
  path.setAttribute('d', ICONS[name] || '');
  svg.append(path);
  return svg;
}

// The ministry's own pictures: never redrawn, stretched or recoloured, always on white.
const picture = (file) => new URL('../css/' + file, import.meta.url).href;
export const emblem = () => h('img', { class: 'emblem', src: picture('mehe-emblem.png'), alt: '', width: 210, height: 126 });
export const logo = () => h('img', { class: 'logo', src: picture('mehe-logo-arabic.png'), alt: t('look.ministry'), lang: 'ar', width: 300, height: 232 });

// A label with words. tone: red, amber, yellow, green, blue or ''.
export const tag = (text, tone) => h('span', { class: 'tag-l' + (tone ? ' ' + tone : '') }, text);
export const damageTone = (v) => ({ Destroyed: 'red', Severe: 'red', Moderate: 'amber', Minor: 'yellow', None: 'green' })[v] || '';
export const rentTone = (v) => ({ Final: 'green', 'Under negotiation': 'amber' })[v] || '';
export const waitTone = (days, late = 30) => (typeof days !== 'number' ? '' : days > late ? 'red' : days > 7 ? 'amber' : '');

// A bar of done out of all. Say the numbers in words beside it too.
export function progress(done, all) {
  const part = h('i');
  part.style.width = (all > 0 ? Math.min(100, Math.max(0, (done / all) * 100)) : 0) + '%';
  return h('div', { class: 'prog', role: 'img', 'aria-label': t('look.progress', { done, all }) }, part);
}

// For an empty table cell. Put t('look.dashKey') in one line under the table (class "dashkey").
export const dash = (words) => h('span', { class: 'dash' }, h('span', { 'aria-hidden': 'true' }, '–'), h('span', { class: 'sr' }, words || t('common.notRecorded')));
