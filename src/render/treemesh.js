/*
 * treemesh.js: every tree on the map in three draw calls.
 *
 * A tree collides as an upright capsule from the ground to its top
 * (src/sim/upload.js), so it is drawn as what fills one: a crown about as
 * wide as the capsule that comes down nearly to the ground, on a short
 * trunk. Late autumn: no green, a few flat faces.
 * Three shapes (tall and narrow, broad, bush), each one instanced mesh; a
 * tree's tone picks its shade.
 *
 *   buildTreeMeshes(trees, seed) -> [THREE.InstancedMesh]
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { simPosToThree } from './frame.js';
import { TREE_TONES } from './palette.js';
import { createRng } from '../util/rng.js';

/* The drawn crown at its widest, over the capsule radius: the jittered
 * rings average a little under 1, so this puts the crown's bulk on the
 * capsule's surface. */
const CROWN_SCALE = 1.12;
/* Trees start this far under the ground, so none floats on a slope. */
const SUNK = 0.4;

/*
 * Each shape is a few lathed parts. A part: `sides` round, rings of
 * [height 0..1, radius 0..1] from the bottom up, an optional closing point
 * below (`foot`) and above (`tip`), a brightness range bottom to top, and
 * how far its rings may wander sideways (`lean`).
 */
const SHAPES = [
  [
    { sides: 3, rings: [[0, 0.1], [0.22, 0.08]], shade: [0.4, 0.45], lean: 0 },
    { sides: 6, foot: 0.09, rings: [[0.19, 0.6], [0.38, 0.92], [0.6, 1], [0.82, 0.66]], tip: 1, shade: [0.66, 1.06], lean: 0.08 },
  ],
  [
    { sides: 3, rings: [[0, 0.08], [0.3, 0.06]], shade: [0.4, 0.45], lean: 0 },
    { sides: 6, foot: 0.15, rings: [[0.27, 0.62], [0.45, 0.95], [0.66, 1], [0.85, 0.64]], tip: 1, shade: [0.66, 1.06], lean: 0.1 },
  ],
  [
    { sides: 6, rings: [[0, 0.8], [0.3, 1], [0.66, 0.78]], tip: 1, shade: [0.6, 1], lean: 0.08 },
  ],
];

function shapeGeometry(parts, rng) {
  const positions = [];
  const colours = [];
  const index = [];
  const point = (x, y, z, shade) => {
    positions.push(x, y, z);
    colours.push(shade, shade, shade);
    return positions.length / 3 - 1;
  };
  for (const part of parts) {
    const { sides, rings } = part;
    const lo = part.foot ?? rings[0][0];
    const hi = part.tip ?? rings[rings.length - 1][0];
    const shadeAt = (t) => part.shade[0] + ((part.shade[1] - part.shade[0]) * (t - lo)) / (hi - lo);
    const first = positions.length / 3;
    const facing = rng.range(0, 2 * Math.PI);
    rings.forEach(([t, radius], r) => {
      /* Each ring turned and pushed off centre a little, each corner in or
       * out, so no tree is a turned post; only a little, or the faces
       * between two rings fold into creases. */
      const turn = facing + rng.range(-0.25, 0.25);
      const ox = part.lean * rng.range(-1, 1);
      const oz = part.lean * rng.range(-1, 1);
      for (let s = 0; s < sides; s += 1) {
        const a = turn + (s / sides) * 2 * Math.PI;
        const rr = radius * (part.lean > 0 ? rng.range(0.84, 1.12) : 1);
        point(ox + Math.cos(a) * rr, t + (r === 0 || part.lean === 0 ? 0 : rng.range(-0.02, 0.02)), oz + Math.sin(a) * rr, shadeAt(t) * rng.range(0.92, 1.06));
      }
    });
    for (let r = 0; r < rings.length - 1; r += 1) {
      for (let s = 0; s < sides; s += 1) {
        const a = first + r * sides + s;
        const b = first + r * sides + ((s + 1) % sides);
        index.push(a, a + sides, b, b, a + sides, b + sides);
      }
    }
    if (part.tip !== undefined) {
      const top = first + (rings.length - 1) * sides;
      const tip = point(0, part.tip, 0, shadeAt(part.tip));
      for (let s = 0; s < sides; s += 1) index.push(top + s, tip, top + ((s + 1) % sides));
    }
    if (part.foot !== undefined) {
      const foot = point(0, part.foot, 0, shadeAt(part.foot));
      for (let s = 0; s < sides; s += 1) index.push(first + s, first + ((s + 1) % sides), foot);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(index);
  return geometry;
}

/* A shade from the palette, sliding between neighbours. */
const neighbour = new THREE.Color();
function toneColour(tone, out) {
  const at = Math.min(0.9999, Math.max(0, tone)) * (TREE_TONES.length - 1);
  const i = Math.floor(at);
  return out.setHex(TREE_TONES[i]).lerp(neighbour.setHex(TREE_TONES[i + 1]), at - i);
}

export function buildTreeMeshes(trees, seed) {
  const rng = createRng(seed, 'tree-shapes');
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const colour = new THREE.Color();
  const meshes = [];
  SHAPES.forEach((parts, kind) => {
    const mine = trees.filter((t) => (t.kind ?? 0) % SHAPES.length === kind);
    if (mine.length === 0) return;
    const geometry = shapeGeometry(parts, rng);
    const mesh = new THREE.InstancedMesh(geometry, material, mine.length);
    mine.forEach((t, i) => {
      const tone = t.tone ?? 0.5;
      simPosToThree(t.x, t.y, t.z - SUNK, position);
      scale.set(t.radius * CROWN_SCALE, t.height + SUNK, t.radius * CROWN_SCALE);
      /* The same shape turned a different way reads as a different tree. */
      turn.setFromAxisAngle(up, tone * 40);
      mesh.setMatrixAt(i, matrix.compose(position, turn, scale));
      mesh.setColorAt(i, toneColour(tone, colour));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    /* The scene disposes geometries and materials; the instance buffers go
     * with the geometry. */
    geometry.addEventListener('dispose', () => mesh.dispose());
    meshes.push(mesh);
  });
  return meshes;
}
