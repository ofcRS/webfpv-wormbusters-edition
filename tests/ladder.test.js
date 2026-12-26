/*
 * ladder.test.js: the ten sorties are what the start of the game promises:
 * each fixed seed gives the men, the ground and the way in that the sortie
 * is about; the open hunt gets harder with heat; a stuck player gets a hand;
 * and the record of all that survives a bad browser.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { generateTerrain } from '../src/world/terrain.js';
import { createRng } from '../src/util/rng.js';
import { placeHunt } from '../src/targets/hunt.js';
import { createPeople } from '../src/targets/people.js';
import { sightLine } from '../src/targets/sight.js';
import { routePose } from '../src/targets/route.js';
import { createMission } from '../src/mission/mission.js';
import { AIR_ALTITUDE } from '../src/mission/plan.js';
import { createFlight } from '../src/sim/flight.js';
import { stepKeyboard, HOVER_THROTTLE } from '../src/input/keyboard.js';
import { loadTestSim } from './helpers.js';
import { MEN_TUNING } from '../src/targets/tuning.js';
import { LEVELS, levelById, openLevel, helpedLevel, createProgress, HEAT_MAX, SKIP_AFTER } from '../src/mission/ladder.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/* Each sortie as the game builds it, once. */
const SORTIES = Object.fromEntries(LEVELS.map((level) => {
  const { seed } = level;
  const terrain = generateTerrain(seed);
  const hunt = placeHunt(terrain, seed, { level });
  const people = createPeople(terrain, hunt, seed, { tuning: level.men });
  const mission = createMission({ seed, terrain, hunt, people, pace: 'quick', level });
  const { launch } = mission;
  const eye = { x: launch.x, y: launch.y, z: terrain.heightAt(launch.x, launch.y) + launch.air.altitude };
  const sees = (p) => sightLine(terrain, eye, { x: p.x, y: p.y, z: terrain.heightAt(p.x, p.y) + 1 });
  const trees = (p, reach) => terrain.trees.filter((t) => dist(t, p) < reach).length;
  const off = (p) => {
    const a = Math.atan2(p.y - launch.y, p.x - launch.x) - launch.yaw;
    return Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
  };
  return [level.id, { level, terrain, hunt, people, mission, launch, sees, trees, off }];
}));

test('ten sorties, in order, each whole and each with its own map', () => {
  expect(LEVELS.map((l) => l.id)).toEqual(['whitegoods', 'standing', 'footprints', 'warm', 'hands', 'two', 'shooter', 'moto', 'van', 'armour']);
  expect(new Set(LEVELS.map((l) => l.seed)).size).toBe(10);
  let before = null;
  for (const level of LEVELS) {
    for (const key of ['title', 'order', 'adds']) expect(level[key].length).toBeGreaterThan(3);
    expect(['full', 'some']).toContain(level.help);
    expect(['man', 'trail']).toContain(level.pointAt);
    expect(Object.keys(level.men).sort()).toEqual(Object.keys(MEN_TUNING).sort());
    expect(levelById(level.id)).toBe(level);
    if (before) {
      /* Further to go, a shorter reach for the machine. */
      expect(level.launch.max).toBeGreaterThanOrEqual(before.launch.max);
      expect(level.lock).toBeLessThanOrEqual(before.lock);
    }
    /* One man is five birds, two are six: more would be a long evening. */
    if (level.target === 'men') expect(level.birds).toBe(level.who.count === 2 ? 6 : 5);
    /* The first two wait for the first key, and can be done with that key. */
    expect([level.waits, level.launch.glide === true]).toEqual([before === null || before.id === 'whitegoods', level.waits]);
    before = level;
  }
  expect(levelById('open')).toBe(null);
});

test('every sortie: the kind it asks for, a launch in the air at its distance, an honest circle', () => {
  for (const { level, hunt, terrain, mission, launch, off } of Object.values(SORTIES)) {
    expect(hunt.kind).toBe(level.kind);
    const marks = hunt.target ? [hunt.target] : hunt.people;
    const near = Math.min(...marks.map((m) => dist(m, launch)));
    expect(near).toBeGreaterThanOrEqual(level.launch.min);
    expect(near).toBeLessThanOrEqual(level.launch.max);
    for (const m of marks) expect(dist(m, mission.targetArea)).toBeLessThan(mission.targetArea.radius);
    expect(mission.targetArea.radius).toBeLessThan(level.area + 110);
    if (level.launch.glide) {
      expect(launch.air.altitude).toBeGreaterThan(3);
      expect(launch.air.altitude).toBeLessThan(AIR_ALTITUDE);
    } else expect(launch.air.altitude).toBe(AIR_ALTITUDE);
    /* What there is to look for is in front of the lens. */
    expect(off(marks[0])).toBeLessThan(0.7);
    for (const t of terrain.trees) if (dist(t, launch) < 12) expect(dist(t, launch)).toBeGreaterThan(t.radius + 5);
    expect(mission.birds.left).toBe(level.birds);
    expect(mission.brief.intel).toBe(level.order);
  }
});

test('1 to 3: nothing between the bird and what it is for', () => {
  const { whitegoods, standing, footprints } = SORTIES;
  expect(whitegoods.hunt.people).toEqual([]);
  expect(whitegoods.hunt.target).toMatchObject({ type: 'washer' });
  expect(whitegoods.sees(whitegoods.hunt.target)).toBe(true);
  expect(whitegoods.trees(whitegoods.hunt.target, 100)).toBe(0);
  const [man] = standing.hunt.people;
  expect(standing.hunt.people).toHaveLength(1);
  expect(standing.sees(man)).toBe(true);
  expect(standing.trees(man, 100)).toBe(0);
  expect(man).toMatchObject({ armed: false, stands: true, path: [] });
  /* The trail begins near the bird and ends at the man, who is far. */
  const [walker] = footprints.hunt.people;
  expect(footprints.hunt.people).toHaveLength(1);
  expect(footprints.sees(walker.trail[0])).toBe(true);
  expect(dist(walker.trail[0], footprints.launch)).toBeLessThan(100);
  expect(dist(walker.trail[0], walker)).toBeGreaterThan(90);
  expect(footprints.trees(walker, 60)).toBe(0);
});

test('4 to 7: trees and an evening, a meek one, two of them, a steady one', () => {
  const { warm, hands, two, shooter } = SORTIES;
  expect(warm.hunt.people).toHaveLength(1);
  expect(warm.trees(warm.hunt.people[0], 60)).toBeGreaterThan(14);
  /* The sky is picked from the seed (src/render/sky.js): yellow evening. */
  expect(createRng(warm.level.seed, 'sky').pick(['white', 'white', 'white', 'lead', 'lead', 'evening', 'evening'])).toBe('evening');
  expect(warm.level.light).toBe('evening');
  expect(hands.hunt.people).toHaveLength(1);
  expect(hands.hunt.people[0].nerve).toBeLessThan(0.2);
  expect(two.hunt.people).toHaveLength(2);
  expect(shooter.hunt.people).toHaveLength(1);
  expect(shooter.hunt.people[0]).toMatchObject({ armed: true });
  expect(shooter.hunt.people[0].nerve).toBeGreaterThan(0.85);
  expect(shooter.trees(shooter.hunt.people[0], 60)).toBe(0);
});

test('8 to 10: it comes towards the bird, and has road ahead for minutes', () => {
  for (const [id, type] of [['moto', 'moto'], ['van', 'van'], ['armour', 'tank']]) {
    const { hunt, terrain, launch } = SORTIES[id];
    const [v] = hunt.vehicles;
    expect(v.type).toBe(type);
    expect(hunt.people).toHaveLength(2);
    const at = (t) => routePose(terrain.roads[v.road], v.startDistance + v.speed * t);
    expect(dist(at(0), launch) - dist(at(10), launch)).toBeGreaterThan(40);
    for (let t = 0; t <= 180; t += 2) {
      const p = at(t);
      expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(terrain.size / 2 - 250);
      expect(p.back).toBe(at(0).back);
    }
  }
});

test('the meek one gives up to a bird that comes near and stays', () => {
  const { level } = SORTIES.hands;
  const { hunt, terrain } = SORTIES.hands;
  const people = createPeople(terrain, hunt, level.seed, { tuning: level.men });
  const [him] = people.list;
  const d = { x: him.x - 90, y: him.y, z: him.z + 9, vx: 0, vy: 0, vz: 0, armed: true };
  let seconds = 0;
  for (; seconds < 60 && him.pose !== 'handsup'; seconds += 0.02) {
    const far = dist(d, him);
    const v = far > 45 ? 10 : far > 15 ? 4 : 0;
    d.vx = (v * (him.x - d.x)) / far;
    d.vy = (v * (him.y - d.y)) / far;
    d.x += d.vx * 0.02;
    d.y += d.vy * 0.02;
    people.step(0.02, d);
  }
  expect(him.pose).toBe('handsup');
  expect(seconds).toBeLessThan(40);
  expect(people.capture(0)).toBe(true);
});

test('the open hunt gets harder with every step of heat, and stops at the top', () => {
  let cold = openLevel(0, 7);
  expect(cold).toMatchObject({ id: 'open', seed: 7, kind: null, order: null, target: 'men', birds: 4, help: 'some', waits: false });
  for (let heat = 1; heat <= HEAT_MAX; heat += 1) {
    const hot = openLevel(heat, 7);
    expect(hot.launch.min).toBeGreaterThan(cold.launch.min);
    expect(hot.area).toBeGreaterThan(cold.area);
    expect(hot.lock).toBeLessThan(cold.lock);
    expect(hot.men.hearRadius).toBeGreaterThan(cold.men.hearRadius);
    expect(hot.men.shotChance[1]).toBeGreaterThan(cold.men.shotChance[1]);
    expect(hot.men.runScale).toBeGreaterThan(cold.men.runScale);
    expect(hot.men.blastScale).toBeLessThan(cold.men.blastScale);
    expect(hot.birds).toBeLessThanOrEqual(cold.birds);
    cold = hot;
  }
  /* Three birds at the top, and never without a hint. */
  expect(cold).toMatchObject({ help: 'some', birds: 3 });
  expect(openLevel(0, 7, { pace: 'real' }).birds).toBe(3);
  expect(cold.lock).toBeGreaterThan(0);
  expect(openLevel(99, 7)).toEqual(openLevel(HEAT_MAX, 7));
  expect(openLevel(-3, 7)).toEqual(openLevel(0, 7));
});

test('about one open hunt in three is at night: from heat 1, by its seed, at either pace; the ten never', () => {
  const seeds = Array.from({ length: 3000 }, (_, i) => 1 + i * 7919);
  const dark = seeds.filter((seed) => openLevel(1, seed).light === 'night');
  expect(dark.length / seeds.length).toBeGreaterThan(0.3);
  expect(dark.length / seeds.length).toBeLessThan(0.37);
  for (const seed of seeds.slice(0, 200)) {
    expect(openLevel(0, seed).light).toBe(null);
    const { light } = openLevel(1, seed);
    expect([null, 'night']).toContain(light);
    expect(openLevel(HEAT_MAX, seed).light).toBe(light);
    expect(openLevel(3, seed, { pace: 'real' }).light).toBe(light);
  }
  for (const level of LEVELS) expect(level.light).not.toBe('night');
});

test('at real pace the open hunt is the hunt it always was', () => {
  const seed = 5;
  const terrain = generateTerrain(seed);
  const level = openLevel(4, seed, { pace: 'real' });
  const hunt = placeHunt(terrain, seed, { level });
  expect(hunt).toEqual(placeHunt(terrain, seed));
  const men = (tuning) => {
    const people = createPeople(terrain, hunt, seed, { tuning });
    for (let t = 0; t < 30; t += 0.02) people.step(0.02, { x: people.list[0].x - 80 + 3 * t, y: people.list[0].y, z: 40, vx: 3, vy: 0, vz: 0, armed: true });
    people.blast({ x: people.list[0].x + 4, y: people.list[0].y, z: people.list[0].z });
    return people;
  };
  expect(level.men).toBe(null);
  expect(men(level.men).list).toEqual(men(undefined).list);
  const plan = (extra) => {
    const { launch, targetArea, brief, birds } = createMission({ seed, terrain, hunt, people: men(null), ...extra });
    return { launch, targetArea, brief, birds };
  };
  expect(plan({ pace: 'real', level })).toEqual(plan({}));
  expect(plan({}).launch).not.toHaveProperty('air');
});

test('two failures in a row: a step more help and a longer lock; the arrow tells in the end', () => {
  const some = levelById('hands');
  expect(helpedLevel(some, 1)).toBe(some);
  expect(helpedLevel(some, 2)).toMatchObject({ help: 'full', pointAt: 'man' });
  expect(helpedLevel(some, 2).lock).toBeGreaterThan(some.lock);
  const trail = levelById('footprints');
  expect(helpedLevel(trail, 2)).toMatchObject({ help: 'full', pointAt: 'man' });
  const hot = { ...openLevel(5, 1), help: 'none' };
  expect(helpedLevel(hot, 2).help).toBe('some');
  expect(helpedLevel(hot, 4).help).toBe('full');
  expect(helpedLevel(hot, 40).lock).toBe(helpedLevel(hot, 4).lock);
});

function shelf(text = null) {
  return { text, getItem() { return this.text; }, setItem(_, value) { this.text = value; } };
}

test('the record: cleared goes on, failed stays, skipped is let go', () => {
  const storage = shelf();
  const p = createProgress(storage);
  expect(p.current).toBe('whitegoods');
  p.record('whitegoods', { cleared: false, birds: 3, seconds: 60 });
  expect([p.next(), p.done('whitegoods'), p.failures('whitegoods')]).toEqual(['whitegoods', false, 1]);
  p.record('whitegoods', { cleared: true, birds: 2, seconds: 40 });
  expect([p.current, p.done('whitegoods'), p.failures('whitegoods')]).toEqual(['whitegoods', true, 0]);
  expect(p.best('whitegoods')).toEqual({ birds: 2, seconds: 40 });
  p.record('whitegoods', { cleared: true, birds: 2, seconds: 55 });
  expect(p.best('whitegoods')).toEqual({ birds: 2, seconds: 40 });
  p.record('whitegoods', { cleared: true, birds: 1, seconds: 90 });
  expect(p.best('whitegoods')).toEqual({ birds: 1, seconds: 90 });
  /* The page is closed on the report: the next visit goes on. */
  expect(createProgress(storage).current).toBe('standing');
  expect(p.next()).toBe('standing');

  for (let i = 0; i < SKIP_AFTER; i += 1) {
    expect(p.offersSkip('standing')).toBe(false);
    p.record('standing', { cleared: false });
  }
  expect(p.offersSkip('standing')).toBe(true);
  expect(p.skip('standing')).toBe('footprints');
  expect([p.current, p.done('standing')]).toEqual(['footprints', false]);
  /* An old one again, and then on to what is still open. */
  expect(p.select('whitegoods')).toBe('whitegoods');
  expect(p.next()).toBe('footprints');
  p.select('armour');
  p.record('armour', { cleared: true, birds: 4, seconds: 200 });
  expect(p.next()).toBe('open');
  expect(p.next()).toBe('open');
  expect(p.select('nonsense')).toBe('open');
  expect(createProgress(storage).best('armour')).toEqual({ birds: 4, seconds: 200 });
  p.reset();
  expect([p.current, p.heat, createProgress(storage).done('armour')]).toEqual(['whitegoods', 0, false]);
});

test('heat: one up for a cleared hunt, two down for a failure, 0 to 5', () => {
  const p = createProgress(shelf());
  const steps = [true, true, true, false, false, true, true, true, true, true, true].map((cleared) => {
    p.record('open', { cleared, birds: 1, seconds: 30 });
    return p.heat;
  });
  expect(steps).toEqual([1, 2, 3, 1, 0, 1, 2, 3, 4, 5, 5]);
  expect(p.offersSkip('open')).toBe(false);
  p.record('moto', { cleared: true, birds: 1, seconds: 30 });
  expect(p.heat).toBe(5);
});

test('storage that is missing, broken, full or forbidden is only storage', () => {
  const forbidden = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } };
  for (const storage of [null, forbidden, shelf('{'), shelf('7'), shelf('{"current":"x","heat":"hot","sorties":[1,null]}'), shelf('{"sorties":{"standing":{"best":{"birds":"many"},"failures":-2}}}')]) {
    const p = createProgress(storage);
    expect([p.current, p.heat, p.failures('standing'), p.best('standing')]).toEqual(['whitegoods', 0, 0, null]);
    p.record('whitegoods', { cleared: true, birds: 1, seconds: 9 });
    expect(p.next()).toBe('standing');
  }
});

test('the first sortie, in the real physics: whoever only holds the arrow up hits it', async () => {
  const { terrain, hunt, people, mission, launch } = SORTIES.whitegoods;
  const flight = createFlight(await loadTestSim());
  flight.setAngleMode(true);
  flight.load(terrain, [], people, { target: hunt.target });
  flight.spawn(launch, { air: launch.air });
  mission.dispatch({ type: 'launch' });
  const sticks = { roll: 0, pitch: 0, yaw: 0, throttle: HOVER_THROTTLE };
  const held = new Set(['ArrowUp']);
  for (let ms = 0; ms < 15000 && mission.state === 'flying'; ms += 16) {
    stepKeyboard(sticks, held, 0.016);
    flight.advance(16, sticks, (event) => { mission.dispatch(event); return mission.state !== 'flying'; });
  }
  expect(mission.lastStrike).toMatchObject({ kind: 'washer', verdict: 'destroyed' });
  expect(flight.curr[0]).toBeLessThan(10);
});
