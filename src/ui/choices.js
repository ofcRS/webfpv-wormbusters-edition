/*
 * choices.js: flight, help and pace as three lines of a printed form: every
 * answer is on it and the one that holds has a red pencil ring round it.
 * Used by the start screen, the order and the pause menu.
 *
 *   createChoices(settings, { notes, remark }) -> element
 *   createForm(settings, lines, { notes, remark }) -> element
 *                 the same for other settings; a line is an entry of CHOICES,
 *                 notes left out, off(values) true when it does not apply
 * settings is createSettings'. A click changes it directly; whoever
 * subscribed applies it. notes: true puts what the answer means under it;
 * remark(key, value) may return something else to say there, or null. After
 * its answer has changed, element.redraw() asks it again.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el } from './dom.js';
import { FLIGHTS, HELPS, PACES } from './settings.js';

/* What each answer means, for somebody who has never flown. */
export const CHOICES = Object.freeze([
  {
    key: 'flight', label: 'Flight', values: FLIGHTS, words: { assisted: 'assisted', angle: 'angle', acro: 'acro' },
    notes: {
      assisted: 'Let go of the keys and it stops and hangs there.',
      angle: 'It levels itself. Height is your business.',
      acro: 'It does what the sticks say, and nothing else.',
    },
  },
  {
    key: 'help', label: 'Help', values: HELPS, words: { auto: 'as needed', always: 'always', off: 'none' },
    notes: {
      auto: 'A lot at first. Then less, unless you are lost.',
      always: 'An arrow to him, the whole way.',
      off: 'Nobody says anything.',
    },
  },
  {
    key: 'pace', label: 'Pace', values: PACES, words: { quick: 'quick', real: 'real' },
    notes: {
      quick: 'You start in the air, close by.',
      real: 'You start on the ground, a kilometre away.',
    },
  },
]);

export const createChoices = (settings, options) => createForm(settings, CHOICES, options);

export function createForm(settings, lines, { notes = false, remark = () => null } = {}) {
  const list = el('dl', { className: `form choices-form${notes ? ' noted' : ''}` });
  const marks = [];
  for (const { key, label, values, words, notes: meaning = {}, off = () => false } of lines) {
    const buttons = values.map((value) => {
      const button = el('button', { type: 'button', className: 'option', title: meaning[value] ?? '', onclick: () => settings.set({ [key]: value }) }, words[value]);
      marks.push((s) => {
        button.classList.toggle('ringed', s[key] === value);
        button.setAttribute('aria-pressed', String(s[key] === value));
        button.disabled = off(s);
      });
      return button;
    });
    const answer = el('dd', {}, el('div', { className: 'options' }, ...buttons));
    if (notes) {
      const note = el('span', { className: 'note' });
      marks.push((s) => { note.textContent = remark(key, s[key]) ?? meaning[s[key]]; });
      answer.append(note);
    }
    list.append(el('dt', {}, label), answer);
  }
  list.redraw = (s = settings.values) => marks.forEach((mark) => mark(s));
  settings.subscribe(list.redraw);
  return list;
}
