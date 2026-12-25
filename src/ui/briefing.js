/*
 * briefing.js: the screen before launch: the map, the order, the controls.
 *
 * INTERFACE (docs/interfaces.md, "Briefing and result screens")
 *
 *   createBriefing(container) -> {
 *     show({ mission, terrain, seed, onLaunch }),
 *     hide(),
 *   }
 *
 * Shown while mission.state is 'briefing'. Calls onLaunch() when the player
 * accepts; main.js then sends the mission { type: 'launch' }. main.js also
 * calls onLaunch on Enter. container is the #screens element.
 *
 * Everything shown comes from mission.launch, mission.targetArea,
 * mission.brief and mission.birds. The hunt itself is never read, so the
 * screen cannot give anyone's position away.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el, makeScreen } from './dom.js';
import { drawBriefingMap } from './briefingmap.js';
import { whoWords, numberWord, compassPoint, metres, pad } from './words.js';

const CONTROLS = [
  ['W S', 'throttle'],
  ['A D', 'yaw'],
  ['ARROWS', 'pitch, roll'],
  ['SPACE', 'arm, disarm'],
  ['F', 'set it off'],
  ['T', 'thermal camera'],
  ['E', 'take a man who gives up'],
  ['M', 'acro, angle'],
  ['R', 'give the bird up'],
  ['ESC', 'pause, radio sticks'],
];

function rows(list, pairs) {
  list.replaceChildren(...pairs.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
}

export function createBriefing(container) {
  const canvas = el('canvas', { className: 'brief-map' });
  const number = el('p', { className: 'form-no' });
  const intel = el('p', { className: 'intel' });
  const order = el('dl', { className: 'form' });
  const controls = el('dl', { className: 'form keys' });
  rows(controls, CONTROLS);
  const launch = el('button', { className: 'go' }, 'LAUNCH', el('kbd', {}, 'ENTER'));
  const screen = makeScreen(
    container, 'Order',
    el('div', { className: 'paper map-sheet' }, canvas),
    el('div', { className: 'paper order-sheet' },
      number, intel, order,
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
    show({ mission, terrain, seed, onLaunch }) {
      const { brief, targetArea, birds } = mission;
      number.textContent = `Hunt ${pad(seed, 6)}`;
      intel.textContent = brief.intel;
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
