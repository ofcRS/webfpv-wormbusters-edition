/*
 * palette.js: the colours of the land. Late autumn under an overcast sky:
 * black ploughland, pale stubble, dun grass, bare brown belts. Kept in one
 * place so the ground texture, the trees and the houses stay in one key.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/* Ground, as CSS colours for the canvas the ground texture is painted on. */
export const GROUND = {
  fallow: '#716c4a',
  ploughed: '#40352b',
  stubble: '#9a8d66',
  unharvested: '#5d4f3b',
  verge: '#4f4a33',
  yard: '#6a6446',
  yardWorn: '#77694f',
  road: '#8a7c62',
  roadVerge: '#75704f',
  roadCrown: '#9a8d72',
  spoil: '#8d7b5c',
  trench: '#2f2721',
  scorch: '#2b2622',
  ejecta: '#5a4d3f',
};

/* Tree shades, picked along by each tree's tone: bare grey-brown wood
 * through to the last rusty leaves. */
export const TREE_TONES = [0x5e5548, 0x6a5e4c, 0x705f45, 0x7d6640, 0x70704a, 0x8f7742];

export const HOUSE_WALLS = [0xb9b4a6, 0xa9a595, 0x9aa3a6, 0x8d7461, 0xa39a7e];
export const HOUSE_ROOFS = [0x5c5e62, 0x6f4c3e, 0x82847f, 0x4f4a45];
export const HOUSE_BURNT = 0x4a4541;
export const SHED_WALLS = [0x6e6354, 0x7b7466, 0x5f594f];
