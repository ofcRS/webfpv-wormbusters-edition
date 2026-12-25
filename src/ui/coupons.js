/*
 * coupons.js: the strip along the top of the start screen: ten sorties and
 * the open hunt as a strip of tear-off coupons. One that has been flown and
 * cleared is punched, the way a conductor does it; the one in hand has a red
 * pencil ring round its number. Any of them can be picked at any time.
 *
 *   createCoupons() -> { el, show({ levels, current, progress, onPick }) }
 * levels is LEVELS and progress createProgress's (src/mission/ladder.js);
 * current is the id in hand; onPick(id) is called with an id or 'open'.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el } from './dom.js';
import { levelWords, HEAT_MAX } from '../mission/dossier.js';

export function createCoupons() {
  const strip = el('nav', { className: 'paper coupons' });
  strip.setAttribute('aria-label', 'Sorties');

  function coupon(id, number, words, { current, done, onPick, extra }) {
    const button = el(
      'button', { type: 'button', className: 'coupon', title: words.order, onclick: () => onPick(id) },
      el('b', {}, number), el('span', {}, words.title), ...(extra ? [extra] : []),
    );
    button.classList.toggle('punched', done);
    if (id === current) {
      button.classList.add('in-hand');
      button.setAttribute('aria-current', 'step');
    }
    if (done) button.append(el('span', { className: 'unseen' }, 'cleared'));
    return button;
  }

  return {
    el: strip,
    show({ levels, current, progress, onPick }) {
      const heat = progress?.heat ?? 0;
      const warm = el('span', { className: 'heat', title: `Heat ${heat} of ${HEAT_MAX}` },
        ...Array.from({ length: HEAT_MAX }, (_, i) => el('i', { className: i < heat ? 'lit' : '' })));
      warm.append(el('span', { className: 'unseen' }, `Heat ${heat} of ${HEAT_MAX}`));
      strip.replaceChildren(
        el('p', { className: 'cover' }, el('b', {}, 'Wormbusters'), el('span', {}, 'Ten coupons. Not transferable.')),
        ...levels.map((level, i) => coupon(level.id, String(i + 1), levelWords(level.id), {
          current, onPick, done: progress?.done(level.id) ?? false,
        })),
        coupon('open', 'Open hunt', { title: 'No end to it', order: levelWords('open').order }, {
          current, onPick, done: false, extra: warm,
        }),
      );
      strip.lastElementChild.classList.add('open-hunt');
    },
  };
}
