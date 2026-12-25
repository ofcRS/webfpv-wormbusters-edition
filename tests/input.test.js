/*
 * input.test.js: raw axis to stick maths, the calibration procedure, and
 * the keyboard sticks.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { normaliseCentred, normaliseThrottle, applyMapping, defaultMapping, loadMapping, saveMapping, validMapping } from '../src/input/mapping.js';
import { createCalibration } from '../src/input/calibration.js';
import { stepKeyboard, createKeyboard } from '../src/input/keyboard.js';

test('a centred axis maps each side by its own span', () => {
  const cal = { axis: 0, lo: -0.9, centre: 0.1, hi: 0.8 };
  expect(normaliseCentred(0.1, cal)).toBe(0);
  expect(normaliseCentred(0.8, cal)).toBe(1);
  expect(normaliseCentred(-0.9, cal)).toBe(-1);
  expect(normaliseCentred(0.45, cal)).toBeCloseTo(0.5, 12);
  expect(normaliseCentred(-0.4, cal)).toBeCloseTo(-0.5, 12);
  /* Past the recorded ends it clamps. */
  expect(normaliseCentred(1, cal)).toBe(1);
  expect(normaliseCentred(-1, cal)).toBe(-1);
});

test('a reversed axis has hi below lo', () => {
  const cal = { axis: 0, lo: 1, centre: 0, hi: -1 };
  expect(normaliseCentred(-1, cal)).toBe(1);
  expect(normaliseCentred(0.5, cal)).toBe(-0.5);
});

test('the deadband removes centre noise and keeps full travel', () => {
  const cal = { axis: 0, lo: -1, centre: 0, hi: 1 };
  expect(normaliseCentred(0.04, cal, 0.05)).toBe(0);
  expect(normaliseCentred(-0.04, cal, 0.05)).toBe(0);
  expect(normaliseCentred(1, cal, 0.05)).toBe(1);
  expect(normaliseCentred(0.525, cal, 0.05)).toBeCloseTo(0.5, 12);
});

test('a throttle that rests at -1 maps end to end, ignoring its centre', () => {
  const cal = { axis: 2, lo: -1, centre: 0, hi: 1 };
  expect(normaliseThrottle(-1, cal)).toBe(0);
  expect(normaliseThrottle(0, cal)).toBe(0.5);
  expect(normaliseThrottle(1, cal)).toBe(1);
  /* Short of the recorded ends, and reversed. */
  const worn = { axis: 2, lo: 0.96, centre: 0, hi: -0.98 };
  expect(normaliseThrottle(0.96, worn)).toBe(0);
  expect(normaliseThrottle(1, worn)).toBe(0);
  expect(normaliseThrottle(-0.98, worn)).toBe(1);
  expect(normaliseThrottle(-0.01, worn)).toBeCloseTo(0.5, 12);
});

test('applyMapping reads each channel from its own axis', () => {
  const m = defaultMapping(false);
  const out = applyMapping([0.5, -1, -1, 1], m, {});
  expect(out.roll).toBeCloseTo(0.495, 2);
  expect(out.pitch).toBe(-1);
  expect(out.throttle).toBe(0);
  expect(out.yaw).toBe(1);
  /* A standard gamepad: stick up is raw -1 and means more throttle. */
  const pad = applyMapping([0, -1, 0, -1], defaultMapping(true), {});
  expect(pad.throttle).toBe(1);
  expect(pad.pitch).toBe(-1);
  /* A device with too few axes flies centred with the throttle shut. */
  expect(applyMapping([0.3], m, {})).toEqual({ roll: expect.any(Number), pitch: 0, yaw: 0, throttle: 0 });
});

test('mappings are stored per device id and bad data is refused', () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  const id = 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)';
  expect(loadMapping(storage, id)).toBe(null);
  const m = defaultMapping(false);
  m.throttle.axis = 5;
  expect(saveMapping(storage, id, m)).toBe(true);
  expect(loadMapping(storage, id)).toEqual(m);
  expect(loadMapping(storage, 'Other pad')).toBe(null);
  data.set([...data.keys()][0], '{"roll":1}');
  expect(loadMapping(storage, id)).toBe(null);
  expect(validMapping({ ...m, yaw: { axis: 1, lo: 1, centre: 0, hi: 1 } })).toBe(false);
});

/*
 * A scripted radio: axes 0 roll, 1 pitch (forward is +), 2 throttle resting
 * at -1 and not springing back, 3 yaw REVERSED (right is -), plus two idle
 * switch axes. Ends fall a little short of 1, as real gimbals do.
 */
function runCalibration() {
  const cal = createCalibration();
  const axes = [0.01, -0.02, -0.98, 0.0, -1, 1];
  const hold = (seconds) => {
    for (let t = 0; t < seconds; t += 1 / 60) cal.update(axes, 1 / 60);
  };
  const move = (i, to) => {
    const from = axes[i];
    for (let k = 1; k <= 12; k += 1) {
      axes[i] = from + ((to - from) * k) / 12;
      cal.update(axes, 1 / 60);
    }
  };
  const steps = [cal.step];
  hold(1.2); steps.push(cal.step);
  move(2, 0.97); hold(0.7); steps.push(cal.step);
  move(3, -0.95); hold(0.7); steps.push(cal.step);
  move(3, 0); move(1, 0.96); hold(0.7); steps.push(cal.step);
  move(1, -0.02); move(0, 0.94); hold(0.7); steps.push(cal.step);
  /* Sweep: every stick to both ends, then back to rest. */
  move(0, -0.93); move(0, 0.94); move(0, 0.01);
  move(1, -0.97); move(1, 0.96); move(1, -0.02);
  move(3, 0.96); move(3, -0.95); move(3, 0);
  hold(0.5);
  expect(cal.step).toBe('sweep');
  move(2, -0.98);
  hold(1.2); steps.push(cal.step);
  return { cal, steps };
}

test('calibration finds each axis, its direction and its ends', () => {
  const { cal, steps } = runCalibration();
  expect(steps).toEqual(['rest', 'throttle', 'yaw', 'pitch', 'roll', 'sweep', 'done']);
  const m = cal.result();
  expect(validMapping(m)).toBe(true);
  expect(m.throttle.axis).toBe(2);
  expect(m.yaw.axis).toBe(3);
  expect(m.pitch.axis).toBe(1);
  expect(m.roll.axis).toBe(0);
  /* The throttle runs from its rest end to the top. */
  expect(m.throttle.lo).toBeCloseTo(-0.98, 6);
  expect(m.throttle.hi).toBeCloseTo(0.97, 6);
  /* Yaw is reversed: right (hi) is the negative end. */
  expect(m.yaw.hi).toBeCloseTo(-0.95, 6);
  expect(m.yaw.lo).toBeCloseTo(0.96, 6);
  /* Pitch: forward is nose down, so the forward end is lo. */
  expect(m.pitch.lo).toBeCloseTo(0.96, 6);
  expect(m.pitch.hi).toBeCloseTo(-0.97, 6);
  expect(m.roll.centre).toBeCloseTo(0.01, 6);

  /* And the mapping it produced flies the right way. */
  const at = (axes) => applyMapping(axes, m, {});
  expect(at([0.01, -0.02, -0.98, 0, -1, 1])).toEqual({ roll: 0, pitch: 0, yaw: 0, throttle: 0 });
  const full = at([0.94, -0.02, 0.97, 0, -1, 1]);
  expect(full.roll).toBeCloseTo(1, 9);
  expect(full.throttle).toBeCloseTo(1, 9);
  expect(full.pitch).toBe(0);
  expect(at([0.01, 0.96, -0.005, -0.95, -1, 1]).pitch).toBeCloseTo(-1, 9);
  expect(at([0.01, 0.96, -0.005, -0.95, -1, 1]).yaw).toBeCloseTo(1, 9);
  expect(at([0.01, 0.96, -0.005, -0.95, -1, 1]).throttle).toBeCloseTo(0.5, 6);
});

test('calibration waits: no result early, nothing from a still stick', () => {
  const cal = createCalibration();
  expect(cal.result()).toBe(null);
  expect(cal.confirm()).toBe(false);
  const axes = [0, 0, -1, 0];
  for (let i = 0; i < 600; i += 1) cal.update(axes, 1 / 60);
  expect(cal.step).toBe('throttle');
  /* A half push is not a push. */
  axes[2] = -0.6;
  for (let i = 0; i < 120; i += 1) cal.update(axes, 1 / 60);
  expect(cal.step).toBe('throttle');
  /* Fewer than four axes is not a stick device. */
  expect(createCalibration().update([0, 0], 5)).toBe('rest');
});

test('a pause lets go of the sticks and keeps the throttle; parking cuts it', () => {
  const on = {};
  const kb = createKeyboard({ addEventListener: (type, fn) => { on[type] = fn; } });
  const press = (code) => on.keydown({ code, preventDefault() {} });
  press('KeyW');
  press('ArrowUp');
  for (let i = 0; i < 40; i += 1) kb.sample(0.016);
  const { throttle } = kb.sample(0);
  expect(throttle).toBeGreaterThan(0.3);
  kb.release();
  expect(kb.sample(0)).toEqual({ roll: 0, pitch: 0, yaw: 0, throttle });
  /* W is up as far as the bird is concerned, and stays so. */
  expect(kb.sample(0.5).throttle).toBe(throttle);
  /* No time passes in a menu, whatever is held there. */
  press('KeyW');
  expect(kb.sample(0).throttle).toBe(throttle);
  kb.clear();
  expect(kb.sample(0).throttle).toBe(0);
});

test('keyboard sticks ease in, centre themselves, and the throttle stays', () => {
  const sticks = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  const held = new Set(['ArrowRight', 'ArrowUp', 'KeyD', 'KeyW']);
  stepKeyboard(sticks, held, 0.016);
  expect(sticks.roll).toBeGreaterThan(0);
  expect(sticks.roll).toBeLessThan(0.2);
  for (let i = 0; i < 60; i += 1) stepKeyboard(sticks, held, 0.016);
  expect(sticks.roll).toBeCloseTo(0.55, 6);
  expect(sticks.pitch).toBeCloseTo(-0.55, 6);
  expect(sticks.yaw).toBeCloseTo(0.55, 6);
  expect(sticks.throttle).toBeGreaterThan(0.4);
  const throttle = sticks.throttle;
  held.clear();
  for (let i = 0; i < 60; i += 1) stepKeyboard(sticks, held, 0.016);
  expect(sticks.roll).toBe(0);
  expect(sticks.pitch).toBe(0);
  expect(sticks.throttle).toBe(throttle);
  stepKeyboard(sticks, new Set(['KeyX']), 0.016);
  expect(sticks.throttle).toBe(0);
});
