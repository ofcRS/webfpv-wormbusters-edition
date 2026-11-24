/*
 * terrainmesh.js: the map as Three.js meshes. Puts the parts together; each
 * part is its own module.
 *
 * INTERFACE (docs/interfaces.md, "Terrain meshes")
 *
 *   buildTerrainMeshes(terrain) -> THREE.Group
 *
 * terrain is generateTerrain's data (src/world/terrain.js), in the physics
 * frame; every position is converted through src/render/frame.js. The group
 * is added to the scene as is and disposed (geometries, materials,
 * material.map) when a new mission replaces it; textures and instance
 * buffers the scene does not know about are released along with the
 * material or geometry that uses them. Static: nothing calls into it per
 * frame. Sky colour, fog and lights belong to src/render/scene.js.
 *
 * What is in the group:
 *   ground   26 meshes sharing one material (groundmesh.js,
 *            groundmaterial.js): the map in 5 x 5 chunks plus the apron
 *   roads    1 mesh, a ribbon with ruts laid on the ground (roadmesh.js)
 *   trees    up to 3 instanced meshes (treemesh.js)
 *   houses   2 instanced meshes, walls and roofs (housemesh.js)
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { buildGroundGeometries } from './groundmesh.js';
import { createGroundMaterial } from './groundmaterial.js';
import { buildRoadMesh } from './roadmesh.js';
import { buildTreeMeshes } from './treemesh.js';
import { buildHouseMeshes } from './housemesh.js';

export function buildTerrainMeshes(terrain) {
  const group = new THREE.Group();
  const ground = createGroundMaterial(terrain);
  for (const geometry of buildGroundGeometries(terrain)) group.add(new THREE.Mesh(geometry, ground));
  const roads = buildRoadMesh(terrain);
  if (roads) group.add(roads);
  group.add(...buildTreeMeshes(terrain.trees, terrain.seed), ...buildHouseMeshes(terrain.houses));
  return group;
}
