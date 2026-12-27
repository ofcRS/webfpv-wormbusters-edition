/*
 * deathframe.test.js: which picture of him is the last one: near, but still a
 * man, and in the picture (src/render/deathframe.js). The lens here is a
 * plain cone along +x; the real camera is in src/render/huntscene.js.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect, mock } from 'bun:test';
import * as vendored from '../vendor/three/three.module.min.js';
import { fixtureTerrain } from './fixtures/terrain.js';
import { placeHunt } from '../src/targets/hunt.js';
import { createPeople } from '../src/targets/people.js';
import { ST, STATE_DOUBLES } from '../src/sim/sim.js';
import { createReplay } from '../src/render/replay.js';
import { FRAME_NEAR, FRAME_FAR, axisOf, metresTo, pickMoment, stepBack } from '../src/render/deathframe.js';
import { stillOf } from '../src/ui/still.js';

mock.module('three', () => vendored);
const { createHuntScene } = await import('../src/render/huntscene.js');

const man = (id, extra = {}) => ({
  id, x: 0, y: 0, z: 0, heading: 0, speed: 0, phase: 0, pose: 'walk', poseTime: 0, height: 1.75, health: 'ok',
  vehicle: null, seat: null, armed: true, thrown: null, captured: false, surrendered: false, ...extra,
});
const dead = (id) => ({ id, before: 'ok', after: 'dead', distance: 0 });

/* A bird along +x at `speed` that ends at x = end, z = up. */
function flown({ speed = 20, end = -0.35, up = 1.2, men = [man(0)] } = {}) {
  const replay = createReplay(men, 0);
  const state = new Float64Array(STATE_DOUBLES);
  state[ST.QW] = 1;
  for (let i = 0; i <= 120; i += 1) {
    state[ST.T] = i / 60;
    state[ST.X] = end - speed * (2 - i / 60);
    state[ST.Z] = up;
    replay.record(state, []);
  }
  return replay;
}
/* Ahead of the lens, and this far off its line at most. */
const cone = (half) => (point, lens) => {
  const ahead = point.x - lens.x;
  return ahead <= 0 ? Infinity : Math.max(Math.abs(point.y - lens.y), Math.abs(point.z - lens.z)) / ahead / half;
};

test('he is struck bodily: a step back from him, as late as he is still a man', () => {
  for (const speed of [6, 12, 20, 30]) {
    const replay = flown({ speed });
    const moment = pickMoment({ replay, casualties: [dead(0)], offset: cone(1) });
    expect(moment.id).toBe(0);
    expect(moment.metres).toBeGreaterThanOrEqual(FRAME_NEAR);
    expect(moment.metres).toBeLessThan(2);
    replay.seek(moment.left);
    expect(metresTo(replay.frame.bird, axisOf(replay.frame.people[0]))).toBeCloseTo(moment.metres, 6);
  }
});

test('coming in over his feet it goes back until his face is in the picture', () => {
  const narrow = pickMoment({ replay: flown({ up: 0.3 }), casualties: [dead(0)], offset: cone(0.9) });
  const wide = pickMoment({ replay: flown({ up: 0.3 }), casualties: [dead(0)], offset: cone(3) });
  expect(narrow.metres).toBeGreaterThan(wide.metres);
  expect(narrow.metres).toBeLessThan(FRAME_FAR);
});

test('nobody was hurt, he was behind the bird, too far off, or behind something: no picture', () => {
  const ask = (given, more = {}) => pickMoment({ replay: flown(given), casualties: [dead(0)], offset: cone(1), ...more });
  expect(ask({}, { casualties: [] })).toBe(null);
  expect(ask({}, { casualties: [{ ...dead(0), after: 'shaken' }] })).toBe(null);
  expect(ask({}, { casualties: [{ ...dead(0), before: 'dead' }] })).toBe(null);
  expect(ask({ end: -FRAME_FAR - 1 })).toBe(null);
  expect(ask({ end: 14 })).toBe(null);
  expect(ask({}, { hidden: () => true })).toBe(null);
});

test('whoever is only hurt has his picture too, and gives way to whoever is not', () => {
  const hurt = (id) => ({ ...dead(id), after: 'wounded' });
  expect(pickMoment({ replay: flown(), casualties: [hurt(0)], offset: cone(1) }).id).toBe(0);
  const men = [man(0), man(1, { x: 1.4, y: 0.7 })];
  expect(pickMoment({ replay: flown({ men }), casualties: [hurt(0), dead(1)], offset: cone(1) }).id).toBe(1);
});

test('of what is no man: a step before it, and not further back than the bird has been seen', () => {
  const replay = flown({ speed: 12 });
  replay.seek(0);
  const { x } = replay.frame.bird;
  expect(stepBack(replay, 2.4)).toBeCloseTo(0.2, 1);
  expect(x - replay.frame.bird.x).toBeCloseTo(2.4, 0);
  expect(stepBack(flown({ speed: 1 }), 2.4)).toBeLessThan(0.7);
});

test('killed by the warhead beside him: the moment it went off, if he was in it', () => {
  const moment = pickMoment({ replay: flown({ end: -2.6 }), casualties: [dead(0)], offset: cone(1) });
  expect(moment.left).toBe(0);
  expect(moment.metres).toBeCloseTo(2.6, 1);
});

test('of several it is the one who is nearest, and whoever can be seen before whoever cannot', () => {
  const men = [man(0, { x: 1.5, y: 0.8 }), man(1), man(2, { x: 0.5, y: -1 })];
  const casualties = men.map((m) => dead(m.id));
  expect(pickMoment({ replay: flown({ men }), casualties, offset: cone(1) }).id).toBe(1);
  expect(pickMoment({ replay: flown({ men }), casualties, offset: cone(1), hidden: (p) => p.id === 1 }).id).not.toBe(1);
});

test('a truck full of men behind one wall: it is not asked eighteen times whether they can be seen', () => {
  const men = Array.from({ length: 18 }, (_, i) => man(i, { x: (i % 6) * 0.3, y: Math.floor(i / 6) * 0.5 - 0.5 }));
  let asked = 0;
  const hidden = () => { asked += 1; return true; };
  expect(pickMoment({ replay: flown({ men }), casualties: men.map((m) => dead(m.id)), offset: cone(1), hidden })).toBe(null);
  expect(asked).toBeGreaterThan(1);
  expect(asked).toBeLessThan(6);
});

test('where he is: a man who lies has his face at one end of him', () => {
  const [feet, face] = axisOf(man(0, { x: 3, heading: Math.PI / 2, pose: 'prone', height: 0.4 }));
  expect(face.y - feet.y).toBeGreaterThan(1);
  expect(Math.abs(face.x - 3)).toBeLessThan(1e-9);
  const [low, high] = axisOf(man(0, { z: 5 }));
  expect(high.z).toBeGreaterThan(6.4);
  expect(low.z).toBeLessThan(5.5);
});

test('the picture that was kept is found by the man, once it has been packed', () => {
  const still = { url: 'blob:1', width: 720, height: 480 };
  const result = { strikes: [
    { casualties: [{ id: 0 }, { id: 1, still: { url: null, width: 720, height: 480 } }] },
    { casualties: [{ id: 0, still }] },
  ] };
  expect(stillOf(result, 0)).toBe(still);
  expect(stillOf(result, 1)).toBeNull();
  expect(stillOf(result, 2)).toBeNull();
});

/* A van that drives, and a bird that ends at its side window or, from
 * behind, on its roof. */
function atVan(behind) {
  const terrain = fixtureTerrain(1);
  const hunt = placeHunt(terrain, 3, { kind: 'van' });
  const people = createPeople(terrain, hunt, 3);
  const scene = createHuntScene({ terrain, hunt, people, thermal: { clear() {}, markHot() {} } });
  const camera = new vendored.PerspectiveCamera(110, 4 / 3, 0.05, 500);
  const [{ x, y }] = people.list;
  const van = { on: true, x, y, z: terrain.heightAt(x, y), hx: 1, hy: 0, speed: 10 };
  const curr = new Float64Array(STATE_DOUBLES);
  curr[ST.QW] = behind ? 1 : Math.SQRT1_2;
  curr[ST.QZ] = behind ? 0 : Math.SQRT1_2;
  const flight = { curr, vehiclePoses: [van] };
  for (let i = 0; i <= 60; i += 1) {
    van.x += 10 / 60;
    people.ride([van]);
    curr[ST.T] = i / 60;
    const back = (15 * (60 - i)) / 60;
    curr[ST.X] = behind ? van.x - back : people.list[0].x;
    curr[ST.Y] = behind ? van.y : van.y - 1.6 - back;
    curr[ST.Z] = van.z + (behind ? 2.5 : 1.2);
    scene.update({ time: i / 60, dt: 1 / 60, camera, poses: [van] });
    if (i < 60) scene.record(flight);
  }
  const pos = { x: curr[ST.X], y: curr[ST.Y], z: curr[ST.Z] };
  const contact = { kind: 'vehicle', vehicle: 0, pos };
  scene.record(flight, contact);
  scene.strike(contact, { casualties: people.wreck(0, 'destroyed', pos), verdict: 'destroyed', replay: { lead: 0.9 } });
  const [holder] = scene.groups[0].children;
  const [car, lens] = [holder.position.clone(), camera.position.clone()];
  const moment = scene.deathFrame(camera, 0);
  return { moment, moved: holder.position.distanceTo(car), turned: camera.position.distanceTo(lens) };
}

test('a man in a van: seen through its window he has his picture; through its roof it is a picture of the van, from before', () => {
  expect(atVan(false).moment).not.toBe(null);
  const { moment, turned } = atVan(true);
  expect(moment).toEqual({ casualty: null, face: null });
  expect(turned).toBeGreaterThan(1.5);
});
