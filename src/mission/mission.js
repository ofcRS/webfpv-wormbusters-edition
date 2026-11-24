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
 *     brief,        { count, types, distance, bearing, heading } for the
 *                   mission text (src/mission/plan.js), or null when the
 *                   map has no target
 *     result,       null until 'result', then the object described at
 *                   buildResult below
 *     dispatch(event) -> state
 *   }
 *
 * Events main.js sends:
 *   { type: 'launch' }            the player accepted the briefing
 *   { type: 'frame', time, telemetry, vehicles }
 *                                 once per rendered frame while 'flying' or
 *                                 'impact'. time is seconds of unpaused game
 *                                 time, so timers here need no clock.
 *                                 vehicles is flight.vehiclePoses (optional:
 *                                 without it a miss distance is estimated).
 *   { type: 'contact', ... }      from src/sim/flight.js, see there. Sent
 *                                 only while 'flying'.
 *   { type: 'abandon' }           the player gave the flight up (R)
 *
 * THE RULES. One drone, one attempt. Touching a vehicle is a hit. Any other
 * contact the physics calls a crash is a miss. Lighter touches are ignored:
 * the drone may land, bounce and brush a branch. Giving up is a miss. A hit
 * or a crash holds 'impact' for IMPACT_SECONDS of static, then 'result';
 * giving up goes straight there, since nothing was struck.
 *
 * main.js stops the physics and shows static while state is 'impact', and
 * shows the result screen in 'result'. Retry and new seed build a new
 * mission; they are not events.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { planMission } from './plan.js';
import { describeHit } from './hitlocation.js';
import { routePose } from '../targets/route.js';

export const MISSION_STATES = Object.freeze(['briefing', 'flying', 'impact', 'result']);

/* How long the static holds between the ending contact and the result. */
export const IMPACT_SECONDS = 1.0;

/* Distance from a point to a vehicle's body box, metres; 0 inside it. */
function distanceToBody(pos, pose, v) {
  const dx = pos.x - pose.x;
  const dy = pos.y - pose.y;
  const along = Math.max(0, Math.abs(dx * pose.hx + dy * pose.hy) - v.length / 2);
  const across = Math.max(0, Math.abs(dy * pose.hx - dx * pose.hy) - v.width / 2);
  const up = pos.z - pose.z;
  const vertical = Math.max(0, v.clearance - up, up - v.clearance - v.height);
  return Math.hypot(along, across, vertical);
}

export function createMission({ seed, terrain, targets }) {
  const plan = planMission({ seed, terrain, targets });
  const hasPrimary = targets.some((t) => t.primary);

  /* Flight log, kept from frame events. */
  let armTime = null;       // sim seconds when the motors first ran
  let lastTime = 0;         // sim seconds at the latest frame
  let lastPos = null;       // drone position at the latest frame
  let flown = 0;            // metres since launch (a parked drone adds none)
  let poses = null;         // latest flight.vehiclePoses
  let ending = null;        // the contact that ended the flight
  let impactStart = null;   // game time of the first frame in 'impact'

  function track(pos) {
    if (lastPos) flown += Math.hypot(pos.x - lastPos.x, pos.y - lastPos.y, pos.z - lastPos.z);
    if (!lastPos) lastPos = { x: 0, y: 0, z: 0 };
    lastPos.x = pos.x; lastPos.y = pos.y; lastPos.z = pos.z;
  }

  /* The target nearest to where the flight ended: the briefed group if
   * there is one, otherwise any vehicle. */
  function nearestTarget(pos, time) {
    let best = null;
    const estimate = {};
    targets.forEach((v, slot) => {
      if (hasPrimary && !v.primary) return;
      let pose = poses && poses[slot] && poses[slot].on ? poses[slot] : null;
      /* No poses handed in: where it would be at a steady top speed. */
      if (!pose && terrain.roads[v.road]) pose = routePose(terrain.roads[v.road], v.startDistance + v.speed * time, estimate);
      if (!pose) return;
      const distance = distanceToBody(pos, pose, v);
      if (!best || distance < best.distance) best = { distance, vehicle: slot, type: v.type };
    });
    return best;
  }

  /*
   * The result object:
   *   hit            true when a vehicle was struck
   *   outcome        'hit' | 'miss' | 'abandoned'
   *   vehicle, type  the struck vehicle's slot and type, else null
   *   primary        true when it belongs to the briefed group
   *   where          words for the place struck ('engine deck'), else null
   *   verdict        'destroyed' | 'disabled' | 'damaged', else null
   *   local, part    the contact point in the vehicle's frame and the part
   *                  of the drone that touched (flight.js), else null
   *   cause          a miss: 'ground' | 'tree' | 'house'; else null
   *   nearest        a miss or abandon: { distance, vehicle, type } of the
   *                  closest target's body, or null with no targets
   *   impactSpeed    m/s at the ending contact (relative to the vehicle
   *                  for a hit); 0 when abandoned
   *   flightTime     seconds from the motors starting to the end
   *   distance       metres flown
   *   freeFlight     true when the map had no targets at all
   */
  function buildResult(contact) {
    const endTime = contact ? contact.time : lastTime;
    const endPos = contact ? contact.pos : lastPos;
    if (contact && contact.pos) track(contact.pos);
    const result = {
      hit: false, outcome: contact ? 'miss' : 'abandoned',
      vehicle: null, type: null, primary: false, where: null, verdict: null, local: null, part: null,
      cause: null, nearest: null,
      impactSpeed: contact ? contact.speed : 0,
      flightTime: Math.max(0, endTime - (armTime ?? (contact ? 0 : endTime))),
      distance: flown,
      freeFlight: targets.length === 0,
    };
    const struck = contact && contact.kind === 'vehicle' ? targets[contact.vehicle] : null;
    if (struck) {
      const hit = describeHit(struck, contact.local);
      Object.assign(result, {
        hit: true, outcome: 'hit', vehicle: contact.vehicle, type: struck.type,
        primary: struck.primary === true || !hasPrimary,
        where: hit.where, verdict: hit.verdict, local: { ...contact.local }, part: contact.part ?? null,
      });
    } else {
      if (contact) result.cause = contact.kind;
      if (endPos) result.nearest = nearestTarget(endPos, endTime);
    }
    return result;
  }

  const mission = {
    state: 'briefing',
    launch: plan.launch,
    targetArea: plan.targetArea,
    brief: plan.brief,
    result: null,
    dispatch(event) {
      const { state } = mission;
      if (event.type === 'launch') {
        if (state === 'briefing') mission.state = 'flying';
      } else if (event.type === 'frame') {
        if (event.vehicles) poses = event.vehicles;
        if (state === 'flying' && event.telemetry) {
          const t = event.telemetry;
          if (armTime === null && t.armed) armTime = t.time;
          lastTime = t.time;
          track(t.pos);
        } else if (state === 'impact') {
          if (impactStart === null) impactStart = event.time;
          if (event.time - impactStart >= IMPACT_SECONDS) {
            mission.result = buildResult(ending);
            mission.state = 'result';
          }
        }
      } else if (event.type === 'contact') {
        if (state === 'flying' && (event.kind === 'vehicle' || event.crash)) {
          ending = event;
          mission.state = 'impact';
        }
      } else if (event.type === 'abandon') {
        if (state === 'flying') {
          mission.result = buildResult(null);
          mission.state = 'result';
        }
      }
      return mission.state;
    },
  };
  return mission;
}
