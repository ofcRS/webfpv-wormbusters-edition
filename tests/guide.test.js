/*
 * guide.test.js: the help says as much as the sortie, the setting and the
 * lost time call for, points where they really are, brackets only what can
 * be framed, and the second operator keeps to eight words. Also what it
 * stands on: sight lines and the picture's frame (src/targets/sight.js).
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { flatTerrain } from './helpers.js';
import { generateTerrain } from '../src/world/terrain.js';
import { placeHunt } from '../src/targets/hunt.js';
import { createPeople } from '../src/targets/people.js';
import { createMission } from '../src/mission/mission.js';
import { sightLine, lookAt, inFrame } from '../src/targets/sight.js';
import { createGuide, listTargets } from '../src/mission/guide.js';
import { createVoice, VOICE_SECONDS } from '../src/ui/voice.js';
import { LEVELS, levelById, openLevel } from '../src/mission/ladder.js';
import { OPERATOR } from '../src/mission/dossier.js';

const DT = 0.1;
const TILT = 0.35;
const full = levelById('standing');
const some = levelById('hands');
const evening = levelById('warm');
const none = { ...openLevel(5, 1), help: 'none' };
const trailing = levelById('footprints');

function him(x, y, extra = {}) {
  return { id: 0, type: 'man', x, y, z: 0.9, vx: 0, vy: 0, vz: 0, foot: 0, height: 1.8, width: 0.8, pose: 'walk', ...extra };
}

/* A level drone, 12 m up, nose along +x unless told. */
function eyes(x, y, extra = {}) {
  return { pos: { x, y, z: extra.z ?? 12 }, roll: 0, pitch: 0, heading: 0, cameraTilt: TILT, speed: 10, altitude: extra.z ?? 12, bird: 1, ...extra };
}

/* The guide for `seconds` with everything standing still; the last cue. */
function watch(guide, seconds, { telemetry, targets, trail = null, from = 0 }) {
  let cue = null;
  for (let t = 0; t < seconds; t += DT) cue = guide.update({ time: from + t, telemetry, targets, trail, dt: DT });
  return cue;
}

test('a sight line is broken by ground, houses and crowns, and by trunks alone when asked', () => {
  const tree = { x: 50, y: 1.5, z: 0, height: 10, radius: 2.5 };
  const house = { x: 50, y: 0, z: 0, sx: 8, sy: 8, height: 5 };
  const a = { x: 0, y: 0, z: 2 };
  const b = { x: 100, y: 0, z: 2 };
  expect(sightLine(flatTerrain(), a, b)).toBe(true);
  expect(sightLine(flatTerrain({ trees: [tree] }), a, b)).toBe(false);
  expect(sightLine(flatTerrain({ trees: [tree] }), a, b, { crowns: false })).toBe(true);
  expect(sightLine(flatTerrain({ trees: [{ ...tree, y: 0.1 }] }), a, b, { crowns: false })).toBe(false);
  expect(sightLine(flatTerrain({ trees: [tree] }), { ...a, z: 14 }, { ...b, z: 14 })).toBe(true);
  expect(sightLine(flatTerrain({ trees: [{ ...tree, x: -20, y: 0 }] }), a, b)).toBe(true);
  expect(sightLine(flatTerrain({ houses: [house] }), a, b)).toBe(false);
  expect(sightLine(flatTerrain({ houses: [house] }), { ...a, z: 9 }, { ...b, z: 9 })).toBe(true);
  expect(sightLine(flatTerrain({ houses: [{ ...house, y: 9 }] }), a, b)).toBe(true);
  expect(sightLine({ ...flatTerrain(), heightAt: (x) => Math.max(0, 6 - Math.abs(x - 50)) }, a, b)).toBe(false);
});

test('the frame: left is left, the tilt looks up, a roll turns the picture', () => {
  expect(lookAt(eyes(0, 0, { cameraTilt: 0 }), { x: 10, y: 0, z: 12 })).toMatchObject({ ahead: 10 });
  expect(lookAt(eyes(0, 0), { x: 50, y: 10, z: 12 }).x).toBeLessThan(0);
  /* Level with the lens is low in a picture that is tilted up. */
  expect(lookAt(eyes(0, 0), { x: 50, y: 0, z: 12 }).y).toBeLessThan(-0.3);
  expect(inFrame(eyes(0, 0), { x: 60, y: 0, z: 0 })).toBe(true);
  expect(inFrame(eyes(0, 0), { x: -60, y: 0, z: 0 })).toBe(false);
  expect(inFrame(eyes(0, 0), { x: 5, y: 0, z: 0 })).toBe(false);
  expect(inFrame(eyes(0, 0, { heading: Math.PI / 2 }), { x: 0, y: 60, z: 0 })).toBe(true);
  /* Right wing down: the picture turns the other way, and what was to the
   * left sinks in it. */
  const level = lookAt(eyes(0, 0, { cameraTilt: 0 }), { x: 50, y: 20, z: 12 });
  const rolled = lookAt(eyes(0, 0, { cameraTilt: 0, roll: 0.5 }), { x: 50, y: 20, z: 12 });
  expect(rolled.y).toBeLessThan(level.y - 0.1);
});

test('full: an arrow at once, bearing to the left positive, brackets within 250 m', () => {
  const guide = createGuide({ level: full, terrain: flatTerrain() });
  const far = guide.update({ time: 0, telemetry: eyes(0, 0), targets: [him(0, 300)], dt: DT });
  expect(far.arrow.bearing).toBeCloseTo(Math.PI / 2, 9);
  expect(far.arrow.distance).toBeCloseTo(300, 9);
  expect(far.arrow).toMatchObject({ x: 0, y: 300, z: 1.8 });
  expect(far.bracket).toBe(null);
  expect(guide.target).toBe(null);
  const near = guide.update({ time: 1, telemetry: eyes(0, 0), targets: [him(200, -20)], dt: DT });
  expect(near.arrow.bearing).toBeLessThan(0);
  expect(near.bracket).toMatchObject({ id: 0, locked: false });
});

test('the lock: in the frame, in range, nothing solid between, whatever the help says', () => {
  const terrain = flatTerrain({ trees: [{ x: 25, y: 30, z: 0, height: 14, radius: 3 }] });
  for (const setting of ['auto', 'always', 'off']) {
    const guide = createGuide({ level: full, setting, terrain });
    const look = (telemetry, targets) => guide.update({ time: 0, telemetry, targets, dt: DT });
    const cue = look(eyes(0, 0), [him(50, 0)]);
    expect(guide.target).toMatchObject({ id: 0, x: 50 });
    expect(cue.bracket).toMatchObject({ id: 0, locked: true });
    look(eyes(0, 0), [him(80, 0)]);
    expect(guide.target).toBe(null);
    look(eyes(0, 0), [him(-50, 0)]);
    expect(guide.target).toBe(null);
    look(eyes(0, 30), [him(50, 30)]);
    expect(guide.target).toBe(null);
    /* The first is behind the tree; the other one will do. */
    look(eyes(0, 30), [him(45, 30), him(55, 10, { id: 1 })]);
    expect(guide.target.id).toBe(1);
  }
  /* Held, he is kept while the nose goes over, but not through a tree. */
  const guide = createGuide({ level: full, terrain });
  const look = (telemetry, targets, holding) => { guide.update({ time: 0, telemetry, targets, dt: DT, holding }); return guide.target?.id ?? null; };
  expect(look(eyes(0, 0), [him(50, 0)], false)).toBe(0);
  expect(look(eyes(45, 0), [him(50, 0)], false)).toBe(null);
  expect(look(eyes(0, 0), [him(50, 0)], false)).toBe(0);
  expect(look(eyes(45, 0), [him(50, 0)], true)).toBe(0);
  expect(look(eyes(0, 30), [him(50, 30)], true)).toBe(null);
  expect(look(eyes(45, 30), [him(50, 30)], true)).toBe(null);
  const blind = createGuide({ level: { ...full, lock: 0 }, terrain });
  blind.update({ time: 0, telemetry: eyes(0, 0), targets: [him(30, 0)], dt: DT });
  expect(blind.target).toBe(null);
});

test('off is no cue; always is full help in any sortie', () => {
  const off = createGuide({ level: full, setting: 'off', terrain: flatTerrain(), area: { x: 100, y: 0, radius: 40 } });
  expect(watch(off, 120, { telemetry: eyes(0, 0), targets: [him(150, 0)] })).toEqual({ arrow: null, bracket: null, area: null, line: null });
  const always = createGuide({ level: none, setting: 'always', terrain: flatTerrain() });
  expect(always.update({ time: 0, telemetry: eyes(0, 0), targets: [him(150, 0)], dt: DT }).arrow).not.toBe(null);
});

test('some: the circle, half of it at 20 s, the arrow at 40 s, brackets at 60 s', () => {
  const area = { x: 260, y: 30, radius: 80 };
  const guide = createGuide({ level: some, terrain: flatTerrain(), area });
  const scene = { telemetry: eyes(0, 0), targets: [him(230, 0)] };
  const first = watch(guide, 10, scene);
  expect(first.area).toEqual(area);
  expect(first.arrow.distance).toBeCloseTo(Math.hypot(260, 30), 6);
  expect(first.bracket).toBe(null);
  const second = watch(guide, 15, { ...scene, from: 10 });
  expect(second.area.radius).toBe(40);
  expect(Math.hypot(second.area.x - 230, second.area.y)).toBeLessThan(40);
  const third = watch(guide, 20, { ...scene, from: 25 });
  expect(third.area).toBe(null);
  expect(third.arrow).toMatchObject({ x: 230, y: 0 });
  expect(third.bracket).toBe(null);
  expect(watch(guide, 20, { ...scene, from: 45 }).bracket).toMatchObject({ id: 0, locked: false });
});

test('some: no arrow inside the circle, and the circle is dragged along when he leaves it', () => {
  const guide = createGuide({ level: some, terrain: flatTerrain(), area: { x: 0, y: 0, radius: 80 } });
  const inside = guide.update({ time: 0, telemetry: eyes(0, 0, { heading: Math.PI }), targets: [him(70, 0)], dt: DT });
  expect(inside.arrow).toBe(null);
  expect(inside.area.radius).toBe(80);
  const gone = guide.update({ time: 1, telemetry: eyes(0, 0, { heading: Math.PI }), targets: [him(400, 0)], dt: DT });
  expect(Math.hypot(gone.area.x - 400, gone.area.y)).toBeLessThan(80);
});

test('a lost bird is worth twenty seconds, and a sight of him starts it over', () => {
  const make = () => createGuide({ level: some, terrain: flatTerrain(), area: { x: 260, y: 0, radius: 80 } });
  const targets = [him(230, 0)];
  const guide = make();
  watch(guide, 25, { telemetry: eyes(0, 0), targets });
  expect(guide.update({ time: 25, telemetry: eyes(0, 0, { bird: 2 }), targets, dt: DT }).area).toBe(null);
  /* Seen, then lost: a small circle where he was. */
  const other = make();
  watch(other, 50, { telemetry: eyes(0, 0), targets });
  const seen = other.update({ time: 50, telemetry: eyes(190, 0), targets, dt: DT });
  expect([seen.area, seen.arrow, seen.line]).toEqual([null, null, expect.any(String)]);
  const lost = other.update({ time: 51, telemetry: eyes(150, 0, { heading: Math.PI }), targets, dt: DT });
  expect(lost.area.radius).toBeLessThanOrEqual(40);
  expect(lost.arrow.distance).toBeCloseTo(80, 6);
});

test('none: ninety seconds of nothing, then the arrow; failures raise the help', () => {
  const guide = createGuide({ level: none, terrain: flatTerrain(), area: { x: 300, y: 0, radius: 200 } });
  const scene = { telemetry: eyes(0, 0), targets: [him(400, 0)] };
  expect(watch(guide, 80, scene)).toEqual({ arrow: null, bracket: null, area: null, line: null });
  expect(watch(guide, 15, { ...scene, from: 80 }).arrow).toMatchObject({ x: 400 });
  expect([0, 2, 4].map((failures) => createGuide({ level: none, failures }).help)).toEqual(['none', 'some', 'full']);
  expect(createGuide({ level: some, failures: 2 }).lockRange).toBeGreaterThan(some.lock);
});

test('a bird that went by him: the next one is told when to press', () => {
  const said = (closest) => {
    const guide = createGuide({ level: evening, terrain: flatTerrain() });
    const lines = new Set();
    let time = 0;
    const fly = (bird, from, to) => {
      for (let x = from; x < to; x += 15 * DT) {
        time += DT;
        const { line } = guide.update({ time, telemetry: eyes(x, closest, { bird }), targets: [him(100, 0)], dt: DT });
        if (line && bird === 2) lines.add(line);
      }
    };
    fly(1, 40, 140);
    fly(2, 0, 70);
    return [...lines].some((l) => OPERATOR.wentby.flat().includes(l));
  };
  expect(said(4)).toBe(true);
  expect(said(60)).toBe(false);
});

test('sortie 5: a fast one is told to slow down before it is there', () => {
  const guide = createGuide({ level: some, terrain: flatTerrain() });
  const { line } = guide.update({ time: 1, telemetry: eyes(0, 0, { speed: 15 }), targets: [him(90, 0)], dt: DT });
  expect(OPERATOR.slow.flat()).toContain(line);
});

test('the bush is only mentioned where there is one', () => {
  const terrain = flatTerrain();
  const line = (trees) => createGuide({ level: evening, terrain: { ...terrain, trees } })
    .update({ time: 1, telemetry: eyes(0, 0, { z: 6 }), targets: [him(40, 0)], dt: DT }).line;
  expect(OPERATOR.seen.flat()).toContain(line([]));
  expect(OPERATOR.bush.flat()).toContain(line([{ x: 44, y: 6, z: 0, height: 9, radius: 2 }]));
  for (const text of OPERATOR.seen.flat()) expect(text).not.toMatch(/bush/i);
});

test('the trail: the arrow leads to it, then along it to him, and never gives him away', () => {
  const trail = Array.from({ length: 21 }, (_, i) => ({ x: 60 + 8 * i, y: 0 }));
  const man = him(220, 0);
  const guide = createGuide({ level: trailing, terrain: flatTerrain() });
  const at = (x, y, time) => guide.update({ time, telemetry: eyes(x, y), targets: [man], trail, dt: DT });
  const start = at(0, 0, 0);
  expect(start.arrow).toMatchObject({ x: 60, y: 0 });
  expect(start.bracket).toBe(null);
  let last = 0;
  for (let x = 30; x < 135; x += 5) {
    const { arrow, bracket } = at(x, 5, x);
    expect(bracket).toBe(null);
    expect(arrow.x).toBeGreaterThanOrEqual(last);
    expect(arrow.x - x).toBeGreaterThan(25);
    last = arrow.x;
  }
  expect(at(150, 0, 150)).toMatchObject({ arrow: { x: 220 }, bracket: { id: 0 } });
});

test('the operator: one line in eight seconds, eight words, and nothing the arrow says already', () => {
  /* Beside him and behind him: that is what the arrow is for. */
  for (const [x, y] of [[20, 150], [20, -150], [-90, 0]]) {
    const aside = createGuide({ level: full, terrain: flatTerrain() });
    expect(aside.update({ time: 0, telemetry: eyes(0, 0), targets: [him(x, y)], dt: DT }).line).toBe(null);
  }
  const guide = createGuide({ level: full, terrain: flatTerrain() });
  const said = [];
  const at = [];
  let up = null;
  for (let t = 0; t < 120; t += DT) {
    const { line } = guide.update({ time: t, telemetry: eyes(0, 0, { z: 90, speed: 3 }), targets: [him(30, 2, { pose: 'aim' })], dt: DT });
    if (line && line !== up) {
      said.push(line);
      at.push(t);
    }
    up = line;
  }
  expect(said.length).toBeGreaterThan(2);
  expect(said.length).toBeLessThan(9);
  for (let i = 1; i < at.length; i += 1) expect(at[i] - at[i - 1]).toBeGreaterThan(VOICE_SECONDS - 2 * DT);
  for (const line of said) expect(line.split(/\s+/).length).toBeLessThanOrEqual(8);
});

test('he shares his eight seconds with whoever is shouting, and does not talk to a covered display', () => {
  const voice = createVoice();
  const guide = createGuide({ level: full, terrain: flatTerrain(), voice });
  const look = (time, quiet = false) => guide.update({ time, telemetry: eyes(0, 0, { z: 90 }), targets: [him(30, 2)], dt: DT, quiet }).line;
  expect(voice.take()).toBe(true);
  expect(look(0)).toBe(null);
  voice.tick(VOICE_SECONDS);
  expect(look(8, true)).toBe(null);
  expect(look(8)).toEqual(expect.any(String));
  expect(voice.take()).toBe(false);
});

test('targets: the van until they are off it, the men on a tank, the machine until it is gone', () => {
  const build = (id) => {
    const level = levelById(id);
    const terrain = generateTerrain(level.seed);
    const hunt = placeHunt(terrain, level.seed, { level });
    const people = createPeople(terrain, hunt, level.seed);
    const mission = createMission({ seed: level.seed, terrain, hunt, people, pace: 'quick', level });
    return { hunt, people, mission };
  };
  const van = build('van');
  const v = van.hunt.vehicles[0];
  const pose = { on: true, x: 10, y: 20, z: 5, hx: 1, hy: 0, vx: 9, vy: 0, vz: 0 };
  expect(listTargets({ ...van, poses: [pose] })).toMatchObject([{ id: 'vehicle', type: 'vehicle', x: 10, y: 20, vx: 9, foot: 5 + v.clearance }]);
  van.people.wreck(0, 'disabled');
  for (let i = 0; i < 500; i += 1) van.people.step(0.02, null);
  const left = van.people.list.filter((p) => p.health !== 'dead');
  expect(listTargets(van).map((t) => t.type)).toEqual(left.map(() => 'man'));
  expect(listTargets(build('armour')).map((t) => [t.id, t.type])).toEqual([[0, 'man'], [1, 'man']]);
  const machine = build('whitegoods');
  expect(listTargets(machine)).toMatchObject([{ id: 'washer', type: 'washer', vx: 0 }]);
  const { x, y, z } = machine.hunt.target;
  machine.mission.dispatch({ type: 'launch' });
  machine.mission.dispatch({ type: 'contact', kind: 'washer', crash: true, speed: 9, time: 4, pos: { x, y, z } });
  expect(listTargets(machine)).toEqual([]);
});

test('every sortie of the ladder has something to say from its first second', () => {
  for (const level of LEVELS) {
    const terrain = generateTerrain(level.seed);
    const hunt = placeHunt(terrain, level.seed, { level });
    const people = createPeople(terrain, hunt, level.seed, { tuning: level.men });
    const mission = createMission({ seed: level.seed, terrain, hunt, people, pace: 'quick', level });
    const { launch, targetArea } = mission;
    const guide = createGuide({ level, terrain, area: targetArea });
    const altitude = launch.air.altitude;
    const telemetry = eyes(launch.x, launch.y, { z: terrain.heightAt(launch.x, launch.y) + altitude, altitude, heading: launch.yaw });
    const cue = guide.update({ time: 0, telemetry, targets: listTargets({ hunt, people, mission }), trail: hunt.people[0]?.trail, dt: DT });
    expect(cue.arrow).not.toBe(null);
    expect(Math.abs(cue.arrow.bearing)).toBeLessThan(0.1);
    expect(cue.arrow.distance).toBeLessThan(level.launch.max + level.area);
  }
});

test('where a vehicle is what it is about, the help is about that, whoever is nearer', () => {
  const level = levelById('parade');
  const terrain = generateTerrain(level.seed, { map: level.map });
  const hunt = placeHunt(terrain, level.seed, { level });
  const people = createPeople(terrain, hunt, level.seed, { tuning: level.men });
  const pose = { on: true, x: 10, y: 0, z: 0, hx: 1, hy: 0, vx: 2, vy: 0, vz: 0, speed: 2 };
  const targets = () => listTargets({ hunt, people, poses: [pose] });
  expect(targets().map((t) => t.type)).toEqual(['vehicle', ...Array(5).fill('man')]);
  const guide = createGuide({ level: { ...level, lock: 0 }, setting: 'always', terrain: flatTerrain() });
  const [officer] = people.list;
  const cue = guide.update({ time: 0, telemetry: eyes(officer.x - 5, officer.y), targets: targets(), dt: DT });
  expect(cue.arrow).toMatchObject({ x: 10, y: 0 });
  /* Once that is done with there are still the others. */
  expect(guide.update({ time: 1, telemetry: eyes(officer.x - 5, officer.y), targets: targets().slice(1), dt: DT }).arrow.x).not.toBe(10);
});

test('how near is near enough is said of each: more beside a truck than beside a tank', () => {
  const near = (kind, vehicle) => {
    const hunt = placeHunt(generateTerrain(3), 3, { kind, level: { who: { vehicle } } });
    const people = createPeople(generateTerrain(3), hunt, 3);
    const [v] = hunt.vehicles;
    return listTargets({ hunt, people, scale: 1.6 }).find((t) => t.type === 'vehicle')?.reach - v.width / 2;
  };
  expect(near('van')).toBeCloseTo(2.8 * 1.6);
  expect(listTargets({ hunt: { vehicles: [], target: null }, people: { list: [{ id: 0, x: 0, y: 0, z: 0, height: 1.7, radius: 0.3, speed: 0, heading: 0, health: 'ok', captured: false, vehicle: null }] }, scale: 1.5 })[0].reach).toBeCloseTo(9);
});

test('the setting can change in the air', () => {
  const guide = createGuide({ level: { ...some, lock: 0 }, setting: 'off', terrain: flatTerrain() });
  const look = () => guide.update({ time: 0, telemetry: eyes(0, 0), targets: [him(200, 0)], dt: DT });
  expect(guide.help).toBe('none');
  expect(look()).toEqual({ arrow: null, bracket: null, area: null, line: null });
  guide.setSetting('always');
  expect(guide.help).toBe('full');
  expect(look().arrow.distance).toBeCloseTo(200, 6);
  /* With no lock to be had the brackets only say where he is. */
  expect(look().bracket).toMatchObject({ id: 0, locked: false });
  guide.setSetting('off');
  expect(look().arrow).toBe(null);
});
