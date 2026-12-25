/*
 * osd.js: the on-screen display over the picture, in the Betaflight style:
 * a fixed grid of blocky white characters with a dark outline, a centre
 * crosshair and an artificial horizon line. With telemetry.spotter set it is
 * the second drone's display instead: a frame, a title and no horizon.
 *
 * INTERFACE (docs/interfaces.md, "OSD")
 *
 *   createOsd(container) -> {
 *     update(telemetry),   every rendered frame
 *     setVisible(on),      hidden behind full-screen menus
 *     setPicture(shape),   { barrel, letterbox } from videoLook.picture, so
 *                          the grid and the horizon follow the picture
 *   }
 *
 * container is the #osd element: fixed, covers the window, ignores the
 * pointer. The telemetry object is reused by the caller: nothing here keeps
 * a reference to it or to anything inside it.
 *
 * HOW IT IS DRAWN, and why. Two layers:
 *   - one 2D canvas for the characters and the crosshair. A canvas gives an
 *     exact character grid from our own bitmap font (src/ui/osdfont.js) at
 *     any window size, which DOM text in a system font cannot. It is redrawn
 *     at most TEXT_HZ times a second and only when a character changed, by
 *     copying glyphs from a prebuilt atlas.
 *   - one small element for the horizon line, moved every frame with a CSS
 *     transform. That costs the browser a compositor update and no drawing,
 *     so the line stays smooth without redrawing the canvas at 60 Hz.
 * No DOM node is created after start-up.
 *
 * What the display says is decided in src/ui/osdformat.js, where the line
 * goes in src/ui/horizon.js; both are pure and tested.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { CAMERA_FOV_DEG } from '../config/flight.js';
import { pictureRect } from '../render/lens.js';
import { horizonLine } from './horizon.js';
import { osdItems, createHomeTracker } from './osdformat.js';
import { CHARS, glyphRows, CELL_W, CELL_H, DOT, GLYPH_X, GLYPH_Y } from './osdfont.js';

/* Character updates per second. The horizon moves every frame. */
const TEXT_HZ = 12;
/* The grid: this many rows down the picture, and never fewer columns than
 * this across it (a narrow window shrinks the characters instead). */
const ROWS = 16;
const MIN_COLS = 30;
/* Horizon line, in character cells: where each half starts from the centre
 * and how long it is. The gap leaves the crosshair clear. */
const HORIZON_GAP = 1.5;
const HORIZON_LENGTH = 3;
/* Canvas pixels per CSS pixel, at most; more buys nothing for fat dots. */
const MAX_PIXEL_RATIO = 2;

const FOV_RAD = (CAMERA_FOV_DEG * Math.PI) / 180;

function node(tag, className) {
  const n = document.createElement(tag);
  n.className = className;
  return n;
}

/*
 * All glyphs side by side, outline included, at `fp` canvas pixels per font
 * pixel. Edges are rounded one by one so dots stay crisp at any scale. A
 * slanted atlas pushes each dot row sideways, which needs LEAN more font
 * pixels on both sides of a glyph.
 */
const LEAN = 2;

function buildAtlas(atlas, fp, slant) {
  const w = Math.ceil((CELL_W + (slant ? 2 * LEAN : 0)) * fp);
  const h = Math.ceil(CELL_H * fp);
  atlas.width = w * CHARS.length;
  atlas.height = h;
  const ctx = atlas.getContext('2d');
  ctx.clearRect(0, 0, atlas.width, atlas.height);
  for (const pass of ['outline', 'fill']) {
    const grow = pass === 'outline' ? 1 : 0;
    ctx.fillStyle = pass === 'outline' ? '#000' : '#fff';
    for (let i = 0; i < CHARS.length; i += 1) {
      const rows = glyphRows(CHARS[i]);
      for (let r = 0; r < rows.length; r += 1) {
        for (let c = 0; c < rows[r].length; c += 1) {
          if (rows[r][c] !== '#') continue;
          const lean = slant ? LEAN + ((3 - r) * LEAN) / 3 : 0;
          const x0 = Math.round((GLYPH_X + lean + c * DOT - grow) * fp);
          const y0 = Math.round((GLYPH_Y + r * DOT - grow) * fp);
          const x1 = Math.round((GLYPH_X + lean + (c + 1) * DOT + grow) * fp);
          const y1 = Math.round((GLYPH_Y + (r + 1) * DOT + grow) * fp);
          ctx.fillRect(i * w + x0, y0, x1 - x0, y1 - y0);
        }
      }
    }
  }
  return { w, h };
}

export function createOsd(container) {
  const layer = node('div', 'osd-layer');
  const canvas = node('canvas', 'osd-text');
  const horizon = node('div', 'osd-horizon');
  horizon.append(node('i', ''), node('i', ''));
  /* The same words as plain text: for the automated browser check, which
   * reads `.readout`, and for anyone inspecting the page. Never shown. */
  const mirror = node('pre', 'readout osd-mirror');
  layer.append(canvas, horizon, mirror);
  container.appendChild(layer);

  const ctx = canvas.getContext('2d');
  const upright = { canvas: document.createElement('canvas'), w: 0, h: 0, lean: 0 };
  const slanted = { canvas: document.createElement('canvas'), w: 0, h: 0, lean: LEAN };
  const home = createHomeTracker();
  const line = { visible: false, x: 0, y: 0, angle: 0 };

  let shape = { barrel: 0, letterbox: false };
  /* Layout, rebuilt when the window or the picture shape changes. All in
   * canvas pixels except `css`, the canvas pixels per CSS pixel. */
  const lay = { stale: true, ok: false, css: 1, rect: null, cellW: 0, cellH: 0, fp: 1 };
  let drawn = '';
  let lastTextMs = -Infinity;
  let lastTransform = '';
  let horizonShown = true;

  new ResizeObserver(() => { lay.stale = true; }).observe(container);

  function layout() {
    lay.stale = false;
    const width = container.clientWidth;
    const height = container.clientHeight;
    lay.ok = width > 0 && height > 0;
    if (!lay.ok) return;
    const css = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    canvas.width = Math.round(width * css);
    canvas.height = Math.round(height * css);
    const r = pictureRect(width, height, shape.letterbox);
    lay.css = css;
    lay.rect = { x: r.x * css, y: r.y * css, width: r.width * css, height: r.height * css };
    lay.cellW = Math.min(((lay.rect.height / ROWS) * CELL_W) / CELL_H, lay.rect.width / MIN_COLS);
    lay.cellH = (lay.cellW * CELL_H) / CELL_W;
    lay.fp = lay.cellW / CELL_W;
    Object.assign(upright, buildAtlas(upright.canvas, lay.fp, false));
    Object.assign(slanted, buildAtlas(slanted.canvas, lay.fp, true));
    /* The horizon line is sized here once; update() only moves it. */
    const px = (v) => `${(v / css).toFixed(2)}px`;
    horizon.style.setProperty('--osd-gap', px(HORIZON_GAP * lay.cellW));
    horizon.style.setProperty('--osd-length', px(HORIZON_LENGTH * lay.cellW));
    horizon.style.setProperty('--osd-thick', px(DOT * lay.fp));
    horizon.style.setProperty('--osd-outline', px(lay.fp));
    drawn = '';
    lastTransform = '';
  }

  function drawText(text, x, y, slant) {
    const { canvas: atlas, w, h, lean } = slant ? slanted : upright;
    const left = x - lean * lay.fp;
    for (let i = 0; i < text.length; i += 1) {
      const at = CHARS.indexOf(text[i]);
      if (at < 0) continue;
      ctx.drawImage(atlas, at * w, 0, w, h, Math.round(left + i * lay.cellW), Math.round(y), w, h);
    }
  }

  /* Two short ticks and a dot, in font pixels. A man stands up in the gap
   * between them: at 15 m he is 28 of these tall, and whatever is drawn over
   * him hides him. */
  const CROSSHAIR = [[-12, -0.5, 4, 1], [8, -0.5, 4, 1], [-0.5, -0.5, 1, 1]];
  /* The spotter frames what it looks at: four corners of a box. */
  const FRAME = [-1, 1].flatMap((sx) => [-1, 1].flatMap((sy) => [
    [sx < 0 ? -46 : 34, sy < 0 ? -36 : 34, 12, 2], [sx < 0 ? -46 : 44, sy < 0 ? -36 : 24, 2, 12],
  ]));

  /* outline: how far the black goes past the white, in font pixels. */
  function drawBars(bars, cx, cy, outline) {
    const fp = lay.fp;
    for (const grow of [outline, 0]) {
      ctx.fillStyle = grow ? '#000' : '#fff';
      for (const [x, y, w, h] of bars) {
        const x0 = Math.round(cx + (x - grow) * fp);
        const y0 = Math.round(cy + (y - grow) * fp);
        ctx.fillRect(x0, y0, Math.round(cx + (x + w + grow) * fp) - x0, Math.round(cy + (y + h + grow) * fp) - y0);
      }
    }
  }

  function draw(items, spotter) {
    const { rect, cellW, cellH } = lay;
    const cx = rect.x + rect.width / 2;
    const cy = rect.y + rect.height / 2;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (spotter) drawBars(FRAME, cx, cy, 1);
    else drawBars(CROSSHAIR, cx, cy, 0.5);
    for (const it of items) {
      const len = it.text.length * cellW;
      let x;
      if (it.ax === 'l') x = rect.x + it.dx * cellW;
      else if (it.ax === 'r') x = rect.x + rect.width - it.dx * cellW - len;
      else if (it.align === 'l') x = cx + it.dx * cellW;
      else if (it.align === 'r') x = cx + it.dx * cellW - len;
      else x = cx + it.dx * cellW - len / 2;
      let y;
      if (it.ay === 't') y = rect.y + it.dy * cellH;
      else if (it.ay === 'b') y = rect.y + rect.height - (it.dy + 1) * cellH;
      else y = cy + it.dy * cellH;
      drawText(it.text, x, y, it.slant);
    }
  }

  function moveHorizon(t) {
    const { rect, css } = lay;
    horizonLine(t.roll, t.pitch, t.cameraTilt, FOV_RAD, rect.width / rect.height, shape.barrel, line);
    if (t.spotter) line.visible = false;
    if (line.visible !== horizonShown) {
      horizonShown = line.visible;
      horizon.style.display = horizonShown ? '' : 'none';
    }
    if (!line.visible) return;
    const half = rect.height / 2;
    const x = (rect.x + rect.width / 2 + line.x * half) / css;
    const y = (rect.y + half - line.y * half) / css;
    /* Screen y runs down, so a counter-clockwise line is a negative turn. */
    const transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(-line.angle).toFixed(4)}rad)`;
    if (transform !== lastTransform) {
      horizon.style.transform = transform;
      lastTransform = transform;
    }
  }

  return {
    update(t) {
      if (lay.stale) layout();
      if (!lay.ok) return;
      /* Home must see every sample, or a respawn between two text updates
       * could be missed. */
      const homeMetres = home.update(t.time, t.pos);
      moveHorizon(t);
      const now = performance.now();
      if (now - lastTextMs < 1000 / TEXT_HZ && drawn !== '') return;
      lastTextMs = now;
      const items = osdItems(t, homeMetres);
      let key = '';
      for (const it of items) key += `${it.text}\n`;
      if (key === drawn) return;
      drawn = key;
      draw(items, t.spotter);
      mirror.textContent = key;
    },
    setVisible(on) {
      layer.style.display = on ? '' : 'none';
    },
    setPicture(next) {
      shape = { barrel: next.barrel, letterbox: next.letterbox };
      lay.stale = true;
    },
  };
}
