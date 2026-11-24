/*
 * videolook.js: how the rendered picture reaches the screen: as analog FPV
 * video, or clean when the player turns the look off.
 *
 * INTERFACE (docs/interfaces.md, "Video look")
 *
 *   createVideoLook(renderer) -> {
 *     render(scene, camera, timeSeconds),   draw one frame. timeSeconds is
 *                                           unpaused game time, for noise
 *                                           and bars that move
 *     setStatic(amount),                    0 clean signal .. 1 none; main
 *                                           sets 1 during 'impact'
 *     setSize(width, height),               canvas size in CSS pixels, on
 *                                           every resize and once at start
 *     setEnabled(on),                       false: plain full-resolution
 *                                           render, no effect, no static
 *     setLetterbox(on),                     true: the analog picture is a
 *                                           centred 4:3 frame; default fills
 *     picture,                              { barrel, letterbox } as drawn
 *                                           now, for the OSD (setPicture)
 *   }
 *
 * HOW. Only the core `three` module is vendored, so there is no
 * EffectComposer. The scene is rendered into a small target, LOOK.lines
 * tall, and one full-screen triangle draws it to the canvas through the
 * shader in videoshader.js. One extra pass, and the scene itself costs less
 * than at full resolution.
 *
 * The camera's aspect is set here each frame to the shape of the picture
 * being drawn, since a 4:3 frame in a wide window is not the window's shape.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { BARREL, pictureRect } from './lens.js';
import { LOOK, VERTEX, FRAGMENT } from './videoshader.js';

/* Widest the scene is rendered, pixels, however wide the window. */
const MAX_SOURCE_WIDTH = 1280;
/* Scan lines need this many canvas pixels per line to show cleanly; below
 * the first they are off, at the second they are at full depth. */
const SCAN_PIXELS = [1.6, 2.4];

export function createVideoLook(renderer) {
  let enabled = true;
  let letterbox = false;
  let staticAmount = 0;
  let width = 1;
  let height = 1;
  let frame = 0;
  /* False until the target holds a picture of the current size. */
  let haveFrame = false;
  let rect = { x: 0, y: 0, width: 1, height: 1 };

  /* Half float keeps the dark end smooth in linear light; four samples
   * tame the stair-steps that so few lines would otherwise show. */
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    samples: 4,
  });

  const uniforms = {
    tScene: { value: target.texture },
    uSource: { value: new THREE.Vector2(1, 1) },
    uAspect: { value: 1 },
    uTime: { value: 0 },
    uFrame: { value: 0 },
    uStatic: { value: 0 },
    uScan: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  /* One triangle that covers the screen: no diagonal seam, no overdraw. */
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const triangle = new THREE.Mesh(geometry, material);
  triangle.frustumCulled = false;
  const passScene = new THREE.Scene();
  passScene.add(triangle);
  const passCamera = new THREE.Camera();

  function layout() {
    rect = pictureRect(width, height, enabled && letterbox);
    const pixels = rect.height * renderer.getPixelRatio();
    const aspect = rect.width / rect.height;
    const lines = Math.max(2, Math.round(Math.min(LOOK.lines, pixels)));
    const across = Math.max(2, Math.round(Math.min(lines * aspect, MAX_SOURCE_WIDTH)));
    if (target.width !== across || target.height !== lines) {
      target.setSize(across, lines);
      haveFrame = false;
    }
    uniforms.uSource.value.set(across, lines);
    uniforms.uAspect.value = aspect;
    const perLine = pixels / lines;
    uniforms.uScan.value = LOOK.scanlines * Math.min(1, Math.max(0, (perLine - SCAN_PIXELS[0]) / (SCAN_PIXELS[1] - SCAN_PIXELS[0])));
  }

  function aim(camera, aspect) {
    if (Math.abs(camera.aspect - aspect) > 1e-6) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
  }

  return {
    render(scene, camera, timeSeconds) {
      if (!enabled) {
        aim(camera, width / height);
        renderer.setRenderTarget(null);
        renderer.setViewport(0, 0, width, height);
        renderer.render(scene, camera);
        return;
      }
      /* With no signal the screen shows snow over the last picture that
       * arrived, so the scene is not drawn again. */
      if (staticAmount < 1 || !haveFrame) {
        aim(camera, rect.width / rect.height);
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        haveFrame = true;
      }
      frame = (frame + 1) % 65536;
      uniforms.uTime.value = timeSeconds;
      uniforms.uFrame.value = frame;
      uniforms.uStatic.value = staticAmount;
      renderer.setRenderTarget(null);
      /* The clear covers the whole canvas (black bars beside a 4:3
       * picture); the viewport, measured from the bottom, places the pass. */
      renderer.setViewport(rect.x, height - rect.y - rect.height, rect.width, rect.height);
      renderer.render(passScene, passCamera);
    },
    setStatic(amount) {
      staticAmount = Math.min(1, Math.max(0, Number(amount) || 0));
    },
    setSize(w, h) {
      width = Math.max(1, w);
      height = Math.max(1, h);
      layout();
    },
    setEnabled(on) {
      enabled = Boolean(on);
      layout();
    },
    setLetterbox(on) {
      letterbox = Boolean(on);
      layout();
    },
    get picture() {
      return { barrel: enabled ? BARREL : 0, letterbox: enabled && letterbox };
    },
  };
}
