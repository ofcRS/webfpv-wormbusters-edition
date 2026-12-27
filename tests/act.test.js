/*
 * act.test.js: men with a part to play (src/targets/act.js), and men on a
 * roof (src/world/deck.js).
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { flatTerrain } from './helpers.js';
import { createPeople } from '../src/targets/people.js';
import { createProps, propBox } from '../src/targets/props.js';
import { navFor } from '../src/targets/nav.js';
import { leanAt, TAKE, SALUTE } from '../src/targets/act.js';
import { deckAt, floorAt, floorOf } from '../src/world/deck.js';
import { generateTerrain } from '../src/world/terrain.js';
import { placeHunt } from '../src/targets/hunt.js';
import { sightLine } from '../src/targets/sight.js';
import { tally } from '../src/targets/goal.js';
import { planMission } from '../src/mission/plan.js';
import { createMission } from '../src/mission/mission.js';
import { routePose } from '../src/targets/route.js';
import { specialById } from '../src/mission/specials.js';
import { createStance, setStance } from '../src/render/soldierpose.js';

const DT = 0.02;
const ROOF = { x0: -6, x1: 6, y0: -20, y1: 20, z: 15 };

function upstairs() {
  const terrain = flatTerrain();
  terrain.houses = [{ x: 0, y: 0, sx: 13, sy: 41, z: 0, height: 15 }, { x: 0, y: 12, sx: 3, sy: 3, z: 15, height: 2.4 }];
  terrain.decks = [ROOF];
  return terrain;
}

const base = { path: [], trail: [], vehicle: null, seat: null, armed: false, nerve: 0.5, cloak: false, kit: 'olive' };
const cast = [
  { ...base, id: 0, x: 0, y: 0, heading: -Math.PI / 2, plays: { role: 'actor', late: 2.5 } },
  { ...base, id: 1, x: 0, y: -5, heading: Math.PI / 2, plays: { role: 'camera', late: 1 } },
  { ...base, id: 2, x: 2, y: -6.5, heading: Math.PI / 2, plays: { role: 'director', late: 1 } },
];
const film = (terrain = upstairs()) => createPeople(terrain, { vehicles: [], people: cast }, 1, { tuning: { hearRadius: 45, reactSeconds: [0.4, 0.6] } });

function run(people, seconds, drone, each = () => {}) {
  for (let t = 0; t < seconds; t += DT) {
    people.step(DT, drone);
    each(t);
  }
}

test('a roof is a floor of its own, and the ground is one without it', () => {
  const terrain = upstairs();
  expect(floorAt(terrain, 0, 0)).toBe(15);
  expect(floorAt(terrain, 7, 0)).toBe(terrain.heightAt(7, 0));
  expect(deckAt(terrain, 7, 0)).toBe(null);
  const plain = flatTerrain();
  expect(floorOf(plain)).toBe(plain.heightAt);
});

test('nobody walks off a roof, through what stands on it, or is stopped by the house below', () => {
  const nav = navFor(upstairs());
  const at = { x: 0, y: 0 };
  expect(nav.free(0, 1, at)).toBe(true);
  expect(nav.free(0, 12, at)).toBe(false);
  expect(nav.free(5.9, 0, at)).toBe(false);
  expect(nav.edge(5.9, 0, at)).toBe(true);
  expect(nav.settle({ x: 9, y: 0 }, at).x).toBeLessThan(6);
  /* And from the street it is a house as ever. */
  expect(nav.free(4, 0, { x: 9, y: 0 })).toBe(false);
});

test('they repeat the scene: up, a salute, down, and he salutes on', () => {
  expect(leanAt(0)).toBe(1);
  expect(leanAt(SALUTE[0])).toBe(0);
  expect(leanAt(TAKE - 0.01)).toBe(1);
  const people = film();
  let long = 0;
  const seen = [new Set(), new Set(), new Set()];
  run(people, 2 * TAKE, null, () => {
    people.list.forEach((p, i) => seen[i].add(p.pose));
    if (people.list[0].pose === 'salute' && people.list[0].lean > 0.9) long += DT;
  });
  expect(long).toBeGreaterThan(3);
  expect([...seen[0]].sort()).toEqual(['raise', 'salute', 'stoop']);
  expect(seen[1].has('film')).toBe(true);
  expect(seen[2].has('despair')).toBe(true);
  people.list.forEach((p, i) => {
    expect(p.z).toBe(15);
    expect(Math.hypot(p.x - cast[i].x, p.y - cast[i].y)).toBeLessThan(0.01);
  });
});

test('when the bird comes the actor salutes a moment too long, runs, and nobody leaves the roof', () => {
  const people = film();
  run(people, 4, null);
  const bird = { x: 2, y: -25, z: 25, vx: 0, vy: 0, vz: 0, armed: true };
  let salutes = 0;
  let ran = false;
  run(people, 25, bird, () => {
    if (people.list[0].pose === 'salute') salutes += DT;
    ran ||= people.list[0].pose === 'run' || people.list[0].pose === 'prone';
    for (const p of people.list) {
      expect(p.z).toBe(15);
      expect(deckAt({ decks: [ROOF] }, p.x, p.y)).not.toBe(null);
    }
  });
  expect(salutes).toBeGreaterThan(2.4);
  expect(salutes).toBeLessThan(4.5);
  expect(ran).toBe(true);
  /* The flag has nobody any more. */
  expect(people.list[0].lean).toBe(1);
  /* It goes, and they go back to it. */
  run(people, 90, null);
  people.list.forEach((p, i) => expect(Math.hypot(p.x - cast[i].x, p.y - cast[i].y)).toBeLessThan(0.7));
});

test('a man blown over the edge comes down in the street', () => {
  const people = film();
  people.list[2].x = 5;
  people.blast({ x: 4.2, y: people.list[2].y, z: 16 }, { direct: 2 });
  const [, , p] = people.list;
  expect(p.health).toBe('dead');
  expect(p.x).toBeGreaterThan(6);
  expect(p.z).toBe(0);
});

test('what he holds up is solid as long as it stands', () => {
  const terrain = upstairs();
  const props = createProps(terrain, { vehicles: [], people: cast, props: [{ type: 'flag', x: 0, y: 1, heading: 0, holder: 0 }] }, 1);
  const [flag] = props.list;
  expect(flag.z).toBe(15);
  expect(propBox(flag).z1).toBeGreaterThan(18);
  props.follow([{ lean: 0 }]);
  expect(flag.solid).toBe(true);
  props.follow([{ lean: 0.9 }]);
  expect(flag.solid).toBe(false);
  props.follow([{ lean: 0 }]);
  expect(flag.solid).toBe(true);
  expect(props.version).toBe(2);
});

test('officers salute it when it passes, each a little late, one with the wrong hand', () => {
  const terrain = flatTerrain();
  const n = 60;
  const points = Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n;
    return { x: 9 * Math.cos(a), y: 9 * Math.sin(a), z: 0 };
  });
  terrain.roads = [{ points, closed: true, width: 3, length: 2 * Math.PI * 9 }];
  const hunt = {
    vehicles: [{ type: 'tank', road: 0, startDistance: 0, speed: 2.5, length: 6.9, width: 3.5, height: 1.8 }],
    people: [0, 1, 2].map((id) => ({ ...base, id, x: 13, y: id - 1, heading: Math.PI, plays: { role: 'officer', slot: 0, slow: 0.4 * id, ...(id === 1 && { hand: 'saluteleft' }), ...(id === 2 && { always: true }) } })),
  };
  const people = createPeople(terrain, hunt, 1);
  const poses = [new Set(), new Set(), new Set()];
  run(people, 25, null, () => people.list.forEach((p, i) => poses[i].add(p.pose)));
  expect([...poses[0]].sort()).toEqual(['salute', 'walk']);
  expect([...poses[1]].sort()).toEqual(['saluteleft', 'walk']);
  expect([...poses[2]]).toEqual(['salute']);
});

test('every pose of theirs can be drawn', () => {
  for (const pose of ['salute', 'saluteleft', 'raise', 'stoop', 'film', 'direct', 'despair']) {
    const s = setStance(createStance(), { pose, phase: 0, poseTime: 1, speed: 0, armed: false }, { time: 1, variant: 0, elevation: 0, sat: null });
    for (const v of Object.values(s)) expect(Number.isFinite(v)).toBe(true);
    expect(s.hipUp).toBeGreaterThan(0.6);
  }
});

test('the scene fits on its roof, whatever the seed', () => {
  const level = specialById('roof');
  for (const seed of [61, 2, 5, 11, 51, 77]) {
    const terrain = generateTerrain(seed, { map: 'roof' });
    const hunt = placeHunt(terrain, seed, { level });
    expect(hunt.kind).toBe('film');
    const [deck] = terrain.decks;
    for (const it of [...hunt.people, ...hunt.props]) {
      expect(it.x > deck.x0 + 0.5 && it.x < deck.x1 - 0.5 && it.y > deck.y0 + 0.5 && it.y < deck.y1 - 0.5).toBe(true);
    }
    const people = createPeople(terrain, hunt, seed, { tuning: level.men });
    const props = createProps(terrain, hunt, seed);
    expect(new Set([...people.list, ...props.list].map((p) => p.z))).toEqual(new Set([deck.z]));
    /* He begins high enough to see them. */
    const at = planMission({ seed, terrain, hunt, pace: 'quick', level }).launch;
    const eye = { x: at.x, y: at.y, z: terrain.heightAt(at.x, at.y) + at.air.altitude };
    expect(sightLine(terrain, eye, { ...props.list[0], z: deck.z + 3 })).toBe(true);
    expect(Math.hypot(at.x - deck.x0, at.y - deck.y0)).toBeGreaterThan(150);
  }
});

test('the flag and two of the three, and it is done', () => {
  const level = specialById('roof');
  const terrain = generateTerrain(level.seed, { map: 'roof' });
  const hunt = placeHunt(terrain, level.seed, { level });
  const people = createPeople(terrain, hunt, level.seed, { tuning: level.men });
  const props = createProps(terrain, hunt, level.seed, { scale: level.men.blastScale });
  const strike = (at, direct) => {
    people.blast(at, {});
    props.blast(at, direct);
  };
  const [flag] = props.list;
  strike({ x: flag.x, y: flag.y, z: flag.z + 3 }, { direct: 0 });
  expect(flag.state).toBe('broken');
  expect(tally({ hunt, people, props }).done).toBe(false);
  strike({ x: people.list[1].x, y: people.list[1].y, z: people.list[1].z + 1 }, {});
  expect(tally({ hunt, people, props }).done).toBe(true);
});

test('a parade: the tank goes round in the square, the officers stand on the stand, and either will do', () => {
  const level = specialById('parade');
  for (const seed of [51, 2, 5, 11, 61, 77]) {
    const terrain = generateTerrain(seed, { map: 'parade' });
    const { parade, square } = terrain.town;
    const road = terrain.roads[parade.road];
    expect(road.closed).toBe(true);
    expect(terrain.roads.length).toBeLessThanOrEqual(16);
    road.points.forEach((p, i) => {
      const q = road.points[(i + 1) % road.points.length];
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(1);
      expect(p.x > square.x0 && p.x < square.x1 && p.y > square.y0 && p.y < square.y1).toBe(true);
      /* Nothing in its way, and room beside the stand. */
      for (const h of terrain.houses) {
        if ((h.base ?? 0) > 2) continue;
        expect(Math.max(Math.abs(p.x - h.x) - h.sx / 2, Math.abs(p.y - h.y) - h.sy / 2)).toBeGreaterThan(1.2);
      }
    });
    const hunt = placeHunt(terrain, seed, { level });
    const props = createProps(terrain, hunt, seed);
    const people = createPeople(terrain, hunt, seed, { tuning: level.men });
    for (const p of people.list) expect(p.z).toBeCloseTo(terrain.town.z + 0.6, 6);
    expect(props.list[0].z).toBe(terrain.town.z);

    /* The tank, */
    expect(tally({ hunt, people, props }).done).toBe(false);
    people.wreck(0, 'disabled');
    expect(tally({ hunt, people, props }).done).toBe(true);
    /* or the officers. */
    const others = createPeople(terrain, hunt, seed, { tuning: level.men });
    const [, , middle] = others.list;
    others.blast({ x: middle.x, y: middle.y, z: middle.z + 1 }, { direct: 2 });
    expect(tally({ hunt, people: others, props }).done).toBe(true);
  }
});

test('every bird of the parade starts where the first did; of the removal the truck comes first, then the yard', () => {
  const flown = (id, first) => {
    const level = specialById(id);
    const terrain = generateTerrain(level.seed, { map: level.map });
    const hunt = placeHunt(terrain, level.seed, { level });
    const people = createPeople(terrain, hunt, level.seed, { tuning: level.men });
    const props = createProps(terrain, hunt, level.seed, { scale: level.men.blastScale });
    const mission = createMission({ seed: level.seed, terrain, hunt, people, props, pace: 'quick', level });
    mission.dispatch({ type: 'launch' });
    const began = mission.launch;
    const [v] = hunt.vehicles;
    const at = routePose(terrain.roads[v.road], v.startDistance);
    const pos = first === 'miss' ? { x: at.x + 60, y: at.y, z: at.z } : { x: at.x, y: at.y, z: at.z + 2.5 };
    mission.dispatch({ type: 'contact', kind: first === 'miss' ? 'ground' : 'vehicle', vehicle: 0, crash: true, speed: 14, time: 9, pos, point: pos, local: { along: -1, across: 0, up: 2.5 } });
    for (let time = 9; mission.state !== 'flying' && time < 60; time += 0.05) mission.dispatch({ type: 'frame', time });
    return { began, now: mission.launch, truck: Math.hypot(mission.launch.x - at.x, mission.launch.y - at.y), props };
  };
  const parade = flown('parade', 'miss');
  expect(parade.now).toEqual(parade.began);
  expect(flown('removal', 'miss').truck).toBeLessThan(150);
  /* The truck gone, it is about what stands in the yard. */
  const { now, props } = flown('removal', 'hit');
  const yard = props.list.filter((p) => p.counts && p.state === 'whole' && p.vehicle === null);
  expect(Math.min(...yard.map((p) => Math.hypot(p.x - now.x, p.y - now.y)))).toBeLessThan(150);
});

test('the parade is over with the tank: the officers are no longer counted, and the report is about it', () => {
  const level = specialById('parade');
  const terrain = generateTerrain(level.seed, { map: 'parade' });
  const hunt = placeHunt(terrain, level.seed, { level });
  const people = createPeople(terrain, hunt, level.seed, { tuning: level.men });
  const props = createProps(terrain, hunt, level.seed);
  const mission = createMission({ seed: level.seed, terrain, hunt, people, props, pace: 'quick', level });
  mission.dispatch({ type: 'launch' });
  expect(mission.tally).toEqual({ out: 0, enough: 3 });
  const [v] = hunt.vehicles;
  const { x, y, z } = routePose(terrain.roads[v.road], v.startDistance);
  mission.dispatch({ type: 'contact', crash: true, speed: 9, time: 9, kind: 'vehicle', vehicle: 0, pos: { x, y, z: z + 1.7 }, point: { x, y, z: z + 1.6 }, local: { along: 0, across: 0, up: 1.6 } });
  expect(mission.lastStrike.verdict).toBe('destroyed');
  expect(mission.tally).toBe(null);
  for (let time = 1; mission.state !== 'result' && time < 20; time += 0.1) mission.dispatch({ type: 'frame', time });
  expect(mission.result.machines).toEqual({ out: 1, kinds: [{ type: 'oldtank', out: 1, all: 1 }] });
  /* Nobody and nothing hit: it says what is still there. */
  const left = createMission({ seed: level.seed, terrain, hunt, people: createPeople(terrain, hunt, level.seed, { tuning: level.men }), props, pace: 'quick', level });
  left.dispatch({ type: 'launch' });
  for (let i = 0; left.state !== 'result' && i < 2000; i += 1) left.dispatch(left.state === 'flying' ? { type: 'abandon' } : { type: 'frame', time: i / 10 });
  expect(left.result.outcome).toBe('abandoned');
  expect(left.result.machines).toEqual({ out: 0, kinds: [{ type: 'oldtank', out: 0, all: 1 }] });
});
