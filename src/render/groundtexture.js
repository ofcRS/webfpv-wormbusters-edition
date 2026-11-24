/*
 * groundtexture.js: the three textures the ground is drawn with, painted on
 * canvases from the map data. Nothing is downloaded.
 *
 *   paintGroundMap(terrain)   colour of the whole map at about 1 m a texel:
 *                             the field patchwork, tramlines, belts, yards,
 *                             roads, trench spoil and crater scars. What the
 *                             land looks like from 30 m up and above.
 *   paintGroundMask(terrain)  what kind of close-up detail each place gets
 *                             (data, not colour): R furrows running along
 *                             map x, G furrows along map y, B how rough.
 *   paintDetail(seed)         a small tiling noise the shader lays over the
 *                             ground close to the camera.
 *
 * All positions go through frame.js: the canvases are painted in Three.js
 * x and z, metres, with the map centre in the middle.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { simPosToThree } from './frame.js';
import { GROUND } from './palette.js';
import { createRng } from '../util/rng.js';
import { hash2 } from '../world/noise.js';

const MAP_PIXELS = 4096;
const MASK_PIXELS = 1024;
const DETAIL_PIXELS = 512;

const v = new THREE.Vector3();

/* A canvas whose drawing units are Three.js x and z metres. */
function mapCanvas(pixels, size) {
  const canvas = document.createElement('canvas');
  canvas.width = pixels;
  canvas.height = pixels;
  const ctx = canvas.getContext('2d');
  const scale = pixels / size;
  ctx.setTransform(scale, 0, 0, scale, pixels / 2, pixels / 2);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  return { canvas, ctx };
}

function tracePolygon(ctx, polygon) {
  ctx.beginPath();
  polygon.forEach((p, i) => {
    simPosToThree(p.x, p.y, 0, v);
    if (i === 0) ctx.moveTo(v.x, v.z);
    else ctx.lineTo(v.x, v.z);
  });
  ctx.closePath();
}

/* every: draw one point in so many; road points are under a metre apart. */
function traceLine(ctx, points, every = 1) {
  ctx.beginPath();
  for (let i = 0; i < points.length; i += every) {
    simPosToThree(points[i].x, points[i].y, 0, v);
    if (i === 0) ctx.moveTo(v.x, v.z);
    else ctx.lineTo(v.x, v.z);
  }
  const last = points[points.length - 1];
  simPosToThree(last.x, last.y, 0, v);
  ctx.lineTo(v.x, v.z);
}

function stroke(ctx, colour, width, alpha = 1) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.globalAlpha = alpha;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function bounds(polygon) {
  const b = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const p of polygon) {
    simPosToThree(p.x, p.y, 0, v);
    b.x0 = Math.min(b.x0, v.x); b.x1 = Math.max(b.x1, v.x);
    b.z0 = Math.min(b.z0, v.z); b.z1 = Math.max(b.z1, v.z);
  }
  return b;
}

/* Lighter (amount > 0) or darker: towards dry straw, or towards black. */
function shade(hex, amount) {
  const c = new THREE.Color(hex);
  const out = amount >= 0 ? c.lerp(new THREE.Color(0xc9b88f), amount) : c.lerp(new THREE.Color(0x000000), -amount);
  return `#${out.getHexString()}`;
}

/* A grey canvas of soft blotches, for breaking up flat colour. It tiles. */
function blotchCanvas(seed, pixels, lattice) {
  const canvas = document.createElement('canvas');
  canvas.width = pixels;
  canvas.height = pixels;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(pixels, pixels);
  for (let y = 0; y < pixels; y += 1) {
    for (let x = 0; x < pixels; x += 1) {
      const n = 0.65 * tileNoise(seed, x / lattice, y / lattice, pixels / lattice) + 0.35 * tileNoise(seed + 1, (x * 4) / lattice, (y * 4) / lattice, (pixels * 4) / lattice);
      const g = Math.round(255 * Math.min(1, Math.max(0, 0.5 + (n - 0.5) * 1.6)));
      const i = (y * pixels + x) * 4;
      image.data[i] = g; image.data[i + 1] = g; image.data[i + 2] = g; image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/* The marks machinery leaves in a field, clipped to its outline. */
function paintFieldLines(ctx, field, rng) {
  const b = bounds(field.polygon);
  /* dir 'x': rows run along map x, which is Three.js z: lines of constant x. */
  const alongZ = field.dir !== 'y';
  const lines = (spacing, width, colour, alpha) => {
    ctx.beginPath();
    const from = alongZ ? b.x0 : b.z0;
    const to = alongZ ? b.x1 : b.z1;
    for (let s = from + rng.range(0, spacing); s < to; s += spacing) {
      if (alongZ) { ctx.moveTo(s, b.z0); ctx.lineTo(s, b.z1); } else { ctx.moveTo(b.x0, s); ctx.lineTo(b.x1, s); }
    }
    stroke(ctx, colour, width, alpha);
  };
  ctx.save();
  tracePolygon(ctx, field.polygon);
  ctx.clip();
  ctx.lineCap = 'butt';
  if (field.kind === 'ploughed') {
    const pass = rng.range(9, 14);
    lines(pass, pass / 2, '#000000', 0.07);
    lines(pass * 3.7, 1.6, '#6b5d4c', 0.25);
  } else if (field.kind === 'stubble') {
    lines(rng.range(18, 24), 1.3, '#5f553c', 0.35);
    lines(rng.range(5, 7), 2.2, '#b5a77c', 0.12);
  } else if (field.kind === 'unharvested') {
    lines(rng.range(5, 7), 2.4, '#2e261c', 0.18);
    lines(rng.range(28, 40), 2, '#8a7b5c', 0.22);
  }
  /* Uneven growth, wet hollows, patches the drill missed. */
  const patches = field.kind === 'fallow' ? 40 : field.kind === 'unharvested' ? 22 : 10;
  for (let i = 0; i < patches; i += 1) {
    const x = rng.range(b.x0, b.x1);
    const z = rng.range(b.z0, b.z1);
    const r = rng.range(8, 45);
    const g = ctx.createRadialGradient(x, z, 0, x, z, r);
    const tint = rng.chance(0.5) ? '0,0,0' : '190,175,130';
    g.addColorStop(0, `rgba(${tint},${rng.range(0.06, 0.16).toFixed(3)})`);
    g.addColorStop(1, `rgba(${tint},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, z - r, 2 * r, 2 * r);
  }
  ctx.restore();
}

export function paintGroundMap(terrain) {
  const size = terrain.size;
  const half = size / 2;
  const rng = createRng(terrain.seed, 'ground-map');
  const { canvas, ctx } = mapCanvas(MAP_PIXELS, size);
  ctx.fillStyle = GROUND.fallow;
  ctx.fillRect(-half, -half, size, size);

  for (const field of terrain.fields) {
    const colour = shade(GROUND[field.kind] ?? GROUND.fallow, ((field.tone ?? 0.5) - 0.5) * 0.22);
    tracePolygon(ctx, field.polygon);
    ctx.fillStyle = colour;
    ctx.fill();
    /* Cover the hairline the antialiasing leaves between neighbours. */
    stroke(ctx, colour, 1.5);
    paintFieldLines(ctx, field, rng);
  }

  /* Broad stains across field boundaries, then a finer mottle. */
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.globalCompositeOperation = 'soft-light';
  ctx.globalAlpha = 0.42;
  ctx.drawImage(blotchCanvas(rng.next(), 256, 32), -half, -half, size, size);
  ctx.globalAlpha = 0.22;
  const fine = blotchCanvas(rng.next(), 512, 16);
  for (let i = 0; i < 4; i += 1) {
    for (let j = 0; j < 4; j += 1) ctx.drawImage(fine, -half + (i * size) / 4, -half + (j * size) / 4, size / 4, size / 4);
  }
  ctx.restore();

  for (const line of terrain.treeLines ?? []) {
    traceLine(ctx, line.points);
    stroke(ctx, GROUND.verge, line.width + 3, 0.45);
    stroke(ctx, GROUND.verge, line.width, 0.9);
  }

  for (const village of terrain.villages ?? []) {
    for (const yard of village.yards) {
      tracePolygon(ctx, yard);
      ctx.fillStyle = GROUND.yard;
      ctx.fill();
    }
  }
  /* Trodden ground round each building, a dug garden behind some. */
  for (const h of terrain.houses) {
    simPosToThree(h.x, h.y, 0, v);
    const w = h.sy + 7;
    const d = h.sx + 7;
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = GROUND.yardWorn;
    ctx.fillRect(v.x - w / 2, v.z - d / 2, w, d);
    if (!h.shed && (h.tone ?? 0) > 0.45) {
      ctx.fillStyle = GROUND.ploughed;
      const side = (h.tone ?? 0) > 0.72 ? 1 : -1;
      if (h.ridge === 'y') ctx.fillRect(v.x - w / 2, v.z + side * (d / 2 + 2) - (side < 0 ? 16 : 0), w, 16);
      else ctx.fillRect(v.x + side * (w / 2 + 2) - (side < 0 ? 16 : 0), v.z - d / 2, 16, d);
    }
    ctx.globalAlpha = 1;
  }

  for (const road of terrain.roads) {
    traceLine(ctx, road.points, 4);
    stroke(ctx, GROUND.roadVerge, road.width + 5, 0.55);
    stroke(ctx, GROUND.road, road.width + 0.5);
    stroke(ctx, GROUND.roadCrown, road.width * 0.28, 0.6);
  }

  for (const trench of terrain.trenches) {
    traceLine(ctx, trench.points);
    stroke(ctx, GROUND.spoil, trench.width + 5, 0.45);
    stroke(ctx, GROUND.spoil, trench.width + 2.5, 0.8);
    stroke(ctx, GROUND.trench, trench.width * 0.6);
  }

  for (const c of terrain.craters) {
    simPosToThree(c.x, c.y, 0, v);
    const reach = c.radius * 2.6;
    const g = ctx.createRadialGradient(v.x, v.z, 0, v.x, v.z, reach);
    g.addColorStop(0, GROUND.scorch);
    g.addColorStop(0.3, GROUND.scorch);
    g.addColorStop(0.42, GROUND.ejecta);
    g.addColorStop(0.62, 'rgba(90,77,63,0.55)');
    g.addColorStop(1, 'rgba(90,77,63,0)');
    ctx.fillStyle = g;
    ctx.fillRect(v.x - reach, v.z - reach, 2 * reach, 2 * reach);
  }

  /* The apron beyond the map samples the edge texels: keep them plain. */
  ctx.strokeStyle = GROUND.fallow;
  ctx.lineWidth = 24;
  ctx.lineJoin = 'miter';
  ctx.strokeRect(-half, -half, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
}

export function paintGroundMask(terrain) {
  const size = terrain.size;
  const half = size / 2;
  const { canvas, ctx } = mapCanvas(MASK_PIXELS, size);
  const rough = 'rgb(0,0,255)';
  ctx.fillStyle = rough;
  ctx.fillRect(-half, -half, size, size);
  const rows = { ploughed: [255, 210], stubble: [150, 170], unharvested: [210, 255] };
  for (const field of terrain.fields) {
    const [strength, grain] = rows[field.kind] ?? [0, 255];
    /* Rows along map x cross Three.js x: the shader's R stripes. */
    ctx.fillStyle = field.dir === 'y' ? `rgb(0,${strength},${grain})` : `rgb(${strength},0,${grain})`;
    tracePolygon(ctx, field.polygon);
    ctx.fill();
  }
  for (const line of terrain.treeLines ?? []) {
    traceLine(ctx, line.points);
    stroke(ctx, rough, line.width + 4);
  }
  for (const village of terrain.villages ?? []) {
    for (const yard of village.yards) {
      tracePolygon(ctx, yard);
      ctx.fillStyle = 'rgb(0,0,190)';
      ctx.fill();
    }
  }
  for (const road of terrain.roads) {
    traceLine(ctx, road.points, 4);
    stroke(ctx, 'rgb(0,0,150)', road.width + 9);
    stroke(ctx, 'rgb(0,0,95)', road.width + 3);
  }
  for (const trench of terrain.trenches) {
    traceLine(ctx, trench.points);
    stroke(ctx, 'rgb(0,0,170)', trench.width + 8);
  }
  for (const c of terrain.craters) {
    simPosToThree(c.x, c.y, 0, v);
    ctx.fillStyle = 'rgb(0,0,170)';
    ctx.beginPath();
    ctx.arc(v.x, v.z, c.radius * 2 + 2, 0, 2 * Math.PI);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

/* Value noise that repeats every `period` lattice cells. */
function tileNoise(seed, x, y, period) {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const tx = x - fx;
  const ty = y - fy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const at = (i, j) => hash2(seed, ((i % period) + period) % period, ((j % period) + period) % period) / 4294967296;
  const top = at(fx, fy) + (at(fx + 1, fy) - at(fx, fy)) * sx;
  const bottom = at(fx, fy + 1) + (at(fx + 1, fy + 1) - at(fx, fy + 1)) * sx;
  return top + (bottom - top) * sy;
}

export function paintDetail(seed) {
  const n = DETAIL_PIXELS;
  const rng = createRng(seed, 'ground-detail');
  const s1 = rng.next();
  const s2 = rng.next();
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      /* R: clods and tufts, a few centimetres to half a metre when the
       * tile is 7 m. G: patches, for the same tile laid much larger. */
      const speck = hash2(s1, x, y) / 4294967296;
      const fine = 0.3 * speck + 0.35 * tileNoise(s1, x / 4, y / 4, n / 4) + 0.35 * tileNoise(s1 + 7, x / 16, y / 16, n / 16);
      const patch = 0.5 * tileNoise(s2, x / 16, y / 16, n / 16) + 0.5 * tileNoise(s2 + 3, x / 64, y / 64, n / 64);
      const i = (y * n + x) * 4;
      data[i] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + (fine - 0.5) * 1.9)));
      data[i + 1] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + (patch - 0.5) * 2.1)));
      /* B: scattered clods and stones, a hand across. */
      const clod = tileNoise(s2 + 11, x / 8, y / 8, n / 8) * (0.7 + 0.3 * speck);
      data[i + 2] = Math.round(255 * Math.min(1, Math.max(0, (clod - 0.66) / 0.1)));
      data[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 16;
  texture.needsUpdate = true;
  return texture;
}
