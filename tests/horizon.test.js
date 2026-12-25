/*
 * horizon.test.js: the artificial horizon line against the camera's real
 * geometry. The expected values come from an independent calculation: build
 * the camera's axes in the world from heading-free roll, pitch and tilt,
 * push real horizon directions through a pinhole projection and the lens
 * model, and require the line to pass through them.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { horizonLine } from '../src/ui/horizon.js';
import { BARREL, pictureRect, screenToSceneRadius, sceneToScreenRadius, cornerGain } from '../src/render/lens.js';
import { eulerFromQuat } from '../src/sim/attitude.js';
import { CAMERA_FOV_DEG, CAMERA_TILT_DEG } from '../src/config/flight.js';

const RAD = Math.PI / 180;
const FOV = 110 * RAD;
const ASPECT = 16 / 9;

test('level flight: the line sits the camera tilt below the centre', () => {
  const h = horizonLine(0, 0, 30 * RAD, FOV, ASPECT, 0);
  expect(h.visible).toBe(true);
  expect(h.x).toBeCloseTo(0, 12);
  expect(h.angle).toBeCloseTo(0, 12);
  /* Straight lens: y = -f tan(tilt), f = 1 / tan(fov / 2). */
  expect(h.y).toBeCloseTo(-Math.tan(30 * RAD) / Math.tan(55 * RAD), 12);
});

test('the drone\'s own lens: hovering, the ground still fills a fifth of the picture', () => {
  const h = horizonLine(0, 0, CAMERA_TILT_DEG * RAD, CAMERA_FOV_DEG * RAD, 4 / 3, BARREL);
  expect(h.visible).toBe(true);
  expect(h.y).toBeGreaterThan(-0.6);
  /* And a man at 15 m is a tenth of the picture tall, or more. */
  const f = 1 / Math.tan((CAMERA_FOV_DEG * RAD) / 2);
  expect(sceneToScreenRadius((f * 0.9) / 15, BARREL, 4 / 3)).toBeGreaterThan(0.09);
});

test('pitch: nose up lowers the line, nose down by the tilt centres it', () => {
  const tilt = 30 * RAD;
  expect(horizonLine(0, 10 * RAD, tilt, FOV, ASPECT, 0).y).toBeLessThan(horizonLine(0, 0, tilt, FOV, ASPECT, 0).y);
  const centred = horizonLine(0, -tilt, tilt, FOV, ASPECT, 0);
  expect(centred.y).toBeCloseTo(0, 12);
  expect(horizonLine(0, -50 * RAD, tilt, FOV, ASPECT, 0).y).toBeGreaterThan(0);
});

test('roll: right wing down raises the right end of the line', () => {
  const right = horizonLine(40 * RAD, 0, 30 * RAD, FOV, ASPECT, 0);
  expect(right.angle).toBeGreaterThan(0);
  /* The nearest point moves to the lower right: the ground fills the
   * right side of a right turn. */
  expect(right.x).toBeGreaterThan(0);
  expect(right.y).toBeLessThan(0);
  const left = horizonLine(-40 * RAD, 0, 30 * RAD, FOV, ASPECT, 0);
  expect(left.angle).toBeCloseTo(-right.angle, 12);
  expect(left.x).toBeCloseTo(-right.x, 12);
  expect(left.y).toBeCloseTo(right.y, 12);
  /* With no camera tilt the line turns by exactly the roll. */
  expect(horizonLine(25 * RAD, 0, 0, FOV, ASPECT, 0).angle).toBeCloseTo(25 * RAD, 12);
});

test('looking straight up or down there is no line; far off the picture it hides', () => {
  expect(horizonLine(0, 60 * RAD, 30 * RAD, FOV, ASPECT, 0).visible).toBe(false);
  expect(horizonLine(0, -120 * RAD, 30 * RAD, FOV, ASPECT, 0).visible).toBe(false);
  expect(horizonLine(0, 40 * RAD, 30 * RAD, FOV, ASPECT, 0).visible).toBe(false);
});

/* ---- independent model ---- */

function quat(axis, angle) {
  const s = Math.sin(angle / 2);
  return [Math.cos(angle / 2), axis[0] * s, axis[1] * s, axis[2] * s];
}
function mul(a, b) {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ];
}
function rotate(q, v) {
  const p = mul(mul(q, [0, v[0], v[1], v[2]]), [q[0], -q[1], -q[2], -q[3]]);
  return [p[1], p[2], p[3]];
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/*
 * Physics frame: x forward, y left, z up. Yaw about z, then nose up is a
 * NEGATIVE turn about y (left), right wing down a positive turn about x.
 * The camera is the airframe turned nose-up by the tilt.
 */
function attitude(heading, pitch, roll) {
  return mul(mul(quat([0, 0, 1], heading), quat([0, 1, 0], -pitch)), quat([1, 0, 0], roll));
}

/* Where a world direction lands on the picture, or null behind the lens. */
function project(q, tilt, dir, barrel) {
  const cam = mul(q, quat([0, 1, 0], -tilt));
  const fwd = rotate(cam, [1, 0, 0]);
  const up = rotate(cam, [0, 0, 1]);
  const right = rotate(cam, [0, -1, 0]);
  const z = dot(dir, fwd);
  if (z <= 0.05) return null;
  const f = 1 / Math.tan(FOV / 2);
  const x = (f * dot(dir, right)) / z;
  const y = (f * dot(dir, up)) / z;
  const d = Math.hypot(x, y);
  const s = d > 0 ? sceneToScreenRadius(d, barrel, ASPECT) / d : 1;
  return [x * s, y * s];
}

test('the conventions here are the ones the telemetry uses', () => {
  const e = eulerFromQuat(...attitude(0.7, 0.3, -0.5), {});
  expect(e.heading).toBeCloseTo(0.7, 12);
  expect(e.pitch).toBeCloseTo(0.3, 12);
  expect(e.roll).toBeCloseTo(-0.5, 12);
});

test('straight lens: real horizon points lie on the line, at any attitude', () => {
  const cases = [
    [0, 0, 30], [35, 0, 30], [-35, 0, 30], [60, -20, 30], [-75, 10, 45], [20, -45, 0], [170, 5, 30], [-100, -30, 20], [50, 20, 30],
  ];
  for (const [rollDeg, pitchDeg, tiltDeg] of cases) {
    const heading = 1.1;
    const q = attitude(heading, pitchDeg * RAD, rollDeg * RAD);
    const h = horizonLine(rollDeg * RAD, pitchDeg * RAD, tiltDeg * RAD, FOV, ASPECT, 0);
    const nx = -Math.sin(h.angle);
    const ny = Math.cos(h.angle);
    let seen = 0;
    for (let az = 0; az < 360; az += 5) {
      const pt = project(q, tiltDeg * RAD, [Math.cos(az * RAD), Math.sin(az * RAD), 0], 0);
      if (!pt || Math.abs(pt[0]) > 4 || Math.abs(pt[1]) > 4) continue;
      seen += 1;
      /* Distance of the projected horizon point from the line. */
      expect((pt[0] - h.x) * nx + (pt[1] - h.y) * ny).toBeCloseTo(0, 9);
    }
    expect(seen).toBeGreaterThan(3);
    /* Sky side: straight up in the world must project on the +normal side. */
    const above = project(q, tiltDeg * RAD, [Math.cos(heading), Math.sin(heading), 0.2], 0);
    if (above) expect((above[0] - h.x) * nx + (above[1] - h.y) * ny).toBeGreaterThan(0);
  }
});

test('bent lens: the line touches the bent horizon at its nearest point', () => {
  for (const [rollDeg, pitchDeg] of [[0, 0], [40, -10], [-65, 5], [20, -40]]) {
    const tilt = 30 * RAD;
    const q = attitude(0, pitchDeg * RAD, rollDeg * RAD);
    const h = horizonLine(rollDeg * RAD, pitchDeg * RAD, tilt, FOV, ASPECT, BARREL);
    let nearest = Infinity;
    let best = null;
    for (let az = -90; az <= 90; az += 0.01) {
      const pt = project(q, tilt, [Math.cos(az * RAD), Math.sin(az * RAD), 0], BARREL);
      if (!pt) continue;
      const d = Math.hypot(pt[0], pt[1]);
      if (d < nearest) { nearest = d; best = pt; }
    }
    expect(best[0]).toBeCloseTo(h.x, 3);
    expect(best[1]).toBeCloseTo(h.y, 3);
    expect(Math.hypot(h.x, h.y)).toBeCloseTo(nearest, 5);
  }
});

test('lens model: corners stay put, the centre is magnified, the inverse inverts', () => {
  const corner = Math.hypot(1, ASPECT);
  expect(screenToSceneRadius(corner, BARREL, ASPECT)).toBeCloseTo(corner, 12);
  expect(screenToSceneRadius(0.1, BARREL, ASPECT)).toBeLessThan(0.1);
  expect(cornerGain(0, ASPECT)).toBe(1);
  for (const s of [0, 0.05, 0.4, 1, 1.7, corner]) {
    expect(sceneToScreenRadius(screenToSceneRadius(s, BARREL, ASPECT), BARREL, ASPECT)).toBeCloseTo(s, 9);
    expect(sceneToScreenRadius(-screenToSceneRadius(s, BARREL, ASPECT), BARREL, ASPECT)).toBeCloseTo(-s, 9);
  }
  expect(sceneToScreenRadius(0.37, 0, ASPECT)).toBe(0.37);
});

test('picture rectangle: fill, or the largest centred 4:3', () => {
  expect(pictureRect(1280, 720, false)).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
  expect(pictureRect(1280, 720, true)).toEqual({ x: 160, y: 0, width: 960, height: 720 });
  const tall = pictureRect(600, 900, true);
  expect(tall.x).toBe(0);
  expect(tall.width).toBe(600);
  expect(tall.height).toBeCloseTo(450, 9);
  expect(tall.y).toBeCloseTo(225, 9);
});
