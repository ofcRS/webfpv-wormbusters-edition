/*
 * result.js: the screen after the flight ends: the outcome in large type,
 * the numbers, a sketch of where the vehicle was struck, and the way on.
 *
 * INTERFACE (docs/interfaces.md, "Briefing and result screens")
 *
 *   createResult(container) -> {
 *     show({ result, seed, onRetry, onNewSeed }),
 *     hide(),
 *   }
 *
 * Shown while mission.state is 'result'. result is mission.result (see
 * buildResult in src/mission/mission.js). onRetry() restarts the same seed,
 * onNewSeed() takes a new one; main.js also binds them to R and N.
 * container is the #screens element.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el, makeScreen } from './dom.js';
import { VEHICLE_TYPES } from '../targets/targets.js';
import { VEHICLE_LAYOUT } from '../targets/layout.js';
import { TYPE_WORDS, pad, clock, metres } from './words.js';

const HEADLINE = { destroyed: 'TARGET DESTROYED', disabled: 'TARGET DISABLED', damaged: 'TARGET DAMAGED' };
const VERDICT_NOTE = {
  destroyed: 'Destroyed',
  disabled: 'Disabled: stopped where it stands',
  damaged: 'Damaged: it drives on',
};
const CAUSE = { ground: 'Flew into the ground', tree: 'Flew into a tree', house: 'Flew into a house' };

function speedText(v) {
  return `${v.toFixed(1)} m/s  (${Math.round(v * 3.6)} km/h)`;
}

function capital(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/*
 * Plan and side view of the body box with the strike marked. Drawn nose to
 * the right. The inner lines are the cab or the turret from layout.js.
 */
function drawStrike(canvas, result) {
  const box = VEHICLE_TYPES[result.type];
  const lay = VEHICLE_LAYOUT[result.type];
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 300;
  const h = canvas.clientHeight || 200;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!box || !result.local) return;

  const top = box.clearance + box.height;
  const k = Math.min((w - 40) / (box.length + 1.5), (h - 46) / (box.width + top + 0.6));
  const cx = w / 2 - 0.5 * k;
  const X = (along) => cx + along * k;
  const planY = 18 + (box.width / 2) * k;
  const groundY = h - 14;
  const P = (across) => planY - across * k;      // left of the vehicle is up the page
  const S = (up) => groundY - up * k;
  const half = box.length / 2;

  ctx.font = '10px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  ctx.fillStyle = '#8f937f';
  ctx.fillText('PLAN', 2, 10);
  ctx.fillText('SIDE', 2, S(top) - 6);
  ctx.fillText('FRONT >', w - 50, 10);

  ctx.strokeStyle = '#a9ab98';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(X(-half), P(box.width / 2), box.length * k, box.width * k);
  ctx.strokeRect(X(-half), S(top), box.length * k, box.height * k);
  ctx.beginPath();
  ctx.moveTo(X(-half) - 12, groundY + 0.5);
  ctx.lineTo(X(half) + 12, groundY + 0.5);
  ctx.stroke();

  ctx.strokeStyle = '#6f735f';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (result.type === 'truck') {
    ctx.moveTo(X(lay.cabRear), P(box.width / 2)); ctx.lineTo(X(lay.cabRear), P(-box.width / 2));
    ctx.moveTo(X(lay.cabRear), S(top)); ctx.lineTo(X(lay.cabRear), S(box.clearance));
  } else if (result.type === 'apc') {
    ctx.ellipse(X(lay.turretAlong), P(0), lay.turretRadius * k, lay.turretRadius * k, 0, 0, Math.PI * 2);
    ctx.moveTo(X(-half), S(lay.deck)); ctx.lineTo(X(half), S(lay.deck));
    ctx.moveTo(X(lay.engineFront), P(box.width / 2)); ctx.lineTo(X(lay.engineFront), P(-box.width / 2));
  } else if (result.type === 'tank') {
    ctx.ellipse(X(lay.turretAlong), P(0), lay.turretHalfLength * k, lay.turretHalfWidth * k, 0, 0, Math.PI * 2);
    ctx.moveTo(X(lay.turretAlong + lay.turretHalfLength), P(0)); ctx.lineTo(X(half + 3), P(0));
    ctx.moveTo(X(-half), S(lay.deck)); ctx.lineTo(X(half), S(lay.deck));
    ctx.moveTo(X(lay.turretAlong + lay.turretHalfLength), S(lay.deck + 0.4)); ctx.lineTo(X(half + 3), S(lay.deck + 0.4));
    ctx.moveTo(X(lay.engineFront), P(box.width / 2)); ctx.lineTo(X(lay.engineFront), P(-box.width / 2));
  }
  ctx.stroke();

  ctx.strokeStyle = '#e0603c';
  ctx.lineWidth = 2;
  const mark = (x, y) => {
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6);
    ctx.moveTo(x - 6, y + 6); ctx.lineTo(x + 6, y - 6);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.stroke();
  };
  const { along, across, up } = result.local;
  mark(X(along), P(across));
  mark(X(along), S(up));
}

function facts(result, seed) {
  const out = [];
  const type = result.type ? TYPE_WORDS[result.type] ?? { one: result.type, short: result.type } : null;
  if (result.hit) {
    out.push(['TARGET', capital(type.one) + (result.primary ? '' : '  (traffic, not the briefed target)')]);
    out.push(['STRUCK', capital(result.where)]);
    out.push(['DAMAGE', VERDICT_NOTE[result.verdict] ?? capital(result.verdict)]);
    out.push(['IMPACT SPEED', `${speedText(result.impactSpeed)} closing`]);
  } else {
    out.push(['ENDED BY', result.outcome === 'abandoned' ? 'Flight abandoned' : CAUSE[result.cause] ?? 'Crash']);
    if (result.nearest) {
      const near = TYPE_WORDS[result.nearest.type] ?? { short: result.nearest.type };
      out.push(['NEAREST TARGET', `${capital(near.short)}, ${metres(result.nearest.distance)} away`]);
    } else if (result.freeFlight) {
      out.push(['NEAREST TARGET', 'None on this map']);
    }
    if (result.outcome !== 'abandoned') out.push(['IMPACT SPEED', speedText(result.impactSpeed)]);
  }
  out.push(['FLIGHT TIME', clock(result.flightTime)]);
  out.push(['DISTANCE FLOWN', metres(result.distance)]);
  out.push(['MISSION', pad(seed, 6)]);
  return out;
}

export function createResult(container) {
  const outcome = el('div', { className: 'outcome' });
  const sub = el('p', { className: 'order-text' });
  const list = el('dl', { className: 'facts' });
  const sketch = el('canvas', { className: 'strike-sketch' });
  const retry = el('button', { className: 'go' }, 'RETRY THIS MISSION', el('kbd', {}, 'R'));
  const fresh = el('button', { className: 'go' }, 'NEW MISSION', el('kbd', {}, 'N'));
  const screen = makeScreen(
    container, 'Strike report',
    outcome, sub,
    el('div', { className: 'report-body' }, list, sketch),
    el('div', { className: 'choices' }, retry, fresh),
  );
  screen.panel.classList.add('sheet', 'report');
  screen.panel.parentElement.classList.add('opaque');

  return {
    show({ result, seed, onRetry, onNewSeed }) {
      const r = result ?? { hit: false, outcome: 'miss', flightTime: 0, distance: 0, impactSpeed: 0 };
      const tone = r.hit ? (r.verdict === 'destroyed' ? 'good' : 'part') : (r.freeFlight ? 'none' : 'bad');
      outcome.className = `outcome ${tone}`;
      if (r.hit) {
        outcome.textContent = HEADLINE[r.verdict] ?? 'TARGET HIT';
        sub.textContent = `Hit on the ${(TYPE_WORDS[r.type] ?? { short: r.type }).short}: ${r.where}.`;
      } else if (r.freeFlight) {
        outcome.textContent = 'FLIGHT ENDED';
        sub.textContent = 'There was nothing to strike on this map.';
      } else {
        outcome.textContent = 'MISS';
        sub.textContent = r.outcome === 'abandoned'
          ? 'The drone was given up before it struck anything. One drone, one attempt.'
          : 'The drone was lost without touching a vehicle.';
      }
      list.replaceChildren(...facts(r, seed).flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
      retry.onclick = () => onRetry();
      fresh.onclick = () => onNewSeed();
      sketch.style.display = r.hit ? '' : 'none';
      screen.show();
      if (r.hit) drawStrike(sketch, r);
    },
    hide: screen.hide,
  };
}
