/*
 * night.test.js: the night and the picture that sees in it: which sky a
 * sortie gets, how much light there is under it, and what videolook.js tells
 * its shader. What it looks like has to be looked at; the numbers here hold
 * the reason for having three pictures. Three.js is the vendored module, and
 * the renderer one that only remembers what it was asked to draw.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect, mock } from 'bun:test';
import * as vendored from '../vendor/three/three.module.min.js';

mock.module('three', () => vendored);
const THREE = vendored;
const { SKIES, pickSky, skyFor, lightLevel, dimUnlit } = await import('../src/render/sky.js');
const { LOOK, darkness, nightGain } = await import('../src/render/videoshader.js');
const { createVideoLook } = await import('../src/render/videolook.js');

/* White snow lying flat under a sky, in linear light. */
function snowUnder(sky) {
  const luma = (hex) => { const c = new THREE.Color(hex); return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b; };
  const up = new THREE.Vector3(...sky.sunAt).normalize().y;
  return (0.85 / Math.PI) * (luma(sky.light) * sky.fill + luma(sky.sun) * sky.sunStrength * up);
}
/* As the pass shows it before levels: the day camera, and night vision. */
const byDay = (light) => Math.min(light, 1.2) ** (1 / 2.2);
const byNight = (light, level) => { const v = light * nightGain(level); return (v / (1 + v)) ** (1 / 2.2); };

function fakeLook() {
  const drawn = [];
  let ratio = 2;
  const look = createVideoLook({
    getPixelRatio: () => ratio,
    setPixelRatio: (next) => { ratio = next; },
    setRenderTarget() {},
    setViewport() {},
    render: (scene) => drawn.push(scene),
  });
  look.setSize(1280, 720);
  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  return {
    look,
    /* Draw one frame; the uniforms of the pass, or null when there was none. */
    frame() {
      drawn.length = 0;
      look.render(world, camera, 1);
      const pass = drawn.find((scene) => scene !== world);
      if (!pass) return null;
      const u = pass.children[0].material.uniforms;
      return { thermal: u.uThermal.value, night: u.uNight.value, gain: u.uGain.value, dark: u.uDark.value, mips: u.tScene.value.generateMipmaps };
    },
  };
}

test('no map is a night by itself; a sortie that asks for a light gets it', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    expect(pickSky(seed)).not.toBe(SKIES.night);
    expect(skyFor(seed)).toBe(pickSky(seed));
    expect(skyFor(seed, null)).toBe(pickSky(seed));
    expect(skyFor(seed, 'toString')).toBe(pickSky(seed));
    expect(skyFor(seed, 'night')).toBe(SKIES.night);
  }
});

test('at night the day camera is nearly blind and night vision is not', () => {
  const { night, white, lead, evening } = SKIES;
  for (const day of [white, lead, evening]) {
    expect(day.level).toBe(1);
    expect(byDay(snowUnder(day))).toBeGreaterThan(0.6);
  }
  const snow = snowUnder(night);
  /* What is drawn without lights goes as dark as what is lit. */
  expect(snow / snowUnder(white)).toBeCloseTo(night.level, 2);
  /* Just clear of black, so that a trunk stands out against it. */
  expect(byDay(snow)).toBeGreaterThan(LOOK.black + 0.06);
  expect(byDay(snow)).toBeLessThan(0.22);
  expect(byDay(snow * 0.08)).toBeLessThan(LOOK.black + 0.02);
  /* Night vision: snow well up, a dark coat well below it, room at the top. */
  expect(byNight(snow, night.level)).toBeGreaterThan(0.6);
  expect(byNight(snow, night.level)).toBeLessThan(0.8);
  expect(byNight(snow, night.level) - byNight(snow * 0.08, night.level)).toBeGreaterThan(0.35);
});

test('by day night vision is washed out, but not useless', () => {
  const snow = snowUnder(SKIES.white);
  expect(byNight(snow, 1)).toBeGreaterThan(0.9);
  const coat = byNight(snow * 0.08, 1);
  expect(coat).toBeGreaterThan(0.5);
  expect(byNight(snow, 1) - coat).toBeGreaterThan(0.2);
  expect(byNight(snow, 1) - coat).toBeLessThan(byDay(snow) - byDay(snow * 0.08));
});

test('the darker it is, the more gain and noise, and never without end', () => {
  expect(darkness(1)).toBe(0);
  expect(darkness(SKIES.night.level)).toBeCloseTo(1);
  expect(darkness(0.0001)).toBe(1);
  expect(nightGain(1)).toBe(LOOK.nightGain);
  expect(nightGain(SKIES.night.level)).toBeGreaterThan(3 * LOOK.nightGain);
  expect(nightGain(SKIES.night.level) * SKIES.night.level).toBeLessThan(LOOK.nightGain);
});

test('one picture at a time, and setThermal still does what it did', () => {
  const { look, frame } = fakeLook();
  expect(frame()).toMatchObject({ thermal: 0, night: 0, mips: false });
  look.setPicture('night');
  expect(frame()).toMatchObject({ thermal: 0, night: 1, mips: true });
  look.setPicture('thermal');
  expect(frame()).toMatchObject({ thermal: 1, night: 0, mips: false });
  look.setThermal(false);
  expect(frame()).toMatchObject({ thermal: 0, night: 0 });
  look.setThermal(true);
  expect(frame()).toMatchObject({ thermal: 1, night: 0 });
  look.setPicture('night');
  /* Thermal is not on, so there is nothing to turn off. */
  look.setThermal(false);
  expect(frame()).toMatchObject({ thermal: 0, night: 1 });
  look.setPicture('infrared');
  expect(frame()).toMatchObject({ thermal: 0, night: 0 });
});

test('with the video look off, night vision is drawn through it all the same', () => {
  const { look, frame } = fakeLook();
  look.setEnabled(false);
  look.setLetterbox(true);
  expect(frame()).toBe(null);
  expect(look.picture).toEqual({ barrel: 0, letterbox: false });
  look.setPicture('night');
  expect(frame()).toMatchObject({ night: 1 });
  expect(look.picture.barrel).toBeGreaterThan(0);
  expect(look.picture.letterbox).toBe(true);
  look.setPicture('day');
  expect(frame()).toBe(null);
});

test('an unlit material goes dark with the light, and keeps what was done to it', () => {
  const make = (mark) => {
    const material = new THREE.MeshBasicMaterial();
    if (mark) material.onBeforeCompile = (shader) => { shader.fragmentShader += '/* mine */'; };
    return dimUnlit(material);
  };
  const shader = { uniforms: {}, fragmentShader: THREE.ShaderLib.basic.fragmentShader };
  const mine = make(true);
  mine.onBeforeCompile(shader);
  expect(shader.uniforms.uLight).toBe(lightLevel);
  expect(shader.fragmentShader.split('gl_FragColor.rgb *= uLight;').length).toBe(2);
  expect(shader.fragmentShader).toContain('/* mine */');
  expect(mine.customProgramCacheKey()).not.toBe(make(false).customProgramCacheKey());
});

test('the pass is told how dark it is', () => {
  const { frame } = fakeLook();
  try {
    expect(frame()).toMatchObject({ dark: 0, gain: LOOK.nightGain });
    lightLevel.value = SKIES.night.level;
    expect(frame().dark).toBeCloseTo(1);
    expect(frame().gain).toBeCloseTo(nightGain(SKIES.night.level));
  } finally {
    lightLevel.value = 1;
  }
});
