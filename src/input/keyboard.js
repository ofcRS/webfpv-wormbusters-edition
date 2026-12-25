/*
 * keyboard.js: fly without a radio. Keys become stick positions that ease
 * in and out, because a key is all or nothing and a stick is not.
 *
 *   W / S         throttle up / down (it stays where you leave it)
 *   X             throttle to zero
 *   A / D         yaw left / right
 *   Arrow Up/Down pitch forward (nose down) / back
 *   Arrow L/R     roll left / right
 *
 * stepKeyboard is pure; createKeyboard binds it to key events.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/* Full key deflection as a fraction of the stick: acro on keys at full
 * rate is unflyable. */
const DEFLECT = 0.55;
/* Stick units per second toward the key's target, and back to centre. */
const EASE = 5.0;
/* Throttle travel per second while W or S is held. */
const THROTTLE_RATE = 0.55;

export const FLIGHT_KEYS = Object.freeze(['KeyW', 'KeyS', 'KeyX', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

function ease(v, target, dt) {
  const d = target - v;
  const max = EASE * dt;
  return Math.abs(d) <= max ? target : v + Math.sign(d) * max;
}

/* Advance sticks {roll, pitch, yaw, throttle} by dt seconds given the set
 * of held key codes. Mutates and returns sticks. */
export function stepKeyboard(sticks, held, dt) {
  const axis = (neg, pos) => (held.has(pos) ? DEFLECT : 0) - (held.has(neg) ? DEFLECT : 0);
  sticks.roll = ease(sticks.roll, axis('ArrowLeft', 'ArrowRight'), dt);
  sticks.pitch = ease(sticks.pitch, axis('ArrowUp', 'ArrowDown'), dt);
  sticks.yaw = ease(sticks.yaw, axis('KeyA', 'KeyD'), dt);
  let t = sticks.throttle;
  if (held.has('KeyW')) t += THROTTLE_RATE * dt;
  if (held.has('KeyS')) t -= THROTTLE_RATE * dt;
  if (held.has('KeyX')) t = 0;
  sticks.throttle = Math.min(1, Math.max(0, t));
  return sticks;
}

/* target: something with addEventListener (window). */
export function createKeyboard(target) {
  const held = new Set();
  const sticks = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  const kb = {
    /* Bumped on every flight key press, so input.js can see keyboard use. */
    presses: 0,
    sample(dt) {
      return stepKeyboard(sticks, held, dt);
    },
    /* Hands off: centre the sticks. The throttle stays where it was left,
     * so a bird paused in the air is still in the air after. */
    release() {
      held.clear();
      sticks.roll = 0; sticks.pitch = 0; sticks.yaw = 0;
    },
    /* The same, and the throttle cut: for a bird that is parked. */
    clear() {
      kb.release();
      sticks.throttle = 0;
    },
  };
  target.addEventListener('keydown', (ev) => {
    if (!FLIGHT_KEYS.includes(ev.code) || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    ev.preventDefault();
    if (!held.has(ev.code)) kb.presses += 1;
    held.add(ev.code);
  });
  target.addEventListener('keyup', (ev) => held.delete(ev.code));
  target.addEventListener('blur', () => held.clear());
  return kb;
}
