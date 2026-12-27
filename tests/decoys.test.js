/*
 * decoys.test.js: the garden shed and the rubber tanks: what is built round a
 * vehicle takes the hit for it, and what is full of air does not set a bird off.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { expect, test } from 'bun:test';
import { generateTerrain } from '../src/world/terrain.js';
import { placeHunt } from '../src/targets/hunt.js';
import { createPeople } from '../src/targets/people.js';
import { createProps, PROP_TYPES, MOST_BOXES } from '../src/targets/props.js';
import { routePose } from '../src/targets/route.js';
import { levelById } from '../src/mission/ladder.js';
import { createMission } from '../src/mission/mission.js';
import { createGuide, listTargets } from '../src/mission/guide.js';
import { headline, kindWord, strikeWords, whoWords } from '../src/ui/words.js';
import { createFlight } from '../src/sim/flight.js';
import { loadTestSim, CENTRED } from './helpers.js';

const maps = new Map();
function sortie(id, seed = levelById(id).seed) {
  const level = levelById(id);
  if (!maps.has(seed)) maps.set(seed, generateTerrain(seed));
  const terrain = maps.get(seed);
  const hunt = placeHunt(terrain, seed, { level });
  const people = createPeople(terrain, hunt, seed, { tuning: level.men });
  const props = createProps(terrain, hunt, seed, { scale: level.men.blastScale });
  const mission = createMission({ seed, terrain, hunt, people, props, pace: 'quick', level });
  mission.dispatch({ type: 'launch' });
  return { level, terrain, hunt, people, props, mission };
}

const whole = (props, ...types) => props.list.filter((p) => p.state === 'whole' && (types.length === 0 || types.includes(p.type))).length;
const PANELS = Object.keys(PROP_TYPES).filter((t) => PROP_TYPES[t].shields);

/* ---- The shed. ---- */

/* A bird against the box of the shed, there. */
function against(s, local) {
  const v = s.hunt.vehicles[0];
  const pose = routePose(s.terrain.roads[v.road], v.startDistance);
  const point = { x: pose.x + local.along * pose.hx - local.across * pose.hy, y: pose.y + local.along * pose.hy + local.across * pose.hx, z: pose.z + local.up };
  s.mission.dispatch({ type: 'contact', kind: 'vehicle', vehicle: 0, crash: true, speed: 14, time: 9, pos: point, point, local });
  return s.mission.lastStrike;
}
function nextBird(s) {
  for (let time = 0; s.mission.state !== 'flying' && s.mission.state !== 'result' && time < 30; time += 0.05) s.mission.dispatch({ type: 'frame', time });
  return s.mission.state;
}

test('the shed: a tank with two at a table in it, and the gnome is what is asked for', () => {
  const s = sortie('shed');
  expect(s.hunt).toMatchObject({ kind: 'shed', goal: { things: 1 } });
  expect(s.hunt.vehicles[0]).toMatchObject({ type: 'shed', speed: 4.5 });
  expect(s.hunt.people).toHaveLength(2);
  expect(s.props.list.filter((p) => p.counts).map((p) => p.type)).toEqual(['shedgnome']);
  expect(whole(s.props, ...PANELS)).toBe(18);
  expect(s.props.list.some((p) => p.solid)).toBe(false);
  expect(listTargets(s).map((t) => t.type)).toEqual(['vehicle']);
  expect(whoWords('shed', 2, s.level.words)).toBe('One shed, on tracks');
  expect(kindWord('shed', s.level.words)).toBe('garden gnomes');
  /* One of one is not worth counting on the display. */
  expect(s.mission.tally).toBe(null);
});

test('a hit on the roof takes some of the roof, and neither the tank nor the tea', () => {
  const s = sortie('shed');
  const strike = against(s, { along: -1, across: 1, up: 3.3 });
  expect([strike.verdict, strike.wrecks, strike.where]).toEqual([null, [], PROP_TYPES.roofsheet.name]);
  expect(s.people.list.map((p) => p.health)).toEqual(['ok', 'ok']);
  expect(s.people.vehicles[0]).toMatchObject({ verdict: null, state: 'flee' });
  const gone = strike.things.map((c) => c.type);
  expect(gone).toContain('roofsheet');
  expect(gone.every((t) => PANELS.includes(t) || ['stovepipe', 'rooftyre'].includes(t))).toBe(true);
  expect(strike.spared).toBe(0);
  /* About a third of it, and the replay shows them fly. */
  expect(gone.length).toBeGreaterThanOrEqual(3);
  expect(gone.length).toBeLessThanOrEqual(8);
  expect(strike.replay).not.toBe(null);
  expect(strikeWords(strike)).toBe('roof, 14 m/s');
  expect(nextBird(s)).toBe('flying');
  /* And the next one goes in where that has gone. */
  const second = against(s, { along: -1, across: 1, up: 3.3 });
  expect(second.verdict).toBe('destroyed');
  expect(second.where).toBe('turret roof');
  expect(second.encore).not.toBe(null);
  expect(whole(s.props)).toBe(0);
  expect(nextBird(s)).toBe('result');
  expect(headline(s.mission.result, s.level.words)).toBe('NO PLANNING PERMISSION');
});

test('every wall and both halves of the front take one bird', () => {
  for (const local of [{ along: 1, across: 2.15, up: 1.5 }, { along: -3.4, across: -2.15, up: 1 }, { along: 3.6, across: 0.8, up: 1.6 }, { along: 3, across: -0.4, up: 3.3 }]) {
    const s = sortie('shed');
    expect(against(s, local).verdict).toBe(null);
    nextBird(s);
    expect(against(s, local).verdict).not.toBe(null);
  }
});

test('the back is open: one bird, and the gnome comes down last, on his feet', () => {
  const s = sortie('shed');
  const strike = against(s, { along: -3.6, across: 0.4, up: 1.6 });
  expect([strike.verdict, strike.where]).toEqual(['destroyed', 'open back']);
  const gnome = strike.things.find((c) => c.type === 'shedgnome');
  const others = strike.things.filter((c) => c !== gnome).map((c) => c.flight?.up ?? 0);
  expect(gnome.flight.up).toBeGreaterThan(Math.max(...others));
  expect(strike.encore).toMatchObject({ x: gnome.flight.to.x, y: gnome.flight.to.y });
  expect(nextBird(s)).toBe('result');
  expect(s.mission.result.outcome).toBe('cleared');
});

test('in at the back, close by the door post, is in all the same', () => {
  for (const across of [-1.65, 1.65]) expect(against(sortie('shed'), { along: -3.6, across, up: 1.2 })).toMatchObject({ verdict: 'destroyed', where: 'open back' });
});

test('set off by hand a little way behind it, it still goes in; beside a wall it does not', () => {
  const beside = (along, across, up) => {
    const s = sortie('shed');
    const v = s.hunt.vehicles[0];
    const pose = routePose(s.terrain.roads[v.road], v.startDistance);
    const pos = { x: pose.x + along * pose.hx - across * pose.hy, y: pose.y + along * pose.hy + across * pose.hx, z: pose.z + up };
    s.mission.dispatch({ type: 'contact', kind: 'trigger', crash: true, speed: 14, time: 9, pos });
    return s.mission.lastStrike;
  };
  expect(beside(-5.2, 0.3, 1.8).verdict).toBe('destroyed');
  expect(beside(-9, 0, 1.8)).toMatchObject({ verdict: null, wrecks: [] });
  const wall = beside(0, 3, 1.5);
  expect(wall.wrecks).toEqual([]);
  expect(wall.things.length).toBeGreaterThan(0);
  expect(wall.casualties).toEqual([]);
});

test('every bird starts behind the shed, and has it before its nose', () => {
  const s = sortie('shed');
  const v = s.hunt.vehicles[0];
  const pose = routePose(s.terrain.roads[v.road], v.startDistance);
  const behind = ({ x, y, yaw }, at, hx, hy) => {
    const d = Math.hypot(at.x - x, at.y - y);
    expect(((at.x - x) * hx + (at.y - y) * hy) / d).toBeGreaterThan(0.9);
    expect(((at.x - x) * Math.cos(yaw) + (at.y - y) * Math.sin(yaw)) / d).toBeGreaterThan(0.99);
    expect(d).toBeLessThan(145);
  };
  behind(s.mission.launch, pose, pose.hx, pose.hy);
  s.props.ride([{ ...pose, speed: 6 }], s.people.list);
  against(s, { along: 1, across: 2.15, up: 1.5 });
  nextBird(s);
  behind(s.mission.launch, pose, pose.hx, pose.hy);
});

/* ---- The rubber tanks. ---- */

const RUBBER = ['rubbertank', 'limptank'];
function into(s, prop) {
  s.mission.dispatch({ type: 'contact', kind: 'prop', prop: prop.id, crash: true, speed: 15, time: 9, pos: { x: prop.x + 0.5, y: prop.y - 1.8, z: prop.z + 1.2 } });
  return s.mission.lastStrike;
}

test('nine tanks in a row on level ground, one of them real, two men behind that and one with a pump', () => {
  for (const seed of [levelById('balloons').seed, 7, 24]) {
    const s = sortie('balloons', seed);
    expect(s.hunt.kind).toBe('inflatable');
    const tanks = s.props.list.filter((p) => p.solid);
    expect(tanks).toHaveLength(9);
    expect(tanks.filter((p) => p.type === 'realtank')).toHaveLength(1);
    expect(tanks.filter((p) => p.counts)).toHaveLength(1);
    expect(tanks.length + s.people.list.length).toBeLessThanOrEqual(MOST_BOXES);
    /* Quarter turns, or the boxes do not fit them. */
    for (const p of tanks) expect(Math.abs(Math.sin(2 * p.heading))).toBeLessThan(1e-9);
    expect(listTargets(s).map((t) => t.id)).toEqual(['prop 0']);
  }
  /* The map does not give it away. */
  const s = sortie('balloons');
  const [real] = listTargets(s);
  const { x, y } = s.mission.targetArea;
  expect(Math.hypot(real.x - x, real.y - y)).toBeGreaterThan(4);
  /* The same seed is the same row. */
  expect(placeHunt(maps.get(7), 7, { level: levelById('balloons') })).toEqual(sortie('balloons', 7).hunt);
});

test('a bird in a rubber tank does not go off: that one flies away over the field, and nobody is hurt', () => {
  const s = sortie('balloons');
  const rubber = s.props.list.find((p) => p.type === 'rubbertank');
  const was = { x: rubber.x, y: rubber.y };
  const strike = into(s, rubber);
  expect(strike).toMatchObject({ dud: true, verdict: null, casualties: [], wrecks: [] });
  const [first, ...others] = strike.things;
  expect(first).toMatchObject({ id: rubber.id, after: 'thrown', delay: 0 });
  expect(Math.hypot(first.flight.to.x - was.x, first.flight.to.y - was.y)).toBeGreaterThan(38);
  expect(strike.encore).toMatchObject({ x: first.flight.to.x, after: first.flight.seconds });
  /* What it knocks on goes a moment later each. */
  let before = 0;
  for (const c of others) {
    expect(RUBBER).toContain(c.type);
    expect(c.delay).toBeGreaterThan(before);
    before = c.delay;
  }
  expect(others.length).toBeLessThanOrEqual(2);
  expect(rubber.solid).toBe(false);
  expect(s.people.list.every((p) => p.health === 'ok')).toBe(true);
  expect(strikeWords(strike)).toBe('rubber tank, 15 m/s');
  expect(nextBird(s)).toBe('flying');
});

test('nobody says which one it is for a while, and then he does', () => {
  const s = sortie('balloons');
  const [real] = listTargets(s);
  const guide = (setting) => createGuide({ level: s.level, setting, failures: 0, terrain: s.terrain, area: s.mission.targetArea });
  const pos = { x: real.x + 70, y: real.y + 6, z: real.z + 9 };
  const telemetry = { pos, heading: Math.PI, speed: 3, altitude: 9, bird: 1 };
  const g = guide('auto');
  const at = (g, time) => g.update({ time, telemetry, targets: listTargets(s), dt: 0.5 });
  let cue;
  for (let t = 0; t < 30; t += 0.5) {
    cue = at(g, t);
    expect(cue.bracket).toBe(null);
    if (cue.arrow) expect(cue.arrow).toMatchObject({ x: s.mission.targetArea.x, y: s.mission.targetArea.y });
  }
  for (let t = 30; t < 50; t += 0.5) cue = at(g, t);
  expect(cue.bracket?.id).toBe(real.id);
  expect(at(guide('always'), 0).bracket?.id).toBe(real.id);
});

test('some row somewhere goes over like dominoes', () => {
  const chains = [7, 24, 51].flatMap((seed) => {
    const s = sortie('balloons', seed);
    return s.props.list.filter((p) => p.type === 'rubbertank').slice(0, 3).map((p) => into(sortie('balloons', seed), p).things.length);
  });
  expect(Math.max(...chains)).toBeGreaterThan(1);
  expect(Math.min(...chains)).toBeLessThan(3);
});

test('the real one goes off, its turret comes down on a rubber one, and that is the end of the company', () => {
  const s = sortie('balloons');
  const real = s.props.list.find((p) => p.type === 'realtank');
  const strike = into(s, real);
  expect(strike.dud).toBe(false);
  const turret = strike.things.find((c) => c.type === 'tankturret');
  const under = strike.things.find((c) => RUBBER.includes(c.type) && c.flight?.from.x === turret.flight.to.x && c.flight.from.y === turret.flight.to.y);
  expect(under.delay).toBeGreaterThan(1.5);
  expect(strike.encore).toMatchObject({ x: turret.flight.to.x, y: turret.flight.to.y });
  expect(whole(s.props, ...RUBBER)).toBe(0);
  expect(nextBird(s)).toBe('result');
  expect(headline(s.mission.result, s.level.words)).toBe('THAT WAS THE TANK');
});

test('he runs from tank to tank and pumps, and a drone is not his department', () => {
  const s = sortie('balloons');
  const him = s.people.list[2];
  const seen = new Set();
  const bird = { x: him.x + 40, y: him.y + 20, z: him.z + 12, vx: 0, vy: 0, vz: 0, armed: true };
  let ran = 0;
  for (let t = 0; t < 70; t += 0.02) {
    s.people.step(0.02, bird);
    if (him.pose === 'pump') seen.add(him.tends);
    if (him.pose === 'run') ran += 0.02;
    expect(['pump', 'run']).toContain(him.pose);
  }
  expect(seen.size).toBeGreaterThanOrEqual(6);
  for (const id of seen) expect(RUBBER).toContain(s.props.list[id].type);
  expect(ran).toBeGreaterThan(5);
  /* The pump is in his hand on the way, and under his foot there. */
  const pump = s.props.list.find((p) => p.type === 'footpump');
  s.props.ride([], s.people.list);
  expect(Math.hypot(pump.x - him.x, pump.y - him.y)).toBeLessThan(0.6);
  /* Something goes off beside him: that he does notice. */
  s.people.blast({ x: him.x + 9, y: him.y + 9, z: him.z });
  s.people.step(0.02, null);
  expect(him.pose).not.toBe('pump');
});

test('in the physics: a bird flown at a rubber tank strikes that', async () => {
  const sim = await loadTestSim();
  const s = sortie('balloons');
  const flight = createFlight(sim);
  flight.load(s.terrain, s.hunt.vehicles, s.people, { props: s.props });
  const row = s.props.list.filter((p) => p.type === 'rubbertank');
  const [tank] = row;
  const yaw = tank.heading;
  flight.setAngleMode(true);
  flight.spawn({ x: tank.x - 8 * Math.cos(yaw), y: tank.y - 8 * Math.sin(yaw), yaw }, { air: { altitude: 1.1 } });
  let event = null;
  flight.advance(6000, { ...CENTRED, pitch: -0.7, throttle: 0.39 }, (e) => { event = e; return true; });
  expect(event?.kind).toBe('prop');
  expect(event.prop).toBe(tank.id);
});
