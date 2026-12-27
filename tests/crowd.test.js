/*
 * crowd.test.js: eighteen men drawn for the price of a few: each of them
 * once, whole when near and coarse when not.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect, mock } from 'bun:test';
import * as vendored from '../vendor/three/three.module.min.js';
import { fixtureTerrain } from './fixtures/terrain.js';

mock.module('three', () => vendored);
const { createPeopleMeshes } = await import('../src/render/peoplemesh.js');
const { placeHunt } = await import('../src/targets/hunt.js');
const { createHuntScene } = await import('../src/render/huntscene.js');
const { createPeople } = await import('../src/targets/people.js');

const terrain = fixtureTerrain(1);
const triangles = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;

function scene(kind) {
  const hunt = placeHunt(terrain, 4, { kind });
  const people = createPeople(terrain, hunt, 4);
  const men = createPeopleMeshes(people.list, { terrain, vehicles: hunt.vehicles });
  return { hunt, people, men };
}

test('a full truck: everybody is drawn once, a few of them whole, and it stays cheap', () => {
  const { people, men } = scene('lorry');
  expect(men.crowd.length).toBeLessThan(70);
  const head = men.crowd.filter((m) => m.userData.heat === 1);
  const at = new vendored.Vector3();
  const seen = () => men.figures.filter((f) => f.visible).length + head.reduce((n, m) => n + (m.visible ? m.count : 0), 0);
  for (const [metres, whole] of [[400, 0], [8, 6], [60, 0]]) {
    men.update(people.list, metres, at.copy(men.figures[9].position).setY(men.figures[9].position.y + metres));
    /* The figures have been placed by then: once more, from there. */
    men.update(people.list, metres + 0.02, at.copy(men.figures[9].position).setY(men.figures[9].position.y + metres));
    expect(men.figures.filter((f) => f.visible).length).toBe(whole);
    expect(seen()).toBe(18);
  }
  const drawn = men.crowd.reduce((n, m) => n + (m.visible ? m.count * triangles(m.geometry) : 0), 0);
  expect(drawn).toBeGreaterThan(18 * 800);
  expect(drawn).toBeLessThan(18 * 6000);
  for (const m of men.crowd) for (const v of m.geometry.attributes.position.array) expect(Number.isFinite(v)).toBe(true);
  /* The two rows look at each other. */
  const away = new vendored.Vector3();
  const headings = men.figures.slice(2).map((f) => away.set(0, 0, -1).applyQuaternion(f.quaternion).clone());
  expect(headings[0].dot(headings[1])).toBeLessThan(-0.99);
});

test('its buffers go with the hunt', () => {
  const { men } = scene('lorry');
  let gone = 0;
  for (const mesh of men.crowd) {
    mesh.addEventListener('dispose', () => { gone += 1; });
    mesh.geometry.dispose();
  }
  expect(gone).toBe(men.crowd.length);
});

test('on the thermal picture the living stand out from the dead, each by his own warmth', () => {
  const { people, men } = scene('lorry');
  people.list.forEach((p, i) => { p.heat = i < 11 ? 0.12 : 1; });
  men.setThermal(true);
  men.update(people.list, 1, null);
  const head = men.crowd.find((m) => m.userData.heat === 1 && m.count === 18) ?? men.crowd.reduce((a, b) => (b.count > a.count ? b : a));
  const heats = Array.from({ length: head.count }, (_, i) => head.instanceColor.getX(i));
  expect(Math.min(...heats)).toBeCloseTo(0.12, 5);
  expect(Math.max(...heats)).toBeCloseTo(1, 5);
});

test('two men are drawn as they always were', () => {
  const { people, men } = scene('van');
  men.update(people.list, 1, null);
  expect(men.crowd).toEqual([]);
  expect(men.figures.every((f) => f.visible)).toBe(true);
});

test('fuel goes off once, also in what an earlier bird had only set on fire', () => {
  const hunt = placeHunt(terrain, 4, { kind: 'armour', level: { who: { vehicle: 'tank' } } });
  const people = createPeople(terrain, hunt, 4);
  const went = [];
  const hunted = createHuntScene({ terrain, hunt, people, thermal: { clear() {}, markHot() {} }, onFuel: (slot) => went.push(slot) });
  const poses = [{ on: true, x: 0, y: 0, z: 0, hx: 1, hy: 0, speed: 0 }];
  const camera = new vendored.PerspectiveCamera();
  let time = 0;
  const wait = (seconds) => {
    for (let t = 0; t < seconds; t += 0.05) hunted.update({ time: time += 0.05, dt: 0.05, camera, poses });
  };
  const bird = (verdict) => hunted.strike({ kind: 'vehicle', vehicle: 0, pos: { x: 0, y: 0, z: 2 } }, { casualties: [], verdict, wrecks: [{ slot: 0, verdict }], replay: null });
  wait(0.1);
  bird('disabled');
  wait(2);
  expect(went).toEqual([]);
  bird('destroyed');
  wait(0.3);
  expect(went).toEqual([]);
  wait(1);
  expect(went).toEqual([0]);
  bird('destroyed');
  wait(2);
  expect(went).toEqual([0]);
});

test('struck, the truck throws limbs, also off those who are only copies, and no copy keeps his', () => {
  const hunt = placeHunt(terrain, 4, { kind: 'lorry' });
  const people = createPeople(terrain, hunt, 4);
  const thermal = { clear() {}, markHot() {} };
  const scene = createHuntScene({ terrain, hunt, people, thermal });
  const camera = new vendored.PerspectiveCamera();
  const poses = hunt.vehicles.map(() => null);
  const now = (time) => ({ time, dt: 1 / 60, camera, poses });
  /* Everybody is far off: nobody is drawn whole. */
  camera.position.set(0, 400, 0);
  scene.update(now(0));
  const [men] = scene.groups.filter((g) => g.children.some((o) => o.userData.person !== undefined));
  const whole = men.children.filter((o) => o.userData.person !== undefined);
  expect(whole.some((o) => o.visible)).toBe(false);
  const copies = men.children.find((o) => o.children.length && o.children.every((m) => m.isInstancedMesh)).children;
  const drawn = () => copies.reduce((n, m) => n + m.count, 0);
  const before = drawn();
  const middle = people.list[8];
  const pos = { x: middle.x, y: middle.y, z: middle.z + 1 };
  const casualties = people.wreck(0, 'destroyed', pos);
  scene.strike({ kind: 'vehicle', vehicle: 0, pos }, { casualties, verdict: 'destroyed', replay: null });
  const torn = people.list.filter((p) => p.severed);
  expect(torn.length).toBeGreaterThan(4);
  const parts = scene.groups.flatMap((g) => g.children).filter((o) => o.isGroup && o.children[0]?.isMesh && o.children[0].userData.person !== undefined && !whole.includes(o));
  expect(new Set(parts.map((o) => o.children[0].userData.person)).size).toBe(torn.length);
  expect(parts.length).toBeLessThanOrEqual(40);
  /* Each from where he was, not from the middle of the map. */
  for (const part of parts) expect(part.position.length()).toBeGreaterThan(1);
  scene.update(now(1 / 60));
  /* What has bones off is drawn without them; a bare head is still a head. */
  const gone = parts.reduce((n, o) => n + o.children.filter((m) => m.name).length, 0);
  expect(gone).toBeGreaterThan(torn.length);
  expect(drawn()).toBe(before - gone);
  /* Those who wore the same hat keep it. */
  const hatless = parts.filter((o) => o.children.every((m) => !m.name)).length;
  const bare = copies.filter((m) => m.name === 'bare').reduce((n, m) => n + m.count, 0);
  expect(bare).toBe(hatless);
  expect(hatless).toBeGreaterThan(0);
  scene.setLimbs(false);
  scene.update(now(2 / 60));
  expect(drawn()).toBe(before);
});
