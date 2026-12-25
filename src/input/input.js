/*
 * input.js: the one place the game asks "where are the sticks". It merges
 * the gamepad (through its stored or default mapping) and the keyboard into
 * { roll, pitch, yaw, throttle } in the module's ranges: -1..+1 with +roll
 * right, +pitch nose up, +yaw right, and throttle 0..1.
 *
 * Whichever device moved last is the one flown: touching a stick takes
 * over from the keyboard, pressing a flight key takes over from the radio.
 *
 * setAssisted(on) says what the throttle means. Off, it is a throttle. On,
 * it is a climb command: 0.5 hold, 1 climb, 0 sink. The keyboard's springs
 * back to the middle and a radio's gets a dead band there. Nothing calls it
 * yet: no flight mode reads the throttle that way (docs/design-notes.md).
 *
 * touched says whether anything has been done with the controls since the last
 * clear(), that is, with this bird: a flight key pressed or still held, or a
 * stick of the radio moved off its middle.
 *
 * A bird that starts in the air has its throttle at hover, while the radio's
 * stick usually lies at the bottom. So after clear({ air: true }) the radio
 * flies on hover throttle until its stick has come up to meet it.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { findGamepad, gamepadName } from './gamepad.js';
import { createKeyboard, HOVER_THROTTLE } from './keyboard.js';
import { applyMapping, deadenMiddle, defaultMapping, loadMapping, saveMapping } from './mapping.js';

/* Axis travel that counts as "the pilot touched the radio". */
const TOUCH = 0.05;
/* The radio's throttle has met the hover throttle when it is this near. */
const MEETS = 0.04;
/* A stick this far off its middle is being flown. */
const OFF_CENTRE = 0.12;

/* Merely touching window.localStorage can throw; the mapping functions put up
 * with null. */
function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function createInput({ target = window, storage = browserStorage(), nav = navigator } = {}) {
  const keyboard = createKeyboard(target);
  const out = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  const padSticks = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  let padId = null;
  let mapping = null;
  let calibrated = false;
  let lastAxes = null;
  let lastPresses = 0;
  let source = 'keyboard';
  let assisted = false;
  let waiting = false;        // for the radio's throttle to come up
  let touched = false;
  let pressesBefore = 0;      // keyboard.presses at the last clear

  function adopt(pad) {
    padId = pad.id;
    const stored = loadMapping(storage, pad.id);
    calibrated = stored !== null;
    mapping = stored ?? defaultMapping(pad.mapping === 'standard');
    lastAxes = Array.from(pad.axes);
    source = 'gamepad';
  }

  const input = {
    /* 'gamepad' or 'keyboard': what sample() is returning. */
    get source() { return source; },
    /* Whether the pilot has done anything with this bird yet. */
    get touched() { return touched; },
    /* { id, name, calibrated } of the connected device, or null. */
    get device() {
      const pad = findGamepad(nav);
      return pad ? { id: pad.id, name: gamepadName(pad), calibrated: pad.id === padId && calibrated } : null;
    },

    /* Raw axes of the connected device (for the calibration screen), or null. */
    rawAxes() {
      const pad = findGamepad(nav);
      return pad ? pad.axes : null;
    },

    /* Store a mapping for the connected device and use it from now on. */
    setMapping(next) {
      const pad = findGamepad(nav);
      if (!pad) return false;
      saveMapping(storage, pad.id, next);
      padId = pad.id;
      mapping = next;
      calibrated = true;
      return true;
    },

    /* Sticks now. dt is the frame time in seconds (keyboard easing only);
     * 0 while nobody is flying, or keys pressed in a menu move the throttle. */
    sample(dt) {
      const keys = keyboard.sample(dt);
      const pad = findGamepad(nav);
      if (pad) {
        if (pad.id !== padId) adopt(pad);
        for (let i = 0; i < pad.axes.length; i += 1) {
          if (Math.abs(pad.axes[i] - lastAxes[i]) > TOUCH) {
            source = 'gamepad';
            lastAxes = Array.from(pad.axes);
            break;
          }
        }
      } else if (padId !== null) {
        padId = null;
        source = 'keyboard';
      }
      if (keyboard.presses !== lastPresses) {
        lastPresses = keyboard.presses;
        source = 'keyboard';
      }
      const from = source === 'gamepad' && pad ? applyMapping(pad.axes, mapping, padSticks) : keys;
      out.roll = from.roll; out.pitch = from.pitch; out.yaw = from.yaw; out.throttle = from.throttle;
      if (from === padSticks) {
        if (from.throttle > HOVER_THROTTLE - MEETS) waiting = false;
        if (assisted) out.throttle = deadenMiddle(from.throttle);
        else if (waiting) out.throttle = HOVER_THROTTLE;
        if (!waiting || Math.max(Math.abs(from.roll), Math.abs(from.pitch), Math.abs(from.yaw)) > OFF_CENTRE) touched = true;
      } else if (keyboard.down || keyboard.presses !== pressesBefore) touched = true;
      return out;
    },

    /* Whether the throttle is a climb command, see above. */
    setAssisted(on) {
      assisted = Boolean(on);
      keyboard.setAssisted(assisted);
    },

    /* Slow throttle and yaw keys, for the self-levelling mode. */
    setGentle(on) {
      keyboard.setGentle(on);
    },

    /* Centre the keyboard sticks, leaving its throttle where it is. */
    release() {
      keyboard.release();
    },

    /* Centre the keyboard sticks and cut its throttle, or with { air: true }
     * leave it at hover for a bird that starts flying. */
    clear(options) {
      waiting = options?.air === true;
      touched = false;
      pressesBefore = keyboard.presses;
      keyboard.clear(options);
    },
  };
  return input;
}
