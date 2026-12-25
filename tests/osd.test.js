/*
 * osd.test.js: what the on-screen display says: number formats, the compass
 * from the telemetry heading sign, home distance, warnings and notices, the
 * spotter's display, and that every character it can produce exists in the
 * font, the shouts in Russian included.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import {
  formatTime, formatVolts, formatCellVolts, formatAmps, formatThrottle, formatSpeed, formatAltitude,
  compassDegrees, formatHeading, homeDistance, formatDistance, createHomeTracker, warnings, osdItems, ICON,
  formatLink, wrapText, noticeFor,
} from '../src/ui/osdformat.js';
import { MATERIAL } from '../src/mission/dossier.js';
import { CHARS, glyphRows } from '../src/ui/osdfont.js';
import { makeTelemetry } from '../src/sim/flight.js';

const RAD = Math.PI / 180;

function telemetry(extra = {}) {
  return Object.assign(makeTelemetry(), {
    source: 'keyboard', device: '', calibrated: true, cameraTilt: 30 * RAD, lastContact: null,
    armState: 'armed', mode: 'ACRO', volts: 23.9, amps: 12.34, throttle: 0.45, speed: 20, altitude: 12.34,
  }, extra);
}

test('flight time is MM:SS and never negative', () => {
  expect(formatTime(0)).toBe('00:00');
  expect(formatTime(59.99)).toBe('00:59');
  expect(formatTime(60)).toBe('01:00');
  expect(formatTime(754.2)).toBe('12:34');
  expect(formatTime(-3)).toBe('00:00');
  expect(formatTime(NaN)).toBe('00:00');
  expect(formatTime(1e6)).toBe('99:59');
});

test('pack and per-cell voltage for a 6S', () => {
  expect(formatVolts(25.2)).toBe('25.2V');
  expect(formatCellVolts(25.2)).toBe('4.20V');
  expect(formatVolts(21.04)).toBe('21.0V');
  expect(formatCellVolts(21.0)).toBe('3.50V');
  expect(formatVolts(9.5)).toBe(' 9.5V');
  expect(formatVolts(-1)).toBe(' 0.0V');
});

test('current, throttle, speed and altitude', () => {
  expect(formatAmps(12.34)).toBe(' 12.3A');
  expect(formatAmps(105.07)).toBe('105.1A');
  expect(formatThrottle(0)).toBe('  0%');
  expect(formatThrottle(0.456)).toBe(' 46%');
  expect(formatThrottle(1.2)).toBe('100%');
  /* 20 m/s is 72 km/h. */
  expect(formatSpeed(20)).toBe(' 72');
  expect(formatSpeed(0.1)).toBe('  0');
  expect(formatSpeed(41.7)).toBe('150');
  expect(formatAltitude(0)).toBe('  0.0');
  expect(formatAltitude(12.34)).toBe(' 12.3');
  expect(formatAltitude(123.4)).toBe('  123');
  expect(formatAltitude(-0.2)).toBe('  0.0');
});

test('compass degrees run clockwise from north; telemetry heading runs the other way', () => {
  expect(compassDegrees(0)).toBe(0);
  /* +90 degrees counter-clockwise from north is west. */
  expect(compassDegrees(Math.PI / 2)).toBe(270);
  expect(compassDegrees(-Math.PI / 2)).toBe(90);
  expect(compassDegrees(Math.PI)).toBe(180);
  expect(compassDegrees(-Math.PI)).toBe(180);
  /* Just west of north must not read 360. */
  expect(compassDegrees(0.2 * RAD)).toBe(0);
  expect(compassDegrees(0.6 * RAD)).toBe(359);
  expect(compassDegrees(5 * Math.PI)).toBe(180);
  expect(formatHeading(-45 * RAD)).toBe('045');
  expect(formatHeading(0)).toBe('000');
});

test('home distance is over the ground and resets at a respawn', () => {
  expect(homeDistance({ x: 3, y: 4, z: 100 }, { x: 0, y: 0, z: 0 })).toBe(5);
  expect(formatDistance(5)).toBe('   5');
  expect(formatDistance(1234.6)).toBe('1235');

  const home = createHomeTracker();
  const pos = { x: 100, y: -50, z: 0 };
  expect(home.update(0.001, pos)).toBe(0);
  /* The caller reuses its position object; the tracker must have copied. */
  pos.x = 400; pos.y = 350; pos.z = 80;
  expect(home.update(5, pos)).toBe(500);
  expect(home.update(6, pos)).toBe(500);
  /* Time went backwards: a respawn somewhere else. */
  pos.x = -20; pos.y = 0; pos.z = 0;
  expect(home.update(0.002, pos)).toBe(0);
  pos.x = -20; pos.y = 30;
  expect(home.update(1, pos)).toBe(30);
  /* A second mission before the first bird has moved is a new home too. */
  const parked = createHomeTracker();
  expect(parked.update(0, { x: 0, y: 0, z: 0 })).toBe(0);
  expect(parked.update(0, { x: 900, y: 0, z: 0 })).toBe(0);
  expect(parked.update(1, { x: 903, y: 4, z: 0 })).toBe(5);
});

test('warnings follow the arm state and the stick mapping', () => {
  expect(warnings(telemetry())).toEqual([]);
  expect(warnings(telemetry({ armState: 'wait-low' }))).toEqual(['LOWER THROTTLE']);
  expect(warnings(telemetry({ armState: 'ready' }))).toEqual(['RAISE THROTTLE TO ARM']);
  expect(warnings(telemetry({ source: 'gamepad', device: 'Radio', calibrated: false }))).toEqual(['NOT CALIBRATED']);
  /* A guessed gamepad nobody is flying with is not worth a warning. */
  expect(warnings(telemetry({ source: 'keyboard', device: 'Radio', calibrated: false }))).toEqual([]);
  expect(warnings(telemetry({ armState: 'ready', source: 'gamepad', device: 'Radio', calibrated: false })))
    .toEqual(['RAISE THROTTLE TO ARM', 'NOT CALIBRATED']);
  const contact = { kind: 'tree', crash: true, time: 10, speed: 9 };
  expect(warnings(telemetry({ time: 11, lastContact: contact }))).toEqual(['CRASH TREE']);
  expect(warnings(telemetry({ time: 14, lastContact: contact }))).toEqual([]);
  expect(warnings(telemetry({ time: 11, lastContact: { ...contact, kind: 'shot' } }))).toEqual(['SHOT DOWN']);
  expect(warnings(telemetry({ time: 11, lastContact: { ...contact, kind: 'trigger' } }))).toEqual(['DETONATED']);
  expect(warnings(telemetry({ time: 11, lastContact: { ...contact, crash: false } }))).toEqual(['TOUCH TREE']);
});

test('the link figure stops at 99 and blinks when it is weak', () => {
  expect(formatLink(1)).toBe('LINK 99%');
  expect(formatLink(0.42)).toBe('LINK 42%');
  expect(formatLink(0.04)).toBe('LINK  4%');
  expect(formatLink(-1)).toBe('LINK  0%');
  const shown = (time, link) => osdItems(telemetry({ time, link }), 0).some((i) => i.text.startsWith('LINK'));
  expect(shown(0, 0.2)).toBe(true);
  expect(shown(0.4, 0.2)).toBe(false);
  expect(shown(0.4, 0.8)).toBe(true);
});

test('long text is cut into lines, whole parts first', () => {
  expect(wrapText('HANDS UP  [E] TAKE HIM  [F] DONT')).toEqual(['HANDS UP', '[E] TAKE HIM  [F] DONT']);
  expect(wrapText('he hears you')).toEqual(['HE HEARS YOU']);
  expect(wrapText('Беги.\nRun.')).toEqual(['БЕГИ.', 'RUN.']);
  expect(wrapText('one two three four five six seven eight')).toEqual(['ONE TWO THREE FOUR FIVE SIX', 'SEVEN EIGHT']);
  expect(wrapText(null)).toEqual([]);
  expect(wrapText('')).toEqual([]);
});

test('a person event becomes a notice', () => {
  expect(noticeFor({ type: 'spotted', id: 0, line: { ru: 'Птичка.', en: 'Bird.' } })).toEqual({ text: 'HE HEARS YOU', sub: 'Птичка.\nBird.' });
  expect(noticeFor({ type: 'shot', id: 0, line: null })).toEqual({ text: 'TAKING FIRE', sub: '' });
  expect(noticeFor({ type: 'shout', id: 0, line: 'Беги.' })).toEqual({ text: '', sub: 'Беги.' });
  expect(noticeFor({ type: 'shout', id: 0, line: null })).toBe(null);
});

test('the display carries every required element', () => {
  const items = osdItems(telemetry({ time: 75, heading: -90 * RAD, armState: 'ready', bird: 2, birds: 3, link: 0.88 }), 321);
  const text = items.map((i) => i.text);
  expect(text).toContain('WORMBUSTERS');
  expect(text).toContain('BLINK 10 READY');
  expect(text).toContain('BIRD 2/3');
  expect(text).toContain('LINK 88%');
  expect(text).toContain('ACRO');
  expect(text).toContain('090°');
  expect(text).toContain('01:15');
  expect(text).toContain(' 72KM/H');
  expect(text).toContain(`${ICON.up} 12.3M`);
  expect(text).toContain(`${ICON.battery}23.9V`);
  expect(text).toContain(' 3.98V');
  expect(text).toContain('THR 45%');
  expect(text).toContain(`${ICON.home} 321M`);
  expect(text).toContain('RAISE THROTTLE TO ARM');
  expect(osdItems(telemetry(), 0).map((i) => i.text)).toContain('BLINK 10 ARMED');
  expect(osdItems(telemetry({ thermal: true }), 0).map((i) => i.text)).toContain('WHT HOT');
});

test('the spotter has its own display, without the numbers of a dead drone', () => {
  const items = osdItems(telemetry({ spotter: true, bird: 1, birds: 3, notice: { text: 'he stopped', sub: '' } }), 321);
  const text = items.map((i) => i.text);
  expect(text).toEqual(['SPOTTER', 'BIRD 1/3', 'SPENT', 'DAY', 'HE STOPPED']);
});

test('what is said on the spotter view stays off the middle, where he lies', () => {
  const items = osdItems(telemetry({ spotter: true, bird: 1, birds: 3, notice: { text: 'he stopped', sub: 'Мама.\nMum.' } }), 321);
  expect(items.filter((i) => i.ay === 'm')).toEqual([]);
  const [ru, en] = ['МАМА.', 'MUM.'].map((text) => items.find((i) => i.text === text));
  expect([ru.ay, en.ay]).toEqual(['b', 'b']);
  expect(ru.dy).toBeGreaterThan(en.dy + 1);
});

/* Nothing may be drawn over anything else, on the narrowest grid. */
function boxes(items, columns) {
  return items.map((it) => {
    const len = it.text.length;
    const x = it.ax === 'l' ? it.dx : it.ax === 'r' ? columns - it.dx - len : columns / 2 + it.dx - len / 2;
    const y = it.ay === 't' ? it.dy : it.ay === 'b' ? 16 - it.dy - 1 : 8 + it.dy;
    return { text: it.text, x0: x, x1: x + len, y0: y, y1: y + 1 };
  });
}

test('every item fits a 30 column grid and uses only glyphs the font has', () => {
  const worst = telemetry({
    time: 5999, heading: 1, speed: 99, altitude: 99.9, volts: 25.2, amps: 199.9, throttle: 1, mode: 'ANGLE',
    armState: 'ready', source: 'gamepad', device: 'Radio', calibrated: false,
    lastContact: { kind: 'vehicle', crash: true, time: 5998, speed: 30 },
    bird: 3, birds: 3, link: 1, thermal: true,
    notice: { text: 'HANDS UP  [E] TAKE HIM  [F] DONT', sub: 'Мне неделя осталась.\nI\'ve got a week left.' },
  });
  const drawn = boxes(osdItems(worst, 99999), 30);
  for (const a of drawn) {
    for (const b of drawn) {
      if (a === b) continue;
      const apart = a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0;
      if (!apart) throw new Error(`"${a.text}" and "${b.text}" overlap`);
    }
  }
  for (const it of osdItems(worst, 99999)) {
    for (const ch of it.text) {
      if (ch !== ' ') expect(CHARS.includes(ch)).toBe(true);
    }
    const len = it.text.length;
    if (it.ax === 'c' && !it.align) expect(len).toBeLessThanOrEqual(28);
    else if (it.ax === 'c') expect(Math.abs(it.dx) + len).toBeLessThanOrEqual(15);
    else expect(it.dx + len).toBeLessThanOrEqual(15 - 4);
  }
});

test('every shout can be drawn, in both languages', () => {
  for (const [ru, en] of Object.values(MATERIAL.shouts).flat()) {
    for (const line of [...wrapText(ru), ...wrapText(en)]) {
      for (const ch of line) if (ch !== ' ') expect(`${ch} ${CHARS.includes(ch)}`).toBe(`${ch} true`);
    }
  }
});

test('font glyphs are all 5 by 7', () => {
  expect(CHARS.length).toBeGreaterThan(40);
  for (const ch of CHARS) {
    const rows = glyphRows(ch);
    expect(rows.length).toBe(7);
    for (const row of rows) expect(row).toMatch(/^[#.]{5}$/);
  }
  expect(glyphRows('~')).toBe(null);
});
