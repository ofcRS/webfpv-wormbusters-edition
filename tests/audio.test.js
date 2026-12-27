/*
 * audio.test.js: the arithmetic of the sound (src/audio/sound.js) and the
 * rules of the player around it (src/audio/audio.js) with a fake context:
 * when it runs, when it freezes, and what reaches the graph.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect } from 'bun:test';
import {
  createMixer, createTicker, tickGap, shotTiming, thumpDelay, thumpNear, reportPlan, motorPartials,
  limitCurve, driveCurve, clipCurve, fillNoise, fillCrackle, CEILING,
} from '../src/audio/sound.js';
import { createAudio } from '../src/audio/audio.js';

const HOVER = {
  time: 5, armed: true, throttle: 0.4, amps: 13.7, speed: 1, climb: 0,
  roll: 0, pitch: 0, link: 1, pos: { x: 0, y: 0, z: 20 },
};
const flyMix = (change) => ({ ...createMixer().update({ ...HOVER, ...change }, 'flying') });
const finite = (mix) => Object.values(mix).every(Number.isFinite);

test('motors rise in pitch, level and grit with power', () => {
  const idle = flyMix({ amps: 0.3, throttle: 0 });
  const hover = flyMix({});
  const full = flyMix({ amps: 130, throttle: 1 });
  for (const field of ['motor0', 'motorGain', 'drive', 'tone', 'propGain']) {
    expect(hover[field]).toBeGreaterThan(idle[field]);
    expect(full[field]).toBeGreaterThan(hover[field]);
  }
  expect(idle.motorGain).toBeGreaterThan(0);
  expect(new Set([hover.motor0, hover.motor1, hover.motor2, hover.motor3]).size).toBe(4);
});

test('a dive strains the motors', () => {
  const level = flyMix({ speed: 30 });
  const dive = flyMix({ speed: 30, climb: -25 });
  expect(dive.motor0).toBeGreaterThan(level.motor0 * 1.1);
  expect(dive.drive).toBeGreaterThan(level.drive);
  expect(level.flutter).toBe(0);
  expect(dive.flutter).toBeGreaterThan(0.9);
});

test('wind follows speed, hiss follows the link', () => {
  expect(flyMix({ speed: 30 }).windGain).toBeGreaterThan(20 * flyMix({ speed: 3 }).windGain);
  let last = -1;
  for (const link of [1, 0.8, 0.5, 0.2, 0]) {
    const m = flyMix({ link });
    expect(m.hissGain).toBeGreaterThan(last);
    last = m.hissGain;
  }
  expect(flyMix({ link: 0.2 }).motorGain).toBeLessThan(flyMix({}).motorGain);
  expect(flyMix({ link: 0.9 }).crackleGain).toBe(0);
  expect(flyMix({ link: undefined })).toEqual(flyMix({}));
});

test('a roll pulls left and right motors apart; a respawn does not', () => {
  const mixer = createMixer();
  mixer.update({ ...HOVER, time: 1, roll: 0 }, 'flying');
  const m = mixer.update({ ...HOVER, time: 1.016, roll: 0.08 }, 'flying');
  expect(m.motor0 / m.motor1).toBeGreaterThan(1.02);
  mixer.update({ ...HOVER, time: 0, roll: 2 }, 'flying');
  expect(mixer.mix.motor0 / mixer.mix.motor1).toBeCloseTo(1 / 1.0066, 4);
});

test('disarmed motors and screens without a bird are silent', () => {
  expect(flyMix({ armed: false }).motorGain).toBe(0);
  const mixer = createMixer();
  mixer.update({ ...HOVER, speed: 30, link: 0.1 }, 'flying');
  for (const screen of ['briefing', 'result', 'loading', 'error', 'paused', 'calibrate']) {
    const m = mixer.update(HOVER, screen);
    for (const field of Object.keys(m).filter((f) => f.endsWith('Gain'))) expect(m[field]).toBe(0);
  }
  const impact = { ...mixer.update(HOVER, 'impact') };
  expect(impact.motorGain).toBe(0);
  expect(impact.hissGain).toBeGreaterThan(0.1);
  const spotter = mixer.update(HOVER, 'spotter');
  expect(spotter.hissGain + spotter.motorGain + spotter.windGain).toBeLessThan(0.03);
});

test('broken telemetry never reaches a parameter', () => {
  const bad = { time: NaN, armed: true, throttle: NaN, amps: NaN, speed: NaN, climb: undefined, roll: NaN, pitch: Infinity, link: NaN };
  expect(finite(createMixer().update(bad, 'flying'))).toBe(true);
  expect(finite(createMixer().update({}, 'flying'))).toBe(true);
  expect(finite(flyMix({ amps: 9000, speed: 900, climb: -900, link: -4 }))).toBe(true);
});

test('the mixer hands back one object', () => {
  const mixer = createMixer();
  expect(mixer.update(HOVER, 'flying')).toBe(mixer.update(HOVER, 'impact'));
});

test('a shot cracks first, thumps later, and fades with distance', () => {
  const near = shotTiming(20);
  const far = shotTiming(300);
  expect(near.crack).toBeLessThan(near.thump);
  expect(far.thump).toBeCloseTo(300 / 343, 5);
  expect(far.gain).toBeLessThan(near.gain / 3);
  expect(far.hz).toBeLessThan(near.hz);
  expect(shotTiming(undefined)).toEqual(shotTiming(60));
  expect(thumpDelay(undefined)).toBeGreaterThan(0.8);
  expect(thumpDelay(0)).toBe(0);
});

test('the hit is a far thump from the second drone, and a bang from beside it', () => {
  expect(thumpNear(undefined)).toBe(0);
  expect(thumpNear(330)).toBe(0);
  expect(thumpNear(0)).toBe(1);
  expect(thumpNear(20)).toBeGreaterThan(0.75);
  expect(thumpNear(20)).toBeLessThan(1);
  expect(thumpDelay(20)).toBeLessThan(0.1);
});

test('the phone rings once and breaks up once, in order', () => {
  const plan = reportPlan();
  expect(plan).toEqual(reportPlan());
  expect(plan.start).toBeGreaterThan(3);
  expect(plan.breakAt).toBeGreaterThan(plan.start + 2);
  expect(plan.end).toBeGreaterThan(plan.breakAt);
  expect(plan.end).toBeLessThan(16);
  for (let i = 1; i < plan.notes.length; i += 1) {
    expect(plan.notes[i].at).toBeGreaterThanOrEqual(plan.notes[i - 1].at + plan.notes[i - 1].hold);
  }
  for (let i = 1; i < plan.gates.length; i += 1) {
    expect(plan.gates[i].at).toBeGreaterThan(plan.gates[i - 1].at + plan.gates[i - 1].off);
  }
  for (const n of plan.notes) expect(n.hz > 400 && n.hz < 2500 && n.hold > 0.02).toBe(true);
});

test('the ticks quicken as he gets nearer, sink when he does not, and stop when nobody moves', () => {
  expect(tickGap(5)).toBeLessThan(0.2);
  expect(tickGap(1000)).toBe(tickGap(300));
  for (let d = 10; d < 300; d += 10) expect(tickGap(d + 10)).toBeGreaterThan(tickGap(d));
  /* Seconds of flight at a steady closing speed, 60 frames each. */
  const fly = (from, speed, seconds) => {
    const ticker = createTicker();
    const ticks = [];
    for (let t = 0; t < seconds; t += 1 / 60) {
      const tick = ticker.update(from - speed * t, t);
      if (tick) ticks.push(tick);
    }
    return ticks;
  };
  const far = fly(200, 10, 4);
  const near = fly(50, 10, 4);
  expect(new Set(far)).toEqual(new Set(['warmer']));
  expect(near.length).toBeGreaterThan(far.length);
  const away = fly(50, -10, 4);
  expect(new Set(away)).toEqual(new Set(['colder']));
  expect(away.length).toBeLessThan(near.length / 2);
  expect(fly(50, 0.2, 4)).toEqual([]);
  /* Another man is not a movement, and nobody is nothing. */
  const ticker = createTicker();
  ticker.update(200, 0);
  expect(ticker.update(30, 0.016)).toBe(null);
  expect(ticker.update(null, 0.03)).toBe(null);
  expect(ticker.update(NaN, 0.05)).toBe(null);
});

test('curves are odd-ended, rising and inside the ceiling', () => {
  for (const c of [limitCurve(), driveCurve(), clipCurve()]) {
    for (let i = 1; i < c.length; i += 1) expect(c[i]).toBeGreaterThanOrEqual(c[i - 1]);
    expect(Math.abs(c[(c.length - 1) / 2])).toBeLessThan(1e-6);
  }
  const limit = limitCurve();
  expect(Math.max(...limit)).toBeLessThanOrEqual(CEILING);
  expect(Math.min(...limit)).toBeGreaterThanOrEqual(-CEILING);
  expect(motorPartials().real[0]).toBe(0);
});

test('noise is repeatable, level and in range', () => {
  const a = fillNoise(new Float32Array(20000), 7);
  expect(a).toEqual(fillNoise(new Float32Array(20000), 7));
  expect(Math.abs(a.reduce((x, y) => x + y, 0) / a.length)).toBeLessThan(0.02);
  expect(a.every((x) => x >= -1 && x <= 1)).toBe(true);
  const c = fillCrackle(new Float32Array(48000), 45, 48000, 11);
  expect(c.every((x) => Math.abs(x) <= 1)).toBe(true);
  expect(c.some((x) => Math.abs(x) > 0.2)).toBe(true);
});

/* --- the player, with a context that only remembers what it was told --- */

function rig() {
  const log = [];
  const ctx = {
    state: 'suspended', currentTime: 0,
    resume() { log.push('resume'); ctx.state = 'running'; return Promise.resolve(); },
    suspend() { log.push('suspend'); ctx.state = 'suspended'; return Promise.resolve(); },
  };
  const graph = {
    set() { log.push('set'); },
    level(on) { log.push(on ? 'up' : 'down'); },
    play(name, when, opts) { log.push(opts.distance === undefined ? name : `${name}@${opts.distance}`); },
    startReport() { log.push('report+'); },
    stopReport() { log.push('report-'); },
  };
  const audio = createAudio(() => ctx, () => graph);
  return { audio, ctx, log, take: () => log.splice(0) };
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('nothing happens before unlock', () => {
  const { audio, take } = rig();
  audio.update(HOVER, null, 'flying');
  audio.play('blast');
  expect(take()).toEqual([]);
  audio.unlock();
  expect(take()).toEqual(['up', 'resume']);
  audio.unlock();
  expect(take()).toEqual([]);
});

test('pause fades, then freezes the clock; resume brings it back', async () => {
  const { audio, take } = rig();
  audio.unlock();
  audio.update(HOVER, null, 'flying');
  take();
  audio.update(HOVER, null, 'paused');
  audio.play('shot', { distance: 10 });
  audio.unlock();
  expect(take()).toEqual(['down']);
  await wait(170);
  expect(take()).toEqual(['suspend']);
  audio.update(HOVER, null, 'calibrate');
  audio.update(HOVER, null, 'paused');
  expect(take()).toEqual([]);
  audio.update(HOVER, null, 'flying');
  expect(take()).toEqual(['up', 'resume', 'set']);
  /* A quick double tap never reaches the suspend. */
  audio.update(HOVER, null, 'paused');
  audio.update(HOVER, null, 'flying');
  await wait(170);
  expect(take()).not.toContain('suspend');
});

test('a resume that overtakes a slow suspend is not lost', async () => {
  const { audio, ctx, take } = rig();
  ctx.suspend = () => Promise.resolve();   // state still says 'running'
  audio.unlock();
  audio.update(HOVER, null, 'flying');
  audio.update(HOVER, null, 'paused');
  await wait(170);
  take();
  audio.update(HOVER, null, 'flying');
  expect(take()).toEqual(['up', 'resume', 'set']);
});

test('after a call the sound comes back by itself, but not into a pause', () => {
  const { audio, ctx, take } = rig();
  audio.unlock();
  audio.update(HOVER, null, 'flying');
  take();
  const turn = (state) => { ctx.state = state; ctx.onstatechange(); };
  turn('interrupted');
  audio.unlock();
  expect(take()).toEqual(['resume']);
  turn('interrupted');
  turn('suspended');
  expect(take()).toEqual(['resume']);
  audio.update(HOVER, null, 'paused');
  take();
  turn('interrupted');
  turn('suspended');
  expect(take()).toEqual([]);
});

test('the report starts with its screen and ends with it', () => {
  const { audio, take } = rig();
  audio.unlock();
  audio.update(HOVER, null, 'spotter');
  take();
  audio.update(HOVER, null, 'result');
  expect(take()).toEqual(['report+', 'set']);
  audio.update(HOVER, null, 'result');
  audio.update(HOVER, null, 'briefing');
  expect(take()).toEqual(['set', 'report-', 'set']);
});

test('a shot by id is measured from the man to the drone', () => {
  const { audio, take } = rig();
  audio.unlock();
  audio.update(HOVER, { list: [{ id: 0, x: 0, y: 0, z: 0 }, { id: 1, x: 0, y: 15, z: 0 }] }, 'flying');
  take();
  audio.play('shot', { type: 'shot', id: 1 });
  audio.play('shot', { distance: 80 });
  audio.play('shot', { id: 9 });
  expect(take()).toEqual(['shot@25', 'shot@80', 'shot']);
});

test('the search ticks only while flying', () => {
  const { audio, ctx, take } = rig();
  audio.near(50);
  audio.unlock();
  const search = (screen) => {
    audio.update(HOVER, null, screen);
    take();
    for (let i = 0; i < 120; i += 1) {
      ctx.currentTime += 1 / 60;
      audio.near(60 - i / 6);
    }
    return take();
  };
  expect(search('flying')).toContain('warmer');
  expect(search('spotter')).toEqual([]);
  expect(search('flying')).toContain('warmer');
});

test('while the last picture is held there is nothing to hear', () => {
  const mixer = createMixer();
  expect(mixer.update({ ...HOVER, speed: 20 }, 'flying').motorGain).toBeGreaterThan(0);
  const { motorGain, windGain, hissGain, settle } = mixer.update(HOVER, 'held');
  expect([motorGain, windGain, hissGain]).toEqual([0, 0, 0]);
  expect(settle).toBeLessThan(0.01);
  expect(mixer.update(HOVER, 'impact').hissGain).toBeGreaterThan(0.1);
});

test('a refused context stays quiet and does not save sounds up', async () => {
  const { audio, ctx, take } = rig();
  ctx.resume = () => Promise.reject(new Error('no gesture'));
  audio.unlock();
  audio.play('arm');
  audio.update(HOVER, null, 'flying');
  expect(take()).toEqual(['up', 'arm']);
  await wait(550);
  audio.play('notice');
  expect(take()).toEqual([]);
});

test('no WebAudio, no trouble', () => {
  for (const make of [() => null, () => { throw new Error('no device'); }]) {
    const audio = createAudio(make);
    audio.unlock();
    audio.update(HOVER, null, 'flying');
    audio.play('blast');
    audio.setMuted(true);
    expect(audio.muted).toBe(true);
  }
});

test('somebody else\'s engine: louder when near, higher when it hurries, each its own', () => {
  const heard = (engine, screen = 'flying') => ({ ...createMixer().update(HOVER, screen, engine) });
  const near = heard({ type: 'moto', speed: 7, distance: 8 });
  expect(near.engineGain).toBeGreaterThan(3 * heard({ type: 'moto', speed: 7, distance: 60 }).engineGain);
  expect(heard({ type: 'moto', speed: 9.3, distance: 8 }).engineHz).toBeGreaterThan(near.engineHz * 1.1);
  const notes = ['tank', 'truck', 'apc', 'van', 'moto'].map((type) => heard({ type, speed: 6, distance: 8 }).engineHz);
  expect(new Set(notes).size).toBe(5);
  expect(Math.max(...notes)).toBe(notes[4]);
  for (const none of [null, { type: 'moto', speed: 7, distance: 900 }, { type: 'cart', speed: 7, distance: 8 }]) expect(heard(none).engineGain).toBe(0);
  for (const screen of ['briefing', 'result', 'impact', 'paused']) expect(heard({ type: 'tank', speed: 6, distance: 8 }, screen).engineGain).toBe(0);
  expect(finite(heard({ type: 'van', speed: NaN, distance: NaN }))).toBe(true);
});
