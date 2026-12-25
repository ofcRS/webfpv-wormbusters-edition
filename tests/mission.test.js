/*
 * mission.test.js: the order the mission writes (launch point, circle,
 * text) and its state machine: three birds, every way one can end, capture,
 * bleeding out, and giving up in each state. The men are real, the drone is
 * not; tests/missionflight.test.js flies it.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { flatTerrain } from './helpers.js';
import { fixtureTerrain } from './fixtures/terrain.js';
import { generateTerrain } from '../src/world/terrain.js';
import { placeHunt, HUNT_KINDS } from '../src/targets/hunt.js';
import { createPeople } from '../src/targets/people.js';
import { createMission, BIRDS, IMPACT_SECONDS, SPOTTER_SECONDS } from '../src/mission/mission.js';
import { LAUNCH_MIN, LAUNCH_MAX } from '../src/mission/plan.js';

const MAPS = [fixtureTerrain(1), generateTerrain(4)];
const WORDS = {
  makeFile: (seed, id) => ({ name: `file ${seed} ${id}` }),
  closing: (result) => ({ ledger: [['Birds', String(result.birdsUsed)]], line: result.outcome }),
  intelLine: (kind, count) => `${count} ${kind}`,
};

/* A flat map with `people` standing where they are told, 40 m apart. */
function duel(count = 2, extra = {}) {
  const terrain = flatTerrain();
  const people = Array.from({ length: count }, (_, id) => ({
    id, x: 0, y: 40 * id, heading: 0, path: [], trail: [{ x: -90, y: 40 * id }, { x: 0, y: 40 * id }],
    vehicle: null, seat: null, armed: false, nerve: 0.5, cloak: false, kit: 'white', ...extra,
  }));
  const hunt = { kind: 'field', vehicles: [], people };
  const men = createPeople(terrain, hunt, 1);
  const mission = createMission({ seed: 1, terrain, hunt, people: men, words: WORDS });
  return { terrain, hunt, men, mission, clock: { t: 0 } };
}

function contact(extra = {}) {
  return { type: 'contact', kind: 'ground', speed: 12, crash: true, time: 20, pos: { x: 500, y: 0, z: 0 }, ...extra };
}

const telemetry = (time, x, y, z, armed = true) => ({ time, armed, pos: { x, y, z } });

/* Frames of game time, the men living through them as main.js has them. */
function wait(game, seconds) {
  for (let t = 0; t < seconds; t += 0.1) {
    game.clock.t += 0.1;
    if (game.mission.state !== 'impact') for (let i = 0; i < 5; i += 1) game.men.step(0.02, null);
    game.mission.dispatch({ type: 'frame', time: game.clock.t });
  }
  return game.mission.state;
}

const through = (game) => wait(game, IMPACT_SECONDS + SPOTTER_SECONDS + 0.4);

test('the plan is the same for the same seed', () => {
  const plan = () => {
    const hunt = placeHunt(MAPS[0], 11);
    const { launch, targetArea, brief } = createMission({ seed: 11, terrain: MAPS[0], hunt, people: createPeople(MAPS[0], hunt, 11), words: WORDS });
    return { launch, targetArea, brief };
  };
  expect(plan()).toEqual(plan());
});

test('every kind, 45 seeds: an open launch point in range, and an honest circle', () => {
  for (const kind of Object.keys(HUNT_KINDS)) {
    for (let seed = 1; seed <= 45; seed += 1) {
      const terrain = MAPS[seed % 2];
      const hunt = placeHunt(terrain, seed, { kind });
      const { launch, targetArea, brief } = createMission({ seed, terrain, hunt, people: createPeople(terrain, hunt, seed), words: WORDS });
      for (const p of hunt.people) {
        const d = Math.hypot(p.x - launch.x, p.y - launch.y);
        expect(d).toBeGreaterThanOrEqual(LAUNCH_MIN);
        expect(d).toBeLessThanOrEqual(LAUNCH_MAX);
        expect(Math.hypot(p.x - targetArea.x, p.y - targetArea.y)).toBeLessThan(targetArea.radius);
      }
      expect(Math.max(Math.abs(launch.x), Math.abs(launch.y))).toBeLessThan(terrain.size / 2 - 50);
      for (const t of terrain.trees) if (Math.abs(t.x - launch.x) < 12) expect(Math.hypot(t.x - launch.x, t.y - launch.y)).toBeGreaterThan(t.radius + 5);
      for (const h of terrain.houses) {
        expect(Math.abs(h.x - launch.x) > h.sx / 2 + 5 || Math.abs(h.y - launch.y) > h.sy / 2 + 5).toBe(true);
      }
      expect(Math.abs(terrain.heightAt(launch.x + 5, launch.y) - terrain.heightAt(launch.x - 5, launch.y))).toBeLessThan(0.9);
      const dx = targetArea.x - launch.x;
      const dy = targetArea.y - launch.y;
      expect(launch.yaw).toBeCloseTo(Math.atan2(dy, dx), 9);
      expect(brief).toMatchObject({ kind, count: hunt.people.length, intel: `${hunt.people.length} ${kind}` });
      expect(brief.distance).toBeCloseTo(Math.hypot(dx, dy), 6);
      /* North is +x and west is +y. */
      expect(brief.bearing).toBeCloseTo(((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360, 6);
      expect(targetArea.radius).toBeLessThan(kind === 'moto' || kind === 'van' || kind === 'armour' ? 900 : 320);
    }
  }
});

test('one bird, one man: flying, static, spotter, report', () => {
  const game = duel(1);
  const { mission, men } = game;
  expect(mission.state).toBe('briefing');
  expect(mission.birds).toEqual({ total: BIRDS, used: 0, left: BIRDS });
  expect(mission.dispatch(contact())).toBe('briefing');
  expect(mission.dispatch({ type: 'launch' })).toBe('flying');
  expect(mission.birds).toEqual({ total: BIRDS, used: 1, left: BIRDS - 1 });
  mission.dispatch({ type: 'frame', time: 1, telemetry: telemetry(1, 700, 0, 0, false) });
  mission.dispatch({ type: 'frame', time: 2, telemetry: telemetry(2, 700, 0, 0) });
  mission.dispatch({ type: 'frame', time: 30, telemetry: telemetry(30, 300, 0, 0) });
  expect(mission.dispatch(contact({ kind: 'ground', speed: 1, crash: false }))).toBe('flying');
  expect(mission.dispatch(contact({ kind: 'person', person: 0, speed: 21, time: 40, pos: { x: 0, y: 0, z: 0 } }))).toBe('impact');
  /* He is struck in the same call. */
  expect(men.list[0].health).toBe('dead');
  expect(mission.focus).toEqual({ x: 0, y: 0, z: 0 });
  expect(mission.lastStrike).toMatchObject({ bird: 1, kind: 'person', impactSpeed: 21, cause: null, where: null, verdict: null });
  expect(mission.lastStrike.casualties).toMatchObject([{ id: 0, before: 'ok', after: 'dead', how: 'direct' }]);
  /* A second contact in the static changes nothing. */
  expect(mission.dispatch(contact())).toBe('impact');
  game.clock.t = 30;
  expect(wait(game, IMPACT_SECONDS - 0.2)).toBe('impact');
  expect(wait(game, 0.5)).toBe('spotter');
  expect(wait(game, SPOTTER_SECONDS - 0.7)).toBe('spotter');
  expect(wait(game, 0.8)).toBe('result');
  expect(mission.result).toMatchObject({
    outcome: 'cleared', kind: 'field', birdsUsed: 1, line: 'cleared', ledger: [['Birds', '1']],
    people: [{ id: 0, fate: 'dead', surrendered: false, how: 'direct', bird: 1, file: { name: 'file 1 0' } }],
  });
  expect(mission.result.flightTime).toBeCloseTo(38, 9);
  expect(mission.result.distance).toBeCloseTo(700, 6);
  expect(mission.result.strikes).toEqual([mission.lastStrike]);
  for (const type of ['launch', 'abandon', 'capture']) expect(mission.dispatch({ type, id: 0 })).toBe('result');
});

test('three birds: a miss, one man, the other man', () => {
  const game = duel(2);
  const { mission, men } = game;
  mission.dispatch({ type: 'launch' });
  mission.dispatch(contact({ kind: 'tree', index: 3 }));
  expect(mission.lastStrike).toMatchObject({ bird: 1, kind: 'tree', cause: 'tree', casualties: [] });
  expect(mission.lastStrike.nearest).toBeGreaterThan(490);
  expect(through(game)).toBe('next');
  /* It waits for the player. */
  expect(wait(game, 20)).toBe('next');
  mission.dispatch({ type: 'launch' });
  expect(mission.birds).toEqual({ total: 3, used: 2, left: 1 });
  const [a, b] = men.list;
  mission.dispatch(contact({ kind: 'person', person: a.id, pos: { x: a.x, y: a.y, z: 1 } }));
  expect(through(game)).toBe('next');
  mission.dispatch({ type: 'launch' });
  mission.dispatch(contact({ kind: 'trigger', pos: { x: b.x, y: b.y + 1, z: 1.2 } }));
  expect(mission.birds).toEqual({ total: 3, used: 3, left: 0 });
  expect(through(game)).toBe('result');
  expect(mission.result.outcome).toBe('cleared');
  expect(mission.result.people.map((p) => [p.fate, p.how, p.bird])).toEqual([['dead', 'direct', 2], ['dead', 'blast', 3]]);
  expect(mission.result.strikes.map((s) => s.kind)).toEqual(['tree', 'person', 'trigger']);
});

test('three misses: nothing, and they got away', () => {
  const game = duel(2);
  for (let bird = 1; bird <= BIRDS; bird += 1) {
    expect(game.mission.dispatch({ type: 'launch' })).toBe('flying');
    game.mission.dispatch(contact());
    expect(through(game)).toBe(bird < BIRDS ? 'next' : 'result');
  }
  expect(game.mission.result.outcome).toBe('nothing');
  expect(game.mission.result.people.map((p) => [p.fate, p.how, p.bird])).toEqual([['escaped', null, null], ['escaped', null, null]]);
});

test('shot down: the bird falls, and the warhead does not go off', () => {
  const game = duel(1);
  const { mission, men } = game;
  mission.dispatch({ type: 'launch' });
  expect(mission.dispatch(contact({ kind: 'shot', person: 0, pos: { x: 1, y: 0, z: 9 } }))).toBe('impact');
  expect(men.list[0].health).toBe('ok');
  expect(mission.focus).toEqual({ x: 1, y: 0, z: 0 });
  expect(mission.lastStrike).toMatchObject({ kind: 'shot', casualties: [], cause: null });
  expect(through(game)).toBe('next');
});

test('surrender, then capture: he lives, and the hunt can end in the air', () => {
  const game = duel(1, { nerve: 0.05 });
  const { mission, men } = game;
  mission.dispatch({ type: 'launch' });
  mission.dispatch({ type: 'frame', time: 1, telemetry: telemetry(1, 0, -10, 5) });
  expect(mission.dispatch({ type: 'capture', id: 0 })).toBe('flying');
  for (let i = 0; i < 400; i += 1) men.step(0.02, { x: men.list[0].x, y: men.list[0].y - 10, z: 5, vx: 0, vy: 0, vz: 0, armed: true });
  expect(men.list[0].pose).toBe('handsup');
  mission.dispatch({ type: 'frame', time: 9, telemetry: telemetry(9, 0, -10, 5) });
  expect(mission.dispatch({ type: 'capture', id: 0 })).toBe('result');
  expect(mission.result).toMatchObject({ outcome: 'cleared', birdsUsed: 1, strikes: [], people: [{ fate: 'captured', surrendered: true, how: null, bird: 1 }] });
  expect(mission.result.flightTime).toBeCloseTo(8, 9);
});

test('surrender, then killed: the report has both', () => {
  const game = duel(1, { nerve: 0.05 });
  const { mission, men } = game;
  mission.dispatch({ type: 'launch' });
  for (let i = 0; i < 400; i += 1) men.step(0.02, { x: men.list[0].x, y: men.list[0].y - 10, z: 5, vx: 0, vy: 0, vz: 0, armed: true });
  const { x, y } = men.list[0];
  mission.dispatch(contact({ kind: 'person', person: 0, pos: { x, y, z: 1 } }));
  expect(mission.lastStrike.casualties).toMatchObject([{ after: 'dead', surrendered: true }]);
  expect(through(game)).toBe('result');
  expect(mission.result.people).toMatchObject([{ fate: 'dead', surrendered: true, how: 'direct' }]);
});

test('a wounded man is alive until he bleeds out, and then the hunt is over', () => {
  /* A seed whose man is wounded by the first bird and bleeds. */
  let ended = 0;
  let waited = 0;
  for (let seed = 1; seed <= 30; seed += 1) {
    const terrain = flatTerrain();
    const hunt = { kind: 'field', vehicles: [], people: [{ id: 0, x: 0, y: 0, heading: 0, path: [], trail: [], vehicle: null, seat: null, armed: false, nerve: 0.5, cloak: false, kit: 'olive' }] };
    const men = createPeople(terrain, hunt, seed);
    const mission = createMission({ seed, terrain, hunt, people: men, words: WORDS });
    const game = { mission, men, clock: { t: 0 } };
    mission.dispatch({ type: 'launch' });
    mission.dispatch(contact({ pos: { x: 5, y: 0, z: 0 } }));
    if (men.list[0].health !== 'wounded') continue;
    expect(through(game)).toBe('next');
    if (wait(game, 130) === 'result') {
      ended += 1;
      expect(mission.result.people).toMatchObject([{ fate: 'dead', how: 'bled', bird: 1 }]);
      expect(mission.result).toMatchObject({ outcome: 'cleared', birdsUsed: 1 });
    } else {
      waited += 1;
      mission.dispatch({ type: 'abandon' });
      expect(mission.result).toMatchObject({ outcome: 'partial', people: [{ fate: 'wounded', bird: 1 }] });
    }
  }
  expect(ended).toBeGreaterThan(3);
  expect(waited).toBeGreaterThan(3);
});

test('giving up, in each state', () => {
  const game = duel(2);
  const { mission } = game;
  const abandon = () => mission.dispatch({ type: 'abandon' });
  expect(abandon()).toBe('briefing');
  mission.dispatch({ type: 'launch' });
  mission.dispatch({ type: 'frame', time: 1, telemetry: telemetry(1, 0, 0, 0) });
  mission.dispatch({ type: 'frame', time: 4, telemetry: telemetry(4, 0, 0, 60) });
  /* In the air: the bird is gone, the hunt is not. */
  expect(abandon()).toBe('next');
  expect(mission.lastStrike).toMatchObject({ bird: 1, kind: 'left', cause: null, casualties: [], impactSpeed: 0 });
  mission.dispatch({ type: 'launch' });
  mission.dispatch(contact());
  expect(abandon()).toBe('impact');
  game.clock.t = 10;
  wait(game, IMPACT_SECONDS + 0.3);
  expect(abandon()).toBe('spotter');
  expect(wait(game, SPOTTER_SECONDS + 0.2)).toBe('next');
  expect(abandon()).toBe('result');
  expect(mission.result).toMatchObject({ outcome: 'abandoned', birdsUsed: 2 });
  expect(mission.result.flightTime).toBeCloseTo(3, 9);
  expect(mission.result.distance).toBeCloseTo(60, 9);
  expect(abandon()).toBe('result');

  /* The last bird abandoned in the air is the end of it. */
  const last = duel(1).mission;
  for (let i = 0; i < BIRDS; i += 1) {
    last.dispatch({ type: 'launch' });
    last.dispatch({ type: 'abandon' });
  }
  expect(last.state).toBe('result');
  expect(last.result.outcome).toBe('abandoned');
});

test('a vehicle strike names the place and takes the crew', () => {
  const terrain = MAPS[0];
  const hunt = placeHunt(terrain, 2, { kind: 'moto' });
  const men = createPeople(terrain, hunt, 2);
  const mission = createMission({ seed: 2, terrain, hunt, people: men, words: WORDS });
  mission.dispatch({ type: 'launch' });
  const { x, y, z } = men.list[0];
  const v = hunt.vehicles[0];
  mission.dispatch(contact({
    kind: 'vehicle', vehicle: 0, speed: 30, pos: { x, y, z: z + 1.6 }, point: { x, y, z: z + 1.5 },
    local: { along: 0, across: 0, up: v.clearance + v.height },
  }));
  expect(mission.lastStrike).toMatchObject({ kind: 'vehicle', where: 'the riders', verdict: 'destroyed', cause: null });
  expect(mission.lastStrike.casualties.map((c) => c.how)).toEqual(['vehicle', 'vehicle']);
  expect(men.vehicles[0].verdict).toBe('destroyed');
  /* The account names what was struck off. */
  mission.dispatch({ type: 'abandon' });
  for (let t = 0; t < 40 && mission.state !== 'result'; t += 0.5) {
    mission.dispatch({ type: 'frame', time: t });
    if (mission.state === 'next') mission.dispatch({ type: 'abandon' });
  }
  expect(mission.result.vehicle).toBe('moto');
});

test('the real words fit the result', () => {
  const terrain = MAPS[0];
  const hunt = placeHunt(terrain, 3);
  const mission = createMission({ seed: 3, terrain, hunt, people: createPeople(terrain, hunt, 3) });
  expect(mission.brief.intel.length).toBeGreaterThan(5);
  mission.dispatch({ type: 'launch' });
  mission.dispatch({ type: 'abandon' });
  mission.dispatch({ type: 'abandon' });
  expect(mission.result.people[0].file.name.length).toBeGreaterThan(1);
  expect(mission.result.ledger.length).toBeGreaterThan(1);
  expect(mission.result.line.length).toBeGreaterThan(5);
});
