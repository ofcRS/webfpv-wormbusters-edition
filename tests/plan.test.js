/*
 * plan.test.js: the glide: the first two sorties can be won with one key,
 * because every bird starts at the height from which that key comes down on
 * the target. Checked in the real physics, whichever bird it is and however
 * long the player reads first.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { loadTestSim } from './helpers.js';
import { generateTerrain } from '../src/world/terrain.js';
import { placeHunt } from '../src/targets/hunt.js';
import { createPeople } from '../src/targets/people.js';
import { createMission } from '../src/mission/mission.js';
import { levelById } from '../src/mission/ladder.js';
import { nextLaunch, glideDrop } from '../src/mission/plan.js';
import { createFlight } from '../src/sim/flight.js';
import { levelTilt } from '../src/sim/attitude.js';
import { stepKeyboard, HOVER_THROTTLE, GENTLE } from '../src/input/keyboard.js';

const sim = await loadTestSim();
const FLAT = { size: 4000, heightAt: () => 0, roads: [], trees: [], houses: [] };
const FRAME = 16;

/* Fly from launch with these keys held; until onContact says stop. */
function hold(flight, launch, codes, seconds, onContact, each = () => {}) {
  flight.spawn(launch, { keepWorld: true, air: launch.air });
  const sticks = { roll: 0, pitch: 0, yaw: 0, throttle: HOVER_THROTTLE };
  const held = new Set(codes);
  let done = false;
  for (let ms = 0; ms < seconds * 1000 && !done; ms += FRAME) {
    stepKeyboard(sticks, held, FRAME / 1000, GENTLE);
    flight.advance(FRAME, sticks, (event) => { done = onContact?.(event) === true; return done; });
    each();
  }
  return done;
}

test('hands off, a bird in the air keeps its height', () => {
  const flight = createFlight(sim);
  flight.setAngleMode(true);
  flight.load(FLAT, [], null);
  let least = Infinity;
  let most = -Infinity;
  hold(flight, { x: 0, y: 0, yaw: 0, air: { altitude: 15 } }, [], 15, null, () => {
    const { altitude } = flight.telemetry();
    least = Math.min(least, altitude);
    most = Math.max(most, altitude);
  });
  expect(least).toBeGreaterThan(14);
  expect(most).toBeLessThan(15.8);
});

test('the table of the glide is what the physics does', () => {
  const flight = createFlight(sim);
  flight.setAngleMode(true);
  flight.load(FLAT, [], null);
  const off = [];
  hold(flight, { x: 0, y: 0, yaw: 0, air: { altitude: 20 } }, ['ArrowUp'], 12, null, () => {
    const { pos } = flight.telemetry();
    if (pos.x > 8) off.push(Math.abs(20 - pos.z - glideDrop(pos.x)));
  });
  expect(off.length).toBeGreaterThan(400);
  expect(Math.max(...off)).toBeLessThan(0.35);
});

for (const id of ['whitegoods', 'standing']) {
  test(`${id}: the up arrow alone hits, with the first bird and with any after it`, () => {
    const level = levelById(id);
    const { seed } = level;
    const terrain = generateTerrain(seed);
    const hunt = placeHunt(terrain, seed, { level });
    const flight = createFlight(sim);
    flight.setAngleMode(true);
    for (let bird = 1; bird <= 25; bird += 1) {
      const people = createPeople(terrain, hunt, seed, { tuning: level.men });
      const mission = createMission({ seed, terrain, hunt, people, pace: 'quick', level });
      mission.dispatch({ type: 'launch' });
      flight.load(terrain, [], people, { target: hunt.target ?? null });
      const launch = bird === 1 ? mission.launch : nextLaunch({ seed, terrain, left: people.list, from: null, bird, level }) ?? mission.launch;
      hold(flight, launch, ['ArrowUp'], 20, (event) => mission.dispatch(event) !== 'flying');
      const { lastStrike } = mission;
      if (id === 'whitegoods') expect(lastStrike?.verdict).toBe('destroyed');
      else expect(lastStrike?.casualties.map((c) => c.after)).toEqual(['dead']);
      if (id === 'whitegoods' && bird === 1) break;       // every one is the first
    }
  });
}

test('full help faces him exactly, the rest only roughly', () => {
  const level = levelById('footprints');
  const terrain = generateTerrain(level.seed);
  const people = createPeople(terrain, placeHunt(terrain, level.seed, { level }), level.seed, { tuning: level.men });
  const [him] = people.list;
  const off = (help, bird) => {
    const l = nextLaunch({ seed: level.seed, terrain, left: people.list, from: null, bird, level: { ...level, help } });
    const a = Math.atan2(him.y - l.y, him.x - l.x) - l.yaw;
    return Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
  };
  const birds = [2, 3, 4, 5, 6, 7];
  expect(Math.max(...birds.map((b) => off('full', b)))).toBeLessThan(1e-9);
  expect(Math.max(...birds.map((b) => off('some', b)))).toBeGreaterThan(0.1);
});

test('the camera looks lower in a hover and comes up with speed', () => {
  const tilt = (20 * Math.PI) / 180;
  expect(levelTilt(tilt, 0)).toBeCloseTo((8 * Math.PI) / 180);
  expect(levelTilt(tilt, 30)).toBeCloseTo(tilt);
  for (let v = 0; v < 12; v += 1) expect(levelTilt(tilt, v + 1)).toBeGreaterThanOrEqual(levelTilt(tilt, v));
  expect(levelTilt(0, 0)).toBe(0);
  expect(levelTilt((5 * Math.PI) / 180, 0)).toBe(0);
});
