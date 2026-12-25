/*
 * briefing.js: the full order before launch: the map, the order, the
 * controls. For the open hunt and for any sortie flown at real pace;
 * start.js shows it, or its own slip of paper.
 *
 * INTERFACE (docs/interfaces.md, "Briefing and result screens")
 *
 *   createBriefing(container, settings?) -> {
 *     show({ mission, terrain, seed, onLaunch, level, levels, progress, onPick }),
 *     hide(),
 *   }
 * With settings the order has the three choices on it, and with levels the
 * strip of sorties lies above; without them neither is there.
 *
 * Shown while mission.state is 'briefing'. Calls onLaunch() when the player
 * accepts; main.js then sends the mission { type: 'launch' }. main.js also
 * calls onLaunch on Enter. container is the #screens element.
 *
 * Everything shown comes from mission.launch, mission.targetArea,
 * mission.brief, mission.birds and the level's number and title. The hunt itself is never read, so the
 * screen cannot give anyone's position away.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el, makeScreen } from './dom.js';
import { drawBriefingMap } from './briefingmap.js';
import { createChoices } from './choices.js';
import { createCoupons } from './coupons.js';
import { whoWords, numberWord, compassPoint, metres, pad } from './words.js';
import { levelWords } from '../mission/dossier.js';

const REST = [
  ['F', 'set it off'],
  ['T', 'thermal camera'],
  ['E', 'take him'],
  ['M', 'flight mode'],
  ['R', 'give it up'],
  ['ESC', 'pause, radio'],
];
const CONTROLS = [['W S', 'throttle'], ['A D', 'yaw'], ['ARROWS', 'pitch, roll'], ['SPACE', 'arm, disarm'], ...REST];
const ASSISTED = [['W S', 'up, down'], ['A D', 'turn'], ['ARROWS', 'fly'], ['SPACE', 'fly at him'], ...REST];

function rows(list, pairs) {
  list.replaceChildren(...pairs.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
}

export function createBriefing(container, settings = null) {
  const coupons = createCoupons();
  const canvas = el('canvas', { className: 'brief-map' });
  const number = el('p', { className: 'form-no' });
  const intel = el('p', { className: 'intel' });
  const order = el('dl', { className: 'form' });
  const controls = el('dl', { className: 'form keys' });
  /* A bird that starts in the air is armed, and stays so. */
  let inAir = false;
  const showKeys = (flight) => {
    if (flight === 'assisted') rows(controls, ASSISTED);
    else rows(controls, CONTROLS.filter(([key]) => !(inAir && key === 'SPACE')));
  };
  showKeys(null);
  settings?.subscribe((s) => showKeys(s.flight));
  const launch = el('button', { className: 'go' }, 'LAUNCH', el('kbd', {}, 'ENTER'));
  const screen = makeScreen(
    container, 'Order',
    coupons.el,
    el('div', { className: 'paper map-sheet' }, canvas),
    el('div', { className: 'paper order-sheet' },
      number, intel, order,
      ...(settings ? [createChoices(settings)] : []),
      el('h2', {}, 'If nobody showed you'), controls,
      launch),
  );
  screen.panel.classList.add('desk', 'briefing');
  screen.panel.parentElement.classList.add('opaque');

  let shown = null;
  function draw() {
    if (!shown) return;
    const side = Math.max(64, Math.round(canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 2)));
    canvas.width = side;
    canvas.height = side;
    drawBriefingMap(canvas, shown);
  }
  window.addEventListener('resize', draw);

  return {
    show({ mission, terrain, seed, onLaunch, level = null, levels = null, progress = null, onPick }) {
      const { brief, targetArea, birds } = mission;
      const at = levels ? levels.findIndex((l) => l.id === level?.id) : -1;
      number.textContent = at >= 0 ? `Sortie ${at + 1} of ${levels.length}, ${levelWords(level.id).title}` : `Hunt ${pad(seed, 6)}`;
      coupons.el.hidden = !levels;
      if (levels) coupons.show({ levels, current: at >= 0 ? level.id : 'open', progress, onPick });
      inAir = Boolean(mission.launch.air);
      showKeys(settings?.values.flight);
      intel.textContent = at >= 0 ? levelWords(level.id).order : brief.intel;
      rows(order, [
        ['Who', whoWords(brief.kind, brief.count)],
        ['Where', `${metres(brief.distance)} ${compassPoint(brief.bearing)}, bearing ${pad(Math.round(brief.bearing) % 360, 3)}`],
        ['Circle', `${targetArea.radius} m, drawn by hand`],
        ['Birds', numberWord(birds?.total ?? 3)],
      ]);
      launch.onclick = () => onLaunch();
      screen.show();
      shown = { terrain, mission };
      draw();
      launch.focus();
    },
    hide() {
      shown = null;
      screen.hide();
    },
  };
}
