/*
 * limbs.test.js: what a hit takes off a man. Who loses what is decided with
 * the hunt, from the seed (src/targets/limbs.js, people.js); how it flies and
 * where it comes to lie is the picture's (src/render/limbs.js). The drawn man
 * is built from the code's own shapes.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect, mock } from 'bun:test';
import * as vendored from '../vendor/three/three.module.min.js';
import { flatTerrain } from './helpers.js';
import { fixtureTerrain } from './fixtures/terrain.js';
import { createRng } from '../src/util/rng.js';
import { placeHunt } from '../src/targets/hunt.js';
import { createPeople } from '../src/targets/people.js';
import { setPose } from '../src/targets/body.js';
import { LIMB_REACH, ABOARD_REACH, severLimbs } from '../src/targets/limbs.js';

mock.module('three', () => vendored);
const { createSoldier } = await import('../src/render/soldiermodel.js');
const { createLimbs, MOST_PARTS } = await import('../src/render/limbs.js');
const { createHuntScene } = await import('../src/render/huntscene.js');

const LIMB = /^(arm|fore|leg|shin)[LR]$/;
const LOOSE = /^(helmet|boot[LR])$/;
const man = (id = 0) => ({
  id, x: 0, y: id * 0.01, heading: 0, path: [], trail: [{ x: -90, y: 0 }, { x: 0, y: 0 }], vehicle: null, seat: null,
  armed: false, nerve: 0.5, cloak: false, kit: 'white',
});
const crowd = (seed, n = 1) => createPeople(flatTerrain(), { kind: 'field', vehicles: [], people: Array.from({ length: n }, (_, i) => man(i)) }, seed);

test('one to three limbs and something loose, never the same limb twice, never a head', () => {
  const seen = new Set();
  const counts = { direct: [0, 0, 0, 0], blast: [0, 0, 0, 0] };
  for (const how of ['direct', 'blast']) {
    for (let seed = 1; seed <= 400; seed += 1) {
      const off = severLimbs({ rng: createRng(seed, how), how, distance: how === 'direct' ? 0 : 0.8, left: seed % 2 === 0, low: seed % 3 === 0 });
      const limbs = off.filter((name) => LIMB.test(name));
      const loose = off.filter((name) => LOOSE.test(name));
      expect(limbs.length + loose.length).toBe(off.length);
      expect(loose.length).toBe(1);
      expect(limbs.length).toBeGreaterThanOrEqual(1);
      expect(limbs.length).toBeLessThanOrEqual(3);
      /* An arm takes its forearm along, a leg its shin. */
      const places = limbs.map((name) => `${/arm|fore/.test(name) ? 'arm' : 'leg'}${name.at(-1)}`);
      expect(new Set(places).size).toBe(limbs.length);
      /* A boot is the boot of a leg that has gone. */
      if (loose[0].startsWith('boot')) expect(places).toContain(`leg${loose[0].at(-1)}`);
      /* The charge takes what was next to it. */
      expect(places[0]).toBe(`${seed % 3 === 0 ? 'leg' : 'arm'}${seed % 2 === 0 ? 'L' : 'R'}`);
      counts[how][limbs.length] += 1;
      for (const name of off) seen.add(name.replace(/[LR]$/, ''));
    }
  }
  expect([...seen].sort()).toEqual(['arm', 'boot', 'fore', 'helmet', 'leg', 'shin']);
  expect(counts.direct[3]).toBeGreaterThan(counts.blast[3]);
});

test('only what is near enough, and only the dead', () => {
  const rng = () => createRng(1, 'x');
  expect(severLimbs({ rng: rng(), how: 'blast', distance: LIMB_REACH + 0.01 })).toBe(null);
  expect(severLimbs({ rng: rng(), how: 'vehicle', distance: ABOARD_REACH + 0.01 })).toBe(null);
  expect(severLimbs({ rng: rng(), how: 'vehicle', distance: ABOARD_REACH - 0.01 })).not.toBe(null);
  expect(severLimbs({ rng: rng(), how: 'bled', distance: 0 })).toBe(null);
  for (const [metres, off] of [[0.9, true], [2.2, false], [4, false]]) {
    for (let seed = 1; seed <= 30; seed += 1) {
      const people = crowd(seed);
      const [p] = people.list;
      expect(p.severed).toBe(null);
      people.blast({ x: p.x + p.radius + metres, y: p.y, z: 1 });
      expect(p.severed !== null).toBe(off);
    }
  }
});

test('the same seed takes the same off, and another man of the same hunt something else', () => {
  const struck = (seed) => {
    const people = crowd(seed, 6);
    people.blast({ x: 0, y: 0, z: 1 }, { direct: 0 });
    return people.list.map((p) => p.severed);
  };
  const all = new Set();
  for (let seed = 1; seed <= 20; seed += 1) {
    const once = struck(seed);
    expect(struck(seed)).toEqual(once);
    for (const off of once) all.add(String(off));
  }
  expect(all.size).toBeGreaterThan(12);
});

test('a man who lies has his legs behind him: struck at the head he loses an arm first', () => {
  for (const [x, first] of [[0.7, /^(arm|fore)/], [-0.7, /^(leg|shin)/]]) {
    for (let seed = 1; seed <= 15; seed += 1) {
      const people = crowd(seed);
      const [p] = people.list;
      setPose(p, 'prone');
      people.blast({ x: p.x + x, y: p.y, z: 0.2 }, { direct: 0 });
      expect(p.severed[0]).toMatch(first);
    }
  }
});

test('men aboard lose them too', () => {
  const terrain = fixtureTerrain(1);
  let off = 0;
  for (let seed = 1; seed <= 20; seed += 1) {
    const people = createPeople(terrain, placeHunt(terrain, seed, { kind: 'moto' }), seed);
    const [p] = people.list;
    people.wreck(0, 'destroyed', { x: p.x, y: p.y, z: p.z + 1 });
    for (const q of people.list) {
      if (q.health !== 'dead') expect(q.severed).toBe(null);
      else if (q.severed) off += 1;
    }
  }
  expect(off).toBeGreaterThan(20);
});

/* ---- As drawn. ---- */

const POSE = { pose: 'walk', phase: 0, poseTime: 0, speed: 0, armed: true, health: 'ok' };
function standing(options = {}) {
  const soldier = createSoldier(options);
  soldier.group.position.set(3, 0, -5);
  soldier.pose(POSE, { time: 0, dt: 0 });
  return soldier;
}

test('a limb comes off where it was, with what is below it, and the rest goes on', () => {
  const soldier = standing();
  const { bones, group } = soldier;
  const at = (mesh) => { mesh.updateWorldMatrix(true, false); return new vendored.Vector3().setFromMatrixPosition(mesh.matrixWorld); };
  const { armL, foreL } = bones;
  const [arm, fore] = [at(armL), at(foreL)];
  const count = group.children.length;
  const part = soldier.sever('armL');
  expect(group.children.length).toBe(count - 2);
  expect(armL.parent).toBe(part);
  expect(foreL.parent).toBe(part);
  expect(at(armL).distanceTo(arm)).toBeLessThan(1e-5);
  expect(at(foreL).distanceTo(fore)).toBeLessThan(1e-5);
  /* Gone is gone, and what hung on it too. */
  expect(soldier.sever('armL')).toBe(null);
  expect(soldier.sever('foreL')).toBe(null);
  soldier.pose({ ...POSE, pose: 'dead', health: 'dead' }, { time: 1, dt: 0.1 });
  soldier.restart();
  soldier.pose(POSE, { time: 2, dt: 0 });
  expect(armL.parent).toBe(part);
  /* And whole again, for whoever does not want to see it; at once, also
   * where nobody poses him until the pause menu has been closed. */
  soldier.mend();
  expect(at(armL).distanceTo(arm)).toBeLessThan(0.05);
  soldier.pose(POSE, { time: 2, dt: 0 });
  expect(armL.parent).toBe(group);
  expect(at(armL).distanceTo(arm)).toBeLessThan(0.05);
  expect(soldier.sever('foreL')).not.toBe(null);
});

test('a boot, then its leg without it; what he wore on his head, and the head stays', () => {
  const soldier = standing();
  expect(soldier.sever('bootR').children.filter((o) => o.name === 'footR').length).toBe(1);
  expect(soldier.sever('legR').children.map((o) => o.name).filter(Boolean).sort()).toEqual(['shinR', 'thighR']);
  const drawn = (mesh) => Math.min(mesh.geometry.drawRange.count, mesh.geometry.attributes.position.count);
  const before = drawn(soldier.bones.head);
  const [helmet] = soldier.sever('helmet').children;
  expect(soldier.bones.head.parent).toBe(soldier.group);
  expect(drawn(soldier.bones.head) + drawn(helmet)).toBe(before);
  expect(drawn(helmet)).toBeGreaterThan(100);
  soldier.mend();
  expect(drawn(soldier.bones.head)).toBe(before);
});

/* Fly them out, at some frame rate; when each first touched the ground. */
function flown(terrain, names, { fps = 60, seconds = 4, seed = 3 } = {}) {
  const landed = [];
  const limbs = createLimbs(terrain, { onDown: (pos, late) => landed.push({ t: 0, late, ...pos }) });
  const soldier = standing();
  const ground = terrain.heightAt(5, -3);
  soldier.group.position.y = ground;
  for (const name of names) limbs.toss(soldier.sever(name), { dir: { x: 1, y: 0 }, late: LOOSE.test(name), seed, name });
  let known = 0;
  for (let i = 1; i <= seconds * fps; i += 1) {
    limbs.update(1 / fps);
    for (; known < landed.length; known += 1) landed[known].t = i / fps;
  }
  return { limbs, landed, parts: limbs.group.children };
}
const simOf = (o) => ({ x: -o.position.z, y: -o.position.x, z: o.position.y });

test('they fly, bounce, and lie on the ground near him; the loose thing last', () => {
  for (const terrain of [flatTerrain(), flatTerrain({ heightAt: (x, y) => 0.25 * x - 0.1 * y })]) {
    for (let seed = 1; seed <= 25; seed += 1) {
      const { parts, landed, limbs } = flown(terrain, ['armL', 'shinR', 'helmet'], { seed });
      expect(parts.length).toBe(3);
      expect(landed.length).toBe(3);
      const last = Math.max(...landed.filter((l) => !l.late).map((l) => l.t));
      const loose = landed.find((l) => l.late).t;
      expect(last).toBeLessThan(1.35);
      expect(loose - last).toBeGreaterThan(0.45);
      expect(loose).toBeLessThan(2.4);
      const places = parts.map((o) => o.position.clone());
      for (const part of parts) {
        const { x, y, z } = simOf(part);
        expect(z - terrain.heightAt(x, y)).toBeGreaterThan(0.02);
        expect(z - terrain.heightAt(x, y)).toBeLessThan(0.16);
        expect(Math.hypot(x - 5, y + 3)).toBeLessThan(7);
      }
      /* An arm lies down: it does not stand in the snow. */
      const long = new vendored.Vector3(0, 1, 0).applyQuaternion(parts[0].quaternion);
      expect(Math.abs(long.y)).toBeLessThan(0.3);
      for (let i = 0; i < 60; i += 1) limbs.update(1 / 60);
      parts.forEach((part, i) => expect(part.position.distanceTo(places[i])).toBe(0));
    }
  }
});

test('the frame rate does not move them, and settle() is the end of it at once', () => {
  const rest = (options) => flown(flatTerrain(), ['armL', 'bootR', 'legR'], options).parts.map((o) => o.position.toArray());
  const at60 = rest({ fps: 60 });
  for (const fps of [24, 144]) rest({ fps }).forEach((p, i) => p.forEach((v, k) => expect(v).toBeCloseTo(at60[i][k], 1)));
  const { limbs, parts, landed } = flown(flatTerrain(), ['armL', 'helmet'], { seconds: 0 });
  limbs.settle();
  expect(landed.length).toBe(2);
  const places = parts.map((o) => o.position.clone());
  limbs.update(0.5);
  parts.forEach((part, i) => expect(part.position.distanceTo(places[i])).toBe(0));
});

test('there is an end to how many lie about', () => {
  const limbs = createLimbs(flatTerrain());
  for (let i = 0; i < MOST_PARTS; i += 1) {
    expect(limbs.room).toBe(MOST_PARTS - i);
    limbs.toss(new vendored.Group(), { dir: { x: 1, y: 0 }, seed: i, name: 'armL' });
  }
  expect(limbs.room).toBe(0);
  limbs.clear();
  expect(limbs.room).toBe(MOST_PARTS);
  expect(limbs.group.children.length).toBe(0);
});

test('eighteen men at once: everybody loses something, and there is still room for no more', () => {
  const hunt = { kind: 'field', vehicles: [], people: Array.from({ length: 18 }, (_, i) => ({ ...man(i), x: (i % 6) * 0.1, y: Math.floor(i / 6) * 0.1 })) };
  const people = createPeople(flatTerrain(), hunt, 5);
  const scene = createHuntScene({ terrain: flatTerrain(), hunt, people, thermal: { clear() {}, markHot() {} } });
  const now = (time) => ({ time, dt: 1 / 60, camera: new vendored.PerspectiveCamera(), poses: [] });
  scene.update(now(0));
  const pos = { x: 0.2, y: 0.1, z: 1 };
  const casualties = people.blast(pos, { direct: 0 });
  expect(casualties.filter((c) => c.after === 'dead').length).toBe(18);
  scene.strike({ kind: 'person', pos }, { casualties, replay: null });
  const parts = [];
  for (const group of scene.groups) for (const o of group.children) if (o.isGroup && o.children.some((m) => m.userData.person !== undefined && m.isMesh)) parts.push(o);
  expect(parts.length).toBeGreaterThanOrEqual(18);
  expect(parts.length).toBeLessThanOrEqual(MOST_PARTS);
  expect(new Set(parts.map((o) => o.children[0].userData.person)).size).toBe(18);
  for (let i = 1; i < 60; i += 1) scene.update(now(i / 60));
  scene.setLimbs(false);
  for (const part of parts) expect(part.parent).toBe(null);
});
