/*
 * spottercam.js: the second drone. It hangs high over the last detonation
 * and looks almost straight down, drifting a little and closing in slowly.
 *
 *   poseSpotter(camera, focus, t)
 *
 * focus is { x, y, z, view } in the physics frame, view the metres of ground
 * from top to bottom once it has closed in; low, true when it hangs at a third
 * of its height, for something small that lies open; t the seconds since the view
 * began. Sets the camera's place, attitude and field of view; poseFpvCamera
 * (camera.js) sets its own field of view back.
 *
 *   createSpotterAim() -> {
 *     begin(focus, wentOff, thing),   a new view, over mission.focus. thing:
 *                                   { x, y, z }, what this bird destroyed
 *                                   that was not a man: it is looked at
 *                                   instead, from low down. wentOff false: the bird fell and left nothing to
 *                                   look at but the man who shot it
 *     follow(list, dt, paper) -> focus for poseSpotter
 *   }
 *
 * The operator of the second drone looks at what was done: at the dead man,
 * close, and at whoever is left beside him; with nobody dead, or once the
 * slip is out, at the hole and the nearest man who can still move. list is people.list;
 * paper is true while the slip for the next bird covers the lower part of
 * the picture, and everything is then held a little higher in it.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as THREE from 'three';
import { simPosToThree } from './frame.js';

/* Metres over the focus. A quadcopter with a good lens, not a satellite;
 * well above the tallest tree. */
const HEIGHT = 48;
const HEIGHT_LOW = 16;
/* Metres of ground from the top of the picture to the bottom: at the start,
 * where it settles, and over a body. */
const VIEW_WIDE = 38;
const VIEW_SETTLED = 26;
const VIEW_BODY = 13;
const VIEW_LOW_WIDE = 12;
const VIEW_THING = 5;
const ZOOM_SECONDS = 4;
const ZOOM_LOW_SECONDS = 1.4;
/* It is never quite overhead: this far to the side, metres. */
const ASIDE = 7;

const at = new THREE.Vector3();
const eye = new THREE.Vector3();
const north = new THREE.Vector3();

export function poseSpotter(camera, focus, t) {
  const time = Math.max(0, t);
  simPosToThree(focus.x, focus.y, focus.z, at);
  const height = focus.low ? HEIGHT_LOW : HEIGHT;
  const wide = focus.low ? VIEW_LOW_WIDE : VIEW_WIDE;
  /* From low down it closes in at once: there is not long to look. */
  const zoomSeconds = focus.low ? ZOOM_LOW_SECONDS : ZOOM_SECONDS;
  /* A slow swing round the point, and the small corrections of a hover. */
  const swing = 0.9 + time * 0.045;
  eye.set(
    at.x + Math.cos(swing) * ASIDE + 0.35 * Math.sin(time * 0.7),
    at.y + height + 0.4 * Math.sin(time * 0.43),
    at.z + Math.sin(swing) * ASIDE + 0.3 * Math.sin(time * 0.9 + 1),
  );
  camera.position.copy(eye);
  /* The aim lags and wanders by a hand's breadth on the ground. */
  at.x += 0.5 * Math.sin(time * 0.53 + 2);
  at.z += 0.4 * Math.sin(time * 0.81);
  camera.up.copy(north.set(0, 0, -1));
  camera.lookAt(at);
  camera.up.set(0, 1, 0);
  const zoom = Math.min(1, time / zoomSeconds);
  const eased = zoom * zoom * (3 - 2 * zoom);
  const view = wide + ((focus.view ?? VIEW_SETTLED) - wide) * eased;
  const fov = (2 * Math.atan(view / 2 / height) * 180) / Math.PI;
  if (camera.fov !== fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}

/* He is followed out to here, metres; beyond it he has got away. */
const FOLLOW_REACH = 45;
/* The hole stays this near the middle, metres, or it leaves the picture. */
const HOLE_REACH = 9;
/* A body this near the hole is this bird's doing, and a living man this near
 * the body fits into the picture with it. */
const BODY_REACH = 10;
const BESIDE = 8;
/* How far the slip pushes the view, as a share of what is seen, and how
 * quickly the operator moves. */
const PAPER_SHIFT = 0.154;
const FOLLOW_RATE = 1.7;

export function createSpotterAim() {
  const hole = { x: 0, y: 0, z: 0 };
  const now = { x: 0, y: 0, z: 0, view: VIEW_SETTLED, low: false };
  let holds = true;

  return {
    begin(focus, wentOff, thing = null) {
      Object.assign(hole, thing ? { x: thing.x, y: thing.y, z: thing.z } : focus);
      Object.assign(now, hole, { view: thing ? VIEW_THING : VIEW_SETTLED, low: thing !== null });
      holds = wentOff;
    },
    follow(list, dt, paper) {
      if (now.low) return now;
      let man = null;
      let near = FOLLOW_REACH;
      let body = null;
      let bodyAt = BODY_REACH;
      for (const p of list) {
        const d = Math.hypot(p.x - hole.x, p.y - hole.y);
        if (p.health === 'dead') {
          if (d < bodyAt) {
            bodyAt = d;
            body = p;
          }
        } else if (!p.captured && d < near) {
          near = d;
          man = p;
        }
      }
      let { x, y } = hole;
      let view = VIEW_SETTLED;
      const apart = body && man ? Math.hypot(man.x - body.x, man.y - body.y) : 0;
      if (body && (apart < BESIDE || !paper)) {
        /* The body, and half way to whoever is beside it. One who has run
         * is looked for when this has been seen. */
        const beside = man && apart < BESIDE ? man : body;
        x = (body.x + beside.x) / 2;
        y = (body.y + beside.y) / 2;
        view = Math.min(VIEW_SETTLED, VIEW_BODY + (beside === body ? 0 : apart));
      } else if (man && near > 0.1) {
        const k = Math.min(holds ? 0.6 : 1, (holds ? HOLE_REACH : FOLLOW_REACH) / near);
        x += (man.x - hole.x) * k;
        y += (man.y - hole.y) * k;
      }
      const ease = 1 - Math.exp(-dt * FOLLOW_RATE);
      /* North is up in the picture, so looking further south lifts it all. */
      now.x += (x - (paper ? PAPER_SHIFT * view : 0) - now.x) * ease;
      now.y += (y - now.y) * ease;
      now.view += (view - now.view) * ease;
      return now;
    },
  };
}
