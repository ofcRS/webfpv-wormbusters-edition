/*
 * scene.js: the renderer, the scene and its sky and light. Holds the two
 * replaceable groups (terrain, vehicles) that a new mission swaps.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { CAMERA_FOV_DEG } from '../config/flight.js';

/*
 * SKY, HAZE AND LIGHT: a flat overcast day in late autumn.
 *
 * SKY is the colour of the haze and of the sky where it meets the ground,
 * so the land melts into it with no horizon edge. Overhead the cloud is a
 * little brighter (SKY_ZENITH); the gradient is subtle on purpose.
 *
 * The haze is exponential-squared fog: clear close by, thick far off, as
 * real haze is. Fraction of an object's own colour left at distance d:
 * exp(-(FOG_DENSITY * d)^2). FOG_NEAR and FOG_FAR are the distances where
 * 5 % and 99 % of it is gone, for anyone who needs the range as numbers:
 * about 280 m and 2700 m. A vehicle at 300 m is all but untouched; the far
 * side of the 4 km map is never seen.
 */
export const SKY = 0xc2c7c5;
export const SKY_ZENITH = 0xe0e3e1;
export const FOG_DENSITY = 0.0008;
export const FOG_NEAR = Math.sqrt(-Math.log(0.95)) / FOG_DENSITY;
export const FOG_FAR = Math.sqrt(-Math.log(0.01)) / FOG_DENSITY;

/*
 * Light under cloud comes from the whole sky: a strong sky-and-ground fill
 * and only a weak, slightly warm sun, enough for a roof or a hull to show
 * which side is which. No shadows are cast.
 */
const SKY_LIGHT = 0xe4e9ec;
const GROUND_BOUNCE = 0x6b6552;
const FILL_STRENGTH = 2.3;
const SUN_LIGHT = 0xfff1dc;
const SUN_STRENGTH = 0.55;

/* Sky dome radius, metres: inside the camera's 7000 m far plane. */
const DOME_RADIUS = 6000;

/*
 * The sky: a dome that travels with the camera, SKY from the horizon down
 * and brightening to SKY_ZENITH overhead. Plain vertex colours, so it needs
 * no shader of its own and takes whatever colour handling the renderer
 * uses. Fog does not touch it; it is the fog's backdrop.
 */
function buildSky() {
  const geometry = new THREE.SphereGeometry(DOME_RADIUS, 32, 24);
  const low = new THREE.Color(SKY);
  const high = new THREE.Color(SKY_ZENITH);
  const mixed = new THREE.Color();
  const pos = geometry.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    /* Most of the change happens low down, where the haze is deepest. */
    const up = Math.max(0, pos.getY(i) / DOME_RADIUS);
    mixed.copy(low).lerp(high, Math.pow(up, 0.6));
    colors[i * 3] = mixed.r;
    colors[i * 3 + 1] = mixed.g;
    colors[i * 3 + 2] = mixed.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const dome = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false,
  }));
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  /* Centred on the camera at draw time, so it can never be flown out of. */
  dome.matrixAutoUpdate = false;
  dome.matrixWorldAutoUpdate = false;
  dome.onBeforeRender = (renderer, scene, camera) => {
    dome.matrixWorld.makeTranslation(camera.matrixWorld.elements[12], camera.matrixWorld.elements[13], camera.matrixWorld.elements[14]);
  };
  return dome;
}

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
  scene.fog = new THREE.FogExp2(SKY, FOG_DENSITY);
  /* The dome is part of the scene's own furniture, not of the world groups
   * that setWorld swaps. */
  scene.add(buildSky());
  scene.add(new THREE.HemisphereLight(SKY_LIGHT, GROUND_BOUNCE, FILL_STRENGTH));
  /* Low in the south-west, as an autumn afternoon sun would be. */
  const sun = new THREE.DirectionalLight(SUN_LIGHT, SUN_STRENGTH);
  sun.position.set(-300, 260, 420);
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
