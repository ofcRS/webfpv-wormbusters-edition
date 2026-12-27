/*
 * input.test.js: raw axis to stick maths, the calibration procedure, and
 * the keyboard sticks.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { normaliseCentred, normaliseThrottle, applyMapping, deadenMiddle, defaultMapping, loadMapping, saveMapping, validMapping } from '../src/input/mapping.js';
import { createCalibration } from '../src/input/calibration.js';
import { stepKeyboard, createKeyboard, HOVER_THROTTLE } from '../src/input/keyboard.js';
import { gamepadName } from '../src/input/gamepad.js';
import { createInput } from '../src/input/input.js';
import { createFlight, makeTelemetry } from '../src/sim/flight.js';
import { loadTestSim } from './helpers.js';

test('a device has the same name in Chrome and in Firefox', () => {
  for (const id of ['Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)', '1209-4f54-Radiomaster Pocket Joystick']) {
    expect(gamepadName({ id })).toBe('Radiomaster Pocket Joystick');
  }
});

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
  /* Forward is raw +1, so -1 is the stick pulled back: nose up. */
  expect(out.pitch).toBe(1);
  expect(out.throttle).toBe(0);
  expect(out.yaw).toBe(1);
  /* A standard gamepad: stick up is raw -1 and means more throttle. */
  const pad = applyMapping([0, -1, 0, -1], defaultMapping(true), {});
  expect(pad.throttle).toBe(1);
  expect(pad.pitch).toBe(-1);
  /* A device with too few axes flies centred with the throttle shut. */
  expect(applyMapping([0.3], m, {})).toEqual({ roll: expect.any(Number), pitch: 0, yaw: 0, throttle: 0 });
});

/* A radio nobody has calibrated, EdgeTX as a USB joystick: roll, pitch,
 * throttle, yaw, and pushing a stick away or to the right is raw +1. */
test('an uncalibrated radio flies the way its sticks are pushed', async () => {
  const flight = createFlight(await loadTestSim());
  flight.load({ size: 4000, heightAt: () => 0, roads: [], trees: [], houses: [] });
  const fly = (axes) => {
    const pad = { id: 'radio', connected: true, mapping: '', axes: [0, 0, -0.3, 0] };
    const input = createInput({
      target: { addEventListener() {} },
      storage: { getItem: () => null, setItem() {} },
      nav: { getGamepads: () => [pad] },
    });
    input.sample(0.016);
    flight.spawn({ x: 0, y: 0, yaw: 0 }, { air: { altitude: 60 } });
    pad.axes = axes;
    for (let ms = 0; ms < 160; ms += 16) flight.advance(16, input.sample(0.016));
    return flight.telemetry(makeTelemetry());
  };
  expect(fly([0, 0.5, -0.3, 0]).pitch).toBeLessThan(-0.05);
  expect(fly([0, -0.5, -0.3, 0]).pitch).toBeGreaterThan(0.05);
  expect(fly([0.5, 0, -0.3, 0]).roll).toBeGreaterThan(0.05);
  expect(fly([-0.5, 0, -0.3, 0]).roll).toBeLessThan(-0.05);
  /* Heading counts anticlockwise. */
  const heading = (axes) => Math.sin(fly(axes).heading);
  expect(heading([0, 0, -0.3, 0.5])).toBeLessThan(-0.05);
  expect(heading([0, 0, -0.3, -0.5])).toBeGreaterThan(0.05);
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

test('a pause centres the sticks and keeps the throttle; parking cuts it', () => {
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
  /* No time passes in a menu, whatever is held there: not even the cut. */
  press('KeyX');
  expect(kb.sample(0).throttle).toBe(throttle);
  on.keyup({ code: 'KeyX' });
  kb.clear();
  expect(kb.sample(0).throttle).toBe(0);
});

test('a key held through a pause or a lost bird still flies the next one', () => {
  const on = {};
  const kb = createKeyboard({ addEventListener: (type, fn) => { on[type] = fn; } });
  const press = (code) => on.keydown({ code, preventDefault() {} });
  press('ArrowUp');
  press('KeyD');
  kb.sample(0.2);
  kb.release();
  expect(kb.sample(0).pitch).toBe(0);
  expect(kb.sample(0.2).pitch).toBeLessThan(0);
  kb.release();
  kb.clear({ air: true });
  expect(kb.down).toBe(true);
  expect(kb.sample(0.2).throttle).toBe(HOVER_THROTTLE);
  expect(kb.sample(0.2).pitch).toBeLessThan(0);
  expect(kb.sample(0.2).yaw).toBeGreaterThan(0);
  /* Pressed in between counts as well, and letting go ends it. */
  on.keyup({ code: 'ArrowUp' });
  on.keyup({ code: 'KeyD' });
  expect(kb.down).toBe(false);
  expect(kb.sample(0.5)).toMatchObject({ pitch: 0, yaw: 0 });
  /* So does the window losing the keyboard. */
  press('ArrowUp');
  on.blur();
  expect(kb.sample(0.5).pitch).toBe(0);
});

test('touched: whether anybody has done anything with this bird', () => {
  const on = {};
  const pads = [];
  const input = createInput({
    target: { addEventListener: (type, fn) => { on[type] = fn; } },
    storage: { getItem: () => null, setItem() {} },
    nav: { getGamepads: () => pads },
  });
  input.clear({ air: true });
  input.sample(0.016);
  expect(input.touched).toBe(false);
  /* Pressed and let go between two frames is a touch. */
  on.keydown({ code: 'ArrowUp', preventDefault() {} });
  on.keyup({ code: 'ArrowUp' });
  input.sample(0.016);
  expect(input.touched).toBe(true);
  input.clear({ air: true });
  input.sample(0.016);
  expect(input.touched).toBe(false);
  /* A key that is still down from the bird before is one at once. */
  on.keydown({ code: 'ArrowUp', preventDefault() {} });
  input.clear({ air: true });
  input.sample(0.016);
  expect(input.touched).toBe(true);
  on.keyup({ code: 'ArrowUp' });

  /* A radio that lies there is not; one whose stick moves is. */
  pads.push({ id: 'radio', connected: true, mapping: '', axes: [0, 0, -1, 0] });
  input.clear({ air: true });
  input.sample(0.016);
  expect([input.source, input.touched]).toEqual(['gamepad', false]);
  pads[0].axes = [0.5, 0, -1, 0];
  input.sample(0.016);
  expect(input.touched).toBe(true);
});

/* Chrome hands out a new snapshot every time, and shows a radio only once
 * something on it has moved. */
function withRadio(axes) {
  const on = {};
  const pads = [];
  const pad = { id: 'radio', connected: true, mapping: '', axes };
  const input = createInput({
    target: { addEventListener: (type, fn) => { on[type] = fn; } },
    storage: { getItem: () => null, setItem() {} },
    nav: { getGamepads: () => pads.map((p) => ({ ...p, axes: [...p.axes] })) },
  });
  const key = (code) => on.keydown({ code, preventDefault() {} });
  return { input, pad, pads, key };
}

test('a switch is no reason to fly the radio, a stick is', () => {
  const { input, pad, pads, key } = withRadio([0, 0, -1, 0, -1, -1]);
  pads.push(pad);
  input.sample(0.016);
  expect(input.stickAxes).toEqual([0, 1, 3, 2]);
  expect(input.stickAxes).toBe(input.stickAxes);
  key('ArrowUp');
  input.sample(0.016);
  expect(input.source).toBe('keyboard');
  for (const to of [0, 1, -1]) {
    pad.axes[4] = to;
    pad.axes[5] = -to;
    input.sample(0.016);
    expect(input.source).toBe('keyboard');
  }
  pad.axes[1] = 0.2;
  input.sample(0.016);
  expect(input.source).toBe('gamepad');
  pads.length = 0;
  input.sample(0.016);
  expect([input.source, input.stickAxes]).toEqual(['keyboard', null]);
});

test('a radio that shows up in the middle of a flight on the keyboard waits for a stick', () => {
  const { input, pad, pads, key } = withRadio([0, 0, 0, 0, 1, 0]);
  input.clear({ air: true });
  key('ArrowUp');
  input.sample(0.016);
  pads.push(pad);
  input.sample(0.016);
  expect(input.source).toBe('keyboard');
  /* Its first real report: the throttle lies at the bottom, and always did. */
  pad.axes = [0.0005, 0.0005, -1, 0.0005, 1, -1];
  input.sample(0.016);
  expect(input.source).toBe('keyboard');
  pad.axes[2] = -0.8;
  input.sample(0.016);
  expect(input.source).toBe('gamepad');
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

test('assisted keys: W and S are held commands, and let go means hold', () => {
  const on = {};
  const kb = createKeyboard({ addEventListener: (type, fn) => { on[type] = fn; } });
  const press = (code) => on.keydown({ code, preventDefault() {} });
  const wait = (seconds) => { for (let t = 0; t < seconds; t += 0.016) kb.sample(0.016); return kb.sample(0); };
  kb.setAssisted(true);
  expect(wait(0.1).throttle).toBe(0.5);
  press('KeyW');
  press('ArrowUp');
  expect(wait(0.3)).toMatchObject({ throttle: 1, pitch: -1 });
  on.keyup({ code: 'KeyW' });
  on.keyup({ code: 'ArrowUp' });
  expect(wait(0.3)).toMatchObject({ throttle: 0.5, pitch: 0 });
  press('KeyS');
  expect(wait(0.3).throttle).toBe(0);
  /* Neither a pause nor a new bird leaves a command behind. */
  on.keyup({ code: 'KeyS' });
  kb.release();
  expect(kb.sample(0).throttle).toBe(0.5);
  kb.clear();
  expect(kb.sample(0).throttle).toBe(0.5);
  /* Back to a real throttle in the air: about hover, and it stays. */
  kb.setAssisted(false);
  expect(wait(0.5).throttle).toBe(HOVER_THROTTLE);
  kb.clear();
  expect(kb.sample(0).throttle).toBe(0);
  kb.clear({ air: true });
  expect(kb.sample(0).throttle).toBe(HOVER_THROTTLE);
});

test('assisted radio: a dead band about the middle, full travel, no step', () => {
  expect(deadenMiddle(0.5)).toBe(0.5);
  expect(deadenMiddle(0.57)).toBe(0.5);
  expect(deadenMiddle(0.43)).toBe(0.5);
  expect(deadenMiddle(0)).toBe(0);
  expect(deadenMiddle(1)).toBe(1);
  expect(deadenMiddle(0.581)).toBeCloseTo(0.5, 2);

  const pad = { id: 'radio', connected: true, mapping: '', axes: [0, 0, 0.1, 0] };
  const input = createInput({
    target: { addEventListener() {} },
    storage: { getItem: () => null, setItem() {} },
    nav: { getGamepads: () => [pad] },
  });
  expect(input.sample(0.016).throttle).toBeCloseTo(0.55, 9);
  input.setAssisted(true);
  expect(input.sample(0.016).throttle).toBe(0.5);
  pad.axes = [0, 0, 1, 0];
  expect(input.sample(0.016).throttle).toBe(1);
});

test('a bird that starts in the air: the throttle stick works at once, from hover, wherever it lies', () => {
  const pad = { id: 'radio', connected: true, mapping: '', axes: [0, 0, -1, 0] };
  const input = createInput({
    target: { addEventListener() {} },
    storage: { getItem: () => null, setItem() {} },
    nav: { getGamepads: () => [pad] },
  });
  /* stick 0..1 */
  const throttle = (stick) => { pad.axes = [0, 0, stick * 2 - 1, 0]; return input.sample(0.016).throttle; };
  expect(throttle(0)).toBe(0);
  for (const from of [0, 0.2, 0.33, 0.6, 1]) {
    throttle(from);
    input.clear({ air: true });
    /* A stick that lies still, or trembles, flies hover and is not a touch. */
    for (const noise of [0, 0.002, -0.002, 0.001]) expect(throttle(Math.min(1, Math.max(0, from + noise)))).toBe(HOVER_THROTTLE);
    expect(input.touched).toBe(false);
    /* Never the wrong way, never a jump, and at the end it is where it says. */
    let last = HOVER_THROTTLE;
    const steps = 50;
    for (let i = 1; i <= steps && from < 1; i += 1) {
      const now = throttle(from + ((1 - from) * i) / steps);
      expect(now).toBeGreaterThanOrEqual(last);
      expect(now - last).toBeLessThan(0.1);
      last = now;
    }
    if (from < 1) expect(last).toBeCloseTo(1, 6);
    if (from < 1) expect(input.touched).toBe(true);
    throttle(from);
    input.clear({ air: true });
    throttle(from);
    last = HOVER_THROTTLE;
    for (let i = 1; i <= steps && from > 0; i += 1) {
      const now = throttle(from * (1 - i / steps));
      expect(now).toBeLessThanOrEqual(last);
      expect(last - now).toBeLessThan(0.1);
      last = now;
    }
    if (from > 0) expect(last).toBeCloseTo(0, 6);
  }
  /* Once they have met the stick is the throttle. */
  expect(throttle(0.4)).toBeCloseTo(0.4, 6);
  /* A bird on the ground wants the real one. */
  input.clear({ air: true });
  input.clear();
  expect(throttle(0.1)).toBeCloseTo(0.1, 6);
});

test('the first word of a radio is no move of its throttle', () => {
  const pad = { id: 'radio', connected: true, mapping: '', axes: [0, 0, 0, 0] };
  const input = createInput({ target: { addEventListener() {} }, storage: { getItem: () => null, setItem() {} }, nav: { getGamepads: () => [pad] } });
  input.clear({ air: true });
  expect(input.sample(0.016).throttle).toBe(HOVER_THROTTLE);
  pad.axes = [0.0005, 0.0005, -1, 0.0005];
  expect(input.sample(0.016).throttle).toBe(HOVER_THROTTLE);
  expect(input.touched).toBe(false);
});

test('a key tapped between two frames still counts, once', () => {
  const on = {};
  const kb = createKeyboard({ addEventListener: (type, fn) => { on[type] = fn; } });
  const tap = (code) => { on.keydown({ code, preventDefault() {} }); on.keyup({ code }); };
  kb.clear({ air: true });
  tap('KeyX');
  expect(kb.sample(0.016).throttle).toBe(0);
  tap('KeyW');
  const once = kb.sample(0.016).throttle;
  expect(once).toBeGreaterThan(0);
  expect(kb.sample(0.016).throttle).toBe(once);
  /* Not one from a menu, nor one from before the next bird. */
  tap('KeyW');
  kb.sample(0);
  expect(kb.sample(0.016).throttle).toBe(once);
  tap('KeyX');
  kb.clear({ air: true });
  expect(kb.sample(0.016).throttle).toBe(HOVER_THROTTLE);
});

test('gentle throttle keys: a tap is a nudge', () => {
  const on = {};
  const kb = createKeyboard({ addEventListener: (type, fn) => { on[type] = fn; } });
  const tap = () => {
    kb.clear({ air: true });
    on.keydown({ code: 'KeyW', preventDefault() {} });
    kb.sample(0.2);
    on.keyup({ code: 'KeyW' });
    return kb.sample(0).throttle - HOVER_THROTTLE;
  };
  const plain = tap();
  kb.setGentle(true);
  expect(tap()).toBeLessThan(plain / 2);
  expect(tap()).toBeGreaterThan(0);
});
