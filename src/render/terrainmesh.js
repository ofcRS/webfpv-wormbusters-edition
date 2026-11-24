/*
 * terrainmesh.js: the map as Three.js meshes.
 *
 * INTERFACE (docs/interfaces.md, "Terrain meshes")
 *
 *   buildTerrainMeshes(terrain) -> THREE.Group
 *
 * terrain is generateTerrain's data (src/world/terrain.js), in the physics
 * frame; convert every position through src/render/frame.js. The group is
 * added to the scene as is and disposed (geometries and materials) when a
 * new mission replaces it. Static: nothing calls into it per frame.
 * Sky colour, fog and lights belong to src/render/scene.js.
 *
 * STUB: a flat field chequered in 10 m squares with a bold line every
 * 100 m, so speed and height are readable. Houses and trees, if the data has any, are
 * drawn as plain boxes and cylinders.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { simPosToThree, simSizeToThree } from './frame.js';

/* One 100 m tile, repeated: 10 m chequers and a dark border line. */
function gridTexture(size) {
  const px = 512;
  const cell = px / 10;
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  for (let i = 0; i < 10; i += 1) {
    for (let j = 0; j < 10; j += 1) {
      ctx.fillStyle = (i + j) % 2 === 0 ? '#77734f' : '#676443';
      ctx.fillRect(i * cell, j * cell, cell + 1, cell + 1);
    }
  }
  ctx.fillStyle = '#34321f';
  ctx.fillRect(0, 0, px, 4);
  ctx.fillRect(0, 0, 4, px);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(size / 100, size / 100);
  texture.anisotropy = 8;
  return texture;
}

export function buildTerrainMeshes(terrain) {
  const group = new THREE.Group();
  const size = terrain.size;

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshLambertMaterial({ map: gridTexture(size) }),
  );
  ground.rotation.x = -Math.PI / 2;
  group.add(ground);

  const size3 = new THREE.Vector3();
  const houseMat = new THREE.MeshLambertMaterial({ color: 0x8a8378 });
  for (const h of terrain.houses) {
    simSizeToThree(h.sx, h.sy, h.height, size3);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size3.x, size3.y, size3.z), houseMat);
    simPosToThree(h.x, h.y, h.z + h.height / 2, mesh.position);
    group.add(mesh);
  }
  const treeMat = new THREE.MeshLambertMaterial({ color: 0x4d4a33 });
  for (const t of terrain.trees) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(t.radius, t.radius, t.height, 8), treeMat);
    simPosToThree(t.x, t.y, t.z + t.height / 2, mesh.position);
    group.add(mesh);
  }
  return group;
}
