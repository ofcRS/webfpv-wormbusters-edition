/*
 * mission.test.js: the order the mission writes (launch point, circle,
 * text) and its state machine: three birds, every way one can end, capture,
 * bleeding out, and giving up in each state; then quick pace, in which one
 * bird follows another by itself, and the hunt for a washing machine. The
 * men are real, the drone is not; tests/missionflight.test.js flies it.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { flatTerrain } from './helpers.js';
import { fixtureTerrain } from './fixtures/terrain.js';
import { generateTerrain } from '../src/world/terrain.js';
import { placeHunt, HUNT_KINDS } from '../src/targets/hunt.js';
import { createPeople } from '../src/targets/people.js';
import {
  createMission, replaySeconds, BIRDS, IMPACT_SECONDS, SPOTTER_SECONDS, QUICK_SECONDS, REPLAY, STRAYED,
} from '../src/mission/mission.js';
import { LAUNCH_MIN, LAUNCH_MAX, NEXT_MAX } from '../src/mission/plan.js';
import { levelById, openLevel } from '../src/mission/ladder.js';
import { WASHER_RADIUS } from '../src/mission/blast.js';

const MAPS = [fixtureTerrain(1), generateTerrain(4)];
const WORDS = {
  makeFile: (seed, id) => ({ name: `file ${seed} ${id}` }),
  closing: (result) => ({ ledger: [['Birds', String(result.birdsUsed)]], line: result.outcome }),
  intelLine: (kind, count) => `${count} ${kind}`,
};

/* A flat map with `people` standing where they are told, 40 m apart.
 * options go to createMission. */
function duel(count = 2, extra = {}, options = {}) {
  const terrain = flatTerrain();
  const people = Array.from({ length: count }, (_, id) => ({
    id, x: 0, y: 40 * id, heading: 0, path: [], trail: [{ x: -90, y: 40 * id }, { x: 0, y: 40 * id }],
    vehicle: null, seat: null, armed: false, nerve: 0.5, cloak: false, kit: 'white', ...extra,
  }));
  const hunt = { kind: 'field', vehicles: [], people };
  const men = createPeople(terrain, hunt, 1);
  const mission = createMission({ seed: 1, terrain, hunt, people: men, words: WORDS, ...options });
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

/* The hit from a moment before it, which the spotter's view begins with. */
const AGAIN = replaySeconds(REPLAY.lead);
const through = (game) => wait(game, IMPACT_SECONDS + AGAIN + SPOTTER_SECONDS + 0.4);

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
  expect(wait(game, AGAIN + SPOTTER_SECONDS - 0.7)).toBe('spotter');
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

test('the report knows what each man did and what became of the birds, and which page it is', () => {
  const asked = [];
  const page = { turn: 2, last: () => -1, resting: () => false };
  const words = { ...WORDS, makeFile: (seed, id, at) => { asked.push(at); return { name: 'x' }; } };
  const game = duel(2, { armed: true }, { words, page });
  const { mission } = game;
  mission.dispatch({ type: 'launch' });
  mission.dispatch({ type: 'frame', time: 1, telemetry: telemetry(1, 700, 0, 5) });
  mission.dispatch({ type: 'heard', event: { type: 'spotted', id: 0, line: { ru: 'Да.', en: 'Not today.' } } });
  mission.dispatch({ type: 'heard', event: { type: 'shot', id: 0, line: null } });
  mission.dispatch({ type: 'frame', time: 7, telemetry: telemetry(7, 300, 0, 5) });
  mission.dispatch(contact({ kind: 'person', person: 0, speed: 20, time: 8, pos: { x: 0, y: 0, z: 1 } }));
  game.clock.t = 8;
  expect(through(game)).toBe('next');
  mission.dispatch({ type: 'abandon' });
  const { facts, page: at } = mission.result;
  expect(at).toBe(page);
  expect(asked.every((p) => p === page)).toBe(true);
  expect(facts.men[0]).toMatchObject({ shots: 1, hits: 0, last: 'Not today.', armed: true });
  expect(facts.men[0].heard).toBeGreaterThanOrEqual(5);
  expect(facts.men[1]).toMatchObject({ heard: null, shots: 0, last: null });
  expect(facts).toMatchObject({ tree: 0, fast: 72, metres: 700 });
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
  expect(wait(game, AGAIN + SPOTTER_SECONDS + 0.2)).toBe('next');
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

/* ---- Quick pace. ---- */

const QUICK = { pace: 'quick', level: { ...levelById('two'), birds: 3 } };

test('quick: a miss is seen for a moment, then the next bird is in the air by itself', () => {
  const game = duel(2, {}, QUICK);
  const { mission, men } = game;
  const first = mission.launch;
  expect(first.air.altitude).toBeGreaterThan(5);
  mission.dispatch({ type: 'launch' });
  mission.dispatch(contact());
  expect(wait(game, QUICK_SECONDS.impact + 0.2)).toBe('spotter');
  expect(wait(game, QUICK_SECONDS.miss - 0.3)).toBe('spotter');
  expect(wait(game, 0.5)).toBe('flying');
  /* The whole wait after a miss. */
  expect(QUICK_SECONDS.impact + QUICK_SECONDS.miss).toBeLessThan(1.5);
  expect(mission.birds).toEqual({ total: 3, used: 2, left: 1 });
  expect(mission.launch).not.toEqual(first);
  /* Near the nearer of them, facing him, out of rifle range of both. */
  const away = men.list.map((p) => Math.hypot(p.x - mission.launch.x, p.y - mission.launch.y));
  expect(Math.min(...away)).toBeLessThanOrEqual(NEXT_MAX + 3);
  expect(Math.min(...away)).toBeGreaterThan(80);
  const him = men.list[away.indexOf(Math.min(...away))];
  const off = Math.atan2(him.y - mission.launch.y, him.x - mission.launch.x) - mission.launch.yaw;
  expect(Math.cos(off)).toBeGreaterThan(0.8);
  expect(mission.launch.air.altitude).toBeGreaterThan(5);
});

test('quick: a hit is looked at longer, skip ends the look, and the last man ends the hunt', () => {
  const game = duel(2, {}, QUICK);
  const { mission, men } = game;
  const [a, b] = men.list;
  mission.dispatch({ type: 'launch' });
  mission.dispatch(contact({ kind: 'person', person: 0, pos: { x: a.x, y: a.y, z: 1 } }));
  /* The static is not skipped. */
  expect(mission.dispatch({ type: 'skip' })).toBe('impact');
  wait(game, QUICK_SECONDS.impact + 0.2);
  expect(wait(game, AGAIN + QUICK_SECONDS.hit - 0.4)).toBe('spotter');
  expect(wait(game, 0.5)).toBe('flying');
  mission.dispatch(contact({ kind: 'person', person: 1, pos: { x: b.x, y: b.y, z: 1 } }));
  wait(game, QUICK_SECONDS.impact + 0.2);
  expect(mission.dispatch({ type: 'skip' })).toBe('result');
  expect(mission.result).toMatchObject({ outcome: 'cleared', birdsUsed: 2 });
  expect(mission.result).not.toHaveProperty('target');
});

test('quick: a bird given up goes through the static, the last one to the report', () => {
  const game = duel(1, {}, QUICK);
  const { mission } = game;
  mission.dispatch({ type: 'launch' });
  for (const used of [2, 3]) {
    expect(mission.dispatch({ type: 'abandon' })).toBe('impact');
    expect(mission.lastStrike.kind).toBe('left');
    expect(wait(game, QUICK_SECONDS.impact + 0.2)).toBe('flying');
    expect(mission.birds.used).toBe(used);
  }
  expect(mission.dispatch({ type: 'abandon' })).toBe('result');
  expect(mission.result.outcome).toBe('abandoned');
});

test('real pace waits for the player, skips when told to, and does not read the launch of a level', () => {
  const game = duel(2, {}, { pace: 'real', level: levelById('two') });
  const { mission, hunt } = game;
  for (const p of hunt.people) expect(Math.hypot(p.x - mission.launch.x, p.y - mission.launch.y)).toBeGreaterThanOrEqual(LAUNCH_MIN);
  expect(mission.launch).not.toHaveProperty('air');
  mission.dispatch({ type: 'launch' });
  mission.dispatch(contact());
  wait(game, IMPACT_SECONDS + 0.2);
  expect(mission.dispatch({ type: 'skip' })).toBe('next');
  expect(mission.dispatch({ type: 'skip' })).toBe('next');
});

test('quick, every kind, 30 seeds: birds start in the open, at their distance, in front of what drives', () => {
  for (const kind of Object.keys(HUNT_KINDS)) {
    for (let seed = 1; seed <= 30; seed += 1) {
      const terrain = MAPS[seed % 2];
      const level = openLevel(seed % 6, seed);
      const hunt = placeHunt(terrain, seed, { kind, level });
      const men = createPeople(terrain, hunt, seed, { tuning: level.men });
      const mission = createMission({ seed, terrain, hunt, people: men, words: WORDS, pace: 'quick', level });
      const open = ({ x, y }) => {
        for (const t of terrain.trees) if (Math.hypot(t.x - x, t.y - y) < t.radius + 0.5) return false;
        return terrain.houses.every((h) => Math.abs(h.x - x) > h.sx / 2 || Math.abs(h.y - y) > h.sy / 2);
      };
      const nearest = () => Math.min(...men.list.map((p) => Math.hypot(p.x - mission.launch.x, p.y - mission.launch.y)));
      expect(open(mission.launch)).toBe(true);
      expect(nearest()).toBeGreaterThanOrEqual(level.launch.min);
      expect(nearest()).toBeLessThanOrEqual(level.launch.max);
      for (const p of hunt.people) expect(Math.hypot(p.x - mission.targetArea.x, p.y - mission.targetArea.y)).toBeLessThan(mission.targetArea.radius);
      const game = { mission, men, clock: { t: 0 } };
      mission.dispatch({ type: 'launch' });
      mission.dispatch(contact({ pos: { ...mission.launch, z: 0 } }));
      expect(wait(game, 1.4)).toBe('flying');
      expect(open(mission.launch)).toBe(true);
      expect(nearest()).toBeLessThanOrEqual(NEXT_MAX + 3);
      const [p] = men.list;
      if (p.vehicle !== null) {
        expect((mission.launch.x - p.x) * Math.cos(p.heading) + (mission.launch.y - p.y) * Math.sin(p.heading)).toBeGreaterThan(40);
      }
    }
  }
});

test('quick: a bird that flies off is said to, then lost; one that comes back is not', () => {
  const game = duel(1, {}, QUICK);
  const { mission, clock } = game;
  const { x, y } = mission.launch;
  const fly = (seconds, at, altitude) => {
    for (let t = 0; t < seconds; t += 0.1) {
      clock.t += 0.1;
      mission.dispatch({ type: 'frame', time: clock.t, telemetry: { armed: true, time: clock.t, pos: { ...at, z: altitude }, altitude } });
    }
    return mission.state;
  };
  mission.dispatch({ type: 'launch' });
  fly(1, { x, y }, 15);
  expect(mission.astray).toBe(false);
  fly(1, { x, y }, 90);
  expect(mission.astray).toBe(true);
  /* Two seconds too high, and down again. */
  expect(fly(STRAYED.seconds - 1, { x, y }, STRAYED.up + 5)).toBe('flying');
  expect(fly(5, { x, y }, 20)).toBe('flying');
  expect(mission.astray).toBe(false);
  expect(fly(STRAYED.seconds + 0.3, { x, y }, STRAYED.up + 5)).not.toBe('flying');
  expect(mission.lastStrike).toMatchObject({ kind: 'strayed', casualties: [] });
  expect(wait(game, QUICK_SECONDS.impact + 0.2)).toBe('flying');
  expect(mission.birds.used).toBe(2);
  expect(mission.astray).toBe(false);
  /* Off the map sideways, low. */
  const out = { x: MAPS[0].size / 2 + STRAYED.out + 20, y: 0 };
  fly(STRAYED.seconds + 0.3, out, 20);
  expect(mission.lastStrike).toMatchObject({ bird: 2, kind: 'strayed' });
});

test('real pace: the sky has no end, as before', () => {
  const { mission, clock } = duel(1);
  mission.dispatch({ type: 'launch' });
  for (; clock.t < 30; clock.t += 0.5) mission.dispatch({ type: 'frame', time: clock.t, telemetry: { armed: true, time: clock.t, pos: { x: 9000, y: 0, z: 900 }, altitude: 900 } });
  expect([mission.state, mission.astray]).toEqual(['flying', false]);
});

/* ---- The hit from a moment before it. ---- */

test('the replay: a second and a bit, the last of it slower', () => {
  expect(REPLAY.lead).toBeGreaterThanOrEqual(1);
  expect(REPLAY.lead).toBeLessThanOrEqual(1.5);
  expect(replaySeconds(REPLAY.lead)).toBeCloseTo(REPLAY.lead + REPLAY.slow / REPLAY.rate - REPLAY.slow, 9);
  /* One so short that all of it is slow. */
  expect(replaySeconds(REPLAY.slow)).toBeCloseTo(REPLAY.slow / REPLAY.rate, 9);
});

test('which birds have a replay, and how much of one', () => {
  const end = (options, event) => {
    const { mission } = duel(2, {}, options);
    mission.dispatch({ type: 'launch' });
    mission.dispatch(event);
    return mission.lastStrike.replay;
  };
  const whole = { lead: REPLAY.lead, seconds: AGAIN };
  const him = contact({ kind: 'person', person: 0, pos: { x: 0, y: 0, z: 1 } });
  const beside = contact({ kind: 'trigger', pos: { x: 2, y: 0, z: 1 } });
  for (const options of [{}, QUICK]) {
    expect(end(options, him)).toEqual(whole);
    expect(end(options, beside)).toEqual(whole);
    /* Shot down, given up: it did not go off anywhere. */
    expect(end(options, { ...him, kind: 'shot' })).toBeNull();
    expect(end(options, { type: 'abandon' })).toBeNull();
    /* No more than it has flown, and nothing when that is nothing. */
    expect(end(options, { ...him, time: 0.6 }).lead).toBeCloseTo(0.6, 9);
    expect(end(options, { ...him, time: REPLAY.least / 2 })).toBeNull();
  }
  /* Into the field: with six seconds to look at the hole there is time to see
   * why; at quick pace there is not. */
  expect(end({}, contact())).toEqual(whole);
  expect(end(QUICK, contact())).toBeNull();
});

test('a vehicle that was only damaged was still hit', () => {
  const terrain = MAPS[0];
  const hunt = placeHunt(terrain, 3, { kind: 'armour' });
  const mission = createMission({ seed: 3, terrain, hunt, people: createPeople(terrain, hunt, 3), words: WORDS, ...QUICK });
  mission.dispatch({ type: 'launch' });
  const { x, y, z, clearance, length, width } = { ...hunt.vehicles[0], ...hunt.vehicles[0].path?.[0] };
  const pos = { x: x ?? 0, y: y ?? 0, z: z ?? 0 };
  mission.dispatch(contact({ kind: 'vehicle', vehicle: 0, speed: 2, pos, point: pos, local: { along: length / 2, across: width / 4, up: clearance + 0.3 } }));
  expect(mission.lastStrike.verdict).not.toBeNull();
  expect(mission.lastStrike.replay).toEqual({ lead: REPLAY.lead, seconds: AGAIN });
});

/* ---- The washing machine. ---- */

function laundry() {
  const level = levelById('whitegoods');
  const terrain = generateTerrain(level.seed);
  const hunt = placeHunt(terrain, level.seed, { level });
  const men = createPeople(terrain, hunt, level.seed);
  const mission = createMission({ seed: level.seed, terrain, hunt, people: men, pace: 'quick', level });
  mission.dispatch({ type: 'launch' });
  const at = (dx, up, extra = {}) => contact({ pos: { x: hunt.target.x + dx, y: hunt.target.y, z: hunt.target.z + up }, ...extra });
  return { hunt, men, mission, at, clock: { t: 0 } };
}

test('the washing machine: birds without end until one is near enough', () => {
  const game = laundry();
  const { mission, at, hunt } = game;
  expect(mission.target).toEqual({ ...hunt.target, heading: mission.target.heading, destroyed: false });
  const { launch } = mission;
  /* Its door is on the side the first bird comes from. */
  expect(Math.cos(mission.target.heading - Math.atan2(launch.y - hunt.target.y, launch.x - hunt.target.x))).toBeGreaterThan(0.8);
  for (let bird = 1; bird <= 12; bird += 1) {
    expect(mission.birds).toEqual({ total: Infinity, used: bird, left: Infinity });
    mission.dispatch(at(WASHER_RADIUS + 1.5, 0));
    expect(mission.lastStrike).toMatchObject({ kind: 'ground', cause: 'ground', verdict: null, casualties: [] });
    expect(mission.lastStrike.nearest).toBeCloseTo(WASHER_RADIUS + 1.2, 6);
    expect(wait(game, 1.5)).toBe('flying');
    /* The same way in every time. */
    expect(mission.launch).toEqual(launch);
  }
  mission.dispatch(at(WASHER_RADIUS, 0));
  expect(mission.target.destroyed).toBe(true);
  expect(mission.lastStrike).toMatchObject({ kind: 'ground', where: 'the washing machine', verdict: 'destroyed' });
  expect(wait(game, AGAIN + 1.8)).toBe('spotter');
  expect(wait(game, 1.5)).toBe('result');
  expect(mission.result).toMatchObject({ outcome: 'cleared', kind: 'washer', vehicle: null, people: [], birdsUsed: 13, target: { type: 'washer', destroyed: true } });
  expect(mission.result.line.length).toBeGreaterThan(5);
  /* It goes at the distance at which the F prompt comes up. */
  expect(WASHER_RADIUS).toBe(6);
  /* The hunt itself is as it was placed: a retry finds it standing. */
  expect(hunt.target).not.toHaveProperty('destroyed');
});

test('the washing machine: struck is destroyed; a bird shot down is not a bang', () => {
  const { mission, at } = laundry();
  mission.dispatch(at(0, 0.9, { kind: 'shot', person: 0 }));
  expect(mission.target.destroyed).toBe(false);
  const other = laundry();
  expect(other.mission.dispatch(other.at(0.4, 0.5, { kind: 'washer', speed: 14 }))).toBe('impact');
  expect(other.mission.lastStrike).toMatchObject({ kind: 'washer', verdict: 'destroyed', cause: null, impactSpeed: 14 });
  expect(other.mission.target.destroyed).toBe(true);
});
