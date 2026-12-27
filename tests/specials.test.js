/*
 * specials.test.js: the six beside the ladder: each a whole level that can be
 * flown, picked at any time, remembered, and never in the way of the ten.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { afterEach, expect, test } from 'bun:test';
import { openPage, find } from './paper.js';
import { setLang } from '../src/i18n/index.js';
import { MEN_TUNING } from '../src/targets/tuning.js';
import { LEVELS, SPECIALS, levelById, helpedLevel, createProgress, SKIP_AFTER } from '../src/mission/ladder.js';
import { levelWords } from '../src/mission/dossier.js';
import { orderPicture } from '../src/ui/pictures.js';
import { createCoupons } from '../src/ui/coupons.js';

afterEach(() => setLang('en'));

const shelf = (text = null) => ({ text, getItem() { return this.text; }, setItem(_, value) { this.text = value; } });

test('six of them, each a whole level with words and a photograph of its own', () => {
  expect(SPECIALS.map((l) => l.id)).toEqual(['outing', 'removal', 'shed', 'balloons', 'roof', 'parade']);
  const [rung] = LEVELS;
  for (const level of SPECIALS) {
    for (const key of Object.keys(rung)) expect(`${level.id} ${key} ${level[key] === undefined ? 'missing' : 'there'}`).toBe(`${level.id} ${key} there`);
    expect(Object.keys(level.men).sort()).toEqual(Object.keys(MEN_TUNING).sort());
    expect(levelById(level.id)).toBe(level);
    expect(levelWords(level.id)).toMatchObject({ title: level.title, order: level.order, adds: level.adds });
    expect(orderPicture(level)).toBe(`orders/${level.photo}`);
    expect(level.special).toBe(true);
    /* Found soon, and over before it is work. */
    expect(level.birds).toBeGreaterThanOrEqual(3);
    expect(level.birds).toBeLessThanOrEqual(4);
    expect(level.launch.max).toBeLessThanOrEqual(420);
    expect(LEVELS.some((l) => l.id === level.id)).toBe(false);
  }
  expect(helpedLevel(levelById('outing'), 2).help).toBe('full');
});

test('a special is picked, flown and remembered, and the ladder stands where it stood', () => {
  const storage = shelf();
  const p = createProgress(storage);
  p.record('whitegoods', { cleared: true, birds: 1, seconds: 20 });
  expect(p.next()).toBe('standing');
  expect(p.select('shed')).toBe('shed');
  expect(p.current).toBe('shed');
  p.record('shed', { cleared: true, birds: 3, seconds: 80 });
  p.record('shed', { cleared: true, birds: 2, seconds: 90 });
  expect([p.done('shed'), p.best('shed')]).toEqual([true, { birds: 2, seconds: 90 }]);
  /* On through the rest of them, won or not, and then back. */
  expect(p.next()).toBe('balloons');
  p.record('balloons', { cleared: false });
  expect([p.next(), p.next(), p.next(), p.current]).toEqual(['roof', 'parade', 'standing', 'standing']);
  expect(p.heat).toBe(0);
  /* The page closed in the middle of one. */
  p.select('roof');
  const later = createProgress(storage);
  expect([later.current, later.done('shed'), later.failures('balloons'), later.done('standing')]).toEqual(['standing', true, 1, false]);
  /* One from the ladder again. */
  p.select('two');
  expect(p.current).toBe('two');
});

test('nothing is skipped by failing a special, nor by asking for it', () => {
  const p = createProgress(shelf());
  p.select('outing');
  for (let i = 0; i <= SKIP_AFTER; i += 1) p.record('outing', { cleared: false });
  expect(p.offersSkip('outing')).toBe(false);
  expect(p.skip('outing')).toBe('outing');
  expect(createProgress(shelf('{"current":"outing"}')).current).toBe('whitegoods');
});

test('the second strip: six pictures to press, named for whoever cannot see them, the ring on one of the two strips', () => {
  const page = openPage();
  const strips = createCoupons();
  page.append(strips.el);
  const progress = createProgress(shelf());
  progress.record('shed', { cleared: true, birds: 1, seconds: 9 });
  const picked = [];
  strips.show({ levels: LEVELS, specials: SPECIALS, current: 'moto', progress, onPick: (id) => picked.push(id) });
  const stamps = find(page, 'stamp');
  expect(stamps.map((b) => b.tagName)).toEqual(Array(6).fill('button'));
  expect(stamps.map((b) => b.attributes['aria-label'])).toEqual(SPECIALS.map((l) => l.title));
  expect(stamps.map((b) => b.classList.contains('punched'))).toEqual([false, false, true, false, false, false]);
  expect(find(page, 'photo').length).toBe(6);
  expect(find(page, 'in-hand').map((b) => b.attributes['aria-label'])).toEqual(['8. Two up']);
  stamps[4].onclick({ currentTarget: stamps[4] });
  expect(picked).toEqual(['roof']);
  expect(find(page, 'in-hand')).toEqual([stamps[4]]);
  setLang('uk');
  expect(find(page, 'in-hand').map((b) => b.attributes['aria-label'])).toEqual(['Місто взято']);
  /* Without specials there is one strip. */
  strips.show({ levels: LEVELS, current: 'moto', progress, onPick() {} });
  expect(find(page, 'stamps')[0].hidden).toBe(true);
});

test('the last line of a special fits the way it was done', () => {
  const said = (id, result) => new Set(levelWords(id) && SPECIALS.find((l) => l.id === id).words.closing.map((line) => [line].flat()).filter(([, when]) => !when || when(result)).map(([text]) => text));
  const strike = (more) => ({ kind: 'ground', where: null, dud: false, wrecks: [], ...more });
  const straight = 'Straight to the warm one. The others went out of solidarity.';
  expect(said('balloons', { birdsUsed: 1, strikes: [strike({ kind: 'prop' })] }).has(straight)).toBe(true);
  expect(said('balloons', { birdsUsed: 2, strikes: [strike(), strike({ kind: 'prop' })] }).has(straight)).toBe(false);
  const door = 'You used the door. Nobody does.';
  expect(said('shed', { birdsUsed: 1, strikes: [strike({ kind: 'vehicle', where: 'open back' })] }).has(door)).toBe(true);
  expect(said('shed', { birdsUsed: 1, strikes: [strike({ where: 'open back' })] }).has(door)).toBe(false);
  /* Scratched, it goes on going round. */
  const round = 'The tank is still going round. Nobody has told it.';
  expect(said('parade', { strikes: [strike({ wrecks: [{ slot: 0, verdict: 'damaged' }] })] }).has(round)).toBe(true);
  expect(said('parade', { strikes: [strike({ wrecks: [{ slot: 0, verdict: 'disabled' }] })] }).has(round)).toBe(false);
});
