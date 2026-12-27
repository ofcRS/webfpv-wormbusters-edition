/*
 * dossier.test.js: the clerk's files: enough material, the same file for the
 * same seed, no contradictions between a man's age, family and past and what
 * is written about him, and an account that fits the way the hunt ended.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import {
  makeFile, closing, intelLine, shout, lostNote, nextLine, MATERIAL, CLOSING_COUNT, HANDS_UP,
  levelWords, washerFile, operatorLine, OPERATOR, heatLine, HEAT_LINES, HEAT_MAX, PHOTO_NAMES, PAID_PHOTOS, PORTRAITS,
} from '../src/mission/dossier.js';
import { headline, howWords, strikeWords, whoWords, numberWord } from '../src/ui/words.js';
import { reportChoices } from '../src/ui/result.js';
import { LEVELS } from '../src/mission/ladder.js';
import { CHARS } from '../src/ui/osdfont.js';
import { countWords, createNextBird } from '../src/ui/nextbird.js';
import { setLang } from '../src/i18n/index.js';
import { openPage, find, readable } from './paper.js';
import { createDeck } from '../src/mission/deck.js';

const KINDS = ['field', 'treeline', 'trench', 'moto', 'van', 'armour'];
const files = [];
for (let seed = 1; seed <= 3000; seed += 1) files.push(makeFile(seed, 0), makeFile(seed, 1));
const wholeText = (f) => [f.before, f.reason, f.service, ...f.pocket, f.messageTo, f.message, f.paid, f.prisoner].join(' | ');

function result(fates, extra = {}) {
  return {
    outcome: 'cleared', kind: 'field', birdsUsed: 1, flightTime: 192, distance: 1400, strikes: [],
    people: fates.map((fate, id) => ({ id, fate, surrendered: false, how: fate === 'dead' ? 'blast' : null, bird: 1, file: makeFile(5, id) })),
    ...extra,
  };
}

test('there is enough material, and no line is written twice', () => {
  expect(MATERIAL.before.length).toBeGreaterThanOrEqual(40);
  expect(MATERIAL.reason.length).toBeGreaterThanOrEqual(40);
  expect(MATERIAL.pocket.length).toBeGreaterThanOrEqual(60);
  expect(MATERIAL.message.length).toBeGreaterThanOrEqual(40);
  expect(MATERIAL.paid.length).toBeGreaterThanOrEqual(30);
  expect(CLOSING_COUNT).toBeGreaterThanOrEqual(30);
  const intel = Object.values(MATERIAL.intel).flatMap((k) => (Array.isArray(k) ? k : [...k[1], ...k[2]]));
  expect(intel.length).toBeGreaterThanOrEqual(30);
  for (const list of [MATERIAL.before, MATERIAL.reason, MATERIAL.service, MATERIAL.pocket, MATERIAL.message, MATERIAL.paid, MATERIAL.prisoner]) {
    const texts = list.map((e) => e[e.length - 2]);
    expect(new Set(texts).size).toBe(texts.length);
  }
  expect(new Set(intel).size).toBe(intel.length);
});

test('a file is complete and the same every time', () => {
  expect(makeFile(77, 1)).toEqual(makeFile(77, 1));
  expect(makeFile(77, 0)).not.toEqual(makeFile(78, 0));
  for (const f of files) {
    /* First name and patronymic initial, never a surname. */
    expect(f.name).toMatch(/^[A-Z][a-z]+ (Yu|[A-Z])\.$/);
    expect(f.age).toBeGreaterThanOrEqual(19);
    expect(f.age).toBeLessThanOrEqual(58);
    expect(PHOTO_NAMES).toContain(f.pocketImage);
    expect(PORTRAITS).toContain(f.portrait);
    expect([null, ...PAID_PHOTOS]).toContain(f.paidImage);
    expect(f.pocket.length).toBe(2);
    expect(['before', 'reason', 'service']).toContain(f.about);
    expect([f.keys.reason, f.keys.pocket, f.keys.paid]).toEqual([f.reason, f.pocket, f.paid]);
    for (const key of ['region', 'family', 'before', 'reason', 'service', 'messageTo', 'message', 'paid', 'prisoner']) {
      expect(typeof f[key]).toBe('string');
      expect(f[key].length).toBeGreaterThan(0);
    }
  }
});

test('every line written can be reached', () => {
  const seen = new Set(files.flatMap((f) => [f.before, f.reason, f.service, ...f.pocket, f.message, f.paid, f.prisoner]));
  const dead = [MATERIAL.before, MATERIAL.reason, MATERIAL.service, MATERIAL.pocket, MATERIAL.message, MATERIAL.paid, MATERIAL.prisoner]
    .flat().map((e) => e[e.length - 2]).filter((t) => !seen.has(t));
  expect(dead).toEqual([]);
});

test('nothing in a file contradicts the family on it', () => {
  for (const f of files) {
    const text = wholeText(f);
    const child = /(Daughter|Son), (\d+)\./.exec(f.family);
    if (/his wife|the widow|two widows|mother-in-law/i.test(text)) expect(f.family).toContain('Wife.');
    if (/ex-wife|new locks/i.test(text)) expect(f.family).toContain('Divorced.');
    if (/his mother(?!-)/i.test(text)) expect(f.family).toContain('Mother.');
    if (/his daughter/i.test(text)) expect(child?.[1]).toBe('Daughter');
    if (/to his son|for his son/i.test(text)) expect(child?.[1]).toBe('Son');
    if (/grandad|grandchildren|granddaughter/i.test(text)) expect(f.family).toContain('Grandchildren');
    if (f.family.includes('Grandchildren')) expect(f.age).toBeGreaterThanOrEqual(45);
    if (child) expect(f.age - Number(child[2])).toBeGreaterThanOrEqual(18);
    if (f.pocketImage === 'drawing') {
      expect(child?.[1]).toBe('Daughter');
      expect(Number(child[2])).toBeLessThanOrEqual(10);
    }
    /* The photograph from the family's kitchen goes with the meat grinder. */
    expect(f.paid.startsWith('Meat grinder')).toBe(f.paidImage === 'gift');
    /* His face is of his age. */
    const [kind] = f.portrait.split('-');
    if (kind !== 'zone') expect(kind).toBe(f.age < 28 ? 'young' : f.age < 44 ? 'mid' : 'old');
  }
});

test('prison, pardons and prison work belong to the same men', () => {
  const colony = /colony|fraud|burglary|remand|manslaughter|bribery|cash machine/i;
  for (const f of files) {
    if (/pardon|barrack|parole|penal assault|prison service/i.test(wholeText(f))) expect(f.before).toMatch(colony);
    if (colony.test(f.before)) expect(f.pocketImage).not.toBe('keys');
    expect(f.portrait.startsWith('zone')).toBe(colony.test(f.before));
  }
});

test('an answer needs its question', () => {
  const pairs = [
    [/tiler|bathroom is finished|tile sample|drawn us the bathroom/i, /bathroom/i],
    [/vitya came|to uncle vitya|from uncle vitya/i, /uncle vitya, who/i],
    [/the roof is done|not dark green/i, /the roof\./i],
    [/the horse has still/i, /a horse/i],
    [/major, not sent|right about the onions/i, /major about onions/i],
    [/he gets one spoon|the neighbour has the cat/i, /the same cat/i],
  ];
  for (const f of files) {
    const text = wholeText(f);
    for (const [answer, question] of pairs) if (answer.test(text)) expect(text).toMatch(question);
  }
});

test('one file does not say two things about the same man', () => {
  const never = [
    [/^Asked for a loan/, /loan schedule|calls, all from one bank|the bank has it|last six messages|the borrower|insurance against/i, /^(Car loan|Three small|Kept pigs)/],
    [/On remand/, /pardon|parole|sentence|release certificate|barrack/i],
    [/Colony librarian/, /to the colony librarian/i],
    [/Leave approved/, /leave application/i],
    [/His wife said he would never/, /wife of (nine|eleven) days/i],
    [/His brother signed first/, /form for himself/i],
    [/colony|fraud|burglary|remand|manslaughter|bribery|cash machine/i, /petrol receipt|bus pass|coffee card|fishing licence|supermarket trolley|student card/i],
  ];
  for (const f of files) {
    const text = wholeText(f);
    for (const [said, denied, unless] of never) {
      const has = [f.before, f.reason, f.service].some((line) => said.test(line));
      if (has && !(unless && unless.test(f.before))) expect(text.replace(f.before, '')).not.toMatch(denied);
    }
    /* A real gift scheme was run there. */
    expect(f.region).not.toContain('Murmansk');
  }
});

test('men with debts and men with pardons do not all get the same ending', () => {
  for (const reason of [/^(Car loan|Three small loans|A chainsaw)/, /pardon/i]) {
    const pairs = new Map();
    const of = files.filter((f) => reason.test(f.reason));
    for (const f of of) pairs.set(f.message + f.paid, (pairs.get(f.message + f.paid) ?? 0) + 1);
    expect(of.length).toBeGreaterThan(100);
    expect(Math.max(...pairs.values()) / of.length).toBeLessThan(0.15);
  }
});

test('two men of one hunt share no line, no name and no photograph', () => {
  for (let i = 0; i < files.length; i += 2) {
    const [a, b] = [files[i], files[i + 1]];
    const lines = (f) => [f.name.split(' ')[0], f.region, f.before, f.reason, f.service, ...f.pocket, f.message, f.paid, f.prisoner, f.pocketImage, f.portrait];
    const first = new Set(lines(a));
    expect(lines(b).filter((l) => first.has(l))).toEqual([]);
  }
});

test('flown again there is another man in the same place, and nothing he has on him has been read before', () => {
  const deck = createDeck(null);
  const seen = new Set();
  const names = new Set();
  for (let turn = 0; turn < 6; turn += 1) {
    const page = deck.page('two');
    for (const id of [0, 1]) {
      const f = makeFile(12, id, page);
      expect(makeFile(12, id, page)).toEqual(f);
      names.add(f.name);
      const lines = [f.keys.before, f.keys.reason, f.keys.service, ...f.keys.pocket, f.keys.message, f.keys.paid];
      expect(lines.filter((l) => seen.has(l))).toEqual([]);
      for (const l of lines) seen.add(l);
      deck.show([...lines, `portraits/${f.portrait}`, `pockets/${f.pocketImage}`]);
    }
    deck.turn('two');
  }
  expect(names.size).toBeGreaterThan(9);
});

test('a truck full of men gets by with the lines there are', () => {
  for (const seed of [1, 2, 3]) {
    const men = Array.from({ length: 18 }, (_, id) => makeFile(seed, id));
    for (const f of men) expect(JSON.stringify(f)).not.toContain('undefined');
    expect(new Set(men.map((f) => f.portrait)).size).toBeGreaterThan(8);
  }
});

test('the last line is not one of the last reports\', and then rather none', () => {
  const deck = createDeck(null);
  const lines = [];
  for (let n = 0; n < 40; n += 1) {
    const { line, key } = closing(result(['escaped', 'escaped'], { outcome: 'abandoned' }), 100 + n, deck.page('open'));
    expect(line).toBe(key);
    deck.show([key]);
    deck.turn('open');
    lines.push(line);
  }
  expect(lines).toContain('');
  lines.forEach((line, i) => { if (line) expect(lines.slice(i + 1, i + 12)).not.toContain(line); });
});

test('ten hunts do not repeat a file', () => {
  const of = (seed) => [0, 1].map((id) => wholeText(makeFile(seed, id)));
  const texts = Array.from({ length: 10 }, (_, i) => of(1000 + i)).flat();
  expect(new Set(texts).size).toBe(20);
});

test('a man killed with his hands up gets one flat line and no joke', () => {
  expect(HANDS_UP).toBe('He had put his hands up.');
  const flat = new Set();
  for (let seed = 1; seed <= 200; seed += 1) {
    const r = result(['dead', 'dead']);
    r.people[1].surrendered = true;
    const c = closing(r, seed);
    flat.add(c.line);
    expect(c.ledger.map(([k]) => k)).toEqual(['Drones, 1 at $430', 'Flying time', 'Dead', 'Of these, surrendering']);
    expect(nextLine({ bird: 1, kind: 'trigger' }, [{ health: 'dead', surrendered: true }, { health: 'ok' }], seed)).toBe('');
  }
  expect([...flat].sort()).toEqual(['End of report.', 'No further entries.', 'Report filed.']);
});

test('the account adds up and fits the ending', () => {
  const two = closing(result(['dead', 'dead'], { birdsUsed: 2 }), 3);
  expect(two.ledger[0]).toEqual(['Drones, 2 at $430', '$860']);
  expect(two.ledger[1]).toEqual(['Per man, ours', '$430']);
  for (let seed = 1; seed <= 300; seed += 1) {
    for (const fates of [['dead'], ['escaped'], ['wounded'], ['captured'], ['dead', 'dead'], ['dead', 'escaped'], ['dead', 'wounded'], ['captured', 'dead'], ['captured', 'captured'], ['captured', 'escaped'], ['escaped', 'escaped']]) {
      for (const kind of KINDS) {
        const none = !fates.includes('dead') && !fates.includes('captured');
        const c = closing(result(fates, { kind, birdsUsed: 1 + (seed % 3), outcome: none ? 'nothing' : 'cleared' }), seed);
        expect(c.line.length).toBeGreaterThan(5);
        expect(c.line).not.toContain('undefined');
        expect(c.ledger.length).toBeLessThanOrEqual(6);
        expect(c.ledger.length).toBeGreaterThanOrEqual(4);
        expect(c.ledger.flat().join(' ')).not.toMatch(/undefined|NaN|Infinity/);
        if (!fates.includes('captured')) expect(c.line).not.toMatch(/feed|breakfast|stove|exchange/);
        if (!fates.includes('dead')) expect(c.line).not.toMatch(/widow|next door|bury/);
      }
    }
  }
  const left = closing(result(['escaped', 'escaped'], { outcome: 'abandoned', birdsUsed: 0 }), 9);
  expect(left.ledger[0]).toEqual(['Drones', 'none']);
}, 30000);

test('two men are counted as two, and a carrier is not priced as a tank', () => {
  const lines = { one: new Set(), two: new Set() };
  for (let seed = 1; seed <= 300; seed += 1) {
    expect(closing(result(['captured', 'captured']), seed).ledger).toContainEqual(['Points, had they been dead', '24']);
    expect(closing(result(['captured']), seed).ledger).toContainEqual(['Points, had he been dead', '12']);
    lines.one.add(closing(result(['wounded'], { outcome: 'partial' }), seed).line);
    lines.two.add(closing(result(['wounded', 'wounded'], { outcome: 'partial' }), seed).line);
    const wreck = (vehicle) => closing(result(['dead', 'dead'], { kind: 'armour', vehicle, strikes: [{ verdict: 'destroyed' }] }), seed).ledger.flat().join(' ');
    expect(wreck('tank')).toContain('$3,000,000');
    expect(wreck('apc')).toContain('BTR-82A');
    expect(wreck('apc')).not.toContain('3,000,000');
    expect(intelLine('armour', 2, seed, 'apc')).not.toMatch(/million|fence|garage/);
  }
  expect([...lines.one].join()).toContain('He is still out there.');
  expect([...lines.two].join()).toContain('They are still out there.');
  expect([...lines.two].join()).not.toContain('He is still out there.');
});

test('a man alone does not talk to the other one', () => {
  const said = (company) => {
    const out = new Set();
    for (const type of ['spotted', 'shot', 'droneHit', 'dismount', 'shout']) for (let n = 0; n < 40; n += 1) out.add(shout(type, 4, n, company).en);
    return out;
  };
  const toSomebody = ['Hear that?', 'Is it one of ours?', 'Don\'t run.', 'Not towards me.', 'Got it. Did you see?', 'Split up.'];
  for (const line of toSomebody) {
    expect(said(1).has(line)).toBe(false);
    expect(said(2).has(line)).toBe(true);
  }
  expect(said(1).has('I\'m not here.')).toBe(true);
  expect(said(2).has('I\'m not here.')).toBe(false);
});

test('intelligence knows how many there are', () => {
  for (let seed = 1; seed <= 400; seed += 1) {
    for (const kind of KINDS) {
      for (const count of [1, 2]) {
        if (count === 1 && ['moto', 'van', 'armour'].includes(kind)) continue;
        const line = intelLine(kind, count, seed);
        expect(line).toBe(intelLine(kind, count, seed));
        if (count === 1) expect(line).not.toMatch(/\b(two|they|both)\b/i);
        else expect(line).not.toMatch(/\b(one man|he has|he is)\b/i);
      }
    }
  }
});

test('shouts come in both languages and do not repeat at once', () => {
  for (const type of ['spotted', 'driven', 'shot', 'droneHit', 'surrender', 'died', 'dismount', 'shout', 'something else']) {
    for (let i = 0; i < 60; i += 1) {
      const [n, company] = [i >> 1, 1 + (i % 2)];
      const s = shout(type, 4, n, company);
      expect(s.ru).toMatch(/^[А-ЯЁ][а-яёА-ЯЁ ,.?-]+$/);
      expect(s.en).toMatch(/^[A-Z][A-Za-z ,.?']+$/);
      expect(shout(type, 4, n + 1, company).ru).not.toBe(s.ru);
    }
  }
});

test('the clerk does not raise his voice', () => {
  /* What people type is their own business: messages are left out. */
  const texts = [
    ...[MATERIAL.before, MATERIAL.reason, MATERIAL.service, MATERIAL.pocket, MATERIAL.paid, MATERIAL.prisoner].flat().map((e) => e[e.length - 2]),
    ...Object.values(MATERIAL.lost).flat(), JSON.stringify(MATERIAL.intel),
  ];
  for (const t of texts) expect(t).not.toMatch(/[!\u2013\u2014]/);
});

test('men who got away, and the wait for the next bird', () => {
  for (let seed = 1; seed < 50; seed += 1) {
    for (const fate of ['escaped', 'wounded']) expect(lostNote(fate, seed, 0)).not.toBe(lostNote(fate, seed, 1));
    const ok = { health: 'ok' };
    for (const cause of ['ground', 'tree', 'house', 'shot', 'trigger', 'vehicle', 'person', undefined]) {
      expect(nextLine({ bird: 1, cause, kind: cause, nearest: { distance: 80 } }, [ok], seed).length).toBeGreaterThan(5);
    }
    expect(nextLine(null, [ok], seed).length).toBeGreaterThan(5);
    expect(nextLine({ bird: 1, kind: 'ground', nearest: 6 }, [ok], seed)).toMatch(/hearing|felt|patting/);
  }
});

test('the short words on the paper screens', () => {
  const men = (...fates) => ({ outcome: 'partial', people: fates.map((fate) => ({ fate })) });
  expect(headline(men('dead'))).toBe('HE IS DEAD');
  expect(headline(men('dead', 'captured'))).toBe('ONE DEAD, ONE TAKEN');
  expect(headline(men('dead', 'escaped'))).toBe('ONE DEAD');
  expect(headline(men('wounded', 'escaped'))).toBe('SOMEBODY IS HURT');
  expect(headline({ ...men('escaped', 'escaped'), outcome: 'abandoned' })).toBe('YOU LEFT');
  expect(headline({ ...men('escaped'), outcome: 'nothing' })).toBe('NOBODY');

  expect(howWords({ fate: 'dead', how: 'direct', bird: 2, surrendered: false })).toBe('Bird 2. It hit him.');
  /* Hands up: the number and nothing else. */
  expect(howWords({ fate: 'dead', how: 'direct', bird: 2, surrendered: true })).toBe('Bird 2.');
  expect(howWords({ fate: 'escaped', how: null, bird: null })).toBe('None.');

  expect(strikeWords({ kind: 'ground', nearest: 9.2, impactSpeed: 14 })).toBe('field, 9 m off');
  expect(strikeWords({ kind: 'person', nearest: 0.4, impactSpeed: 17.2 })).toBe('him, 17 m/s');
  expect(strikeWords({ kind: 'vehicle', where: 'engine deck', verdict: 'destroyed', impactSpeed: 20 })).toBe('engine deck, destroyed, 20 m/s');
  expect(strikeWords({ kind: 'left', nearest: 300, impactSpeed: 0 })).toBe('given up');
  expect(strikeWords({ kind: 'trigger', nearest: null, impactSpeed: 0 })).toBe('air');

  expect(whoWords('field', 1)).toBe('One man, on foot');
  expect(whoWords('van', 2)).toBe('Two men, one UAZ van');
  expect(countWords([{ health: 'ok' }])).toBe('He is still there.');
  expect(countWords([])).toBe('It is still there.');
  expect(numberWord(Infinity)).toBe('as many as it takes');
  expect(headline({ kind: 'washer', outcome: 'cleared', people: [] })).toBe('IT IS DEAD');
  expect(countWords([{ health: 'dead' }, { health: 'wounded' }])).toBe('One dead. One crawling.');
  expect(countWords([{ health: 'ok', captured: true }, { health: 'ok' }])).toBe('One taken. One left.');
});

test('every sortie has a title, an order and one new thing, in the clerk\'s voice', () => {
  const all = [...LEVELS.map((l) => l.id), 'open'].map(levelWords);
  expect(new Set(all).size).toBe(LEVELS.length + 1);
  expect(levelWords('no such thing')).toBe(levelWords('open'));
  for (const w of all) {
    /* The coupon is narrow, and the order is one breath. */
    expect(w.title.length).toBeLessThanOrEqual(16);
    expect(w.order.length).toBeLessThanOrEqual(85);
    expect(w.adds.length).toBeLessThanOrEqual(45);
    for (const text of [w.title, w.order, w.adds]) expect(text).not.toMatch(/[!\u2013\u2014]/);
  }
});

test('the washing machine has a file, an account and an ending', () => {
  const lines = new Set();
  for (let seed = 1; seed <= 200; seed += 1) {
    const f = washerFile(seed);
    expect(f).toEqual(washerFile(seed));
    expect(new Set(f.pocket).size).toBe(2);
    expect(JSON.stringify(f)).not.toMatch(/undefined|[!\u2013\u2014]/);
    const r = { outcome: 'cleared', kind: 'washer', birdsUsed: 1 + (seed % 4), flightTime: 41, people: [], strikes: [] };
    const c = closing(r, seed);
    lines.add(c.line);
    expect(c.ledger).toContainEqual(['Same money elsewhere', r.birdsUsed === 1 ? 'a washing machine' : `${r.birdsUsed} washing machines`]);
    expect(c.ledger[0][1]).toBe(`$${(430 * r.birdsUsed).toLocaleString('en-US')}`);
    expect(closing({ ...r, outcome: 'abandoned', birdsUsed: 0 }, seed).ledger[0]).toEqual(['Drones', 'none']);
    expect(intelLine('washer', 0, seed)).toContain('washing machine');
  }
  expect(lines.size).toBe(4);
});

test('the washing machine\'s file is one story: the mitten is asked about where it is, and one dryer is enough', () => {
  const { seed } = LEVELS[0];
  const first = washerFile(seed);
  expect(first.pocket[0]).toMatch(/mitten/);
  expect(first.paid).toMatch(/mitten/);
  const sheets = new Set();
  for (let again = 0; again < 60; again += 1) {
    const f = washerFile(seed, again);
    sheets.add(JSON.stringify(f));
    expect(f.pocket.some((t) => /mitten/.test(t))).toBe(/mitten/.test(f.paid));
    expect(f.paid).not.toMatch(/dryer/);
    expect(new Set(f.pocket).size).toBe(2);
    /* She has been told, so somebody does ring. */
    const { line } = closing({ outcome: 'cleared', kind: 'washer', birdsUsed: 1, flightTime: 9, people: [], strikes: [] }, 1 + again);
    expect(line).not.toMatch(/ring/);
  }
  /* A retry has something new to read. */
  expect(sheets.size).toBeGreaterThan(20);
});

test('the operator says eight words at most, all of which can be drawn', () => {
  for (const [situation, pools] of Object.entries(OPERATOR)) {
    for (const line of pools.flat()) {
      expect(line.split(/\s+/).length).toBeLessThanOrEqual(8);
      for (const ch of line.toUpperCase()) if (ch !== ' ') expect(`${ch} ${CHARS.includes(ch)}`).toBe(`${ch} true`);
      expect(line).not.toContain('!');
    }
    const said = new Set();
    for (let n = 0; n < pools[0].length; n += 1) said.add(operatorLine(situation, 4, n));
    expect(said.size).toBe(pools[0].length);
    /* Whatever is said of a washing machine is not said of a him. */
    for (const line of pools[1] ?? []) expect(line).not.toMatch(/\b(he|him|his)\b/i);
  }
  expect(operatorLine('juggling', 1)).toBe('');
  expect(operatorLine('seen', 1, 0, true)).not.toMatch(/\bhe\b/i);
});

test('heat goes up, down or nowhere, in one short line', () => {
  for (let seed = 1; seed < 30; seed += 1) {
    expect(heatLine(2, 3, seed)).toMatch(/^Heat up, 3 of 5\. /);
    expect(heatLine(4, 2, seed)).toMatch(/^Heat down, 2 of 5\. /);
    expect(HEAT_LINES.top.some((l) => heatLine(HEAT_MAX, HEAT_MAX, seed).endsWith(l))).toBe(true);
    expect(HEAT_LINES.none.some((l) => heatLine(0, 0, seed).endsWith(l))).toBe(true);
  }
});

test('the report offers the way on that makes sense', () => {
  const offered = (o) => reportChoices(o).map((c) => `${c.label}:${c.codes.join('+')}`);
  expect(offered({ outcome: 'cleared' })).toEqual(['NEXT:Enter', 'RETRY:KeyR']);
  expect(offered({ outcome: 'nothing' })).toEqual(['RETRY:Enter+KeyR']);
  expect(offered({ outcome: 'partial', offerSkip: true })).toEqual(['RETRY:Enter+KeyR', 'SKIP:KeyN']);
  expect(offered({ outcome: 'nothing', open: true })).toEqual(['NEXT:Enter', 'RETRY:KeyR']);
  /* Cleared some other day and failed now: nobody has to do it again. */
  expect(offered({ outcome: 'nothing', done: true })).toEqual(['RETRY:Enter+KeyR', 'NEXT:KeyN']);
  expect(offered({ outcome: 'nothing', done: true, offerSkip: true })).toEqual(['RETRY:Enter+KeyR', 'NEXT:KeyN']);
});

test('the last line says nothing that was not so', () => {
  const said = (fates, extra) => {
    const out = new Set();
    for (let seed = 1; seed <= 300; seed += 1) out.add(closing(result(fates, extra), seed).line);
    return [...out].join(' ');
  };
  const three = ['dead', 'dead', 'dead'];
  expect(said(three, { vehicle: 'truck' })).toContain('The driver');
  expect(said(three, { vehicle: null })).not.toContain('The driver');
  /* One of them has to have been left to see it. */
  const two = (first, second) => said(['dead', 'dead'], { birdsUsed: 3, people: result(['dead', 'dead']).people.map((p, i) => ({ ...p, bird: [first, second][i] })) });
  expect(two(1, 3)).toContain('The second one saw the first one.');
  expect(two(3, 3)).not.toContain('The second one saw the first one.');
  const nothing = (...kinds) => said(['escaped'], { outcome: 'nothing', birdsUsed: kinds.length, strikes: kinds.map((kind) => ({ kind })) });
  expect(nothing('ground', 'tree', 'ground')).toContain('The snow was hit');
  expect(nothing('ground', 'tree', 'left')).not.toContain('The snow was hit');
});

test('the slip between two birds: nobody left, a thing struck, rubber', () => {
  const [dead, ok] = [{ health: 'dead' }, { health: 'ok' }];
  /* The men are done and the gnome still stands. */
  expect(countWords([dead, dead])).toBe('Two dead. It is still there.');
  for (let seed = 1; seed < 30; seed += 1) {
    expect(nextLine({ bird: 1, kind: 'vehicle' }, [dead, dead], seed)).toBe('');
    /* Not the field: it hit something, and there is no line for that. */
    expect(nextLine({ bird: 1, kind: 'prop', nearest: 40 }, [ok], seed)).toBe('');
    expect(nextLine({ bird: 1, kind: 'prop', nearest: 5 }, [ok], seed)).toMatch(/hearing|felt|patting/);
    /* Nothing went off. */
    expect(nextLine({ bird: 1, kind: 'prop', nearest: 5, dud: true }, [ok], seed)).toBe('');
    expect(nextLine({ bird: 1, kind: 'left', nearest: 5 }, [ok], seed)).toMatch(/^(You put it down|That one was fine)/);
  }
});

test('the button of the slip leaves whoever is there to be left', () => {
  const container = openPage();
  const slip = createNextBird(container);
  const button = (people, extra = {}) => {
    slip.show({ mission: { birds: { used: 1, total: 4 }, lastStrike: { bird: 1, kind: 'ground' }, asksForThings: false, tally: null, ...extra }, people, seed: 1, onLaunch() {}, onAbandon() {} });
    return readable(find(container, 'quiet')[0]).replace(/ R$/, '').trim();
  };
  expect(button([{ health: 'ok' }])).toBe('LEAVE HIM');
  expect(button([{ health: 'ok' }, { health: 'wounded' }])).toBe('LEAVE THEM');
  expect(button([{ health: 'dead' }, { health: 'dead' }])).toBe('LEAVE IT');
  expect(button([])).toBe('LEAVE IT');
  setLang('uk');
  /* The washing machine is a she there, and a flag and a lorry are not. */
  const washer = button([]);
  expect(button([{ health: 'dead' }])).not.toBe(washer);
  expect(button([{ health: 'ok' }], { asksForThings: true, tally: { out: 1, enough: 5 } })).not.toBe(washer);
  setLang('en');
  slip.hide();
});
