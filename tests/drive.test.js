/*
 * drive.test.js: the man at the wheel: he puts his foot down and does not
 * stop, a wreck runs out, and all of it in few enough speeds.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { createDrive, gearsFor, FLEE_FACTOR, CALM_SECONDS, ROLL_METRES } from '../src/targets/drive.js';
import { VEHICLE_TYPES } from '../src/targets/targets.js';
import { generateTerrain } from '../src/world/terrain.js';

const DT = 0.02;
const run = (drive, seconds, hears = false) => {
  let metres = 0;
  const seen = new Set();
  for (let t = 0; t < seconds; t += DT) {
    drive.step(DT, hears);
    metres += drive.speed * DT;
    seen.add(drive.speed);
  }
  return { metres, seen };
};

test('he drives at his own pace, and a third faster once he hears it, for as long as he does', () => {
  const drive = createDrive({ type: 'van', speed: 8 });
  run(drive, 5);
  expect(drive.state).toBe('drive');
  expect(drive.speed).toBe(8);
  expect(drive.step(DT, true)).toBe(true);
  expect(drive.step(DT, true)).toBe(false);
  run(drive, 3, true);
  expect(drive.state).toBe('flee');
  expect(drive.speed).toBeCloseTo(8 * FLEE_FACTOR, 6);
  run(drive, 60, true);
  expect(drive.speed).toBeCloseTo(8 * FLEE_FACTOR, 6);
  run(drive, CALM_SECONDS + 5);
  expect(drive.state).toBe('drive');
  expect(drive.speed).toBe(8);
});

test('never faster than the type can go, nor slower than it was going', () => {
  for (const type of Object.keys(VEHICLE_TYPES)) {
    const top = VEHICLE_TYPES[type].speed;
    const drive = createDrive({ type, speed: 0.9 * top });
    run(drive, 10, true);
    expect(drive.speed).toBeCloseTo(top, 6);
  }
});

test('a wreck runs on for some metres and then stands for good', () => {
  for (const type of Object.keys(VEHICLE_TYPES)) {
    const drive = createDrive({ type, speed: 0.75 * VEHICLE_TYPES[type].speed });
    run(drive, 10, true);
    drive.roll();
    expect(drive.state).toBe('rolling');
    const { metres } = run(drive, 10, true);
    expect(drive.stopped).toBe(true);
    expect(drive.speed).toBe(0);
    expect(Math.abs(metres - ROLL_METRES[type])).toBeLessThan(1);
  }
  expect(ROLL_METRES.tank).toBeLessThan(ROLL_METRES.moto);
});

test('something going off beside him is as good as hearing it', () => {
  const drive = createDrive({ type: 'tank', speed: 6 });
  drive.alarm();
  run(drive, 4);
  expect(drive.state).toBe('flee');
  expect(drive.speed).toBeGreaterThan(7.9);
});

test('every speed it ever has is one of a few, and they fit the module', () => {
  const drive = createDrive({ type: 'truck', speed: 8 });
  const all = [run(drive, 4, true), run(drive, 20)];
  drive.roll();
  all.push(run(drive, 5));
  for (const { seen } of all) for (const v of seen) expect(v === 0 || drive.speeds.includes(v)).toBe(true);
  for (let seed = 1; seed < 9; seed += 1) {
    const terrain = generateTerrain(seed);
    for (const many of [1, 2, 3]) {
      const vehicles = Array.from({ length: many }, () => ({ type: 'van', road: 0, speed: 8 }));
      const gears = gearsFor(terrain, vehicles);
      expect(gears).toBeGreaterThanOrEqual(4);
      if (many < 3) expect((gears + 2) * many * terrain.roads[0].points.length).toBeLessThanOrEqual(65536);
    }
  }
});
