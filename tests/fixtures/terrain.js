/*
 * terrain.js (test fixture): a small hand-built map that obeys the terrain
 * interface in docs/interfaces.md, for the hunt and mission tests and
 * for looking at vehicles and the briefing map in a browser before the real
 * generator exists. Two long through-roads with gentle bends, a short lane
 * with one tight eased bend, tree lines, a village, a trench, craters.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createRng } from '../../src/util/rng.js';

const SIZE = 4000;

function heightAt(x, y) {
  return 4 * Math.sin(x / 310) * Math.cos(y / 270) + 3 * Math.sin((x + y) / 530);
}

function onGround(points) {
  return points.map((p) => ({ x: p.x, y: p.y, z: heightAt(p.x, p.y) }));
}

/* West to east across the whole map, weaving gently. */
function eastRoad() {
  const points = [];
  for (let y = 1900; y >= -1900; y -= 10) points.push({ x: 300 + 180 * Math.sin(y / 600), y });
  return { points: onGround(points), width: 6, closed: false };
}

/* South to north, ending short of the north edge. */
function northRoad() {
  const points = [];
  for (let x = -1900; x <= 1500; x += 10) points.push({ x, y: -500 + 250 * Math.sin(x / 500 + 1) });
  return { points: onGround(points), width: 5, closed: false };
}

/* A lane: straight, a quarter turn of 30 m radius with a point a metre,
 * straight again. The module slows vehicles for the turn. */
function lane() {
  const points = [];
  for (let x = -1500; x < -1200; x += 10) points.push({ x, y: 1200 });
  const r = 30;
  for (let a = 0; a <= 90; a += 1.9) {
    const rad = (a * Math.PI) / 180;
    points.push({ x: -1200 + r * Math.sin(rad), y: 1200 + r - r * Math.cos(rad) });
  }
  for (let y = 1240; y <= 1600; y += 10) points.push({ x: -1170, y });
  return { points: onGround(points), width: 4, closed: false };
}

function nearRoad(roads, x, y, margin) {
  for (const road of roads) {
    for (const p of road.points) {
      if (Math.hypot(p.x - x, p.y - y) < margin + road.width / 2) return true;
    }
  }
  return false;
}

export function fixtureTerrain(seed = 1) {
  const rng = createRng(seed, 'fixture');
  const roads = [eastRoad(), northRoad(), lane()];

  /* Tree lines on some field edges, 400 m apart, with gaps at the roads. */
  const trees = [];
  const treeLines = [];
  for (const edge of [-1600, -800, 0, 800, 1200]) {
    treeLines.push({ points: [{ x: edge, y: -1900 }, { x: edge, y: 1900 }], width: 7.5 });
    treeLines.push({ points: [{ x: -1900, y: edge + 400 }, { x: 1900, y: edge + 400 }], width: 7.5 });
    for (let s = -1900; s < 1900; s += rng.range(6, 10)) {
      for (const [x, y] of [[edge + rng.range(-1.5, 1.5), s], [s, edge + 400 + rng.range(-1.5, 1.5)]]) {
        if (nearRoad(roads, x, y, 12)) continue;
        trees.push({ x, y, z: heightAt(x, y), height: rng.range(7, 13), radius: rng.range(1.2, 2.2) });
      }
    }
  }

  /* A village astride the east road. */
  const houses = [];
  for (let i = 0; i < 60 && houses.length < 14; i += 1) {
    const x = 451 + rng.range(-160, 160);
    const y = 600 + rng.range(-180, 180);
    const sx = rng.range(7, 12);
    const sy = rng.range(6, 10);
    if (nearRoad(roads, x, y, 14)) continue;
    if (houses.some((h) => Math.abs(h.x - x) < 22 && Math.abs(h.y - y) < 22)) continue;
    houses.push({ x, y, z: heightAt(x, y), sx, sy, height: rng.range(3.5, 5.5) });
  }
  const clearOfHouses = (t) => !houses.some((h) => Math.abs(h.x - t.x) < h.sx / 2 + 4 && Math.abs(h.y - t.y) < h.sy / 2 + 4);

  const trench = [];
  for (let i = 0; i <= 12; i += 1) trench.push({ x: -900 + 35 * i, y: -1250 + (i % 2 === 0 ? 0 : 18) });

  const craters = [];
  for (let i = 0; i < 12; i += 1) {
    craters.push({ x: rng.range(-1100, -300), y: rng.range(-1500, -900), radius: rng.range(2, 6), depth: rng.range(0.5, 1.5) });
  }

  const kinds = ['stubble', 'plough', 'grass', 'fallow'];
  const fields = [];
  for (let i = -5; i < 5; i += 1) {
    for (let j = -5; j < 5; j += 1) {
      const x0 = i * 400;
      const y0 = j * 400;
      fields.push({
        polygon: [{ x: x0, y: y0 }, { x: x0 + 400, y: y0 }, { x: x0 + 400, y: y0 + 400 }, { x: x0, y: y0 + 400 }],
        kind: kinds[rng.int(0, kinds.length - 1)],
      });
    }
  }

  return {
    seed, size: SIZE, heightAt, roads,
    trees: trees.filter(clearOfHouses),
    houses,
    trenches: [{ points: trench, width: 2, depth: 1.6 }],
    craters, fields, treeLines,
    villages: [{ x: 451, y: 600, radius: 240, road: 0, yards: [] }],
  };
}

/* The same module shape as src/world/terrain.js, to swap in for a look. */
export const generateTerrain = fixtureTerrain;
