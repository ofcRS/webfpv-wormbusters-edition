/*
 * hitlocation.test.js: a contact point in the vehicle's frame becomes the
 * right words and the right damage verdict, for each vehicle type.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { describeHit, hitFace } from '../src/mission/hitlocation.js';
import { DAMAGE_RULES, VERDICTS } from '../src/mission/damage.js';
import { VEHICLE_TYPES } from '../src/targets/targets.js';

function vehicle(type) {
  return { type, ...VEHICLE_TYPES[type] };
}

function check(type, cases) {
  const v = vehicle(type);
  const top = v.clearance + v.height;
  const nose = v.length / 2;
  const side = v.width / 2;
  for (const [point, where, verdict] of cases({ top, nose, side })) {
    const got = describeHit(v, { along: point[0], across: point[1], up: point[2] });
    expect([point, got.where, got.verdict]).toEqual([point, where, verdict]);
  }
}

test('the face is the one the point lies on', () => {
  const v = vehicle('tank');
  const top = v.clearance + v.height;
  expect(hitFace({ along: 0, across: 0, up: top }, v)).toBe('top');
  expect(hitFace({ along: v.length / 2, across: 0.3, up: 1 }, v)).toBe('front');
  expect(hitFace({ along: -v.length / 2, across: 0.3, up: 1 }, v)).toBe('rear');
  expect(hitFace({ along: 1, across: -v.width / 2, up: 1 }, v)).toBe('side');
  expect(hitFace({ along: 1, across: 0.2, up: v.clearance }, v)).toBe('bottom');
  /* The solver leaves the point a little inside or outside the surface. */
  expect(hitFace({ along: 1, across: 0.2, up: top - 0.04 }, v)).toBe('top');
  expect(hitFace({ along: 1, across: v.width / 2 + 0.03, up: 1.6 }, v)).toBe('side');
});

test('truck: destroyed wherever it is struck', () => {
  check('truck', ({ top, nose, side }) => [
    [[2.8, 0.2, top], 'cab roof', 'destroyed'],
    [[-1.5, -0.4, top], 'cargo bed', 'destroyed'],
    [[nose, 0.1, 1.8], 'cab front', 'destroyed'],
    [[-nose, 0.1, 1.8], 'tailgate', 'destroyed'],
    [[2.6, side, 2.0], 'cab, left door', 'destroyed'],
    [[2.6, -side, 2.0], 'cab, right door', 'destroyed'],
    [[-1.0, side, 2.4], 'cargo bed, left side', 'destroyed'],
    [[-1.0, -side, 0.9], 'chassis and fuel tank, right side', 'destroyed'],
  ]);
});

test('carrier: thin all over, but the nose and the wheels only stop it', () => {
  check('apc', ({ top, nose, side }) => [
    [[1.2, 0.1, top], 'turret', 'destroyed'],
    [[-2.8, 0.3, top], 'engine deck', 'destroyed'],
    [[3.0, -0.5, top], 'driver\'s hatches', 'destroyed'],
    [[0.0, 0.9, top], 'troop compartment roof', 'destroyed'],
    [[nose, 0.0, 1.3], 'front plate', 'damaged'],
    [[-nose, 0.0, 1.3], 'rear plate', 'destroyed'],
    [[0.5, side, 0.8], 'wheels, left side', 'disabled'],
    [[-2.5, -side, 1.6], 'engine bay, right side', 'destroyed'],
    [[0.5, -side, 1.6], 'hull, right side', 'destroyed'],
  ]);
});

test('tank: the roof, the engine deck and the rear kill it, the front does not', () => {
  check('tank', ({ top, nose, side }) => [
    [[0.3, 0.0, top], 'turret roof', 'destroyed'],
    [[-2.4, 0.5, top], 'engine deck', 'destroyed'],
    [[2.8, 0.0, top], 'glacis', 'damaged'],
    [[0.3, 1.6, top], 'track guard, left side', 'disabled'],
    [[nose, 0.2, 0.9], 'frontal armour', 'damaged'],
    [[nose, 0.2, 1.9], 'turret front', 'damaged'],
    [[-nose, -0.2, 0.9], 'rear plate', 'destroyed'],
    [[-nose, -0.2, 1.8], 'engine deck', 'destroyed'],
    [[0.5, side, 0.7], 'track, left side', 'disabled'],
    [[0.5, -side, 1.2], 'side armour, right side', 'disabled'],
    [[0.5, -side, 1.9], 'turret, right side', 'damaged'],
    [[-2.5, side, 1.2], 'engine compartment, left side', 'destroyed'],
  ]);
});

test('motorcycle: there is nothing on it that is not the riders', () => {
  check('moto', ({ top, nose, side }) => [
    [[0.1, 0.1, top], 'the riders', 'destroyed'],
    [[nose, 0.0, 0.7], 'front wheel', 'destroyed'],
    [[-nose, 0.0, 1.0], 'pillion', 'destroyed'],
    [[0.6, side, 0.9], 'fuel tank, left side', 'destroyed'],
    [[-0.2, -side, 0.5], 'engine, right side', 'destroyed'],
    [[-0.2, -side, 1.2], 'the riders, right side', 'destroyed'],
  ]);
});

test('van: thin everywhere, only the wheels just stop it', () => {
  check('van', ({ top, nose, side }) => [
    [[1.2, 0.2, top], 'cab roof', 'destroyed'],
    [[-0.8, 0.2, top], 'cabin roof', 'destroyed'],
    [[nose, 0.0, 1.4], 'windscreen', 'destroyed'],
    [[-nose, 0.0, 1.4], 'back doors', 'destroyed'],
    [[1.2, side, 1.4], 'left door', 'destroyed'],
    [[-0.8, -side, 1.4], 'cabin, right side', 'destroyed'],
    [[0.5, side, 0.6], 'wheels, left side', 'disabled'],
  ]);
});

test('every rule names a place and a known verdict, and every face has a catch-all', () => {
  for (const [type, rules] of Object.entries(DAMAGE_RULES)) {
    expect(VEHICLE_TYPES[type]).toBeDefined();
    for (const rule of rules) {
      expect(rule.where.length).toBeGreaterThan(2);
      expect(VERDICTS).toContain(rule.verdict);
    }
    for (const face of ['top', 'front', 'rear', 'side', 'bottom']) {
      const last = rules.filter((r) => r.face === face).pop();
      expect(last).toBeDefined();
      expect([last.along, last.up, last.reach]).toEqual([undefined, undefined, undefined]);
    }
  }
  expect(describeHit({ type: 'cart', length: 2, width: 1, height: 1, clearance: 0.2 }, { along: 0, across: 0, up: 1.2 }).where).toBe('hull');
});
