/*
 * people.test.js: what the men do about a drone, what the warhead does to
 * them, and that the same flight always gives the same hunt. The drone here
 * is a point moved by hand; tests/missionflight.test.js uses the physics.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { flatTerrain } from './helpers.js';
import { fixtureTerrain } from './fixtures/terrain.js';
import { generateTerrain } from '../src/world/terrain.js';
import { boxDist } from '../src/world/geometry.js';
import { createRng } from '../src/util/rng.js';
import { placeHunt } from '../src/targets/hunt.js';
import { createPeople, TAKE_RADIUS } from '../src/targets/people.js';
import { HEAR_RADIUS } from '../src/targets/mind.js';
import { MEN_TUNING } from '../src/targets/tuning.js';
import { navFor, EDGE_CLEAR, HULL_CLEAR } from '../src/targets/nav.js';
import { routePose } from '../src/targets/route.js';
import { judgeBlast, KILL_RADIUS, WOUND_RADIUS, SHAKE_RADIUS, COVER_FACTOR } from '../src/mission/blast.js';

const DT = 0.02;
const fixture = fixtureTerrain(1);
const real = generateTerrain(3);

function man(extra = {}) {
  return {
    id: 0, x: 0, y: 0, heading: 0, path: [], trail: [{ x: -90, y: 0 }, { x: 0, y: 0 }], vehicle: null, seat: null,
    armed: false, nerve: 0.5, cloak: false, kit: 'white', ...extra,
  };
}

function crowd(terrain, people, seed = 1, vehicles = []) {
  return createPeople(terrain, { kind: 'field', vehicles, people: people.map((p, id) => ({ ...p, id })) }, seed);
}

function bird(x, y, z, vx = 0, vy = 0, vz = 0) {
  return { x, y, z, vx, vy, vz, armed: true };
}

/* Step `seconds`; drone may be a function of the time. */
function run(people, seconds, drone = null, each = () => false) {
  for (let t = 0; t < seconds; t += DT) {
    const shooter = people.step(DT, typeof drone === 'function' ? drone(t) : drone);
    if (each(t, shooter)) return t;
  }
  return seconds;
}

/* A point-mass pilot who flies straight at the first man left, at most
 * `speed` m/s and 12 m/s2. Returns how the bird ended. */
function attack(terrain, people, from, speed, seconds = 60) {
  const nav = navFor(terrain);
  const d = bird(from.x, from.y, from.z);
  for (let t = 0; t < seconds; t += DT) {
    const him = people.list.find((p) => p.health !== 'dead');
    const dx = him.x - d.x;
    const dy = him.y - d.y;
    const dz = him.z + 0.6 * him.height - d.z;
    const far = Math.hypot(dx, dy, dz);
    const ax = (dx / far) * speed - d.vx;
    const ay = (dy / far) * speed - d.vy;
    const az = (dz / far) * speed - d.vz;
    const k = Math.min(1, (12 * DT) / (Math.hypot(ax, ay, az) || 1));
    d.vx += ax * k; d.vy += ay * k; d.vz += az * k;
    d.x += d.vx * DT; d.y += d.vy * DT; d.z += d.vz * DT;
    if (people.step(DT, d) !== null) return 'shot';
    const tree = nav.nearestTree(d.x, d.y, 4, (tr, r) => r < tr.radius && d.z < tr.z + tr.height);
    if (far < 0.6 || tree || d.z < terrain.heightAt(d.x, d.y) + 0.05) {
      people.blast(d, { direct: far < 0.6 ? him.id : null });
      return 'blast';
    }
  }
  return 'timeout';
}

const snapshot = (people) => people.list.map((p) => ({ ...p, thrown: p.thrown && { ...p.thrown } }));

test('the same seed and the same drone give the same hunt to the bit', () => {
  for (const kind of ['field', 'treeline', 'moto']) {
    const play = () => {
      const people = createPeople(real, placeHunt(real, 5, { kind }), 5);
      const events = [];
      const { x, y, z } = people.list[0];
      run(people, 20, (t) => bird(x - 200 + 15 * t, y + 3, z + 25, 15));
      people.blast({ x: people.list[0].x + 4, y: people.list[0].y, z: people.list[0].z + 0.5 });
      run(people, 30);
      events.push(...people.takeEvents());
      return { men: snapshot(people), events };
    };
    expect(play()).toEqual(play());
  }
});

/* How deep a point is inside a vehicle's box, metres; negative outside. */
function inside(p, v, pose) {
  const dx = p.x - pose.x;
  const dy = p.y - pose.y;
  return Math.min(v.length / 2 - Math.abs(dx * pose.hx + dy * pose.hy), v.width / 2 - Math.abs(dy * pose.hx - dx * pose.hy));
}

/* Where the vehicle stopped, worked out from how far it has driven. */
function standsAt(terrain, hunt, driven) {
  const [v] = hunt.vehicles;
  return routePose(terrain.roads[v.road], v.startDistance + driven);
}

test('nobody ever stands in a house, a trunk, a stopped vehicle or off the map, whatever is flown at them', () => {
  for (const terrain of [fixture, real]) {
    const edge = terrain.size / 2 - EDGE_CLEAR;
    for (const kind of ['field', 'treeline', 'trench', 'moto', 'van', 'armour']) {
      for (let seed = 1; seed <= 6; seed += 1) {
        const hunt = placeHunt(terrain, seed, { kind });
        const people = createPeople(terrain, hunt, seed);
        const [v] = hunt.vehicles;
        let driven = 0;
        let hull = null;
        const rng = createRng(seed, 'test bird');
        const at = { ...people.list[0] };
        let fastest = 0;
        let struck = !v;
        run(people, 60, (t) => {
          if (!struck && t > 12) {
            people.wreck(0, 'disabled');
            struck = true;
          }
          if (v) driven += people.vehicles[0].speed * DT;
          /* Circling low round the first man, closing in and out. */
          const him = people.list[0];
          const r = 12 + 40 * Math.abs(Math.sin(t / 7 + seed));
          return t < 45 ? bird(him.x + r * Math.cos(t / 2), him.y + r * Math.sin(t / 2), him.z + rng.range(3, 9), 9, 4) : null;
        }, () => {
          if (v && !hull && people.vehicles[0].stopped) hull = standsAt(terrain, hunt, driven);
          for (const p of people.list) {
            if (p.vehicle !== null) continue;
            if (hull && inside(p, v, hull) > -HULL_CLEAR + 0.01) throw new Error(`${kind} ${seed}: in the vehicle`);
            fastest = Math.max(fastest, p.speed);
            const trunk = navFor(terrain).nearestTree(p.x, p.y, 3);
            if (trunk && Math.hypot(trunk.x - p.x, trunk.y - p.y) < 0.55) throw new Error(`${kind} ${seed}: in a trunk`);
            if (terrain.houses.some((h) => boxDist(p.x, p.y, h) < 0.4)) throw new Error(`${kind} ${seed}: in a house`);
            if (Math.max(Math.abs(p.x), Math.abs(p.y)) > edge + 0.01) throw new Error(`${kind} ${seed}: off the map`);
            if (Math.abs(p.z - terrain.heightAt(p.x, p.y)) > 0.02) throw new Error(`${kind} ${seed}: off the ground`);
          }
          return false;
        });
        expect(fastest).toBeLessThan(5);
        expect(Math.hypot(people.list[0].x - at.x, people.list[0].y - at.y)).toBeLessThan(700);
      }
    }
  }
});

test('a wounded man goes round the vehicle he was in, to the other side of it', () => {
  const road = { points: [{ x: -200, y: 0, z: 0 }, { x: 200, y: 0, z: 0 }], width: 5, closed: false };
  const tank = { type: 'tank', road: 0, startDistance: 200, speed: 0.001, length: 6.9, width: 3.5, height: 1.8, clearance: 0.45, primary: true, crew: [0, 1] };
  const seats = [{ vehicle: 0, seat: 0 }, { vehicle: 0, seat: 1 }];
  let met = 0;
  for (let seed = 1; seed <= 60; seed += 1) {
    const people = crowd(flatTerrain({ roads: [road] }), seats.map((s) => man({ ...s, trail: [] })), seed, [tank]);
    people.wreck(0, 'disabled', { x: -2, y: 0, z: 2.5 });
    const [a, b] = people.list;
    if (a.health !== 'wounded' || b.health !== 'wounded' || a.y * b.y > 0) continue;
    run(people, 110, null, () => {
      for (const p of [a, b]) expect(inside(p, tank, { x: 0, y: 0, hx: 1, hy: 0 })).toBeLessThan(-HULL_CLEAR + 0.01);
      return Math.hypot(a.x - b.x, a.y - b.y) < 2;
    });
    if (Math.hypot(a.x - b.x, a.y - b.y) < 2) met += 1;
  }
  expect(met).toBeGreaterThan(0);
});

test('a rider who gets off by the map edge lands beside the vehicle and comes back in', () => {
  /* The road runs out past the strip where men may stand. */
  const y = 1978;
  const road = { points: [{ x: -300, y, z: 0 }, { x: 300, y, z: 0 }], width: 5, closed: false };
  const van = { type: 'van', road: 0, startDistance: 100, speed: 10, length: 4.4, width: 2, height: 1.8, clearance: 0.3, primary: true, crew: [0, 1] };
  let unhurt = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    const people = crowd(flatTerrain({ roads: [road] }), [man({ vehicle: 0, seat: 0, trail: [] }), man({ vehicle: 0, seat: 1, trail: [] })], seed, [van]);
    people.wreck(0, 'disabled');
    if (people.list.some((p) => p.health !== 'ok')) continue;
    unhurt += 1;
    const was = people.list.map((p) => ({ x: p.x, y: p.y }));
    const [first] = people.list;
    run(people, 90, (t) => bird(first.x - 20, first.y - 8, 12, 9 * Math.cos(t), 3), () => {
      people.list.forEach((p, i) => {
        if (p.vehicle === null) expect(Math.hypot(p.x - was[i].x, p.y - was[i].y)).toBeLessThan(2.5);
        Object.assign(was[i], { x: p.x, y: p.y });
      });
      return false;
    });
    for (const p of people.list) expect([p.vehicle, p.y < y + 2.5]).toEqual([null, true]);
    /* Chased, he runs; every run from out there leads in. */
    expect(Math.min(...people.list.map((p) => p.y))).toBeLessThan(2000 - EDGE_CLEAR + 5);
  }
  expect(unhurt).toBeGreaterThan(3);
});

test('killed outright, or after his hands were up, he says nothing', () => {
  const died = (people) => people.takeEvents().filter((e) => e.type === 'died').map((e) => e.line);
  const struck = crowd(flatTerrain(), [man()]);
  struck.blast({ x: 0, y: 0, z: 1 }, { direct: 0 });
  expect(died(struck)).toEqual([null]);
  const lines = { hands: [], none: [] };
  for (let seed = 1; seed <= 60; seed += 1) {
    for (const nerve of [0.1, 0.5]) {
      const people = crowd(flatTerrain(), [man({ nerve })], seed);
      const [p] = people.list;
      if (nerve < 0.2) run(people, 12, () => bird(p.x - 12, p.y, 6), () => p.surrendered);
      people.blast({ x: p.x - 5.2, y: p.y, z: 0.2 });
      if (p.health !== 'wounded') continue;
      run(people, 130);
      if (p.health === 'dead') lines[p.surrendered ? 'hands' : 'none'].push(...died(people));
    }
  }
  expect(lines.hands.length).toBeGreaterThan(5);
  expect(lines.hands.every((l) => l === null)).toBe(true);
  expect(lines.none.length).toBeGreaterThan(5);
  expect(lines.none.every((l) => l.ru.length > 0)).toBe(true);
});

test('left alone he walks his path in bounds and stops to look back', () => {
  const path = Array.from({ length: 12 }, (_, i) => ({ x: 20 * i, y: 0 }));
  const people = crowd(flatTerrain(), [man({ path })]);
  const [p] = people.list;
  let stops = 0;
  let back = false;
  let was = 0;
  run(people, 90, null, () => {
    if (was > 0.5 && p.speed === 0) stops += 1;
    if (p.speed === 0 && Math.cos(p.heading) < -0.2) back = true;
    was = p.speed;
    return false;
  });
  expect(p.x).toBeGreaterThan(50);
  expect(p.x).toBeLessThan(115);
  expect(stops).toBeGreaterThan(3);
  expect(back).toBe(true);
  expect(p.phase).toBeGreaterThan(200);
  expect(people.takeEvents()).toEqual([]);
});

test('he hears it inside the radius, not outside, and not with its motors off', () => {
  const heard = (d, armed = true) => {
    const people = crowd(flatTerrain(), [man()]);
    run(people, 3, { ...bird(d, 0, 20), armed });
    return people.takeEvents().some((e) => e.type === 'spotted' && e.id === 0);
  };
  expect(heard(HEAR_RADIUS - 10)).toBe(true);
  expect(heard(HEAR_RADIUS + 10)).toBe(false);
  expect(heard(30, false)).toBe(false);
});

test('behind a trunk he keeps it between himself and the drone', () => {
  const tree = { x: 12, y: 0, z: 0, height: 9, radius: 2 };
  let hid = 0;
  for (let seed = 1; seed <= 30; seed += 1) {
    const people = crowd(flatTerrain({ trees: [tree] }), [man({ nerve: 0.5 })], seed);
    const [p] = people.list;
    /* A slow circle 70 m out: never coming at him. */
    const at = (t) => bird(12 + 70 * Math.cos(t / 12), 70 * Math.sin(t / 12), 15, -5.8 * Math.sin(t / 12), 5.8 * Math.cos(t / 12));
    run(people, 9, at);
    if (Math.hypot(p.x - tree.x, p.y - tree.y) > 1) continue;
    hid += 1;
    run(people, 5, (t) => at(9 + t), (t) => {
      const d = at(9 + t);
      const r = Math.hypot(p.x - tree.x, p.y - tree.y);
      /* The far side: the drone, the trunk and the man in a line. */
      if (r < 1) expect(((d.x - tree.x) * (p.x - tree.x) + (d.y - tree.y) * (p.y - tree.y)) / (70 * r)).toBeLessThan(-0.9);
      return false;
    });
  }
  expect(hid).toBeGreaterThan(12);
});

test('run down by a fast drone he runs, and jinks', () => {
  let ran = 0;
  let turned = 0;
  for (let seed = 1; seed <= 20; seed += 1) {
    const people = crowd(flatTerrain(), [man()], seed);
    const [p] = people.list;
    const headings = [];
    let top = 0;
    run(people, 25, (t) => {
      const far = Math.max(18, 110 - 14 * t);
      const h = Math.atan2(p.y, p.x + 200);
      return bird(p.x - far * Math.cos(h), p.y - far * Math.sin(h), 8, 14 * Math.cos(h), 14 * Math.sin(h));
    }, () => {
      if (p.pose === 'run') headings.push(p.heading);
      top = Math.max(top, p.speed);
      return false;
    });
    if (headings.length < 100) continue;
    ran += 1;
    expect(top).toBeGreaterThan(4);
    const spread = Math.max(...headings.map((h) => Math.sin(h))) - Math.min(...headings.map((h) => Math.sin(h)));
    if (spread > 0.5) turned += 1;
  }
  expect(ran).toBeGreaterThan(15);
  expect(turned).toBeGreaterThan(12);
});

test('hands up: low nerve, a slow drone, three seconds; then capture', () => {
  const people = crowd(flatTerrain(), [man({ nerve: 0.1 }), man({ x: 300, nerve: 0.9 })]);
  const [p] = people.list;
  expect(people.capture(0)).toBe(false);
  const near = () => bird(p.x - 12, p.y, 6);
  const at = run(people, 12, near, () => p.surrendered);
  expect(at).toBeGreaterThan(2.9);
  expect(at).toBeLessThan(6);
  expect(p.pose).toBe('handsup');
  expect(p.armed).toBe(false);
  expect(people.takeEvents().filter((e) => e.type === 'surrender').map((e) => e.id)).toEqual([0]);
  run(people, 3, near);
  expect(p.pose).toBe('handsup');
  expect(people.capture(1)).toBe(false);
  expect(people.capture(0)).toBe(true);
  expect(people.capture(0)).toBe(false);
  expect(p.captured).toBe(true);
  /* He stays put with nobody watching him. */
  const { x, y } = p;
  run(people, 60);
  expect([p.x, p.y, p.pose]).toEqual([x, y, 'handsup']);
});

test('a fast drone, or a steady man, gets no surrender', () => {
  const steady = crowd(flatTerrain(), [man({ nerve: 0.8 })]);
  run(steady, 20, () => bird(steady.list[0].x - 12, steady.list[0].y, 6));
  expect(steady.list[0].surrendered).toBe(false);
  const rushed = crowd(flatTerrain(), [man({ nerve: 0.1 })]);
  run(rushed, 20, () => bird(rushed.list[0].x - 25, rushed.list[0].y, 6, 0, 9));
  expect(rushed.list[0].surrendered).toBe(false);
});

test('killed with his hands up: it is recorded', () => {
  const people = crowd(flatTerrain(), [man({ nerve: 0.1 })]);
  const [p] = people.list;
  run(people, 12, () => bird(p.x - 12, p.y, 6), () => p.surrendered);
  const [hit] = people.blast({ x: p.x, y: p.y, z: 1.2 }, { direct: 0 });
  expect(hit).toEqual({ id: 0, before: 'ok', after: 'dead', distance: 0, surrendered: true, how: 'direct' });
  expect(p).toMatchObject({ health: 'dead', pose: 'dead', surrendered: true, captured: false });
  expect(people.capture(0)).toBe(false);
});

test('left alone after surrendering he makes off', () => {
  const people = crowd(flatTerrain(), [man({ nerve: 0.1 })]);
  const [p] = people.list;
  run(people, 12, () => bird(p.x - 12, p.y, 6), () => p.surrendered);
  const { x, y } = p;
  run(people, 14);
  expect(Math.hypot(p.x - x, p.y - y)).toBeGreaterThan(10);
  expect(people.capture(0)).toBe(false);
});

test('blast radii, in the open and in cover', () => {
  const rng = createRng(1);
  const count = (args, n = 400) => {
    const out = { dead: 0, wounded: 0, shaken: 0, null: 0 };
    for (let i = 0; i < n; i += 1) out[judgeBlast({ ...args, rng })] += 1;
    return out;
  };
  expect(count({ distance: KILL_RADIUS - 0.01 }).dead).toBe(400);
  const near = count({ distance: 3 });
  const far = count({ distance: 5.5 });
  expect(near.dead + near.wounded).toBe(400);
  expect(near.dead).toBeGreaterThan(160);
  expect(far.dead).toBeLessThan(80);
  expect(far.wounded).toBeGreaterThan(320);
  expect(count({ distance: WOUND_RADIUS + 0.01 }).shaken).toBe(400);
  expect(count({ distance: SHAKE_RADIUS + 0.01 }).null).toBe(400);
  /* A third off for a man lying down. */
  expect(count({ distance: 2, covered: true }).dead).toBeLessThan(400);
  expect(count({ distance: WOUND_RADIUS * COVER_FACTOR + 0.01, covered: true }).shaken).toBe(400);
  expect(count({ distance: SHAKE_RADIUS * COVER_FACTOR + 0.01, covered: true }).null).toBe(400);
  /* Struck bodily, or hurt already: no second chance. */
  expect(count({ distance: 0, direct: true, covered: true }).dead).toBe(400);
  expect(count({ distance: 5.9, wounded: true }).dead).toBe(400);
});

test('a trench covers him from a charge outside it, not from one in it', () => {
  const trench = { points: [{ x: 0, y: -40 }, { x: 0, y: 40 }], width: 4, depth: 1.5 };
  const heightAt = (x, y) => (Math.abs(x) < 0.5 && Math.abs(y) < 40 ? -1.5 : 0);
  const share = (pos) => {
    let hurt = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
      const people = crowd(flatTerrain({ trenches: [trench], heightAt }), [man()], seed);
      const [r] = people.blast(pos);
      if (r.after !== 'ok') hurt += 1;
    }
    return hurt;
  };
  expect(share({ x: 0, y: 5, z: -1 })).toBe(40);
  expect(share({ x: 5, y: 0, z: 0.3 })).toBe(0);
});

test('a near miss: thrown down, then he runs; wounded he crawls and may bleed out', () => {
  let bled = 0;
  let lived = 0;
  for (let seed = 1; seed <= 60; seed += 1) {
    const people = crowd(flatTerrain(), [man()], seed);
    const [p] = people.list;
    const [r] = people.blast({ x: -5.2, y: 0, z: 0.2 });
    if (r.after !== 'wounded') continue;
    expect(p.thrown.x).toBeGreaterThan(0.9);
    const { x, y } = p;
    run(people, 30);
    if (p.health === 'wounded') {
      expect(p.pose).toBe('crawl');
      const moved = Math.hypot(p.x - x, p.y - y);
      expect(moved).toBeGreaterThan(0.5);
      expect(moved).toBeLessThan(10);
    }
    expect(p.health).toBe('wounded');
    run(people, 100);
    if (p.health === 'dead') {
      bled += 1;
      expect(p.how).toBe('bled');
      expect(people.takeEvents().some((e) => e.type === 'died')).toBe(true);
    } else {
      lived += 1;
    }
  }
  expect(bled).toBeGreaterThan(15);
  expect(lived).toBeGreaterThan(8);

  const people = crowd(flatTerrain(), [man()]);
  const [p] = people.list;
  expect(people.blast({ x: -9, y: 0, z: 0.2 })).toMatchObject([{ id: 0, before: 'ok', after: 'ok' }]);
  expect(p.pose).toBe('prone');
  run(people, 9);
  expect(p.x).toBeGreaterThan(5);
});

test('two wounded men crawl toward each other', () => {
  const people = crowd(flatTerrain(), [man(), man({ x: 14 })], 2);
  const gap = () => Math.abs(people.list[1].x - people.list[0].x);
  /* One charge short of each: wound both, whatever the roll takes. */
  for (const p of people.list) people.blast({ x: p.x, y: -5.9, z: 0.2 });
  if (people.list.every((p) => p.health === 'wounded')) {
    const before = gap();
    run(people, 30);
    expect(gap()).toBeLessThan(before - 1);
  } else {
    throw new Error('pick another seed: both must be wounded');
  }
});

test('an armed, steady man shoots; hovering is worse than flying fast', () => {
  const downs = (speed) => {
    let down = 0;
    let shots = 0;
    for (let seed = 1; seed <= 80; seed += 1) {
      const people = crowd(flatTerrain(), [man({ armed: true, nerve: 0.95 })], seed);
      const [p] = people.list;
      run(people, 12, () => bird(p.x - 25, p.y, 6, 0, speed), (t, shooter) => {
        if (shooter !== null) down += 1;
        return shooter !== null;
      });
      shots += people.takeEvents().filter((e) => e.type === 'shot').length;
    }
    return { down, perShot: down / shots, shots };
  };
  const still = downs(0);
  const fast = downs(20);
  expect(still.shots).toBeGreaterThan(500);
  expect(still.perShot).toBeGreaterThan(0.018);
  expect(still.perShot).toBeLessThan(0.06);
  expect(fast.perShot).toBeLessThan(still.perShot / 2);
});

test('inside five metres he swings the rifle at it', () => {
  const people = crowd(flatTerrain(), [man({ armed: true, nerve: 0.5 })], 3);
  const [p] = people.list;
  let flailed = false;
  run(people, 8, () => bird(p.x - 3, p.y, 2), () => {
    flailed ||= p.pose === 'flail';
    return false;
  });
  expect(flailed).toBe(true);
});

test('nobody gets off because a bird is near: the driver puts his foot down and drives on', () => {
  for (const kind of ['moto', 'van', 'armour']) {
    for (let seed = 1; seed <= 8; seed += 1) {
      const people = createPeople(fixture, placeHunt(fixture, seed, { kind }), seed);
      const [a, b] = people.list;
      const [v] = people.vehicles;
      const pace = v.speed;
      run(people, 2, () => bird(a.x, a.y, a.z + 200));
      expect([v.state, v.speed]).toEqual(['drive', pace]);
      run(people, 20, () => bird(a.x - 8, a.y, a.z + 6));
      expect([a.pose, b.pose, a.vehicle, b.vehicle, v.state]).toEqual(['ride', 'ride', 0, 0, 'flee']);
      expect(v.speed).toBeGreaterThan(1.09 * pace);
      const events = people.takeEvents().map((e) => e.type);
      expect(events.filter((e) => e === 'spotted').length).toBe(1);
      expect(events).not.toContain('dismount');
      /* It goes away again, and so does the fright. */
      run(people, 30);
      expect([v.state, v.speed]).toEqual(['drive', pace]);
    }
  }
});

test('a strike on the vehicle takes the men aboard, once, and the wreck rolls on', () => {
  const tally = { dead: 0, wounded: 0, ok: 0 };
  let smoking = 0;
  for (const kind of ['van', 'moto', 'armour']) {
    for (let seed = 1; seed <= 40; seed += 1) {
      const people = createPeople(fixture, placeHunt(fixture, seed, { kind }), seed);
      const [v] = people.vehicles;
      run(people, 5, () => bird(people.list[0].x, people.list[0].y, people.list[0].z + 20));
      const pos = { x: people.list[0].x, y: people.list[0].y, z: people.list[0].z + 2 };
      const hits = people.wreck(0, 'destroyed', pos);
      expect(hits.map((h) => [h.id, h.how])).toEqual([[0, 'vehicle'], [1, 'vehicle']]);
      /* The same charge does not strike them twice. */
      expect(people.blast(pos)).toEqual([]);
      for (const h of hits) tally[h.after] += 1;
      expect([v.state, v.verdict]).toEqual(['rolling', 'destroyed']);
      /* The dead are off it, whoever is unhurt holds on until it stops. */
      for (const p of people.list) expect(p.vehicle === null).toBe(p.health === 'dead' || (p.health === 'wounded' && kind !== 'van'));
      const left = people.list.filter((p) => p.vehicle !== null);
      let rolled = 0;
      let off = 0;
      run(people, 12, null, () => {
        rolled += v.speed * DT;
        off ||= people.list.every((p) => p.vehicle === null) ? v.speed : 0;
        return false;
      });
      expect(v.stopped).toBe(true);
      expect(rolled).toBeGreaterThan(3);
      expect(rolled).toBeLessThan(15);
      if (left.length > 0) expect(off).toBeLessThan(2);
      expect(people.list.every((p) => p.vehicle === null)).toBe(true);
      for (const p of left) if (p.health === 'ok') expect(p.pose === 'ride').toBe(false);
      smoking += people.list.filter((p) => p.smoking > 0 && p.health !== 'dead').length;
    }
  }
  expect(tally.dead).toBeGreaterThan(170);
  expect(tally.wounded).toBeGreaterThan(8);
  /* Not every survivor is hurt. */
  expect(tally.ok).toBeGreaterThan(5);
  expect(smoking).toBeGreaterThan(2);
});

test('a hit that does not stop it: it drives on, faster', () => {
  const people = createPeople(fixture, placeHunt(fixture, 5, { kind: 'armour' }), 5);
  const [v] = people.vehicles;
  const pace = v.speed;
  people.wreck(0, 'damaged');
  run(people, 5);
  expect([v.state, v.verdict]).toEqual(['flee', 'damaged']);
  expect(v.speed).toBeGreaterThan(pace);
});

test('a near miss: close to the hull it is disabled, further off nobody gets out and it is off', () => {
  for (const kind of ['moto', 'van', 'armour']) {
    for (let seed = 1; seed <= 12; seed += 1) {
      const hunt = placeHunt(fixture, seed, { kind });
      const beside = (off) => {
        const people = createPeople(fixture, hunt, seed);
        const [v] = hunt.vehicles;
        const pose = routePose(fixture.roads[v.road], v.startDistance);
        const far = v.width / 2 + off;
        people.blast({ x: pose.x - far * pose.hy, y: pose.y + far * pose.hx, z: pose.z + 0.6 });
        return people;
      };
      const close = beside(0.4);
      expect([close.vehicles[0].state, close.vehicles[0].verdict]).toEqual(['rolling', 'disabled']);
      const wide = beside(9);
      expect([wide.vehicles[0].state, wide.vehicles[0].verdict]).toEqual(['flee', null]);
      run(wide, 8);
      expect(wide.list.every((p) => p.vehicle === 0 && p.health === 'ok')).toBe(true);
    }
  }
});

test('with nobody at the wheel it rolls to a stop, and the other man gets off', () => {
  const road = { points: [{ x: -900, y: 0, z: 0 }, { x: 900, y: 0, z: 0 }], width: 5, closed: false };
  const moto = { type: 'moto', road: 0, startDistance: 100, speed: 7, length: 2.1, width: 0.8, height: 1.3, clearance: 0.2, primary: true, crew: [0, 1] };
  for (let seed = 1; seed <= 10; seed += 1) {
    const people = crowd(flatTerrain({ roads: [road] }), [man({ vehicle: 0, seat: 0, trail: [] }), man({ vehicle: 0, seat: 1, trail: [] })], seed, [moto]);
    const [driver, passenger] = people.list;
    people.blast({ x: driver.x, y: driver.y + 5, z: 0.5 }, { direct: 0 });
    expect(driver.health).toBe('dead');
    run(people, 8);
    expect(people.vehicles[0].stopped).toBe(true);
    expect(passenger.vehicle).toBe(null);
  }
});

test('only a man with his hands up, near enough, can be taken', () => {
  const people = crowd(flatTerrain(), [man({ nerve: 0.05 }), man({ x: 40, nerve: 0.5 })]);
  const [meek] = people.list;
  const over = () => bird(meek.x - 14, meek.y, 9);
  expect(people.givingUp(over())).toBe(null);
  run(people, 12, over, () => meek.pose === 'handsup');
  expect(meek.pose).toBe('handsup');
  expect(people.givingUp(over())).toBe(0);
  expect(people.givingUp({ x: meek.x + TAKE_RADIUS + 1, y: meek.y, z: 0 })).toBe(null);
  expect(people.capture(0)).toBe(true);
  expect(people.givingUp(over())).toBe(null);
});

test('heat: a runner glows, a poncho in the snow does not, the dead cool', () => {
  const people = crowd(flatTerrain(), [man({ cloak: true }), man({ x: 50, nerve: 0.5 })]);
  const [cloaked, plain] = people.list;
  let coldest = 1;
  run(people, 25, () => bird(cloaked.x - 90, cloaked.y, 30), () => {
    if (cloaked.pose === 'prone' && cloaked.poseTime > 6) coldest = Math.min(coldest, cloaked.heat);
    return false;
  });
  expect(coldest).toBeLessThan(0.2);
  people.blast({ x: plain.x, y: plain.y, z: 1 }, { direct: 1 });
  const warm = plain.heat;
  run(people, 200);
  expect(plain.heat).toBeLessThan(0.3);
  expect(warm).toBeGreaterThan(0.6);
});

test('a decent pilot wins: most birds hurt somebody, few are shot down', () => {
  const count = { shot: 0, blast: 0, timeout: 0 };
  let hurt = 0;
  const hunts = 90;
  for (let seed = 1; seed <= hunts; seed += 1) {
    const hunt = placeHunt(real, seed, { kind: ['field', 'treeline', 'trench'][seed % 3] });
    const people = createPeople(real, hunt, seed);
    const [p] = people.list;
    count[attack(real, people, { x: p.x - 180, y: p.y + 60, z: p.z + 45 }, 18)] += 1;
    if (people.list.some((m) => m.health !== 'ok')) hurt += 1;
  }
  expect(count.shot / hunts).toBeLessThan(0.08);
  expect(hurt / hunts).toBeGreaterThan(0.55);
  /* And it is not a shooting gallery. */
  expect(hurt / hunts).toBeLessThan(0.97);
});

/* ---- The ladder's tuning (src/targets/tuning.js). ---- */

const tuned = (tuning, extra = {}, seed = 1) => createPeople(flatTerrain(), { kind: 'field', vehicles: [], people: [man(extra)] }, seed, { tuning });

test('no tuning, an empty one and the plain one are the same man', () => {
  const play = (tuning) => {
    const people = createPeople(real, placeHunt(real, 6, { kind: 'field' }), 6, { tuning });
    const { x, y, z } = people.list[0];
    run(people, 25, (t) => bird(x - 150 + 12 * t, y + 4, z + 18, 12));
    people.blast({ x: people.list[0].x + 5, y: people.list[0].y, z: people.list[0].z });
    return [snapshot(people), people.takeEvents()];
  };
  const plain = play(undefined);
  for (const tuning of [null, {}, MEN_TUNING]) expect(play(tuning)).toEqual(plain);
});

test('hearing: he does not notice until the tuned distance', () => {
  const people = tuned({ hearRadius: 50 });
  const spotted = () => people.takeEvents().some((e) => e.type === 'spotted');
  run(people, 4, () => bird(people.list[0].x - 60, 0, 2));
  expect(spotted()).toBe(false);
  run(people, 2, () => bird(people.list[0].x - 45, 0, 2));
  expect(spotted()).toBe(true);
});

test('reaction: a slow one stands and stares for seconds before he does anything', () => {
  const stares = (tuning) => {
    const people = tuned({ hearRadius: 130, ...tuning });
    const [p] = people.list;
    return run(people, 12, () => bird(p.x - 60, 0, 12), () => p.pose !== 'walk' && p.pose !== 'crouch');
  };
  expect(stares({ reactSeconds: [4, 5] })).toBeGreaterThan(stares({}) + 2);
});

test('legs and rifle: scaled speed, and a rifle that cannot hit', () => {
  const fastest = (runScale) => {
    let most = 0;
    for (let seed = 1; seed <= 4; seed += 1) {
      const people = tuned({ runScale }, {}, seed);
      const [p] = people.list;
      run(people, 8, () => bird(p.x - 10, p.y, 3, 6), () => { if (p.pose === 'run') most = Math.max(most, p.speed); return false; });
    }
    return most;
  };
  expect(fastest(1)).toBeGreaterThan(4);
  expect(fastest(0.5)).toBeLessThan(2.6);
  expect(fastest(0.5)).toBeGreaterThan(1.5);
  const downed = (shotChance) => {
    let n = 0;
    let shots = 0;
    for (let seed = 1; seed <= 12; seed += 1) {
      const people = tuned({ shotChance }, { armed: true, nerve: 0.95 }, seed);
      const [p] = people.list;
      const end = run(people, 25, () => bird(p.x - 30, p.y, 8), (_, shooter) => shooter !== null);
      if (end < 25) n += 1;
      shots += people.takeEvents().filter((e) => e.type === 'shot').length;
    }
    return [n, shots];
  };
  const [none, fired] = downed([0, 0]);
  expect(none).toBe(0);
  expect(fired).toBeGreaterThan(50);
  expect(downed([0.2, 0.3])[0]).toBeGreaterThan(9);
});

test('the blast: a forgiving one kills from further away, and only that one', () => {
  const dead = (blastScale) => {
    let n = 0;
    for (let seed = 1; seed <= 30; seed += 1) {
      const people = tuned({ blastScale }, {}, seed);
      people.blast({ x: people.list[0].x + 3.6, y: 0, z: 1 });
      if (people.list[0].health === 'dead') n += 1;
    }
    return n;
  };
  expect(dead(1.6)).toBe(30);
  expect(dead(1)).toBeLessThan(25);
  const rng = createRng(1);
  expect(judgeBlast({ distance: KILL_RADIUS * 1.4, scale: 1.5, rng })).toBe('dead');
  expect(judgeBlast({ distance: SHAKE_RADIUS * 1.4, scale: 1.5, rng })).toBe('shaken');
  expect(judgeBlast({ distance: SHAKE_RADIUS * 1.4, rng })).toBe(null);
});

test('one who is told to stand stands, and his trail still ends in his boots', () => {
  const people = crowd(flatTerrain(), [man({ stands: true })]);
  const [p] = people.list;
  run(people, 120, null, () => p.pose !== 'walk' || p.speed !== 0);
  expect([p.x, p.y, p.pose, p.speed]).toEqual([0, 0, 'walk', 0]);
});

test('a hunt with nobody in it is quiet', () => {
  const people = createPeople(real, placeHunt(real, 2, { kind: 'washer' }), 2);
  run(people, 5, () => bird(0, 0, 10));
  expect([people.list, people.vehicles, people.takeEvents(), people.blast({ x: 0, y: 0, z: 0 }), people.givingUp({ x: 0, y: 0, z: 0 })]).toEqual([[], [], [], [], null]);
});
