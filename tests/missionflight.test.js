/*
 * missionflight.test.js: whole hunts with the real physics module on the
 * fixture map: load, spawn, put the bird on a man or a moving vehicle, watch
 * the static and the spotter view, send the next bird into the same world,
 * read the report.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { loadTestSim, CENTRED } from './helpers.js';
import { fixtureTerrain } from './fixtures/terrain.js';
import { placeHunt } from '../src/targets/hunt.js';
import { createPeople } from '../src/targets/people.js';
import { createMission, replaySeconds, REPLAY, SPOTTER_SECONDS } from '../src/mission/mission.js';
import { createFlight, makeTelemetry } from '../src/sim/flight.js';
import { PARKED_HEIGHT } from '../src/config/flight.js';

const IDLE = { ...CENTRED, throttle: 0 };
const terrain = fixtureTerrain(1);

async function start(seed, kind) {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  const hunt = placeHunt(terrain, seed, { kind });
  const people = createPeople(terrain, hunt, seed);
  const mission = createMission({ seed, terrain, hunt, people });
  flight.load(terrain, hunt.vehicles, people);
  flight.spawn(mission.launch);
  return { sim, flight, hunt, people, mission, telemetry: makeTelemetry(), time: 0 };
}

/* What main.js does each rendered frame, 16 ms at a time, until the mission
 * leaves `whileState`. beforeFrame may move the drone by hand. */
function run(game, whileState, frames, beforeFrame) {
  const { flight, mission } = game;
  for (let i = 0; i < frames && mission.state === whileState; i += 1) {
    game.time += 0.016;
    if (mission.state === 'flying') {
      if (beforeFrame) beforeFrame(i);
      flight.advance(16, IDLE, (ev) => mission.dispatch(ev) !== 'flying');
    } else if (mission.state === 'spotter') {
      flight.coast(16);
    }
    mission.dispatch({ type: 'frame', time: game.time, telemetry: flight.telemetry(game.telemetry) });
  }
  return mission.state;
}

function launch(game, first = false) {
  game.mission.dispatch({ type: 'launch' });
  if (!first) game.flight.spawn(game.mission.launch, { keepWorld: true });
}

test('parked at the launch point, and a soft landing does not end anything', async () => {
  const game = await start(5, 'field');
  const { x, y } = game.mission.launch;
  launch(game, true);
  run(game, 'flying', 60);
  expect(game.telemetry.altitude).toBeLessThan(0.05);
  expect(game.telemetry.pos.z).toBeCloseTo(terrain.heightAt(x, y) + PARKED_HEIGHT, 1);
  run(game, 'flying', 200, (i) => {
    if (i === 0) game.sim.setPose(x, y, terrain.heightAt(x, y) + 0.4);
  });
  expect(game.mission.state).toBe('flying');
});

test('three birds in one world: a hole in the field, the first man, then the second', async () => {
  const seed = [1, 2, 3, 4, 5, 6, 7, 8].find((s) => placeHunt(terrain, s, { kind: 'field' }).people.length === 2);
  const game = await start(seed, 'field');
  const { sim, mission, people } = game;
  const [a, b] = people.list;

  launch(game, true);
  const { x, y } = mission.launch;
  run(game, 'flying', 400, (i) => {
    if (i === 0) sim.setPose(x + 20, y, terrain.heightAt(x + 20, y) + 25);
  });
  expect(mission.state).toBe('impact');
  expect(mission.lastStrike).toMatchObject({ bird: 1, kind: 'ground', cause: 'ground', casualties: [] });
  expect(mission.lastStrike.impactSpeed).toBeGreaterThan(10);
  expect(mission.lastStrike.nearest).toBeGreaterThan(500);
  expect(run(game, 'impact', 200)).toBe('spotter');
  const before = { x: a.x, y: a.y };
  const at = game.time;
  expect(run(game, 'spotter', 600)).toBe('next');
  expect(game.time - at).toBeCloseTo(replaySeconds(REPLAY.lead) + SPOTTER_SECONDS, 1);
  /* They have been walking all this time. */
  const later = { x: a.x, y: a.y };
  expect(Math.hypot(later.x - before.x, later.y - before.y)).toBeGreaterThan(1);

  /* The second bird finds them where they went, and lands on one. */
  const strike = (p) => (i) => { if (i === 0) sim.setPose(p.x, p.y, p.z + p.height + 0.5); };
  launch(game);
  expect([a.x, a.y]).toEqual([later.x, later.y]);
  run(game, 'flying', 200, strike(a));
  expect(mission.lastStrike).toMatchObject({ bird: 2, kind: 'person' });
  expect(a.health).toBe('dead');
  const body = { x: a.x, y: a.y };
  run(game, 'impact', 200);
  const survivor = { ...b };
  run(game, 'spotter', 600);
  if (b.health !== 'dead') {
    expect(Math.hypot(b.x - survivor.x, b.y - survivor.y)).toBeGreaterThan(0.2);
    expect(mission.state).toBe('next');
    launch(game);
    run(game, 'flying', 200, strike(b));
    run(game, 'impact', 200);
    run(game, 'spotter', 600);
  }
  expect([a.x, a.y]).toEqual([body.x, body.y]);
  expect(mission.state).toBe('result');
  expect(mission.result.outcome).toBe('cleared');
  expect(mission.result.people.every((p) => p.fate === 'dead' && p.bird >= 2)).toBe(true);
});

for (const kind of ['moto', 'van', 'armour']) {
  test(`${kind}: a bird put onto it on the move strikes it or a rider, and the wreck rolls on and stops`, async () => {
    const game = await start(3, kind);
    const { sim, flight, mission, people, hunt } = game;
    const v = hunt.vehicles[0];
    launch(game, true);
    run(game, 'flying', 30);
    const pose = flight.vehiclePoses[0];
    expect(pose.speed).toBeGreaterThan(3);
    run(game, 'flying', 200, (i) => {
      if (i < 2) sim.setPose(pose.x + 0.3 * pose.hx, pose.y + 0.3 * pose.hy, pose.z + v.clearance + v.height + 0.03);
    });
    expect(mission.state).toBe('impact');
    const { lastStrike } = mission;
    expect(['vehicle', 'person']).toContain(lastStrike.kind);
    if (lastStrike.kind === 'vehicle') {
      expect(lastStrike.where.length).toBeGreaterThan(3);
      expect(['destroyed', 'disabled']).toContain(lastStrike.verdict);
      expect(people.vehicles[0].verdict).toBe(lastStrike.verdict);
    }
    expect(lastStrike.casualties.length).toBe(2);
    expect(people.list.some((p) => p.health !== 'ok')).toBe(true);
    run(game, 'impact', 200);
    const { x, y } = lastStrike.kind === 'vehicle' ? mission.focus : pose;
    run(game, 'spotter', 250);
    const ran = Math.hypot(pose.x - x, pose.y - y);
    expect(ran).toBeGreaterThan(kind === 'armour' ? 1 : 3);
    expect(ran).toBeLessThan(16);
    expect(pose.speed).toBe(0);
  });
}

test('the same hunt flown twice is the same hunt', async () => {
  const fly = async () => {
    const game = await start(4, 'treeline');
    const { sim, people, mission } = game;
    launch(game, true);
    const [p] = people.list;
    run(game, 'flying', 700, (i) => {
      if (i < 600) sim.setPose(p.x - 60 + 0.08 * i, p.y + 4, p.z + 15);
    });
    run(game, 'impact', 100);
    run(game, 'spotter', 500);
    return { state: mission.state, strike: mission.lastStrike, men: people.list.map((m) => ({ ...m })) };
  };
  expect(await fly()).toEqual(await fly());
});
