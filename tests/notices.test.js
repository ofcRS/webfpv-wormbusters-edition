/*
 * notices.test.js: one warning at a time, the important one, and hands stay
 * up on the display for as long as they are up.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { createNotices, NOTICE_SECONDS, HANDS_SECONDS } from '../src/ui/notices.js';

const line = (en) => ({ ru: en, en });

test('a notice shows for a while and goes', () => {
  const n = createNotices();
  expect(n.current(0)).toBe(null);
  n.push({ type: 'spotted', id: 0, line: null }, 10);
  expect(n.current(10).text).toBe('HE HEARS YOU');
  expect(n.current(10 + NOTICE_SECONDS + 0.01)).toBe(null);
  n.push({ type: 'spotted', id: 0, line: null }, 20);
  n.clear();
  expect(n.current(20)).toBe(null);
});

test('a burst is one notice: the first words stay, the time runs on', () => {
  const n = createNotices();
  n.push({ type: 'shot', id: 0, line: line('one') }, 0);
  n.push({ type: 'shot', id: 0, line: line('two') }, 2);
  expect(n.current(3).sub).toContain('one');
  expect(n.current(2 + NOTICE_SECONDS + 0.01)).toBe(null);
});

test('shouting does not cover shooting, a hit covers everything', () => {
  const n = createNotices();
  n.push({ type: 'shot', id: 0, line: null }, 0);
  n.push({ type: 'shout', id: 1, line: line('run') }, 0.5);
  expect(n.current(1).text).toBe('TAKING FIRE');
  n.push({ type: 'droneHit', id: 0, line: null }, 1);
  expect(n.current(1).text).toBe('HE HIT IT');
  /* Once the first is over the next one may speak. */
  n.push({ type: 'shout', id: 1, line: line('run') }, 9);
  expect(n.current(9).sub).toContain('run');
});

test('hands up stays for as long as he does, and only then', () => {
  const n = createNotices();
  n.push({ type: 'surrender', id: 0, line: line('do not') }, 0);
  expect(n.current(0.1, false)).toBe(null);
  /* First what he says, then what can be done about it, never both. */
  expect(n.current(0.1, true)).toEqual({ text: 'HANDS UP', sub: expect.stringContaining('do not') });
  expect(n.current(HANDS_SECONDS + 0.1, true)).toEqual({ text: 'HANDS UP  [E] PRISONER  [F] SET IT OFF', sub: '' });
  expect(n.current(60, true).text).toContain('[E] PRISONER');
  n.push({ type: 'captured' }, 61);
  expect(n.current(61, false).text).toBe('HE WILL WAIT');
  expect(n.current(70, false)).toBe(null);
});
