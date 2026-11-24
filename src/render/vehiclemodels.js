/*
 * vehiclemodels.js: the three target vehicles, built from Three.js
 * primitives. Each model stands on y = 0 with its nose along -z, as
 * docs/interfaces.md asks, and fills the vehicle's collision box: the box
 * is `length` along, `width` across, from `clearance` up to
 * `clearance + height`. Only wheels and tracks reach below the box, and
 * only a gun barrel reaches out of it (the physics has one box a vehicle,
 * so a barrel is not solid).
 *
 * Parts are written in the VEHICLE frame used by the hit naming
 * (src/targets/layout.js): along (+ nose), across (+ left), up (from the
 * road). The helpers below are the only place that frame becomes Three.js
 * axes: x = -across, y = up, z = -along.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { VEHICLE_LAYOUT } from '../targets/layout.js';

/* Drab, late-autumn, slightly dusty. One set per mission; scene.js disposes
 * them with the group. */
export function createVehicleMaterials() {
  const flat = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });
  return {
    truck: flat(0x4b5238),
    apc: flat(0x444d34),
    tank: flat(0x3d472f),
    tarp: flat(0x77735a),
    rubber: flat(0x1c1d1a),
    metal: flat(0x2a2d27),
    glass: flat(0x151c1f),
    wood: flat(0x4c3f2c),
  };
}

function add(group, geometry, material) {
  group.add(new THREE.Mesh(geometry, material));
}

/* An upright box between two alongs, two acrosses and two heights. */
function box(group, material, along, across, up) {
  const g = new THREE.BoxGeometry(across[1] - across[0], up[1] - up[0], along[1] - along[0]);
  g.translate(-(across[0] + across[1]) / 2, (up[0] + up[1]) / 2, -(along[0] + along[1]) / 2);
  add(group, g, material);
}

/* A side profile, [[along, up], ...], extruded across the vehicle: sloped
 * noses, cabs, track runs. */
function profile(group, material, points, across) {
  const shape = new THREE.Shape(points.map(([a, u]) => new THREE.Vector2(a, u)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: across[1] - across[0], bevelEnabled: false });
  /* Extruded along +z from 0; a quarter turn about y sends the profile's
   * along to -z and the extrusion to +x. */
  g.translate(0, 0, -across[1]);
  g.rotateY(Math.PI / 2);
  add(group, g, material);
}

/* A cross-section, [[across, up], ...], extruded along the vehicle. Only
 * for sections that are the same left and right. */
function section(group, material, points, along) {
  const shape = new THREE.Shape(points.map(([c, u]) => new THREE.Vector2(c, u)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: along[1] - along[0], bevelEnabled: false });
  g.translate(0, 0, -along[1]);
  add(group, g, material);
}

/* A cylinder lying across the vehicle: wheels, drums. */
function barrelAcross(group, material, radius, across, along, up, sides = 12) {
  const g = new THREE.CylinderGeometry(radius, radius, across[1] - across[0], sides);
  g.rotateZ(Math.PI / 2);
  g.translate(-(across[0] + across[1]) / 2, up, -along);
  add(group, g, material);
}

/* A cylinder lying along the vehicle: gun barrels, exhausts, tanks. */
function barrelAlong(group, material, radius, along, across, up, sides = 8) {
  const g = new THREE.CylinderGeometry(radius, radius, along[1] - along[0], sides);
  g.rotateX(Math.PI / 2);
  g.translate(-across, up, -(along[0] + along[1]) / 2);
  add(group, g, material);
}

/* A standing drum or cone, optionally stretched along the vehicle. */
function drum(group, material, top, bottom, up, along, across = 0, sides = 12, stretch = 1) {
  const g = new THREE.CylinderGeometry(top, bottom, up[1] - up[0], sides);
  g.scale(1, 1, stretch);
  g.translate(-across, (up[0] + up[1]) / 2, -along);
  add(group, g, material);
}

/* A wheel on each side at every `along`. */
function wheels(group, m, radius, alongs, inner, outer) {
  for (const a of alongs) {
    barrelAcross(group, m.rubber, radius, [inner, outer], a, radius, 14);
    barrelAcross(group, m.rubber, radius, [-outer, -inner], a, radius, 14);
    barrelAcross(group, m.metal, radius * 0.45, [outer - 0.02, outer + 0.02], a, radius, 8);
    barrelAcross(group, m.metal, radius * 0.45, [-outer - 0.02, -outer + 0.02], a, radius, 8);
  }
}

/* Cab-over 6x6 with a tarp over the bed. */
function truck(group, m, v) {
  const lay = VEHICLE_LAYOUT.truck;
  const nose = v.length / 2;
  const tail = -v.length / 2;
  const half = v.width / 2;
  const roof = v.clearance + v.height;
  const paint = m.truck;

  box(group, m.metal, [tail + 0.1, nose - 0.3], [-0.5, 0.5], [0.75, 1.0]);
  wheels(group, m, 0.55, [nose - 1.05, tail + 2.45, tail + 1.1], half - 0.42, half - 0.02);

  /* Cab: upright front, raked screen. */
  profile(group, paint, [[lay.cabRear, 1.0], [nose, 1.0], [nose, 2.0], [nose - 0.22, lay.cabTop], [lay.cabRear, lay.cabTop]], [-half + 0.05, half - 0.05]);
  profile(group, m.glass, [[nose + 0.02, 2.08], [nose - 0.17, lay.cabTop - 0.08], [nose - 0.22, lay.cabTop - 0.08], [nose - 0.03, 2.08]], [-half + 0.2, half - 0.2]);
  for (const s of [1, -1]) {
    const c = s * (half - 0.05);
    box(group, m.glass, [lay.cabRear + 0.75, nose - 0.4], [Math.min(c, c + s * 0.02), Math.max(c, c + s * 0.02)], [2.05, lay.cabTop - 0.15]);
  }
  box(group, m.metal, [nose - 0.2, nose], [-half, half], [0.6, 1.0]);
  box(group, m.metal, [nose, nose + 0.02], [-0.65, 0.65], [1.2, 1.85]);

  /* Bed: floor, drop sides, and the tarp over its hoops. */
  const bedFront = lay.cabRear - 0.2;
  box(group, m.metal, [tail, bedFront], [-half, half], [1.12, lay.bedFloor]);
  box(group, paint, [tail, bedFront], [-half, half], [lay.bedFloor, 1.9]);
  section(group, m.tarp, [[-half + 0.02, 1.9], [half - 0.02, 1.9], [half - 0.02, roof - 0.32], [half - 0.42, roof], [-half + 0.42, roof], [-half + 0.02, roof - 0.32]], [tail + 0.02, bedFront - 0.02]);

  barrelAlong(group, m.metal, 0.3, [-0.5, 0.9], half - 0.32, 0.92, 10);
  box(group, m.metal, [-0.4, 0.8], [-half + 0.05, -half + 0.6], [0.65, 1.1]);
}

/* Eight wheels, a boat-shaped hull, a small turret behind the driver. */
function apc(group, m, v) {
  const lay = VEHICLE_LAYOUT.apc;
  const nose = v.length / 2;
  const tail = -v.length / 2;
  const half = v.width / 2;
  const roof = v.clearance + v.height;
  const paint = m.apc;

  wheels(group, m, 0.57, [2.55, 1.15, -0.75, -2.15], half - 0.42, half - 0.02);

  /* Belly between the wheels, the wide belt over them, the narrower top. */
  profile(group, paint, [[tail + 0.2, v.clearance], [nose - 0.9, v.clearance], [nose - 0.2, lay.wheelTop], [tail, lay.wheelTop]], [-half + 0.5, half - 0.5]);
  profile(group, paint, [[tail, lay.wheelTop], [nose - 0.2, lay.wheelTop], [nose, 1.38], [nose - 0.08, 1.55], [tail, 1.55]], [-half, half]);
  profile(group, paint, [[tail, 1.55], [nose - 0.08, 1.55], [nose - 1.25, lay.deck], [tail + 0.5, lay.deck]], [-half + 0.28, half - 0.28]);

  /* Turret and its gun. */
  drum(group, paint, lay.turretRadius * 0.68, lay.turretRadius, [lay.deck, roof], lay.turretAlong, 0, 10);
  barrelAlong(group, m.metal, 0.06, [lay.turretAlong + 0.5, lay.turretAlong + 2.1], 0.12, lay.deck + 0.27, 6);

  /* Driver's and commander's screens, roof hatches, exhausts on the tail. */
  profile(group, m.glass, [[nose - 0.33, 1.68], [nose - 0.95, 1.93], [nose - 0.98, 1.9], [nose - 0.36, 1.65]], [0.2, 0.95]);
  profile(group, m.glass, [[nose - 0.33, 1.68], [nose - 0.95, 1.93], [nose - 0.98, 1.9], [nose - 0.36, 1.65]], [-0.95, -0.2]);
  for (const a of [-0.2, -1.2]) {
    box(group, m.metal, [a - 0.35, a + 0.35], [0.25, 0.9], [lay.deck, lay.deck + 0.04]);
    box(group, m.metal, [a - 0.35, a + 0.35], [-0.9, -0.25], [lay.deck, lay.deck + 0.04]);
  }
  box(group, m.metal, [tail + 0.6, lay.engineFront - 0.1], [-0.8, 0.8], [lay.deck, lay.deck + 0.05]);
  barrelAlong(group, m.metal, 0.14, [tail + 0.3, tail + 1.6], half - 0.14, 1.72, 8);
  barrelAlong(group, m.metal, 0.14, [tail + 0.3, tail + 1.6], -(half - 0.14), 1.72, 8);
}

/* Low hull on tracks, a round turret amidships, a long gun. */
function tank(group, m, v) {
  const lay = VEHICLE_LAYOUT.tank;
  const nose = v.length / 2;
  const tail = -v.length / 2;
  const half = v.width / 2;
  const roof = v.clearance + v.height;
  const paint = m.tank;
  const turretTop = roof - 0.2;

  /* Track runs, road wheels showing under the skirts. */
  const run = [[tail, 0.75], [tail + 0.45, 0.02], [nose - 0.55, 0.02], [nose, 0.75], [nose - 0.15, 1.0], [tail + 0.15, 1.0]];
  profile(group, m.rubber, run, [half - 0.6, half - 0.02]);
  profile(group, m.rubber, run, [-half + 0.02, -half + 0.6]);
  for (let a = tail + 0.9; a < nose - 0.7; a += 1.0) {
    barrelAcross(group, m.metal, 0.34, [half - 0.06, half], a, 0.38, 10);
    barrelAcross(group, m.metal, 0.34, [-half, -half + 0.06], a, 0.38, 10);
  }
  for (const s of [1, -1]) {
    const edge = [Math.min(s * (half - 0.65), s * half), Math.max(s * (half - 0.65), s * half)];
    box(group, paint, [tail, nose - 0.15], edge, [1.0, 1.1]);
    const skirt = [Math.min(s * (half - 0.03), s * half), Math.max(s * (half - 0.03), s * half)];
    box(group, paint, [tail + 0.3, nose - 0.5], skirt, [0.62, 1.05]);
  }

  /* Hull with a sloped glacis; grilles and fuel drums on the engine deck. */
  profile(group, paint, [[tail, v.clearance], [nose - 0.55, v.clearance], [nose, 0.95], [nose - 1.15, lay.deck], [tail, lay.deck]], [-half + 0.6, half - 0.6]);
  box(group, m.metal, [tail + 0.75, lay.engineFront - 0.1], [-1.0, 1.0], [lay.deck, lay.deck + 0.06]);
  barrelAcross(group, paint, 0.28, [0.08, 1.05], tail + 0.3, lay.deck + 0.28, 10);
  barrelAcross(group, paint, 0.28, [-1.05, -0.08], tail + 0.3, lay.deck + 0.28, 10);
  barrelAcross(group, m.wood, 0.11, [-1.2, 1.2], tail + 0.1, 1.12, 6);

  /* Turret: a squashed dome, stowage behind, cupola and machine gun. */
  drum(group, paint, lay.turretHalfWidth * 0.74, lay.turretHalfWidth, [lay.deck, turretTop], lay.turretAlong, 0, 14, lay.turretHalfLength / lay.turretHalfWidth);
  box(group, paint, [lay.turretAlong - lay.turretHalfLength - 0.1, lay.turretAlong - lay.turretHalfLength + 0.35], [-0.8, 0.8], [lay.deck + 0.12, turretTop - 0.1]);
  drum(group, paint, 0.3, 0.33, [turretTop, roof], lay.turretAlong - 0.2, -0.55, 8);
  barrelAlong(group, m.metal, 0.04, [lay.turretAlong - 0.2, lay.turretAlong + 0.9], -0.55, roof + 0.08, 5);

  /* Gun: mantlet, barrel, fume extractor. Reaches past the box. */
  const gunUp = lay.deck + 0.4;
  const gunRoot = lay.turretAlong + lay.turretHalfLength - 0.25;
  box(group, paint, [gunRoot, gunRoot + 0.4], [-0.32, 0.32], [gunUp - 0.22, gunUp + 0.22]);
  barrelAlong(group, paint, 0.085, [gunRoot + 0.3, gunRoot + 4.7], 0, gunUp, 8);
  barrelAlong(group, paint, 0.13, [gunRoot + 2.4, gunRoot + 3.1], 0, gunUp, 8);
}

const BUILDERS = { truck, apc, tank };

/*
 * buildVehicleModel(vehicle, materials) -> THREE.Group
 * vehicle: an entry of placeTargets' array. An unknown type is drawn as its
 * plain collision box.
 */
export function buildVehicleModel(vehicle, materials) {
  const group = new THREE.Group();
  const build = BUILDERS[vehicle.type];
  if (build) build(group, materials, vehicle);
  else box(group, materials.metal, [-vehicle.length / 2, vehicle.length / 2], [-vehicle.width / 2, vehicle.width / 2], [vehicle.clearance, vehicle.clearance + vehicle.height]);
  return group;
}
