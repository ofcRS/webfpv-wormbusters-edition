/*
 * touchsticks.test.js: which finger is a thumb, which one presses a button, and
 * what becomes of both when a sheet comes in between. The page is that of paper.js
 * with the little more that src/ui/touchsticks.js asks of one.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { beforeEach, expect, test } from 'bun:test';
import { openPage, find } from './paper.js';
import { createTouch, pxPerMm } from '../src/input/touch.js';
import { HELD } from '../src/ui/touchplace.js';
import { createTouchSticks } from '../src/ui/touchsticks.js';

const WIDTH = 844;
const HEIGHT = 390;
const MM = pxPerMm(WIDTH, HEIGHT);
const L = [100, 260];
const R = [745, 255];
const ALL = ['pause', 'mode', 'giveup', 'thermal', 'detonate'];

let glass;
let touch;
let sticks;
let heard;

const page = openPage();
Object.assign(page.constructor.prototype, {
  querySelector() { return new page.constructor('g'); },
  setPointerCapture() {},
  closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null; },
});
globalThis.ResizeObserver = class { observe() {} };
globalThis.getComputedStyle = () => ({});
const { createElement } = document;
document.createElement = (tag) => Object.assign(createElement(tag), { dataset: {} });

const flying = (more) => sticks.update({ live: true, drawn: true, calls: false, shown: ALL, on: [], hint: null, ...more });
/* What main.js does when a sheet comes up, or the bird is gone. */
const sheet = () => {
  touch.letGo();
  sticks.update({ live: false, drawn: false, calls: false, shown: [], on: [], hint: null });
};
const finger = (type, pointerId, [clientX, clientY], more) => glass.fire(`pointer${type}`, { pointerId, clientX, clientY, pointerType: 'touch', ...more });
const button = (name) => find(glass, 'touch-button').find((b) => b.dataset.action === name);
const at = ([x, y], right, up) => [x + right * MM, y - up * MM];

beforeEach(() => {
  glass = document.createElement('div');
  Object.assign(glass, { clientWidth: WIDTH, clientHeight: HEIGHT });
  touch = createTouch({ scale: MM });
  touch.clear({ air: true });
  heard = [];
  sticks = createTouchSticks(glass, touch, { onAction: (name) => heard.push(name), onLost: () => heard.push('lost') });
  flying();
});

test('a thumb that stays on the glass while a sheet is up has its stick again as soon as it moves', () => {
  finger('down', 1, L);
  finger('move', 1, at(L, 0, 2));
  finger('move', 1, at(L, 0, 5));
  sheet();
  flying();
  finger('move', 1, at(L, 0, 5.5));
  expect(touch.down).toBe(false);
  sheet();
  finger('move', 1, at(L, 0, 6));
  expect(touch.down).toBe(false);
  flying();
  /* It trembles: that is nobody yet. */
  finger('move', 1, at(L, 0, 6.3));
  expect(touch.down).toBe(false);
  const { throttle } = touch;
  finger('move', 1, at(L, 0, 8));
  expect(touch.thumbs.left?.id).toBe(1);
  expect(touch.throttle).toBe(throttle);
  finger('move', 1, at(L, 0, 13));
  expect(touch.throttle).toBeGreaterThan(throttle + 0.05);
  finger('up', 1, at(L, 0, 13));
  expect(touch.down).toBe(false);
  finger('move', 1, L);
  expect(touch.down).toBe(false);
});

test('a palm never gets a stick, also when the thumb beside it has gone', () => {
  finger('down', 1, R);
  finger('down', 2, [800, 370]);
  finger('down', 3, L);
  finger('up', 1, R);
  finger('move', 2, [800, 300]);
  expect(touch.thumbs.right).toBe(null);
  finger('cancel', 2, [800, 300]);
  expect(heard).toEqual([]);
  expect(touch.thumbs.left?.id).toBe(3);
});

test('a finger still on a button when the bird goes does nothing to the next one', () => {
  finger('down', 1, L, { target: button('giveup') });
  sheet();
  flying();
  finger('up', 1, L);
  expect(heard).toEqual([]);
  finger('down', 2, L, { target: button('giveup') });
  finger('up', 2, L);
  expect(heard).toEqual(['giveup']);
});

test('a finger that slides off a button was a thumb', () => {
  finger('down', 1, R, { target: button('thermal') });
  finger('move', 1, at(R, 0, 4));
  expect(touch.thumbs.right?.id).toBe(1);
  finger('up', 1, at(R, 0, 4));
  expect(heard).toEqual([]);
  expect(touch.down).toBe(false);
});

test('a finger that rests on a button was a thumb too, and has its stick again after a sheet', () => {
  const { now } = performance;
  let late = 0;
  performance.now = () => now.call(performance) + late;
  try {
    finger('down', 1, L, { target: button('giveup') });
    flying();
    expect(touch.down).toBe(false);
    late = HELD + 1;
    flying();
    expect(touch.thumbs.left?.id).toBe(1);
    sheet();
    flying();
    finger('move', 1, at(L, 0, 2));
    expect(touch.thumbs.left?.id).toBe(1);
    finger('up', 1, at(L, 0, 2));
    expect(heard).toEqual([]);
  } finally {
    performance.now = now;
  }
});

test('the system takes the fingers: said once, and none of them comes back', () => {
  finger('down', 1, L);
  finger('down', 2, R);
  finger('cancel', 1, L);
  finger('cancel', 2, R);
  finger('move', 1, at(L, 0, 9));
  expect(heard).toEqual(['lost']);
  expect(touch.down).toBe(false);
});

test('a mouse presses buttons and is nobody’s thumb', () => {
  finger('down', 1, R, { pointerType: 'mouse' });
  expect(touch.down).toBe(false);
  glass.fire('click', { target: button('mode') });
  expect(heard).toEqual(['mode']);
});
