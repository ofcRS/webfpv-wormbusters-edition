/*
 * world.test.js: the ground follows the terrain, solids are solid, and a
 * vehicle hit is reported with where it landed.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { loadTestSim, flatTerrain, CENTRED } from './helpers.js';
import { createFlight } from '../src/sim/flight.js';
import { roadInfo, shapeCount } from '../src/sim/world.js';
import { ST } from '../src/sim/sim.js';
import { PARKED_HEIGHT, CRASH_SPEED } from '../src/config/flight.js';

const IDLE = { ...CENTRED, throttle: 0 };

/* Let the drone fall from (x, y, z) with the motors held; collect contacts. */
function drop(flight, sim, x, y, z, ms = 3000) {
  flight.spawn({ x, y });
  sim.setPose(x, y, z);
  const events = [];
  flight.advance(ms, { ...CENTRED, throttle: 0.5 }, (ev) => { events.push(ev); });
  return events;
}

test('the ground plane follows a sloped terrain', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  /* A 10 percent slope rising to the north, 30 m up at the origin. */
  const terrain = flatTerrain({ heightAt: (x, y) => 30 + 0.1 * x });
  flight.load(terrain);
  for (const x of [-300, 0, 450]) {
    const events = drop(flight, sim, x, 40, terrain.heightAt(x, 40) + 3, 4000);
    expect(events[0].kind).toBe('ground');
    expect(events[0].speed).toBeGreaterThan(CRASH_SPEED);
    const s = flight.curr;
    const above = s[ST.Z] - terrain.heightAt(s[ST.X], s[ST.Y]);
    expect(above).toBeGreaterThan(-0.02);
    expect(above).toBeLessThan(0.2);
  }
});

test('a house is solid and its roof is ground', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  flight.load(flatTerrain({
    houses: [{ x: 20, y: 0, z: 0, sx: 8, sy: 6, height: 4 }],
    trees: [{ x: -20, y: 0, z: 0, height: 9, radius: 1.5 }],
  }));
  expect(shapeCount(sim)).toBe(2);

  /* Dropped over the roof: it comes to rest on top, and says so. */
  const events = drop(flight, sim, 20, 0, 7);
  expect(events.length).toBeGreaterThan(0);
  expect(events[0].kind).toBe('house');
  expect(events[0].index).toBe(0);
  expect(flight.curr[ST.Z]).toBeGreaterThan(4);
  expect(flight.curr[ST.Z]).toBeLessThan(4.2);

  /* Dropped beside the trunk, close enough to brush it on the way down. */
  const brushed = drop(flight, sim, -21.55, 0, 6);
  expect(brushed.some((ev) => ev.kind === 'tree' && ev.index === 0)).toBe(true);
  /* And it ends up outside the trunk, not inside it. */
  expect(Math.hypot(flight.curr[ST.X] + 20, flight.curr[ST.Y])).toBeGreaterThan(1.5);
});

test('a drone dropped onto a moving vehicle registers a hit and where', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  const points = [];
  for (let x = -200; x <= 200; x += 10) points.push({ x, y: 50, z: 0 });
  const truck = { type: 'truck', road: 0, startDistance: 100, speed: 10, length: 7, width: 2.5, height: 3, clearance: 0.4 };
  flight.load(flatTerrain({ roads: [{ points, width: 5, closed: false }] }), [truck]);
  expect(roadInfo(sim, 0).length).toBeCloseTo(400, 6);

  flight.spawn();
  const start = { ...flight.vehiclePoses[0] };
  expect(start.on).toBe(true);
  expect(start.x).toBeCloseTo(-100, 6);
  expect(start.y).toBeCloseTo(50, 6);

  /* It drives: after 2 s it is further along +x, and the pose says how fast. */
  flight.advance(2000, IDLE);
  const pose = flight.vehiclePoses[0];
  expect(pose.x).toBeGreaterThan(start.x + 5);
  expect(pose.hx).toBeCloseTo(1, 6);
  expect(pose.speed).toBeGreaterThan(5);

  /* Hold the drone 1 m over the truck's roof, 2 m ahead of its centre, for
   * a moment, then let go. */
  const events = [];
  for (let i = 0; i < 1500 && events.length === 0; i += 1) {
    const p = flight.vehiclePoses[0];
    if (i < 100) sim.setPose(p.x + 2, p.y, 3.4 + 1);
    flight.advance(1, IDLE, (ev) => { events.push(ev); return true; });
  }
  expect(events.length).toBe(1);
  const hit = events[0];
  expect(hit.kind).toBe('vehicle');
  expect(hit.crash).toBe(true);
  expect(hit.vehicle).toBe(0);
  expect(hit.local.up).toBeCloseTo(3.4, 1);
  expect(Math.abs(hit.local.along)).toBeLessThan(3.6);
  expect(Math.abs(hit.local.across)).toBeLessThan(1.3);
  /* Relative speed: the fall plus the truck driving out from under it. */
  expect(hit.speed).toBeGreaterThan(5);
});

test('a respawn rewinds the vehicles', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  const points = [{ x: 0, y: 0, z: 0 }, { x: 300, y: 0, z: 0 }];
  flight.load(flatTerrain({ roads: [{ points, width: 5, closed: false }] }), [
    { type: 'tank', road: 0, startDistance: 20, speed: 8, length: 7, width: 3.5, height: 2.3, clearance: 0.4 },
  ]);
  flight.spawn({ x: -50, y: 0 });
  flight.advance(3000, IDLE);
  const after = flight.vehiclePoses[0].x;
  flight.spawn({ x: -50, y: 0 });
  expect(flight.vehiclePoses[0].x).toBeCloseTo(20, 6);
  flight.advance(3000, IDLE);
  expect(flight.vehiclePoses[0].x).toBe(after);
  expect(flight.curr[ST.Z]).toBeCloseTo(PARKED_HEIGHT, 2);
});
