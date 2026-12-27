/*
 * props.test.js: things that can be broken: what a blast does to them, what goes
 * with a vehicle, and a hunt that is over when enough of them are gone.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { expect, test } from 'bun:test';
import { generateTerrain } from '../src/world/terrain.js';
import { placeHunt } from '../src/targets/hunt.js';
import { createPeople } from '../src/targets/people.js';
import { createProps, propBox, PROP_TYPES, MOST_BOXES } from '../src/targets/props.js';
import { tally, leftOf } from '../src/targets/goal.js';
import { SPECIALS, levelById } from '../src/mission/ladder.js';
import { createMission } from '../src/mission/mission.js';
import { listTargets } from '../src/mission/guide.js';
import { createFlight } from '../src/sim/flight.js';
import { headline, kindWord } from '../src/ui/words.js';
import { countWords } from '../src/ui/nextbird.js';
import { loadTestSim, flatTerrain, CENTRED } from './helpers.js';

const terrain = generateTerrain(8);
const bare = (props, more = {}) => ({ kind: 'yard', vehicles: [], people: [], props, goal: { things: props.length }, ...more });
const at = (type, x, y, more = {}) => ({ type, x, y, heading: 0, ...more });

test('every type says what it is, how large and how heavy', () => {
  for (const [type, t] of Object.entries(PROP_TYPES)) {
    expect(`${type} ${typeof t.name}`).toBe(`${type} string`);
    expect(t.size).toHaveLength(3);
    expect(t.mass).toBeGreaterThan(0);
  }
  expect(() => createProps(terrain, bare([at('unicorn', 0, 0)]), 1)).toThrow('unicorn');
});

test('no two specials call different things by one name: the last one would be both', async () => {
  for (const dir of ['targets', 'render']) {
    const names = [];
    for (const id of SPECIALS.map((s) => s.id)) names.push(...Object.keys((await import(`../src/${dir}/props/${id}.js`)).default));
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  }
});

test('near it breaks or flies, further off it stands, and it is struck only once', () => {
  const hunt = bare([at('bunting', 0, 0), at('accordion', 0, 4), at('accordion', 0, 30)]);
  const props = createProps(terrain, hunt, 3);
  expect(props.list.map((p) => [p.id, p.state, p.z])).toEqual(props.list.map((p, i) => [i, 'whole', terrain.heightAt(p.x, p.y)]));
  const pos = { x: 0, y: -0.5, z: terrain.heightAt(0, 0) + 0.3 };
  const hit = props.blast(pos);
  expect(hit.map((c) => [c.id, c.before, c.after])).toEqual([[0, 'whole', 'broken'], [1, 'whole', 'thrown']]);
  expect(hit[0].flight).toBe(null);
  const { from, to, up } = hit[1].flight;
  expect(from).toMatchObject({ x: 0, y: 4 });
  expect(to.y).toBeGreaterThan(from.y);
  expect(up).toBeGreaterThan(1);
  expect(props.list[1]).toMatchObject({ x: to.x, y: to.y, state: 'thrown' });
  expect(props.version).toBe(2);
  expect(props.blast(pos)).toEqual([]);
  /* The same seed throws it the same way. */
  expect(createProps(terrain, hunt, 3).blast(pos)).toEqual(hit);
});

test('what is on a vehicle goes with it, and off it when that is destroyed', () => {
  const level = levelById('outing');
  const hunt = placeHunt(terrain, level.seed, { level });
  expect(hunt).toMatchObject({ kind: 'lorry', enough: 15 });
  expect(hunt.people).toHaveLength(18);
  const props = createProps(terrain, hunt, level.seed, { scale: level.men.blastScale });
  const cake = props.list.find((p) => p.type === 'cake');
  props.ride([{ x: 100, y: 50, z: 7, hx: 0, hy: 1, speed: 5 }]);
  expect([cake.x, cake.y, cake.z, cake.speed].map((v) => Math.round(v * 100) / 100)).toEqual([100, 50.72, 8.6, 5]);
  expect(cake.solid).toBe(false);
  /* Only disabled: what lies loose on them goes, the rest is still aboard. */
  const loose = props.wreck(0, 'disabled', { x: 100, y: 50, z: 8 });
  expect(new Set(loose.map((c) => c.type))).toEqual(new Set(['partyhat', 'balloon']));
  const off = props.wreck(0, 'destroyed', { x: 100, y: 50, z: 8 });
  expect(off.map((c) => c.type)).toEqual(expect.arrayContaining(['cake', 'sparewheel', 'accordion', 'bunting']));
  expect(props.list.every((p) => p.vehicle === null && p.state !== 'whole')).toBe(true);
  /* The cake is in the air for longer than anything, and beside the road. */
  const flight = off.find((c) => c.type === 'cake').flight;
  expect(flight.late).toBe(true);
  expect(Math.max(...off.filter((c) => c.type !== 'cake').map((c) => c.flight.up))).toBeLessThan(flight.up);
  expect(cake.state).toBe('thrown');
  const wheel = off.find((c) => c.type === 'sparewheel').flight;
  expect(Math.hypot(wheel.roll.x - wheel.to.x, wheel.roll.y - wheel.to.y)).toBeGreaterThanOrEqual(20);
});

test('its box is square to the axes, and there are not more of them than the physics has', () => {
  const box = propBox({ x: 10, y: 0, z: 2, heading: Math.PI / 2, size: [4, 1, 3] });
  expect([box.x0, box.x1, box.y0, box.y1, box.z0, box.z1].map((v) => Math.round(v * 1000) / 1000)).toEqual([9.5, 10.5, -2, 2, 2, 5]);
  const many = Array.from({ length: MOST_BOXES + 1 }, (_, i) => at('accordion', i * 3, 0, { solid: true }));
  expect(() => createProps(terrain, bare(many), 1)).toThrow('65');
});

test('a hunt for things: the mission counts them, the help shows them, the next bird goes to them', () => {
  const hunt = { ...bare([at('accordion', 0, 0), at('accordion', 3, 0), at('bunting', 60, 0), at('bunting', 90, 0, { counts: false })]), goal: { things: 3 } };
  const people = createPeople(terrain, hunt, 5);
  const props = createProps(terrain, hunt, 5);
  const level = { ...levelById('roof'), birds: 3, id: 'yard' };
  const mission = createMission({ seed: 5, terrain, hunt, people, props, pace: 'quick', level });
  const { launch } = mission;
  expect(Math.hypot(launch.x, launch.y)).toBeGreaterThan(200);
  expect(mission.tally).toEqual({ out: 0, enough: 3 });
  expect(listTargets({ hunt, people, props, mission }).map((t) => [t.id, t.type])).toEqual([['prop 0', 'thing'], ['prop 1', 'thing'], ['prop 2', 'thing']]);
  mission.dispatch({ type: 'launch' });
  const contact = { type: 'contact', kind: 'prop', prop: 0, crash: true, speed: 20, time: 9, pos: { x: 0, y: 0, z: terrain.heightAt(0, 0) + 0.2 } };
  expect(mission.dispatch(contact)).toBe('impact');
  expect(mission.lastStrike).toMatchObject({ kind: 'prop', where: PROP_TYPES.accordion.name });
  expect(mission.lastStrike.things.map((c) => c.id)).toEqual([0, 1]);
  expect(mission.lastStrike.replay).not.toBe(null);
  expect(mission.tally.out).toBe(2);
  let time = 1;
  const wait = (state) => { for (; mission.state !== state && time < 60; time += 0.1) mission.dispatch({ type: 'frame', time }); return mission.state; };
  expect(wait('flying')).toBe('flying');
  expect(Math.hypot(mission.launch.x - 60, mission.launch.y)).toBeLessThan(145);
  expect(leftOf({ hunt, people, props }).map((p) => p.id)).toEqual([2]);
  mission.dispatch({ type: 'contact', kind: 'trigger', crash: true, speed: 20, time: 9, pos: { x: 60, y: 1, z: terrain.heightAt(60, 1) + 1 } });
  expect(wait('result')).toBe('result');
  expect(mission.result).toMatchObject({ outcome: 'cleared', sortie: 'yard', things: { out: 3, enough: 3, all: 3 } });
  expect(mission.result.things.kinds).toEqual([{ type: 'accordion', out: 2, all: 2 }, { type: 'bunting', out: 1, all: 1 }]);
});

test('men and things may both be asked for, and men nobody asks for do not hold it up', () => {
  const men = (health) => ({ list: [{ id: 0, health, captured: false }] });
  const props = { list: [{ counts: true, state: 'broken' }, { counts: true, state: 'whole' }] };
  const both = { vehicles: [], people: [{}], goal: { men: 1, things: 1 } };
  expect(tally({ hunt: both, people: men('ok'), props }).done).toBe(false);
  expect(tally({ hunt: both, people: men('wounded'), props }).done).toBe(true);
  const things = { ...both, goal: { things: 1 } };
  expect(tally({ hunt: things, people: men('ok'), props }).done).toBe(true);
  expect(leftOf({ hunt: { ...both, goal: { things: 2 } }, people: men('ok'), props })).toEqual([props.list[1]]);
});

test('a solid thing stops the drone, once, and is air when it is broken; one that is not solid never does', async () => {
  const sim = await loadTestSim();
  const flat = flatTerrain();
  const hunt = bare([at('accordion', 6, 0, { solid: true, size: [1, 3, 9] }), at('cake', 3, 0, { size: [0.5, 2, 9] })]);
  const props = createProps(flat, hunt, 1);
  const flight = createFlight(sim);
  flight.load(flat, [], null, { props });
  const flyOn = () => {
    const seen = [];
    flight.setAngleMode(true);
    flight.spawn({ x: 0, y: 0, yaw: 0 }, { air: { altitude: 6 } });
    flight.advance(2500, { ...CENTRED, pitch: -0.7, throttle: 0.4 }, (event) => { seen.push(event); return true; });
    return seen[0];
  };
  const event = flyOn();
  expect(event).toMatchObject({ kind: 'prop', prop: 0, crash: true });
  expect(event.pos.x).toBeGreaterThan(4.8);
  expect(event.speed).toBeGreaterThan(1);
  props.blast(event.pos, { direct: 0 });
  expect(props.list[0].solid).toBe(false);
  expect(flyOn()?.kind).not.toBe('prop');
});

test('the spotter is told what to look at last, and stays for it', () => {
  const level = levelById('outing');
  const map = generateTerrain(level.seed);
  const hunt = placeHunt(map, level.seed, { level });
  const people = createPeople(map, hunt, level.seed, { tuning: level.men });
  const props = createProps(map, hunt, level.seed, { scale: level.men.blastScale });
  const mission = createMission({ seed: level.seed, terrain: map, hunt, people, props, pace: 'quick', level });
  mission.dispatch({ type: 'launch' });
  const cake = props.list.find((p) => p.type === 'cake');
  mission.dispatch({ type: 'contact', kind: 'vehicle', vehicle: 0, crash: true, speed: 20, time: 9, pos: { x: cake.x, y: cake.y, z: cake.z + 1 }, point: { x: cake.x, y: cake.y, z: cake.z }, local: { along: -0.5, across: 0, up: 1.7 } });
  const { encore, wrecks } = mission.lastStrike;
  expect(wrecks).toEqual([{ slot: 0, verdict: 'destroyed' }]);
  expect(encore).toMatchObject({ x: cake.x, y: cake.y });
  /* One good hit in the bed is enough of them. */
  expect(mission.tally).toEqual({ out: 15, enough: 15 });
  let time = 0;
  for (; mission.state !== 'result' && time < 30; time += 0.05) mission.dispatch({ type: 'frame', time });
  expect(time).toBeGreaterThan(mission.lastStrike.replay.seconds + encore.after + 1.5);
  expect(headline(mission.result, level.words)).toBe('PARTY OVER');
  expect(level.words.closing.map(([text]) => text)).toContain(mission.result.line);
});

test('the report on things: a heading that counts them, and words of a special for a kind of its own', () => {
  const result = { outcome: 'partial', kind: 'yard', people: [], things: { out: 2, enough: 5, all: 6, kinds: [] } };
  expect(headline(result)).toBe('2 OF 6 BROKEN');
  expect(headline({ ...result, things: { ...result.things, out: 0 } })).toBe('NOTHING BROKEN');
  expect(kindWord('yard', { kind: 'field##kind of hunt' })).toBe('field');
  expect(countWords([], { out: 2, enough: 5 })).toBe('2 of 5 broken.');
});
