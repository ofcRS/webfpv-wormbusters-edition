/*
 * videoshader.js: the one full-screen pass that turns the rendered scene
 * into an analog FPV picture, and the constants that tune it.
 *
 * Order inside the pass, following the real signal chain:
 *   lens      barrel distortion and vignette (happens before the sensor)
 *   camera    small dynamic range: crushed blacks, clipped highlights
 *   link      soft horizontal detail, smeared colour, noise, line jitter,
 *             tearing, a rolling interference bar; all grow with uStatic
 *   display   scan lines
 * Scan lines, noise and tearing are laid out in screen lines, not in the
 * bent picture, because the screen is flat.
 *
 * The scene arrives in linear light (a half-float target); the pass works
 * on display values and writes them straight to the canvas.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { BARREL } from './lens.js';

/* ---- The look. Change these, reload, look. ---- */
export const LOOK = Object.freeze({
  /* Picture lines. PAL has 576 visible; the scene is rendered this tall. */
  lines: 576,
  /* Horizontal softness of brightness, in rendered pixels. */
  lumaSoft: 1.1,
  /* How far colour smears sideways, in rendered pixels, and its lag. */
  chromaBleed: 3.5,
  chromaShift: 1.5,
  /* 1 keeps the scene's colour, 0 is black and white. */
  saturation: 0.8,
  /* Levels: scene values at or below `black` and at or above `white` clip. */
  black: 0.045,
  white: 0.86,
  /* 0..1, how much S-curve contrast the cheap camera adds. */
  contrast: 0.35,
  /* Colour cast of the camera and link, as RGB gains. */
  tint: [0.99, 1.0, 0.975],
  /* Grain: brightness and colour noise at full signal. */
  noise: 0.055,
  chromaNoise: 0.025,
  /* Noise grain width in rendered pixels: analog noise is wider than tall. */
  noiseWidth: 1.6,
  /* Darkening between lines, 0..1; faded out when lines are too thin to
   * show without moire. */
  scanlines: 0.14,
  /* Random sideways wobble of each line, as a fraction of picture width. */
  jitter: 0.0004,
  /* Tearing: chance per tick of a band of lines being pulled sideways,
   * ticks per second, the pull as a fraction of width, the band height. */
  tearChance: 0.06,
  tearRate: 6.0,
  tearShift: 0.012,
  tearHeight: 0.035,
  /* Rolling interference bar: brightness, height, screens per second. */
  bar: 0.022,
  barHeight: 0.16,
  barSpeed: 0.11,
  /* Darkening at the corners, 0..1. */
  vignette: 0.42,
  /* At setStatic(1) this much of the picture is snow; the rest is the
   * ghost of the last frame. */
  snow: 0.86,
});

const f = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));

export const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D tScene;
uniform vec2 uSource;      /* rendered scene size, pixels */
uniform float uAspect;     /* picture width / height */
uniform float uTime;       /* seconds */
uniform float uFrame;      /* frame counter, for noise that never repeats */
uniform float uStatic;     /* 0 clean signal .. 1 none */
uniform float uScan;       /* scan line depth after the moire guard */

varying vec2 vUv;

const float BARREL = ${f(BARREL)};
const float LUMA_SOFT = ${f(LOOK.lumaSoft)};
const float CHROMA_BLEED = ${f(LOOK.chromaBleed)};
const float CHROMA_SHIFT = ${f(LOOK.chromaShift)};
const float SATURATION = ${f(LOOK.saturation)};
const float BLACK = ${f(LOOK.black)};
const float WHITE = ${f(LOOK.white)};
const float CONTRAST = ${f(LOOK.contrast)};
const vec3 TINT = vec3(${LOOK.tint.map(f).join(', ')});
const float NOISE = ${f(LOOK.noise)};
const float CHROMA_NOISE = ${f(LOOK.chromaNoise)};
const float NOISE_WIDTH = ${f(LOOK.noiseWidth)};
const float JITTER = ${f(LOOK.jitter)};
const float TEAR_CHANCE = ${f(LOOK.tearChance)};
const float TEAR_RATE = ${f(LOOK.tearRate)};
const float TEAR_SHIFT = ${f(LOOK.tearShift)};
const float TEAR_HEIGHT = ${f(LOOK.tearHeight)};
const float BAR = ${f(LOOK.bar)};
const float BAR_HEIGHT = ${f(LOOK.barHeight)};
const float BAR_SPEED = ${f(LOOK.barSpeed)};
const float VIGNETTE = ${f(LOOK.vignette)};
const float SNOW = ${f(LOOK.snow)};
const vec3 LUMA = vec3(0.299, 0.587, 0.114);

/* Integer hash (after PCG): 0..1, no visible pattern, same on every GPU. */
float hash(float x, float y, float z) {
  uvec3 v = uvec3(uint(x), uint(y), uint(z));
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return float(v.x >> 8u) * (1.0 / 16777216.0);
}

/* Linear light to display values, with the camera's levels. */
vec3 tap(vec2 uv) {
  return pow(clamp(texture(tScene, uv).rgb, 0.0, 4.0), vec3(1.0 / 2.2));
}

void main() {
  float s = clamp(uStatic, 0.0, 1.0);
  vec2 screen = vUv;

  /* ---- link: sync. A weak signal first wobbles lines, then loses the
   * vertical hold and the picture rolls. ---- */
  float rolling = smoothstep(0.55, 1.0, s);
  float tick = floor(uTime * TEAR_RATE);
  screen.y = fract(screen.y + rolling * (uTime * 0.9 + hash(tick, 11.0, 2.0)));

  float line = floor(screen.y * uSource.y);
  float lineRand = hash(1.0, line, uFrame) - 0.5;
  float shift = lineRand * (JITTER + s * s * 0.03);

  /* Two tear bands at random heights; most ticks have none. */
  for (int i = 0; i < 2; i++) {
    float k = float(i) * 17.0;
    float on = step(hash(tick, 3.0 + k, 7.0), TEAR_CHANCE + s * 0.9);
    float at = hash(tick, 5.0 + k, 9.0);
    float d = (screen.y - at) / (TEAR_HEIGHT * (1.0 + 3.0 * s));
    float band = (d > 0.0 && d < 1.0) ? (1.0 - d) * (1.0 - d) : 0.0;
    float pull = (hash(tick, 8.0 + k, 4.0) - 0.5) * 2.0;
    shift += on * band * pull * TEAR_SHIFT * (1.0 + 10.0 * s);
  }
  screen.x += shift;

  /* ---- display: the picture is made of lines. Pull each pixel toward
   * the middle of its line so the lines show a little. ---- */
  float fy = screen.y * uSource.y;
  float inLine = fract(fy);
  float snap = inLine * inLine * (3.0 - 2.0 * inLine);
  screen.y = (floor(fy) + mix(inLine, snap, 0.6)) / uSource.y;

  /* ---- lens: barrel distortion, corners held (src/render/lens.js) ---- */
  vec2 p = (screen - 0.5) * 2.0;
  p.x *= uAspect;
  float r2 = dot(p, p);
  float c2 = 1.0 + uAspect * uAspect;
  vec2 q = p * (1.0 + BARREL * r2) / (1.0 + BARREL * c2);
  vec2 uv = vec2(q.x / uAspect, q.y) * 0.5 + 0.5;

  /* ---- link: bandwidth. Brightness keeps about a pixel of detail,
   * colour far less, and it arrives late (shifted right). ---- */
  vec2 px = vec2(1.0 / uSource.x, 0.0);
  vec3 c0 = tap(uv);
  vec3 l1 = tap(uv - px * LUMA_SOFT);
  vec3 r1 = tap(uv + px * LUMA_SOFT);
  vec3 l2 = tap(uv - px * LUMA_SOFT * 2.0);
  vec3 r2c = tap(uv + px * LUMA_SOFT * 2.0);
  vec3 sharp = (c0 * 6.0 + (l1 + r1) * 4.0 + l2 + r2c) / 16.0;
  vec2 cuv = uv - px * CHROMA_SHIFT;
  vec3 wide = (c0 * 2.0 + l2 + r2c
    + tap(cuv - px * CHROMA_BLEED) + tap(cuv + px * CHROMA_BLEED)
    + tap(cuv - px * CHROMA_BLEED * 2.0) + tap(cuv + px * CHROMA_BLEED * 2.0)) / 8.0;
  float y = dot(sharp, LUMA);
  vec3 chroma = wide - dot(wide, LUMA);
  /* Colour is the first thing a weak signal loses. */
  float sat = SATURATION * (1.0 - smoothstep(0.25, 0.85, s));
  vec3 col = vec3(y) + chroma * sat;

  /* ---- camera: levels and contrast ---- */
  col = clamp((col - BLACK) / (WHITE - BLACK), 0.0, 1.0);
  col = mix(col, col * col * (3.0 - 2.0 * col), CONTRAST);
  col *= TINT;

  /* ---- lens: vignette ---- */
  col *= 1.0 - VIGNETTE * pow(r2 / c2, 1.25);

  /* ---- link: noise. Grain is one line tall and a little wider. ---- */
  float nx = floor(vUv.x * uSource.x / NOISE_WIDTH);
  float n = hash(nx, line, uFrame) - 0.5;
  float n2 = hash(nx * 0.5, line + 4096.0, uFrame) - 0.5;
  float grain = NOISE + s * 0.35;
  col += n * grain;
  col += vec3(n2, -0.5 * n2, -n2) * (CHROMA_NOISE * (1.0 - s));

  /* Rolling interference bar: brighter, noisier, drifting down. */
  float barAt = fract(vUv.y + uTime * BAR_SPEED);
  float inBar = smoothstep(0.0, BAR_HEIGHT * 0.5, barAt) * (1.0 - smoothstep(BAR_HEIGHT * 0.5, BAR_HEIGHT, barAt));
  col += inBar * (BAR + s * 0.22) * (0.6 + n * 2.0);

  /* ---- no signal: snow over the ghost of the picture. Snow is streaky,
   * with dark hum bars rolling through it. ---- */
  float streak = hash(floor(vUv.x * uSource.x / 3.0), line, uFrame + 1.0);
  float fine = hash(floor(vUv.x * uSource.x), line + 8192.0, uFrame);
  float snow = mix(streak, fine, 0.45);
  snow = clamp((snow - 0.5) * 1.5 + 0.47, 0.0, 1.0);
  float hum = 0.82 + 0.18 * sin((vUv.y * 2.3 - uTime * 0.8) * 6.2832);
  col = mix(col, vec3(snow * hum), SNOW * pow(s, 2.2));

  /* ---- display: scan lines ---- */
  col *= 1.0 - uScan * (0.5 + 0.5 * cos(vUv.y * uSource.y * 6.2832));

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
