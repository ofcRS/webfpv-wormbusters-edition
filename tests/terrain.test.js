/*
 * terrain.test.js: the generated map is repeatable, its ground is fit to be
 * part of the physics, its roads are ones the module will drive, and nothing
 * solid stands where a vehicle goes.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { heapStats } from 'bun:jsc';
import { generateTerrain, MAP_SIZE } from '../src/world/terrain.js';
import { FIELD_KINDS } from '../src/world/fields.js';
import { TREE_ROAD_CLEARANCE } from '../src/world/treelines.js';
import { HOUSE_ROAD_CLEARANCE } from '../src/world/villages.js';
import { boxDist, segDist2 } from '../src/world/geometry.js';
import { createRng } from '../src/util/rng.js';

const SEEDS = [1, 2, 3, 77, 20261124];
const maps = new Map();
const mapFor = (seed) => {
  if (!maps.has(seed)) maps.set(seed, generateTerrain(seed));
  return maps.get(seed);
};

/* Everything a map is, as one string: the data and the ground on a grid. */
function fingerprint(terrain) {
  const heights = [];
  for (let x = -2100; x <= 2100; x += 37) for (let y = -2100; y <= 2100; y += 41) heights.push(terrain.heightAt(x, y));
  return JSON.stringify({ ...terrain, level: Array.from(terrain.detail.level), heights });
}

/* Points worth testing the ground at: on and beside every kind of feature,
 * across the map edge, and anywhere at all. */
function probePoints(terrain, count) {
  const rng = createRng(terrain.seed, 'probe');
  const points = [];
  const near = (p, spread) => points.push({ x: p.x + rng.range(-spread, spread), y: p.y + rng.range(-spread, spread) });
  for (let i = 0; i < count; i += 1) {
    near(rng.pick(rng.pick(terrain.roads).points), 12);
    near(rng.pick(rng.pick(terrain.trenches).points), 6);
    const c = rng.pick(terrain.craters);
    near(c, c.radius * 1.7);
    near({ x: rng.sign() * 2000, y: rng.range(-2400, 2400) }, 3);
    near({ x: 0, y: 0 }, 2600);
  }
  return points;
}

/* Least plan distance from a point to any road's centre line, and that
 * road's half width. */
function nearestRoad(terrain, x, y) {
  let best = { distance: Infinity, halfWidth: 0 };
  for (const road of terrain.roads) {
    for (let i = 1; i < road.points.length; i += 1) {
      const a = road.points[i - 1];
      const b = road.points[i];
      /* Cheap reject: road points are under a metre apart. */
      if (Math.abs(a.x - x) > 40 || Math.abs(a.y - y) > 40) continue;
      const d = Math.sqrt(segDist2(x, y, a.x, a.y, b.x, b.y));
      if (d < best.distance) best = { distance: d, halfWidth: road.width / 2 };
    }
  }
  return best;
}

test('the same seed gives the same map, another seed another', () => {
  const a = fingerprint(generateTerrain(5));
  expect(fingerprint(generateTerrain(5))).toBe(a);
  expect(fingerprint(generateTerrain(6))).not.toBe(a);
});

test('the map has what the mission needs', () => {
  for (const seed of SEEDS) {
    const t = mapFor(seed);
    expect(t.seed).toBe(seed);
    expect(t.size).toBe(MAP_SIZE);
    expect(t.fields.length).toBeGreaterThan(30);
    for (const f of t.fields) {
      expect(FIELD_KINDS).toContain(f.kind);
      expect(f.polygon.length).toBeGreaterThan(3);
    }
    expect(t.villages.length).toBeGreaterThanOrEqual(1);
    expect(t.villages.length).toBeLessThanOrEqual(2);
    const homes = t.houses.filter((h) => !h.shed).length;
    expect(homes).toBeGreaterThanOrEqual(10 * t.villages.length);
    expect(homes).toBeLessThanOrEqual(30 * t.villages.length);
    expect(t.houses.some((h) => h.damaged)).toBe(true);
    expect(t.trenches.length).toBeGreaterThanOrEqual(3);
    expect(t.craters.length).toBeGreaterThan(100);
    expect(t.trees.length).toBeGreaterThan(1500);
    expect(t.trees.length).toBeLessThan(12000);
    expect(t.trees.length + t.houses.length).toBeLessThan(49152);
  }
});

test('the hills are gentle: about 15 m of relief', () => {
  for (const seed of SEEDS) {
    const t = mapFor(seed);
    let lo = Infinity;
    let hi = -Infinity;
    for (let x = -2000; x <= 2000; x += 25) {
      for (let y = -2000; y <= 2000; y += 25) {
        const h = t.heightAt(x, y);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    }
    expect(hi - lo).toBeGreaterThan(6);
    expect(hi - lo).toBeLessThan(19);
  }
});

test('heightAt is continuous, everywhere and round every feature', () => {
  const STEP = 0.01;
  for (const seed of SEEDS) {
    const t = mapFor(seed);
    for (const p of probePoints(t, 4000)) {
      const h = t.heightAt(p.x, p.y);
      expect(Number.isFinite(h)).toBe(true);
      /* No slope here is far past 45 degrees, so a centimetre sideways
       * moves the ground by about a centimetre at most. */
      expect(Math.abs(t.heightAt(p.x + STEP, p.y) - h)).toBeLessThan(2.5 * STEP);
      expect(Math.abs(t.heightAt(p.x, p.y + STEP) - h)).toBeLessThan(2.5 * STEP);
    }
  }
});

test('heightAt is defined far outside the map', () => {
  const t = mapFor(1);
  for (const [x, y] of [[1e9, 0], [-1e9, 1e9], [2000, 2000], [-2000.0001, 5], [0, 2400], [0, 2400.5]]) {
    expect(Number.isFinite(t.heightAt(x, y))).toBe(true);
  }
  expect(t.heightAt(0, 2400.5)).toBe(t.heightAt(5000, -9000));
});

test('heightAt creates no objects', () => {
  const t = mapFor(2);
  const points = probePoints(t, 4000);
  const xs = Float64Array.from(points, (p) => p.x);
  const ys = Float64Array.from(points, (p) => p.y);
  let sum = 0;
  const run = () => {
    for (let i = 0; i < xs.length; i += 1) sum += t.heightAt(xs[i], ys[i]);
  };
  /* Warm up so the compiler's own allocations are behind us. */
  for (let i = 0; i < 20; i += 1) run();
  Bun.gc(true);
  const before = heapStats().objectCount;
  run();
  const after = heapStats().objectCount;
  expect(Number.isFinite(sum)).toBe(true);
  /* 20000 calls; one object a call would show as 20000. */
  expect(after - before).toBeLessThan(500);
});

test('every road is one the physics will drive', () => {
  for (const seed of SEEDS) {
    const t = mapFor(seed);
    expect(t.roads.length).toBeGreaterThanOrEqual(4);
    expect(t.roads.length).toBeLessThanOrEqual(16);
    let total = 0;
    let points = 0;
    for (const road of t.roads) {
      const pts = road.points;
      expect(pts.length).toBeLessThanOrEqual(8192);
      expect(road.closed).toBe(false);
      points += pts.length;
      let length = 0;
      for (let i = 1; i < pts.length; i += 1) {
        const ux = pts[i].x - pts[i - 1].x;
        const uy = pts[i].y - pts[i - 1].y;
        const uz = pts[i].z - pts[i - 1].z;
        const step = Math.hypot(ux, uy);
        length += step;
        /* Under a metre measured with the climb, or the module cuts the
         * segment in two; and never a degenerate one. */
        expect(Math.hypot(ux, uy, uz)).toBeLessThan(1);
        expect(step).toBeGreaterThan(0.5);
        expect(pts[i].z).toBe(t.heightAt(pts[i].x, pts[i].y));
        if (i + 1 < pts.length) {
          const vx = pts[i + 1].x - pts[i].x;
          const vy = pts[i + 1].y - pts[i].y;
          const cos = (ux * vx + uy * vy) / (step * Math.hypot(vx, vy));
          /* The module's limit is 30 degrees; ours are eased far below. */
          expect(cos).toBeGreaterThan(Math.cos((3 * Math.PI) / 180));
        }
      }
      expect(Math.abs(length - road.length)).toBeLessThan(1e-6);
      total += length;
    }
    expect(total).toBeLessThan(14000);
    expect(points).toBeLessThan(15000);
    /* Somewhere for a vehicle to go. */
    expect(t.roads.filter((r) => r.length >= 2000).length).toBeGreaterThanOrEqual(2);
    expect(t.roads[0].kind).toBe('through');
    expect(t.roads[1].kind).toBe('through');
  }
});

test('roads lie level across', () => {
  const t = mapFor(3);
  for (const road of t.roads) {
    for (let i = 50; i < road.points.length - 50; i += 97) {
      const a = road.points[i - 1];
      const b = road.points[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const nx = -(b.y - a.y) / len;
      const ny = (b.x - a.x) / len;
      const p = road.points[i];
      const reach = road.width / 2;
      const left = t.heightAt(p.x + nx * reach, p.y + ny * reach);
      const right = t.heightAt(p.x - nx * reach, p.y - ny * reach);
      expect(Math.abs(left - right)).toBeLessThan(0.05);
    }
  }
});

test('no tree and no house stands on or beside a road', () => {
  for (const seed of SEEDS) {
    const t = mapFor(seed);
    for (const tree of t.trees) {
      const road = nearestRoad(t, tree.x, tree.y);
      /* Bark to road edge: room for a tank, 3.5 m wide, on any road. */
      expect(road.distance - tree.radius - road.halfWidth).toBeGreaterThanOrEqual(TREE_ROAD_CLEARANCE - 3);
      expect(tree.z).toBe(t.heightAt(tree.x, tree.y));
      expect(tree.radius).toBeGreaterThan(0.5);
      expect(tree.height).toBeGreaterThan(2 * tree.radius);
    }
    for (const house of t.houses) {
      let gap = Infinity;
      for (const road of t.roads) {
        for (const p of road.points) gap = Math.min(gap, boxDist(p.x, p.y, house) - road.width / 2);
      }
      expect(gap).toBeGreaterThanOrEqual(HOUSE_ROAD_CLEARANCE - 3 - 0.5);
      for (const tree of t.trees) expect(boxDist(tree.x, tree.y, house)).toBeGreaterThan(tree.radius);
    }
  }
});

test('trenches and craters are in the ground, and no steeper than it flies', () => {
  const t = mapFor(1);
  const trench = t.trenches[0];
  const a = trench.points[2];
  const b = trench.points[3];
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const out = { x: mx - ((b.y - a.y) / len) * 30, y: my + ((b.x - a.x) / len) * 30 };
  expect(t.heightAt(out.x, out.y) - t.heightAt(mx, my)).toBeGreaterThan(trench.depth - 0.6);
  const crater = t.craters.reduce((big, c) => (c.radius > big.radius ? c : big));
  expect(t.heightAt(crater.x + crater.radius * 3, crater.y) - t.heightAt(crater.x, crater.y)).toBeGreaterThan(crater.depth * 0.7);

  /* The slope the ground plane would be aimed at (src/sim/ground.js). */
  let steepest = 0;
  for (const p of probePoints(t, 6000)) {
    const h = t.heightAt(p.x, p.y);
    steepest = Math.max(steepest, Math.abs(t.heightAt(p.x + 0.5, p.y) - h) / 0.5, Math.abs(t.heightAt(p.x, p.y + 0.5) - h) / 0.5);
  }
  expect(steepest).toBeGreaterThan(0.5);
  expect(steepest).toBeLessThanOrEqual(1);
});

test('there are open, level launch sites near the map edge', () => {
  for (const seed of SEEDS) {
    const t = mapFor(seed);
    expect(t.launchSites.length).toBeGreaterThanOrEqual(2);
    for (const site of t.launchSites) {
      expect(Math.max(Math.abs(site.x), Math.abs(site.y))).toBeGreaterThan(1600);
      expect(site.z).toBe(t.heightAt(site.x, site.y));
      for (const tree of t.trees) expect(Math.hypot(tree.x - site.x, tree.y - site.y)).toBeGreaterThan(39);
      for (const house of t.houses) expect(boxDist(site.x, site.y, house)).toBeGreaterThan(39);
    }
    /* The map centre is kept clear too. */
    for (const tree of t.trees) expect(Math.hypot(tree.x, tree.y)).toBeGreaterThan(25);
    for (const house of t.houses) expect(boxDist(0, 0, house)).toBeGreaterThan(25);
  }
});
