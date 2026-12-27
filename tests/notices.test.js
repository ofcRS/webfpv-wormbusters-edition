/*
 * notices.test.js: one warning at a time, the important one, and hands stay
 * up on the display for as long as they are up.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect, afterEach } from 'bun:test';
import { createNotices, NOTICE_SECONDS, HANDS_SECONDS } from '../src/ui/notices.js';
import { createVoice, VOICE_SECONDS } from '../src/ui/voice.js';
import { setLang, setTable } from '../src/i18n/index.js';
import uk from '../src/i18n/uk.js';

const line = (en) => ({ ru: en, en });

afterEach(() => {
  setTable('uk', uk);
  setLang('en');
});

test('a notice shows for a while and goes', () => {
  const n = createNotices();
  expect(n.current(0)).toBe(null);
  n.push({ type: 'droneHit', id: 0, line: null }, 10);
  expect(n.current(10).text).toBe('HE HIT IT');
  expect(n.current(10 + NOTICE_SECONDS + 0.01)).toBe(null);
  n.push({ type: 'droneHit', id: 0, line: null }, 20);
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

test('one voice in eight seconds: the warning comes, the words do not', () => {
  const voice = createVoice();
  const n = createNotices(voice);
  n.push({ type: 'spotted', id: 0, line: line('bird') }, 0);
  expect(n.current(0)).toEqual({ text: '', sub: expect.stringContaining('bird') });
  voice.tick(4);
  n.push({ type: 'shout', id: 1, line: line('run') }, 4);
  expect(n.current(4)).toBe(null);
  n.push({ type: 'shot', id: 1, line: line('hold still') }, 4);
  expect(n.current(4)).toEqual({ text: 'TAKING FIRE', sub: '' });
  /* His hands are up, and there is nothing to wait for: the keys at once. */
  n.push({ type: 'surrender', id: 1, line: line('enough') }, 4.1);
  expect(n.current(5, true).text).toContain('[E] PRISONER');
  voice.tick(VOICE_SECONDS - 4);
  n.clear();
  n.push({ type: 'shout', id: 1, line: line('run') }, 8);
  expect(n.current(8).sub).toContain('run');
  /* What was not shown has not taken anybody's turn. */
  voice.tick(VOICE_SECONDS);
  n.push({ type: 'droneHit', id: 0, line: null }, 16);
  n.push({ type: 'shout', id: 1, line: line('away') }, 16.1);
  expect(voice.take()).toBe(true);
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

test('with switches on the radio the two choices go by their names', () => {
  const n = createNotices();
  n.push({ type: 'surrender', id: 0, line: null }, 0);
  const at = HANDS_SECONDS + 0.1;
  const both = n.current(at, true, { take: 'SWITCH 6 ↑', off: 'SWITCH 5 ↓' });
  expect(both.text).toBe('HANDS UP\n[SWITCH 6 ↑] PRISONER\n[SWITCH 5 ↓] SET IT OFF');
  expect(n.current(at, true, { take: 'SWITCH 6 ↑', off: 'SWITCH 5 ↓' })).toBe(both);
  expect(n.current(at, true, { take: 'SWITCH 6 ↑', off: 'F' }).text).toContain('[F] SET IT OFF');
  expect(n.current(at, true, null).text).toBe('HANDS UP  [E] PRISONER  [F] SET IT OFF');
});

test('a notice that is up when the language changes is said again, and keeps its time', () => {
  const n = createNotices();
  setTable('uk', { 'TAKING FIRE': 'СТРІЛЯЄ', 'HANDS UP': 'РУКИ ВГОРУ' });
  n.push({ type: 'shot', id: 0, line: null }, 0);
  expect(n.current(1).text).toBe('TAKING FIRE');
  setLang('uk');
  expect(n.current(1).text).toBe('СТРІЛЯЄ');
  expect(n.current(NOTICE_SECONDS + 0.01)).toBe(null);
  n.push({ type: 'surrender', id: 0, line: line('do not') }, 10);
  expect(n.current(10.1, true).text).toBe('РУКИ ВГОРУ');
  setLang('en');
  expect(n.current(10.1, true).text).toBe('HANDS UP');
});
