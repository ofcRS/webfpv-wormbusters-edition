/*
 * turnedover.test.js: a bird on its back. The module knows nothing of props or
 * the top plate touching the ground, so flight.js has to: it used to lie there
 * for ever, motors screaming.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { loadTestSim, flatTerrain, CENTRED } from './helpers.js';
import { ST } from '../src/sim/sim.js';
import { createFlight, TURNED_OVER_MS } from '../src/sim/flight.js';
import { CRASH_SPEED } from '../src/config/flight.js';

const up = (s) => 1 - 2 * (s[ST.QX] ** 2 + s[ST.QY] ** 2);

/* Rolls it over in the air and lets go. */
async function dropped(altitude, throttle) {
  const flight = createFlight(await loadTestSim());
  flight.load(flatTerrain());
  flight.spawn({}, { air: { altitude } });
  const events = [];
  let ms = 0;
  const go = (steps, sticks) => { ms += flight.advance(steps, { ...CENTRED, ...sticks }, (e) => { events.push({ ...e, at: ms }); return e.crash; }); };
  for (let i = 0; i < 100 && up(flight.curr) > -0.8; i += 1) go(10, { roll: 1, throttle: 0.35 });
  expect(up(flight.curr)).toBeLessThan(0);
  for (let i = 0; i < 4000 && !events.some((e) => e.crash); i += 1) go(10, { throttle });
  return { events, flight };
}

test('a bird that comes down on its back hits the ground like any other', async () => {
  const { events } = await dropped(8, 0);
  expect(events[0]).toMatchObject({ kind: 'ground', crash: true });
  expect(events[0].speed).toBeGreaterThan(CRASH_SPEED);
});

test('one that has gently fallen on its back goes off, whatever the throttle does', async () => {
  for (const throttle of [0, 0.35, 0.8]) {
    const { events, flight } = await dropped(0.8, throttle);
    expect(events.at(-1)).toMatchObject({ kind: 'ground', crash: true });
    expect(flight.curr[ST.Z]).toBeLessThan(0.4);
  }
});

test('one that stands on its feet, or flies upside down, does not', async () => {
  const flight = createFlight(await loadTestSim());
  flight.load(flatTerrain());
  flight.spawn({});
  const events = [];
  flight.advance(TURNED_OVER_MS * 5, { ...CENTRED, throttle: 0 }, (e) => events.push(e));
  flight.spawn({}, { air: { altitude: 200 } });
  for (let i = 0; i < 100 && up(flight.curr) > -0.8; i += 1) flight.advance(10, { ...CENTRED, roll: 1, throttle: 0.35 }, (e) => events.push(e));
  flight.advance(TURNED_OVER_MS * 3, { ...CENTRED, throttle: 0.3 }, (e) => events.push(e));
  expect(events).toEqual([]);
});
