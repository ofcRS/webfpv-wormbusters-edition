/*
 * groundmaterial.js: the one material all ground is drawn with. A Lambert
 * material (so the scene's lights and fog apply as to everything else)
 * whose colour comes from the painted map, with detail added in the shader
 * for the last hundred metres: grain, and furrows in the worked fields.
 *
 * The detail is what gives a sense of speed at 2 m up, and it must not
 * shimmer at 2 km. The grain is a mipmapped texture, which fades to flat
 * grey by itself. The furrows are computed, so they are faded by hand as
 * soon as one furrow is narrower than about three pixels.
 *
 * The two extra textures are not `material.map`, which is all the scene
 * knows to dispose; they are disposed when the material is.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { paintGroundMap, paintGroundMask, paintDetail } from './groundtexture.js';

const VERTEX_HEAD = 'varying vec2 vGroundXZ;\n';
const VERTEX_BODY = '\nvGroundXZ = position.xz;\n';

const FRAGMENT_HEAD = `
uniform sampler2D uDetail;
uniform sampler2D uMask;
varying vec2 vGroundXZ;
/* A row pattern across coordinate c, gone before it can alias. */
float groundRows(float c, float period) {
  float pixels = fwidth(c) / period;
  return sin(c * 6.2831853 / period) * (1.0 - smoothstep(0.1, 0.34, pixels));
}
`;

const FRAGMENT_BODY = `
{
  vec3 mask = texture2D(uMask, vMapUv).rgb;
  float fine = texture2D(uDetail, vGroundXZ / 7.0).r - 0.5;
  float blotch = texture2D(uDetail, vGroundXZ / 61.0 + 0.31).g - 0.5;
  float clods = texture2D(uDetail, vGroundXZ / 7.0).b + 0.6 * texture2D(uDetail, vGroundXZ / 23.0 + 0.57).b;
  float rows = 0.17 * (mask.r * groundRows(vGroundXZ.x, 0.8) + mask.g * groundRows(vGroundXZ.y, 0.8));
  diffuseColor.rgb *= 1.0 + mask.b * (0.6 * fine + 0.3 * blotch - 0.3 * clods) + rows;
}
`;

export function createGroundMaterial(terrain) {
  const detail = paintDetail(terrain.seed);
  const mask = paintGroundMask(terrain);
  const material = new THREE.MeshLambertMaterial({ map: paintGroundMap(terrain) });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: detail };
    shader.uniforms.uMask = { value: mask };
    shader.vertexShader = VERTEX_HEAD + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX_BODY}`);
    shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>${FRAGMENT_BODY}`);
  };
  material.customProgramCacheKey = () => 'steppe-ground';
  material.addEventListener('dispose', () => {
    detail.dispose();
    mask.dispose();
  });
  return material;
}
