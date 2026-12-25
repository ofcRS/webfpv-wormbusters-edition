/*
 * hunt.test.js: placeHunt gives the same hunt for the same seed, and every
 * kind is sound over many seeds: people outside solids, trails and paths
 * that a man could have walked, vehicles on their roads.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { flatTerrain } from './helpers.js';
import { fixtureTerrain } from './fixtures/terrain.js';
import { generateTerrain } from '../src/world/terrain.js';
import { polylineLength, boxDist } from '../src/world/geometry.js';
import { placeHunt, HUNT_KINDS } from '../src/targets/hunt.js';
import { routePose, roadLength } from '../src/targets/route.js';
import { VEHICLE_TYPES } from '../src/targets/targets.js';
import { EDGE_CLEAR } from '../src/targets/nav.js';

const MAPS = [fixtureTerrain(1), generateTerrain(1), generateTerrain(2)];
const KINDS = Object.keys(HUNT_KINDS);

/* Outside every crown and wall, inside the map; checked without nav.js. */
function clear(terrain, p) {
  const edge = terrain.size / 2 - EDGE_CLEAR;
  if (Math.abs(p.x) > edge || Math.abs(p.y) > edge) return false;
  for (const t of terrain.trees) if ((t.x - p.x) ** 2 + (t.y - p.y) ** 2 < t.radius * t.radius) return false;
  for (const h of terrain.houses) if (boxDist(p.x, p.y, h) < 0.4) return false;
  return true;
}

function clearLine(terrain, points) {
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 3);
    for (let k = 0; k <= n; k += 1) {
      if (!clear(terrain, { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n })) return false;
    }
  }
  return true;
}

test('the same seed places the same hunt, another seed another', () => {
  for (const map of MAPS) expect(placeHunt(map, 7)).toEqual(placeHunt(map, 7));
  const all = new Set();
  for (let seed = 0; seed < 60; seed += 1) all.add(JSON.stringify(placeHunt(MAPS[0], seed)));
  expect(all.size).toBe(60);
});

test('the kinds come in roughly their shares', () => {
  const count = Object.fromEntries(KINDS.map((k) => [k, 0]));
  const seeds = 1500;
  for (let seed = 0; seed < seeds; seed += 1) count[placeHunt(MAPS[0], seed).kind] += 1;
  for (const kind of KINDS) expect(Math.abs((100 * count[kind]) / seeds - HUNT_KINDS[kind])).toBeLessThan(4);
});

for (const kind of KINDS) {
  test(`${kind}: 45 seeds on three maps`, () => {
    const sizes = new Set();
    for (let seed = 1; seed <= 45; seed += 1) {
      const terrain = MAPS[seed % MAPS.length];
      const hunt = placeHunt(terrain, seed, { kind });
      expect(hunt.kind).toBe(kind);
      sizes.add(hunt.people.length);
      const driven = kind === 'moto' || kind === 'van' || kind === 'armour';
      expect(hunt.vehicles.length).toBe(driven ? 1 : 0);
      hunt.people.forEach((p, i) => {
        expect(p.id).toBe(i);
        expect(typeof p.armed).toBe('boolean');
        expect(p.nerve).toBeGreaterThanOrEqual(0);
        expect(p.nerve).toBeLessThan(1);
        expect(['white', 'olive', 'mixed']).toContain(p.kit);
        expect(Number.isFinite(p.heading)).toBe(true);
        if (driven) {
          expect([p.vehicle, p.seat, p.path, p.trail]).toEqual([0, i, [], []]);
          return;
        }
        expect([p.vehicle, p.seat]).toEqual([null, null]);
        expect(clear(terrain, p)).toBe(true);
        expect(clearLine(terrain, p.trail)).toBe(true);
        expect(clearLine(terrain, p.path)).toBe(true);
        /* The trail ends in his boots. */
        const last = p.trail[p.trail.length - 1];
        expect([last.x, last.y]).toEqual([p.x, p.y]);
        const length = polylineLength(p.trail);
        expect(length).toBeGreaterThan(79);
        expect(length).toBeLessThan(255);
        if (kind !== 'trench') expect(polylineLength(p.path)).toBeGreaterThan(115);
      });
      if (hunt.people.length === 2 && !driven) {
        const [a, b] = hunt.people;
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.8);
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(20);
      }
      for (const v of hunt.vehicles) {
        const road = terrain.roads[v.road];
        expect(v.crew).toEqual([0, 1]);
        expect(kind === 'armour' ? ['tank', 'apc'] : [kind]).toContain(v.type);
        const { length, width, height, clearance, speed } = VEHICLE_TYPES[v.type];
        expect([v.length, v.width, v.height, v.clearance]).toEqual([length, width, height, clearance]);
        expect(v.speed).toBeLessThanOrEqual(speed);
        expect(v.startDistance).toBeGreaterThanOrEqual(0);
        expect(v.startDistance).toBeLessThan(2 * roadLength(road));
        const pose = routePose(road, v.startDistance);
        for (const p of hunt.people) expect(Math.hypot(p.x - pose.x, p.y - pose.y)).toBeLessThan(4);
      }
    }
    expect([...sizes].sort()).toEqual(kind === 'moto' || kind === 'van' || kind === 'armour' ? [2] : [1, 2]);
  });
}

test('a map that cannot hold a kind gives men in a field', () => {
  for (const kind of ['moto', 'trench', 'treeline']) {
    const hunt = placeHunt(flatTerrain(), 3, { kind });
    expect(hunt.kind).toBe('field');
    expect(hunt.people.length).toBeGreaterThan(0);
  }
});

test('a level gives the kind and overrides what it names, and nothing else', () => {
  const map = MAPS[1];
  const own = placeHunt(map, 9, { kind: 'field' });
  expect(placeHunt(map, 9, { level: { kind: 'field', who: null } })).toEqual(own);
  const who = { count: 1, stands: true, armed: true, nerve: 0.1, cloak: true, kit: 'mixed' };
  const { people } = placeHunt(map, 9, { level: { kind: 'field', who } });
  expect(people).toHaveLength(1);
  expect(people[0]).toMatchObject({ x: own.people[0].x, y: own.people[0].y, trail: own.people[0].trail, path: [], stands: true, armed: true, nerve: 0.1, cloak: true, kit: 'mixed' });
  for (let seed = 1; seed <= 12; seed += 1) {
    const { vehicles: [v] } = placeHunt(map, seed, { level: { kind: 'armour', who: { vehicle: 'tank', speed: 5 } } });
    expect([v.type, v.speed]).toEqual(['tank', 5]);
  }
  /* The option still wins, and a level for any kind leaves it to the seed. */
  expect(placeHunt(map, 9, { kind: 'moto', level: { kind: 'field', who: null } }).kind).toBe('moto');
  expect(placeHunt(map, 9, { level: { kind: null, who: null } })).toEqual(placeHunt(map, 9));
});

test('the washing machine stands alone in the open, on every map', () => {
  for (const terrain of [...MAPS, flatTerrain()]) {
    for (let seed = 1; seed <= 15; seed += 1) {
      const hunt = placeHunt(terrain, seed, { kind: 'washer' });
      expect([hunt.kind, hunt.people, hunt.vehicles]).toEqual(['washer', [], []]);
      const { type, x, y, z, heading } = hunt.target;
      expect(type).toBe('washer');
      expect(z).toBe(terrain.heightAt(x, y));
      expect(Number.isFinite(heading)).toBe(true);
      for (const t of terrain.trees) expect((t.x - x) ** 2 + (t.y - y) ** 2).toBeGreaterThan(225);
      expect(hunt).toEqual(placeHunt(terrain, seed, { kind: 'washer' }));
    }
  }
  expect(placeHunt(MAPS[0], 4)).not.toHaveProperty('target');
});
