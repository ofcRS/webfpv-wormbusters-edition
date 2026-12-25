/*
 * nextbird.js: the wait between two birds. One breath: who is left, one
 * line, one button. The picture stays visible behind it.
 *
 *   createNextBird(container) -> {
 *     show({ mission, people, seed, onLaunch, onAbandon }),
 *     hide(),
 *   }
 *
 * Shown while mission.state is 'next'. people is the list of createPeople
 * (or the object that holds it). onLaunch() sends the next bird
 * ({ type: 'launch' }), onAbandon() leaves them there ({ type: 'abandon' });
 * main.js also binds them to Enter and R. container is the #screens element.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el, makeScreen } from './dom.js';
import { nextLine, washerFile } from '../mission/dossier.js';

/* 'One dead. One crawling.' */
export function countWords(people) {
  /* The washing machine, at real pace. */
  if (people.length === 0) return 'It is still there.';
  const n = { dead: 0, taken: 0, crawling: 0, left: 0 };
  for (const p of people) n[p.health === 'dead' ? 'dead' : p.captured ? 'taken' : p.health === 'wounded' ? 'crawling' : 'left'] += 1;
  if (n.left === people.length) return people.length === 1 ? 'He is still there.' : 'Both still there.';
  const word = (count, what) => (count === 0 ? [] : [`${count === 1 ? 'One' : 'Two'} ${what}.`]);
  return [...word(n.dead, 'dead'), ...word(n.taken, 'taken'), ...word(n.crawling, 'crawling'), ...word(n.left, 'left')].join(' ');
}

export function createNextBird(container) {
  const count = el('p', { className: 'count' });
  const line = el('p', { className: 'remark' });
  const label = el('span');
  const launch = el('button', { className: 'go' }, label, el('kbd', {}, 'ENTER'));
  const who = el('span');
  const leave = el('button', { className: 'go quiet' }, who, el('kbd', {}, 'R'));
  const screen = makeScreen(container, '', count, line, el('div', { className: 'choices' }, launch, leave));
  screen.panel.firstElementChild.remove();       // the plain menu heading
  screen.panel.classList.add('paper', 'slip');
  screen.panel.parentElement.classList.add('see-through');

  return {
    show({ mission, people, seed, onLaunch, onAbandon }) {
      const list = Array.isArray(people) ? people : people.list;
      count.textContent = countWords(list);
      line.textContent = list.length > 0 ? nextLine(mission.lastStrike, list, seed) : washerFile(seed).lost;
      const number = mission.birds.used + 1;
      label.textContent = mission.birds.total === Infinity ? `BIRD ${number}` : `BIRD ${number} OF ${mission.birds.total}`;
      who.textContent = list.length === 0 ? 'LEAVE IT' : list.filter((p) => p.health !== 'dead' && !p.captured).length > 1 ? 'LEAVE THEM' : 'LEAVE HIM';
      launch.onclick = () => onLaunch();
      leave.onclick = () => onAbandon();
      screen.show();
      launch.focus();
    },
    hide: screen.hide,
  };
}
