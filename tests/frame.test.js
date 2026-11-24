/*
 * frame.test.js: the physics to Three.js conversion keeps its handedness.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { simPosToThree, simQuatToThree, simHeadingToThree, threePosToSim } from '../src/render/frame.js';
import { eulerFromQuat, quatFromYaw } from '../src/sim/attitude.js';

const vec = () => ({ x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } });
const quat = () => ({ x: 0, y: 0, z: 0, w: 1, set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; } });

/* Rotate a vector by a quaternion {x, y, z, w}. */
function rotate(q, v) {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

test('forward is into the screen, left is screen left, up is up', () => {
  expect(simPosToThree(1, 0, 0, vec())).toMatchObject({ x: -0, y: 0, z: -1 });
  expect(simPosToThree(0, 1, 0, vec())).toMatchObject({ x: -1, y: 0, z: -0 });
  expect(simPosToThree(0, 0, 1, vec())).toMatchObject({ x: -0, y: 1, z: -0 });
  const back = threePosToSim(-2, 3, -1, {});
  expect(back).toEqual({ x: 1, y: 2, z: 3 });
});

test('a rotation converted is the converted rotation', () => {
  /* Yaw 90 degrees left in physics: body forward (+x) points to +y. */
  const [w, x, y, z] = quatFromYaw(Math.PI / 2);
  const q3 = simQuatToThree(w, x, y, z, quat());
  /* The Three.js camera's forward is -z; +y physics is -x Three.js. */
  const fwd = rotate(q3, { x: 0, y: 0, z: -1 });
  expect(fwd.x).toBeCloseTo(-1, 12);
  expect(fwd.y).toBeCloseTo(0, 12);
  expect(fwd.z).toBeCloseTo(0, 12);
  const h = rotate(simHeadingToThree(0, 1, quat()), { x: 0, y: 0, z: -1 });
  expect(h.x).toBeCloseTo(-1, 12);
  expect(h.z).toBeCloseTo(0, 12);
});

test('display angles follow the stick conventions', () => {
  const e = {};
  eulerFromQuat(...quatFromYaw(0.7), e);
  expect(e.heading).toBeCloseTo(0.7, 12);
  expect(e.roll).toBeCloseTo(0, 12);
  expect(e.pitch).toBeCloseTo(0, 12);
  /* Body +q pitches the nose down, so a rotation about +y by -0.3 is nose up. */
  eulerFromQuat(Math.cos(-0.15), 0, Math.sin(-0.15), 0, e);
  expect(e.pitch).toBeCloseTo(0.3, 12);
  /* Body +p rolls right. */
  eulerFromQuat(Math.cos(0.2), Math.sin(0.2), 0, 0, e);
  expect(e.roll).toBeCloseTo(0.4, 12);
});
