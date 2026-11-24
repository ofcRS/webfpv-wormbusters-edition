/*
 * pause.js: the pause menu.
 *
 *   createPauseMenu(container, { onResume, onCalibrate, onReset, onToggleMode })
 *     -> { show(info), hide() }
 * info: { device, mode } strings for the status lines.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el, makeScreen } from './dom.js';

export function createPauseMenu(container, actions) {
  const device = el('p', { className: 'dim' });
  const mode = el('button', { onclick: () => actions.onToggleMode() });
  const resume = el('button', { onclick: () => actions.onResume() }, 'Resume  [Esc]');
  const screen = makeScreen(
    container, 'Paused',
    device,
    resume,
    el('button', { onclick: () => actions.onCalibrate() }, 'Calibrate sticks'),
    mode,
    el('button', { onclick: () => actions.onReset() }, 'Reset drone  [R]'),
    el('p', { className: 'dim' }, 'Radio: throttle down, then raise it to launch. Keyboard: W/S throttle, A/D yaw, arrows pitch and roll, X cut throttle, Space arm or disarm.'),
  );
  return {
    show(info) {
      device.textContent = info.device;
      mode.textContent = `Flight mode: ${info.mode}  [M]`;
      screen.show();
      resume.focus();
    },
    hide: screen.hide,
  };
}
