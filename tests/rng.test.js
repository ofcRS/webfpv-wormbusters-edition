/*
 * rng.test.js: the seeded generator is deterministic and its sub-streams
 * are independent.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { createRng, deriveSeed, hashString } from '../src/util/rng.js';

const take = (rng, n) => Array.from({ length: n }, () => rng.next());

test('the same seed gives the same stream', () => {
  expect(take(createRng(42), 100)).toEqual(take(createRng(42), 100));
  expect(take(createRng(42), 8)).not.toEqual(take(createRng(43), 8));
  expect(take(createRng('steppe'), 8)).toEqual(take(createRng('steppe'), 8));
});

test('the stream is pinned, so every engine and every future edit agrees', () => {
  expect(hashString('roads')).toBe(554668344);
  expect(take(createRng(1), 3)).toEqual([1228566310, 1041339923, 2248853198]);
});

test('helpers stay in range', () => {
  const rng = createRng(7);
  for (let i = 0; i < 2000; i += 1) {
    const f = rng.float();
    expect(f >= 0 && f < 1).toBe(true);
    const r = rng.range(-3, 5);
    expect(r >= -3 && r < 5).toBe(true);
    const n = rng.int(2, 6);
    expect(Number.isInteger(n) && n >= 2 && n <= 6).toBe(true);
    expect(['a', 'b', 'c']).toContain(rng.pick(['a', 'b', 'c']));
    expect(Math.abs(rng.sign())).toBe(1);
  }
  const seen = new Set(Array.from({ length: 400 }, () => rng.int(2, 6)));
  expect([...seen].sort()).toEqual([2, 3, 4, 5, 6]);
  const mean = Array.from({ length: 20000 }, () => rng.float()).reduce((a, b) => a + b) / 20000;
  expect(mean).toBeCloseTo(0.5, 1);
});

test('labelled sub-streams are repeatable and independent', () => {
  expect(deriveSeed(42, 'roads')).toBe(deriveSeed(42, 'roads'));
  expect(deriveSeed(42, 'roads')).not.toBe(deriveSeed(42, 'trees'));
  expect(deriveSeed(42, 'roads')).not.toBe(deriveSeed(43, 'roads'));
  expect(take(createRng(42, 'roads'), 20)).toEqual(take(createRng(42, 'roads'), 20));

  /* Drawing more from one stream must not shift another. */
  const base = createRng(42);
  const trees = base.fork('trees');
  const expected = take(createRng(42).fork('trees'), 10);
  take(base, 50);
  take(base.fork('roads'), 50);
  expect(take(trees, 10)).toEqual(expected);
});
