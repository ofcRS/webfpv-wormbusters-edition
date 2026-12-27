/*
 * removal.test.js: the removal firm: a yard that fits beside its road, a truck
 * that sheds all of it, gas bottles that set each other off, a drum that is
 * waited for, and the noise it makes.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { expect, mock, test } from 'bun:test';
import * as vendored from '../vendor/three/three.module.min.js';
import { generateTerrain } from '../src/world/terrain.js';
import { placeHunt } from '../src/targets/hunt.js';
import { navFor } from '../src/targets/nav.js';
import { createPeople } from '../src/targets/people.js';
import { createProps, encoreOf, rollSeconds, rainsUntil, quietAfter, airtime, PROP_TYPES } from '../src/targets/props.js';
import { levelById } from '../src/mission/ladder.js';
import { createMission } from '../src/mission/mission.js';
import { headline, whoWords, kindWord } from '../src/ui/words.js';
import { clatter, coinDown, drumRoll, MOST_NOTES } from '../src/audio/clatter.js';

mock.module('three', () => vendored);
const { PROP_LOOKS, touches } = await import('../src/render/props.js');

const level = levelById('removal');
const terrain = generateTerrain(level.seed);
const place = (seed = level.seed, map = terrain) => placeHunt(map, seed, { level });
const start = () => {
  const hunt = place();
  return { hunt, props: createProps(terrain, hunt, level.seed, { scale: level.men.blastScale }) };
};
const at = (type, x, y, more = {}) => ({ type, x, y, heading: 0, ...more });
const yardOf = (props) => props.list.filter((p) => p.vehicle === null);

test('the yard: thirty to forty things and a few more, in the open, and as many on the truck as it cannot carry', () => {
  const { hunt, props } = start();
  const nav = navFor(terrain);
  const yard = yardOf(props);
  const load = props.list.filter((p) => p.vehicle === 0);
  expect(yard.filter((p) => p.counts).length).toBeGreaterThanOrEqual(35);
  expect(load.filter((p) => p.counts).length).toBeGreaterThanOrEqual(20);
  expect(hunt.people).toHaveLength(2);
  expect(hunt.vehicles[0].crew).toEqual([0, 1]);
  for (const p of yard) {
    expect(nav.open(p.x, p.y, 0.5)).toBe(true);
    expect(nav.roadDistance(p.x, p.y)).toBeGreaterThan(3.5);
  }
  /* Nobody has put one into another. */
  const solid = yard.filter((p) => p.solid);
  for (const a of solid) for (const b of solid) if (a.id < b.id) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.8);
  /* The truck is on its way to it, and not there yet. */
  const [piano] = yard.filter((p) => p.type === 'piano');
  const far = Math.hypot(hunt.people[0].x - piano.x, hunt.people[0].y - piano.y);
  expect(far).toBeGreaterThan(50);
  expect(far).toBeLessThan(100);
  expect(place()).toEqual(hunt);
});

test('other maps have room for it too', () => {
  for (const seed of [3, 8, 12]) {
    const hunt = place(seed, generateTerrain(seed));
    expect(hunt.kind).toBe('loot');
    expect(hunt.props.length).toBeGreaterThan(60);
  }
});

test('one bird does for all of the load, three for enough wherever in the yard they come down', () => {
  const { hunt, props } = start();
  const truck = props.list.find((p) => p.type === 'sofa');
  const pos = { x: truck.x, y: truck.y, z: truck.z + 1 };
  const off = props.wreck(0, 'destroyed', pos);
  expect(off.every((c) => c.flight)).toBe(true);
  expect(props.list.some((p) => p.vehicle === 0)).toBe(false);
  const out = () => props.list.filter((p) => p.counts && p.state !== 'whole').length;
  expect(out()).toBeLessThan(hunt.goal.things);
  /* Aimed no better than at the first thing in sight, twice. */
  for (let bird = 0; bird < 2; bird += 1) {
    const aim = yardOf(props).find((p) => p.state === 'whole' && p.counts);
    props.blast({ x: aim.x + 0.6, y: aim.y, z: aim.z + 0.8 });
  }
  expect(out()).toBeGreaterThanOrEqual(hunt.goal.things);
  expect(props.list.some((p) => p.counts && p.state === 'whole')).toBe(true);
});

test('it is enough to stop the truck: nothing on it was tied down', () => {
  const { hunt, props } = start();
  const sofa = props.list.find((p) => p.type === 'sofa' && p.vehicle === 0);
  props.wreck(0, 'disabled', { x: sofa.x, y: sofa.y, z: sofa.z });
  expect(props.list.filter((p) => p.vehicle === 0 && p.state === 'whole')).toEqual([]);
  expect(props.list.filter((p) => p.counts && p.state !== 'whole').length).toBeLessThan(hunt.goal.things);
});

test('a gas bottle goes off a moment later, by itself, and sets off the next', () => {
  const hunt = { kind: 'yard', vehicles: [], people: [], goal: { things: 1 }, props: [at('gasbottle', 0, 0), at('gasbottle', 4, 0), at('gnome', 7.5, 0), at('gnome', 0, -30)] };
  const props = createProps(terrain, hunt, 4);
  const changes = props.blast({ x: -2, y: 0, z: terrain.heightAt(0, 0) + 0.5 });
  expect(changes.map((c) => c.id)).toEqual([0, 1, 2]);
  const [first, second, gnome] = changes;
  expect(first.delay).toBeGreaterThan(0.2);
  expect(second.delay).toBeGreaterThan(first.delay);
  expect(gnome.delay).toBe(second.delay);
  expect(gnome.by).toBe(second.by);
  expect(gnome.flight).not.toBe(null);
  expect(props.list[3].state).toBe('whole');
  expect(quietAfter(changes)).toBeGreaterThan(second.delay);
});

test('the drum: it rolls a long way, away from the yard, and is waited for where it lies down', () => {
  const { props } = start();
  const drum = props.list.find((p) => p.type === 'drum');
  const yard = yardOf(props);
  const middle = { x: yard.reduce((s, p) => s + p.x, 0) / yard.length, y: yard.reduce((s, p) => s + p.y, 0) / yard.length };
  const changes = props.wreck(0, 'destroyed', { x: drum.x, y: drum.y, z: drum.z + 1 });
  const { flight } = changes.find((c) => c.type === 'drum');
  expect(Math.hypot(flight.roll.x - flight.to.x, flight.roll.y - flight.to.y)).toBeGreaterThanOrEqual(24);
  expect(Math.hypot(flight.roll.x - middle.x, flight.roll.y - middle.y)).toBeGreaterThan(14);
  const encore = encoreOf(changes);
  expect(encore).toMatchObject({ x: flight.roll.x, y: flight.roll.y });
  expect(encore.after).toBeGreaterThan(airtime(flight) + rollSeconds(flight) + PROP_TYPES.drum.settles);
  expect(encore.early).toBeGreaterThan(PROP_TYPES.drum.settles);
  expect(rainsUntil(changes)).toBeGreaterThan(2);
  expect(rainsUntil(changes)).toBeLessThan(4.5);
  /* Everything else lands on one piece of ground and stays. */
  const washer = changes.find((c) => c.type === 'washingmachine');
  expect(touches(washer)).toHaveLength(3);
  expect(touches(washer)[0]).toBeCloseTo(airtime(washer.flight), 1);
});

test('the mission: a few birds, an inventory with every kind once, and a heading of its own', () => {
  const { hunt, props } = start();
  const people = createPeople(terrain, hunt, level.seed, { tuning: level.men });
  const mission = createMission({ seed: level.seed, terrain, hunt, people, props, pace: 'quick', level });
  mission.dispatch({ type: 'launch' });
  const sofa = props.list.find((p) => p.type === 'sofa');
  const hit = (pos, more) => mission.dispatch({ type: 'contact', crash: true, speed: 15, time: 9, pos, ...more });
  hit({ x: sofa.x, y: sofa.y, z: sofa.z + 1 }, { kind: 'vehicle', vehicle: 0, point: { x: sofa.x, y: sofa.y, z: sofa.z }, local: { along: -3, across: 0, up: 3 } });
  expect(mission.lastStrike).toMatchObject({ verdict: 'destroyed' });
  expect(mission.lastStrike.rains).toBeGreaterThan(2);
  let time = 1;
  const wait = () => {
    const since = time;
    for (; mission.state !== 'flying' && mission.state !== 'result' && time < since + 30; time += 0.05) mission.dispatch({ type: 'frame', time });
    /* Even the drum does not keep him sitting there for ever. */
    expect(time - since).toBeLessThan(16);
  };
  wait();
  while (mission.state === 'flying') {
    const aim = props.list.find((p) => p.type !== 'gasbottle' && p.counts && p.state === 'whole');
    hit({ x: aim.x, y: aim.y, z: aim.z + 0.8 }, { kind: 'prop', prop: aim.id });
    wait();
  }
  const { result } = mission;
  expect(result.outcome).toBe('cleared');
  expect(headline(result, level.words)).toBe('NOTHING WILL BE DELIVERED');
  const names = result.things.kinds.map(({ type }) => PROP_TYPES[type].name);
  expect(new Set(names).size).toBe(names.length);
  expect(names.length).toBeLessThanOrEqual(13);
  expect(names).not.toContain(PROP_TYPES.drum.name);
  expect(whoWords('loot', 2, level.words)).toBe(level.words.who);
  expect(kindWord('loot', level.words)).toBe('loot');
});

/* ---- What of it is heard. ---- */

const heardOf = (changes) => clatter(changes.map((c) => ({ ...c, sound: PROP_LOOKS[c.type].sound, touches: touches(c), rolls: rollSeconds(c.flight ?? {}) })));

test('thirty things at once are a clatter and not a roar', () => {
  const { props } = start();
  const drum = props.list.find((p) => p.type === 'drum');
  const heard = heardOf(props.wreck(0, 'destroyed', { x: drum.x, y: drum.y, z: drum.z + 1 }));
  expect(heard.reduce((n, { notes }) => n + notes.length, 0)).toBeLessThanOrEqual(MOST_NOTES);
  expect(heard.length).toBeGreaterThan(12);
  const loud = heard.filter(({ notes }) => notes.length < 30);
  for (const a of loud) expect(loud.filter((b) => Math.abs(b.after - a.after) < 0.035).length).toBeLessThanOrEqual(3);
  /* The drum is heard to the end, whatever else there is. */
  const last = heard.map(({ after, notes }) => after + Math.max(...notes.map(({ at: late = 0 }) => late)));
  expect(Math.max(...last)).toBeGreaterThan(8);
  for (const { notes } of heard) for (const note of notes) expect(note.hz > 20 && note.hz < 12000 && note.peak > 0 && note.peak < 0.8 && note.decay > 0).toBe(true);
});

test('it bounces, softer each time, and the coin lies down faster and faster', () => {
  const sound = { down: [{ hz: 200, decay: 0.1, peak: 0.4 }, { at: 0.2, hz: 900, decay: 0.1, peak: 0.1 }] };
  const heard = clatter([{ id: 0, sound, touches: [1, 1.5, 1.8] }]);
  expect(heard.map(({ after }) => after)).toEqual([1, 1.5, 1.8]);
  const peaks = heard.map(({ notes }) => notes[0].peak);
  expect(peaks[0]).toBeGreaterThan(2 * peaks[1]);
  expect(peaks[1]).toBeGreaterThan(2 * peaks[2]);
  expect(heard[2].notes).toHaveLength(1);
  const gaps = (notes) => { const t = [...new Set(notes.map((n) => n.at))]; return t.slice(1).map((v, i) => v - t[i]); };
  const down = gaps(coinDown(1.6));
  expect(down.every((g, i) => i === 0 || g < down[i - 1])).toBe(true);
  const roll = gaps(drumRoll(1.5)(5));
  expect(roll.every((g, i) => i === 0 || g > roll[i - 1])).toBe(true);
});
