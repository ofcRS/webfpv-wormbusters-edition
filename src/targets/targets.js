/*
 * targets.js: which vehicles drive where. Pure data from the seed; no
 * Three.js, no Math.random().
 *
 * INTERFACE (docs/interfaces.md, "Targets")
 *
 *   VEHICLE_TYPES    { truck | apc | tank: { length, width, height,
 *                      clearance, speed, name } }, metres and m/s
 *
 *   placeTargets(terrain, seed) -> [{
 *     type,            a key of VEHICLE_TYPES
 *     road,            index into terrain.roads
 *     startDistance,   metres along the ROUTE at mission time 0. On an open
 *                      road the route is out and back, so a value past the
 *                      road's length is a vehicle on its way back
 *                      (src/targets/route.js turns it into a position)
 *     speed,           top speed, m/s (0.1..100)
 *     length, width, height, clearance    body box, metres
 *     primary,         true for the mission's target group, false for
 *                      unrelated traffic
 *   }]
 *
 * Array index is the physics vehicle slot, so at most 64. The primary
 * group comes first and slot 0 is its lead vehicle. A terrain with no road
 * long enough gives no vehicles.
 *
 * WHY A CONVOY STARTS WHERE IT DOES. The module drives every vehicle on a
 * road by the same speed table, shifted in time, and stops each one at the
 * road's end to turn round. So a convoy keeps its spacing only while all
 * of it is on one leg and away from the ends: it bunches up where it
 * brakes, and after the turn the lead drives back through the rest. The
 * group therefore starts in the first half of a leg, clear of the start,
 * with most of the road still ahead: minutes of clean driving.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createRng } from '../util/rng.js';
import { roadLength } from './route.js';

/*
 * Body boxes and road speeds. `height` is the box, standing `clearance`
 * above the road, so the roof is at clearance + height. Sized after a
 * 6x6 army truck with a tarp (7.6 x 2.5 x 3.2 m), an eight-wheeled
 * carrier (7.6 x 2.9 x 2.45 m to the turret roof) and a main battle tank
 * (hull 6.9 x 3.5 m, 2.25 m to the turret roof; the gun overhangs and is
 * not solid). Speeds are what each holds on a dirt road.
 */
export const VEHICLE_TYPES = Object.freeze({
  truck: Object.freeze({ length: 7.6, width: 2.5, height: 2.7, clearance: 0.5, speed: 13, name: 'cargo truck' }),
  apc: Object.freeze({ length: 7.6, width: 2.9, height: 2.0, clearance: 0.45, speed: 11, name: 'armoured personnel carrier' }),
  tank: Object.freeze({ length: 6.9, width: 3.5, height: 1.8, clearance: 0.45, speed: 8.5, name: 'tank' }),
});

export const MAX_VEHICLES = 64;

/* A road this long can carry the primary group; shorter ones only when the
 * map has nothing better, and never under the last number. */
const PRIMARY_ROAD = 800;
const SHORTEST_ROAD = 260;
const TRAFFIC_ROAD = 400;
/* Metres kept between any vehicle and a road end at the start: the module
 * pulls away from and brakes to a stop there. */
const END_MARGIN = 80;

/* What a convoy is made of, lead first. */
const CONVOYS = [
  { weight: 4, build: (rng, n) => Array.from({ length: n }, (_, i) => (i === 0 && rng.chance(0.4) ? 'apc' : 'truck')) },
  { weight: 3, build: (rng, n) => Array.from({ length: n }, (_, i) => (i === 0 ? 'tank' : rng.chance(0.5) ? 'apc' : 'tank')) },
  { weight: 3, build: (rng, n) => Array.from({ length: n }, (_, i) => (i === n - 1 && n > 2 && rng.chance(0.5) ? 'truck' : 'apc')) },
];
const SINGLES = [['truck', 4], ['apc', 3], ['tank', 3]];
const TRAFFIC = [['truck', 6], ['apc', 2], ['tank', 1]];

function weighted(rng, pairs) {
  let total = 0;
  for (const [, w] of pairs) total += w;
  let r = rng.float() * total;
  for (const [value, w] of pairs) {
    r -= w;
    if (r < 0) return value;
  }
  return pairs[pairs.length - 1][0];
}

function vehicle(type, road, startDistance, speed, primary) {
  const t = VEHICLE_TYPES[type];
  return { type, road, startDistance, speed, length: t.length, width: t.width, height: t.height, clearance: t.clearance, primary };
}

export function placeTargets(terrain, seed) {
  const roads = (terrain.roads ?? []).map((road, index) => ({ index, closed: Boolean(road.closed), length: roadLength(road) }));
  const longest = roads.reduce((m, r) => Math.max(m, r.length), 0);
  if (longest < SHORTEST_ROAD) return [];

  const rng = createRng(seed, 'targets');
  /* One of the longer roads: any within reach of the longest. */
  const floor = Math.max(Math.min(PRIMARY_ROAD, longest), 0.6 * longest);
  const road = rng.pick(roads.filter((r) => r.length >= floor));

  let types;
  if (rng.chance(0.35)) {
    types = [weighted(rng, SINGLES)];
  } else {
    const kind = weighted(rng, CONVOYS.map((c) => [c, c.weight]));
    types = kind.build(rng, rng.int(2, 4));
  }
  const spacing = rng.range(30, 45);
  /* Drop tail vehicles until the group fits the first half of a leg. */
  const room = road.closed ? road.length - 20 : road.length - 2 * END_MARGIN - 40;
  while (types.length > 1 && (types.length - 1) * spacing > room) types.pop();

  /* A convoy drives at what its slowest member holds. */
  let speed = Infinity;
  for (const type of types) speed = Math.min(speed, VEHICLE_TYPES[type].speed);
  speed *= types.length > 1 ? 0.9 : rng.range(0.85, 1);

  const extent = (types.length - 1) * spacing;
  let lead;
  if (road.closed) {
    lead = rng.range(0, road.length);
  } else {
    const lo = END_MARGIN + extent;
    const hi = Math.max(lo, Math.min(0.5 * road.length, road.length - END_MARGIN));
    lead = rng.range(lo, hi) + (rng.chance(0.5) ? road.length : 0);
  }
  const out = types.map((type, i) => vehicle(type, road.index, lead - i * spacing, speed, true));

  /* Unrelated traffic on other roads, one vehicle a road. */
  const others = roads.filter((r) => r.index !== road.index && r.length >= TRAFFIC_ROAD);
  let traffic = Math.min(rng.int(0, 2), others.length, MAX_VEHICLES - out.length);
  while (traffic > 0) {
    const r = others.splice(Math.floor(rng.float() * others.length), 1)[0];
    const type = weighted(rng, TRAFFIC);
    const at = rng.range(END_MARGIN, r.length - END_MARGIN) + (!r.closed && rng.chance(0.5) ? r.length : 0);
    out.push(vehicle(type, r.index, at, VEHICLE_TYPES[type].speed * rng.range(0.8, 1), false));
    traffic -= 1;
  }
  return out;
}
