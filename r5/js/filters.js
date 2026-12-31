// The row of filter pills shared by All schools, the Schools tabs and Needs, and the coloured labels of their tables.
// Every filter stays a real labelled <select> laid over its pill; the views keep their own 'change' listeners.
import * as store from './store.js';
import { h, fill, button } from './ui.js';
import { t } from './words.js';
import { tag, damageTone, rentTone, waitTone } from './look.js';
import { SHELTER } from './scoring.js';

let ids = 0;

// pills: { label, control, extra (under 'More filters'), choice (always has a value, never removed), off }.
// open: { more, onMore } remembers 'More filters'. sync(chips) after the options or values changed.
export function filterRow({ search, pills, right, open, onClear }) {
  const row = h('div', { class: 'fbar' + (open?.more ? ' more' : '') });
  const shown = pills.filter((p) => p && !p.off);
  const items = shown.map(({ label, control, extra, choice }) => {
    control.id ||= 'p' + ++ids;
    const text = h('span', { class: 'ptext', dir: 'auto', 'aria-hidden': 'true' });
    const remove = choice ? null : h('button', { type: 'button', class: 'px', hidden: true, onclick: () => {
      control.value = '';
      control.dispatchEvent(new Event('change'));
      (control.offsetParent ? control : moreButton).focus();
    } }, h('span', { 'aria-hidden': 'true' }, '×'));
    const el = h('span', { class: 'pill' + (extra ? ' extra' : '') }, h('label', { class: 'sr', for: control.id }, label), text,
      h('span', { class: 'caret', 'aria-hidden': 'true' }), control, remove);
    return { el, label, control, choice, text, remove };
  });
  const moreButton = button(t('common.moreFilters'), { class: 'pill fmore', 'aria-expanded': String(!!open?.more), hidden: !shown.some((p) => p.extra),
    onclick: () => { const on = row.classList.toggle('more'); moreButton.setAttribute('aria-expanded', String(on)); open?.onMore?.(on); } });
  moreButton.classList.remove('btn');
  const toggle = button(t('tracker.filters'), { class: 'filter-toggle', 'aria-expanded': 'false', onclick: () => toggle.setAttribute('aria-expanded', String(row.classList.toggle('popen'))) });
  const chipBox = h('span', { class: 'chips' });
  const clear = button(t('common.clearFilters'), { class: 'plain fclear', 'data-focus': 'clear', hidden: true, onclick: onClear });
  if (search) search.classList.add('fsearch');
  fill(row, search ? [h('label', { class: 'sr', for: (search.id ||= 'p' + ++ids) }, t('common.search')), search] : null,
    toggle, items.map((i) => i.el), moreButton, chipBox, clear, h('div', { class: 'fright' }, right));

  function sync(chips = []) {
    let on = 0;
    for (const { el, label, control, choice, text, remove } of items) {
      const used = !choice && control.value !== '' && !el.hidden;
      const value = control.selectedOptions[0]?.textContent || '';
      text.textContent = used || choice ? label + ': ' + value : label;
      el.classList.toggle('on', used);
      el.classList.toggle('choice', !!choice);
      if (remove) { remove.hidden = !used; remove.setAttribute('aria-label', t('tracker.removeFilter', { filter: label + ': ' + value })); }
      if (used) on++;
    }
    fill(chipBox, chips.map((c) => h('button', { type: 'button', class: 'pill on', 'data-focus': 'tag-' + c.key, 'aria-label': t('tracker.removeFilter', { filter: c.text }), onclick: c.remove },
      h('span', null, c.text), h('span', { 'aria-hidden': 'true' }, '×'))));
    on += chips.length;
    search?.classList.toggle('on', !!search.value);
    clear.hidden = !(on || search?.value);
    fill(toggle, t('tracker.filters') + (on ? ' (' + on + ')' : ''));
  }
  return { el: row, sync };
}

// A coloured label for a cell where the colour helps, else null. Every label has words.
export function cellTag(id, v, text) {
  if (id === 'damage') return tag(text, damageTone(v));
  if (id === 'rentStatus') return tag(text, rentTone(v));
  if (id === 'documents') return v === 0 ? tag(text, 'red') : null;
  if (id === 'shelterNow') return v === SHELTER[0] ? tag(text, 'amber') : null;
  if (id === 'wait') return waitTone(v) ? tag(text, waitTone(v)) : null;
  if (id !== 'rent_end') return null;
  const day = store.today(), end = store.str(v).slice(0, 10);
  const inMonths = (n) => { const d = new Date(day); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 10); };
  if (end < day) return tag(t('list.ended', { date: text }), 'red');
  return end <= inMonths(6) ? tag(t('list.endsOn', { date: text }), end <= inMonths(2) ? 'red' : 'amber') : null;
}
