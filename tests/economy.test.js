/*
 * economy.test.js: when a phone gets a cheaper picture, and when it does not.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { createEconomy, STEPS } from '../src/render/economy.js';

const feed = (economy, ms, n = 200) => Array.from({ length: n }, (_, i) => economy.frame(typeof ms === 'function' ? ms(i) : ms)).filter(Boolean).length;

test('a phone that keeps up is left alone, also with a hitch now and then', () => {
  const e = createEconomy();
  feed(e, (i) => (i % 20 === 0 ? 120 : 16.7), 2000);
  expect(e.between()).toBe(false);
  expect(e.now).toBe(STEPS[0]);
});

test('long frames are answered between two birds, and not in the middle of a flight', () => {
  const e = createEconomy();
  expect(feed(e, 30)).toBe(0);
  expect(e.now).toBe(STEPS[0]);
  expect(e.between()).toBe(true);
  expect(e.now).toBe(STEPS[1]);
  /* Better, but still long; and then it is good, and stays. */
  feed(e, 24);
  expect(e.between()).toBe(true);
  feed(e, 16.7);
  expect(e.between()).toBe(false);
  feed(e, 40);
  expect(e.between()).toBe(false);
  expect(e.now).toBe(STEPS[2]);
});

test('what nobody can fly by is not left until the bird is gone', () => {
  const e = createEconomy();
  expect(feed(e, 70, 60)).toBe(1);
  expect(e.now).toBe(STEPS[1]);
  /* One step in a flight, not two. */
  expect(feed(e, 60)).toBe(0);
  expect(e.between()).toBe(true);
});

test('thirty frames a second, whatever is in them: it was not the picture', () => {
  const e = createEconomy();
  feed(e, 33.3);
  expect(e.between()).toBe(true);
  feed(e, 33.3);
  expect(e.between()).toBe(true);
  expect(e.now).toBe(STEPS[0]);
  feed(e, 33.3);
  expect(e.between()).toBe(false);
  expect(e.now).toBe(STEPS[0]);
});

test('a bird of a second says nothing, and nor does a tab that was away', () => {
  const e = createEconomy();
  feed(e, 40, 20);
  expect(e.between()).toBe(false);
  feed(e, 3000, 500);
  expect(e.between()).toBe(false);
});
