/*
 * models.test.js: the reader of our own GLB files, the files themselves,
 * and what is built from them. A small file is put together here by hand to
 * hold the reader to known numbers; then every file in assets/models must
 * read, fit its place and keep to its budget.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect, mock } from 'bun:test';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as vendored from '../vendor/three/three.module.min.js';
import { fixtureTerrain } from './fixtures/terrain.js';

mock.module('three', () => vendored);
const { MODEL_NAMES, FIRST_MODELS, parseGlb, loadModels, model, joinPieces } = await import('../src/render/models.js');
const { placeHunt } = await import('../src/targets/hunt.js');
const { buildSoldierParts } = await import('../src/render/soldierparts.js');
const { createWasherMesh } = await import('../src/render/washermesh.js');
const { createLitter, placeLitter } = await import('../src/render/littermesh.js');

const terrain = fixtureTerrain(1);
const FOLDER = join(import.meta.dir, '../assets/models');
const bytes = (name) => Bun.file(join(FOLDER, `${name}.glb`)).arrayBuffer();
const load = (names) => loadModels(names, { read: bytes });

/* One triangle in the xy plane, facing +z, in a file of the usual shape. */
function glb(nodes, { material = [0.25, 0.5, 0.75, 1] } = {}) {
  const points = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const bin = new Uint8Array(80);
  bin.set(new Uint8Array(points.buffer), 0);
  bin.set(new Uint8Array(new Uint16Array([0, 1, 2]).buffer), 72);
  const json = {
    asset: { version: '2.0' }, nodes,
    materials: [{ name: 'cloth', pbrMetallicRoughness: { baseColorFactor: material } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 36 }, { buffer: 0, byteOffset: 72, byteLength: 6 }],
    buffers: [{ byteLength: 80 }],
  };
  let text = JSON.stringify(json);
  while (text.length % 4) text += ' ';
  const out = new Uint8Array(12 + 8 + text.length + 8 + bin.length);
  const view = new DataView(out.buffer);
  [0x46546c67, 2, out.length, text.length, 0x4e4f534a].forEach((n, i) => view.setUint32(i * 4, n, true));
  out.set(new TextEncoder().encode(text), 20);
  view.setUint32(20 + text.length, bin.length, true);
  view.setUint32(24 + text.length, 0x004e4942, true);
  out.set(bin, 28 + text.length);
  return out.buffer;
}

const close = (a, b) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 5));

test('a node gives its place, its shape turned and scaled, and its colour', () => {
  const h = Math.SQRT1_2;
  const [one] = parseGlb(glb([{ name: 'turret', mesh: 0, translation: [1, 2, 3], rotation: [0, h, 0, h], scale: [2, 2, 2] }]));
  expect(one.name).toBe('turret');
  expect(one.parent).toBeNull();
  close(one.position, [1, 2, 3]);
  /* A quarter turn about y takes +x to -z and +z to +x. */
  close(one.positions, [0, 0, 0, 0, 0, -2, 0, 2, 0]);
  close(one.normals, [1, 0, 0, 1, 0, 0, 1, 0, 0]);
  close(one.colours.slice(0, 3), [0.25, 0.5, 0.75]);
  expect(one.materials).toEqual([{ name: 'cloth', start: 0, count: 3 }]);
});

test('a node on another one is placed in the model, and a mirrored one keeps its outside out', () => {
  const list = parseGlb(glb([
    { name: 'body', mesh: 0, translation: [0, 1, 0], children: [1] },
    { name: 'wheel_1', mesh: 0, translation: [5, 0, 0], scale: [-1, 1, 1] },
  ]));
  const wheel = list.find((n) => n.name === 'wheel_1');
  expect(wheel.parent).toBe('body');
  close(wheel.position, [5, 1, 0]);
  const [a, b, c] = [0, 3, 6].map((i) => new vendored.Vector3(...wheel.positions.slice(i, i + 3)));
  const face = b.sub(a).cross(c.sub(a));
  expect(face.z * wheel.normals[2]).toBeGreaterThan(0);
});

test('a file that is no use gives null, in silence', async () => {
  const said = [];
  const error = console.error;
  const warn = console.warn;
  console.error = console.warn = (...args) => said.push(args);
  const files = {
    'no-file': () => Promise.reject(new Error('404')),
    'no-model': async () => new TextEncoder().encode('<!doctype html><title>Not found</title>').buffer,
    'cut-short': async () => glb([{ name: 'a', mesh: 0 }]).slice(0, 300),
    empty: async () => new ArrayBuffer(0),
  };
  await loadModels(Object.keys(files), { read: (name) => files[name]() });
  console.error = error;
  console.warn = warn;
  for (const name of Object.keys(files)) expect(model(name)).toBeNull();
  expect(model('never-asked-for')).toBeNull();
  expect(said).toEqual([]);
});

test('pieces join in place, and one cloth can be painted by itself', async () => {
  await loadModels(['made-here'], { read: async () => glb([{ name: 'a', mesh: 0 }]) });
  const { geometry } = model('made-here').nodes.a;
  const seen = [];
  const joined = joinPieces([
    { geometry, at: [0, 0, 5] },
    { geometry, tint: (x, y, z, nx, ny, nz, out, material) => { seen.push(material); out.set(0x000000); } },
    { geometry, tint: 0xffffff, scale: [1, 1, -1] },
  ]);
  expect(joined.attributes.position.count).toBe(9);
  expect(joined.attributes.position.getZ(0)).toBe(5);
  close([...joined.attributes.color.array].slice(0, 3), [0.25, 0.5, 0.75]);
  close([...joined.attributes.color.array].slice(9), [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  expect(seen).toEqual(['cloth', 'cloth', 'cloth']);
  /* The one turned over still has its outside out. */
  expect(joined.attributes.position.getX(7) === 0 && joined.attributes.normal.getZ(6)).toBe(-1);
});

/* What each of the kit's files must hold: nodes, and triangles in all. */
const KIT = {
  washer: [['body', 'tarp', 'wreck', 'drum'], 15000],
  helmet: [['helmet'], 3000], hat: [['hat'], 3000], vest: [['vest'], 3000], rucksack: [['rucksack'], 3000], ak12: [['ak12'], 3000],
  litter: [['crate', 'jerrycan', 'stove', 'mat', 'cartons', 'bottles'], 6500],
};

test('every file is listed, reads, and keeps to its budget', async () => {
  expect(readdirSync(FOLDER).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4)).sort()).toEqual([...MODEL_NAMES].sort());
  await load();
  for (const name of MODEL_NAMES) {
    expect(statSync(join(FOLDER, `${name}.glb`)).size).toBeLessThan(1.5e6);
    const got = model(name);
    if (!got) throw new Error(`${name} does not read`);
    let triangles = 0;
    for (const { geometry } of Object.values(got.nodes)) {
      triangles += geometry.attributes.position.count / 3;
      for (const v of geometry.attributes.normal.array) if (!Number.isFinite(v)) throw new Error(`${name} has a bad normal`);
    }
    const [nodes, most] = KIT[name] ?? [[], 15000];
    for (const node of nodes) if (!got.nodes[node]) throw new Error(`${name} has no ${node}`);
    if (triangles > most) throw new Error(`${name} has ${triangles} triangles`);
  }
});

const boxOf = (geometry) => {
  geometry.computeBoundingBox();
  return geometry.boundingBox;
};

test('the rifle fits the hands and the muzzle flash', async () => {
  await load(['ak12']);
  const box = boxOf(model('ak12').nodes.ak12.geometry);
  expect(box.min.z).toBeCloseTo(-0.68, 1);
  expect(box.max.z).toBeGreaterThan(0.2);
  expect(box.max.z).toBeLessThan(0.32);
  expect(box.max.x - box.min.x).toBeLessThan(0.12);
});

test('nothing on his head hides his eyes', async () => {
  await load(['helmet', 'hat']);
  for (const headgear of ['helmet', 'hat']) {
    const { position } = model(headgear).nodes[headgear].geometry.attributes;
    for (let i = 0; i < position.count; i += 1) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      if (z < -0.06 && Math.abs(x) < 0.05 && y > 0.095 && y < 0.14) throw new Error(`${headgear}: ${x} ${y} ${z} is before his eyes`);
    }
  }
});

test('a man is the same bones with and without the models', async () => {
  await load();
  for (const kit of ['white', 'olive', 'mixed']) {
    for (const headgear of ['helmet', 'hat']) {
      const parts = buildSoldierParts({ kit, headgear, face: 0.3 });
      expect(Object.keys(parts).length).toBe(20);
      for (const g of Object.values(parts)) {
        expect(g.attributes.color.count).toBe(g.attributes.position.count);
        for (const v of g.attributes.color.array) if (!(v >= 0 && v <= 1.2)) throw new Error(`a colour of ${v}`);
      }
    }
  }
});

test('the washing machine is one mesh whole and two wrecked', async () => {
  await load(['washer']);
  const { group, wreck } = createWasherMesh({ type: 'washer', x: 10, y: 20, z: 3, heading: 1 });
  expect(group.position.toArray()).toEqual([-20, 3, -10]);
  expect(group.children.length).toBe(1);
  wreck();
  wreck();
  expect(group.children.length).toBe(2);
});

test('litter lies by the men, off their way, and always the same', async () => {
  await load(['litter']);
  let some = 0;
  for (let seed = 1; seed <= 25; seed += 1) {
    for (const kind of ['field', 'treeline', 'trench', 'van']) {
      const hunt = placeHunt(terrain, seed, { kind });
      const things = placeLitter(terrain, hunt, seed);
      expect(placeLitter(terrain, hunt, seed)).toEqual(things);
      if (hunt.kind === 'van') expect(things).toEqual([]);
      if (things.length) some += 1;
      for (const { x, y } of things) {
        const near = Math.min(...hunt.people.map((p) => Math.hypot(p.x - x, p.y - y)));
        expect(near).toBeGreaterThan(2);
        expect(near).toBeLessThan(7);
        for (const p of hunt.people) for (const q of [...p.path, ...p.trail]) expect(Math.hypot(q.x - x, q.y - y)).toBeGreaterThan(1.5);
      }
    }
  }
  expect(some).toBeGreaterThan(50);
  const hunt = placeHunt(terrain, 1, { kind: 'field' });
  expect(createLitter(terrain, hunt, 1).group.children.length).toBe(1);
  expect(createLitter(terrain, { people: [] }, 1).group.children.length).toBe(0);
});

test('the vehicles are the only thing the first order does not wait for', () => {
  expect(MODEL_NAMES.filter((name) => !FIRST_MODELS.includes(name))).toEqual(['t72b3', 'btr82a', 'uaz452', 'moto']);
});

test('the tank runs on its tracks: every link moves on to the next, backwards on the ground, and the wheels are apart', async () => {
  await load(['t72b3']);
  const { buildVehicleModel, createVehicleMaterial } = await import('../src/render/vehiclemodels.js');
  const { VEHICLE_TYPES } = await import('../src/targets/targets.js');
  const { material } = createVehicleMaterial();
  const tank = buildVehicleModel({ type: 'tank', ...VEHICLE_TYPES.tank }, material);
  /* Six road wheels, three rollers, the idler and the sprocket, each an axle. */
  expect(tank.userData.wheels.length).toBe(11);
  expect(tank.userData.track.pitch).toBeGreaterThan(0.15);
  expect(tank.userData.track.pitch).toBeLessThan(0.22);
  const links = tank.children.find((m) => m.geometry.attributes.aNext);
  const { position, aNext } = links.geometry.attributes;
  let ground = 0;
  for (let i = 0; i < position.count; i += 1) {
    const metres = Math.hypot(aNext.getX(i), aNext.getY(i), aNext.getZ(i));
    expect(metres).toBeLessThan(0.23);
    /* On the ground, away from the ends: straight back. */
    if (position.getY(i) < 0.02 && Math.abs(position.getZ(i)) < 1.6) {
      ground += 1;
      expect(aNext.getZ(i)).toBeGreaterThan(0.1);
    }
  }
  expect(ground).toBeGreaterThan(100);
});

test('the truck has three axles that turn, an open bed and nothing over the men in it', async () => {
  const { buildVehicleModel, createVehicleMaterial } = await import('../src/render/vehiclemodels.js');
  const { VEHICLE_TYPES } = await import('../src/targets/targets.js');
  const { VEHICLE_LAYOUT } = await import('../src/targets/layout.js');
  const v = { type: 'truck', ...VEHICLE_TYPES.truck };
  for (const wrecked of [false, true]) {
    const truck = buildVehicleModel(v, createVehicleMaterial().material, { wrecked });
    expect(truck.userData.wheels.length).toBe(3);
    const at = truck.children[0].geometry.attributes.position;
    let top = 0;
    for (let i = 0; i < at.count; i += 1) if (-at.getZ(i) < VEHICLE_LAYOUT.truck.cabRear - 0.8) top = Math.max(top, at.getY(i));
    expect(top).toBeLessThan(2.25);
  }
});
