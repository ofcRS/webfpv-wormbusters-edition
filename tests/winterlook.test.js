/*
 * winterlook.test.js: the parts of the winter picture that can be held to
 * numbers: bare trees fill the capsule they collide as, the thermal swap
 * gives every material back, the spotter looks down at the right place, and
 * the lens and sky keep their promises. Three.js is the vendored module.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect, mock } from 'bun:test';
import * as vendored from '../vendor/three/three.module.min.js';

mock.module('three', () => vendored);
const THREE = vendored;
const { growTree, envelope, TREE_RATIOS } = await import('../src/render/treeshape.js');
const { createThermal } = await import('../src/render/thermal.js');
const { poseSpotter, createSpotterAim } = await import('../src/render/spottercam.js');
const { threePosToSim, simPosToThree } = await import('../src/render/frame.js');
const { pickSky, SKIES } = await import('../src/render/sky.js');
const { createRng } = await import('../src/util/rng.js');

test('a bare tree stays inside its capsule and reaches its sides all round, low to high', () => {
  for (let kind = 0; kind < 3; kind += 1) {
    for (let seed = 1; seed <= 12; seed += 1) {
      const { ratio, pieces } = growTree(kind, createRng(seed, `tree-${kind}`));
      expect(ratio).toBe(TREE_RATIOS[kind]);
      /* Eight sectors by five bands: how far out the wood gets in each. */
      const reach = Array.from({ length: 5 }, () => new Array(8).fill(0));
      let top = 0;
      for (const { a, b } of pieces) {
        for (let i = 0; i <= 8; i += 1) {
          const p = [0, 1, 2].map((k) => a[k] + ((b[k] - a[k]) * i) / 8);
          const out = Math.hypot(p[0], p[2]);
          expect(p[1]).toBeGreaterThanOrEqual(0);
          expect(p[1]).toBeLessThanOrEqual(1);
          expect(out).toBeLessThanOrEqual(envelope(p[1], ratio) + 0.01);
          top = Math.max(top, p[1]);
          const band = Math.min(4, Math.floor(p[1] / 0.17));
          const sector = Math.floor(((Math.atan2(p[2], p[0]) / (2 * Math.PI) + 1) % 1) * 8);
          if (p[1] < 0.85) reach[band][sector] = Math.max(reach[band][sector], out / envelope(p[1], ratio));
        }
      }
      expect(top).toBeGreaterThan(0.9);
      const cells = reach.flat();
      const filled = cells.filter((r) => r > 0.7).length;
      expect(filled).toBeGreaterThanOrEqual(34);
      expect(Math.min(...cells)).toBeGreaterThan(0.2);
    }
  }
});

test('thermal: hot while a frame is drawn, everything given back after it', () => {
  const scene = new THREE.Scene();
  const cold = [];
  scene.userData.setThermalSky = (on) => cold.push(on);
  const own = new THREE.MeshLambertMaterial();
  const man = new THREE.Group();
  const coat = new THREE.Mesh(new THREE.BoxGeometry(), own);
  const rifle = new THREE.Mesh(new THREE.BoxGeometry(), own);
  rifle.userData.heat = 0;
  man.add(coat, rifle);
  scene.add(man);
  const thermal = createThermal(scene);
  let heat = 0.8;
  thermal.markHot(man, () => heat);
  const frame = (look = () => {}) => { scene.onBeforeRender(); look(); scene.onAfterRender(); };

  frame(() => expect(coat.material).toBe(own));
  thermal.setOn(true);
  expect(thermal.on).toBe(true);
  frame(() => {
    expect(coat.material).not.toBe(own);
    expect(coat.material.uniforms.uHeat.value).toBeCloseTo(0.8);
    expect(rifle.material.uniforms.uHeat.value).toBe(0);
  });
  expect(coat.material).toBe(own);
  /* Heat is read anew, and a part added later glows too. */
  heat = 0.15;
  const face = new THREE.Mesh(new THREE.BoxGeometry(), own);
  man.add(face);
  frame(() => {
    expect(face.material.uniforms.uHeat.value).toBeCloseTo(0.15);
  });
  expect(face.userData.coldMaterial).toBeUndefined();
  /* Out of the scene: the mark is gone, and coming back does not renew it. */
  scene.remove(man);
  frame();
  scene.add(man);
  frame(() => expect(coat.material).toBe(own));
  thermal.setOn(false);
  expect(cold).toEqual([true, false]);
});

test('the spotter keeps the hole and whoever is left in the picture', () => {
  const settle = (aim, list, paper = false) => {
    let at;
    for (let t = 0; t < 12; t += 0.05) at = aim.follow(list, 0.05, paper);
    return { ...at };
  };
  const man = (x, extra) => ({ x, y: 0, health: 'ok', captured: false, ...extra });
  const hole = { x: 0, y: 0, z: 5 };
  const aim = createSpotterAim();
  aim.begin(hole, true);
  /* Half way to a man near by, never further than the hole can stand. */
  expect(settle(aim, [man(10, { health: 'wounded' })]).x).toBeCloseTo(6, 1);
  expect(settle(aim, [man(40)]).x).toBeCloseTo(9, 1);
  /* The dead, the taken and the far away are not followed. */
  expect(settle(aim, [man(10, { health: 'dead' }), man(12, { captured: true }), man(90)]).x).toBeCloseTo(0, 1);
  expect(settle(aim, [], true).x).toBeCloseTo(-4, 1);
  /* A body beside the hole is looked at closely, with whoever is beside it. */
  const body = man(4, { health: 'dead' });
  expect(settle(aim, [body])).toMatchObject({ x: expect.closeTo(4, 1), view: expect.closeTo(13, 1) });
  const both = settle(aim, [body, man(10)]);
  expect(both.x).toBeCloseTo(7, 1);
  expect(both.view).toBeGreaterThan(16);
  /* One who has run is not followed until the slip for the next bird is out. */
  expect(settle(aim, [body, man(40)])).toMatchObject({ x: expect.closeTo(4, 1), view: expect.closeTo(13, 1) });
  expect(settle(aim, [body, man(40)], true)).toMatchObject({ x: expect.closeTo(5, 1), view: expect.closeTo(26, 1) });
  /* A bird that was shot down left no hole: him, then. */
  aim.begin(hole, false);
  expect(settle(aim, [man(24)]).x).toBeCloseTo(24, 1);
  expect(hole).toEqual({ x: 0, y: 0, z: 5 });
});

test('the spotter hangs high over the focus and looks nearly straight down', () => {
  const camera = new THREE.PerspectiveCamera(110, 4 / 3, 0.03, 7000);
  const focus = { x: 320, y: -75, z: 12 };
  let widest = 0;
  let last = Infinity;
  for (let t = 0; t <= 6; t += 0.25) {
    poseSpotter(camera, focus, t);
    camera.updateMatrixWorld();
    const at = threePosToSim(camera.position.x, camera.position.y, camera.position.z, {});
    expect(at.z - focus.z).toBeGreaterThan(40);
    expect(Math.hypot(at.x - focus.x, at.y - focus.y)).toBeLessThan(9);
    const down = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    expect(down.y).toBeLessThan(-0.95);
    const seen = simPosToThree(focus.x, focus.y, focus.z, new THREE.Vector3()).project(camera);
    expect(Math.hypot(seen.x, seen.y)).toBeLessThan(0.1);
    /* It hovers, so the picture breathes by a hair. */
    expect(camera.fov).toBeLessThanOrEqual(last + 0.05);
    last = camera.fov;
    widest = Math.max(widest, camera.fov);
  }
  expect(widest).toBeLessThan(60);
  /* 26 m of ground when it has closed in; over a body, what is asked for. */
  expect(camera.fov).toBeCloseTo(30.3, 0);
  poseSpotter(camera, { ...focus, view: 13 }, 6);
  expect(camera.fov).toBeLessThan(16);
  expect(camera.up.y).toBe(1);
});

test('the sky is one of the presets, always the same for a seed, and varies', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 40; seed += 1) {
    expect(pickSky(seed)).toBe(pickSky(seed));
    seen.add(pickSky(seed));
  }
  /* The night is for a sortie to ask for (tests/night.test.js). */
  expect(seen).toEqual(new Set([SKIES.white, SKIES.lead, SKIES.evening]));
});
