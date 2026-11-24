/*
 * targets.test.js: vehicle placement is deterministic, inside the physics
 * module's limits, and a convoy starts spaced out on one of the long roads.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { loadTestSim, flatTerrain } from './helpers.js';
import { fixtureTerrain } from './fixtures/terrain.js';
import { placeTargets, VEHICLE_TYPES, MAX_VEHICLES } from '../src/targets/targets.js';
import { roadLength, routeLength, routePose, startPose } from '../src/targets/route.js';
import { createFlight } from '../src/sim/flight.js';

const terrain = fixtureTerrain(1);
const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);

test('the same seed places the same vehicles, another seed others', () => {
  expect(placeTargets(terrain, 7)).toEqual(placeTargets(terrain, 7));
  const distinct = new Set(SEEDS.map((seed) => JSON.stringify(placeTargets(terrain, seed))));
  expect(distinct.size).toBeGreaterThan(50);
});

test('every placement is inside the limits', () => {
  for (const seed of SEEDS) {
    const targets = placeTargets(terrain, seed);
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.length).toBeLessThanOrEqual(MAX_VEHICLES);
    const primary = targets.filter((t) => t.primary);
    expect(primary.length).toBeGreaterThanOrEqual(1);
    expect(primary.length).toBeLessThanOrEqual(4);
    expect(targets.length - primary.length).toBeLessThanOrEqual(2);
    /* The group leads the array, on one of the longer roads. */
    expect(targets.slice(0, primary.length).every((t) => t.primary)).toBe(true);
    expect(new Set(primary.map((t) => t.road)).size).toBe(1);
    expect(roadLength(terrain.roads[primary[0].road])).toBeGreaterThan(2000);
    for (const t of targets) {
      const type = VEHICLE_TYPES[t.type];
      const road = terrain.roads[t.road];
      expect(type).toBeDefined();
      expect(road).toBeDefined();
      expect(t.startDistance).toBeGreaterThanOrEqual(0);
      expect(t.startDistance).toBeLessThan(routeLength(road));
      expect(t.speed).toBeGreaterThan(3);
      expect(t.speed).toBeLessThanOrEqual(type.speed);
      expect([t.length, t.width, t.height, t.clearance]).toEqual([type.length, type.width, type.height, type.clearance]);
      if (!t.primary) expect(t.road).not.toBe(primary[0].road);
    }
  }
});

test('missions vary: single vehicles, convoys, all three types', () => {
  const sizes = new Set();
  const types = new Set();
  for (const seed of SEEDS) {
    const primary = placeTargets(terrain, seed).filter((t) => t.primary);
    sizes.add(primary.length);
    primary.forEach((t) => types.add(t.type));
  }
  expect([...sizes].sort()).toEqual([1, 2, 3, 4]);
  expect([...types].sort()).toEqual(['apc', 'tank', 'truck']);
});

test('convoy vehicles do not overlap at the start, and drive the same way', () => {
  for (const seed of SEEDS) {
    const primary = placeTargets(terrain, seed).filter((t) => t.primary);
    const poses = primary.map((t) => startPose(terrain, t));
    for (let i = 1; i < primary.length; i += 1) {
      const gap = Math.hypot(poses[i].x - poses[i - 1].x, poses[i].y - poses[i - 1].y);
      expect(gap).toBeGreaterThan(primary[i].length + 15);
      expect(gap).toBeLessThan(60);
      expect(poses[i].back).toBe(poses[0].back);
      expect(primary[i].speed).toBe(primary[0].speed);
      /* The follower is behind the one ahead of it, not in front. */
      const ahead = (poses[i - 1].x - poses[i].x) * poses[i].hx + (poses[i - 1].y - poses[i].y) * poses[i].hy;
      expect(ahead).toBeGreaterThan(0);
    }
  }
});

test('a map with no road, or only a stub of one, has no vehicles', () => {
  expect(placeTargets(flatTerrain(), 3)).toEqual([]);
  const stub = { points: [{ x: 0, y: 0, z: 0 }, { x: 120, y: 0, z: 0 }], width: 5, closed: false };
  expect(placeTargets(flatTerrain({ roads: [stub] }), 3)).toEqual([]);
});

test('a single short road still gets a target that fits it', () => {
  const road = { points: [{ x: -200, y: 0, z: 0 }, { x: 200, y: 0, z: 0 }], width: 5, closed: false };
  for (const seed of SEEDS) {
    const targets = placeTargets(flatTerrain({ roads: [road] }), seed);
    expect(targets.length).toBeGreaterThan(0);
    for (const t of targets) {
      const along = t.startDistance % 400;
      expect(along).toBeGreaterThan(40);
      expect(along).toBeLessThan(360);
    }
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

test('the physics module accepts every placement and agrees where they start', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  for (const seed of SEEDS.slice(0, 20)) {
    const targets = placeTargets(terrain, seed);
    flight.load(terrain, targets);
    flight.spawn();
    targets.forEach((t, slot) => {
      const want = startPose(terrain, t);
      const pose = flight.vehiclePoses[slot];
      expect(pose.on).toBe(true);
      expect(Math.hypot(pose.x - want.x, pose.y - want.y)).toBeLessThan(0.5);
      expect(pose.hx * want.hx + pose.hy * want.hy).toBeGreaterThan(0.99);
    });
  }
});

test('a driving convoy keeps its spacing for two minutes', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  const seed = SEEDS.find((s) => placeTargets(terrain, s).filter((t) => t.primary).length === 4);
  const targets = placeTargets(terrain, seed);
  flight.load(terrain, targets);
  flight.spawn();
  const start = { ...flight.vehiclePoses[0] };
  for (let second = 0; second < 120; second += 1) {
    flight.advance(1000, { roll: 0, pitch: 0, yaw: 0, throttle: 0 });
    for (let i = 1; i < 4; i += 1) {
      const a = flight.vehiclePoses[i - 1];
      const b = flight.vehiclePoses[i];
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(targets[i].length + 10);
    }
  }
  const lead = flight.vehiclePoses[0];
  expect(Math.hypot(lead.x - start.x, lead.y - start.y)).toBeGreaterThan(500);
});
