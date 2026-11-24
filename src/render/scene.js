/*
 * scene.js: the renderer, the scene and its sky and light. Holds the two
 * replaceable groups (terrain, vehicles) that a new mission swaps.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { CAMERA_FOV_DEG } from '../config/flight.js';

/* Overcast late-autumn sky; the fog takes the same colour so the horizon
 * melts into it. */
const SKY = 0x9ba3a6;
const FOG_NEAR = 300;
const FOG_FAR = 3500;

function dispose(group) {
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    }
  });
}

/*
 * createView(container) -> {
 *   renderer, scene, camera,
 *   setWorld(terrainGroup, vehicleGroup)   swap in a new mission's meshes
 *   resize()                               returns { width, height } in px
 * }
 */
export function createView(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, FOG_NEAR, FOG_FAR);
  scene.add(new THREE.HemisphereLight(0xdfe6ea, 0x4a4636, 1.6));
  const sun = new THREE.DirectionalLight(0xfff4e0, 1.2);
  sun.position.set(-300, 500, 200);
  scene.add(sun);

  /* Near plane under the parked camera height, far past the map diagonal. */
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, 1, 0.03, 7000);
  scene.add(camera);

  let terrainGroup = null;
  let vehicleGroup = null;

  const view = {
    renderer, scene, camera,
    setWorld(nextTerrain, nextVehicles) {
      for (const old of [terrainGroup, vehicleGroup]) {
        if (old) {
          scene.remove(old);
          dispose(old);
        }
      }
      terrainGroup = nextTerrain;
      vehicleGroup = nextVehicles;
      scene.add(terrainGroup, vehicleGroup);
    },
    resize() {
      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      return { width, height };
    },
  };
  return view;
}
