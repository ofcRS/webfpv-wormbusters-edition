/*
 * touch.test.js: two thumbs on glass: where the sticks are, what leaks from one
 * into the other, who flies when there are keys and a radio besides, and where
 * the buttons go on every phone.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, test } from 'bun:test';
import { createTouch, pxPerMm, THROW } from '../src/input/touch.js';
import { createInput } from '../src/input/input.js';
import { GENTLE, HOVER_THROTTLE } from '../src/input/keyboard.js';
import { pictureRect } from '../src/render/lens.js';
import { HELD, actsAtOnce, touchPlaces } from '../src/ui/touchplace.js';
import { ICONS, THUMB, gestureOf } from '../src/ui/touchicons.js';

const DT = 1 / 60;
const PX = pxPerMm(844, 390);
/* Long enough for a stick to be where the thumb is. */
function settled(touch, frames = 60) {
  let out;
  for (let i = 0; i < frames; i += 1) out = touch.sample(DT);
  return out;
}
/* A thumb moves by so many millimetres, right and up, a little at a time. */
function drag(touch, id, from, [right, up], steps = 30) {
  for (let i = 1; i <= steps; i += 1) {
    touch.move(id, from[0] + (right * PX * i) / steps, from[1] - (up * PX * i) / steps);
    touch.sample(DT);
  }
  return [from[0] + right * PX, from[1] - up * PX];
}
const L = [120, 260];
const R = [720, 260];
function flown({ gentle = false } = {}) {
  const touch = createTouch({ scale: PX });
  touch.setGentle(gentle);
  touch.clear({ air: true });
  return touch;
}

describe('the right thumb', () => {
  test('the middle is where it lands', () => {
    const touch = flown();
    for (const at of [R, [500, 100], [830, 380]]) {
      touch.press(1, 'right', ...at);
      expect(settled(touch)).toMatchObject({ roll: 0, pitch: 0 });
      touch.lift(1);
    }
  });

  test('up tilts forward, as the up arrow does, and right rolls right', () => {
    const touch = flown();
    touch.press(1, 'right', ...R);
    drag(touch, 1, R, [0, THROW]);
    expect(settled(touch).pitch).toBeCloseTo(-1, 3);
    drag(touch, 1, R, [THROW, 0]);
    const out = settled(touch);
    expect(out.roll).toBeCloseTo(1, 3);
    expect(Math.abs(out.pitch)).toBe(0);
  });

  test('a small dead middle, then a soft beginning, never a step', () => {
    const touch = flown();
    touch.press(1, 'right', ...R);
    let last = 0;
    const seen = [];
    for (let mm = 0; mm <= THROW + 4; mm += 0.1) {
      touch.move(1, R[0] + mm * PX, R[1]);
      const { roll } = settled(touch);
      expect(roll).toBeGreaterThanOrEqual(last);
      expect(roll - last).toBeLessThan(0.05);
      last = roll;
      seen.push([mm, roll]);
    }
    expect(seen.find(([, roll]) => roll > 0)[0]).toBeGreaterThan(0.4);
    expect(seen.find(([, roll]) => roll > 0)[0]).toBeLessThan(1.5);
    const half = seen.find(([mm]) => mm >= THROW / 2)[1];
    expect(half).toBeGreaterThan(0.18);
    expect(half).toBeLessThan(0.5);
    expect(last).toBe(1);
  });

  test('a push that is not quite straight is meant straight', () => {
    const touch = flown();
    touch.press(1, 'right', ...R);
    drag(touch, 1, R, [1.2, THROW - 1]);
    expect(settled(touch).roll).toBe(0);
    /* But a slant is a slant. */
    drag(touch, 1, R, [5, 5]);
    const out = settled(touch);
    expect(out.roll).toBeCloseTo(-out.pitch, 6);
    expect(out.roll).toBeGreaterThan(0.2);
  });

  test('it springs back when it lifts, and soon', () => {
    const touch = flown();
    touch.press(1, 'right', ...R);
    drag(touch, 1, R, [0, THROW]);
    settled(touch);
    touch.lift(1);
    let out;
    for (let t = 0; t < 0.2; t += DT) out = touch.sample(DT);
    expect(Math.abs(out.pitch)).toBeLessThan(0.02);
    expect(settled(touch).pitch).toBe(0);
  });

  test('in the mode that levels itself the whole way is what the keys give', () => {
    const touch = flown({ gentle: true });
    touch.press(1, 'right', ...R);
    drag(touch, 1, R, [0, THROW + 3]);
    expect(settled(touch).pitch).toBeCloseTo(-0.55, 6);
    /* And most of the way is nearly that. */
    drag(touch, 1, R, [0, 0.6 * THROW]);
    expect(settled(touch).pitch).toBeLessThan(-0.45);
  });

  test('a thumb that slid far off is not far to bring back', () => {
    const touch = flown();
    touch.press(1, 'right', ...R);
    const far = drag(touch, 1, R, [0, THROW * 4]);
    settled(touch);
    /* From out there, back by twice the throw: past the middle. */
    drag(touch, 1, far, [0, -THROW * 2]);
    expect(settled(touch).pitch).toBeGreaterThan(0);
  });
});

describe('the left thumb', () => {
  test('landing changes nothing, and lifting neither', () => {
    const touch = flown();
    expect(settled(touch).throttle).toBe(HOVER_THROTTLE);
    touch.press(1, 'left', ...L);
    expect(settled(touch).throttle).toBe(HOVER_THROTTLE);
    drag(touch, 1, L, [0, 5]);
    const up = settled(touch).throttle;
    expect(up).toBeGreaterThan(HOVER_THROTTLE + 0.05);
    touch.lift(1);
    expect(settled(touch).throttle).toBe(up);
    /* Somewhere else altogether, and from there. */
    touch.press(2, 'left', 60, 120);
    expect(settled(touch).throttle).toBe(up);
    drag(touch, 2, [60, 120], [0, -2]);
    const less = settled(touch).throttle;
    expect(less).toBeLessThan(up);
    expect(less).toBeGreaterThan(HOVER_THROTTLE);
  });

  test('it goes from end to end, and turns back at an end at once', () => {
    const touch = flown();
    touch.press(1, 'left', ...L);
    let at = drag(touch, 1, L, [0, 24]);
    expect(settled(touch).throttle).toBe(1);
    at = drag(touch, 1, at, [0, -3]);
    expect(settled(touch).throttle).toBeLessThan(0.96);
    drag(touch, 1, at, [0, -34]);
    expect(settled(touch).throttle).toBe(0);
  });

  test('back where it was, the throttle is what it was', () => {
    const touch = flown();
    touch.press(1, 'left', ...L);
    const at = drag(touch, 1, L, [0, 6]);
    drag(touch, 1, at, [0, -6]);
    expect(settled(touch).throttle).toBeCloseTo(HOVER_THROTTLE, 2);
  });

  test('a small move is a small change: less than a tap on a key', () => {
    const touch = flown({ gentle: true });
    touch.press(1, 'left', ...L);
    drag(touch, 1, L, [0, 1.5]);
    const { throttle } = settled(touch);
    expect(throttle).toBeGreaterThan(HOVER_THROTTLE);
    expect(throttle - HOVER_THROTTLE).toBeLessThan(0.06);
  });

  test('no yaw leaks in while only the throttle is moved, not even on the arc a thumb makes', () => {
    /* It turns about its root, 45 mm off to the side and somewhat below. */
    for (const [dx, dy] of [[-43, -12], [-41, -18], [-37, -25], [43, -12]]) {
      const touch = flown();
      touch.press(1, 'left', ...L);
      const length = Math.hypot(dx, dy);
      const from = Math.atan2(-dy, -dx);
      let most = 0;
      let throttle = 0;
      for (let i = 0; i <= 80; i += 1) {
        const a = from + 0.25 * Math.sin((i / 80) * 2 * Math.PI);
        touch.move(1, L[0] + (dx + length * Math.cos(a)) * PX, L[1] - (dy + length * Math.sin(a)) * PX);
        const out = touch.sample(DT);
        most = Math.max(most, Math.abs(out.yaw));
        throttle = Math.max(throttle, out.throttle);
      }
      expect(most).toBe(0);
      expect(throttle).toBeGreaterThan(HOVER_THROTTLE + 0.15);
    }
    const straight = flown();
    straight.press(1, 'left', ...L);
    drag(straight, 1, L, [2.5, 9]);
    expect(settled(straight).yaw).toBe(0);
  });

  test('sideways it turns, and the throttle stays', () => {
    const touch = flown();
    touch.press(1, 'left', ...L);
    drag(touch, 1, L, [THROW + 3, 1.5]);
    const out = settled(touch);
    expect(out.yaw).toBeCloseTo(1, 2);
    expect(Math.abs(out.throttle - HOVER_THROTTLE)).toBeLessThan(0.02);
    touch.lift(1);
    expect(settled(touch).yaw).toBe(0);
  });

  test('both at once, after the throttle has been moved', () => {
    const touch = flown({ gentle: true });
    touch.press(1, 'left', ...L);
    const at = drag(touch, 1, L, [0, 8]);
    const { throttle } = settled(touch);
    drag(touch, 1, at, [-THROW - 2, 0]);
    const out = settled(touch);
    expect(out.yaw).toBeLessThan(-0.9 * GENTLE.yaw);
    expect(out.throttle).toBeCloseTo(throttle, 2);
  });
});

describe('whose thumbs', () => {
  test('one thumb a side; a palm beside it is nobody', () => {
    const touch = flown();
    expect(touch.press(1, 'right', ...R)).toBe(true);
    expect(touch.press(2, 'right', 800, 380)).toBe(false);
    touch.move(2, 800, 100);
    expect(settled(touch).pitch).toBe(0);
    touch.lift(2);
    drag(touch, 1, R, [0, THROW]);
    expect(settled(touch).pitch).toBeLessThan(-0.9);
  });

  test('let go of everything: the sticks spring back, the throttle stays', () => {
    const touch = flown();
    touch.press(1, 'left', ...L);
    touch.press(2, 'right', ...R);
    drag(touch, 1, L, [0, 5]);
    drag(touch, 2, R, [6, 6]);
    const { throttle } = settled(touch);
    touch.letGo();
    expect(touch.down).toBe(false);
    /* What still comes from them means nothing. */
    touch.move(2, 0, 0);
    expect(settled(touch)).toEqual({ roll: 0, pitch: 0, yaw: 0, throttle });
  });

  test('a new bird: the throttle is at hover, under a thumb that lies there too', () => {
    const touch = flown();
    touch.press(1, 'left', ...L);
    const at = drag(touch, 1, L, [0, 9]);
    touch.clear({ air: true });
    expect(touch.sample(DT).throttle).toBe(HOVER_THROTTLE);
    drag(touch, 1, at, [0, -4]);
    expect(settled(touch).throttle).toBeLessThan(HOVER_THROTTLE);
    touch.clear();
    expect(touch.sample(DT).throttle).toBe(0);
  });

  test('resting the thumbs is not touching the controls; moving one is', () => {
    const touch = flown();
    touch.press(1, 'left', ...L);
    touch.press(2, 'right', ...R);
    settled(touch);
    expect(touch.touched).toBe(false);
    drag(touch, 2, R, [0, 3]);
    settled(touch);
    expect(touch.touched).toBe(true);
    /* Held from the last bird into this one, like a key. */
    touch.clear({ air: true });
    expect(touch.touched).toBe(false);
    touch.sample(DT);
    expect(touch.touched).toBe(true);
    touch.lift(2);
    touch.clear({ air: true });
    drag(touch, 1, L, [0, 3]);
    expect(touch.touched).toBe(true);
  });

  test('nobody is flying: nothing moves', () => {
    const touch = flown();
    touch.press(2, 'right', ...R);
    touch.move(2, R[0], R[1] - 50);
    expect(touch.sample(0)).toMatchObject({ pitch: 0, roll: 0 });
    expect(touch.touched).toBe(false);
  });
});

test('a millimetre is about a millimetre on every phone', () => {
  /* What an iPhone SE, an iPhone 14, a big one, an Android and an iPad have. */
  for (const [w, h, real] of [[667, 375, 6.42], [844, 390, 6.04], [932, 430, 6.04], [800, 360, 6.3], [1180, 820, 5.2], [375, 667, 6.42]]) {
    expect(Math.abs(pxPerMm(w, h) / real - 1)).toBeLessThan(0.08);
  }
});

/* ---- Beside the keys and the radio. ---- */

function desk({ source, axes = null } = {}) {
  const on = {};
  const pads = axes ? [{ id: 'radio', connected: true, mapping: '', axes }] : [];
  const touch = createTouch({ scale: PX });
  const input = createInput({
    target: { addEventListener: (type, fn) => { on[type] = fn; } }, storage: { getItem: () => null, setItem() {} }, nav: { getGamepads: () => pads }, touch, source,
  });
  const key = (code, down = true) => on[down ? 'keydown' : 'keyup']({ code, preventDefault() {} });
  return { touch, input, key, pads };
}

test('whoever moved last flies: a touch, a key, a stick', () => {
  const { touch, input, key, pads } = desk({ axes: [0, 0, -0.2, 0] });
  input.clear({ air: true });
  input.sample(DT);
  expect(input.source).toBe('gamepad');
  touch.press(1, 'right', ...R);
  input.sample(DT);
  expect(input.source).toBe('touch');
  drag(touch, 1, R, [0, THROW]);
  expect(input.sample(DT).pitch).toBeLessThan(-0.5);
  key('KeyA');
  input.sample(DT);
  expect(input.source).toBe('keyboard');
  key('KeyA', false);
  /* A thumb that lay there all the time does not take it back; a new one does. */
  touch.move(1, ...R);
  input.sample(DT);
  expect(input.source).toBe('keyboard');
  touch.press(3, 'left', ...L);
  input.sample(DT);
  expect(input.source).toBe('touch');
  pads[0].axes = [0.5, 0, -0.2, 0];
  input.sample(DT);
  expect(input.source).toBe('gamepad');
  /* Unplugged: whoever had it before nobody else asks is the one it began with. */
  pads.length = 0;
  input.sample(DT);
  expect(input.source).toBe('keyboard');
});

test('a touch takes over the throttle that is flown', () => {
  const { touch, input, key } = desk();
  input.clear({ air: true });
  key('KeyW');
  for (let i = 0; i < 30; i += 1) input.sample(DT);
  key('KeyW', false);
  const { throttle } = input.sample(DT);
  expect(throttle).toBeGreaterThan(HOVER_THROTTLE + 0.1);
  touch.press(1, 'right', ...R);
  expect(input.sample(DT).throttle).toBeCloseTo(throttle, 6);
});

test('on a phone the thumbs fly before anything is touched, and a radio in a drawer changes nothing', () => {
  const { touch, input, pads } = desk({ source: 'touch' });
  input.clear({ air: true });
  expect(input.sample(DT).throttle).toBe(HOVER_THROTTLE);
  expect(input.source).toBe('touch');
  expect(input.touched).toBe(false);
  touch.press(1, 'right', ...R);
  input.sample(DT);
  pads.push({ id: 'radio', connected: true, mapping: '', axes: [0, 0, -1, 0] });
  input.sample(DT);
  expect(input.source).toBe('touch');
  drag(touch, 1, R, [0, 5]);
  input.sample(DT);
  expect(input.touched).toBe(true);
  /* It is picked up, and unplugged again. */
  pads[0].axes = [0.5, 0, -1, 0];
  input.sample(DT);
  expect(input.source).toBe('gamepad');
  pads.length = 0;
  input.sample(DT);
  expect(input.source).toBe('touch');
});

/* Thumbs that have brought the throttle up in the air. */
function climbing(options) {
  const at = desk(options);
  at.input.clear({ air: true });
  at.input.sample(DT);
  at.touch.press(1, 'left', ...L);
  for (let i = 1; i <= 30; i += 1) {
    at.touch.move(1, L[0], L[1] - (8 * PX * i) / 30);
    at.input.sample(DT);
  }
  const { throttle } = at.input.sample(DT);
  expect(throttle).toBeGreaterThan(HOVER_THROTTLE + 0.1);
  return { ...at, throttle };
}

test('a key goes on from the throttle the thumbs had, and still does what it does', () => {
  const { input, key, throttle } = climbing();
  key('ArrowUp');
  expect(input.sample(DT).throttle).toBeCloseTo(throttle, 6);
  expect(input.source).toBe('keyboard');
  key('KeyW');
  for (let i = 0; i < 10; i += 1) input.sample(DT);
  expect(input.sample(DT).throttle).toBeGreaterThan(throttle + 0.05);
  const cut = climbing();
  cut.key('KeyX');
  cut.key('KeyX', false);
  expect(cut.input.sample(DT).throttle).toBe(0);
});

test('a radio picked up in the air goes on from it as well, wherever its stick lies', () => {
  for (const lies of [-1, 0.9]) {
    const { input, pads, throttle } = climbing({ source: 'touch', axes: [0, 0, lies, 0] });
    pads[0].axes = [0.5, 0, lies, 0];
    expect(input.sample(DT).throttle).toBeCloseTo(throttle, 6);
    expect(input.source).toBe('gamepad');
    /* And then the stick works, without a jump. */
    let last = input.sample(DT).throttle;
    for (let i = 1; i <= 40; i += 1) {
      pads[0].axes = [0.5, 0, lies - (Math.sign(lies) * 0.8 * i) / 40, 0];
      const now = input.sample(DT).throttle;
      expect(Math.abs(now - last)).toBeLessThan(0.05);
      last = now;
    }
    if (lies < 0) expect(last).toBeGreaterThan(throttle);
    else expect(last).toBeLessThan(throttle);
  }
});

test('the radio is gone, and the thumbs have the throttle it had', () => {
  const { touch, input, pads } = desk({ source: 'touch', axes: [0, 0, -1, 0] });
  input.clear({ air: true });
  input.sample(DT);
  for (const raw of [-0.5, 0.2, 0.8]) {
    pads[0].axes = [0, 0, raw, 0];
    input.sample(DT);
  }
  const { throttle } = input.sample(DT);
  expect(throttle).toBeGreaterThan(HOVER_THROTTLE + 0.1);
  pads.length = 0;
  expect(input.sample(DT).throttle).toBeCloseTo(throttle, 6);
  expect(input.source).toBe('touch');
  touch.press(1, 'right', ...R);
  expect(input.sample(DT).throttle).toBeCloseTo(throttle, 6);
});

test('the glass gets another size under a thumb, and the throttle stays', () => {
  const { touch, input, throttle } = climbing();
  touch.setScale(PX * 0.8);
  touch.move(1, L[0], L[1] - 8 * PX);
  expect(input.sample(DT).throttle).toBeCloseTo(throttle, 6);
});

/* ---- The buttons. ---- */

describe('where the buttons are', () => {
  const PHONES = [
    ['iPhone SE', 667, 375, 0, 0], ['Android', 800, 360, 24, 0], ['iPhone 14', 844, 390, 47, 21], ['iPhone 15 Plus', 932, 430, 59, 21], ['a browser with its bars', 740, 330, 0, 0], ['iPad', 1180, 820, 0, 20], ['iPad mini', 1133, 744, 0, 20],
    ['iPad upright', 820, 1180, 0, 20], ['iPad mini upright', 744, 1133, 0, 20],
  ];
  const ALL = ['pause', 'mode', 'giveup', 'thermal', 'night', 'detonate'];
  const SETS = [ALL, ALL.filter((b) => b !== 'night'), [...ALL, 'prisoner'], ['pause']];
  const touching = (a, b) => Math.abs(a.x - b.x) < (a.size + b.size) / 2 && Math.abs(a.y - b.y) < (a.size + b.size) / 2;

  for (const [name, width, height, side, bottom] of PHONES) {
    for (const letterbox of [true, false]) {
      test(`${name}, ${letterbox ? '4:3' : 'the whole window'}`, () => {
        const inset = { left: side, right: side, top: 0, bottom };
        const screen = { width, height, inset, rect: pictureRect(width, height, letterbox), scale: pxPerMm(width, height) };
        for (const shown of SETS) {
          const places = touchPlaces(screen, shown);
          const list = Object.entries(places.buttons);
          for (const [id, b] of list) {
            expect(b.size).toBeGreaterThanOrEqual(48);
            expect(`${id} ${b.x - b.size / 2 >= side && b.x + b.size / 2 <= width - side && b.y - b.size / 2 >= 0 && b.y + b.size / 2 <= height}`).toBe(`${id} true`);
            for (const [other, c] of list) if (other !== id) expect(`${id} on ${other}: ${touching(b, c)}`).toBe(`${id} on ${other}: false`);
          }
          expect(Object.keys(places.buttons).includes('prisoner')).toBe(shown.includes('prisoner'));
          if (!shown.includes('detonate')) continue;
          const { detonate } = places.buttons;
          /* Big, and near the thumb: not under it, and not further than it reaches. */
          expect(detonate.size).toBeGreaterThan(70);
          const reach = (places.right.y - detonate.y) / screen.scale;
          expect(reach).toBeGreaterThan(14);
          expect(reach).toBeLessThan(26);
          /* A thumb that comes down anywhere near its stick does not hit it. */
          expect(places.right.y - detonate.y - detonate.size / 2).toBeGreaterThan(5 * screen.scale);
          expect(places.right.y + places.ring).toBeLessThanOrEqual(height);
          expect(places.left.x - places.ring).toBeGreaterThanOrEqual(side);
        }
      });
    }
  }

  test('a tablet: the thermal picture is not at the far end of the glass, and upright everything for a thumb is under the picture', () => {
    const inset = { left: 0, right: 0, top: 0, bottom: 20 };
    const screen = (width, height) => ({ width, height, inset, rect: pictureRect(width, height, true), scale: pxPerMm(width, height) });
    const lying = touchPlaces(screen(1180, 820), ALL);
    expect(lying.buttons.detonate.y - lying.buttons.thermal.y).toBeLessThan(26 * pxPerMm(1180, 820));
    const upright = screen(820, 1180);
    const { buttons, left, right, ring, side } = touchPlaces(upright, ALL);
    const foot = upright.rect.y + upright.rect.height;
    for (const y of [left.y - ring, right.y - ring]) expect(y).toBeGreaterThan(foot);
    for (const b of [buttons.detonate, buttons.thermal, buttons.night]) expect(b.y - b.size / 2).toBeGreaterThan(foot);
    /* Nothing lies beside the words, so they stay where they are. */
    expect(side).toBe(0);
  });

  test('with his hands up nobody finds the wrong button on the left', () => {
    const screen = { width: 844, height: 390, inset: { left: 47, right: 47, top: 0, bottom: 21 }, rect: pictureRect(844, 390, true), scale: PX };
    const { buttons } = touchPlaces(screen, [...ALL, 'prisoner']);
    expect(buttons.giveup).toBeUndefined();
    expect(buttons.prisoner.x).toBeLessThan(844 / 2);
    expect(buttons.detonate.x).toBeGreaterThan(844 / 2);
  });
});

test('the charge goes off when the finger lands, but for a thumb that has just lifted from there and may be after its stick', () => {
  expect(actsAtOnce('detonate', null)).toBe(true);
  expect(actsAtOnce('prisoner', { over: null, ago: 50 })).toBe(true);
  expect(actsAtOnce('detonate', { over: 'detonate', ago: 150 })).toBe(false);
  expect(actsAtOnce('detonate', { over: 'detonate', ago: 900 })).toBe(true);
  expect(actsAtOnce('detonate', { over: 'thermal', ago: 150 })).toBe(true);
  expect(actsAtOnce('pause', null)).toBe(false);
  /* A tap is over long before a resting thumb is taken for one. */
  expect(HELD).toBeGreaterThan(400);
  expect(HELD).toBeLessThan(900);
});

test('every picture on a button is a clean block of dots', () => {
  for (const [name, rows] of Object.entries(ICONS)) {
    expect(`${name} ${new Set(rows.map((r) => r.length)).size}`).toBe(`${name} 1`);
    expect(rows.join('')).toMatch(/^[.#]+$/);
  }
  expect(gestureOf(THUMB.right.up)).toEqual({ side: 'right', way: 'up' });
  expect(gestureOf('detonate')).toBe(null);
});
