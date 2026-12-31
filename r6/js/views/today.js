// Today: a greeting, four numbers that filter the list, the waiting list with each assignment's nine steps,
// and the schools by damage. Look and layout: CONTRACT 12.
import * as store from '../store.js';
import { h, fill, button, field, rail, legend, skippedLine, arabic, date, number, empty, loading, keepFocus, stepName, partnerName, pendingName } from '../ui.js';
import { tag, waitTone, progress } from '../look.js';
import { openRecord } from './record.js';
import { t, addWords } from '../words.js';
import words from '../words/today-look.js';

addWords(words);

export const needs = ['partners'];
export const later = ['facts']; // names and damage fill in when they arrive
export const css = ['today'];

// The list's state: which side, and an extra filter from the numbers ('late', 'gaps' or '').
let side = 'mehe', only = '', partner = '', sought = '';
let damageOfList = null; // the school list the damage figures were drawn for
const openRows = new Set(); // rows whose nine steps are open

const DATE = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const isLate = (r) => r.p.waiting && r.p.side === 'mehe' && r.p.wait > store.LATE_DAYS;
// The words of the wait: the same words as before, with a colour that goes with the number of days.
function waitTag(a, p) {
  if (p.closed) return tag(a.status, '');
  if (!p.step) return tag(t('steps.done'), 'green');
  if (p.wait === null) return tag(t('today.noDateWait'), '');
  const tone = waitTone(p.wait, store.LATE_DAYS);
  if (p.wait > store.LATE_DAYS) return tag(t('todayPage.lateDays', { n: p.wait }), tone);
  return tag(p.wait ? t('wait.days', { n: p.wait }) : t('wait.today'), tone);
}

export function render(el, ctx) {
  let shown = 25;
  const greet = h('h1', { id: 'today-greet' });
  const dateLine = h('p', { class: 'quiet today-date' });
  const nums = h('div', { class: 'nums panel today-nums', role: 'group', 'aria-label': t('todayPage.counts') });
  const who = h('select', { 'data-focus': 'partner' });
  who.addEventListener('change', () => { partner = who.value; shown = 25; draw(); });
  const search = h('input', { type: 'search', autocomplete: 'off', dir: 'auto', value: sought });
  search.addEventListener('input', () => { sought = search.value; shown = 25; draw(); });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') list.querySelector('[data-rec],.today-name')?.focus(); });
  const filtered = h('p', { class: 'today-filtered', hidden: true });
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const list = h('div', { role: 'tabpanel', id: 'today-list', class: 'today-list', 'aria-labelledby': 'tab-mehe' });
  const facts = h('section', { class: 'today-aside panel' });
  damageOfList = null;

  el.append(
    h('div', { class: 'today-top' }, greet, dateLine),
    nums,
    h('div', { class: 'today-body' },
      h('div', { class: 'today-main' },
        h('div', { class: 'panel today-panel' }, tabs,
          h('div', { class: 'today-filter' }, field(t('common.searchSchools'), search), field(t('tracker.partner'), who),
            h('details', { class: 'today-meaning' }, h('summary', null, t('todayPage.meaning')), legend())),
          filtered, list)),
      facts));

  const row = (r, ready) => {
    const name = r.school ? r.school.name : ready ? t('tracker.noMatchTitle') : '';
    const partnerText = partnerName(r.a);
    const last = r.p.since ? [t('today.lastStep', { step: stepName(r.p.lastStep) }), ' · ', date(r.p.since)] : t('tracker.noStep');
    const steps = h('details', { class: 'today-steps' }, h('summary', { 'data-focus': 'steps-' + r.key }, t('todayPage.nineSteps')),
      rail(r.a, r.p),
      h('ol', { class: 'today-stepslist' }, stepRows(r)));
    steps.open = openRows.has(r.key);
    steps.addEventListener('toggle', () => { if (steps.open) openRows.add(r.key); else openRows.delete(r.key); });
    return h('li', { class: 'today-row' },
      h('div', { class: 'today-who' },
        h('a', { href: '#/school/' + encodeURIComponent(r.cerd), class: 'today-name', 'data-focus': 'school-' + r.key }, r.school ? arabic(name, 'b') : ready ? h('b', null, name) : pendingName()),
        h('small', null, t('tracker.cerd', { cerd: r.cerd }), r.school?.caza ? [', ', arabic(r.school.caza)] : null, '. ' + t('tracker.partner') + ': ', arabic(partnerText))),
      h('div', { class: 'today-progress' },
        progress(r.p.count, store.STEPS.length),
        h('p', { class: 'today-next' }, r.p.step ? t('todayPage.next', { step: stepName(r.p.step) }) : t('tracker.allDone')),
        h('p', { class: 'quiet today-done' }, t('todayPage.stepsDone', { done: number(r.p.count), all: number(store.STEPS.length) }), ' · ', last),
        skippedLine(r.p)),
      h('div', { class: 'today-days' }, waitTag(r.a, r.p)),
      ctx.canEdit ? button(t('tracker.recordStep'), {
        class: 'today-record', 'data-rec': r.key, 'aria-label': t('panel.recordFor', { school: name || t('common.unknown'), partner: partnerText, cerd: r.cerd }),
        onclick: (e) => openRecord(r.key, e.currentTarget),
      }) : null,
      steps);
  };

  // Each of the nine steps: done, next, missing (a later step is done), not needed, or not done yet. Said in words.
  function stepRows(r) {
    const track = r.a.track || {};
    return store.STEPS.map((k, i) => {
      const done = !!track[k], na = done && !!track[k].na, missing = !done && r.p.skipped.includes(k);
      const [word, tone] = na ? [t('legend.notNeeded'), ''] : done ? [t('legend.done'), 'green'] : missing ? [t('legend.missing'), 'amber'] : i === r.p.next ? [t('legend.next'), 'blue'] : [t('legend.todo'), ''];
      return h('li', null, h('span', { class: 'today-stepname' }, stepName(k)), ' ', tag(word, tone));
    });
  }

  function numButton(key, label, act, pressed) {
    return h('button', {
      type: 'button', class: 'today-num' + (key === 'late' ? ' bad' : ''), 'aria-pressed': String(pressed), 'data-focus': 'num-' + key,
      onclick: () => { act(); shown = 25; draw(); },
    }, h('b', null, number(counts[key])), h('span', null, label), h('span', { class: 'today-go' }, key === 'gaps' ? t('today.checkThem') : t('todayPage.showThem')));
  }
  let counts = { late: 0, mehe: 0, partners: 0, gaps: 0 };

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

    // The numbers count every assignment, whatever the search or partner filter says.
    const all = every.map((r) => ({ ...r, p: store.progress(r.a) }));
    const mehe = all.filter((r) => r.p.waiting && r.p.side === 'mehe').sort(store.byWait);
    const partnerRows = all.filter((r) => r.p.waiting && r.p.side === 'partners').sort(store.byWait);
    // Assignments where a later step is recorded and an earlier one is not, for someone to check.
    const gaps = all.filter((r) => r.p.skipped.length).sort(store.byWait);
    counts = { late: mehe.filter(isLate).length, mehe: mehe.length, partners: partnerRows.length, gaps: gaps.length };

    const words = store.fold(sought).trim();
    const base = only === 'gaps' ? gaps : side === 'mehe' ? mehe : partnerRows;
    const rows = base.filter((r) => (only !== 'late' || isLate(r))
      && (!partner || partnerName(r.a) === partner)
      && (!words || store.fold(`${r.cerd} ${r.school?.name || ''}`).includes(words)));
    const pressed = { late: only === 'late', mehe: !only && side === 'mehe', partners: !only && side === 'partners', gaps: only === 'gaps' };

    keepFocus(el, () => {
      const today = new Date();
      const hour = today.getHours(), part = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
      const first = (ctx.user?.name || '').trim().split(/\s+/)[0] || '';
      greet.textContent = first ? t('todayPage.greet.' + part, { name: first }) : t('todayPage.greetPlain.' + part);
      dateLine.textContent = DATE.format(today);

      fill(nums,
        numButton('late', t('todayPage.late'), () => { side = 'mehe'; only = 'late'; }, pressed.late),
        numButton('mehe', t('todayPage.mehe'), () => { side = 'mehe'; only = ''; }, pressed.mehe),
        numButton('partners', t('todayPage.partners'), () => { side = 'partners'; only = ''; }, pressed.partners),
        numButton('gaps', t('todayPage.gaps'), () => { only = 'gaps'; }, pressed.gaps));

      fill(tabs, ['mehe', 'partners'].map((id) => h('button', {
        type: 'button', role: 'tab', id: 'tab-' + id, 'data-focus': 'tab-' + id, 'aria-controls': 'today-list', 'aria-selected': String(id === side), tabindex: id === side ? '0' : '-1',
        onclick: () => choose(id),
      }, t(id === 'mehe' ? 'today.waitingMehe' : 'today.waitingPartners'), ' ', h('span', { class: 'today-count' }, number(id === 'mehe' ? counts.mehe : counts.partners)))));
      list.setAttribute('aria-labelledby', 'tab-' + side);

      filtered.hidden = !only;
      fill(filtered, only ? [h('span', null, t('todayPage.showing') + ': ', t(only === 'late' ? 'todayPage.filterLate' : 'todayPage.filterGaps')), ' ',
        button(t('todayPage.showAll'), { class: 'plain', 'data-focus': 'show-all', onclick: () => { only = ''; shown = 25; draw(); tabs.querySelector('[aria-selected=true]').focus(); } }),
        only === 'gaps' && ctx.can('tracker') ? [' ', h('a', { href: '#/tracker/unrecorded', 'data-focus': 'unrecorded' }, t('todayPage.inTracker'))] : null] : null);

      if (!every.length) fill(list, empty(t('tracker.emptyNone')));
      else if (!rows.length) fill(list, empty(emptyText(words)));
      else {
        const end = Math.min(shown, rows.length, 300);
        fill(list, h('ul', { class: 'today-rows' }, rows.slice(0, end).map((r) => row(r, ready))),
          h('p', { class: 'today-foot' },
            h('span', { class: 'quiet' }, t('today.showing', { shown: number(end), total: number(rows.length) })),
            end < Math.min(rows.length, 300) ? button(t('today.showMore'), {
              'data-focus': 'more',
              // The keyboard goes on to the first row that was added.
              onclick: () => { shown += 50; draw(); list.querySelectorAll('.today-name')[end]?.focus(); },
            }) : null,
            ctx.can('tracker') ? h('a', { href: '#/tracker' }, t('today.openTracker')) : null));
      }
      if (ready) drawFacts(); else fill(facts, ctx.can('damage') || ctx.can('costs') ? [h('h2', null, t('today.damageCost')), loading(t('today.damageCost'), 2)] : null);
    });
  }
  function emptyText(words) {
    if (only === 'gaps') return t('todayPage.emptyGaps');
    if (only === 'late') return t('todayPage.emptyLate');
    return t(words || partner ? 'states.noResults' : side === 'mehe' ? 'today.emptyMehe' : 'today.emptyPartners');
  }
  function choose(id) {
    side = id; only = ''; shown = 25; draw();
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
    const sees = ctx.can('damage'), costs = ctx.can('costs'); // a hidden value is not counted as missing
    const top = Math.max(1, counts.None, counts.Minor, counts.Moderate, counts.Severe, counts.Destroyed, counts['']);
    const bar = (key, label, n, cls) => h('li', null, h('a', { href: '#/list/damage=' + (key || 'missing'), class: 'today-bar', 'data-focus': 'bar-' + (key || 'missing') },
      h('span', { class: 'today-bar-name' }, label),
      h('span', { class: 'today-bar-track', 'aria-hidden': 'true' }, barFill(n, cls)),
      h('b', { class: 'today-bar-n' }, number(n))));
    const barFill = (n, cls) => { const i = h('i', { class: 'today-fill ' + cls }); i.style.width = (n / top * 100) + '%'; if (n) i.classList.add('some'); return i; };
    fill(facts,
      sees ? [h('h2', null, t('todayPage.damageHead')), h('p', { class: 'quiet' }, t('todayPage.damageHint')),
        h('ul', { class: 'today-bars' }, store.DAMAGE.map((d) => bar(d, t('today.damage.' + d.toLowerCase()), counts[d], 'today-d-' + d.toLowerCase())),
          bar('', t('today.damage.missing'), counts[''], 'today-d-missing')),
        h('p', { class: 'quiet' }, t('today.damagedCount', { n: number(damaged), total: number(schools.length), none: number(counts.None), missing: number(counts['']) }))] : (costs ? h('h2', null, t('today.damageCost')) : null),
      costs ? h('p', { class: 'quiet' }, t('today.costLine', total)) : null,
      costs && partsOnly ? h('p', { class: 'quiet' }, t('today.costParts', { n: number(partsOnly) })) : null,
      h('p', { class: 'quiet' }, amountsNow));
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
