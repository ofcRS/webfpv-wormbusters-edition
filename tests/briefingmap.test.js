/*
 * briefingmap.test.js: which part of the map a phone shows.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { expect, test } from 'bun:test';
import { mapView } from '../src/ui/briefingmap.js';

const LAND = { size: 4000 };

test('a small map holds the drone and the whole circle, and never ends before the country does', () => {
  for (const [launch, targetArea] of [
    [{ x: 0, y: 0 }, { x: -400, y: -300, radius: 200 }],
    [{ x: 1700, y: 1800 }, { x: 1500, y: 900, radius: 250 }],
    [{ x: -1900, y: 0 }, { x: -700, y: 500, radius: 300 }],
  ]) {
    const { x, y, span } = mapView(LAND, { launch, targetArea });
    expect(span).toBeLessThan(LAND.size);
    for (const at of [launch, targetArea]) {
      const reach = at.radius ?? 0;
      expect(Math.abs(at.x - x) + reach).toBeLessThan(span / 2);
      expect(Math.abs(at.y - y) + reach).toBeLessThan(span / 2);
    }
    expect(Math.abs(x) + span / 2).toBeLessThanOrEqual(LAND.size / 2);
    expect(Math.abs(y) + span / 2).toBeLessThanOrEqual(LAND.size / 2);
  }
});

test('with nowhere to go it is the whole map', () => {
  expect(mapView(LAND, { launch: { x: 0, y: 0 }, targetArea: null })).toEqual({ x: 0, y: 0, span: 4000 });
});
