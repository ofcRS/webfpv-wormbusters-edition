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
 * box: it is the box the drone hits. The models are in vehiclemodels.js.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { simPosToThree, simHeadingToThree } from './frame.js';
import { buildVehicleModel, createVehicleMaterials } from './vehiclemodels.js';

export function createVehicleMeshes(vehicles) {
  const group = new THREE.Group();
  const materials = createVehicleMaterials();
  const models = vehicles.map((v) => {
    const model = buildVehicleModel(v, materials);
    model.visible = false;
    group.add(model);
    return model;
  });
  return {
    group,
    update(poses) {
      for (let i = 0; i < models.length; i += 1) {
        const pose = poses[i];
        models[i].visible = Boolean(pose && pose.on);
        if (!models[i].visible) continue;
        simPosToThree(pose.x, pose.y, pose.z, models[i].position);
        simHeadingToThree(pose.hx, pose.hy, models[i].quaternion);
      }
    },
  };
}
