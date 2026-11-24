/*
 * calibrate.js: the stick calibration screen. Draws the procedure in
 * src/input/calibration.js and hands back the finished mapping.
 *
 *   createCalibrateScreen(container, { onDone(mapping), onCancel })
 *     -> { show(deviceName), update(rawAxes, dt), hide() }
 * update runs every frame while shown; rawAxes is null with no device.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el, makeScreen } from './dom.js';
import { createCalibration, CAL_STEPS } from '../input/calibration.js';

export function createCalibrateScreen(container, actions) {
  const device = el('p', { className: 'dim' });
  const stepLine = el('p', { className: 'dim' });
  const prompt = el('p');
  const fill = el('i');
  const axes = el('div', { className: 'axes dim' });
  const done = el('button', { onclick: () => cal && cal.confirm() }, 'Done');
  const screen = makeScreen(
    container, 'Calibrate sticks',
    device, stepLine, prompt, el('div', { className: 'bar' }, fill), axes, done,
    el('button', { onclick: () => actions.onCancel() }, 'Cancel  [Esc]'),
  );
  let cal = null;
  let finished = false;

  return {
    show(deviceName) {
      cal = createCalibration();
      finished = false;
      device.textContent = deviceName;
      screen.show();
    },
    update(rawAxes, dt) {
      if (!cal || finished) return;
      if (!rawAxes) {
        prompt.textContent = 'No radio or gamepad seen. Connect it in USB joystick mode and move a stick.';
        stepLine.textContent = '';
        axes.textContent = '';
        done.style.display = 'none';
        return;
      }
      const step = cal.update(rawAxes, dt);
      const n = CAL_STEPS.indexOf(step) + 1;
      stepLine.textContent = `Step ${Math.min(n, CAL_STEPS.length - 1)} of ${CAL_STEPS.length - 1}`;
      prompt.textContent = cal.prompt;
      fill.style.width = `${Math.round(cal.hold * 100)}%`;
      done.style.display = step === 'sweep' ? '' : 'none';
      axes.textContent = Array.from(rawAxes, (v, i) => `a${i} ${v >= 0 ? '+' : ''}${v.toFixed(2)}`).join('   ');
      if (step === 'done') {
        finished = true;
        actions.onDone(cal.result());
      }
    },
    hide() {
      cal = null;
      screen.hide();
    },
  };
}
