/*
 * soldierpose.test.js: the pure part of the drawn soldier. Every pose has to
 * give finite numbers, keep both feet within reach of the hips and off the
 * inside of the ground, and lay a thrown man the way the blast threw him.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { KEYS, createStance, setStance, blendStance, fallYaw } from '../src/render/soldierpose.js';

const POSES = ['walk', 'run', 'crouch', 'prone', 'aim', 'handsup', 'crawl', 'dead', 'ride', 'sit', 'flail'];
const LEG = 0.86;

function each(check) {
  for (const pose of POSES) {
    for (const armed of [true, false]) {
      for (let variant = 0; variant < 4; variant += 1) {
        for (let i = 0; i < 16; i += 1) {
          for (const sat of pose === 'ride' ? ['moto', 'moto2', 'chair', 'deck'] : [null]) {
            const stance = setStance(createStance(), { pose, armed, phase: i * 0.4, speed: 1.2, poseTime: i * 0.1 }, { time: i * 0.13, variant, elevation: 0.4, sat });
            check(stance, `${pose} ${armed} ${variant} ${i} ${sat}`);
          }
        }
      }
    }
  }
}

test('every pose fills every key with a number', () => {
  each((s, name) => {
    for (const k of KEYS) if (!Number.isFinite(s[k])) throw new Error(`${name}: ${k} is ${s[k]}`);
    expect(Object.keys(s).length).toBe(KEYS.length);
  });
});

test('feet stay out of the ground and near enough to reach', () => {
  each((s, name) => {
    for (const f of ['fl', 'fr']) {
      if (s[`${f}Y`] < 0.08) throw new Error(`${name}: ${f} is in the ground`);
      const far = Math.hypot(s[`${f}X`] - s.hipX, s[`${f}Y`] - s.hipUp, s[`${f}Z`] - s.hipZ);
      if (far > LEG + 0.2) throw new Error(`${name}: ${f} is ${far} m from the hips`);
    }
  });
});

test('the two feet of a walking man are half a cycle apart', () => {
  const at = (phase) => setStance(createStance(), { pose: 'walk', armed: true, phase, speed: 1.25 }, { variant: 0 });
  for (let i = 0; i < 12; i += 1) {
    const a = at(i * 0.5);
    const b = at(i * 0.5 + Math.PI);
    expect(a.flZ).toBeCloseTo(b.frZ, 6);
    expect(a.flY).toBeCloseTo(b.frY, 6);
  }
});

test('a man standing still does not walk on the spot', () => {
  const at = (phase) => setStance(createStance(), { pose: 'walk', armed: true, phase, speed: 0 }, { variant: 0 });
  const [a, b] = [at(0), at(2)];
  for (const k of KEYS) expect(a[k]).toBeCloseTo(b[k], 9);
});

test('a blend runs from one pose to the other', () => {
  const a = setStance(createStance(), { pose: 'walk', phase: 0, speed: 1 }, { variant: 0 });
  const b = setStance(createStance(), { pose: 'prone', phase: 0, speed: 0 }, { variant: 0 });
  const out = createStance();
  expect(blendStance(out, a, b, 0).hipUp).toBeCloseTo(a.hipUp, 9);
  expect(blendStance(out, a, b, 1).hipUp).toBeCloseTo(b.hipUp, 9);
});

test('he lands with his head away from the blast', () => {
  /* Head direction in his own frame: behind him on his back, before him on
   * his face, to his left on his side. */
  const headOff = [Math.PI, 0, Math.PI / 2, Math.PI];
  for (let variant = 0; variant < 4; variant += 1) {
    for (const a of [0, 1, 2.5, -2]) {
      const head = fallYaw(variant, Math.cos(a), Math.sin(a)) + headOff[variant];
      expect(Math.cos(head - a)).toBeCloseTo(1, 9);
    }
  }
});
