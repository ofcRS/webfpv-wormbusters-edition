/*
 * osd.test.js: what the on-screen display says: number formats, the compass
 * from the telemetry heading sign, home distance, warnings, and that every
 * character it can produce exists in the font.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import {
  formatTime, formatVolts, formatCellVolts, formatAmps, formatThrottle, formatSpeed, formatAltitude,
  compassDegrees, formatHeading, homeDistance, formatDistance, createHomeTracker, warnings, osdItems, ICON,
} from '../src/ui/osdformat.js';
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
});

test('the display carries every required element', () => {
  const items = osdItems(telemetry({ time: 75, heading: -90 * RAD, armState: 'ready' }), 321);
  const text = items.map((i) => i.text);
  expect(text).toContain('ACRO');
  expect(text).toContain('090°');
  expect(text).toContain('01:15');
  expect(text).toContain(' 72KM/H');
  expect(text).toContain(`${ICON.up} 12.3M`);
  expect(text).toContain(`${ICON.battery}23.9V`);
  expect(text).toContain(' 3.98V');
  expect(text).toContain(' 12.3A');
  expect(text).toContain('THR 45%');
  expect(text).toContain(`${ICON.home} 321M`);
  expect(text).toContain('RAISE THROTTLE TO ARM');
});

test('every item fits a 30 column grid and uses only glyphs the font has', () => {
  const worst = telemetry({
    time: 5999, heading: 1, speed: 99, altitude: 99.9, volts: 25.2, amps: 199.9, throttle: 1, mode: 'ANGLE',
    armState: 'ready', source: 'gamepad', device: 'Radio', calibrated: false,
    lastContact: { kind: 'vehicle', crash: true, time: 5998, speed: 30 },
  });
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

test('font glyphs are all 5 by 7', () => {
  expect(CHARS.length).toBeGreaterThan(40);
  for (const ch of CHARS) {
    const rows = glyphRows(ch);
    expect(rows.length).toBe(7);
    for (const row of rows) expect(row).toMatch(/^[#.]{5}$/);
  }
  expect(glyphRows('~')).toBe(null);
});
