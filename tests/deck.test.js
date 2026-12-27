/*
 * deck.test.js: the memory of what has been said: the line shown longest ago
 * comes next, a line counts when it is shown and not when it is drawn, and all
 * of it survives a reload, a full disk and rubbish in the storage.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { createDeck, pickFrom, QUIET } from '../src/mission/deck.js';
import { intelLine, heatKey, heatLine, nextLine, MATERIAL } from '../src/mission/dossier.js';
import { createRng } from '../src/util/rng.js';

function storage(first = {}) {
  const data = { ...first };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = String(v); }, removeItem: (k) => { delete data[k]; } };
}
const LINES = ['one', 'two', 'three', 'four', 'five'];

test('every line is shown once before any is shown twice, whatever the seed', () => {
  const deck = createDeck(storage());
  const told = [];
  for (let seed = 1; seed <= 15; seed += 1) {
    const line = pickFrom(createRng(seed, 'x'), LINES, deck);
    deck.show([line]);
    told.push(line);
  }
  for (const from of [0, 5, 10]) expect(new Set(told.slice(from, from + 5)).size).toBe(5);
  /* And never the same one at the seam. */
  for (let i = 1; i < told.length; i += 1) expect(told[i]).not.toBe(told[i - 1]);
});

test('a line that was drawn and not shown is still new', () => {
  const deck = createDeck(storage());
  const draw = () => pickFrom(createRng(7, 'x'), LINES, deck);
  expect(draw()).toBe(draw());
  expect(deck.last(draw())).toBe(0);
  const first = draw();
  deck.show([first, null, '']);
  expect(draw()).not.toBe(first);
});

test('without a memory the seed alone decides, as it always did', () => {
  expect(pickFrom(createRng(3, 'x'), LINES)).toBe(createRng(3, 'x').pick(LINES));
});

test('it is there after a reload', () => {
  const disk = storage();
  const deck = createDeck(disk);
  deck.show(['one', 'two']);
  deck.turn('standing');
  const again = createDeck(disk);
  expect(again.last('two')).toBeGreaterThan(0);
  expect(again.last('three')).toBe(0);
  expect(again.turns('standing')).toBe(1);
  expect(again.turns('moto')).toBe(0);
});

test('a line rests for some reports before it may be said again', () => {
  const deck = createDeck(storage());
  deck.show(['one']);
  for (let n = 0; n < QUIET; n += 1) {
    expect(deck.resting('one')).toBe(true);
    deck.turn('open');
  }
  expect(deck.resting('one')).toBe(false);
  expect(deck.resting('two')).toBe(false);
});

test('a page stays as it was when it was taken', () => {
  const deck = createDeck(storage());
  deck.show(['one']);
  const page = deck.page('standing');
  deck.show(['two']);
  deck.turn('standing');
  expect([page.turn, page.last('two'), page.resting('one'), page.resting('two')]).toEqual([0, 0, true, false]);
  expect(pickFrom(createRng(1), ['one', 'two'], page)).toBe('two');
  expect(deck.page('standing').turn).toBe(1);
});

test('rubbish, a full disk and no disk at all: it goes on without', () => {
  for (const text of ['null', '[]', '{"seen":3}', '{"n":"x","seen":{"a":"b","c":-1},"turns":[1],"starts":"no"}', 'not json']) {
    const deck = createDeck(storage({ 'fpvstrike.deck.v1': text }));
    expect(deck.last('one')).toBe(0);
    deck.show(['one']);
    deck.turn('open');
    expect(deck.last('one')).toBeGreaterThan(0);
  }
  const full = { getItem: () => null, setItem: () => { throw new Error('full'); } };
  for (const disk of [full, null, { getItem: () => { throw new Error('forbidden'); }, setItem: () => {} }]) {
    const deck = createDeck(disk);
    deck.show(['one']);
    expect(deck.last('one')).toBeGreaterThan(0);
  }
});

test('it does not grow for ever', () => {
  const disk = storage();
  const deck = createDeck(disk);
  for (let i = 0; i < 6000; i += 1) deck.show([`line ${i}`]);
  for (let i = 0; i < 400; i += 1) deck.turn(`open ${i}`);
  expect(disk.data['fpvstrike.deck.v1'].length).toBeLessThan(70000);
  expect(deck.last('line 5999')).toBeGreaterThan(0);
  expect(deck.turns('open 399')).toBe(1);
}, 20000);

test('the order, the slip between two birds and the heat remember too', () => {
  const deck = createDeck(storage());
  const all = MATERIAL.intel.field[1].length + MATERIAL.intel.any[1].length;
  const orders = Array.from({ length: all }, (_, seed) => {
    const line = intelLine('field', 1, seed, null, deck.page('open'));
    deck.show([line]);
    return line;
  });
  expect(new Set(orders).size).toBe(all);
  const one = [{ health: 'ok', captured: false }];
  const slips = Array.from({ length: 4 }, (_, i) => {
    const line = nextLine({ kind: 'ground', cause: 'ground', bird: i + 1, nearest: 80 }, one, 5, deck.page('open'));
    deck.show([line]);
    return line;
  });
  expect(new Set(slips.slice(0, 3)).size).toBe(3);
  /* All three have been told: silence, and not the first one again. */
  expect(slips[3]).toBe('');
  for (let i = 0; i < 2; i += 1) deck.show([heatKey(5, 5, 7, deck.page('open'))]);
  expect(heatLine(5, 5, 7, deck.page('open'))).toBe('Heat still, 5 of 5.');
});
