/*
 * housemesh.js: the villages in two draw calls: every wall block as one
 * instanced box, every roof as one instanced prism.
 *
 * A house collides as an axis-aligned box up to house.height. It is drawn
 * as walls to house.wall with a pitched roof of house.roof on top, ridge
 * along its longer side; the box top lies half way up the roof. A burnt
 * house has no roof and dark walls.
 *
 *   buildHouseMeshes(houses) -> [THREE.InstancedMesh]
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { simPosToThree, simSizeToThree } from './frame.js';
import { HOUSE_WALLS, HOUSE_ROOFS, HOUSE_BURNT, SHED_WALLS } from './palette.js';

/* Walls go this far into the ground, so a house on a slope shows no gap. */
const FOOTING = 1.5;
/* The roof overhangs the walls by this much each side. */
const EAVES = 0.45;

/* Whitewash with three dark windows, repeated on every wall face. */
function wallTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 64, 64);
  /* The box is drawn from below the ground: the lower third is footing. */
  ctx.fillStyle = '#c9c4b8';
  ctx.fillRect(0, 36, 64, 28);
  ctx.fillStyle = '#2c2a28';
  for (const x of [9, 29, 49]) ctx.fillRect(x, 13, 7, 13);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/* A unit gable roof: 1 wide (x), 1 high, 1 long (z), ridge along z,
 * standing on y = 0. Separate vertices per face, so it shades flat. */
function roofGeometry() {
  const l = [-0.5, 0, 0.5];
  const r = [0.5, 0, 0.5];
  const t = [0, 1, 0.5];
  const lb = [-0.5, 0, -0.5];
  const rb = [0.5, 0, -0.5];
  const tb = [0, 1, -0.5];
  const faces = [
    l, r, t, rb, lb, tb,
    l, t, tb, l, tb, lb,
    r, rb, tb, r, tb, t,
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(faces.flat(), 3));
  geometry.computeVertexNormals();
  return geometry;
}

const pick = (list, tone) => list[Math.min(list.length - 1, Math.floor(tone * list.length))];

export function buildHouseMeshes(houses) {
  if (houses.length === 0) return [];
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const size = new THREE.Vector3();
  const upright = new THREE.Quaternion();
  const quarter = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const colour = new THREE.Color();

  const wallGeometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const walls = new THREE.InstancedMesh(wallGeometry, new THREE.MeshLambertMaterial({ map: wallTexture() }), houses.length);
  houses.forEach((h, i) => {
    const wall = h.wall ?? h.height;
    const tone = h.tone ?? 0.5;
    simPosToThree(h.x, h.y, h.z - FOOTING, position);
    simSizeToThree(h.sx, h.sy, wall + FOOTING, size);
    walls.setMatrixAt(i, matrix.compose(position, upright, size));
    colour.setHex(h.damaged ? HOUSE_BURNT : pick(h.shed ? SHED_WALLS : HOUSE_WALLS, tone));
    walls.setColorAt(i, colour);
  });
  walls.instanceMatrix.needsUpdate = true;
  walls.instanceColor.needsUpdate = true;
  walls.computeBoundingSphere();
  wallGeometry.addEventListener('dispose', () => walls.dispose());

  const roofed = houses.filter((h) => (h.roof ?? 0) > 0);
  if (roofed.length === 0) return [walls];
  const roofs = new THREE.InstancedMesh(roofGeometry(), new THREE.MeshLambertMaterial(), roofed.length);
  roofed.forEach((h, i) => {
    simPosToThree(h.x, h.y, h.z + h.wall, position);
    /* The unit roof's ridge runs along Three.js z, which is map x. */
    const alongX = h.ridge !== 'y';
    simSizeToThree(h.sx + 2 * EAVES, h.sy + 2 * EAVES, h.roof, size);
    if (!alongX) size.set(size.z, size.y, size.x);
    roofs.setMatrixAt(i, matrix.compose(position, alongX ? upright : quarter, size));
    /* A second draw from the tone, so wall and roof colours are not tied. */
    colour.setHex(pick(HOUSE_ROOFS, (h.tone * 7.3) % 1));
    roofs.setColorAt(i, colour);
  });
  roofs.instanceMatrix.needsUpdate = true;
  roofs.instanceColor.needsUpdate = true;
  roofs.computeBoundingSphere();
  roofs.geometry.addEventListener('dispose', () => roofs.dispose());
  return [walls, roofs];
}
