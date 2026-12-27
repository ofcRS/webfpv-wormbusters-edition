/*
 * facts.test.js: what a man did between hearing the drone and the end of it,
 * and what became of the birds.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { createFacts, countStrikes } from '../src/mission/facts.js';

const man = (id, more = {}) => ({ id, x: 0, y: 0, health: 'ok', captured: false, vehicle: null, armed: true, ...more });
const say = (en) => ({ ru: 'Да.', en });

test('metres count from the moment he hears it, seconds until he is dead', () => {
  const p = man(0);
  const facts = createFacts({ list: [p] });
  for (let t = 0; t < 10; t += 1) { p.x += 1; facts.frame(t); }
  expect(facts.about(0)).toEqual({ ran: 0, moved: 9, heard: null, shots: 0, hits: 0, jumped: false, last: null, armed: true });
  facts.hear({ type: 'spotted', id: 0, line: say('Bird.') }, 9);
  for (let t = 10; t < 30; t += 1) { p.x += 2; facts.frame(t); }
  p.health = 'dead';
  facts.frame(31);
  p.x += 2;
  facts.frame(60);
  expect(facts.about(0)).toMatchObject({ ran: 40, heard: 22, last: 'Bird.' });
});

test('shots, hits, the jump and his last words; a ride is not a run', () => {
  const p = man(3, { vehicle: 0 });
  const facts = createFacts({ list: [p] });
  facts.hear({ type: 'spotted', id: 3, line: null }, 1);
  for (let t = 1; t < 9; t += 1) { p.x += 2; facts.frame(t); }
  facts.hear({ type: 'dismount', id: 3, line: say('Jump.') }, 9);
  p.vehicle = null;
  for (let n = 0; n < 4; n += 1) facts.hear({ type: 'shot', id: 3, line: n ? null : say('Hold still.'), hit: n === 3 }, 10 + n);
  facts.hear({ type: 'droneHit', id: 3, line: null }, 13);
  /* Put somewhere else in one go: nobody ran there. */
  p.x += 50;
  facts.frame(14);
  facts.hear({ type: 'captured' }, 15);
  expect(facts.about(3)).toEqual({ ran: 0, moved: 0, heard: 14, shots: 4, hits: 1, jumped: true, last: 'Hold still.', armed: true });
});

test('the birds: where they ended, and how near the nearest miss was', () => {
  const strike = (kind, more = {}) => ({ kind, casualties: [], verdict: null, impactSpeed: 20, nearest: null, ...more });
  const n = countStrikes([
    strike('tree', { nearest: 31 }), strike('tree', { nearest: 4.4 }), strike('ground', { nearest: 1, casualties: [{ before: 'ok', after: 'dead' }] }),
    strike('strayed', { nearest: 2 }), strike('person', { impactSpeed: 25, casualties: [{ before: 'ok', after: 'dead' }] }),
  ], 1530.4, 61.6);
  expect(n).toMatchObject({ tree: 2, ground: 1, strayed: 1, house: 0, missed: 4, fast: 90, metres: 1530, seconds: 62 });
  expect(countStrikes([])).toMatchObject({ missed: null, fast: null });
});

test('what was done to him is not what he did: blown off a lorry is not jumped, a bang beside him is heard, a walk is not a run', () => {
  const [killed, hurt, near] = [man(0, { vehicle: 0 }), man(1, { vehicle: 0 }), man(2)];
  const facts = createFacts({ list: [killed, hurt, near] });
  facts.frame(1);
  Object.assign(killed, { health: 'dead', vehicle: null });
  Object.assign(hurt, { health: 'wounded', vehicle: null });
  for (const id of [0, 1, 2]) facts.hear({ type: 'blast', id }, 1);
  for (const id of [0, 1]) facts.hear({ type: 'dismount', id, line: say('Jump.') }, 1);
  for (let t = 2; t < 12; t += 1) {
    near.pose = t < 7 ? 'run' : 'walk';
    near.x += 2;
    hurt.pose = 'crawl';
    hurt.x += 0.3;
    facts.frame(t);
  }
  expect(facts.about(0)).toMatchObject({ heard: null, jumped: false, last: null });
  expect(facts.about(1)).toMatchObject({ ran: 0, jumped: false });
  expect(facts.about(2)).toMatchObject({ ran: 10, heard: 10 });
});

test('whoever is driven hears it when the driver does, and only what he walked himself is a walk', () => {
  const [driver, mate, far] = [man(0, { vehicle: 0 }), man(1, { vehicle: 0 }), man(2, { vehicle: 1 })];
  const facts = createFacts({ list: [driver, mate, far] });
  facts.hear({ type: 'spotted', id: 0, line: say('Bird.') }, 3);
  for (let t = 4; t < 9; t += 1) { for (const p of [driver, mate, far]) p.x += 2; facts.frame(t); }
  expect(facts.about(1)).toMatchObject({ heard: 5, last: null, moved: 0 });
  expect(facts.about(2).heard).toBe(null);
  const walker = man(4, { pose: 'walk' });
  const his = createFacts({ list: [walker] });
  for (let t = 0; t < 20; t += 1) { walker.x += 1.3; his.frame(t); }
  expect(his.about(4)).toMatchObject({ ran: 0, moved: 25, heard: null });
});

test('a wreck is not a miss', () => {
  const strike = (more) => ({ kind: 'trigger', casualties: [], verdict: null, impactSpeed: 0, nearest: 4, wrecks: [], things: [], ...more });
  expect(countStrikes([strike({ wrecks: [{ slot: 0, verdict: 'destroyed' }] })]).missed).toBe(null);
  expect(countStrikes([strike({})]).missed).toBe(4);
});
