/*
 * mission.test.js: the launch point and target area the mission chooses,
 * and its state machine for a hit, a crash, a light touch and giving up.
 * No physics here; tests/missionflight.test.js flies it for real.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { flatTerrain } from './helpers.js';
import { fixtureTerrain } from './fixtures/terrain.js';
import { placeTargets, VEHICLE_TYPES } from '../src/targets/targets.js';
import { startPose } from '../src/targets/route.js';
import { createMission, IMPACT_SECONDS } from '../src/mission/mission.js';
import { LAUNCH_MIN, LAUNCH_MAX } from '../src/mission/plan.js';

const terrain = fixtureTerrain(1);
const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);

function build(seed, map = terrain) {
  const targets = placeTargets(map, seed);
  return { targets, mission: createMission({ seed, terrain: map, targets }) };
}

function telemetry(time, x, y, z, armed = true) {
  return { time, armed, pos: { x, y, z } };
}

function contact(extra) {
  return { type: 'contact', kind: 'ground', speed: 12, crash: true, time: 20, pos: { x: 0, y: 0, z: 0 }, ...extra };
}

test('the plan is the same for the same seed', () => {
  const a = build(11).mission;
  const b = build(11).mission;
  expect([a.launch, a.targetArea, a.brief]).toEqual([b.launch, b.targetArea, b.brief]);
});

test('the launch point is open, near an edge and 1 to 3 km from the target', () => {
  const half = terrain.size / 2;
  for (const seed of SEEDS) {
    const { targets, mission } = build(seed);
    const { x, y, yaw } = mission.launch;
    const start = startPose(terrain, targets[0]);
    const range = Math.hypot(x - start.x, y - start.y);
    expect(range).toBeGreaterThanOrEqual(LAUNCH_MIN);
    expect(range).toBeLessThanOrEqual(LAUNCH_MAX);
    /* Inside the map, in the band along one of its edges. */
    const inset = half - Math.max(Math.abs(x), Math.abs(y));
    expect(inset).toBeGreaterThan(50);
    expect(inset).toBeLessThan(360);
    /* Not in a tree or a house, with room to take off. */
    for (const t of terrain.trees) expect(Math.hypot(t.x - x, t.y - y)).toBeGreaterThan(t.radius + 5);
    for (const h of terrain.houses) {
      expect(Math.abs(h.x - x) > h.sx / 2 + 5 || Math.abs(h.y - y) > h.sy / 2 + 5).toBe(true);
    }
    /* Flat enough to stand on. */
    expect(Math.abs(terrain.heightAt(x + 5, y) - terrain.heightAt(x - 5, y))).toBeLessThan(0.8);
    /* Facing roughly toward the target. */
    const toward = (Math.cos(yaw) * (start.x - x) + Math.sin(yaw) * (start.y - y)) / range;
    expect(toward).toBeGreaterThan(Math.cos((50 * Math.PI) / 180));
  }
});

test('the target area holds the target without pointing at it', () => {
  for (const seed of SEEDS) {
    const { targets, mission } = build(seed);
    const area = mission.targetArea;
    expect(area.radius).toBeGreaterThanOrEqual(300);
    expect(area.radius).toBeLessThanOrEqual(1200);
    for (const t of targets.filter((v) => v.primary)) {
      const p = startPose(terrain, t);
      const off = Math.hypot(p.x - area.x, p.y - area.y);
      expect(off).toBeLessThan(area.radius);
      expect(off).toBeGreaterThan(40);
    }
    /* The mission text agrees with the map. */
    const dx = area.x - mission.launch.x;
    const dy = area.y - mission.launch.y;
    expect(mission.brief.distance).toBeCloseTo(Math.hypot(dx, dy), 6);
    expect(mission.brief.bearing).toBeGreaterThanOrEqual(0);
    expect(mission.brief.bearing).toBeLessThan(360);
    expect(mission.brief.count).toBe(targets.filter((v) => v.primary).length);
    expect(mission.brief.types).toEqual(targets.filter((v) => v.primary).map((v) => v.type));
  }
});

test('compass bearings: east is 90, west is 270', () => {
  const road = { points: [{ x: 0, y: -1500, z: 0 }, { x: 0, y: 1500, z: 0 }], width: 5, closed: false };
  const map = flatTerrain({ roads: [road] });
  const mission = createMission({ seed: 4, terrain: map, targets: [{ type: 'truck', road: 0, startDistance: 1500, speed: 10, ...VEHICLE_TYPES.truck, primary: true }] });
  /* The truck starts at the origin driving toward +y, which is west. */
  expect(mission.brief.heading).toBeCloseTo(270, 6);
  const east = -(mission.targetArea.y - mission.launch.y);
  const north = mission.targetArea.x - mission.launch.x;
  expect(mission.brief.bearing).toBeCloseTo(((Math.atan2(east, north) * 180) / Math.PI + 360) % 360, 6);
});

test('a hit: flying, a second of static, then the result', () => {
  const { targets, mission } = build(3);
  expect(mission.state).toBe('briefing');
  expect(mission.dispatch(contact({ kind: 'vehicle', vehicle: 0 }))).toBe('briefing');
  expect(mission.dispatch({ type: 'launch' })).toBe('flying');
  /* Parked for 2 s, then armed and flown 300 m in a straight line. */
  mission.dispatch({ type: 'frame', time: 1, telemetry: telemetry(1, 0, 0, 0, false) });
  mission.dispatch({ type: 'frame', time: 2, telemetry: telemetry(2, 0, 0, 0, true) });
  mission.dispatch({ type: 'frame', time: 10, telemetry: telemetry(10, 300, 0, 0) });
  const v = targets[0];
  const top = v.clearance + v.height;
  const state = mission.dispatch(contact({
    kind: 'vehicle', vehicle: 0, part: 0, speed: 31, time: 12, pos: { x: 300, y: 40, z: 0 },
    local: { along: -2.6, across: 0.2, up: top },
  }));
  expect(state).toBe('impact');
  expect(mission.result).toBe(null);
  /* A second contact while the picture is static changes nothing. */
  expect(mission.dispatch(contact({ time: 12.1 }))).toBe('impact');
  expect(mission.dispatch({ type: 'frame', time: 10.02 })).toBe('impact');
  expect(mission.dispatch({ type: 'frame', time: 10.02 + IMPACT_SECONDS - 0.05 })).toBe('impact');
  expect(mission.dispatch({ type: 'frame', time: 10.02 + IMPACT_SECONDS })).toBe('result');
  const r = mission.result;
  expect(r.hit).toBe(true);
  expect(r.outcome).toBe('hit');
  expect(r.vehicle).toBe(0);
  expect(r.type).toBe(v.type);
  expect(r.primary).toBe(true);
  expect(typeof r.where).toBe('string');
  expect(['destroyed', 'disabled', 'damaged']).toContain(r.verdict);
  expect(r.impactSpeed).toBe(31);
  expect(r.flightTime).toBeCloseTo(10, 9);
  expect(r.distance).toBeCloseTo(340, 6);
  expect(r.local).toEqual({ along: -2.6, across: 0.2, up: top });
  expect(r.cause).toBe(null);
  /* Finished: nothing moves it on. */
  expect(mission.dispatch({ type: 'launch' })).toBe('result');
  expect(mission.dispatch({ type: 'abandon' })).toBe('result');
});

test('a tank struck on the engine deck is destroyed, on the frontal armour only damaged', () => {
  const tank = { type: 'tank', road: 0, startDistance: 500, speed: 8, ...VEHICLE_TYPES.tank, primary: true };
  const strike = (local) => {
    const mission = createMission({ seed: 1, terrain, targets: [tank] });
    mission.dispatch({ type: 'launch' });
    mission.dispatch(contact({ kind: 'vehicle', vehicle: 0, local }));
    mission.dispatch({ type: 'frame', time: 0 });
    mission.dispatch({ type: 'frame', time: 2 });
    return mission.result;
  };
  const top = tank.clearance + tank.height;
  expect(strike({ along: -2.5, across: 0, up: top })).toMatchObject({ hit: true, where: 'engine deck', verdict: 'destroyed' });
  expect(strike({ along: tank.length / 2, across: 0.4, up: 0.9 })).toMatchObject({ hit: true, where: 'frontal armour', verdict: 'damaged' });
});

test('a crash is a miss and says what was hit and how far the target was', () => {
  const { targets, mission } = build(3);
  mission.dispatch({ type: 'launch' });
  /* The physics says where the vehicles are: put the lead 30 m north of
   * the crash, driving north. */
  const v = targets[0];
  const poses = targets.map((_, i) => ({ on: true, x: 500 + 30 + v.length / 2 + 400 * i, y: 0, z: 0, hx: 1, hy: 0 }));
  mission.dispatch({ type: 'frame', time: 5, telemetry: telemetry(5, 400, 0, 20), vehicles: poses });
  expect(mission.dispatch(contact({ kind: 'tree', index: 7, speed: 18, time: 9, pos: { x: 500, y: 0, z: 1 } }))).toBe('impact');
  mission.dispatch({ type: 'frame', time: 5.1, vehicles: poses });
  mission.dispatch({ type: 'frame', time: 6.2, vehicles: poses });
  const r = mission.result;
  expect(mission.state).toBe('result');
  expect(r).toMatchObject({ hit: false, outcome: 'miss', cause: 'tree', vehicle: null, type: null, where: null, verdict: null, impactSpeed: 18 });
  expect(r.nearest.distance).toBeCloseTo(30, 6);
  expect(r.nearest.type).toBe(v.type);
  expect(r.freeFlight).toBe(false);
});

test('a miss distance is estimated when no vehicle poses were handed in', () => {
  const { targets, mission } = build(3);
  mission.dispatch({ type: 'launch' });
  const p = startPose(terrain, targets[0]);
  mission.dispatch(contact({ time: 0, pos: { x: p.x + 80, y: p.y, z: p.z } }));
  mission.dispatch({ type: 'frame', time: 0 });
  mission.dispatch({ type: 'frame', time: 1.5 });
  expect(mission.result.nearest.distance).toBeGreaterThan(60);
  expect(mission.result.nearest.distance).toBeLessThan(85);
});

test('light touches are ignored', () => {
  const { mission } = build(3);
  mission.dispatch({ type: 'launch' });
  expect(mission.dispatch(contact({ kind: 'ground', speed: 1.2, crash: false }))).toBe('flying');
  expect(mission.dispatch(contact({ kind: 'tree', speed: 3, crash: false }))).toBe('flying');
  expect(mission.dispatch(contact({ kind: 'house', speed: 4.9, crash: false }))).toBe('flying');
  expect(mission.dispatch({ type: 'frame', time: 30, telemetry: telemetry(30, 0, 0, 0) })).toBe('flying');
  expect(mission.result).toBe(null);
  expect(mission.dispatch(contact({ kind: 'house', speed: 5.1, crash: true }))).toBe('impact');
});

test('abandoning the flight is a miss, at once', () => {
  const { mission } = build(3);
  expect(mission.dispatch({ type: 'abandon' })).toBe('briefing');
  mission.dispatch({ type: 'launch' });
  mission.dispatch({ type: 'frame', time: 1, telemetry: telemetry(1, 0, 0, 0, true) });
  mission.dispatch({ type: 'frame', time: 4, telemetry: telemetry(4, 0, 0, 60) });
  expect(mission.dispatch({ type: 'abandon' })).toBe('result');
  expect(mission.result).toMatchObject({ hit: false, outcome: 'abandoned', cause: null, impactSpeed: 0 });
  expect(mission.result.flightTime).toBeCloseTo(3, 9);
  expect(mission.result.distance).toBeCloseTo(60, 9);
  expect(mission.result.nearest.distance).toBeGreaterThan(100);
});

test('a map with no roads is a free flight that a crash still ends', () => {
  const map = flatTerrain();
  const mission = createMission({ seed: 9, terrain: map, targets: placeTargets(map, 9) });
  expect(mission.targetArea).toBe(null);
  expect(mission.brief).toBe(null);
  expect(Math.abs(mission.launch.x)).toBeLessThan(2000);
  expect(Math.abs(mission.launch.y)).toBeLessThan(2000);
  expect(Number.isFinite(mission.launch.yaw)).toBe(true);
  mission.dispatch({ type: 'launch' });
  mission.dispatch(contact({}));
  mission.dispatch({ type: 'frame', time: 3 });
  mission.dispatch({ type: 'frame', time: 4.5 });
  expect(mission.result).toMatchObject({ hit: false, outcome: 'miss', cause: 'ground', nearest: null, freeFlight: true });
});
