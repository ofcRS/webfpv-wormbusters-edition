/*
 * words.js: the few words and number formats the briefing and the result
 * screen share.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const TYPE_WORDS = Object.freeze({
  truck: { one: 'cargo truck', many: 'cargo trucks', short: 'truck' },
  apc: { one: 'armoured carrier', many: 'armoured carriers', short: 'carrier' },
  tank: { one: 'tank', many: 'tanks', short: 'tank' },
});

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/* Compass degrees to one of eight points. */
export function compassPoint(degrees) {
  return POINTS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
}

export function pad(value, width) {
  return String(value).padStart(width, '0');
}

/* 75.4 -> '1:15.4' */
export function clock(seconds) {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}

/* 1234.5 -> '1.23 km', 87.3 -> '87 m' */
export function metres(m) {
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
}
