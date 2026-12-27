/*
 * world.test.js: the ground follows the terrain, solids are solid, a
 * vehicle hit is reported with where it landed, and men are solid, go on
 * without a bird, and can shoot one down.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { loadTestSim, flatTerrain, CENTRED } from './helpers.js';
import { createFlight } from '../src/sim/flight.js';
import { createPeople } from '../src/targets/people.js';
import { roadInfo, shapeCount } from '../src/sim/world.js';
import { ST } from '../src/sim/sim.js';
import { HOVER_THROTTLE } from '../src/input/keyboard.js';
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

/* Men on a flat map; `crew` puts them on a vehicle instead. */
async function withMen(men, { vehicles = [], roads = [], seed = 1 } = {}) {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  const terrain = flatTerrain({ roads });
  const hunt = {
    kind: 'field', vehicles,
    people: men.map((m, id) => ({
      id, x: 0, y: 0, heading: 0, path: [], trail: [], vehicle: null, seat: null,
      armed: false, nerve: 0.5, cloak: false, kit: 'white', ...m,
    })),
  };
  const people = createPeople(terrain, hunt, seed);
  flight.load(terrain, vehicles, people);
  flight.spawn({ x: -300, y: 0 });
  return { sim, flight, people };
}

const roadX = { points: Array.from({ length: 61 }, (_, i) => ({ x: -300 + 10 * i, y: 50, z: 0 })), width: 5, closed: false };
const van = { type: 'van', road: 0, startDistance: 200, speed: 10, length: 4.4, width: 2, height: 1.8, clearance: 0.3, primary: true, crew: [0, 1] };

test('a man is solid, standing or lying, and the event says who', async () => {
  const { sim, flight, people } = await withMen([{}, { x: 30 }]);
  const [, b] = people.list;
  let hit = null;
  sim.setPose(30, 0, 1.8);
  flight.advance(1500, IDLE, (ev) => { hit = ev; return ev.crash; });
  expect(hit).toMatchObject({ type: 'contact', kind: 'person', person: 1, crash: true });
  /* On top of him, whichever way he has settled down to wait. */
  expect(hit.pos.z).toBeGreaterThan(0.9);
  expect(Math.abs(hit.pos.z - b.height)).toBeLessThan(0.25);
  expect(hit.speed).toBeGreaterThan(2);
  expect(hit.speed).toBeLessThan(CRASH_SPEED);

  /* Knocked flat: the same drop now goes further down. */
  people.blast({ x: 30, y: 9, z: 0.2 });
  expect(b.pose).toBe('prone');
  flight.spawn({ x: -300, y: 0 }, { keepWorld: true });
  sim.setPose(b.x, b.y, 2.6);
  hit = null;
  flight.advance(1500, IDLE, (ev) => { hit = ev; return ev.crash; });
  expect(hit).toMatchObject({ kind: 'person', person: 1 });
  expect(hit.pos.z).toBeLessThan(0.6);

  /* A dead man is not an obstacle. */
  people.blast({ x: b.x, y: b.y, z: 0.5 }, { direct: 1 });
  flight.spawn({ x: -300, y: 0 }, { keepWorld: true });
  sim.setPose(b.x, b.y, 2.6);
  hit = null;
  flight.advance(1500, IDLE, (ev) => { hit = ev; return ev.crash; });
  expect(hit.kind).toBe('ground');
});

test('the trigger goes off in the air, once, and only with the motors live', async () => {
  const { sim, flight } = await withMen([{}]);
  expect(flight.trigger()).toBe(false);
  flight.advance(20, IDLE);
  flight.advance(100, { ...CENTRED, throttle: 0.4 });
  expect(flight.armed).toBe(true);
  sim.setPose(-300, 0, 30);
  flight.advance(5, { ...CENTRED, throttle: 0.4 });
  expect(flight.trigger()).toBe(true);
  const events = [];
  expect(flight.advance(16, { ...CENTRED, throttle: 0.4 }, (ev) => { events.push(ev); return true; })).toBe(1);
  expect(events).toMatchObject([{ kind: 'trigger', crash: true }]);
  expect(events[0].pos.z).toBeGreaterThan(29);
  flight.advance(16, { ...CENTRED, throttle: 0.4 }, (ev) => { events.push(ev); });
  expect(events.length).toBe(1);
});

test('a man with a rifle brings a hovering bird down', async () => {
  let shot = null;
  for (let seed = 1; seed <= 12 && !shot; seed += 1) {
    const { sim, flight } = await withMen([{ armed: true, nerve: 0.95 }], { seed });
    flight.advance(20, IDLE);
    flight.advance(20, { ...CENTRED, throttle: 0.4 });
    for (let i = 0; i < 1000 && !shot; i += 1) {
      sim.setPose(-20, 0, 6);
      flight.advance(20, { ...CENTRED, throttle: 0.35 }, (ev) => {
        if (ev.kind === 'shot') shot = ev;
        return ev.crash;
      });
    }
  }
  expect(shot).toMatchObject({ type: 'contact', kind: 'shot', person: 0, crash: true });
});

test('coasting: the vehicle and the men go on with no bird, and keepWorld carries on', async () => {
  const path = [{ x: 0, y: 0 }, { x: 200, y: 0 }];
  const { flight, people } = await withMen([{ path }], { vehicles: [{ ...van, crew: [] }], roads: [roadX] });
  const from = flight.vehiclePoses[0].x;
  for (let i = 0; i < 300; i += 1) flight.coast(i % 2 === 0 ? 17 : 16);
  const after = flight.vehiclePoses[0].x;
  expect(after - from).toBeGreaterThan(40);
  expect(after - from).toBeLessThan(52);
  expect(people.list[0].x).toBeGreaterThan(3);
  const man = people.list[0].x;
  flight.spawn({ x: -300, y: 0 }, { keepWorld: true });
  expect(flight.vehiclePoses[0].x).toBeCloseTo(after, 6);
  expect(people.list[0].x).toBe(man);
  flight.advance(1000, IDLE);
  expect(flight.vehiclePoses[0].x - after).toBeCloseTo(10, 0);
  /* Without it the vehicle starts over. */
  flight.spawn({ x: -300, y: 0 });
  expect(flight.vehiclePoses[0].x).toBeCloseTo(from, 6);
});

test('coasting is the same world as flying through the same time', async () => {
  const end = async (move) => {
    const path = [{ x: 0, y: 0 }, { x: 200, y: 30 }];
    const { flight, people } = await withMen([{ path }], { vehicles: [{ ...van, crew: [] }], roads: [roadX] });
    move(flight);
    return [people.list[0].x, people.list[0].y, people.list[0].phase, flight.vehiclePoses[0].x];
  };
  const flown = await end((f) => { for (let i = 0; i < 500; i += 1) f.advance(16, IDLE); });
  const coasted = await end((f) => { for (let i = 0; i < 800; i += 1) f.coast(10); });
  expect(coasted).toEqual(flown);
});

test('a wreck runs out and stands there solid, at an angle to the axes too', async () => {
  /* A road at 37 degrees: a standing vehicle must keep its heading. */
  const slant = { points: Array.from({ length: 61 }, (_, i) => ({ x: -240 + 8 * i, y: 100 - 180 + 6 * i, z: 0 })), width: 5, closed: false };
  const men = [0, 1].map((seat) => ({ vehicle: 0, seat }));
  const { sim, flight, people } = await withMen(men, { vehicles: [van], roads: [slant] });
  const pose = flight.vehiclePoses[0];
  flight.advance(20, IDLE);
  flight.advance(20, { ...CENTRED, throttle: 0.2 });
  /* A bird over it only makes it go faster. */
  for (let i = 0; i < 100; i += 1) {
    sim.setPose(pose.x, pose.y, 15);
    flight.advance(20, { ...CENTRED, throttle: 0.2 });
  }
  expect(people.vehicles[0].state).toBe('flee');
  expect(people.list.every((p) => p.vehicle === 0)).toBe(true);
  expect(pose.speed).toBeGreaterThan(1.1 * van.speed);
  people.wreck(0, 'disabled');
  const at = { x: pose.x, y: pose.y };
  flight.advance(200, IDLE);
  expect(pose.speed).toBeGreaterThan(3);
  flight.coast(8000);
  expect(Math.hypot(pose.x - at.x, pose.y - at.y)).toBeGreaterThan(5);
  expect(people.vehicles[0].stopped).toBe(true);
  expect(people.list.every((p) => p.vehicle === null)).toBe(true);
  const { x, y } = pose;
  expect(pose.speed).toBe(0);
  expect(pose.hx).toBeCloseTo(0.8, 3);
  flight.coast(8000);
  flight.spawn({ x: -300, y: 0 }, { keepWorld: true });
  flight.advance(2000, IDLE);
  expect(Math.hypot(flight.vehiclePoses[0].x - x, flight.vehiclePoses[0].y - y)).toBeLessThan(0.02);

  /* 1.7 m ahead of its centre along the nose is roof; 1.7 m to the side is
   * not, though a box square to the axes would reach there. */
  const land = (along, across) => {
    let hit = null;
    flight.spawn({ x: -300, y: 0 }, { keepWorld: true });
    sim.setPose(x + 0.8 * along - 0.6 * across, y + 0.6 * along + 0.8 * across, 3);
    flight.advance(1200, IDLE, (ev) => { hit ??= ev; return true; });
    return hit;
  };
  const roof = land(1.7, 0);
  expect(roof).toMatchObject({ kind: 'vehicle', vehicle: 0, crash: true });
  expect(roof.local.up).toBeCloseTo(2.1, 1);
  expect(roof.local.along).toBeCloseTo(1.7, 0);
  expect(land(0, 1.7).kind).toBe('ground');
});

test('each vehicle keeps its own clock: one stops, the other goes on as if nothing had been', async () => {
  const other = { ...van, startDistance: 80, crew: [] };
  const both = async (stop) => {
    const { flight, people } = await withMen([], { vehicles: [{ ...van, startDistance: 20, crew: [] }, other], roads: [roadX] });
    flight.coast(1000);
    if (stop) people.vehicles[0].roll();
    for (let i = 0; i < 400; i += 1) flight.coast(16);
    return { flight, people };
  };
  const [a, b] = [await both(false), await both(true)];
  expect(b.people.vehicles.map((v) => v.stopped)).toEqual([true, false]);
  expect(b.flight.vehiclePoses[0].speed).toBe(0);
  expect(b.flight.vehiclePoses[1].x).toBeCloseTo(a.flight.vehiclePoses[1].x, 6);
  expect(a.flight.vehiclePoses[0].x - b.flight.vehiclePoses[0].x).toBeGreaterThan(20);
  const { x } = b.flight.vehiclePoses[0];
  b.flight.coast(5000);
  expect(b.flight.vehiclePoses[0].x).toBeCloseTo(x, 2);
});

test('a washing machine in a field is solid, a hit on it is always a crash, and it goes with the map', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  const terrain = flatTerrain();
  const at = { type: 'washer', x: 5, y: 7, z: 0, heading: 0.4 };
  flight.load(terrain, [], null, { target: at });
  const events = drop(flight, sim, 5, 7, 1.0, 600);
  expect(events[0]).toMatchObject({ kind: 'washer', crash: true });
  expect(events[0].speed).toBeLessThan(CRASH_SPEED);
  expect(events[0].pos.z).toBeGreaterThan(0.85);
  /* Beside it there is only snow, and a respawn leaves it standing. */
  expect(drop(flight, sim, 6, 7, 1.0, 600).every((ev) => ev.kind === 'ground')).toBe(true);
  expect(drop(flight, sim, 5, 7, 1.0, 600)[0].kind).toBe('washer');

  /* Beside a man: each is reported as what he is. */
  const people = createPeople(terrain, {
    vehicles: [],
    people: [{ id: 0, x: -5, y: 7, heading: 0, path: [], trail: [], vehicle: null, seat: null, armed: false, nerve: 0.5, cloak: false, kit: 0 }],
  }, 1);
  flight.load(terrain, [], people, { target: at });
  const man = people.list[0];
  expect(drop(flight, sim, man.x, man.y, 2.2, 400)[0]).toMatchObject({ kind: 'person', person: 0 });
  expect(drop(flight, sim, 5, 7, 1.0, 600)[0].kind).toBe('washer');

  flight.load(terrain);
  expect(drop(flight, sim, 5, 7, 1.0, 600)[0].kind).toBe('ground');
});

test('a bird can start in the air: level, motors running, and it stays about there', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  flight.setAngleMode(true);
  flight.load(flatTerrain({ heightAt: () => 20 }));
  flight.spawn({ x: 3, y: 4, yaw: 1 }, { air: { altitude: 15 } });
  expect(flight.armed).toBe(true);
  expect(flight.curr[ST.Z]).toBeCloseTo(35, 6);
  const events = [];
  for (let i = 0; i < 5; i += 1) {
    flight.advance(1000, { ...CENTRED, throttle: HOVER_THROTTLE }, (ev) => { events.push(ev); });
    expect(Math.abs(flight.curr[ST.Z] - 35)).toBeLessThan(1);
  }
  expect(Math.hypot(flight.curr[ST.X] - 3, flight.curr[ST.Y] - 4)).toBeLessThan(0.5);
  expect(events).toEqual([]);
  expect(flight.trigger()).toBe(true);
  /* The next one is parked again if nobody says otherwise. */
  flight.spawn();
  expect(flight.armed).toBe(false);
});
