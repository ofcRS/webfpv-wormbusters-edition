/*
 * town.test.js: the empty town is what it says: level ground, streets, corners
 * and ways into the yards that a beginner can fly, roofs to stand on, and all
 * of it solid in the physics module.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { loadTestSim, CENTRED } from './helpers.js';
import { generateTerrain } from '../src/world/terrain.js';
import { ARCH, WALK_UNDER } from '../src/world/town.js';
import { openLevel } from '../src/mission/ladder.js';
import { planMission } from '../src/mission/plan.js';
import { placeHunt } from '../src/targets/hunt.js';
import { navFor } from '../src/targets/nav.js';
import { sightLine } from '../src/targets/sight.js';
import { createFlight } from '../src/sim/flight.js';
import { ST } from '../src/sim/sim.js';
import { HOVER_THROTTLE } from '../src/input/keyboard.js';

const SEEDS = [2, 5, 11, 51, 61, 77, 20261124];
const TOWNS = SEEDS.map((seed) => generateTerrain(seed, { map: 'town' }));

/* Nothing solid within margin metres of a bird here. */
const hits = (t, x, y, z, margin) => t.houses.find((h) => Math.abs(h.x - x) < h.sx / 2 + margin && Math.abs(h.y - y) < h.sy / 2 + margin
  && z < h.z + h.height + margin && z > h.z + (h.base ?? -2) - margin)
  ?? t.trees.find((r) => Math.hypot(r.x - x, r.y - y) < r.radius + margin && z < r.z + r.height + margin);

const clearWay = (t, points, margin) => {
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1], points[i]];
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.5);
    for (let k = 0; k <= steps; k += 1) {
      const at = [a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps, a.z + ((b.z - a.z) * k) / steps];
      if (hits(t, ...at, margin)) return false;
    }
  }
  return true;
};

test('the same seed is the same town, and a map without one is as it was', () => {
  const again = generateTerrain(SEEDS[0], { map: 'town' });
  expect(JSON.stringify(again.town)).toBe(JSON.stringify(TOWNS[0].town));
  expect(JSON.stringify(again.houses)).toBe(JSON.stringify(TOWNS[0].houses));
  expect(generateTerrain(SEEDS[0]).town).toBe(undefined);
});

test('three rows of four blocks round a square, on level ground', () => {
  for (const t of TOWNS) {
    const { town } = t;
    expect(town.blocks.length).toBe(12);
    expect(town.blocks.filter((b) => b.kind === 'square').length).toBe(1);
    expect(town.square.row).toBe(0);
    expect(town.yards.length).toBeGreaterThanOrEqual(4);
    for (let x = town.area.x0 - 60; x <= town.area.x1 + 60; x += 13) {
      for (let y = town.area.y0 - 60; y <= town.area.y1 + 60; y += 13) {
        if (Math.hypot(x - town.x, y - town.y) > 250) continue;
        expect(Math.abs(t.heightAt(x, y) - town.z)).toBeLessThan(0.01);
      }
    }
    expect(t.roads.length).toBeLessThanOrEqual(16);
    expect(t.houses.length + t.trees.length).toBeLessThan(6000);
    expect(t.houses.filter((h) => h.town).length).toBeGreaterThan(60);
    /* The road goes through it, and the middle of the map is still free. */
    for (const p of t.roads[0].points) expect(navFor(t).free(p.x, p.y) || Math.abs(p.x) > 1900).toBe(true);
    for (const h of t.houses) expect(Math.hypot(Math.max(0, Math.abs(h.x) - h.sx / 2), Math.max(0, Math.abs(h.y) - h.sy / 2))).toBeGreaterThan(25);
  }
});

test('every street can be flown from end to end, three metres clear on both sides', () => {
  for (const t of TOWNS) {
    for (const s of t.town.streets) {
      const [mx, my] = [(s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2];
      for (const up of [3.5, 6, 10]) {
        const z = t.town.z + up;
        const way = s.along === 'x' ? [{ x: s.x0 - 30, y: my, z }, { x: s.x1 + 30, y: my, z }] : [{ x: mx, y: s.y0 - 30, z }, { x: mx, y: s.y1 + 30, z }];
        expect(clearWay(t, way, up > 3 ? 1.7 : 1)).toBe(true);
      }
      expect(Math.min(s.x1 - s.x0, s.y1 - s.y0)).toBeGreaterThanOrEqual(14);
    }
  }
});

test('a yard is reached down the street, round the corner and through the house', () => {
  let ways = 0;
  for (const t of TOWNS) {
    for (const yard of t.town.yards) {
      if (!yard.arch) continue;
      ways += 1;
      const { x, y } = yard.arch;
      const mid = (yard.y0 + yard.y1) / 2;
      const into = Math.sign(mid - y);
      const z = t.town.z + ARCH.height / 2;
      expect(clearWay(t, [{ x, y: y - into * 14, z }, { x, y: y + into * 12, z }], 1.8)).toBe(true);
      /* Over the way in there is a house again. */
      expect(hits(t, x, y, t.town.z + ARCH.height + 1, 0)).toBeTruthy();
      /* And over the roofs, or past the end of the house, out of it. */
      expect(hits(t, x, mid, t.town.z + 8, 3)).toBe(undefined);
    }
  }
  expect(ways).toBeGreaterThan(15);
});

test('the square is open, and there are roofs to stand on', () => {
  for (const t of TOWNS) {
    const { square, side, roofs, z } = t.town;
    const [mx, my] = [(square.x0 + square.x1) / 2, side > 0 ? square.y0 + 18 : square.y1 - 18];
    for (let dx = -24; dx <= 24; dx += 4) for (let dy = -15; dy <= 15; dy += 3) if (Math.hypot(dx, dy) > 4) expect(hits(t, mx + dx, my + dy, z + 1.5, 0.8)).toBe(undefined);
    const good = roofs.filter((r) => r.free);
    expect(good.length).toBeGreaterThanOrEqual(2);
    for (const r of roofs) {
      expect(r.z - z).toBeGreaterThan(9);
      const { clear } = r;
      expect(Math.max(clear.x1 - clear.x0, clear.y1 - clear.y0)).toBeGreaterThan(6);
      for (let k = 0.1; k < 1; k += 0.2) {
        for (let m = 0.1; m < 1; m += 0.2) expect(hits(t, clear.x0 + k * (clear.x1 - clear.x0), clear.y0 + m * (clear.y1 - clear.y0), r.z + 1, 0.3)).toBe(undefined);
      }
    }
  }
});

test('a man walks under what hangs over him, a post hides nobody, a wall does both', () => {
  const [t] = TOWNS;
  const nav = navFor(t);
  const { arch } = t.town.yards.find((y) => y.arch);
  expect(nav.free(arch.x, arch.y)).toBe(true);
  const over = t.houses.find((h) => h.base === ARCH.height);
  expect(over.base).toBeGreaterThan(WALK_UNDER);
  const eye = (dx, dy, up) => ({ x: over.x + dx, y: over.y + dy, z: t.town.z + up });
  expect(sightLine(t, eye(0, -8, 2), eye(0, 8, 2))).toBe(true);
  expect(sightLine(t, eye(0, -8, 9), eye(0, 8, 9))).toBe(false);
  const lamp = t.houses.find((h) => h.thin && h.height > 7 && !h.base);
  expect(nav.free(lamp.x, lamp.y)).toBe(false);
  expect(sightLine(t, { x: lamp.x - 3, y: lamp.y, z: t.town.z + 2 }, { x: lamp.x + 3, y: lamp.y, z: t.town.z + 2 })).toBe(true);
});

test('the physics has it: a bird rests on a roof, goes through a house where there is a way, and nowhere else', async () => {
  const sim = await loadTestSim();
  const flight = createFlight(sim);
  const [t] = TOWNS;
  flight.load(t, []);
  const roof = t.town.roofs.find((r) => r.free);
  flight.spawn({ x: (roof.clear.x0 + roof.clear.x1) / 2, y: (roof.clear.y0 + roof.clear.y1) / 2, yaw: 0 }, { keepWorld: true, air: { altitude: roof.z - t.town.z + 0.6 } });
  flight.advance(3000, { ...CENTRED, throttle: 0 });
  expect(Math.abs(flight.curr[ST.Z] - roof.z)).toBeLessThan(0.3);

  /* Thrown through the way in, and at the wall over it: what it touches. */
  const yard = t.town.yards.find((y) => y.arch);
  const into = Math.sign((yard.y0 + yard.y1) / 2 - yard.arch.y);
  const thrown = (up) => {
    const kinds = [];
    flight.setAngleMode(true);
    flight.spawn({ x: yard.arch.x, y: yard.arch.y - into * 12, yaw: (into * Math.PI) / 2 }, { keepWorld: true, air: { altitude: up } });
    /* Leaning on it, at one height. */
    for (let i = 0; i < 6000 && kinds.length === 0; i += 10) {
      const throttle = Math.min(1, Math.max(0.05, HOVER_THROTTLE + 0.12 * (t.town.z + up - flight.curr[ST.Z]) - 0.1 * flight.curr[ST.VZ]));
      flight.advance(10, { ...CENTRED, pitch: -0.35, throttle }, (e) => kinds.push(e.kind));
      if (into * (flight.curr[ST.Y] - yard.arch.y) > 8) return 'through';
    }
    return kinds[0] ?? 'nothing';
  };
  expect(thrown(2.6)).toBe('through');
  expect(thrown(8)).toBe('house');
});

test('now and then the open hunt is in the town, once the player is used to it', () => {
  const seeds = Array.from({ length: 2000 }, (_, i) => 1 + i * 7919);
  const there = seeds.filter((seed) => openLevel(1, seed).map === 'town');
  expect(there.length / seeds.length).toBeGreaterThan(0.13);
  expect(there.length / seeds.length).toBeLessThan(0.2);
  for (const seed of there.slice(0, 50)) {
    expect(openLevel(0, seed).map).toBe(null);
    expect(openLevel(5, seed).map).toBe('town');
    expect(openLevel(3, seed, { pace: 'real' }).map).toBe(null);
  }
});

test('somebody walks its streets: outside every wall, found by a trail, and flown at from above the roofs', () => {
  for (const t of TOWNS) {
    const nav = navFor(t);
    const level = openLevel(2, t.seed);
    const hunt = placeHunt(t, t.seed, { level: { ...level, map: 'town' } });
    expect(hunt.kind).toBe('street');
    for (const p of hunt.people) {
      expect(nav.open(p.x, p.y, 0.3)).toBe(true);
      expect(p.x > t.town.area.x0 - 30 && p.x < t.town.area.x1 + 30 && p.y > t.town.area.y0 - 30 && p.y < t.town.area.y1 + 30).toBe(true);
      expect(p.path.length).toBeGreaterThan(3);
      expect(p.trail.length).toBeGreaterThan(5);
    }
    const { launch } = planMission({ seed: t.seed, terrain: t, hunt, pace: 'quick', level });
    expect(launch.air.altitude).toBe(25);
    expect(nav.open(launch.x, launch.y, 3)).toBe(true);
  }
});
