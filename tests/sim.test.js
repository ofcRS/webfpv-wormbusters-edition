/*
 * sim.test.js: the physics module loads, flies and repeats exactly.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { loadTestSim, flatTerrain, CENTRED } from './helpers.js';
import { SIM_ABI_VERSION, STATE_DOUBLES } from '../src/sim/sim.js';
import { createFlight } from '../src/sim/flight.js';
import { GRAVITY_SCALE, AIR_SCALE, PARKED_HEIGHT } from '../src/config/flight.js';

test('module loads and reports its ABI version', async () => {
  const sim = await loadTestSim();
  expect(sim.abiVersion()).toBe(SIM_ABI_VERSION);
  expect(sim.e.sim_state_size()).toBe(STATE_DOUBLES);
  const s = sim.state();
  expect(s.t).toBe(0);
  expect(s.quat.w).toBe(1);
  expect(s.volts).toBeGreaterThan(20);
});

test('the parked drone stays put, disarmed and armed at idle', async () => {
  const flight = createFlight(await loadTestSim());
  flight.load(flatTerrain());
  flight.spawn({ x: 10, y: -20, yaw: 1 });
  flight.advance(1500, { ...CENTRED, throttle: 0 });
  expect(flight.armState).toBe('ready');
  let t = flight.telemetry();
  expect(t.altitude).toBeLessThan(0.01);
  expect(t.heading).toBeCloseTo(1, 3);
  expect(flight.arm()).toBe(true);
  flight.advance(2000, { ...CENTRED, throttle: 0 });
  t = flight.telemetry();
  expect(t.altitude).toBeLessThan(0.01);
  expect(Math.hypot(t.pos.x - 10, t.pos.y + 20)).toBeLessThan(0.05);
});

test('a throttle sequence lifts the drone off the ground', async () => {
  const flight = createFlight(await loadTestSim());
  flight.load(flatTerrain());
  flight.spawn();
  /* Throttle starts high: the motors must stay held until it comes down. */
  flight.advance(500, { ...CENTRED, throttle: 0.6 });
  expect(flight.armed).toBe(false);
  expect(flight.telemetry().altitude).toBeLessThan(0.01);
  flight.advance(200, { ...CENTRED, throttle: 0 });
  expect(flight.armState).toBe('ready');
  for (let ms = 0; ms < 2000; ms += 10) {
    flight.advance(10, { ...CENTRED, throttle: Math.min(0.6, ms / 1000) });
  }
  expect(flight.armed).toBe(true);
  const t = flight.telemetry();
  expect(t.altitude).toBeGreaterThan(2);
  expect(t.climb).toBeGreaterThan(1);
});

test('the heavy drone still hovers below 60 percent throttle', async () => {
  const sim = await loadTestSim();
  sim.setGravity(GRAVITY_SCALE);
  sim.setAir(AIR_SCALE);
  const climbAt = (throttle) => {
    sim.reset();
    for (let i = 0; i < 2000; i += 1) {
      if (i % 4 === 0) sim.input(i / 1000, 0, 0, 0, throttle);
      sim.step(1);
    }
    return sim.state().vel.z;
  };
  expect(climbAt(0.6)).toBeGreaterThan(0);
  expect(climbAt(0.25)).toBeLessThan(0);
  /* Bisect the hover point: it should sit well inside the stick. */
  let lo = 0.25;
  let hi = 0.6;
  for (let k = 0; k < 10; k += 1) {
    const mid = (lo + hi) / 2;
    if (climbAt(mid) > 0) hi = mid;
    else lo = mid;
  }
  expect(hi).toBeLessThan(0.45);
  expect(lo).toBeGreaterThan(0.3);
});

test('identical input sequences give bit-identical state', async () => {
  const run = async (chunk) => {
    const flight = createFlight(await loadTestSim());
    flight.load(flatTerrain());
    flight.spawn({ x: 5, y: 5, yaw: 0.3 });
    const trace = [];
    for (let ms = 0; ms < 4000; ms += chunk) {
      const t = ms / 1000;
      const k = Math.floor(ms / 20);
      flight.advance(chunk, {
        roll: 0.3 * Math.sin(k * 0.21),
        pitch: -0.2 + 0.2 * Math.sin(k * 0.13),
        yaw: 0.25 * Math.sin(k * 0.07),
        throttle: t < 0.2 ? 0 : 0.5 + 0.2 * Math.sin(k * 0.05),
      });
      if ((ms + chunk) % 500 === 0) trace.push(...new Uint8Array(flight.curr.buffer.slice(0)));
    }
    return trace;
  };
  const a = await run(20);
  const b = await run(20);
  expect(a.length).toBe(8 * STATE_DOUBLES * 8);
  expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  /* And how the frames batch the steps must not matter. */
  const c = await run(4);
  expect(Buffer.from(a).equals(Buffer.from(c))).toBe(true);
});

test('reset and respawn reproduces the first run', async () => {
  const flight = createFlight(await loadTestSim());
  flight.load(flatTerrain());
  const fly = () => {
    flight.spawn();
    flight.advance(100, { ...CENTRED, throttle: 0 });
    flight.advance(1500, { roll: 0.2, pitch: -0.3, yaw: 0.1, throttle: 0.7 });
    return Array.from(flight.curr);
  };
  const first = fly();
  expect(first[3]).toBeGreaterThan(PARKED_HEIGHT + 1);
  expect(fly()).toEqual(first);
});
