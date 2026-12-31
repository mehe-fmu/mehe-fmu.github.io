// What waits on MEHE and on partners, oldest first, then damage and cost.
import * as store from '../store.js';
import { h, fill, button, field, rail, legend, nextLine, skippedLine, waitText, arabic, date, number, empty, loading, keepFocus, stepName, partnerName, pendingName } from '../ui.js';
import { openRecord } from './record.js';
import { t } from '../words.js';

export const needs = ['partners'];
export const later = ['facts']; // names and damage fill in when they arrive
let side = 'mehe', partner = '', sought = '';
let damageOfList = null; // the school list the damage figures were drawn for

export function render(el, ctx) {
  let shown = 25;
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const list = h('div', { role: 'tabpanel', id: 'today-list', 'aria-labelledby': 'tab-mehe' });
  const facts = h('section', { class: 'facts' });
  const who = h('select', { 'data-focus': 'partner' });
  who.addEventListener('change', () => { partner = who.value; shown = 25; draw(); });
  const unrecorded = h('p', { class: 'unrecorded', hidden: true });
  const search = h('input', { type: 'search', autocomplete: 'off', dir: 'auto', value: sought });
  search.addEventListener('input', () => { sought = search.value; shown = 25; draw(); });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') list.querySelector('[data-rec],.who a')?.focus(); });
  damageOfList = null;
  el.append(h('h1', null, t('today.title')), h('p', { class: 'quiet' }, t('today.intro')), unrecorded,
    h('div', { class: 'today-filter' }, field(t('common.searchSchools'), search), field(t('tracker.partner'), who)), legend(), tabs, list, facts);

  const row = (r, ready) => {
    const name = r.school ? r.school.name : ready ? t('tracker.noMatchTitle') : '';
    const who = partnerName(r.a);
    return h('li', { class: 'wrow' },
      h('div', { class: 'who' },
        h('a', { href: '#/school/' + encodeURIComponent(r.cerd), 'data-focus': 'school-' + r.key }, r.school ? arabic(name, 'b') : ready ? h('b', null, name) : pendingName()),
        h('small', null, who + ', ' + t('tracker.cerd', { cerd: r.cerd }), r.school?.caza ? [', ', arabic(r.school.caza)] : null)),
      h('div', { class: 'last' }, r.p.since ? [h('span', null, t('today.lastStep', { step: stepName(r.p.lastStep) })), h('span', null, date(r.p.since))] : h('span', null, t('tracker.noStep'))),
      h('div', { class: 'where' }, rail(r.a, r.p), nextLine(r.p), skippedLine(r.p)),
      waitText(r.a, r.p),
      ctx.canEdit ? button(t('tracker.recordStep'), {
        class: 'primary', 'data-rec': r.key, 'aria-label': t('panel.recordFor', { school: name || t('common.unknown'), partner: who, cerd: r.cerd }),
        onclick: (e) => openRecord(r.key, e.currentTarget),
      }) : null);
  };

  function draw() {
    const ready = store.loaded('facts');
    const every = store.assignments();
    const partners = [...new Set(every.map((r) => partnerName(r.a)))].sort(store.compare);
    if (partner && !partners.includes(partner)) partners.push(partner);
    const sig = JSON.stringify(partners);
    if (who.dataset.sig !== sig) {
      who.dataset.sig = sig;
      fill(who, h('option', { value: '' }, t('tracker.all')), partners.map((p) => h('option', { value: p }, p)));
    }
    who.value = partner;
    const all = every.map((r) => ({ ...r, p: store.progress(r.a) }));
    const words = store.fold(sought).trim();
    const open = all.filter((r) => r.p.waiting && (!partner || partnerName(r.a) === partner)
      && (!words || store.fold(`${r.cerd} ${r.school?.name || ''}`).includes(words)));
    const bySide = { mehe: open.filter((r) => r.p.side === 'mehe').sort(store.byWait), partners: open.filter((r) => r.p.side === 'partners').sort(store.byWait) };
    const rows = bySide[side];

    // Assignments where a later step is recorded and an earlier one is not, for someone to check.
    const gaps = all.filter((r) => r.p.skipped.length).length;

    keepFocus(el, () => {
      unrecorded.hidden = !gaps;
      fill(unrecorded, t('today.unrecorded', { n: number(gaps) }), ' ',
        h('a', { href: '#/tracker/unrecorded', 'data-focus': 'unrecorded' }, t('today.checkThem')));
      fill(tabs, ['mehe', 'partners'].map((id) => h('button', {
        type: 'button', role: 'tab', id: 'tab-' + id, 'data-focus': 'tab-' + id, 'aria-controls': 'today-list', 'aria-selected': String(id === side), tabindex: id === side ? '0' : '-1',
        onclick: () => choose(id),
      }, t(id === 'mehe' ? 'today.waitingMehe' : 'today.waitingPartners') + ' (' + number(bySide[id].length) + ')')));
      list.setAttribute('aria-labelledby', 'tab-' + side);
      if (!every.length) fill(list, empty(t('tracker.emptyNone')));
      else if (!rows.length) fill(list, empty(t(words || partner ? 'states.noResults' : side === 'mehe' ? 'today.emptyMehe' : 'today.emptyPartners')));
      else {
        const end = Math.min(shown, rows.length, 300);
        fill(list, h('ul', { class: 'wlist' }, rows.slice(0, end).map((r) => row(r, ready))),
          h('p', { class: 'listfoot' },
            h('span', { class: 'quiet' }, t('today.showing', { shown: number(end), total: number(rows.length) })),
            end < Math.min(rows.length, 300) ? button(t('today.showMore'), {
              'data-focus': 'more',
              // The keyboard goes on to the first row that was added.
              onclick: () => { shown += 50; draw(); list.querySelectorAll('.who a')[end]?.focus(); },
            }) : null,
            h('a', { href: '#/tracker' }, t('today.openTracker'))));
      }
      if (ready) drawFacts(); else fill(facts, ctx.can('damage') || ctx.can('costs') ? [h('h2', null, t('today.damageCost')), loading(t('today.damageCost'), 2)] : null);
    });
  }
  function choose(id) {
    side = id; shown = 25; draw();
    tabs.querySelector('#tab-' + id).focus();
  }
  tabs.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) { e.preventDefault(); choose(e.key === 'Home' ? 'mehe' : e.key === 'End' ? 'partners' : side === 'mehe' ? 'partners' : 'mehe'); }
  });

  function drawFacts() {
    // 1,300 schools are counted only when the school list or an amount may have changed.
    const byId = store.schoolsById(), amountsNow = amounts();
    if (damageOfList === byId && facts.dataset.amounts === amountsNow) return;
    damageOfList = byId; facts.dataset.amounts = amountsNow;
    const schools = [...byId.values()];
    const counts = Object.fromEntries([...store.DAMAGE, ''].map((d) => [d, 0]));
    for (const s of schools) counts[store.damageOf(s)]++;
    const total = money(schools, 'c_total');
    const partsOnly = schools.filter((s) => !has(s.c_total) && ['c_war', 'c_func', 'c_bbb'].some((k) => has(s[k]))).length;
    const damaged = schools.length - counts.None - counts[''];
    const swatch = (cls, n) => h('li', null, h('i', { class: 'dmg-' + cls, 'aria-hidden': 'true' }), t('today.damage.' + cls) + ' ' + number(n));
    const sees = ctx.can('damage'), costs = ctx.can('costs'); // a hidden value is not counted as missing
    fill(facts,
      sees || costs ? h('h2', null, t('today.damageCost')) : null,
      sees ? [h('p', null, t('today.damagedCount', { n: number(damaged), total: number(schools.length), none: number(counts.None), missing: number(counts['']) })),
      h('ul', { class: 'dmg' }, store.DAMAGE.map((d) => swatch(d.toLowerCase(), counts[d])), swatch('missing', counts['']))] : null,
      costs ? h('p', null, t('today.costLine', total)) : null,
      costs && partsOnly ? h('p', { class: 'quiet' }, t('today.costParts', { n: number(partsOnly) })) : null,
      h('p', null, amountsNow));
  }

  // US dollars. Only what is recorded is added, and every total says how many it covers.
  function has(v) { return (typeof v === 'number' || (typeof v === 'string' && v !== '')) && Number.isFinite(Number(v)); }
  function money(rows, key) {
    const known = rows.filter((x) => has(x[key]));
    return { sum: '$' + number(Math.round(known.reduce((s, x) => s + Number(x[key]), 0))), n: number(known.length), total: number(rows.length) };
  }
  // An amount of 0 or nothing means "not recorded".
  function amounts() {
    const all = store.assignments();
    const known = money(all.map((r) => r.a).filter((a) => Number(a.amount) > 0), 'amount');
    return known.n === '0' ? t('today.amountsNone') : t('today.amountsKnown', { n: known.n, total: number(all.length), sum: known.sum });
  }

  draw();
  return { update: draw };
}
