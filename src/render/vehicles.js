/*
 * vehicles.js: draw the target vehicles where the physics says they are.
 *
 * INTERFACE (docs/interfaces.md, "Vehicle meshes")
 *
 *   createVehicleMeshes(vehicles) -> {
 *     group,           THREE.Group, added to the scene; disposed with the
 *                      mission
 *     update(poses),   called every frame with flight.vehiclePoses: slot i
 *                      is vehicles[i]; see readVehiclePoses in
 *                      src/sim/world.js for the fields (physics frame)
 *   }
 *
 * vehicles is placeTargets' array. A vehicle's body box is length along its
 * heading, width across, height tall, its underside `clearance` above the
 * pose point (the road under its centre). What is drawn must match that
 * box: it is the box the drone hits.
 *
 * STUB: one plain box per vehicle.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { simPosToThree, simHeadingToThree } from './frame.js';

export function createVehicleMeshes(vehicles) {
  const group = new THREE.Group();
  const material = new THREE.MeshLambertMaterial({ color: 0x3f4a35 });
  const meshes = vehicles.map((v) => {
    /* Built nose along -z, as frame.js's heading conversion expects. */
    const geometry = new THREE.BoxGeometry(v.width, v.height, v.length);
    geometry.translate(0, v.clearance + v.height / 2, 0);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  });
  return {
    group,
    update(poses) {
      for (let i = 0; i < meshes.length; i += 1) {
        const pose = poses[i];
        meshes[i].visible = pose.on;
        if (!pose.on) continue;
        simPosToThree(pose.x, pose.y, pose.z, meshes[i].position);
        simHeadingToThree(pose.hx, pose.hy, meshes[i].quaternion);
      }
    },
  };
}
