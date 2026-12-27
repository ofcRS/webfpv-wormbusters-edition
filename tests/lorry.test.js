/*
 * lorry.test.js: a truck with eighteen men in it, and with that every place
 * that used to count to two.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { generateTerrain } from '../src/world/terrain.js';
import { fixtureTerrain } from './fixtures/terrain.js';
import { loadTestSim } from './helpers.js';
import { placeHunt, HUNT_KINDS } from '../src/targets/hunt.js';
import { createPeople } from '../src/targets/people.js';
import { VEHICLE_LAYOUT } from '../src/targets/layout.js';
import { VEHICLE_TYPES } from '../src/targets/targets.js';
import { createMission } from '../src/mission/mission.js';
import { listTargets } from '../src/mission/guide.js';
import { openLevel } from '../src/mission/ladder.js';
import { makeFile, closing, nextLine } from '../src/mission/dossier.js';
import { headline, whoWords, kindWord } from '../src/ui/words.js';
import { countWords } from '../src/ui/nextbird.js';
import { createNotices } from '../src/ui/notices.js';
import { createVoice } from '../src/ui/voice.js';
import { createFlight } from '../src/sim/flight.js';
import { nextLaunch } from '../src/mission/plan.js';

const fixture = fixtureTerrain(1);
const DT = 0.02;

function lorry(seed, terrain = fixture, who = null) {
  const level = who && { who };
  const hunt = placeHunt(terrain, seed, { kind: 'lorry', level });
  return { hunt, people: createPeople(terrain, hunt, seed), terrain, seed };
}
const tally = (list) => {
  const out = { dead: 0, wounded: 0, ok: 0 };
  for (const p of list) out[p.health] += 1;
  return out;
};
const bedTop = (p) => ({ x: p.x, y: p.y, z: p.z + 2.9 });

test('eighteen men on eighteen seats, two in the cab and two benches that face each other', () => {
  const { hunt, people } = lorry(3);
  expect(hunt.kind).toBe('lorry');
  expect(hunt.vehicles.map((v) => v.type)).toEqual(['truck']);
  expect(hunt.people.length).toBe(18);
  expect(hunt.enough).toBe(15);
  expect(Object.keys(HUNT_KINDS)).not.toContain('lorry');
  const { seats, cabRear } = VEHICLE_LAYOUT.truck;
  const v = VEHICLE_TYPES.truck;
  expect(seats.filter((s) => s.along > cabRear).length).toBe(2);
  const bed = seats.filter((s) => s.along < cabRear);
  expect([bed.filter((s) => s.across > 0).length, bed.filter((s) => s.across < 0).length]).toEqual([8, 8]);
  for (const s of bed) {
    /* Knees to the middle. */
    expect(Math.sin(s.turn) * s.across).toBeLessThan(0);
    expect(Math.abs(s.along)).toBeLessThan(v.length / 2 - 0.2);
  }
  for (const a of bed) for (const b of bed) if (a !== b) expect(Math.hypot(a.along - b.along, a.across - b.across)).toBeGreaterThan(0.5);
  /* Each sits where his seat is, looking across. */
  people.ride(null);
  const spread = new Set(people.list.map((p) => p.heading.toFixed(2)));
  expect(spread.size).toBe(3);
});

test('a direct hit: about eleven dead, five hurt, two running, and that is enough', () => {
  const sum = { dead: 0, wounded: 0, ok: 0 };
  for (let seed = 1; seed <= 30; seed += 1) {
    const { hunt, people } = lorry(seed);
    const at = people.list[2 + (seed % 16)];
    const pos = bedTop(at);
    people.wreck(0, 'destroyed', pos);
    expect(people.blast(pos)).toEqual([]);
    const now = tally(people.list);
    expect(now.dead).toBeGreaterThanOrEqual(10);
    expect(now.dead).toBeLessThanOrEqual(12);
    expect(now.dead + now.wounded).toBeGreaterThanOrEqual(hunt.enough);
    for (const k of Object.keys(sum)) sum[k] += now[k];
    /* The dead lie apart, not in one heap. */
    const dead = people.list.filter((p) => p.health === 'dead');
    const wide = Math.max(...dead.map((p) => Math.hypot(p.x - dead[0].x, p.y - dead[0].y)));
    expect(wide).toBeGreaterThan(2);
    /* The rest get down once it has rolled out, and not all at once. */
    let first = null;
    let last = null;
    for (let t = 0; t < 14; t += DT) {
      people.step(DT, null);
      const off = people.list.filter((p) => p.vehicle === null).length;
      if (off > dead.length) first ??= t;
      if (off === 18) last ??= t;
    }
    expect(first).toBeGreaterThan(0.5);
    expect(last).toBeGreaterThan(first);
    expect(people.list.filter((p) => p.health === 'ok').every((p) => p.vehicle === null)).toBe(true);
  }
  expect(sum.dead / 30).toBeCloseTo(11, 0);
  expect(sum.wounded / 30).toBeGreaterThan(4);
  expect(sum.wounded / 30).toBeLessThan(6);
  expect(sum.ok / 30).toBeGreaterThan(1);
  expect(sum.ok / 30).toBeLessThan(3);
});

test('a charge beside it that only stops it: about seven dead, three who run, and one more bird does it', () => {
  let out = 0;
  let run = 0;
  for (let seed = 1; seed <= 30; seed += 1) {
    const { people } = lorry(seed);
    people.wreck(0, 'disabled', bedTop(people.list[2 + (seed % 16)]));
    const now = tally(people.list);
    out += now.dead + now.wounded;
    run += now.ok;
    expect(now.dead).toBeLessThan(10);
  }
  expect(out / 30).toBeCloseTo(15, 0);
  expect(run / 30).toBeCloseTo(3, 0);
});

function play({ hunt, people, terrain, seed }, level = null) {
  return createMission({ seed, terrain, hunt, people, pace: 'quick', level });
}

test('the hunt is over at fifteen of eighteen, hurt ones counted, and the result says so', () => {
  const game = lorry(5);
  const mission = play(game, { ...openLevel(0, 5), kind: 'lorry' });
  expect(mission.brief.count).toBe(18);
  expect(listTargets({ ...game, mission, poses: null }).length).toBe(1);
  mission.dispatch({ type: 'launch' });
  const pos = bedTop(game.people.list[6]);
  mission.dispatch({ type: 'contact', kind: 'vehicle', vehicle: 0, crash: true, speed: 14, time: 9, pos, point: pos, local: { along: -1, across: 0.2, up: 2.85 } });
  expect(mission.lastStrike).toMatchObject({ verdict: 'destroyed', wrecks: [{ slot: 0, verdict: 'destroyed' }] });
  for (let t = 0; t < 12 && mission.state !== 'result'; t += 0.1) mission.dispatch({ type: 'frame', time: t, telemetry: null });
  expect(mission.state).toBe('result');
  const { result } = mission;
  expect(result.outcome).toBe('cleared');
  expect(result.enough).toBe(15);
  expect(result.out).toBeGreaterThanOrEqual(15);
  expect(result.people.length).toBe(18);
  expect(headline(result)).toMatch(/^1[0-2] DEAD, \d HURT$/);
  expect(result.line.length).toBeGreaterThan(5);
});

test('fewer than enough is not enough, and `enough` can be asked for', () => {
  const game = lorry(5, fixture, { enough: 4 });
  expect(game.hunt.enough).toBe(4);
  const mission = play(game);
  mission.dispatch({ type: 'launch' });
  for (let i = 0; i < 3; i += 1) game.people.list[i].health = 'wounded';
  mission.dispatch({ type: 'frame', time: 1, telemetry: null });
  expect(mission.state).toBe('flying');
  game.people.list[3].health = 'dead';
  mission.dispatch({ type: 'frame', time: 1.1, telemetry: null });
  expect(mission.state).toBe('result');
  expect(mission.result).toMatchObject({ outcome: 'cleared', enough: 4, out: 4 });
});

test('everything that is written about them survives twenty-four', () => {
  const seen = [];
  for (let id = 0; id < 24; id += 1) {
    const file = makeFile(77, id);
    for (const key of ['name', 'region', 'before', 'reason', 'service', 'pocketImage', 'portrait', 'message', 'paid', 'prisoner']) expect(file[key].length).toBeGreaterThan(0);
    expect(file.pocket.length).toBe(2);
    seen.push(`${file.name} ${file.age} ${file.region}`);
  }
  expect(new Set(seen).size).toBe(24);
  expect(whoWords('lorry', 18)).toContain('Eighteen');
  expect(kindWord('lorry')).toBe('truck');
  const fates = ['dead', 'wounded', 'captured', 'escaped'];
  for (let seed = 1; seed < 60; seed += 1) {
    const people = Array.from({ length: 24 }, (_, id) => ({ id, fate: fates[(id * seed + (id >> 2)) % (1 + (seed % 4))], surrendered: false, how: 'vehicle', bird: 1, file: makeFile(1, id % 2) }));
    const result = { outcome: 'cleared', kind: 'lorry', vehicle: 'truck', birdsUsed: 1 + (seed % 3), birdsTotal: 3, flightTime: 40, strikes: [{ kind: 'vehicle', verdict: 'destroyed' }], people };
    const { ledger, line } = closing(result, seed);
    expect(ledger.length).toBeGreaterThan(3);
    expect(line).not.toMatch(/\bBoth\b|\bhe\b|\bthe other\b|One left/i);
    expect(headline(result)).toMatch(/^(ALL|\d+) (DEAD|TAKEN|HURT)/);
  }
});

test('what is said between two birds counts right', () => {
  const men = (n, extra) => Array.from({ length: n }, () => ({ health: 'ok', ...extra }));
  expect(countWords([...men(11, { health: 'dead' }), ...men(5, { health: 'wounded' }), ...men(2)])).toBe('11 dead. 5 crawling. Two left.');
  expect(countWords(men(18))).toBe('All still there.');
  expect(countWords(men(2))).toBe('Both still there.');
  const some = [...men(6, { health: 'dead' }), ...men(8), ...men(4, { health: 'wounded' })];
  for (let seed = 1; seed < 20; seed += 1) {
    expect(nextLine({ bird: 1, kind: 'vehicle', wrecks: [{ slot: 0, verdict: 'disabled' }] }, some, seed)).toMatch(/^(Fewer|They have stopped)/);
    expect(nextLine({ bird: 1, kind: 'ground', cause: 'ground', nearest: 6, wrecks: [] }, men(18, { vehicle: 0 }), seed)).toMatch(/stop to look|still driving/);
  }
  /* How many have died can be seen. */
  const notices = createNotices();
  for (let id = 0; id < 11; id += 1) notices.push({ type: 'died', id, line: null }, 1);
  expect(notices.current(1.1)).toBe(null);
});

test('who is being driven shouts by the same rule as everybody: one voice in eight seconds', () => {
  const voice = createVoice();
  const notices = createNotices(voice);
  const people = createPeople(fixture, placeHunt(fixture, 4, { kind: 'lorry' }), 4);
  const { x, y, z } = people.list[8];
  people.step(DT, { x, y, z: z + 20, armed: true });
  const [event] = people.takeEvents().filter((e) => e.type === 'spotted');
  expect(event.line.en).toEqual(expect.any(String));
  notices.push(event, 0);
  expect(notices.current(0.1).sub).toContain(event.line.ru);
  expect(voice.take()).toBe(false);
  notices.clear();
  notices.push(event, 4);
  expect(notices.current(4.1)).toBe(null);
});

test('in the physics: eighteen slots after the truck, it drives, is hit and rolls, and nobody is lost', async () => {
  const terrain = generateTerrain(8);
  const { hunt, people } = lorry(8, terrain);
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  flight.load(terrain, hunt.vehicles, people);
  flight.spawn({ x: 0, y: 0 });
  flight.coast(2000);
  const pose = flight.vehiclePoses[0];
  expect(pose.speed).toBeGreaterThan(5);
  /* Every man is where the truck is. */
  for (const p of people.list) expect(Math.hypot(p.x - pose.x, p.y - pose.y)).toBeLessThan(4);
  const at = { x: pose.x, y: pose.y };
  people.wreck(0, 'destroyed', { x: pose.x, y: pose.y, z: pose.z + 2.8 });
  flight.coast(500);
  expect(pose.speed).toBeGreaterThan(3);
  flight.coast(9000);
  expect(pose.speed).toBe(0);
  const ran = Math.hypot(pose.x - at.x, pose.y - at.y);
  expect(ran).toBeGreaterThan(4);
  expect(ran).toBeLessThan(16);
  expect(people.list.every((p) => p.vehicle === null)).toBe(true);
});

test('the next bird meets the truck from ahead, whichever man on the benches is nearest', () => {
  const terrain = generateTerrain(8);
  const { hunt, people } = lorry(8, terrain);
  people.step(DT, null);
  const driver = people.list[0];
  let ahead = 0;
  for (let id = 0; id < 18; id += 1) {
    const { x, y, z } = people.list[id];
    const launch = nextLaunch({ seed: 8, terrain, left: people.list, vehicles: hunt.vehicles, from: { x, y, z }, bird: 2 + id });
    const way = Math.atan2(launch.y - driver.y, launch.x - driver.x) - driver.heading;
    if (Math.cos(way) > 0.5) ahead += 1;
  }
  expect(ahead).toBe(18);
});
