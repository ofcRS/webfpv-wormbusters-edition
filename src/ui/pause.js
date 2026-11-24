/*
 * pause.js: the pause menu, with the picture settings.
 *
 *   createPauseMenu(container, { onResume, onCalibrate, onReset, onToggleMode }, settings)
 *     -> { show(info), hide() }
 * info: { device, mode } strings for the status lines.
 * settings: from src/ui/settings.js (createSettings). The picture rows
 * change it directly and whoever subscribed to it applies the change, so
 * the menu needs no callbacks for them. Without it the rows are left out.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el, makeScreen } from './dom.js';
import { TILT_MIN_DEG, TILT_MAX_DEG, TILT_STEP_DEG } from './settings.js';

/* The video look, picture shape and camera tilt rows. */
function pictureRows(settings) {
  if (!settings) return [];
  const look = el('button', { onclick: () => settings.set({ videoLook: !settings.values.videoLook }) });
  const shape = el('button', { onclick: () => settings.set({ letterbox: !settings.values.letterbox }) });
  const tilt = el('span');
  const step = (by) => () => settings.set({ cameraTiltDeg: settings.values.cameraTiltDeg + by });
  const less = el('button', { onclick: step(-TILT_STEP_DEG), title: 'Less camera tilt' }, '-');
  const more = el('button', { onclick: step(TILT_STEP_DEG), title: 'More camera tilt' }, '+');
  settings.subscribe((s) => {
    look.textContent = `Video look: ${s.videoLook ? 'Analog' : 'Clean'}`;
    shape.textContent = `Picture shape: ${s.letterbox ? '4:3' : 'Fill window'}`;
    /* The shape only applies to the analog picture. */
    shape.disabled = !s.videoLook;
    tilt.textContent = `Camera tilt: ${s.cameraTiltDeg} degrees`;
    less.disabled = s.cameraTiltDeg <= TILT_MIN_DEG;
    more.disabled = s.cameraTiltDeg >= TILT_MAX_DEG;
  });
  return [look, shape, el('div', { className: 'setting-row' }, tilt, less, more)];
}

export function createPauseMenu(container, actions, settings) {
  const device = el('p', { className: 'dim' });
  const mode = el('button', { onclick: () => actions.onToggleMode() });
  const resume = el('button', { onclick: () => actions.onResume() }, 'Resume  [Esc]');
  const screen = makeScreen(
    container, 'Paused',
    device,
    resume,
    el('button', { onclick: () => actions.onCalibrate() }, 'Calibrate sticks'),
    mode,
    ...pictureRows(settings),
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
