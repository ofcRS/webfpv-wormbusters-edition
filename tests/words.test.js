/*
 * words.test.js: how much there is to read. The sheets are built as in the
 * browser, in all three languages, and what can be seen on them is counted.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { afterEach, expect, test } from 'bun:test';
import { openPage, readable, find, wordsIn } from './paper.js';
import { LANGS, setLang } from '../src/i18n/index.js';
import { createSettings } from '../src/ui/settings.js';
import { createStart } from '../src/ui/start.js';
import { createPauseMenu } from '../src/ui/pause.js';
import { createResult } from '../src/ui/result.js';
import { stillOf } from '../src/ui/still.js';
import { createLanguageMenu } from '../src/ui/flags.js';
import { LEVELS, SPECIALS, createProgress } from '../src/mission/ladder.js';
import { createDeck } from '../src/mission/deck.js';
import { createFacts, countStrikes } from '../src/mission/facts.js';
import { MATERIAL, makeFile, intelLine } from '../src/mission/dossier.js';

const START = 45;
const SHEET = 60;

const container = openPage();
afterEach(() => setLang('en'));

const shelf = () => ({ getItem: () => null, setItem: () => {}, removeItem: () => {} });

/* A hunt of these fates, and everything that could be said about it. */
function ended(fates, { seed = 1, turn = 0, still = false, shamed = false } = {}) {
  const deck = createDeck(null);
  for (let i = 0; i < turn; i += 1) deck.turn('x');
  const people = fates.map((fate, id) => ({
    id, fate, how: fate === 'dead' ? ['direct', 'blast', 'bled'][(seed + id) % 3] : null, surrendered: shamed || fate === 'captured', bird: 1 + (seed % 5), file: makeFile(seed, id, deck.page('x')),
  }));
  const list = people.map(({ id }) => ({ id, x: 0, y: 0, health: 'ok', captured: false, vehicle: null, armed: true }));
  const facts = createFacts({ list });
  const shouts = Object.values(MATERIAL.shouts).flat();
  for (const p of list) {
    if (seed % 3) facts.hear({ type: 'spotted', id: p.id, line: seed % 2 ? { en: shouts[(seed + p.id) % shouts.length][1] } : null }, 1);
    for (let n = 0; n < (seed * 7) % 15; n += 1) facts.hear({ type: 'shot', id: p.id, line: null }, 2);
    facts.frame(2);
    for (let t = 3; t < 3 + ((seed * 5) % 90); t += 1) { p.x += seed % 3; facts.frame(t); }
  }
  const strikes = [{ bird: 1, kind: 'tree', impactSpeed: 10, nearest: 3, verdict: null, casualties: still ? people.map(({ id }) => ({ id, still: { url: 'blob:x' } })) : [] }];
  const outcome = fates.every((f) => f === 'dead' || f === 'captured') ? 'cleared' : 'partial';
  return {
    outcome, kind: 'field', vehicle: null, birdsUsed: 1 + (seed % 5), birdsTotal: 6, flightTime: seed * 9, distance: 1200, people, strikes, page: deck.page('x'),
    facts: { men: Object.fromEntries(people.map(({ id }) => [id, facts.about(id)])), ...countStrikes(strikes, 1200, seed * 9) },
  };
}

test('the start of a sortie: its name, one sentence, FLY, at most 45 words in any language', () => {
  const settings = createSettings(shelf());
  const start = createStart(container, settings, {});
  const progress = createProgress(shelf());
  progress.record('standing', { cleared: true, birds: 1, seconds: 30 });
  for (const code of LANGS) {
    settings.set({ lang: code });
    for (const pace of ['quick', 'real']) {
      settings.set({ pace });
      for (const level of [...LEVELS, ...SPECIALS, ...[1, 2, 3, 4, 5, 6].map((seed) => ({ id: 'open', seed, heat: 2, light: 'night' }))]) {
        const mission = {
          brief: { kind: 'armour', count: 2, distance: 1800, bearing: 45, intel: intelLine(['field', 'trench', 'armour'][level.seed % 3], 2, level.seed, 'tank') },
          targetArea: { x: 0, y: 0, radius: 200 }, birds: { total: Infinity, used: 0 }, launch: { x: 0, y: 0, yaw: 0, air: null },
        };
        const terrain = { size: 100, seed: 1, heightAt: () => 0, trees: [], houses: [], roads: [], heights: new Float32Array(4), resolution: 2 };
        start.show({ mission, terrain, seed: 7, level, levels: LEVELS, specials: SPECIALS, progress, onLaunch() {}, onPick() {} });
        const open = find(container, 'open').at(-1);
        const text = find(open, 'paper').map(readable).join(' ');
        expect(`${code} ${pace} ${level.id} ${wordsIn(text) <= START ? 'fits' : `${wordsIn(text)}: ${text}`}`).toBe(`${code} ${pace} ${level.id} fits`);
      }
    }
  }
  start.hide();
});

test('a sheet of the report: at most 60 words, whatever happened, and so is the end of it', () => {
  const report = createResult(container);
  const most = { sheet: 0, end: 0 };
  for (const code of LANGS) {
    setLang(code);
    for (const fates of [['dead'], ['captured'], ['wounded'], ['escaped'], ['dead', 'captured'], ['dead', 'dead'], ['escaped', 'wounded'], Array(18).fill('dead')]) {
      for (let seed = 1; seed <= 40; seed += 1) {
        report.show({ result: ended(fates, { seed, turn: seed % 4, still: seed % 2 === 0, shamed: seed % 9 === 0 }), seed, level: { id: 'open' }, next: { id: 'open' }, heat: { before: 2, after: 3 } });
        const sheets = find(container, 'file').filter((sheet) => !sheet.classList.contains('roll'));
        expect(sheets.length).toBe(Math.min(2, fates.length));
        /* The others: a line each, a name and a stamp, and nothing to read. */
        const others = find(container, 'roll').flatMap((sheet) => sheet.children.at(-1).children);
        expect(others.length).toBe(Math.max(0, fates.length - 2));
        for (const line of others) if (wordsIn(readable(line)) > 6) throw new Error(`${code}: ${readable(line)}`);
        for (const sheet of [...sheets, ...find(container, 'end')]) {
          const text = readable(sheet);
          /* With what is folded away. */
          expect(sheet.textContent).not.toMatch(/undefined|null|\{/);
          if (wordsIn(text) > SHEET) throw new Error(`${code}: ${wordsIn(text)} words: ${text}`);
          const which = sheet.classList.contains('end') ? 'end' : 'sheet';
          most[which] = Math.max(most[which], wordsIn(text));
        }
      }
    }
  }
  report.hide();
  /* So that the limit is not met by showing nothing. */
  expect(most.sheet).toBeGreaterThan(20);
});

test('another language on the report of a truck: the names of the others change with it', () => {
  const report = createResult(container);
  setLang('en');
  report.show({ result: ended(Array(18).fill('dead'), { seed: 5 }), seed: 5, level: { id: 'open' }, next: { id: 'open' } });
  const names = () => find(container, 'roll').at(-1).children.at(-1).children.map((line) => line.children[0].textContent);
  expect(names().filter((name) => /[a-z]/i.test(name)).length).toBe(16);
  for (const code of ['uk', 'ru']) {
    setLang(code);
    expect(names().length).toBe(16);
    expect(names().filter((name) => /[a-z]/i.test(name))).toEqual([]);
  }
  report.hide();
});

test('the last picture of him is used when there is one, and then the thing from his pocket waits in the file', () => {
  const report = createResult(container);
  const show = (still) => {
    report.show({ result: ended(['dead'], { seed: 3, still }), seed: 3, level: { id: 'standing' }, next: null });
    const [sheet] = find(container, 'file').slice(-1);
    return { stills: find(sheet, 'still').length, evidence: find(sheet, 'evidence')[0], portrait: find(sheet, 'portrait').length };
  };
  expect(show(false)).toMatchObject({ stills: 0, portrait: 1 });
  const { stills, evidence } = show(true);
  expect(stills).toBe(1);
  expect(readable(evidence).trim()).toBe('');
  /* Not packed yet, or not his. */
  expect(stillOf({ strikes: [{ casualties: [{ id: 0, still: { url: null } }, { id: 1, still: { url: 'x' } }] }, {}] }, 0)).toBe(null);
  report.hide();
});

test('a line counts when it can be read: the file only once it has been opened', () => {
  const report = createResult(container);
  const read = [];
  const result = ended(['dead'], { seed: 5 });
  const { file } = result.people[0];
  report.show({ result, seed: 5, level: { id: 'standing' }, next: null, onRead: (lines) => read.push(...lines) });
  expect(read).toContain(file.keys[file.about]);
  expect(read).toContain(`portraits/${file.portrait}`);
  expect(read).not.toContain(file.keys.message);
  expect(report.press('KeyO')).toBe(true);
  const details = find(container, 'fold').filter((d) => d.open);
  expect(details.length).toBe(1);
  details[0].fire('toggle');
  expect(read).toContain(file.keys.message);
  const told = read.length;
  /* The same report in another language is the same report, and still open. */
  setLang('uk');
  expect(find(container, 'fold').filter((d) => d.open).length).toBe(1);
  expect(read.length).toBe(told);
  report.hide();
});

test('the pause sheet is short, and what the game is stands folded at its foot', () => {
  const settings = createSettings(shelf());
  createPauseMenu(container, { onOrders() {} }, settings).show({ device: null, pace: 'quick' });
  const sheet = find(container, 'pause-sheet')[0];
  expect(wordsIn(readable(sheet))).toBeLessThanOrEqual(START);
  const last = sheet.lastElementChild;
  expect(last.tagName).toBe('details');
  expect(last.textContent).toContain('A free game about FPV strike drones');
  expect(last.textContent).toContain('GPL');
});

test('one flag in the corner: it opens the three, and a choice, Escape or a click elsewhere closes them', () => {
  const settings = createSettings(shelf());
  settings.set({ lang: 'en' });
  const menu = createLanguageMenu(container, settings);
  const [face, list] = menu.el.children;
  const big = document.createElement('button');
  const key = (code, target) => {
    const ev = { code, target, heard: true, preventDefault() {}, stopPropagation() { ev.heard = false; }, stopImmediatePropagation() { ev.heard = false; } };
    window.fire('keydown', ev);
    return ev.heard;
  };
  expect(menu.el.hidden).toBe(true);
  menu.setVisible(true);
  expect([list.hidden, wordsIn(readable(menu.el))]).toEqual([true, 0]);
  big.focus();
  face.onclick();
  expect(list.hidden).toBe(false);
  expect(list.children.map((row) => row.textContent)).toEqual(['Українська', 'Русский', 'English']);
  /* So is every other key: R does not fly the report again behind it. */
  expect(key('KeyR', big)).toBe(false);
  /* Escape is the menu's, and after that the sheet's again. */
  expect(key('Escape', big)).toBe(false);
  expect(list.hidden).toBe(true);
  expect(document.activeElement).toBe(big);
  expect([key('Escape', big), key('Enter', big), key('Enter', face)]).toEqual([true, true, false]);
  face.onclick();
  list.children[0].onclick();
  expect([settings.values.lang, list.hidden, face.attributes['aria-label']]).toEqual(['uk', true, 'Мова: Українська']);
  face.onclick();
  window.fire('pointerdown', { target: big });
  expect(list.hidden).toBe(true);
  face.onclick();
  menu.setVisible(false);
  expect([menu.el.hidden, list.hidden]).toEqual([true, true]);
});
