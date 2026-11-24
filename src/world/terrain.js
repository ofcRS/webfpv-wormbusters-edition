/*
 * terrain.js: the generated map as pure data. No Three.js, no DOM, no
 * Math.random(); everything comes from the seed through src/util/rng.js.
 *
 * INTERFACE (docs/interfaces.md, "Terrain")
 *
 *   generateTerrain(seed) -> {
 *     seed,
 *     size,            map edge in metres; the map is the square
 *                      [-size/2, +size/2] in x and y, centred on the origin
 *     heightAt(x, y),  ground height in metres at a physics-frame point.
 *                      Must be defined for any x, y (clamp outside the
 *                      map), continuous, and CHEAP: the flight loop calls
 *                      it about 3 times per physics step near the ground.
 *                      Trenches and craters are already carved into it.
 *     roads:    [{ points: [{x, y, z}], width, closed }]
 *                      centre lines at ground level. At most 16. No point
 *                      turns more than 30 degrees in plan; bends are eased
 *                      with a point every metre or closer. Road index in
 *                      this array is the road index everywhere else.
 *     trees:    [{ x, y, z, height, radius }]
 *                      z is the ground at the trunk. Solid: one upright
 *                      capsule of that radius and height each.
 *     houses:   [{ x, y, z, sx, sy, height }]
 *                      centre, ground height, full extents along world x
 *                      and y. AXIS ALIGNED: the physics has no rotated box.
 *                      Solid.
 *     trenches: [{ points: [{x, y}], width, depth }]   for drawing
 *     craters:  [{ x, y, radius, depth }]              for drawing
 *     fields:   [{ polygon: [{x, y}], kind }]          for drawing
 *   }
 *
 * Physics frame throughout: Z up, metres, x north, y west.
 * trees.length + houses.length must stay under 49152.
 *
 * STUB: a flat, empty 4 km field.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const MAP_SIZE = 4000;

export function generateTerrain(seed) {
  return {
    seed,
    size: MAP_SIZE,
    heightAt: () => 0,
    roads: [],
    trees: [],
    houses: [],
    trenches: [],
    craters: [],
    fields: [],
  };
}
