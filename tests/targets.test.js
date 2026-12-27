/*
 * targets.test.js: the vehicle table and the road arithmetic agree with the
 * physics module, for every vehicle a hunt can place.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { loadTestSim } from './helpers.js';
import { fixtureTerrain } from './fixtures/terrain.js';
import { VEHICLE_TYPES } from '../src/targets/targets.js';
import { VEHICLE_LAYOUT } from '../src/targets/layout.js';
import { placeHunt } from '../src/targets/hunt.js';
import { roadLength, routePose, startPose } from '../src/targets/route.js';
import { createFlight } from '../src/sim/flight.js';

const terrain = fixtureTerrain(1);

test('every type has a size, a name and its seats inside its outline', () => {
  expect(Object.keys(VEHICLE_TYPES).sort()).toEqual(['apc', 'moto', 'oldtank', 'shed', 'tank', 'truck', 'van']);
  for (const [type, v] of Object.entries(VEHICLE_TYPES)) {
    expect(v.name.length).toBeGreaterThan(4);
    /* The old one is only there to be looked at. */
    expect(v.speed).toBeGreaterThan(type === 'oldtank' ? 2 : 5);
    const { seats, open } = VEHICLE_LAYOUT[type];
    expect(seats.length).toBe({ truck: 18, oldtank: 0 }[type] ?? 2);
    for (const s of seats) {
      expect(Math.abs(s.along)).toBeLessThan(v.length / 2);
      expect(Math.abs(s.across)).toBeLessThan(v.width / 2);
      /* Under the roof, or on the deck behind the turret. */
      expect(s.up).toBeLessThan(v.clearance + v.height);
    }
    expect(open).toBe(['tank', 'oldtank', 'apc'].includes(type));
  }
});

test('route poses follow the road out and back', () => {
  const road = { points: [{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 2 }, { x: 100, y: 50, z: 2 }], width: 5, closed: false };
  const length = roadLength(road);
  expect(length).toBeCloseTo(Math.hypot(100, 2) + 50, 9);
  const out = routePose(road, length - 20);
  expect(out.x).toBeCloseTo(100, 9);
  expect(out.y).toBeCloseTo(30, 9);
  expect(out.hy).toBe(1);
  expect(out.back).toBe(false);
  /* Past the end it is the same place, facing the other way. */
  const back = routePose(road, length + 20);
  expect(back.x).toBeCloseTo(100, 9);
  expect(back.y).toBeCloseTo(30, 9);
  expect(back.hy).toBe(-1);
  expect(back.back).toBe(true);
});

test('the physics module accepts every vehicle and agrees where it starts', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  for (const kind of ['moto', 'van', 'armour']) {
    for (let seed = 1; seed <= 7; seed += 1) {
      const { vehicles } = placeHunt(terrain, seed, { kind });
      flight.load(terrain, vehicles);
      flight.spawn();
      const want = startPose(terrain, vehicles[0]);
      const pose = flight.vehiclePoses[0];
      expect(pose.on).toBe(true);
      expect(Math.hypot(pose.x - want.x, pose.y - want.y)).toBeLessThan(0.5);
      expect(pose.hx * want.hx + pose.hy * want.hy).toBeGreaterThan(0.99);
    }
  }
});
