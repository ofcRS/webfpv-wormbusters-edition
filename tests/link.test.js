/*
 * link.test.js: the radio link falls with distance and with flying low, is
 * watchable wherever a man can be, and goes past the map edge.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { linkQuality, LINK_FLOOR } from '../src/sim/link.js';

test('full at the launch point, worse with distance, worse again when low', () => {
  expect(linkQuality({ distance: 0, altitude: 0 })).toBe(1);
  let last = 1;
  for (let distance = 200; distance <= 1800; distance += 200) {
    const high = linkQuality({ distance, altitude: 60 });
    const low = linkQuality({ distance, altitude: 1 });
    expect(high).toBeLessThan(last);
    expect(low).toBeLessThan(high);
    last = high;
  }
});

test('never under the floor on the map, and next to nothing far outside it', () => {
  for (const distance of [0, 600, 1300, 2500, 5600]) {
    for (const altitude of [0, 2, 30, 300]) {
      expect(linkQuality({ distance, altitude })).toBeGreaterThanOrEqual(LINK_FLOOR - 1e-9);
      expect(linkQuality({ distance, altitude, outside: -300 })).toBe(linkQuality({ distance, altitude }));
    }
  }
  const edge = linkQuality({ distance: 1500, altitude: 40, outside: 0 });
  const past = linkQuality({ distance: 1700, altitude: 40, outside: 200 });
  expect(past).toBeLessThan(edge);
  expect(linkQuality({ distance: 2600, altitude: 40, outside: 900 })).toBeLessThan(0.05);
});
