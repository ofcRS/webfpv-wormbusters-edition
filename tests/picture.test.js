/*
 * picture.test.js: which picture a sortie begins with, and that everybody who
 * draws a different one hears of a change, once.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { expect, test } from 'bun:test';
import { createPicture, pictureFor } from '../src/render/picture.js';

const NAMES = ['day', 'thermal', 'night'];

test('the same sortie again keeps the picture, whatever the light', () => {
  for (const name of NAMES) for (const light of [null, 'evening', 'night']) expect(pictureFor(name, { light, same: true })).toBe(name);
});

test('by day nothing is carried over; in the evening the thermal picture is', () => {
  for (const name of NAMES) expect(pictureFor(name, { light: null, same: false })).toBe('day');
  expect(NAMES.map((name) => pictureFor(name, { light: 'evening', same: false }))).toEqual(['day', 'thermal', 'day']);
});

test('a night begins with night vision, unless he had the thermal picture on', () => {
  expect(NAMES.map((name) => pictureFor(name, { light: 'night', same: false }))).toEqual(['night', 'thermal', 'night']);
});

test('everybody hears of a change, once, and a new hunt is told how it is', () => {
  const heard = [];
  const picture = createPicture({
    thermal: { setOn: (on) => heard.push(`thermal ${on}`) }, videoLook: { setPicture: (name) => heard.push(`look ${name}`) }, onChange: (name) => heard.push(name),
  });
  const scene = (name) => ({ setThermal: (on) => heard.push(`${name} ${on}`) });
  picture.begin(scene('first'), { light: null, same: false });
  picture.toggle('thermal');
  picture.set('thermal');
  expect(heard.splice(0)).toEqual(['first false', 'thermal true', 'look thermal', 'first true', 'thermal']);
  picture.toggle('night');
  picture.toggle('night');
  expect(picture.name).toBe('day');
  heard.length = 0;
  picture.begin(scene('second'), { light: 'night', same: false });
  expect(heard).toEqual(['thermal false', 'look night', 'night', 'second false']);
});
