/*
 * huntscene.js: everything one hunt puts into the picture that moves: the
 * men, their vehicle, the tracks, and what a strike leaves. Decides which
 * effect belongs to which event, so that src/main.js does not have to.
 *
 *   createHuntScene({ terrain, hunt, people, thermal, target }) -> {
 *     groups,                     for view.setWorld
 *     update({ time, dt, camera, poses }),
 *                                 every frame the world goes on. time is
 *                                 world seconds, poses flight.vehiclePoses
 *     shot(event, drone),         a person event of type 'shot', fired at
 *                                 drone { x, y, z }
 *     strike(contact, strike),    a bird has ended: the contact event and
 *                                 mission.lastStrike
 *     setThermal(on),             flames show as hot
 *   }
 *
 * Positions are in the physics frame. thermal is createThermal's; the men
 * and the vehicle are marked hot on it here. target is mission.target, the
 * washing machine, or null: it is as cold as the field.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createPeopleMeshes } from './peoplemesh.js';
import { createVehicleMeshes } from './vehicles.js';
import { createEffects } from './effects.js';
import { createTracks } from './tracks.js';
import { createLitter } from './littermesh.js';
import { createWasherMesh } from './washermesh.js';

/* How large a fire each vehicle makes. */
const FIRE_SIZE = { moto: 0.8, van: 1.2, truck: 1.4, apc: 1.5, tank: 1.6 };
/* An engine that runs, and what is left of its warmth after minutes in the
 * snow; a burning one is as hot as the picture goes. */
const ENGINE_HEAT = 0.75;
const COLD_ENGINE = 0.25;
const COOLING_SECONDS = 150;
/* A bullet that misses the drone passes this near, metres. */
const MISS = 1.6;

export function createHuntScene({ terrain, hunt, people, thermal, target = null }) {
  const men = createPeopleMeshes(people.list, { terrain, vehicles: hunt.vehicles });
  const vehicles = createVehicleMeshes(hunt.vehicles);
  const effects = createEffects(terrain);
  const tracks = createTracks(terrain, hunt);
  const litter = createLitter(terrain, hunt);
  const washer = target ? createWasherMesh(target, { terrain }) : null;
  let washerGone = false;
  const engines = hunt.vehicles.map(() => ({ heat: ENGINE_HEAT, burning: false }));
  const from = {};
  const at = {};

  thermal.clear();
  men.figures.forEach((figure, i) => thermal.markHot(figure, () => people.list[i].heat));
  vehicles.models.forEach((model, slot) => thermal.markHot(model, () => engines[slot].heat));

  function wreck(slot, verdict) {
    vehicles.wreck(slot, verdict);
    if (verdict === 'damaged' || engines[slot].burning) return;
    engines[slot].burning = true;
    engines[slot].heat = 1;
    effects.burn(vehicles.firePoint(slot), { size: FIRE_SIZE[hunt.vehicles[slot].type] ?? 1 });
  }

  return {
    groups: [vehicles.group, men.group, tracks.group, effects.group, litter.group, ...(washer ? [washer.group] : [])],

    update({ time, dt, camera, poses }) {
      vehicles.update(poses, dt);
      men.update(people.list, time, camera, poses);
      tracks.update(people.list, poses);
      effects.update(dt, camera);
      engines.forEach((engine, slot) => {
        if (people.vehicles[slot].stopped && !engine.burning) engine.heat += (COLD_ENGINE - engine.heat) * Math.min(1, dt / COOLING_SECONDS);
      });
    },

    shot(event, drone) {
      men.muzzle(event.id, from);
      /* Drawing only: where a miss goes is not part of the hunt. */
      const off = event.hit ? 0 : MISS;
      at.x = drone.x + off * (2 * Math.random() - 1);
      at.y = drone.y + off * (2 * Math.random() - 1);
      at.z = drone.z + off * (2 * Math.random() - 1);
      effects.shot(from, at);
    },

    strike(contact, strike) {
      /* A bird that was shot down falls without going off. */
      if (contact.kind === 'shot') return;
      const washed = target?.destroyed && !washerGone;
      effects.blast(contact.pos, { clears: washed });
      if (contact.kind === 'vehicle') wreck(contact.vehicle, strike.verdict);
      if (washed) {
        washerGone = true;
        washer.wreck();
      }
      for (const c of strike.casualties) {
        if (c.after === 'ok' || c.after === c.before) continue;
        const p = people.list[c.id];
        effects.blood(p, p.thrown);
      }
    },

    setThermal(on) {
      effects.setThermal(on);
    },
  };
}
