/*
 * briefingmap.js: the top-down map on the briefing screen, drawn on a 2D
 * canvas straight from the terrain data. North (+x) is up and west (+y) is
 * left, like a paper map. It shows the ground, the launch point and the
 * rough target area, and never a vehicle: finding it is the mission.
 *
 *   drawBriefingMap(canvas, { terrain, mission })
 *
 * The canvas is drawn at its current width and height in device pixels.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

const INK = '#d9d6c4';
const AMBER = '#d8b84a';
const RED = '#e0603c';
/* Muted field tones; a kind the map does not know gets one by its name. */
const FIELD_TONES = ['#3d4230', '#4a4632', '#38402f', '#514a36', '#434a37', '#3a3b2c'];
const FIELD_KINDS = { stubble: 3, plough: 1, plowed: 1, grass: 2, pasture: 2, fallow: 0, crop: 4, wheat: 3, meadow: 4, scrub: 5 };

function tone(kind) {
  if (kind in FIELD_KINDS) return FIELD_TONES[FIELD_KINDS[kind]];
  let h = 0;
  for (const ch of String(kind)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return FIELD_TONES[h % FIELD_TONES.length];
}

function path(ctx, points, px, py, close) {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(px(p), py(p)) : ctx.lineTo(px(p), py(p))));
  if (close) ctx.closePath();
}

/* Light from the north-west, as on a printed map. */
function relief(ctx, terrain, size, cells) {
  const step = terrain.size / cells;
  const cell = size / cells;
  for (let i = 0; i < cells; i += 1) {
    for (let j = 0; j < cells; j += 1) {
      const x = terrain.size / 2 - (i + 0.5) * step;
      const y = terrain.size / 2 - (j + 0.5) * step;
      const sx = (terrain.heightAt(x + step, y) - terrain.heightAt(x - step, y)) / (2 * step);
      const sy = (terrain.heightAt(x, y + step) - terrain.heightAt(x, y - step)) / (2 * step);
      const shade = Math.max(-1, Math.min(1, (sx + sy) * -9));
      if (Math.abs(shade) < 0.03) continue;
      ctx.fillStyle = shade > 0 ? `rgba(255,250,225,${0.16 * shade})` : `rgba(0,0,0,${-0.3 * shade})`;
      ctx.fillRect(j * cell, i * cell, cell + 0.5, cell + 0.5);
    }
  }
}

function label(ctx, text, x, y, color, align = 'left') {
  ctx.textAlign = align;
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(12,14,12,0.85)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

export function drawBriefingMap(canvas, { terrain, mission }) {
  const ctx = canvas.getContext('2d');
  const size = Math.min(canvas.width, canvas.height);
  const k = size / terrain.size;
  const unit = size / 640;             // line widths and type scale with the map
  const px = (p) => size / 2 - p.y * k;
  const py = (p) => size / 2 - p.x * k;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.font = `${Math.round(11 * unit)}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#343a2c';
  ctx.fillRect(0, 0, size, size);
  for (const f of terrain.fields ?? []) {
    path(ctx, f.polygon, px, py, true);
    ctx.fillStyle = tone(f.kind);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,22,18,0.35)';
    ctx.lineWidth = 0.6 * unit;
    ctx.stroke();
  }
  relief(ctx, terrain, size, 72);

  /* Grid: a line every 500 m. */
  ctx.strokeStyle = 'rgba(217,214,196,0.13)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let g = 500; g < terrain.size; g += 500) {
    const at = Math.round(g * k) + 0.5;
    ctx.moveTo(at, 0); ctx.lineTo(at, size);
    ctx.moveTo(0, at); ctx.lineTo(size, at);
  }
  ctx.stroke();

  ctx.fillStyle = '#16180f';
  for (const c of terrain.craters ?? []) {
    ctx.beginPath();
    ctx.arc(px(c), py(c), Math.max(1.2 * unit, c.radius * k), 0, Math.PI * 2);
    ctx.fill();
  }
  for (const t of terrain.trenches ?? []) {
    path(ctx, t.points, px, py, false);
    ctx.strokeStyle = '#14160e';
    ctx.lineWidth = Math.max(1.6 * unit, t.width * k);
    ctx.stroke();
  }

  /* Roads: a dark casing under a pale dirt line, so they read on any field. */
  for (const pass of [{ color: 'rgba(18,19,14,0.7)', extra: 2 * unit }, { color: '#b9a981', extra: 0 }]) {
    for (const road of terrain.roads ?? []) {
      path(ctx, road.points, px, py, road.closed);
      ctx.strokeStyle = pass.color;
      ctx.lineWidth = Math.max(1.5 * unit, road.width * k) + pass.extra;
      ctx.stroke();
    }
  }

  ctx.fillStyle = '#232d1c';
  for (const t of terrain.trees ?? []) {
    const r = Math.max(0.9 * unit, t.radius * k);
    ctx.fillRect(px(t) - r, py(t) - r, 2 * r, 2 * r);
  }
  ctx.fillStyle = '#a39a86';
  for (const h of terrain.houses ?? []) {
    const w = Math.max(2.5 * unit, h.sy * k);
    const d = Math.max(2.5 * unit, h.sx * k);
    ctx.fillRect(px(h) - w / 2, py(h) - d / 2, w, d);
  }

  const { launch, targetArea } = mission;
  const lx = px(launch);
  const ly = py(launch);

  if (targetArea) {
    const tx = px(targetArea);
    const ty = py(targetArea);
    const r = targetArea.radius * k;
    /* The line of flight, stopping at the circle. */
    const d = Math.hypot(tx - lx, ty - ly) || 1;
    ctx.strokeStyle = 'rgba(216,184,74,0.55)';
    ctx.lineWidth = 1 * unit;
    ctx.setLineDash([2 * unit, 5 * unit]);
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(tx - ((tx - lx) / d) * Math.min(r, d), ty - ((ty - ly) / d) * Math.min(r, d));
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tx, ty, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(224,96,60,0.09)';
    ctx.fill();
    ctx.strokeStyle = RED;
    ctx.lineWidth = 1.6 * unit;
    ctx.setLineDash([9 * unit, 6 * unit]);
    ctx.stroke();
    ctx.setLineDash([]);
    const above = ty - r - 9 * unit > 12 * unit;
    label(ctx, 'TARGET AREA', tx, above ? ty - r - 9 * unit : ty + r + 11 * unit, RED, 'center');
  }

  /* Launch point: a ring and an arrowhead along the drone's heading. */
  const hx = -Math.sin(launch.yaw);
  const hy = -Math.cos(launch.yaw);
  ctx.strokeStyle = AMBER;
  ctx.fillStyle = AMBER;
  ctx.lineWidth = 1.6 * unit;
  ctx.beginPath();
  ctx.arc(lx, ly, 6 * unit, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(lx + hx * 19 * unit, ly + hy * 19 * unit);
  ctx.lineTo(lx + hx * 8 * unit - hy * 5 * unit, ly + hy * 8 * unit + hx * 5 * unit);
  ctx.lineTo(lx + hx * 8 * unit + hy * 5 * unit, ly + hy * 8 * unit - hx * 5 * unit);
  ctx.closePath();
  ctx.fill();
  const right = lx < size - 80 * unit;
  /* Beside the ring, away from the arrow; above it near the bottom edge,
   * where the scale bar is. */
  const low = ly > size - 60 * unit;
  label(ctx, 'LAUNCH', lx + (right ? 12 : -12) * unit, ly + (low ? -24 : hy < 0 ? 14 : -14) * unit, AMBER, right ? 'left' : 'right');

  /* North arrow, top right. */
  const nx = size - 24 * unit;
  const ny = 40 * unit;
  ctx.fillStyle = 'rgba(14,16,13,0.6)';
  ctx.fillRect(nx - 14 * unit, ny - 30 * unit, 28 * unit, 52 * unit);
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(nx, ny - 12 * unit);
  ctx.lineTo(nx - 6 * unit, ny + 14 * unit);
  ctx.lineTo(nx, ny + 8 * unit);
  ctx.lineTo(nx + 6 * unit, ny + 14 * unit);
  ctx.closePath();
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillText('N', nx, ny - 21 * unit);

  /* Scale bar, bottom left: one kilometre in two halves. */
  const bar = 1000 * k;
  const bx = 16 * unit;
  const by = size - 18 * unit;
  ctx.fillStyle = 'rgba(14,16,13,0.6)';
  ctx.fillRect(bx - 8 * unit, by - 20 * unit, bar + 16 * unit, 30 * unit);
  ctx.fillStyle = INK;
  ctx.fillRect(bx, by, bar / 2, 3 * unit);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1 * unit;
  ctx.strokeRect(bx, by, bar, 3 * unit);
  ctx.textAlign = 'left';
  ctx.fillText('0', bx, by - 9 * unit);
  ctx.textAlign = 'center';
  ctx.fillText('500', bx + bar / 2, by - 9 * unit);
  ctx.textAlign = 'right';
  ctx.fillText('1000 m', bx + bar + 4 * unit, by - 9 * unit);
}
