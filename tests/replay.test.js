/*
 * replay.test.js: the hit seen from a moment before it. The recorder
 * (src/render/replay.js) against a world made up here, the times it shares
 * with the mission, and the second drone's camera (src/render/replaycam.js,
 * spottercam.js): whatever happens, the bird and whoever it is meant for are
 * in the picture, and nothing jumps.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect, mock } from 'bun:test';
import * as vendored from '../vendor/three/three.module.min.js';
import { flatTerrain } from './helpers.js';
import { ST, STATE_DOUBLES } from '../src/sim/sim.js';
import { REPLAY, replaySeconds } from '../src/mission/mission.js';
import { createReplay, leftAfter } from '../src/render/replay.js';

mock.module('three', () => vendored);
const { createReplayCamera } = await import('../src/render/replaycam.js');
const { createSpotterAim } = await import('../src/render/spottercam.js');
const { simPosToThree } = await import('../src/render/frame.js');

const man = (id, extra = {}) => ({
  id, x: 0, y: 0, z: 0, heading: 0, speed: 0, phase: 0, pose: 'stand', poseTime: 0, height: 1.8, health: 'ok',
  vehicle: null, seat: null, armed: true, thrown: null, captured: false, surrendered: false, ...extra,
});
const car = () => ({ on: true, x: 0, y: 0, z: 0, hx: 1, hy: 0, speed: 5 });

/* A bird that comes in along x at 20 m/s, a man who walks along y and a
 * vehicle that drives along x, recorded at some frame rate. */
function flown({ seconds = 3, fps = 60, change = () => {}, men = [man(0, { speed: 1.5 })], poses = [car()] } = {}) {
  const replay = createReplay(men, poses.length);
  const state = new Float64Array(STATE_DOUBLES);
  state[ST.QW] = 1;
  const frames = Math.round(seconds * fps);
  const at = (i) => {
    const t = i / fps;
    state[ST.T] = t;
    state[ST.X] = -60 + 20 * t;
    state[ST.Z] = 5;
    men[0].y = 1.5 * t;
    men[0].poseTime = t;
    if (poses[0]) poses[0].x = 5 * t;
    change({ t, i, state, men, poses });
  };
  for (let i = 0; i <= frames; i += 1) {
    at(i);
    replay.record(state, poses, [i]);
  }
  return { replay, state, men, poses, end: frames / fps };
}

test('it gets to the contact when the mission says so', () => {
  for (const lead of [0.3, 0.4, 0.7, 1.2]) {
    const whole = replaySeconds(lead);
    expect(leftAfter(0, lead)).toBeCloseTo(lead, 9);
    expect(leftAfter(whole, lead)).toBe(0);
    expect(leftAfter(whole + 1, lead)).toBe(0);
    let last = lead;
    for (let t = 0.01; t < whole - 0.005; t += 0.01) {
      const left = leftAfter(t, lead);
      expect(left).toBeGreaterThan(0);
      const rate = (last - left) / 0.01;
      expect(rate).toBeLessThan(1 + 1e-6);
      expect(rate).toBeGreaterThan(REPLAY.rate - 1e-6);
      if (left < REPLAY.slow - 0.01) expect(rate).toBeCloseTo(REPLAY.rate, 6);
      last = left;
    }
  }
});

test('any moment comes back as it was, between two records as well', () => {
  const { replay, end } = flown();
  for (const left of [1.2, 0.733, 0.4, 0.0171, 0]) {
    replay.seek(left);
    const t = end - left;
    expect(replay.frame.bird.x).toBeCloseTo(-60 + 20 * t, 6);
    expect(replay.frame.people[0]).toMatchObject({ id: 0, pose: 'stand', health: 'ok' });
    expect(replay.frame.people[0].y).toBeCloseTo(1.5 * t, 6);
    expect(replay.frame.people[0].poseTime).toBeCloseTo(t, 6);
    expect(replay.frame.poses[0].x).toBeCloseTo(5 * t, 6);
    expect(replay.frame.poses[0].on).toBe(true);
  }
});

test('played to its end it stops at the contact, once', () => {
  const { replay, end } = flown();
  replay.begin(1.2);
  expect(replay.playing).toBe(true);
  expect(replay.left).toBeCloseTo(1.2, 9);
  let seconds = 0;
  while (replay.playing) {
    replay.advance(1 / 60);
    seconds += 1 / 60;
  }
  expect(Math.abs(seconds - replaySeconds(1.2))).toBeLessThan(1.5 / 60);
  expect(replay.left).toBe(0);
  expect(replay.frame.bird.x).toBeCloseTo(-60 + 20 * end, 6);
  replay.advance(1);
  expect(replay.left).toBe(0);
});

test('two seconds are kept, on a slow screen and on a very fast one', () => {
  for (const fps of [12, 60, 240, 1000]) {
    const { replay, end } = flown({ seconds: 6, fps });
    for (const left of [2, 1.2, 0.3, 0]) {
      replay.seek(left);
      expect(Math.abs(replay.frame.bird.x - (-60 + 20 * (end - left)))).toBeLessThan(1e-6);
    }
  }
});

test('recording is only writing: what is given changes afterwards and the record does not', () => {
  const { replay, men, state } = flown();
  replay.seek(0);
  const { y } = replay.frame.people[0];
  /* What the strike does to him. */
  Object.assign(men[0], { health: 'dead', pose: 'fallen', y: 50, thrown: { x: 1, y: 0 } });
  state[ST.X] = 999;
  replay.seek(0);
  expect(replay.frame.people[0]).toMatchObject({ health: 'ok', pose: 'stand', y, thrown: null });
  expect(replay.frame.bird.x).toBeLessThan(10);
});

test('a heading goes the short way round, an attitude too', () => {
  const { replay } = flown({
    fps: 10,
    change: ({ i, men, state }) => {
      men[0].heading = i % 2 ? Math.PI - 0.1 : -Math.PI + 0.1;
      state[ST.QW] = i % 2 ? 1 : -1;
    },
  });
  replay.seek(0.05);
  expect(Math.cos(replay.frame.people[0].heading)).toBeLessThan(-0.99);
  expect(Math.abs(replay.frame.bird.qw)).toBeCloseTo(1, 9);
});

test('off the vehicle or down in the snow: no way in between', () => {
  const { replay } = flown({
    fps: 10,
    change: ({ t, men }) => {
      const off = t > 2.45;
      Object.assign(men[0], { vehicle: off ? null : 0, pose: off ? 'run' : 'ride', x: off ? 2 : 0 });
    },
  });
  for (let left = 0.8; left > 0; left -= 0.013) {
    replay.seek(left);
    const p = replay.frame.people[0];
    expect(p.x).toBe(p.pose === 'ride' ? 0 : 2);
    expect(p.vehicle).toBe(p.pose === 'ride' ? 0 : null);
  }
});

test('poses from before the instant of the contact are carried on', () => {
  const { replay, state, poses, end } = flown();
  state[ST.T] = end + 0.012;
  replay.record(state, poses, null, true);
  replay.seek(0);
  expect(replay.frame.poses[0].x).toBeCloseTo(5 * (end + 0.012), 6);
});

test('what the caller marks is never ahead of its time', () => {
  const { replay, end } = flown();
  for (let left = 1.2; left > 0; left -= 0.011) {
    replay.seek(left);
    expect(replay.frame.marks[0]).toBeLessThanOrEqual((end - left) * 60 + 1e-6);
    expect(replay.frame.marks[0]).toBeGreaterThan((end - left) * 60 - 1.001);
  }
});

test('a bird that was put somewhere is not seen to cross the map', () => {
  const { replay, end } = flown({ change: ({ t, state }) => { if (t < 2.5) state[ST.X] = 900; } });
  replay.begin(1.2);
  for (let left = 1.2; left > 0; left -= 0.01) {
    replay.seek(left);
    expect(Math.abs(replay.frame.bird.x)).toBeLessThan(15);
  }
  /* The men go on meanwhile. */
  replay.seek(1.2);
  expect(replay.frame.people[0].y).toBeCloseTo(1.5 * (end - 1.2), 6);
});

test('a new bird has nothing to show', () => {
  const { replay } = flown();
  expect(replay.empty).toBe(false);
  replay.clear();
  expect(replay.empty).toBe(true);
  expect(replay.playing).toBe(false);
});

/* ---- The camera. ---- */

const ASPECTS = [4 / 3, 16 / 9];
const STEPS = 49;
const LENS_ACROSS = 0.87;
const LENS_UP = 0.77;

/* One way in: from this far, this high, so fast, some way round. */
function approach({ way = 0, metres = 24, high = 8, walks = 1.5, contact = { x: 3, y: -7, z: 1 }, r = 1.05 }) {
  const track = Array.from({ length: STEPS }, (_, i) => {
    const back = 1 - i / (STEPS - 1);
    return {
      bird: { x: contact.x + Math.cos(way) * metres * back, y: contact.y + Math.sin(way) * metres * back, z: contact.z + high * back },
      subjects: [{ x: contact.x + 0.5, y: contact.y - walks * 1.2 * back, z: 0.9, r }],
    };
  });
  return { track, contact, hulls: [], smoke: [] };
}

/* Where a point is in the picture, the edges at 1. */
function seen(camera, p) {
  camera.updateMatrixWorld();
  return simPosToThree(p.x, p.y, p.z, new vendored.Vector3()).project(camera);
}

test('the bird, the man and the hit are in the picture from the first moment to the last', () => {
  const ways = [
    ...[0, 1, 2, 3, 4, 5, 6].map((way) => ({ way })), { metres: 42, high: 14 }, { metres: 9, high: 2 }, { metres: 24, high: 0.4 },
    { metres: 0.5, high: 11 }, { metres: 0, high: 0 }, { r: 3.2 },
  ];
  for (const aspect of ASPECTS) {
    for (const given of ways) {
      const scene = { ...approach(given), aspect };
      const camera = new vendored.PerspectiveCamera(60, aspect, 0.05, 4000);
      const aim = createSpotterAim();
      const replayCamera = createReplayCamera(flatTerrain());
      replayCamera.begin(scene);
      const before = { camera: replayCamera, done: 0 };
      aim.begin({ ...scene.contact }, true, null, before);
      scene.track.forEach(({ bird, subjects }, i) => {
        before.done = Math.min(0.9999, i / (STEPS - 1));
        aim.pose(camera, [], 1 / 60);
        for (const p of [bird, scene.contact, subjects[0]]) {
          const { x, y, z } = seen(camera, p);
          expect(z).toBeLessThan(1);
          expect(Math.abs(x)).toBeLessThan(LENS_ACROSS);
          expect(Math.abs(y)).toBeLessThan(LENS_UP);
        }
        expect(camera.position.y).toBeGreaterThan(2);
      });
      /* The moment of contact is not at the edge. */
      const hit = seen(camera, scene.contact);
      expect(Math.hypot(hit.x, hit.y)).toBeLessThan(0.5);
    }
  }
});

test('from the replay to the view from above without a cut', () => {
  for (const given of [{}, { way: 2.5, metres: 40 }, { metres: 0.5, high: 9 }]) {
    const scene = { ...approach(given), aspect: 4 / 3 };
    const camera = new vendored.PerspectiveCamera(60, 4 / 3, 0.05, 4000);
    const aim = createSpotterAim();
    const replayCamera = createReplayCamera(flatTerrain());
    replayCamera.begin(scene);
    const before = { camera: replayCamera, done: 0 };
    aim.begin({ ...scene.contact }, true, null, before);
    const dead = man(0, { health: 'dead', x: scene.contact.x + 2, y: scene.contact.y });
    const place = new vendored.Vector3();
    const turned = new vendored.Quaternion();
    let fov = 0;
    for (let i = 0; i < 400; i += 1) {
      before.done = Math.min(1, leftAfter(i / 60, 1.2) > 0 ? 1 - leftAfter(i / 60, 1.2) / 1.2 : 1);
      aim.pose(camera, [dead], 1 / 60);
      if (i > 0) {
        expect(camera.position.distanceTo(place)).toBeLessThan(0.8);
        expect(camera.quaternion.angleTo(turned)).toBeLessThan(0.045);
        expect(Math.abs(camera.fov - fov)).toBeLessThan(1.5);
      }
      place.copy(camera.position);
      turned.copy(camera.quaternion);
      fov = camera.fov;
    }
    expect(camera.position.y).toBeGreaterThan(45);
  }
});

test('a view without a replay is the one it always was', () => {
  const camera = new vendored.PerspectiveCamera(60, 4 / 3, 0.05, 4000);
  const aim = createSpotterAim();
  aim.begin({ x: 0, y: 0, z: 0 }, true);
  aim.pose(camera, [], 1 / 60);
  expect(camera.position.y).toBeGreaterThan(45);
  expect(Math.abs(seen(camera, { x: 0, y: 0, z: 0 }).x)).toBeLessThan(0.1);
});

test('it does not stand behind a tank, or where a hill is', () => {
  const contact = { x: 0, y: 0, z: 1.5 };
  const scene = { ...approach({ contact, metres: 24 }), aspect: 4 / 3 };
  const free = createReplayCamera(flatTerrain());
  free.begin(scene);
  /* The way it looks when nothing is in the way: a hill goes there. */
  const { x, y } = free.up;
  const hill = (px, py) => (-(px * x + py * y) > 4 && Math.abs(px * y - py * x) < 9 ? 30 : 0);
  const terrain = flatTerrain({ heightAt: hill });
  const moved = createReplayCamera(terrain);
  moved.begin(scene);
  const shot = { eye: new vendored.Vector3(), at: new vendored.Vector3(), view: 0 };
  moved.look(1, shot);
  const [ex, ey, ez] = [-shot.eye.z, -shot.eye.x, shot.eye.y];
  expect(ez - hill(ex, ey)).toBeGreaterThan(2);
  expect(moved.up.x * x + moved.up.y * y).toBeLessThan(0.99);
});
