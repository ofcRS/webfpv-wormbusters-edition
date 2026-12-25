/*
 * start.js: what is on the screen before a sortie. One key from here to
 * flying.
 *
 *   createStart(container, settings) -> {
 *     show({ mission, terrain, seed, level, levels, progress, onLaunch, onPick }),
 *     hide(),
 *   }
 *
 * Shown while mission.state is 'briefing'. level is the sortie in hand
 * (LEVELS or openLevel of src/mission/ladder.js), levels is LEVELS, progress
 * createProgress's, settings createSettings'. onLaunch() is FLY, also Enter
 * in main.js; onPick(id) wants another sortie, or 'open'.
 *
 * A sortie of the ladder in quick pace gets a slip of paper beside the live
 * picture: the drone hangs in the air already, so the picture has to be
 * drawn behind this, with the display off and no static. The left two fifths
 * and a strip along the top are covered; what the camera looks at stays
 * free. The open hunt, and any sortie in real pace, gets the whole order
 * with its map (briefing.js). show decides, so whoever changes the pace in
 * between has to call it again, with the mission for that pace.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el, makeScreen } from './dom.js';
import { createBriefing } from './briefing.js';
import { createChoices } from './choices.js';
import { createCoupons } from './coupons.js';
import { washerMugshot } from './mugshot.js';
import { numberWord, clock, whereWords } from './words.js';
import { levelWords } from '../mission/dossier.js';

function bestWords(best) {
  return `${best.birds === 1 ? 'one bird' : `${numberWord(best.birds)} birds`}, ${clock(best.seconds)}`;
}

function createSlip(container, settings) {
  const coupons = createCoupons();
  const number = el('p', { className: 'form-no' });
  const title = el('h2', { className: 'sortie' });
  const order = el('p', { className: 'intel' });
  const facts = el('dl', { className: 'form' });
  const fly = el('button', { className: 'go' }, 'FLY', el('kbd', {}, 'ENTER'));
  const mugshot = el('div', { className: 'photo mugshot' }, washerMugshot());
  const screen = makeScreen(
    container, 'Sortie',
    coupons.el,
    el('div', { className: 'paper start-sheet' }, mugshot, number, title, order, facts, createChoices(settings, { notes: true }), fly),
  );
  screen.panel.classList.add('desk', 'start');
  screen.panel.parentElement.classList.add('beside');

  /* Whoever wants nobody to say anything gets it in writing. */
  let where = '';
  const whereRow = [el('dt', {}, 'Where'), el('dd')];
  const showWhere = (s) => {
    whereRow[1].textContent = where;
    for (const e of whereRow) e.hidden = s.help !== 'off';
  };
  settings.subscribe(showWhere);

  return {
    show({ mission, level, levels, progress, onLaunch, onPick }) {
      const words = levelWords(level.id);
      const at = levels.findIndex((l) => l.id === level.id);
      const best = progress?.best(level.id);
      number.textContent = `Sortie ${at + 1} of ${levels.length}`;
      title.textContent = words.title;
      order.textContent = words.order;
      mugshot.hidden = level.target !== 'washer';
      order.classList.toggle('beside-photo', !mugshot.hidden);
      facts.replaceChildren(...[
        ['New', words.adds],
        ['Birds', numberWord(mission.birds.total)],
        ...(best ? [['Best', bestWords(best)]] : []),
      ].flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]), ...whereRow);
      where = whereWords(mission.brief);
      showWhere(settings.values);
      coupons.show({ levels, current: level.id, progress, onPick });
      fly.onclick = () => onLaunch();
      screen.show();
      fly.focus();
    },
    hide: screen.hide,
  };
}

export function createStart(container, settings) {
  const slip = createSlip(container, settings);
  const order = createBriefing(container, settings);
  return {
    show(options) {
      const ladder = options.levels.some((l) => l.id === options.level.id);
      const use = ladder && settings.values.pace === 'quick' ? slip : order;
      (use === slip ? order : slip).hide();
      use.show(options);
    },
    hide() {
      slip.hide();
      order.hide();
    },
  };
}
