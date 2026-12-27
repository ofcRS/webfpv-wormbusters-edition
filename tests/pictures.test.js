/*
 * pictures.test.js: the list of photographs is what lies in assets, and whatever
 * the texts ask for by name is there.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { expect, test } from 'bun:test';
import { picturesIn } from '../scripts/list-pictures.js';
import { PICTURES } from '../src/ui/picturelist.js';
import { hasPicture, orderPicture, photograph } from '../src/ui/pictures.js';
import { PAID_PHOTOS, PHOTO_NAMES, PORTRAITS } from '../src/mission/dossier.js';
import { LEVELS } from '../src/mission/ladder.js';

test('the list is what is in the folders: bun scripts/list-pictures.js', () => {
  expect([...PICTURES]).toEqual(picturesIn());
});

test('every picture a file can name is there', () => {
  const wanted = [...PHOTO_NAMES, 'gift'].map((n) => `pockets/${n}`)
    .concat(PAID_PHOTOS.filter((n) => n !== 'gift').map((n) => `paid/${n}`), PORTRAITS.map((n) => `portraits/${n}`));
  expect(wanted.filter((path) => !hasPicture(path))).toEqual([]);
});

test('every sortie has a target to look at, and so has every kind of hunt', () => {
  for (const level of LEVELS) if (level.target !== 'washer') expect(`${level.id} ${orderPicture({ id: level.id })}`).toMatch(/ orders\//);
  for (const kind of ['field', 'treeline', 'trench', 'moto', 'van', 'armour']) for (const count of [1, 2]) expect(orderPicture({ id: 'open', kind, count })).toMatch(/^orders\//);
  expect(orderPicture({ id: 'open', kind: 'field', count: 2 })).toBe('orders/two');
});

test('one that is missing is no picture at all, not a broken one', () => {
  expect(photograph('pockets/yacht', 'A yacht.')).toBe(null);
  expect(orderPicture({ id: 'a sortie nobody drew' })).toBe(null);
});
