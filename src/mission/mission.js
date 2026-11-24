/*
 * mission.js: the mission as a pure state machine. No DOM, no Three.js, no
 * clock of its own, no Math.random(): it only sees the events it is handed.
 *
 * INTERFACE (docs/interfaces.md, "Mission")
 *
 *   createMission({ seed, terrain, targets }) -> {
 *     state,        'briefing' | 'flying' | 'impact' | 'result'
 *     launch,       { x, y, yaw } where the drone is parked, physics frame,
 *                   yaw in radians counter-clockwise from +x
 *     targetArea,   { x, y, radius } for the briefing map, or null
 *     result,       null until 'result', then { hit, vehicle, type, where,
 *                   impactSpeed, flightTime }
 *     dispatch(event) -> state
 *   }
 *
 * Events main.js sends:
 *   { type: 'launch' }            the player accepted the briefing
 *   { type: 'frame', time, telemetry }
 *                                 once per rendered frame while 'flying' or
 *                                 'impact'. time is seconds of unpaused game
 *                                 time, so timers here need no clock.
 *   { type: 'contact', ... }      from src/sim/flight.js, see there. Sent
 *                                 only while 'flying'.
 *
 * main.js stops the physics and shows static while state is 'impact', and
 * shows the result screen in 'result'. Retry and new seed build a new
 * mission; they are not events.
 *
 * STUB: no briefing, never ends. Contacts are ignored, so the test field
 * can be crashed into and reset with R.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const MISSION_STATES = Object.freeze(['briefing', 'flying', 'impact', 'result']);

export function createMission({ seed, terrain, targets }) {
  const mission = {
    state: 'flying',
    launch: { x: 0, y: 0, yaw: 0 },
    targetArea: null,
    result: null,
    dispatch(event) {
      if (mission.state === 'briefing' && event.type === 'launch') mission.state = 'flying';
      return mission.state;
    },
  };
  return mission;
}
