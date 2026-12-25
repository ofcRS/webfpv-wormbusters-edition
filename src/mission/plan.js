/*
 * plan.js: what the order knows before the flight: where the birds are
 * launched from, the rough circle the men are in, and the numbers for the
 * text. Pure data from the seed; no Three.js, no Math.random().
 *
 *   planMission({ seed, terrain, hunt }) -> {
 *     launch,       { x, y, yaw }  LAUNCH_MIN to LAUNCH_MAX metres from
 *                   every man, facing the circle
 *     targetArea,   { x, y, radius }
 *     brief,        { kind, count, distance, bearing }: distance (metres)
 *                   and compass bearing (degrees) from the launch point to
 *                   the circle's centre
 *   }
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createRng } from '../util/rng.js';
import { navFor } from '../targets/nav.js';
import { routePose } from '../targets/route.js';

/* The launch point is this far from each man's start, metres. */
export const LAUNCH_MIN = 600;
export const LAUNCH_MAX = 1300;
/* The circle covers where they get to in this long. */
const AREA_SECONDS = 60;
const WALK_SPEED = 1.2;
const AREA_MIN_RADIUS = 180;
/* A vehicle should still be within this of the launch point a minute into
 * the hunt, not over the horizon. */
const CHASE_MAX = 1500;

/* Clear ground kept around the parked drone, metres beyond a tree's crown
 * or a wall, and from roads. */
const CLEAR_SOLID = 9;
const CLEAR_ROAD = 12;
/* Flat: the ground may differ by this much 5 m and 15 m away. */
const FLAT_NEAR = 0.4;
const FLAT_FAR = 1.5;
const RING = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]];

function flat(terrain, x, y) {
  const h = terrain.heightAt(x, y);
  for (const [ux, uy] of RING) {
    if (Math.abs(terrain.heightAt(x + 5 * ux, y + 5 * uy) - h) > FLAT_NEAR) return false;
    if (Math.abs(terrain.heightAt(x + 15 * ux, y + 15 * uy) - h) > FLAT_FAR) return false;
  }
  return true;
}

/* A random point in the unit disc, by rejection: no trigonometry, so the
 * same seed gives the same plan in every engine. */
function inDisc(rng, least = 0) {
  let x = 0;
  let y = 0;
  do {
    x = rng.range(-1, 1);
    y = rng.range(-1, 1);
  } while (x * x + y * y > 1 || x * x + y * y < least * least);
  return { x, y };
}

/* Where they are over the first AREA_SECONDS, if nothing disturbs them. */
function whereabouts(terrain, hunt) {
  const spots = hunt.people.map(({ x, y }) => ({ x, y }));
  for (const p of hunt.people) {
    let left = AREA_SECONDS * WALK_SPEED;
    for (let i = 1; i < p.path.length && left > 0; i += 1) {
      left -= Math.hypot(p.path[i].x - p.path[i - 1].x, p.path[i].y - p.path[i - 1].y);
      spots.push(p.path[i]);
    }
  }
  for (const v of hunt.vehicles) {
    for (let t = 0; t <= AREA_SECONDS; t += 4) spots.push(routePose(terrain.roads[v.road], v.startDistance + v.speed * t));
  }
  return spots;
}

/*
 * The launch point: open, flat, off the road, in the distance band. Each
 * pass asks for less, so a crowded or hilly map still gets a usable one;
 * the solids are never given up, since a drone spawned inside one is lost
 * before it flies.
 */
function chooseLaunch(rng, terrain, hunt, later) {
  const nav = navFor(terrain);
  const from = hunt.people[0];
  const inBand = (p) => hunt.people.every((m) => {
    const d = Math.hypot(m.x - p.x, m.y - p.y);
    return d >= LAUNCH_MIN && d <= LAUNCH_MAX;
  });
  const near = (p) => Math.hypot(later.x - p.x, later.y - p.y) < CHASE_MAX;
  const offRoad = (p) => nav.roadDistance(p.x, p.y) > CLEAR_ROAD && nav.hole(p.x, p.y) === 0;
  const passes = [
    (p) => inBand(p) && near(p) && nav.open(p.x, p.y, CLEAR_SOLID) && flat(terrain, p.x, p.y) && offRoad(p),
    (p) => inBand(p) && nav.open(p.x, p.y, CLEAR_SOLID) && flat(terrain, p.x, p.y) && offRoad(p),
    (p) => inBand(p) && nav.open(p.x, p.y, 3),
    (p) => nav.open(p.x, p.y, 1.5),
  ];
  for (const ok of passes) {
    for (let i = 0; i < 400; i += 1) {
      const d = inDisc(rng, LAUNCH_MIN / LAUNCH_MAX);
      const p = { x: from.x + d.x * LAUNCH_MAX, y: from.y + d.y * LAUNCH_MAX };
      if (ok(p)) return p;
    }
  }
  return { x: 0, y: 0 };
}

/*
 * The circle on the map. It holds everywhere they can be in the first
 * minute, then is pushed off centre and widened to match: they are
 * somewhere inside, but the middle is not where to look.
 */
function chooseArea(rng, spots) {
  const xs = spots.map((p) => p.x);
  const ys = spots.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const reach = Math.max(...spots.map((p) => Math.hypot(p.x - cx, p.y - cy)));
  const off = inDisc(rng, 0.4);
  const push = Math.max(90, 0.35 * reach);
  const radius = Math.max(AREA_MIN_RADIUS, reach + push * Math.hypot(off.x, off.y) + rng.range(40, 90));
  return { x: cx + off.x * push, y: cy + off.y * push, radius: Math.ceil(radius / 10) * 10 };
}

/* Compass degrees of a physics-frame direction: +x is north and +y is
 * west, so east is -y. */
function compass(dx, dy) {
  return ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360;
}

export function planMission({ seed, terrain, hunt }) {
  const rng = createRng(seed, 'mission');
  const spots = whereabouts(terrain, hunt);
  const targetArea = chooseArea(rng.fork('area'), spots);
  const p = chooseLaunch(rng.fork('launch'), terrain, hunt, spots[spots.length - 1]);
  const dx = targetArea.x - p.x;
  const dy = targetArea.y - p.y;
  return {
    launch: { x: p.x, y: p.y, yaw: Math.atan2(dy, dx) },
    targetArea,
    brief: { kind: hunt.kind, count: hunt.people.length, distance: Math.hypot(dx, dy), bearing: compass(dx, dy) },
  };
}
