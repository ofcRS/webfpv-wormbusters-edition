/*
 * layout.js: where the recognisable parts of each vehicle sit inside its
 * body box. The drawn model (src/render/vehiclemodels.js) and the hit
 * naming (src/mission/damage.js) both read these numbers, so "the cab" on
 * the result screen is the cab that was drawn.
 *
 * Vehicle frame, metres: `along` from the body's centre, + toward the nose;
 * `across` from the centre line, + to the left; `up` from the road.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const VEHICLE_LAYOUT = Object.freeze({
  /* Cab-over 6x6: the cab fills the nose, the tarped bed the rest. */
  truck: Object.freeze({
    cabRear: 1.7,        // the cab is everything ahead of this
    cabTop: 2.85,
    bedFloor: 1.3,       // below this on the side is frame, tanks and wheels
  }),
  /* Eight-wheeled carrier: driver in front, small turret behind him, troops
   * amidships, engine in the tail. */
  apc: Object.freeze({
    deck: 2.0,           // hull roof
    wheelTop: 1.1,
    turretAlong: 1.2,    // turret centre
    turretRadius: 0.75,
    engineFront: -1.6,   // the engine bay is everything behind this
    cabinRear: 2.0,      // driver and commander sit ahead of this
  }),
  /* Main battle tank: turret amidships, engine under the rear deck. */
  tank: Object.freeze({
    deck: 1.35,          // hull roof
    trackTop: 1.05,
    turretAlong: 0.3,    // turret centre
    turretHalfLength: 1.55,
    turretHalfWidth: 1.35,
    engineFront: -1.3,   // the engine deck is everything behind this
  }),
});
