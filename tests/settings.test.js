/*
 * settings.test.js: the settings survive bad, missing and hostile
 * storage.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect, afterEach } from 'bun:test';
import {
  createSettings, loadSettings, saveSettings, sanitize, nextOf, DEFAULTS, FLIGHTS, TILT_MAX_DEG, TILT_MIN_DEG,
} from '../src/ui/settings.js';
import { CAMERA_TILT_DEG } from '../src/config/flight.js';
import { lang, setLang } from '../src/i18n/index.js';

/* The language of the machine that runs the tests is not to matter. */
const browser = (language) => Object.defineProperty(globalThis.navigator, 'language', { configurable: true, value: language });
browser('en-GB');
afterEach(() => {
  browser('en-GB');
  setLang('en');
});

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
  };
}

const throwing = {
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('QuotaExceededError'); },
};

test('defaults: analog look on, a 4:3 frame, the configured tilt, sound; and everything that helps', () => {
  expect(DEFAULTS).toEqual({
    videoLook: true, letterbox: true, cameraTiltDeg: CAMERA_TILT_DEG, sound: true, vibration: true, deathFrame: true, limbs: true,
    flight: 'angle', help: 'auto', pace: 'quick', lang: 'en',
  });
  expect(createSettings(memoryStorage()).values).toEqual(DEFAULTS);
});

test('changes are stored and read back by the next session', () => {
  const storage = memoryStorage();
  const a = createSettings(storage);
  a.set({ videoLook: false, cameraTiltDeg: 40, sound: false });
  expect(Object.keys(storage.data).length).toBe(1);
  const b = createSettings(storage);
  expect(b.values).toEqual({ ...DEFAULTS, videoLook: false, cameraTiltDeg: 40, sound: false });
});

test('subscribers hear the current values at once and every change after', () => {
  const s = createSettings(memoryStorage());
  const seen = [];
  s.subscribe((v) => seen.push(v));
  s.set({ letterbox: false });
  expect(seen).toEqual([DEFAULTS, { ...DEFAULTS, letterbox: false }]);
  /* What a subscriber gets is its own copy. */
  seen[1].letterbox = true;
  expect(s.values.letterbox).toBe(false);
});

test('storage that throws on every call: defaults, and changes still apply', () => {
  expect(loadSettings(throwing)).toEqual(DEFAULTS);
  expect(saveSettings(throwing, DEFAULTS)).toBe(false);
  const s = createSettings(throwing);
  expect(s.values).toEqual(DEFAULTS);
  const seen = [];
  s.subscribe((v) => seen.push(v));
  expect(() => s.set({ videoLook: false })).not.toThrow();
  expect(s.values.videoLook).toBe(false);
  expect(seen.length).toBe(2);
});

test('no storage at all', () => {
  const s = createSettings(null);
  expect(s.values).toEqual(DEFAULTS);
  expect(() => s.set({ cameraTiltDeg: 20 })).not.toThrow();
  expect(s.values.cameraTiltDeg).toBe(20);
});

test('a localStorage whose getter throws falls back to defaults', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  try {
    const s = createSettings();
    expect(s.values).toEqual(DEFAULTS);
    expect(() => s.set({ letterbox: true })).not.toThrow();
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
    else delete globalThis.localStorage;
  }
});

test('stored rubbish is repaired field by field', () => {
  const key = 'fpvstrike.picture.v1';
  expect(loadSettings(memoryStorage({ [key]: '{not json' }))).toEqual(DEFAULTS);
  expect(loadSettings(memoryStorage({ [key]: '"a string"' }))).toEqual(DEFAULTS);
  expect(loadSettings(memoryStorage({ [key]: 'null' }))).toEqual(DEFAULTS);
  expect(sanitize({ videoLook: 'no', letterbox: false, cameraTiltDeg: '45', sound: 0, extra: 1 }))
    .toEqual({ ...DEFAULTS, letterbox: false });
  expect(sanitize({ deathFrame: false, limbs: 'no' })).toEqual({ ...DEFAULTS, deathFrame: false });
  expect(sanitize({ limbs: false })).toEqual({ ...DEFAULTS, limbs: false });
  expect(sanitize({ flight: 'manual', help: true, pace: 'QUICK' })).toEqual(DEFAULTS);
  expect(sanitize({ flight: 'angle', help: 'off', pace: 'real' })).toEqual({ ...DEFAULTS, flight: 'angle', help: 'off', pace: 'real' });
  expect(sanitize({ cameraTiltDeg: 500 }).cameraTiltDeg).toBe(TILT_MAX_DEG);
  expect(sanitize({ cameraTiltDeg: -5 }).cameraTiltDeg).toBe(TILT_MIN_DEG);
  expect(sanitize({ cameraTiltDeg: NaN }).cameraTiltDeg).toBe(CAMERA_TILT_DEG);
  expect(sanitize({ cameraTiltDeg: 32.6 }).cameraTiltDeg).toBe(33);
});

test('a radio means acro, until the player has said otherwise', () => {
  const storage = memoryStorage();
  const s = createSettings(storage);
  const seen = [];
  s.subscribe((v) => seen.push(v.flight));
  s.radio(false);
  s.radio(true);
  s.radio(true);
  expect(seen).toEqual(['angle', 'acro']);
  /* Changing something else is not a choice of flight mode. */
  s.set({ sound: false });
  expect(createSettings(storage).values.flight).toBe('angle');
  s.radio(false);
  expect(s.values.flight).toBe('angle');
  s.set({ flight: 'angle' });
  s.radio(true);
  expect(s.values.flight).toBe('angle');
  const later = createSettings(storage);
  later.radio(true);
  expect(later.values.flight).toBe('angle');
});

test('choosing what it already was is still a choice', () => {
  const storage = memoryStorage();
  createSettings(storage).set({ flight: 'angle' });
  const s = createSettings(storage);
  s.radio(true);
  expect(s.values.flight).toBe('angle');
});

test('the modes go round', () => {
  expect(nextOf(FLIGHTS, 'angle')).toBe('acro');
  expect(nextOf(FLIGHTS, 'acro')).toBe('angle');
  expect(nextOf(FLIGHTS, 'nonsense')).toBe('angle');
  /* Nobody is offered, or keeps from an older page, a mode that is not there. */
  expect(sanitize({ flight: 'assisted' }).flight).toBe('angle');
});

test('the language: the browser\'s until the player picks one, and then his', () => {
  const storage = memoryStorage();
  browser('uk-UA');
  const s = createSettings(storage);
  expect(s.values.lang).toBe('uk');
  expect(lang()).toBe('uk');
  /* Changing something else is not a choice of language. */
  s.set({ sound: false });
  browser('ru');
  expect(createSettings(storage).values.lang).toBe('ru');
  /* Whoever is told of the change can already say it. */
  const heard = [];
  s.subscribe(() => heard.push(lang()));
  s.set({ lang: 'en' });
  expect(heard.at(-1)).toBe('en');
  expect(createSettings(storage).values.lang).toBe('en');
  browser('de-DE');
  expect(createSettings(memoryStorage()).values.lang).toBe('en');
  expect(sanitize({ lang: 'fr' }).lang).toBe('en');
});
