/*
 * briefing.js: the screen before launch: the map, the order, the controls.
 *
 * INTERFACE (docs/interfaces.md, "Briefing and result screens")
 *
 *   createBriefing(container) -> {
 *     show({ mission, terrain, targets, seed, onLaunch }),
 *     hide(),
 *   }
 *
 * Shown while mission.state is 'briefing'. Calls onLaunch() when the player
 * accepts; main.js then sends the mission { type: 'launch' }. main.js also
 * calls onLaunch on Enter. container is the #screens element.
 *
 * Everything shown comes from mission.launch, mission.targetArea and
 * mission.brief; the targets array is not read, so the screen cannot give
 * a vehicle's position away.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el, makeScreen } from './dom.js';
import { drawBriefingMap } from './briefingmap.js';
import { TYPE_WORDS, compassPoint, pad } from './words.js';

const CONTROLS = [
  ['RADIO', 'throttle down, then raise it to arm'],
  ['W / S', 'throttle'],
  ['A / D', 'yaw'],
  ['ARROWS', 'pitch and roll'],
  ['SPACE', 'arm, disarm'],
  ['M', 'acro / angle'],
  ['ESC', 'pause, calibrate sticks'],
  ['R', 'abandon the flight'],
];

/* 'tank, 2 APCs' from ['tank', 'apc', 'apc']. */
function composition(types) {
  const counts = new Map();
  for (const t of types) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([type, n]) => {
    const words = TYPE_WORDS[type] ?? { one: type, many: `${type}s` };
    return n === 1 ? words.one : `${n} ${words.many}`;
  }).join(', ');
}

function rows(list, pairs) {
  list.replaceChildren(...pairs.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
}

export function createBriefing(container) {
  const canvas = el('canvas', { className: 'brief-map' });
  const stamp = el('p', { className: 'stamp' });
  const order = el('dl', { className: 'facts' });
  const text = el('p', { className: 'order-text' });
  const controls = el('dl', { className: 'facts keys' });
  rows(controls, CONTROLS);
  const launch = el('button', { className: 'go' }, 'LAUNCH', el('kbd', {}, 'ENTER'));
  const screen = makeScreen(
    container, 'Strike order',
    el('div', { className: 'sheet-body' },
      el('div', { className: 'map-frame' }, canvas),
      el('div', { className: 'orders' },
        stamp, order, text,
        el('h2', {}, 'Controls'), controls,
        launch)),
  );
  screen.panel.classList.add('sheet');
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
      const { brief, targetArea, launch: lp } = mission;
      stamp.textContent = `MISSION ${pad(seed, 6)} / ONE DRONE / ONE ATTEMPT`;
      const from = `${Math.abs(Math.round(lp.x))} m ${lp.x >= 0 ? 'N' : 'S'}, ${Math.abs(Math.round(lp.y))} m ${lp.y > 0 ? 'W' : 'E'} of map centre`;
      if (brief) {
        const many = brief.count > 1;
        rows(order, [
          ['TARGET', many ? `Convoy of ${brief.count}: ${composition(brief.types)}` : `Single ${composition(brief.types)}`],
          ['MOVING', `${compassPoint(brief.heading)} by road`],
          ['AREA', `${(brief.distance / 1000).toFixed(1)} km, bearing ${pad(Math.round(brief.bearing) % 360, 3)}`],
          ['RADIUS', `${targetArea.radius} m`],
          ['LAUNCH', `${from}, facing the area`],
        ]);
        text.textContent = `${many ? 'A convoy was' : 'A vehicle was'} reported on the road inside the marked area. `
          + `It will not be where the circle is centred. Find it, pick your angle, dive. `
          + `Any contact with a vehicle counts. Hitting the ground, a tree or a house ends the flight.`;
      } else {
        rows(order, [
          ['TARGET', 'None reported'],
          ['LAUNCH', from],
        ]);
        text.textContent = 'No roads, no traffic: nothing to strike on this map. Free flight. A crash still ends it.';
      }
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
