/*
 * videolook.js: how the rendered picture reaches the screen.
 *
 * INTERFACE (docs/interfaces.md, "Video look")
 *
 *   createVideoLook(renderer) -> {
 *     render(scene, camera, timeSeconds),   draw one frame. timeSeconds is
 *                                           unpaused game time, for noise
 *                                           and scan-line animation
 *     setStatic(amount),                    0 clean .. 1 full static; main
 *                                           sets 1 during 'impact'
 *     setSize(width, height),               canvas size in CSS pixels, on
 *                                           every resize and once at start
 *     setEnabled(on),                       false: plain render, no effect
 *   }
 *
 * renderer is the THREE.WebGLRenderer from src/render/scene.js, already
 * sized. Only the core `three` module is vendored: no examples/jsm
 * EffectComposer, so build the pass from a WebGLRenderTarget and one
 * full-screen ShaderMaterial.
 *
 * STUB: plain render. Static is shown by blanking to grey.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';

export function createVideoLook(renderer) {
  let staticAmount = 0;
  const grey = new THREE.Color(0x777777);
  const saved = new THREE.Color();
  return {
    render(scene, camera, timeSeconds) {
      if (staticAmount >= 1) {
        renderer.getClearColor(saved);
        renderer.setClearColor(grey);
        renderer.clear();
        renderer.setClearColor(saved);
        return;
      }
      renderer.render(scene, camera);
    },
    setStatic(amount) {
      staticAmount = amount;
    },
    setSize(width, height) {},
    setEnabled(on) {},
  };
}
