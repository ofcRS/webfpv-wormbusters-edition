/*
 * remarks.test.js: what the clerk says fits what happened, is short, is said
 * once, and where nothing fits nothing is said.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { expect, test } from 'bun:test';
import { REMARKS, manRemarks, huntRemark } from '../src/mission/remarks.js';
import { MATERIAL } from '../src/mission/dossier.js';
import { createDeck } from '../src/mission/deck.js';
import { createRng } from '../src/util/rng.js';

const quiet = { ran: 0, moved: 0, heard: 12, shots: 0, hits: 0, jumped: false, last: null, armed: false };
const birds = { ground: 0, tree: 0, house: 0, vehicle: 0, trigger: 0, shot: 0, strayed: 0, left: 0, missed: null, fast: null, metres: 400, seconds: 60 };
const man = (fate, more = {}) => ({ id: 0, fate, how: fate === 'dead' ? 'direct' : null, surrendered: false, bird: 1, file: { age: 30 }, ...more });
const hunt = (men, facts = [], more = {}) => ({
  outcome: 'cleared', birdsUsed: 1, birdsTotal: 3, strikes: [],
  people: men.map((m, id) => ({ ...m, id })), facts: { men: Object.fromEntries(men.map((_, i) => [i, { ...quiet, ...facts[i] }])), ...birds, ...more.facts },
  page: more.page ?? null, ...more.result,
});
const about = (m, facts, more, seed = 1) => manRemarks(hunt([m], [facts], more), seed).get(0) ?? null;

const all = Object.values(REMARKS).flat();

test('fifty lines and more, all short, and every number in them comes from somewhere', () => {
  expect(all.length).toBeGreaterThanOrEqual(50);
  expect(new Set(all.map(([text]) => text)).size).toBe(all.length);
  for (const [text, when, values] of all) {
    expect(`${text}: ${text.split(' ').length <= 16}`).toBe(`${text}: true`);
    expect(typeof when).toBe('function');
    expect(`${text} ${text.includes('{')}`).toBe(`${text} ${Boolean(values)}`);
    /* Not a joke on where anybody is from, nor on whom he leaves behind. */
    expect(text).not.toMatch(/Russian|widow|mother|child|Storm|crutch/i);
  }
});

test('what he shouted is what he shouted', () => {
  const shouts = new Set(Object.values(MATERIAL.shouts).flat().map(([, en]) => en));
  const source = REMARKS.lastWords.map(([, when]) => [...shouts].filter((last) => ['dead', 'captured', 'escaped'].some((fate) => when(man(fate), { ...quiet, last }))));
  for (const [i, said] of source.entries()) expect([REMARKS.lastWords[i][0], said.length]).toEqual([REMARKS.lastWords[i][0], 1]);
  expect(about(man('captured'), { last: 'I\'m a cook.' }).text).toBe('Says he is a cook. We gave him an onion. He is not a cook.');
  expect(about(man('dead', { how: 'other' }), { last: 'I\'m a cook.' })?.text ?? '').not.toContain('onion');
});

test('the numbers are his', () => {
  const said = new Set();
  for (let seed = 0; seed < 40; seed += 1) said.add(about(man('dead', { how: 'blast' }), { ran: 88, shots: 14, armed: true }, {}, seed).text);
  expect([...said].join('\n')).toMatch(/88 metres/);
  expect([...said].join('\n')).toMatch(/14 (times|rounds)/);
  expect([...said].join('\n')).not.toMatch(/\{|undefined|NaN/);
});

test('two men never get the same line, and none has it again in the next reports', () => {
  const deck = createDeck(null);
  for (let round = 0; round < 6; round += 1) {
    const result = hunt([man('dead', { how: 'blast' }), man('dead', { how: 'blast' })], [{ ran: 60, heard: 21 }, { ran: 60, heard: 21 }], { page: deck.page('open') });
    const keys = [...manRemarks(result, round).values()].map(({ key }) => key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(deck.resting(key)).toBe(false);
    /* The same report read once more, in whatever language, has the same lines. */
    expect([...manRemarks(result, round).values()].map(({ key }) => key)).toEqual(keys);
    deck.show(keys);
    deck.turn('open');
  }
});

test('nothing fits: nothing is said; and nobody is funny about a man shot with his hands up', () => {
  expect(about(man('dead', { how: 'other', bird: 3 }), { ran: 7 })).toBe(null);
  expect(about(man('escaped'), {})).toBe(null);
  expect(huntRemark(hunt([man('dead')]), createRng(1, 'x'))).toBe(null);
  const flat = hunt([man('dead', { surrendered: true })], [{ last: 'I\'ve got a week left.', shots: 9 }], { facts: { tree: 2 } });
  expect(manRemarks(flat, 1).size).toBe(0);
  expect(huntRemark(flat, createRng(1, 'x'))).toBe(null);
  expect(manRemarks({ people: [man('dead')] }, 1).size).toBe(0);
});

test('the hunt: trees, holes in the snow, time in the air', () => {
  const line = (facts, more) => huntRemark(hunt([man('escaped')], [], { facts, ...more }), createRng(3, 'x'))?.text;
  expect(line({ tree: 2 })).toBe('Two trees. One more and it counts as logging.');
  expect(line({ tree: 4 })).toBe('Tree number 4. The forestry office has asked for your name.');
  expect(line({ seconds: 250 })).toBe('4 minutes in the air. Some airlines serve a meal.');
  expect(line({ missed: 3 })).toBe('Missed by 3 metres. He has kept the propeller.');
  expect(line({}, { page: { turn: 2, last: () => -1, resting: () => false } })).toBe('Attempt 3. The map is getting used to you.');
});

test('nothing is called a miss that was not one', () => {
  const said = (facts) => Array.from({ length: 60 }, (_, seed) => about(man('dead', { bird: 2, how: 'other' }), {}, { facts }, seed)?.text ?? '').join(' ');
  expect(said({ missed: 9 })).toContain('The first bird missed.');
  expect(said({ missed: null, shot: 1 })).not.toContain('missed');
  const holes = (men) => huntRemark(hunt(men, [], { facts: { ground: 3 } }), createRng(1, 'x'))?.text ?? '';
  expect(holes([man('escaped')])).toContain('planted');
  expect(holes([man('dead')])).toBe('');
});

test('a man on a motorcycle has not been for a walk', () => {
  expect(about(man('escaped'), { heard: null, moved: 90 }).text).toContain('walk');
  /* Nor has one who was told to wait here. */
  expect(about(man('escaped'), { heard: null, moved: 1 })).toBe(null);
  expect(about(man('escaped'), { heard: null, moved: 90 }, { result: { vehicle: 'moto' } })).toBe(null);
});

test('a tank blown up is not a hole in the snow, and a bang beside them is not near nobody', () => {
  const line = (facts, strikes = []) => huntRemark(hunt([man('escaped')], [], { facts, result: { strikes } }), createRng(1, 'x'))?.text ?? '';
  const wreck = [{ kind: 'vehicle', casualties: [], verdict: 'destroyed', wrecks: [{ slot: 0, verdict: 'destroyed' }], things: [] }];
  expect(line({ ground: 1, metres: 2300 })).toBe('You flew 2.3 km to dig a hole.');
  expect(line({ ground: 1, metres: 2300 }, wreck)).toBe('');
  expect(line({ ground: 3 }, wreck)).toBe('');
  expect(line({ trigger: 2, missed: 40 })).toBe('Set off 2 times near nobody. The echo has complained.');
  expect(line({ trigger: 2, missed: 7 })).toBe('');
});
