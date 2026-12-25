/*
 * settings.js: the player's picture and sound choices, kept in localStorage.
 *
 *   createSettings(storage?) -> {
 *     values,              { videoLook, letterbox, cameraTiltDeg, sound }
 *     set(patch),          change some, store, tell the subscribers
 *     subscribe(fn),       fn(values) now and after every change
 *   }
 *
 * Storage may be missing, full or forbidden (private windows, file: pages):
 * every access is guarded and the game then runs on the defaults, keeping
 * changes for the session only.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { CAMERA_TILT_DEG } from '../config/flight.js';

const KEY = 'fpvstrike.picture.v1';

export const TILT_MIN_DEG = 0;
export const TILT_MAX_DEG = 60;
export const TILT_STEP_DEG = 5;

export const DEFAULTS = Object.freeze({
  /* The analog video look; off is a clean full-resolution picture. */
  videoLook: true,
  /* Show the analog picture as a centred 4:3 frame, as the goggles do,
   * instead of filling the window. */
  letterbox: true,
  cameraTiltDeg: CAMERA_TILT_DEG,
  sound: true,
});

/* Whatever was stored, as a complete and valid settings object. */
export function sanitize(raw) {
  const out = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object') return out;
  if (typeof raw.videoLook === 'boolean') out.videoLook = raw.videoLook;
  if (typeof raw.letterbox === 'boolean') out.letterbox = raw.letterbox;
  if (typeof raw.sound === 'boolean') out.sound = raw.sound;
  if (typeof raw.cameraTiltDeg === 'number' && Number.isFinite(raw.cameraTiltDeg)) {
    out.cameraTiltDeg = Math.min(TILT_MAX_DEG, Math.max(TILT_MIN_DEG, Math.round(raw.cameraTiltDeg)));
  }
  return out;
}

/* Merely touching window.localStorage can throw. */
function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadSettings(storage) {
  try {
    return sanitize(JSON.parse(storage.getItem(KEY)));
  } catch {
    return sanitize(null);
  }
}

/* True when the values reached the storage. */
export function saveSettings(storage, values) {
  try {
    storage.setItem(KEY, JSON.stringify(values));
    return true;
  } catch {
    return false;
  }
}

export function createSettings(storage = browserStorage()) {
  let values = loadSettings(storage);
  const subscribers = [];
  return {
    get values() {
      return { ...values };
    },
    set(patch) {
      values = sanitize({ ...values, ...patch });
      saveSettings(storage, values);
      for (const fn of subscribers) fn({ ...values });
    },
    subscribe(fn) {
      subscribers.push(fn);
      fn({ ...values });
    },
  };
}
