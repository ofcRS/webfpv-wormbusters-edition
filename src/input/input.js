/*
 * input.js: the one place the game asks "where are the sticks". It merges
 * the gamepad (through its stored or default mapping) and the keyboard into
 * { roll, pitch, yaw, throttle } in the module's ranges: -1..+1 with +roll
 * right, +pitch nose up, +yaw right, and throttle 0..1.
 *
 * Whichever device moved last is the one flown: touching a stick takes
 * over from the keyboard, pressing a flight key takes over from the radio.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { findGamepad, gamepadName } from './gamepad.js';
import { createKeyboard } from './keyboard.js';
import { applyMapping, defaultMapping, loadMapping, saveMapping } from './mapping.js';

/* Axis travel that counts as "the pilot touched the radio". */
const TOUCH = 0.05;

export function createInput({ target = window, storage = window.localStorage, nav = navigator } = {}) {
  const keyboard = createKeyboard(target);
  const out = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  const padSticks = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  let padId = null;
  let mapping = null;
  let calibrated = false;
  let lastAxes = null;
  let lastPresses = 0;
  let source = 'keyboard';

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
      return out;
    },

    /* Centre the keyboard sticks, leaving its throttle where it is. */
    release() {
      keyboard.release();
    },

    /* Centre the keyboard sticks and cut its throttle. */
    clear() {
      keyboard.clear();
    },
  };
  return input;
}
