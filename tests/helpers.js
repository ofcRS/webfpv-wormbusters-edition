/*
 * helpers.js: load the physics module from disk for tests.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createSim } from '../src/sim/sim.js';
import { buildDiff } from '../src/config/rates.js';

const ROOT = new URL('../', import.meta.url);

export async function loadTestSim() {
  const wasm = await Bun.file(new URL('vendor/webfpv/sim.wasm', ROOT)).arrayBuffer();
  const tune = await Bun.file(new URL('vendor/webfpv/betaflight-default.diff', ROOT)).text();
  return createSim(wasm, buildDiff(tune));
}

/* A flat map with whatever the test adds. */
export function flatTerrain(extra = {}) {
  return { seed: 0, size: 4000, heightAt: () => 0, roads: [], trees: [], houses: [], trenches: [], craters: [], fields: [], ...extra };
}

export const CENTRED = Object.freeze({ roll: 0, pitch: 0, yaw: 0 });
