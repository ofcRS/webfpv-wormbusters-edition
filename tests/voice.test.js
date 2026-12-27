/*
 * voice.test.js: one of them speaks, then eight seconds of nobody.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { expect, test } from 'bun:test';
import { createVoice, VOICE_SECONDS } from '../src/ui/voice.js';

test('whoever comes first has it, the rest are not heard, and a new sortie starts fresh', () => {
  const voice = createVoice();
  expect(VOICE_SECONDS).toBe(8);
  expect([voice.take(), voice.take()]).toEqual([true, false]);
  for (let t = 0; t < 79; t += 1) voice.tick(0.1);
  expect(voice.take()).toBe(false);
  voice.tick(0.2);
  expect([voice.take(), voice.take()]).toEqual([true, false]);
  voice.clear();
  expect(voice.take()).toBe(true);
});
