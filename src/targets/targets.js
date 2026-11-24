/*
 * targets.js: which vehicles drive where. Pure data from the seed; no
 * Three.js, no Math.random().
 *
 * INTERFACE (docs/interfaces.md, "Targets")
 *
 *   VEHICLE_TYPES    { truck | apc | tank: { length, width, height,
 *                      clearance, speed } }, metres and m/s
 *
 *   placeTargets(terrain, seed) -> [{
 *     type,            a key of VEHICLE_TYPES
 *     road,            index into terrain.roads
 *     startDistance,   metres along the road at mission time 0
 *     speed,           top speed, m/s (0.1..100)
 *     length, width, height, clearance    body box, metres
 *   }]
 *
 * Array index is the physics vehicle slot, so at most 64. The physics
 * drives each vehicle out and back along an open road.
 *
 * STUB: no vehicles.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const VEHICLE_TYPES = Object.freeze({
  truck: Object.freeze({ length: 7.0, width: 2.5, height: 3.0, clearance: 0.4, speed: 14 }),
  apc: Object.freeze({ length: 6.7, width: 2.9, height: 2.3, clearance: 0.4, speed: 11 }),
  tank: Object.freeze({ length: 7.0, width: 3.5, height: 2.3, clearance: 0.4, speed: 8 }),
});

export function placeTargets(terrain, seed) {
  return [];
}
