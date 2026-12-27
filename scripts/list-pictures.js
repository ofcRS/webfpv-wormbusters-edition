/*
 * list-pictures.js: writes down which photographs there are in assets, in
 * src/ui/picturelist.js, which is all the game knows of them.
 *
 *   bun scripts/list-pictures.js
 *   picturesIn(folder) -> ['pockets/phone', ...]     for tests/pictures.test.js
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ASSETS = fileURLToPath(new URL('../assets/', import.meta.url));
const LIST = fileURLToPath(new URL('../src/ui/picturelist.js', import.meta.url));
const FOLDERS = ['orders', 'paid', 'pockets', 'portraits'];

export function picturesIn(assets = ASSETS) {
  return FOLDERS.filter((folder) => existsSync(join(assets, folder)))
    .flatMap((folder) => readdirSync(join(assets, folder)).filter((f) => f.endsWith('.jpg')).map((f) => `${folder}/${f.slice(0, -4)}`))
    .sort();
}

if (import.meta.main) {
  const text = await Bun.file(LIST).text();
  const list = picturesIn();
  await Bun.write(LIST, text.replace(/Object\.freeze\(\[[\s\S]*?\]\)/, `Object.freeze([\n${list.map((p) => `  '${p}',\n`).join('')}])`));
  console.log(`${list.length} pictures in src/ui/picturelist.js`);
}
