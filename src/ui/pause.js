/*
 * pause.js: the pause menu: the same paper as every other sheet, with the
 * settings on it as they stand on the start screen, and under them how the
 * picture looks and what the sticks do.
 *
 *   createPauseMenu(container, { onResume, onCalibrate, onReset, onOrders }, settings)
 *     -> { show(info), hide() }
 * info: { device, pace }: a string for the status line, and the pace of the
 * sortie in the air, which a change does not touch. onReset() gives this bird
 * up; onOrders() goes back to the start screen, and without it that button
 * is left out.
 * settings: from src/ui/settings.js (createSettings). The form
 * changes it directly and whoever subscribed to it applies the change, so
 * the menu needs no callbacks for them.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el, makeScreen } from './dom.js';
import { createChoices, createForm } from './choices.js';
import { TILT_MIN_DEG, TILT_MAX_DEG, TILT_STEP_DEG } from './settings.js';

/* Which keys the pause menu reminds of, by what flies the drone. */
const REST = 'F sets it off, T thermal, E takes a man who has his hands up. He will wait; he has nowhere to be.';
const REMINDER = {
  assisted: `Arrows fly, W/S up and down, A/D turn. Let go and it stops. Brackets round him: hold Space. ${REST}`,
  angle: `Arrows tilt it, let go and it levels. Tap W or S for height, A/D turn. ${REST}`,
  other: `Radio: throttle down, then raise it to launch. Keyboard: W/S throttle, A/D yaw, arrows pitch and roll, X cut throttle, Space arm or disarm. ${REST}`,
};

const PICTURE = [
  { key: 'videoLook', label: 'Video look', values: [true, false], words: { true: 'analog', false: 'clean' } },
  /* The shape only applies to the analog picture. */
  { key: 'letterbox', label: 'Picture', values: [true, false], words: { true: '4:3', false: 'whole window' }, off: (s) => !s.videoLook },
  { key: 'sound', label: 'Sound', values: [true, false], words: { true: 'on', false: 'off' } },
];

const option = (text, title, onclick) => el('button', { type: 'button', className: 'option', title, onclick }, text);

/* The camera's tilt goes up and down in steps. */
function tiltRow(settings) {
  const step = (by) => () => settings.set({ cameraTiltDeg: settings.values.cameraTiltDeg + by });
  const less = option('less', 'Less camera tilt', step(-TILT_STEP_DEG));
  const more = option('more', 'More camera tilt', step(TILT_STEP_DEG));
  const degrees = el('span', { className: 'degrees' });
  settings.subscribe((s) => {
    degrees.textContent = `${s.cameraTiltDeg} degrees`;
    less.disabled = s.cameraTiltDeg <= TILT_MIN_DEG;
    more.disabled = s.cameraTiltDeg >= TILT_MAX_DEG;
  });
  return [el('dt', {}, 'Camera tilt'), el('dd', {}, el('div', { className: 'options' }, less, degrees, more))];
}

export function createPauseMenu(container, actions, settings) {
  /* The pace of the sortie in the air. */
  let pace = null;
  const choices = createChoices(settings, {
    notes: true, remark: (key, value) => (key === 'pace' && pace !== null && pace !== value ? 'From the next sortie on.' : null),
  });
  const picture = createForm(settings, PICTURE);
  const device = el('dd');
  picture.append(
    ...tiltRow(settings),
    el('dt', {}, 'Sticks'), el('dd', {}, el('div', { className: 'options' }, option('Calibrate sticks', '', () => actions.onCalibrate()))),
    el('dt', {}, 'Radio'), device,
  );
  const reminder = el('p', { className: 'reminder' });
  settings.subscribe((s) => { reminder.textContent = REMINDER[s.flight] ?? REMINDER.other; });
  const go = (label, key, className, onclick) => el('button', { className: `go ${className}`, onclick }, label, ...(key ? [el('kbd', {}, key)] : []));
  const resume = go('RESUME', 'ESC', 'first', () => actions.onResume());
  const screen = makeScreen(
    container, 'Paused',
    el('div', { className: 'paper pause-sheet' },
      el('h2', { className: 'sortie' }, 'Paused'),
      resume,
      choices,
      el('div', { className: 'choices' },
        go('GIVE THIS BIRD UP', 'R', 'quiet', () => actions.onReset()),
        ...(actions.onOrders ? [go('ANOTHER SORTIE', '', 'quiet', () => actions.onOrders())] : [])),
      el('h3', {}, 'Picture and sticks'),
      picture,
      reminder),
  );
  screen.panel.classList.add('desk', 'pause');
  return {
    show(info) {
      device.textContent = info.device;
      pace = info.pace ?? null;
      choices.redraw();
      screen.show();
      resume.focus();
    },
    hide: screen.hide,
  };
}
