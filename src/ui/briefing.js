/*
 * briefing.js: the screen before launch.
 *
 * INTERFACE (docs/interfaces.md, "Briefing and result screens")
 *
 *   createBriefing(container) -> {
 *     show({ mission, terrain, targets, seed, onLaunch }),
 *     hide(),
 *   }
 *
 * Shown while mission.state is 'briefing'. Call onLaunch() when the player
 * accepts; main.js then sends the mission { type: 'launch' }. main.js also
 * calls onLaunch on Enter. container is the #screens element.
 *
 * STUB: a line of text and a button. The real one draws the top-down map
 * with mission.launch and mission.targetArea.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el, makeScreen } from './dom.js';

export function createBriefing(container) {
  const text = el('p');
  const launch = el('button', {}, 'Launch  [Enter]');
  const screen = makeScreen(container, 'Briefing', text, launch);
  return {
    show({ seed, onLaunch }) {
      text.textContent = `Map seed ${seed}.`;
      launch.onclick = () => onLaunch();
      screen.show();
    },
    hide: screen.hide,
  };
}
