/*
 * result.js: the screen after the flight ends.
 *
 * INTERFACE (docs/interfaces.md, "Briefing and result screens")
 *
 *   createResult(container) -> {
 *     show({ result, seed, onRetry, onNewSeed }),
 *     hide(),
 *   }
 *
 * Shown while mission.state is 'result'. result is mission.result.
 * onRetry() restarts the same seed, onNewSeed() takes a new one; main.js
 * also binds them to R and N. container is the #screens element.
 *
 * STUB: prints the result object.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el, makeScreen } from './dom.js';

export function createResult(container) {
  const text = el('p');
  const retry = el('button', {}, 'Retry this map  [R]');
  const fresh = el('button', {}, 'New map  [N]');
  const screen = makeScreen(container, 'Result', text, retry, fresh);
  return {
    show({ result, seed, onRetry, onNewSeed }) {
      text.textContent = `${result && result.hit ? 'HIT' : 'MISS'}  seed ${seed}  ${JSON.stringify(result)}`;
      retry.onclick = () => onRetry();
      fresh.onclick = () => onNewSeed();
      screen.show();
    },
    hide: screen.hide,
  };
}
