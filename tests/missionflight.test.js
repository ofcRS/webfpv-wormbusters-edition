/*
 * missionflight.test.js: a whole mission with the real physics module on
 * the fixture map: load, spawn at the launch point, put the drone onto a
 * moving vehicle, and read the result. Also a crash into the ground.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { loadTestSim, CENTRED } from './helpers.js';
import { fixtureTerrain } from './fixtures/terrain.js';
import { placeTargets } from '../src/targets/targets.js';
import { createMission } from '../src/mission/mission.js';
import { createFlight, makeTelemetry } from '../src/sim/flight.js';
import { PARKED_HEIGHT } from '../src/config/flight.js';

const IDLE = { ...CENTRED, throttle: 0 };
const terrain = fixtureTerrain(1);

/* What main.js does each rendered frame, 16 ms at a time, until the mission
 * leaves `while`. beforeStep may move the drone by hand. */
function run(flight, mission, clock, whileState, frames, beforeFrame) {
  const telemetry = makeTelemetry();
  for (let i = 0; i < frames && mission.state === whileState; i += 1) {
    clock.time += 0.016;
    if (mission.state === 'flying') {
      if (beforeFrame) beforeFrame(i);
      flight.advance(16, IDLE, (ev) => mission.dispatch(ev) !== 'flying');
    }
    mission.dispatch({ type: 'frame', time: clock.time, telemetry: flight.telemetry(telemetry), vehicles: flight.vehiclePoses });
  }
}

async function start(seed) {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  const targets = placeTargets(terrain, seed);
  const mission = createMission({ seed, terrain, targets });
  flight.load(terrain, targets);
  flight.spawn(mission.launch);
  return { sim, flight, targets, mission, clock: { time: 0 } };
}

for (const seed of [1, 2, 7]) {
  test(`seed ${seed}: a drone put onto the moving lead vehicle is a hit with a location`, async () => {
    const { sim, flight, targets, mission, clock } = await start(seed);
    /* Parked at the launch point, on the ground, looking at the area. */
    const { x, y } = mission.launch;
    expect(flight.curr[0 + 1]).toBeCloseTo(x, 6);
    expect(mission.state).toBe('briefing');
    mission.dispatch({ type: 'launch' });
    run(flight, mission, clock, 'flying', 60);
    expect(mission.state).toBe('flying');
    expect(flight.telemetry().altitude).toBeLessThan(0.05);
    expect(flight.telemetry().pos.z).toBeCloseTo(terrain.heightAt(x, y) + PARKED_HEIGHT, 1);

    /* Hold the drone just over the lead vehicle's nose for a moment, then
     * let it fall: the vehicle drives on under it, so it lands amidships. */
    const lead = targets[0];
    const top = lead.clearance + lead.height;
    const before = { ...flight.vehiclePoses[0] };
    run(flight, mission, clock, 'flying', 200, (i) => {
      const p = flight.vehiclePoses[0];
      if (i < 6) sim.setPose(p.x + 2.5 * p.hx, p.y + 2.5 * p.hy, p.z + top + 0.6);
    });
    expect(mission.state).toBe('impact');
    expect(mission.result).toBe(null);
    const moved = Math.hypot(flight.vehiclePoses[0].x - before.x, flight.vehiclePoses[0].y - before.y);
    expect(moved).toBeGreaterThan(1);

    /* The picture holds static for a second, then the result is there. */
    const impactAt = clock.time;
    run(flight, mission, clock, 'impact', 200);
    expect(mission.state).toBe('result');
    expect(clock.time - impactAt).toBeGreaterThan(0.95);
    expect(clock.time - impactAt).toBeLessThan(1.1);

    const r = mission.result;
    expect(r.hit).toBe(true);
    expect(r.vehicle).toBe(0);
    expect(r.type).toBe(lead.type);
    expect(r.primary).toBe(true);
    expect(r.local.up).toBeCloseTo(top, 1);
    expect(Math.abs(r.local.along)).toBeLessThan(lead.length / 2 + 0.1);
    expect(r.where.length).toBeGreaterThan(3);
    expect(['destroyed', 'disabled', 'damaged']).toContain(r.verdict);
    expect(r.impactSpeed).toBeGreaterThan(3);
    expect(r.flightTime).toBeGreaterThan(0.9);
    if (lead.type === 'truck') expect(r.where).toBe('cargo bed');
  });
}

test('a drone dropped into a field is a miss that names the ground and the distance', async () => {
  const { sim, flight, targets, mission, clock } = await start(5);
  mission.dispatch({ type: 'launch' });
  run(flight, mission, clock, 'flying', 10);
  const { x, y } = mission.launch;
  run(flight, mission, clock, 'flying', 400, (i) => {
    if (i === 0) sim.setPose(x + 20, y, terrain.heightAt(x + 20, y) + 25);
  });
  expect(mission.state).toBe('impact');
  run(flight, mission, clock, 'impact', 200);
  const r = mission.result;
  expect(r).toMatchObject({ hit: false, outcome: 'miss', cause: 'ground', where: null });
  expect(r.impactSpeed).toBeGreaterThan(10);
  /* The lead has been driving all this time; the miss is measured to where
   * the physics has it now. */
  const p = flight.vehiclePoses[r.nearest.vehicle];
  expect(targets[r.nearest.vehicle].primary).toBe(true);
  expect(r.nearest.distance).toBeGreaterThan(900);
  expect(r.nearest.distance).toBeCloseTo(Math.hypot(p.x - x - 20, p.y - y), -1);
});

test('landing softly and brushing the ground does not end the mission', async () => {
  const { sim, flight, mission, clock } = await start(5);
  mission.dispatch({ type: 'launch' });
  const { x, y } = mission.launch;
  run(flight, mission, clock, 'flying', 200, (i) => {
    if (i === 0) sim.setPose(x, y, terrain.heightAt(x, y) + 0.4);
  });
  expect(mission.state).toBe('flying');
  expect(mission.dispatch({ type: 'abandon' })).toBe('result');
  expect(mission.result.outcome).toBe('abandoned');
});
