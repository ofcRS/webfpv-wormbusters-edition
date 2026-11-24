/*
 * terrain-physics.test.js: the real proof. The physics module accepts the
 * generated world, roads and all, and a drone set down on it stays put.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { loadTestSim, CENTRED } from './helpers.js';
import { createFlight } from '../src/sim/flight.js';
import { roadInfo, shapeCount } from '../src/sim/world.js';
import { ST } from '../src/sim/sim.js';
import { PARKED_HEIGHT } from '../src/config/flight.js';
import { generateTerrain } from '../src/world/terrain.js';

const IDLE = { ...CENTRED, throttle: 0 };
const SEEDS = [1, 2, 3, 77, 20261124];

test('the physics module accepts the generated world', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  for (const seed of SEEDS) {
    const terrain = generateTerrain(seed);
    flight.load(terrain, []);
    expect(shapeCount(sim)).toBe(terrain.trees.length + terrain.houses.length);
    let kept = 0;
    terrain.roads.forEach((road, i) => {
      const info = roadInfo(sim, i);
      /* Not cut: the module kept our points as they came. */
      expect(info.points).toBe(road.points.length);
      expect(Math.abs(info.length - road.length)).toBeLessThan(road.length * 0.002);
      kept += info.points;
    });
    expect(kept).toBeLessThan(16384);
  }
});

test('a vehicle drives a generated road end to end', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  const terrain = generateTerrain(3);
  const truck = { type: 'truck', road: 0, startDistance: 5, speed: 14, length: 7, width: 2.5, height: 3, clearance: 0.4 };
  flight.load(terrain, [truck]);
  flight.spawn({ x: 0, y: 0 });
  flight.advance(20000, IDLE);
  const pose = flight.vehiclePoses[0];
  expect(pose.on).toBe(true);
  expect(pose.distance).toBeGreaterThan(200);
  /* It rides the levelled road surface. */
  expect(Math.abs(pose.z - terrain.heightAt(pose.x, pose.y))).toBeLessThan(0.05);
});

test('a drone set down on the map rests on it', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  for (const seed of [1, 77]) {
    const terrain = generateTerrain(seed);
    flight.load(terrain, []);
    const road = terrain.roads[2];
    const crater = terrain.craters[0];
    const trench = terrain.trenches[0].points[1];
    const places = [
      { x: 0, y: 0 },
      terrain.launchSites[0],
      terrain.launchSites[terrain.launchSites.length - 1],
      road.points[Math.floor(road.points.length / 2)],
      { x: 613, y: -1287 },
      /* Beyond the map edge, on the apron. */
      { x: 2150, y: 300 },
      /* The bottom of a crater and the floor of a trench. */
      { x: crater.x, y: crater.y },
      { x: trench.x, y: trench.y },
    ];
    for (const place of places) {
      flight.spawn({ x: place.x, y: place.y, yaw: place.yaw });
      const events = [];
      flight.advance(1500, IDLE, (ev) => { events.push(ev); });
      const s = flight.curr;
      const above = s[ST.Z] - terrain.heightAt(s[ST.X], s[ST.Y]);
      expect(above).toBeGreaterThan(PARKED_HEIGHT - 0.03);
      expect(above).toBeLessThan(PARKED_HEIGHT + 0.03);
      expect(Math.hypot(s[ST.X] - place.x, s[ST.Y] - place.y)).toBeLessThan(0.1);
      expect(events.filter((ev) => ev.crash).length).toBe(0);
    }
  }
});

test('trees and houses of the generated map are solid', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  const terrain = generateTerrain(2);
  flight.load(terrain, []);
  const drop = (x, y, z) => {
    flight.spawn({ x, y });
    sim.setPose(x, y, z);
    const events = [];
    flight.advance(3000, { ...CENTRED, throttle: 0.5 }, (ev) => { events.push(ev); });
    return events;
  };
  const house = terrain.houses.findIndex((h) => !h.shed);
  const h = terrain.houses[house];
  const onRoof = drop(h.x, h.y, h.z + h.height + 2);
  expect(onRoof[0].kind).toBe('house');
  expect(onRoof[0].index).toBe(house);
  expect(flight.curr[ST.Z]).toBeGreaterThan(h.z + h.height);

  const tree = terrain.trees[100];
  const brushed = drop(tree.x + tree.radius + 0.05, tree.y, tree.z + tree.height * 0.8);
  expect(brushed.some((ev) => ev.kind === 'tree' && ev.index === 100)).toBe(true);
});
