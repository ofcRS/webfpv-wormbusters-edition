/*
 * phone.test.js: what kind of glass it is, and that nobody is told about keys
 * who has none.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { appleGlass, onGlass, pressBeside } from '../src/ui/phone.js';
import { ON_GLASS, surrenderChoice } from '../src/ui/osdformat.js';
import { iconSvg, ICONS } from '../src/ui/touchicons.js';

test('an iPad says it is a Mac, and no Mac has glass', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
  expect(appleGlass({ userAgent: mac, maxTouchPoints: 0 })).toBe('');
  expect(appleGlass({ userAgent: mac, maxTouchPoints: 5 })).toBe('ipad');
  expect(appleGlass({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)', maxTouchPoints: 5 })).toBe('iphone');
  expect(appleGlass({ userAgent: 'Mozilla/5.0 (Linux; Android 15)', maxTouchPoints: 5 })).toBe('');
});

test('a browser that cannot say has no glass', () => {
  expect(onGlass({})).toBe(false);
  expect(onGlass({ matchMedia: () => ({ matches: true }) })).toBe(true);
});

test('a button of a sheet can be pressed while the other thumb lies on the glass, and once', () => {
  const on = {};
  pressBeside({ addEventListener: (type, fn) => { on[type] = fn; } });
  let clicks = 0;
  let prevented = 0;
  const button = { click: () => { clicks += 1; }, closest: () => button };
  const paper = { closest: () => null };
  const at = (identifier, target, clientX = 0, clientY = 0) => ({ identifier, target, clientX, clientY });
  const fire = (type, touches, changedTouches, more) => on[type]({ touches, changedTouches, cancelable: true, preventDefault: () => { prevented += 1; }, ...more });
  const thumb = at(1, paper);
  const tap = (start, end = start, more = {}) => {
    fire('touchstart', [thumb, start], [start], more);
    fire('touchend', [thumb], [end]);
  };
  fire('touchstart', [thumb], [thumb]);
  tap(at(2, button));
  expect([clicks, prevented]).toEqual([1, 1]);
  /* A push of the paper is none, nor is what the sticks have taken. */
  tap(at(3, button), at(3, button, 0, 30));
  tap(at(4, button), undefined, { defaultPrevented: true });
  tap(at(5, paper));
  expect(clicks).toBe(1);
  /* One finger alone: the browser clicks. */
  fire('touchend', [], [thumb]);
  fire('touchstart', [at(6, button)], [at(6, button)]);
  fire('touchend', [], [at(6, button)]);
  expect(clicks).toBe(1);
});

test('with his hands up, two buttons say what the keys said', () => {
  expect(surrenderChoice(ON_GLASS)).toBe('HANDS UP');
  expect(surrenderChoice(null)).toContain('[E]');
});

test('the picture on paper has the dots of the one on the button', () => {
  for (const [name, rows] of Object.entries(ICONS)) {
    const area = [...iconSvg(name).matchAll(/h(\d+)v1/g)].reduce((sum, [, n]) => sum + Number(n), 0);
    expect(area).toBe(rows.join('').replaceAll('.', '').length);
  }
});
