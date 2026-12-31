// The person's own account: change the password, or sign out on every device.
import { api } from '../api.js';
import { h, fill, button, field, toast, invalid } from '../ui.js';
import { t } from '../words.js';

export const needs = [];

export function render(el, ctx) {
  const box = (autocomplete) => h('input', { type: 'password', autocomplete, required: true, maxlength: 200 });
  const old = box('current-password'), next = box('new-password');
  const message = h('p', { class: 'msg bad', role: 'alert' });
  const submit = h('button', { type: 'submit', class: 'btn primary' }, t('account.changePassword'));
  const form = h('form', {
    method: 'post', novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      fill(message);
      const wrong = !old.value ? [old, 'account.enterOld'] : !next.value ? [next, 'account.enterNew'] : null;
      if (wrong) { fill(message, t(wrong[1])); invalid(wrong[0], message); wrong[0].focus(); return; }
      submit.disabled = true; fill(submit, t('common.saving'));
      try {
        ctx.renew(await api('/password', { old: old.value, new: next.value }));
        old.value = next.value = '';
        toast(t('account.passwordChanged'));
      } catch (err) {
        fill(message, err.code === 'login' ? t('errors.passwordWrong') : err.text || t('errors.server'));
        if (err.code === 'login') invalid(old, message); else if (err.code?.startsWith('password')) invalid(next, message);
      }
      submit.disabled = false; fill(submit, t('account.changePassword'));
    },
  }, field(t('account.oldPassword'), old), field(t('invite.password'), next, t('account.passwordRule')), message, submit);

  const failed = h('p', { class: 'msg bad', role: 'alert' });
  const ask = button(t('account.signOutEverywhere'), { class: 'danger', onclick: () => { confirm.hidden = false; ask.hidden = true; no.focus(); } });
  const yes = button(t('account.signOutEverywhere'), { class: 'danger', onclick: async () => {
    yes.disabled = no.disabled = true; fill(failed);
    try {
      await api('/signout-everywhere', {});
      ctx.signOut(t('account.signedOutEverywhere'));
    } catch (err) { fill(failed, err.text || t('errors.server')); yes.disabled = no.disabled = false; }
  } });
  const no = button(t('common.cancel'), { onclick: () => { confirm.hidden = true; ask.hidden = false; ask.focus(); } });
  const confirm = h('div', { class: 'confirm', hidden: true }, h('p', null, t('account.signOutAsk')), h('div', { class: 'actions' }, yes, no));

  // White cards. This page has no stylesheet of its own, so their space is set here.
  const card = (...kids) => {
    const box = h('section', { class: 'panel' }, ...kids);
    box.style.padding = '20px';
    box.style.marginTop = '16px';
    return box;
  };

  el.append(
    h('h1', null, t('account.title')),
    h('p', { class: 'quiet' }, t('nav.signedInAs', { name: ctx.user.name }) + ', ' + ctx.user.email),
    h('div', { class: 'narrow' },
      card(h('h2', null, t('account.changePassword')), form),
      card(h('h2', null, t('account.signOutEverywhere')), h('p', null, t('account.signOutText')), ask, confirm, failed)));
}
