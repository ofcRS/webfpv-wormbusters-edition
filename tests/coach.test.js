/*
 * coach.test.js: the prompts: one at a time, eight words at most, only for
 * somebody who has not done the thing, and never again once he has.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import { createPrompts, promptWords, approachOf, PROMPT_IDS } from '../src/ui/coach.js';
import { CHARS } from '../src/ui/osdfont.js';
import { ICONS } from '../src/ui/touchicons.js';
import { HOVER_THROTTLE } from '../src/input/keyboard.js';

function memoryStorage() {
  const data = {};
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}
const AIR = {
  mode: 'ASSISTED', source: 'keyboard', sticks: { roll: 0, pitch: 0, yaw: 0, throttle: 0.5 }, level: 'footprints',
  canLock: false, holding: false, distance: 90, handsUp: false, dark: false, thermal: false,
};
/* On a line that passes well over him, in some seconds. */
const HIGH = { approach: { seconds: 6, side: 0, over: 9 } };
/* Run for some seconds at 50 frames each; the last prompt. */
function run(prompts, now, seconds) {
  let last = null;
  for (let i = 0; i < seconds * 50; i += 1) last = prompts.update({ ...AIR, ...now }, 0.02);
  return last;
}
const hold = (prompts, code, seconds, now = {}) => {
  prompts.key(code, true);
  const p = run(prompts, now, seconds);
  prompts.key(code, false);
  return p;
};

test('a beginner is told to fly, then to turn, then to mind his height, then nothing', () => {
  const p = createPrompts(memoryStorage());
  expect(p.update(AIR, 0.02)).toBe(null);
  expect(promptWords(run(p, {}, 0.6))).toBe('ARROWS  FLY');
  expect(promptWords(hold(p, 'ArrowUp', 0.4))).toBe('ARROWS  FLY');
  hold(p, 'ArrowLeft', 0.3);
  expect(p.knows('fly')).toBe(true);
  expect(promptWords(run(p, HIGH, 0.7))).toBe('A D  TURN');
  hold(p, 'KeyD', 0.5);
  expect(promptWords(run(p, HIGH, 1))).toBe('W S  UP AND DOWN');
  hold(p, 'KeyS', 0.6);
  expect(run(p, HIGH, 5)).toBe(null);
});

test('the height keys come up only when height is what is wrong', () => {
  const p = createPrompts(memoryStorage());
  hold(p, 'ArrowUp', 1);
  hold(p, 'KeyA', 1);
  expect(run(p, {}, 5)).toBe(null);
  expect(run(p, { approach: { seconds: 5, side: 0, over: 1 } }, 5)).toBe(null);
  expect(run(p, { approach: { seconds: 5, side: 0, over: -7 } }, 2).id).toBe('climb');
});

test('while the bird hangs there waiting, what it waits for stays on the screen', () => {
  const p = createPrompts(memoryStorage());
  const now = { level: 'whitegoods', mode: 'ANGLE', bearing: 0.02 };
  expect(run(p, { ...now, waiting: true }, 60).id).toBe('fly');
  expect(run(p, { ...now, waiting: false }, 20)).toBe(null);
});

test('the first two sorties need one key, and only that one is asked for', () => {
  for (const [level, words] of [['whitegoods', '↑  FLY INTO IT'], ['standing', '↑  FLY INTO HIM']]) {
    const p = createPrompts(memoryStorage());
    const now = { level, mode: 'ANGLE', waiting: true, bearing: 0.02 };
    expect(promptWords(run(p, now, 1))).toBe(words);
    hold(p, 'ArrowUp', 1, { ...now, waiting: false });
    /* On the way in he is told nothing, not even with the line a little off. */
    expect(run(p, { ...now, ...HIGH, waiting: false }, 6)).toBe(null);
    /* The bird that hangs there waiting says what for, every time. */
    p.newBird();
    expect(promptWords(run(p, now, 1))).toBe(words);
    /* Once one has missed, height is a lesson here too. */
    expect(run(p, { ...now, ...HIGH, waiting: false, lost: 1 }, 2).id).toBe('climb');
  }
});

test('the way is behind him: the one key that turns there, at once', () => {
  const p = createPrompts(memoryStorage());
  hold(p, 'ArrowUp', 1);
  expect(promptWords(run(p, { ...HIGH, bearing: 2.6 }, 0.4))).toBe('A  TURN');
  expect(promptWords(run(p, { ...HIGH, bearing: -1.1 }, 0.4))).toBe('D  TURN');
  /* Ahead, there is no reason to learn it. */
  expect(run(p, { bearing: 0.1 }, 6)).toBe(null);
});

test('whoever does it unasked is never told', () => {
  const p = createPrompts(memoryStorage());
  p.key('ArrowUp', true);
  p.key('KeyW', true);
  p.key('KeyA', true);
  let told = 0;
  for (let i = 0; i < 100; i += 1) if (p.update(AIR, 0.02)) told += 1;
  /* The first prompt is up for the tenth of a second it takes. */
  expect(told).toBeLessThan(8);
  expect(['fly', 'climb', 'turn'].every(p.knows)).toBe(true);
});

test('the lock comes before the lessons, and is learnt by using it', () => {
  const p = createPrompts(memoryStorage());
  run(p, {}, 1);
  expect(promptWords(run(p, { canLock: true }, 0.3))).toBe('SPACE  HOLD. IT KNOWS THE WAY');
  /* It stays while he is on the way, until it is clear that he has got it. */
  expect(run(p, { canLock: true, holding: true }, 0.4).id).toBe('hold');
  expect(run(p, { canLock: true, holding: true }, 0.5)?.id).not.toBe('hold');
  expect(p.knows('hold')).toBe(true);
});

test('what was learnt is remembered, what was not is asked again with the next bird', () => {
  const storage = memoryStorage();
  const p = createPrompts(storage);
  hold(p, 'ArrowUp', 1);
  const next = createPrompts(storage);
  expect(next.knows('fly')).toBe(true);
  expect(promptWords(run(next, HIGH, 2))).toBe('A D  TURN');
  /* Nobody answers: it gives up, and so does the one after it. */
  expect(run(next, HIGH, 30)).toBe(null);
  next.newBird();
  expect(promptWords(run(next, HIGH, 2))).toBe('A D  TURN');
  next.forget();
  expect(next.knows('fly')).toBe(false);
  expect(Object.keys(storage.data)).toEqual([]);
});

test('setting it off, the thermal picture and taking him, each when it is possible', () => {
  const p = createPrompts(memoryStorage());
  for (const [code, s] of [['ArrowUp', 1], ['KeyW', 1], ['KeyA', 1]]) hold(p, code, s);
  expect(run(p, { distance: 30 }, 3)).toBe(null);
  expect(promptWords(run(p, { distance: 4 }, 1))).toBe('F  SET IT OFF');
  expect(run(p, { distance: null }, 1)).toBe(null);
  expect(promptWords(run(p, { level: 'warm' }, 5))).toBe('T  THERMAL. HE IS WARM');
  p.key('KeyT', true);
  expect(run(p, { level: 'warm' }, 5)).toBe(null);
  /* E before anybody has put his hands up teaches nothing. */
  p.key('KeyE', true);
  p.key('KeyE', false);
  expect(run(p, { handsUp: true }, 1)).toBe(null);
  expect(promptWords(run(p, { handsUp: true, distance: 4 }, 2))).toBe('E  TAKE HIM PRISONER');
  /* The hunt may end on the very key press, so it counts at once. */
  p.key('KeyE', true);
  expect(p.knows('take')).toBe(true);
});

test('the trigger is asked for in time to find it, on a line that goes by him', () => {
  const p = createPrompts(memoryStorage());
  hold(p, 'ArrowUp', 1);
  const pass = (seconds, over) => ({ distance: 15 * seconds, approach: { seconds, side: 0.5, over }, bearing: 0 });
  expect(run(p, pass(2, 3), 0.1)).toBe(null);
  expect(run(p, pass(0.6, 3), 0.02).id).toBe('trigger');
  /* The line changes at once: it is still there long enough to be read. */
  expect(run(p, pass(0.6, 20), 0.2).id).toBe('trigger');
  expect(run(p, pass(0.6, 20), 0.3)).toBe(null);
  /* Straight at him there is nothing to press; far over his head, no use. */
  expect(run(p, pass(0.6, 0.2), 0.1)).toBe(null);
  expect(run(p, pass(0.6, 20), 0.1)).toBe(null);
  expect(run(p, pass(0.3, 0.2), 0.1).id).toBe('trigger');
});

test('nobody is told to set it off where that does nothing', () => {
  const p = createPrompts(memoryStorage());
  hold(p, 'ArrowUp', 1);
  const by = { distance: 5, approach: { seconds: 0.4, side: 4.8, over: 0 }, bearing: 0 };
  expect(run(p, { ...by, reach: 3 }, 0.5)).toBe(null);
  expect(run(p, { ...by, distance: 9, approach: { ...by.approach, side: 7.5 }, reach: 6.6 }, 0.5)).toBe(null);
  expect(run(p, { ...by, reach: 5.1 }, 0.5).id).toBe('trigger');
});

test('of something that drives, where it will be then', () => {
  const van = { x: 20, y: 0, z: 1, vx: 0, vy: 5 };
  const a = approachOf({ pos: { x: 0, y: 0, z: 1 }, vel: { x: 10, y: 0, z: 0 } }, van);
  expect(a.side).toBeGreaterThan(8);
  expect(approachOf({ pos: { x: 0, y: 0, z: 1 }, vel: { x: 10, y: 5, z: 0 } }, van).side).toBeCloseTo(0);
});

test('where the bird goes by him if nobody touches anything', () => {
  const target = { x: 100, y: 0, z: 1 };
  const a = approachOf({ pos: { x: 0, y: 4, z: 15 }, vel: { x: 10, y: 0, z: -1 } }, target);
  expect(a.seconds).toBeCloseTo(10);
  expect(a.side).toBeCloseTo(4);
  expect(a.over).toBeCloseTo(4);
  expect(approachOf({ pos: { x: 0, y: 0, z: 9 }, vel: { x: -9, y: 0, z: 0 } }, target)).toBe(null);
  expect(approachOf({ pos: { x: 0, y: 0, z: 9 }, vel: { x: 0.1, y: 0, z: 0 } }, target)).toBe(null);
  expect(approachOf({ pos: { x: 0, y: 0, z: 9 }, vel: { x: 9, y: 0, z: 0 } }, null)).toBe(null);
});

test('a bird that has got away: R, for as long as it takes, every time', () => {
  const p = createPrompts(memoryStorage());
  for (let bird = 0; bird < 3; bird += 1) {
    expect(promptWords(run(p, { astray: true }, 60))).toBe('R  NEXT BIRD');
    p.key('KeyR', true);
    p.key('KeyR', false);
    p.newBird();
  }
  expect(promptWords(run(p, { astray: true, last: true }, 1))).toBe('R  GIVE IT UP');
});

test('a key pressed before the bird was there counts once it is', () => {
  const p = createPrompts(memoryStorage());
  p.key('ArrowUp', true, false);
  p.key('KeyT', true, false);
  expect(p.knows('thermal')).toBe(false);
  run(p, {}, 1);
  expect(p.knows('fly')).toBe(true);
});

/* What src/input/switches.js says about a radio. */
const SWITCHES = {
  device: { id: 'radio', standard: false },
  bindings: {
    detonate: { input: 'axis', index: 4, at: 1, momentary: false }, thermal: { input: 'axis', index: 5, at: 0, momentary: false },
    prisoner: { input: 'button', index: 2, at: 1, momentary: true }, giveup: { input: 'axis', index: 6, at: -1, momentary: false },
  },
};

test('a prompt names the switch, if the radio flies and has one', () => {
  const words = (now, seconds = 5) => promptWords(run(createPrompts({ ...memoryStorage(), getItem: () => '["fly","turn"]' }), now, seconds));
  const radio = { source: 'gamepad', mode: 'ACRO', switches: SWITCHES };
  expect(words({ ...radio, distance: 4 })).toBe('SWITCH 5 ↓  SET IT OFF');
  expect(words({ ...radio, dark: true })).toBe('SWITCH 6 -  THERMAL. HE IS WARM');
  expect(words({ ...radio, handsUp: true })).toBe('BUTTON 3  TAKE HIM PRISONER');
  expect(words({ ...radio, astray: true })).toBe('SWITCH 7 ↑  NEXT BIRD');
  /* Not set: the key. On the keyboard: the key. */
  expect(words({ ...radio, distance: 4, switches: { ...SWITCHES, bindings: {} } })).toBe('F  SET IT OFF');
  expect(words({ distance: 4, switches: SWITCHES })).toBe('F  SET IT OFF');
  expect(words({ ...radio, distance: 4, switches: undefined })).toBe('F  SET IT OFF');
});

test('done with a switch is done', () => {
  const p = createPrompts(memoryStorage());
  p.used('detonate');
  p.used('go');
  expect(p.knows('trigger')).toBe(true);
  /* As with the key: taking somebody counts only once there is somebody. */
  p.used('prisoner');
  expect(p.knows('take')).toBe(false);
  run(p, { handsUp: true }, 0.1);
  p.used('prisoner');
  expect(p.knows('take')).toBe(true);
});

test('night vision is offered to whoever has the day camera at night, and first', () => {
  const p = createPrompts(memoryStorage());
  for (const code of ['ArrowUp', 'KeyA']) hold(p, code, 1);
  expect(promptWords(run(p, { dark: true, blind: true }, 5))).toBe('N  NIGHT VISION');
  p.key('KeyN', true);
  expect(promptWords(run(p, { dark: true, blind: false }, 5))).toBe('T  THERMAL. HE IS WARM');
});

test('less help is offered once, in the open hunt, to whoever still has it', () => {
  const storage = memoryStorage();
  const p = createPrompts(storage);
  for (const code of ['ArrowUp', 'KeyW', 'KeyA']) hold(p, code, 1);
  expect(run(p, { level: 'open', mode: 'ACRO' }, 5)).toBe(null);
  expect(promptWords(run(p, { level: 'open', mode: 'ANGLE' }, 4))).toBe('M  LESS HELP FROM THE MACHINE');
  run(p, { level: 'open' }, 10);
  expect(createPrompts(storage).knows('mode')).toBe(true);
});

test('a radio is taught its sticks, and throttle is not a lesson there', () => {
  const p = createPrompts(memoryStorage());
  const now = { source: 'gamepad', mode: 'ACRO' };
  expect(promptWords(run(p, now, 1))).toBe('RIGHT STICK  TILT');
  run(p, { ...now, sticks: { roll: 0.6, pitch: 0, yaw: 0, throttle: 0.4 } }, 1);
  expect(promptWords(run(p, now, 3))).toBe('LEFT STICK  TURN');
});

test('a radio pilot who only climbs is told once where down is', () => {
  const p = createPrompts({ ...memoryStorage(), getItem: () => '["fly","turn"]' });
  const now = { source: 'gamepad', mode: 'ANGLE' };
  expect(run(p, { ...now, above: 15, climb: 3 }, 3)).toBe(null);
  expect(promptWords(run(p, { ...now, above: 60, climb: 3 }, 1))).toBe('LEFT STICK  DOWN A LITTLE');
  /* It goes as soon as he does it, and does not come back once he has. */
  expect(run(p, { ...now, above: 55, climb: -2 }, 0.5)).toBe(null);
  expect(p.knows('sink')).toBe(false);
  run(p, { ...now, above: 50, climb: -2 }, 1);
  expect(run(p, { ...now, above: 90, climb: 3 }, 3)).toBe(null);
  /* Coming down from no height is no answer, and keys have a prompt of their own. */
  const other = createPrompts(memoryStorage());
  run(other, { ...now, above: 10, climb: -4 }, 3);
  expect(other.knows('sink')).toBe(false);
  expect(run(other, { above: 60, climb: 3, sticks: { roll: 0.5 } }, 3)?.id).not.toBe('sink');
});

test('every prompt is eight words or fewer and can be drawn', () => {
  const seen = new Set();
  for (const source of ['keyboard', 'gamepad', 'touch']) {
    for (const mode of ['ASSISTED', 'ANGLE', 'ACRO']) {
      for (const now of [{}, { canLock: true }, { distance: 3 }, { level: 'warm' }, { handsUp: true }, { blind: true }, { distance: 3, switches: SWITCHES }, { astray: true, switches: SWITCHES }, { level: 'open' }, HIGH, { bearing: 2 }, { astray: true }, { level: 'whitegoods', waiting: true }, { level: 'standing' }, { above: 60, climb: 0 }, { parked: true }]) {
        const p = createPrompts(null);
        for (let i = 0; i < 400; i += 1) {
          const prompt = p.update({ ...AIR, source, mode, ...now }, 0.1);
          if (!prompt) continue;
          seen.add(prompt.id);
          const words = promptWords(prompt);
          expect(words.split(/\s+/).length).toBeLessThanOrEqual(8);
          for (const ch of prompt.keys.flat().filter((key) => !key.icon).join('') + prompt.text) if (ch !== ' ') expect(CHARS).toContain(ch);
        }
      }
    }
  }
  expect([...seen].sort()).toEqual([...PROMPT_IDS].sort());
});

test('storage that is missing, broken or full of rubbish does no harm', () => {
  const throwing = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
  for (const storage of [null, throwing, { ...memoryStorage(), getItem: () => '{"fly":1}' }, { ...memoryStorage(), getItem: () => '["fly","juggle"]' }]) {
    const p = createPrompts(storage);
    hold(p, 'ArrowUp', 1);
    expect(p.knows('fly')).toBe(true);
    expect(p.knows('juggle')).toBe(false);
    expect(() => p.forget()).not.toThrow();
  }
});

test('a warning or a shout goes first; only setting it off does not wait', () => {
  const p = createPrompts(memoryStorage());
  expect(run(p, { busy: true }, 30)).toBe(null);
  expect(promptWords(run(p, {}, 1))).toBe('ARROWS  FLY');
  expect(promptWords(run(p, { busy: true, distance: 4 }, 0.5))).toBe('F  SET IT OFF');
  /* The display is a moment behind: not over what is still written there. */
  run(p, { busy: true }, 1);
  expect(run(p, {}, 0.05)).toBe(null);
  expect(promptWords(run(p, {}, 0.3))).toBe('ARROWS  FLY');
});

test('two thumbs: the prompt shows the way of the thumb, or the button, and never a key', () => {
  const glass = { source: 'touch', sticks: { roll: 0, pitch: 0, yaw: 0, throttle: HOVER_THROTTLE }, mode: 'ANGLE' };
  const p = createPrompts(memoryStorage());
  const first = run(p, { ...glass, level: 'whitegoods', waiting: true, bearing: 0 }, 1);
  expect(first).toMatchObject({ id: 'fly', keys: [[{ icon: 'right-up' }]], text: 'FLY INTO IT' });
  expect(promptWords(first)).toBe('[right-up]  FLY INTO IT');
  run(p, { ...glass, sticks: { ...glass.sticks, pitch: -0.5 } }, 1);
  expect(run(p, { ...glass, bearing: 1.4 }, 0.5).keys).toEqual([[{ icon: 'left-left' }]]);
  expect(run(p, { ...glass, bearing: -1.4 }, 0.5).keys).toEqual([[{ icon: 'left-right' }]]);
  run(p, { ...glass, sticks: { ...glass.sticks, yaw: 0.3 } }, 1);
  expect(run(p, { ...glass, ...HIGH }, 1)).toMatchObject({ id: 'climb', keys: [[{ icon: 'left-down' }]] });
  expect(run(p, { ...glass, approach: { seconds: 5, side: 0, over: -7 } }, 1).keys).toEqual([[{ icon: 'left-up' }]]);
  run(p, { ...glass, ...HIGH, sticks: { ...glass.sticks, throttle: HOVER_THROTTLE - 0.05 } }, 1);
  expect(p.knows('climb')).toBe(true);
  expect(run(p, { ...glass, handsUp: true }, 3)).toMatchObject({ id: 'take', keys: [[{ icon: 'prisoner' }]] });
  expect(run(p, { ...glass, distance: 3 }, 0.1)).toMatchObject({ id: 'trigger', keys: [[{ icon: 'detonate' }]] });
  p.used('detonate');
  expect(run(p, { ...glass, distance: 3 }, 1)).toBe(null);
});

test('a bird on the ground, and only thumbs to fly it: the left one, before anything about where to', () => {
  const p = createPrompts(memoryStorage());
  const parked = { source: 'touch', sticks: { roll: 0, pitch: 0, yaw: 0, throttle: 0 }, mode: 'ANGLE', level: 'whitegoods', parked: true };
  /* Not armed yet, which is what the warning says; which thumb does it, it does not. */
  expect(run(p, { ...parked, busy: true }, 1)).toMatchObject({ id: 'lift', keys: [[{ icon: 'left-up' }]], text: 'TAKE OFF' });
  expect(run(p, parked, 30).id).toBe('lift');
  expect(run(p, { ...parked, parked: false }, 1).id).toBe('fly');
  /* The next one is parked there as well. */
  p.newBird();
  expect(run(p, parked, 1).id).toBe('lift');
  expect(run(createPrompts(memoryStorage()), { ...parked, source: 'keyboard' }, 1).id).toBe('fly');
});

test('every picture a prompt asks for exists', () => {
  const near = { source: 'touch', mode: 'ANGLE', distance: 3 };
  const states = [near, { ...near, handsUp: true }, { ...near, distance: 90, dark: true }, { ...near, distance: 90, blind: true }, { ...near, distance: 90, astray: true },
    { ...near, distance: 90, level: 'open' }, { ...near, distance: 90, ...HIGH }, { ...near, distance: 90, bearing: 2 }, { ...near, distance: 90, above: 60, climb: 1 }];
  const seen = new Set();
  for (const now of states) {
    const p = createPrompts(memoryStorage());
    for (let i = 0; i < 1500; i += 1) for (const { icon } of p.update({ ...AIR, ...now }, 0.02)?.keys.flat() ?? []) seen.add(icon);
  }
  for (const icon of seen) expect(`${icon} ${icon in ICONS}`).toBe(`${icon} true`);
  expect(seen.size).toBeGreaterThan(8);
});
