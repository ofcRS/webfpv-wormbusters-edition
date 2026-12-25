/*
 * mission.js: the hunt as a pure state machine. No DOM, no Three.js, no
 * clock of its own, no Math.random(): it only sees the events it is handed,
 * and what they do to the men it does through `people`.
 *
 *   createMission({ seed, terrain, hunt, people, words }) -> {
 *     state,        'briefing' | 'flying' | 'impact' | 'spotter' | 'next' |
 *                   'result'
 *     launch,       { x, y, yaw } where every bird is parked, physics frame
 *     targetArea,   { x, y, radius } for the map
 *     brief,        { kind, count, distance, bearing, intel }
 *     birds,        { total, used, left }; used counts the one in the air
 *     focus,        { x, y, z } the last detonation, for the spotter camera,
 *                   or null
 *     lastStrike,   how the last bird ended (buildStrike below), or null
 *     result,       null until 'result' (buildResult below)
 *     dispatch(event) -> state
 *   }
 * hunt is placeHunt's, people createPeople's. words is dossier.js
 * ({ makeFile, closing, intelLine }); tests hand in their own.
 *
 * Events:
 *   { type: 'launch' }       the next bird goes up: from 'briefing' and 'next'
 *   { type: 'frame', time, telemetry }
 *                            once per rendered frame in every state after the
 *                            briefing. time is seconds of unpaused game time;
 *                            telemetry matters only while 'flying'
 *   { type: 'contact', ... } from src/sim/flight.js, see there
 *   { type: 'capture', id }  the player accepts his surrender
 *   { type: 'abandon' }      from 'flying' the bird is lost, on to 'next' or
 *                            'result'; from 'next' the hunt is over
 * Any other pairing of event and state changes nothing.
 *
 * THE RULES. Any hard contact, or the trigger, sets the warhead off there
 * and then: the men are struck in the same call. A bird that is shot down
 * falls without going off. Then IMPACT_SECONDS of 'impact' (static) and
 * SPOTTER_SECONDS of 'spotter'; the world should go on through the second,
 * and may through 'next' (flight.coast). Then 'next' if anyone is left and a
 * bird is, else 'result'. The hunt is over when every man is dead or captured: a wounded
 * man counts as alive until he has bled out, and if the last one does so
 * while a bird is waiting or in the air, that ends it too.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { planMission } from './plan.js';
import { describeHit } from './hitlocation.js';
import * as dossier from './dossier.js';

export const BIRDS = 3;
export const IMPACT_SECONDS = 1.0;
export const SPOTTER_SECONDS = 6.0;

const SCENERY = new Set(['ground', 'tree', 'house']);

export function createMission({ seed, terrain, hunt, people, words = dossier }) {
  const plan = planMission({ seed, terrain, hunt });

  /* The whole hunt's log. */
  let flightTime = 0;
  let distance = 0;
  let abandoned = false;
  const strikes = [];
  /* Which bird did it to him: person id -> bird number. */
  const doneBy = new Map();
  /* This bird's. */
  let armTime = null;       // sim seconds when its motors first ran
  let lastTime = 0;         // sim seconds at the latest frame
  let lastPos = null;
  let stateSince = null;    // game time of the first frame in this state

  function track(pos) {
    if (lastPos) distance += Math.hypot(pos.x - lastPos.x, pos.y - lastPos.y, pos.z - lastPos.z);
    lastPos = { x: pos.x, y: pos.y, z: pos.z };
  }

  const atLarge = (p) => p.health !== 'dead' && !p.captured;
  const over = () => !people.list.some(atLarge);

  function enter(state) {
    mission.state = state;
    stateSince = null;
    if (state === 'result') mission.result = buildResult();
  }

  function launch() {
    mission.birds.used += 1;
    mission.birds.left -= 1;
    armTime = null;
    lastTime = 0;
    lastPos = null;
    enter('flying');
  }

  function endFlight(time) {
    flightTime += armTime === null ? 0 : Math.max(0, time - armTime);
  }

  /* Metres from a point to the nearest man still at large, or null. */
  function nearest(pos) {
    let best = null;
    for (const p of people.list) {
      if (!atLarge(p)) continue;
      const d = Math.hypot(p.x - pos.x, p.y - pos.y, p.z + p.height / 2 - pos.z);
      if (best === null || d < best) best = d;
    }
    return best;
  }

  /*
   * One bird's end:
   *   bird          1, 2, 3
   *   kind          'person' | 'vehicle' | 'ground' | 'tree' | 'house' |
   *                 'trigger' | 'shot' | 'left' (abandoned)
   *   impactSpeed   m/s; relative to what it struck
   *   casualties    what people.wreck and people.blast returned: everyone
   *                 near enough to notice, unhurt ones with after 'ok'
   *   where, verdict   vehicle: the place struck and the damage, else null
   *   cause         'ground' | 'tree' | 'house' when it struck that, else null
   *   nearest       metres to the nearest man at large just before it went
   *                 off, or null when there was none
   */
  function buildStrike(contact) {
    const strike = {
      bird: mission.birds.used, kind: contact?.kind ?? 'left', impactSpeed: contact?.speed ?? 0,
      casualties: [], where: null, verdict: null,
      cause: contact && SCENERY.has(contact.kind) ? contact.kind : null, nearest: null,
    };
    const pos = contact?.pos ?? lastPos;
    if (pos) strike.nearest = nearest(pos);
    if (!contact || contact.kind === 'shot') return strike;
    if (contact.kind === 'vehicle') {
      const hit = describeHit(hunt.vehicles[contact.vehicle], contact.local);
      strike.where = hit.where;
      strike.verdict = hit.verdict;
      strike.casualties.push(...people.wreck(contact.vehicle, hit.verdict, contact.point ?? pos));
    }
    strike.casualties.push(...people.blast(pos, { direct: contact.kind === 'person' ? contact.person : null }));
    for (const c of strike.casualties) if (c.after !== c.before) doneBy.set(c.id, strike.bird);
    return strike;
  }

  function finishBird(contact) {
    endFlight(contact ? contact.time : lastTime);
    if (contact) {
      track(contact.pos);
      /* A bird that was shot down falls. */
      const down = contact.kind === 'shot' ? terrain.heightAt(contact.pos.x, contact.pos.y) : contact.pos.z;
      mission.focus = { x: contact.pos.x, y: contact.pos.y, z: down };
    }
    mission.lastStrike = buildStrike(contact);
    strikes.push(mission.lastStrike);
  }

  const afterBird = () => enter(over() || mission.birds.left === 0 ? 'result' : 'next');

  /*
   *   outcome      'cleared'    every man dead or captured
   *                'partial'    somebody dead, captured or wounded
   *                'abandoned'  nobody touched, and the player walked away
   *                'nothing'    nobody touched
   *   kind, vehicle (its type, or null), birdsUsed, flightTime (s, motors
   *   on, all birds), distance (m)
   *   people       [{ id, fate, surrendered, how, bird, file }]
   *                fate 'dead' | 'wounded' | 'captured' | 'escaped'; how
   *                'direct' | 'blast' | 'vehicle' | 'bled' | null; bird the
   *                one that did it, also to a man who bled out later
   *   strikes      one per bird, in order
   *   ledger, line from words.closing
   */
  function buildResult() {
    const men = people.list.map((p) => ({
      id: p.id,
      fate: p.health === 'dead' ? 'dead' : p.captured ? 'captured' : p.health === 'wounded' ? 'wounded' : 'escaped',
      surrendered: p.surrendered,
      how: p.how,
      bird: doneBy.get(p.id) ?? null,
      file: words.makeFile(seed, p.id),
    }));
    let outcome = 'nothing';
    if (over()) outcome = 'cleared';
    else if (men.some((m) => m.fate !== 'escaped')) outcome = 'partial';
    else if (abandoned) outcome = 'abandoned';
    const result = { outcome, kind: hunt.kind, vehicle: hunt.vehicles[0]?.type ?? null, birdsUsed: mission.birds.used, flightTime, distance, people: men, strikes };
    const { ledger, line } = words.closing(result, seed);
    return { ...result, ledger, line };
  }

  function onFrame({ time, telemetry }) {
    const { state } = mission;
    stateSince ??= time;
    if (state === 'flying') {
      if (telemetry) {
        if (armTime === null && telemetry.armed) armTime = telemetry.time;
        lastTime = telemetry.time;
        track(telemetry.pos);
      }
      if (over()) {
        endFlight(lastTime);
        enter('result');
      }
    } else if (state === 'impact') {
      if (time - stateSince >= IMPACT_SECONDS) enter('spotter');
    } else if (state === 'spotter') {
      if (time - stateSince >= SPOTTER_SECONDS) afterBird();
    } else if (state === 'next' && over()) {
      enter('result');
    }
  }

  const mission = {
    state: 'briefing',
    launch: plan.launch,
    targetArea: plan.targetArea,
    brief: { ...plan.brief, intel: words.intelLine(hunt.kind, hunt.people.length, seed, hunt.vehicles[0]?.type ?? null) },
    birds: { total: BIRDS, used: 0, left: BIRDS },
    focus: null,
    lastStrike: null,
    result: null,

    dispatch(event) {
      const { state } = mission;
      if (event.type === 'frame') {
        onFrame(event);
      } else if (event.type === 'launch') {
        if (state === 'briefing' || state === 'next') launch();
      } else if (event.type === 'contact') {
        if (state === 'flying' && event.crash) {
          finishBird(event);
          enter('impact');
        }
      } else if (event.type === 'capture') {
        if (state === 'flying' && people.capture(event.id)) {
          doneBy.set(event.id, mission.birds.used);
          if (over()) {
            endFlight(lastTime);
            enter('result');
          }
        }
      } else if (event.type === 'abandon') {
        if (state === 'flying') {
          abandoned = true;
          finishBird(null);
          afterBird();
        } else if (state === 'next') {
          abandoned = true;
          enter('result');
        }
      }
      return mission.state;
    },
  };
  return mission;
}
