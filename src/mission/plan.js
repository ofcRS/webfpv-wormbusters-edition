/*
 * plan.js: what the briefing knows before the flight: where the drone is
 * launched from, the rough area the target will be in, and the numbers for
 * the mission text. Pure data from the seed; no Three.js, no Math.random().
 *
 *   planMission({ seed, terrain, targets }) -> {
 *     launch,       { x, y, yaw }
 *     targetArea,   { x, y, radius } | null when there is no target
 *     brief,        { count, types, distance, bearing, heading } | null
 *                   distance and bearing (compass degrees) are from the
 *                   launch point to the centre of the area; heading is the
 *                   compass direction the group is driving at the start
 *   }
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createRng } from '../util/rng.js';
import { routePose, startPose, distanceToRoad } from '../targets/route.js';

/* The launch point is this far from the primary target's start, metres. */
export const LAUNCH_MIN = 1000;
export const LAUNCH_MAX = 3000;
/* "Near a map edge": between these distances inside it. */
const EDGE_NEAR = 60;
const EDGE_FAR = 350;
/* The target area covers where the lead vehicle drives in this long. */
const AREA_SECONDS = 90;
const AREA_MIN_RADIUS = 300;

/* Clear ground kept around the parked drone, metres beyond each obstacle. */
const CLEAR_TREE = 8;
const CLEAR_HOUSE = 12;
const CLEAR_ROAD = 12;
const CLEAR_DITCH = 5;
/* Flat: the ground may differ by this much 5 m and 15 m away. */
const FLAT_NEAR = 0.4;
const FLAT_FAR = 1.5;
const RING = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]];

/* Is (x, y) outside every tree and house, with `margin` times the usual
 * clearance? This part is never relaxed below margin 0: a drone spawned
 * inside a solid is lost before it flies. */
export function clearOfSolids(terrain, x, y, margin = 1) {
  for (const t of terrain.trees ?? []) {
    const reach = t.radius + CLEAR_TREE * margin;
    const dx = t.x - x;
    const dy = t.y - y;
    if (dx * dx + dy * dy < reach * reach) return false;
  }
  for (const h of terrain.houses ?? []) {
    if (Math.abs(h.x - x) < h.sx / 2 + CLEAR_HOUSE * margin && Math.abs(h.y - y) < h.sy / 2 + CLEAR_HOUSE * margin) return false;
  }
  return true;
}

function flat(terrain, x, y) {
  const h = terrain.heightAt(x, y);
  for (const [ux, uy] of RING) {
    if (Math.abs(terrain.heightAt(x + 5 * ux, y + 5 * uy) - h) > FLAT_NEAR) return false;
    if (Math.abs(terrain.heightAt(x + 15 * ux, y + 15 * uy) - h) > FLAT_FAR) return false;
  }
  return true;
}

function clearOfGroundworks(terrain, x, y) {
  for (const road of terrain.roads ?? []) {
    if (distanceToRoad(road, x, y) < road.width / 2 + CLEAR_ROAD) return false;
  }
  for (const trench of terrain.trenches ?? []) {
    if (distanceToRoad(trench, x, y) < trench.width / 2 + CLEAR_DITCH) return false;
  }
  for (const c of terrain.craters ?? []) {
    if (Math.hypot(c.x - x, c.y - y) < c.radius + CLEAR_DITCH) return false;
  }
  return true;
}

/* A point in the band along one of the four map edges. */
function edgePoint(rng, half, out) {
  const inset = rng.range(EDGE_NEAR, EDGE_FAR);
  const along = rng.range(-half + EDGE_NEAR, half - EDGE_NEAR);
  const edge = half - inset;
  const side = rng.int(0, 3);
  out.x = side === 0 ? edge : side === 1 ? -edge : along;
  out.y = side === 2 ? edge : side === 3 ? -edge : along;
  return out;
}

function anyPoint(rng, half, out) {
  out.x = rng.range(-half + EDGE_NEAR, half - EDGE_NEAR);
  out.y = rng.range(-half + EDGE_NEAR, half - EDGE_NEAR);
  return out;
}

/*
 * Pick the launch point. Each pass asks for less, so a crowded or hilly map
 * still gets a usable one; the distance band and the solids are given up
 * last.
 */
function chooseLaunch(rng, terrain, from) {
  const half = terrain.size / 2;
  const p = { x: 0, y: 0 };
  const inBand = (lo, hi) => {
    if (!from) return true;
    const d = Math.hypot(p.x - from.x, p.y - from.y);
    return d >= lo && d <= hi;
  };
  /* Aim inside the band, not at its ends, so the flight is neither a hop
   * nor the whole map. */
  const passes = [
    { tries: 400, point: edgePoint, ok: () => inBand(LAUNCH_MIN + 150, LAUNCH_MAX - 300) && clearOfSolids(terrain, p.x, p.y) && flat(terrain, p.x, p.y) && clearOfGroundworks(terrain, p.x, p.y) },
    { tries: 400, point: anyPoint, ok: () => inBand(LAUNCH_MIN, LAUNCH_MAX) && clearOfSolids(terrain, p.x, p.y) && flat(terrain, p.x, p.y) && clearOfGroundworks(terrain, p.x, p.y) },
    { tries: 800, point: anyPoint, ok: () => inBand(LAUNCH_MIN, LAUNCH_MAX) && clearOfSolids(terrain, p.x, p.y, 0.25) },
    { tries: 800, point: anyPoint, ok: () => clearOfSolids(terrain, p.x, p.y, 0) },
  ];
  for (const pass of passes) {
    for (let i = 0; i < pass.tries; i += 1) {
      pass.point(rng, half, p);
      if (pass.ok()) return p;
    }
  }
  p.x = 0;
  p.y = 0;
  return p;
}

/*
 * The circle for the briefing map. It holds the lead vehicle's whole drive
 * over the next couple of minutes and the rest of the group, then is pushed
 * off centre and widened to match, so the target is somewhere inside but
 * the middle of the circle is not where to look.
 */
function chooseArea(rng, terrain, group) {
  const lead = group[0];
  const road = terrain.roads[lead.road];
  const track = [];
  for (const v of group) track.push(startPose(terrain, v));
  for (let t = 4; t <= AREA_SECONDS; t += 4) track.push(routePose(road, lead.startDistance + lead.speed * t));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const q of track) {
    minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
    minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  let reach = 0;
  for (const q of track) reach = Math.max(reach, Math.hypot(q.x - cx, q.y - cy));

  /* A random push inside a disc, by rejection: no trigonometry, so the same
   * seed gives the same circle in every engine. */
  let ox = 0;
  let oy = 0;
  do {
    ox = rng.range(-1, 1);
    oy = rng.range(-1, 1);
  } while (ox * ox + oy * oy > 1 || ox * ox + oy * oy < 0.09);
  const push = Math.max(100, 0.45 * reach);
  ox *= push;
  oy *= push;
  const radius = Math.max(AREA_MIN_RADIUS, reach + Math.hypot(ox, oy) + rng.range(60, 140));
  return { x: cx + ox, y: cy + oy, radius: Math.ceil(radius / 50) * 50 };
}

/* Compass degrees of a physics-frame direction: +x is north and +y is
 * west, so east is -y. */
function compass(dx, dy) {
  return ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360;
}

export function planMission({ seed, terrain, targets }) {
  const rng = createRng(seed, 'mission');
  const valid = targets.filter((t) => terrain.roads[t.road]);
  let primary = valid.filter((t) => t.primary);
  /* Hand-made target lists may not mark a group: the first vehicle is it. */
  if (primary.length === 0 && valid.length > 0) primary = [valid[0]];

  if (primary.length === 0) {
    /* Free flight: any open spot by an edge, looking across the map. */
    const p = chooseLaunch(rng.fork('launch'), terrain, null);
    return { launch: { x: p.x, y: p.y, yaw: Math.atan2(-p.y, -p.x) }, targetArea: null, brief: null };
  }

  const targetArea = chooseArea(rng.fork('area'), terrain, primary);
  const start = startPose(terrain, primary[0]);
  const p = chooseLaunch(rng.fork('launch'), terrain, start);
  const dx = targetArea.x - p.x;
  const dy = targetArea.y - p.y;
  const bearing = compass(dx, dy);
  return {
    launch: { x: p.x, y: p.y, yaw: Math.atan2(dy, dx) },
    targetArea,
    brief: {
      count: primary.length,
      types: primary.map((t) => t.type),
      distance: Math.hypot(dx, dy),
      bearing,
      heading: compass(start.hx, start.hy),
    },
  };
}
