/*
 * flight.js: one drone's flight, stepped at 1 kHz. It owns everything that
 * must happen per physics step: feeding sticks at the radio rate, re-aiming
 * the ground plane, stepping, keeping the two states the renderer
 * interpolates between, and turning what the craft touched into contact
 * events. Pure: no DOM, no Three.js, so missions can be tested under Bun.
 *
 *   const flight = createFlight(sim);
 *   flight.load(terrain, vehicles);        upload the world
 *   flight.spawn({ x, y, yaw });           parked on the ground, disarmed
 *   flight.advance(steps, sticks, onContact);
 *
 * CONTACT EVENTS, passed to onContact(event); return true to stop stepping
 * at once (the rest of the frame's steps are dropped):
 *   {
 *     type: 'contact',
 *     kind,       'ground' | 'tree' | 'house' | 'vehicle'
 *     speed,      m/s. Ground: the craft's speed before the touch. Tree or
 *                 house: closing speed. Vehicle: speed relative to the
 *                 vehicle's surface where it touched.
 *     crash,      true when speed >= CRASH_SPEED (vehicles: always true)
 *     time,       seconds since spawn
 *     pos,        { x, y, z } of the craft
 *     index,      tree or house: its index in terrain.trees / .houses
 *     vehicle,    vehicle: its slot (index in the targets array)
 *     part,       vehicle: 0 hull, 1 camera lens, 2 propeller
 *     point,      vehicle: { x, y, z } world contact point
 *     local,      vehicle: { along, across, up } the point in the vehicle's
 *                 own frame, metres: along + toward its nose, across + to
 *                 its left, up from the road under its centre
 *   }
 * An event fires when a contact BEGINS, not for every step it lasts.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { STATE_DOUBLES, ST } from './sim.js';
import { makeVehiclePoses, readVehiclePoses, readContacts, makeContactReport, readVehicleContacts, setVehicleClock } from './world.js';
import { uploadWorld } from './upload.js';
import { createGroundAimer } from './ground.js';
import { eulerFromQuat, quatFromYaw } from './attitude.js';
import { GRAVITY_SCALE, AIR_SCALE, RC_HZ, PARKED_HEIGHT, CRASH_SPEED, ARM_THROTTLE_LOW, ARM_THROTTLE_START } from '../config/flight.js';

const RC_EVERY = Math.round(1000 / RC_HZ);
const FLAT = { size: 0, heightAt: () => 0, roads: [], trees: [], houses: [] };

export function makeTelemetry() {
  return {
    time: 0, armed: false, armState: 'wait-low', mode: 'ACRO',
    throttle: 0, speed: 0, climb: 0, altitude: 0,
    roll: 0, pitch: 0, heading: 0,
    volts: 0, amps: 0,
    pos: { x: 0, y: 0, z: 0 },
  };
}

export function createFlight(sim) {
  sim.setGravity(GRAVITY_SCALE);
  sim.setAir(AIR_SCALE);

  let terrain = FLAT;
  let world = { shapes: [], roads: 0, vehicles: 0 };
  let ground = createGroundAimer(sim, terrain);
  let step = 0;
  let onGround = true;
  let touching = false;
  let touchingVehicle = false;
  let throttle = 0;
  let angleMode = false;
  const report = makeContactReport();
  const euler = { roll: 0, pitch: 0, heading: 0 };

  const flight = {
    /* The state before and after the latest step: raw 20-double blocks
     * (offsets in sim.js ST). The renderer interpolates prev -> curr. */
    prev: new Float64Array(STATE_DOUBLES),
    curr: new Float64Array(STATE_DOUBLES),
    /* Slot i is vehicle i. Refreshed by advance and spawn. */
    vehiclePoses: makeVehiclePoses(),
    /* 'wait-low': throttle must come down first. 'ready': raise throttle or
     * call arm(). 'armed': motors live. */
    armState: 'wait-low',

    get armed() { return flight.armState === 'armed'; },
    get angleMode() { return angleMode; },
    get terrain() { return terrain; },

    /* Upload a map and its vehicles (placeTargets' array). Call spawn after. */
    load(nextTerrain, vehicles = []) {
      terrain = nextTerrain;
      world = uploadWorld(sim, terrain, vehicles);
      ground = createGroundAimer(sim, terrain);
    },

    /* Reset, park on the terrain at (x, y) facing yaw, motors held, vehicle
     * clock back to zero. The same spawn always gives the same run. */
    spawn({ x = 0, y = 0, yaw = 0 } = {}) {
      sim.reset();
      setVehicleClock(sim, 0);
      const q = quatFromYaw(yaw);
      sim.setPose(x, y, terrain.heightAt(x, y) + PARKED_HEIGHT, q[0], q[1], q[2], q[3], true);
      ground.aim(x, y, true);
      sim.holdMotors(true);
      readContacts(sim, report);
      step = 0;
      onGround = true;
      touching = false;
      touchingVehicle = false;
      throttle = 0;
      flight.armState = 'wait-low';
      sim.readInto(flight.curr);
      flight.prev.set(flight.curr);
      readVehiclePoses(sim, flight.vehiclePoses);
    },

    /* Start the motors now. Refused (false) unless the throttle is low. */
    arm() {
      if (flight.armState !== 'ready') return false;
      flight.armState = 'armed';
      sim.holdMotors(false);
      return true;
    },

    /* Stop the motors. The throttle must come down before the next arm. */
    disarm() {
      flight.armState = 'wait-low';
      sim.holdMotors(true);
    },

    setAngleMode(on) {
      angleMode = Boolean(on);
      sim.setAngleMode(angleMode);
    },

    /*
     * Advance `steps` milliseconds with these sticks ({ roll, pitch, yaw }
     * -1..+1, throttle 0..1) held for all of them. Returns the steps taken.
     */
    advance(steps, sticks, onContact) {
      throttle = sticks.throttle;
      if (flight.armState === 'wait-low' && throttle < ARM_THROTTLE_LOW) flight.armState = 'ready';
      if (flight.armState === 'ready' && throttle > ARM_THROTTLE_START) flight.arm();
      const watchWorld = world.shapes.length > 0 || world.vehicles > 0;
      let taken = 0;
      while (taken < steps) {
        if (step % RC_EVERY === 0) {
          sim.input(step / 1000, sticks.roll, sticks.pitch, sticks.yaw, throttle);
        }
        const curr = flight.prev;
        flight.prev = flight.curr;
        flight.curr = curr;
        ground.aim(flight.prev[ST.X], flight.prev[ST.Y]);
        sim.step(1);
        sim.readInto(curr);
        step += 1;
        taken += 1;
        if (detectContacts(curr, watchWorld, onContact)) break;
      }
      if (world.vehicles > 0) readVehiclePoses(sim, flight.vehiclePoses);
      return taken;
    },

    /* Numbers for the display, from the latest state. */
    telemetry(out = makeTelemetry()) {
      const s = flight.curr;
      eulerFromQuat(s[ST.QW], s[ST.QX], s[ST.QY], s[ST.QZ], euler);
      out.time = s[ST.T];
      out.armed = flight.armed;
      out.armState = flight.armState;
      out.mode = angleMode ? 'ANGLE' : 'ACRO';
      out.throttle = throttle;
      out.speed = Math.hypot(s[ST.VX], s[ST.VY], s[ST.VZ]);
      out.climb = s[ST.VZ];
      /* The parked craft settles 2 mm into the surface; do not show -0.0. */
      out.altitude = Math.max(0, s[ST.Z] - terrain.heightAt(s[ST.X], s[ST.Y]) - PARKED_HEIGHT);
      out.roll = euler.roll;
      out.pitch = euler.pitch;
      out.heading = euler.heading;
      out.volts = s[ST.VOLTS];
      out.amps = s[ST.AMPS];
      out.pos.x = s[ST.X]; out.pos.y = s[ST.Y]; out.pos.z = s[ST.Z];
      return out;
    },
  };

  function baseEvent(kind, speed, s) {
    return {
      type: 'contact', kind, speed, crash: kind === 'vehicle' || speed >= CRASH_SPEED,
      time: s[ST.T], pos: { x: s[ST.X], y: s[ST.Y], z: s[ST.Z] },
    };
  }

  /* True when the consumer asked to stop. */
  function detectContacts(s, watchWorld, onContact) {
    let stop = false;
    const before = flight.prev;
    let roofKind = null;
    let roofIndex = -1;

    if (watchWorld) {
      if (world.vehicles > 0) {
        const hits = readVehicleContacts(sim);
        if (hits.length > 0 && !touchingVehicle && onContact) {
          stop = onContact(vehicleEvent(hits[0], before, s)) === true || stop;
        }
        touchingVehicle = hits.length > 0;
      }
      readContacts(sim, report);
      if (report.steps > 0 && report.shape >= 0) {
        const shape = world.shapes[report.shape];
        if (!touching && onContact) {
          const event = baseEvent(shape.kind, report.closingSpeed, s);
          event.index = shape.index;
          stop = onContact(event) === true || stop;
        }
        touching = true;
      } else {
        touching = false;
      }
      if (report.support >= 0) {
        roofKind = world.shapes[report.support].kind;
        roofIndex = world.shapes[report.support].index;
      }
    }

    /* The ground plane, or a roof standing in for it. */
    const down = sim.groundContacts() > 0;
    if (down && !onGround && onContact) {
      const speed = Math.hypot(before[ST.VX], before[ST.VY], before[ST.VZ]);
      const event = baseEvent(roofKind ?? 'ground', speed, s);
      if (roofKind) event.index = roofIndex;
      stop = onContact(event) === true || stop;
    }
    onGround = down;
    return stop;
  }

  function vehicleEvent(hit, before, s) {
    const pose = readVehiclePoses(sim, flight.vehiclePoses)[hit.slot];
    const speed = Math.hypot(before[ST.VX] - hit.vx, before[ST.VY] - hit.vy, before[ST.VZ] - hit.vz);
    const event = baseEvent('vehicle', speed, s);
    const dx = hit.x - pose.x;
    const dy = hit.y - pose.y;
    event.vehicle = hit.slot;
    event.part = hit.part;
    event.point = { x: hit.x, y: hit.y, z: hit.z };
    event.local = { along: dx * pose.hx + dy * pose.hy, across: dy * pose.hx - dx * pose.hy, up: hit.z - pose.z };
    return event;
  }

  flight.spawn();
  return flight;
}
