/*
 * switches.test.js: the switches of the radio, driven by scripted pads: how
 * one is learnt, that each fires once, that one switch is three pictures, and
 * above all that a bird never goes off by itself.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect, describe } from 'bun:test';
import { createSwitches, GO_AFTER } from '../src/input/switches.js';
import { ACTIONS, defaultBindings, loadBindings, sanitizeBindings } from '../src/input/bindings.js';
import { createInput } from '../src/input/input.js';
import { switchCap, switchWords } from '../src/ui/switches.js';
import { CHARS } from '../src/ui/osdfont.js';

/* What EdgeTX sends for the middle of a switch: 1024 of 2047. */
const MID = 0.0004885;
const UP = -1;
const DOWN = 1;
const FRAME = 1 / 60;
const KEY = 'fpvstrike.switches.v1:';

function memoryStorage() {
  const data = {};
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
}

/* A Pocket: four sticks, four switches on channels 5 to 8, 24 buttons. The
 * throttle lies at the bottom, the switches are up. */
const radio = (extra = {}) => ({
  id: 'EdgeTX Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)', index: 0, connected: true, mapping: '',
  axes: [MID, MID, -1, MID, UP, UP, UP, MID], buttons: Array(24).fill(0), ...extra,
});
const gamepad = (extra = {}) => ({
  id: 'Xbox Wireless Controller', index: 1, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array(17).fill(0), ...extra,
});

/* Runs frames at 60 a second and gathers what is asked for. Chrome hands out a
 * fresh snapshot every time, so this does too. */
function rig({ pads = [radio()], storage = memoryStorage(), bindings = null } = {}) {
  const r = {
    pads, storage, time: 100, screen: 'briefing', bird: 1, events: [], pictures: [],
    get pad() { return pads[0]; },
  };
  if (bindings) storage.setItem(KEY + pads[0].id, JSON.stringify(bindings));
  const snapshot = (p) => p && { ...p, axes: [...p.axes], buttons: p.buttons.map((b) => (typeof b === 'object' ? { ...b } : { pressed: b > 0.1, value: b })) };
  r.switches = createSwitches({
    sticks: () => [0, 1, 2, 3], storage, clock: () => r.time, nav: { getGamepads: () => pads.map(snapshot) },
  });
  r.run = (seconds, script = null) => {
    const events = [];
    const pictures = [];
    const frames = Math.max(1, Math.round(seconds / FRAME));
    for (let i = 0; i < frames; i += 1) {
      script?.(i);
      r.time += FRAME;
      const out = r.switches.sample(r.screen, r.bird);
      events.push(...out.events);
      if (out.picture) pictures.push(out.picture);
    }
    r.events.push(...events);
    r.pictures.push(...pictures);
    return { events, pictures };
  };
  r.go = (screen, bird = r.bird) => { r.screen = screen; r.bird = bird; };
  /* Move an axis there within one frame, or a button, and wait. */
  r.flip = (axis, to, seconds = 0.5) => { r.pad.axes[axis] = to; return r.run(seconds); };
  r.press = (button, seconds = 0.1) => {
    r.pad.buttons[button] = 1;
    const down = r.run(seconds);
    r.pad.buttons[button] = 0;
    const up = r.run(0.1);
    return { events: [...down.events, ...up.events], pictures: [...down.pictures, ...up.pictures] };
  };
  r.run(0.5);
  return r;
}
const axis = (index, at, momentary = false) => ({ input: 'axis', index, at, momentary });
const button = (index, momentary = true, at = 1) => ({ input: 'button', index, at, momentary });
const TRIGGER = { detonate: axis(4, DOWN) };

/* ---- Learning. ---- */

describe('learning', () => {
  test('a switch that is flipped, where it ends up, and that it stays there', () => {
    const r = rig();
    r.switches.learn('detonate');
    r.run(1);
    expect(r.switches.learning).toBe('detonate');
    r.flip(4, DOWN, 0.3);
    expect(r.switches.found).toMatchObject({ input: 'axis', index: 4, at: 1 });
    r.run(0.6);
    expect(r.switches.learning).toBe(null);
    expect(r.switches.bindings).toEqual({ detonate: axis(4, DOWN) });
    expect(r.switches.live('detonate')).toBe(true);
    expect(r.events).toEqual([]);
  });

  test('three positions on one axis, also when it goes through the middle slowly', () => {
    const r = rig();
    for (const [action, to] of [['night', DOWN], ['thermal', MID]]) {
      r.switches.learn(action);
      r.run(0.1);
      if (to === DOWN) r.flip(5, MID, 0.4);
      r.flip(5, to, 1);
      expect(r.switches.bindings[action].index).toBe(5);
      expect(r.switches.bindings[action].at).toBeCloseTo(to, 2);
      expect(r.switches.bindings[action].momentary).toBe(false);
    }
    expect(r.switches.count).toBe(2);
  });

  test('what springs back is momentary, on an axis and on a button', () => {
    const r = rig();
    r.switches.learn('go');
    r.run(0.1);
    r.flip(6, DOWN, 0.2);
    r.flip(6, UP, 0.1);
    expect(r.switches.bindings.go).toEqual(axis(6, DOWN, true));
    r.switches.learn('giveup');
    r.run(0.1);
    r.press(7);
    expect(r.switches.bindings.giveup).toEqual(button(7));
    /* A switch that arrives as a button stays. */
    r.switches.learn('prisoner');
    r.run(0.1);
    r.pad.buttons[3] = 1;
    r.run(1);
    expect(r.switches.bindings.prisoner).toEqual(button(3, false));
    /* Flipped the other way it means the other way. */
    r.switches.learn('detonate');
    r.run(0.1);
    r.pad.buttons[3] = 0;
    r.run(1);
    expect(r.switches.bindings.detonate).toEqual(button(3, false, 0));
    expect(r.switches.bindings.prisoner).toEqual(button(3, false));
  });

  test('sticks are never candidates, and a noisy knob is not a flip', () => {
    const r = rig();
    r.switches.learn('detonate');
    r.run(0.1);
    r.run(2, (i) => {
      r.pad.axes[0] = Math.sin(i / 5);
      r.pad.axes[2] = Math.sin(i / 9);
      r.pad.axes[7] = 0.05 * Math.sin(i * 1.7);
    });
    expect(r.switches.found).toBe(null);
    r.flip(4, DOWN, 1);
    expect(r.switches.bindings.detonate).toEqual(axis(4, DOWN));
  });

  test('a knob: where it comes to rest', () => {
    const r = rig();
    r.switches.learn('detonate');
    r.run(0.1);
    r.run(1.5, (i) => { r.pad.axes[7] = i / 90; });
    expect(r.switches.learning).toBe('detonate');
    r.run(0.9);
    expect(r.switches.bindings.detonate.index).toBe(7);
    expect(r.switches.bindings.detonate.at).toBeCloseTo(0.99, 1);
  });

  test('the newer takes the place over, and says from whom; another place is free', () => {
    const r = rig({ bindings: { thermal: axis(5, DOWN), night: axis(5, 0) } });
    r.switches.learn('detonate');
    r.run(0.1);
    r.flip(5, DOWN, 1);
    expect(r.switches.bindings).toEqual({ detonate: axis(5, DOWN), night: axis(5, 0) });
    expect(r.switches.displaced).toEqual({ action: 'thermal', by: 'detonate' });
    r.switches.clear('detonate');
    expect(r.switches.bindings).toEqual({ night: axis(5, 0) });
    expect(r.switches.displaced).toBe(null);
  });

  test('nothing fires while a switch is being learnt, nor from the flip that taught it', () => {
    const r = rig({ bindings: TRIGGER });
    r.go('flying');
    r.run(1);
    r.switches.learn('go');
    r.flip(4, DOWN, 0.3);
    r.switches.learn(null);
    r.run(1);
    expect(r.events).toEqual([]);
    r.flip(4, UP);
    expect(r.flip(4, DOWN).events).toEqual(['detonate']);
  });

  test('a browser that has not heard from the axes: its first news is not a flip', () => {
    const r = rig({ pads: [radio({ axes: Array(8).fill(0) })] });
    r.switches.learn('detonate');
    r.run(1);
    r.pad.axes = radio().axes;
    r.run(1);
    expect(r.switches.found).toBe(null);
    r.flip(5, DOWN, 1);
    expect(r.switches.bindings.detonate).toEqual(axis(5, DOWN));
  });

  test('a browser that hears only of changes: the first flip counts', () => {
    const r = rig({ pads: [radio({ axes: [0.01, 0, -0.9, 0, 0, 0, 0, 0] })] });
    r.switches.learn('detonate');
    r.run(1);
    r.flip(4, DOWN, 0.2);
    r.flip(4, UP, 0.2);
    expect(r.switches.bindings.detonate).toEqual(axis(4, DOWN, true));
    r.switches.learn('thermal');
    r.run(0.2);
    r.flip(5, DOWN, 1);
    expect(r.switches.bindings.thermal).toEqual(axis(5, DOWN));
  });

  test('no radio yet: it waits for one', () => {
    const r = rig({ pads: [null] });
    r.switches.learn('detonate');
    r.run(1);
    expect([r.switches.device, r.switches.count]).toEqual([null, 0]);
    r.pads[0] = radio();
    r.run(1);
    r.flip(4, DOWN, 1);
    expect(r.switches.count).toBe(1);
  });
});

/* ---- A bird never goes off by itself. ---- */

describe('detonate', () => {
  test('fires once on arriving, and again only after it has been back', () => {
    const r = rig({ bindings: TRIGGER });
    r.go('flying');
    r.run(1);
    expect(r.flip(4, DOWN, 3).events).toEqual(['detonate']);
    r.flip(4, UP);
    expect(r.flip(4, DOWN).events).toEqual(['detonate']);
  });

  test('at once: in the frame it arrives', () => {
    const r = rig({ bindings: TRIGGER });
    r.go('flying');
    r.run(1);
    expect(r.flip(4, DOWN, FRAME).events).toEqual(['detonate']);
  });

  test('left on: through every screen and three birds, and nothing happens', () => {
    const r = rig({ bindings: TRIGGER, pads: [radio({ axes: [MID, MID, -1, MID, DOWN, UP, UP, MID] })] });
    for (const [screen, bird] of [['briefing', 1], ['flying', 1], ['paused', 1], ['switches', 1], ['paused', 1], ['flying', 1], ['impact', 1], ['spotter', 1],
      ['flying', 2], ['flying', 3], ['result', 3], ['briefing', 1], ['flying', 1]]) {
      r.go(screen, bird);
      r.run(2);
    }
    expect(r.events).toEqual([]);
    r.flip(4, UP);
    expect(r.flip(4, DOWN).events).toEqual(['detonate']);
  });

  test('the next bird, put out without a change of screen', () => {
    const r = rig({ bindings: TRIGGER });
    r.go('flying', 1);
    r.run(1);
    r.flip(4, DOWN);
    r.go('flying', 2);
    expect(r.run(3).events).toEqual([]);
  });

  test('flipped on where it means nothing, it is still used up when the bird is out', () => {
    for (const screen of ['briefing', 'paused', 'impact', 'spotter', 'next', 'result', 'calibrate', 'switches', 'loading']) {
      const r = rig({ bindings: TRIGGER });
      r.go(screen);
      r.run(1);
      r.flip(4, DOWN, 0.2);
      r.go('flying', 2);
      expect([screen, ...r.run(3).events]).toEqual([screen]);
    }
  });

  test('flipped on between two frames, in the very one that puts the bird out', () => {
    for (const change of [['flying', 1], ['flying', 2]]) {
      const r = rig({ bindings: TRIGGER });
      r.go(change[1] === 2 ? 'flying' : 'briefing', 1);
      r.run(1);
      r.go(...change);
      expect(r.flip(4, DOWN, 2).events).toEqual([]);
    }
  });

  test('on when the radio is plugged in, or plugged in again, or taken for it', () => {
    const on = [MID, MID, -1, MID, DOWN, UP, UP, MID];
    const r = rig({ bindings: TRIGGER });
    r.go('flying');
    r.run(1);
    const pad = r.pads[0];
    /* The lead is out; the switch is flipped; the lead is in. */
    r.pads[0] = null;
    r.run(1);
    r.pads[0] = { ...pad, axes: on };
    expect(r.run(2).events).toEqual([]);
    /* Out and in at another place within one frame. */
    r.flip(4, UP);
    r.pads[0] = { ...pad, index: 2, axes: on };
    expect(r.run(2).events).toEqual([]);
    /* Shown as unplugged while it still has its last values. */
    r.flip(4, UP);
    r.pads[0] = { ...pad, connected: false, axes: on };
    r.run(0.1);
    r.pads[0] = { ...pad, axes: on };
    expect(r.run(2).events).toEqual([]);
  });

  test('on before the browser has heard from the radio: zeros first, then the truth', () => {
    for (const pieces of [1, 2, 3]) {
      const truth = radio({ axes: [MID, MID, -1, MID, DOWN, UP, UP, MID] });
      truth.buttons[2] = 1;
      const r = rig({ bindings: { detonate: axis(4, DOWN), prisoner: axis(6, UP), giveup: button(2, false) }, pads: [radio({ axes: Array(8).fill(0) })] });
      r.go('flying');
      r.run(2);
      if (pieces > 1) r.pad.axes = Array(8).fill(0).map((_, i) => (i < 4 ? truth.axes[i] : 0));
      if (pieces > 2) r.pad.axes[7] = 0.01;
      if (pieces < 3) truth.axes.length = r.pad.axes.length = 7;
      if (pieces === 1) {
        Object.assign(r.pad, { axes: truth.axes, buttons: truth.buttons });
        expect(r.run(2).events).toEqual([]);
      } else {
        r.run(FRAME);
        r.pad.axes = [...truth.axes];
        expect(r.run(2).events).toEqual([]);
      }
    }
  });

  test('axes that appear only later', () => {
    const r = rig({ bindings: { detonate: axis(5, DOWN), giveup: button(2, false) }, pads: [radio({ axes: [MID, MID, -1, MID], buttons: [] })] });
    r.go('flying');
    r.run(1);
    r.pad.axes.push(UP, DOWN, UP, MID);
    r.pad.buttons = [0, 0, 1, 0];
    expect(r.run(2).events).toEqual([]);
  });

  test('a page that was away: nobody knows when it was flipped', () => {
    const r = rig({ bindings: TRIGGER });
    r.go('flying');
    r.run(1);
    r.time += 600;
    expect(r.flip(4, DOWN, 2).events).toEqual([]);
  });

  test('a noisy knob near the edge of its place, and one that sits beside it', () => {
    const noise = (i) => 0.03 * Math.sin(i * 2.3);
    const r = rig({ bindings: { detonate: axis(7, 0.9) } });
    r.go('flying');
    r.pad.axes[7] = 0.72;
    r.run(1);
    r.go('flying', 2);
    /* It stands beside its place when the bird goes up, and trembles. */
    expect(r.run(5, (i) => { r.pad.axes[7] = 0.74 + noise(i); }).events).toEqual([]);
    /* Turned away and into it: once, however it trembles there. */
    r.run(0.5, (i) => { r.pad.axes[7] = noise(i); });
    expect(r.run(5, (i) => { r.pad.axes[7] = 0.76 + noise(i); }).events).toEqual(['detonate']);
  });

  test('in the middle of a switch: not on the way from one end to the other', () => {
    const r = rig({ bindings: { detonate: axis(5, 0) } });
    r.go('flying');
    r.run(1);
    const sweep = (to) => { r.flip(5, MID, 0.1); return r.flip(5, to, 1); };
    sweep(DOWN);
    sweep(UP);
    expect(r.events).toEqual([]);
    expect(r.flip(5, MID, 1).events).toEqual(['detonate']);
    /* Nor when it stopped there just before the bird went up. */
    r.flip(5, UP);
    r.flip(5, MID, 0.05);
    r.go('flying', 2);
    expect(r.run(2).events).toEqual([]);
  });

  test('on an axis that has become a stick it does nothing', () => {
    const r = rig({ bindings: { detonate: axis(3, DOWN) } });
    r.go('flying');
    r.run(1);
    expect(r.flip(3, DOWN).events).toEqual([]);
    expect(r.switches.live('detonate')).toBe(false);
  });

  test('of a second pad it is nobody\'s business, until it is the only one', () => {
    const other = gamepad();
    const r = rig({ bindings: TRIGGER, pads: [radio(), other] });
    r.go('flying');
    r.run(1);
    other.buttons[0] = 1;
    expect(r.run(1).events).toEqual([]);
    r.pads[0] = null;
    expect(r.run(1).events).toEqual([]);
    expect(r.switches.device.name).toBe('Xbox Wireless Controller');
    other.buttons[0] = 0;
    r.run(0.1);
    other.buttons[0] = 1;
    expect(r.run(1).events).toEqual(['detonate']);
  });

  test('held on a gamepad from one bird to the next', () => {
    const r = rig({ pads: [gamepad()] });
    r.go('flying');
    r.run(1);
    r.pad.buttons[0] = 1;
    expect(r.run(0.5).events).toEqual(['detonate']);
    r.go('impact');
    r.run(0.5);
    r.go('flying', 2);
    expect(r.run(1).events).toEqual([]);
  });

  test('ten thousand frames of everything at once: never without a real arrival on this bird', () => {
    let state = 7;
    const random = () => { state = (state * 16807) % 2147483647; return state / 2147483647; };
    const r = rig({ bindings: { detonate: axis(4, DOWN), thermal: axis(4, 0), go: axis(5, DOWN) } });
    const screens = ['briefing', 'flying', 'flying', 'flying', 'paused', 'impact', 'spotter', 'next', 'result'];
    const home = r.pads[0];
    let away = false;       // seen away from its place since the last change
    let fired = 0;
    for (let i = 0; i < 10000; i += 1) {
      let changed = false;
      if (random() < 0.02) { const s = screens[Math.floor(random() * screens.length)]; changed = s !== r.screen; r.screen = s; }
      if (random() < 0.01) { r.bird += 1; changed = true; }
      if (random() < 0.03) home.axes[4] = [UP, MID, DOWN][Math.floor(random() * 3)];
      if (random() < 0.005) r.pads[0] = r.pads[0] ? null : home;
      if (changed || !r.pads[0]) away = false;
      const there = r.pads[0] && home.axes[4] === DOWN;
      const { events } = r.run(FRAME);
      if (events.includes('detonate')) {
        fired += 1;
        expect([there, away, r.screen]).toEqual([true, true, 'flying']);
        away = false;
      }
      if (there) away = false;
      else if (r.pads[0]) away = true;
    }
    expect(fired).toBeGreaterThan(5);
  });
});

/* ---- The others. ---- */

describe('go and the rest', () => {
  test('each only where it means something', () => {
    const all = { prisoner: button(0), go: button(1), giveup: button(2), detonate: button(3) };
    const where = {};
    for (const screen of ['briefing', 'flying', 'paused', 'impact', 'spotter', 'next', 'result', 'calibrate', 'switches']) {
      const r = rig({ bindings: all });
      r.go(screen);
      r.run(1);
      where[screen] = [0, 1, 2, 3].flatMap((b) => r.press(b).events);
    }
    expect(where).toEqual({
      briefing: ['go'], flying: ['prisoner', 'giveup', 'detonate'], paused: ['go'], impact: ['go'], spotter: ['go'], next: ['go'], result: ['go'], calibrate: [], switches: [],
    });
  });

  test('go does not wave away a paper that has just opened, and is used up by trying', () => {
    for (const [screen, seconds] of Object.entries(GO_AFTER)) {
      const r = rig({ bindings: { go: axis(5, DOWN) } });
      r.go('flying');
      r.run(1);
      r.go(screen);
      r.run(seconds - 0.1);
      expect(r.flip(5, DOWN, 2).events).toEqual([]);
      r.flip(5, UP);
      expect(r.flip(5, DOWN).events).toEqual(['go']);
    }
  });

  test('one flip is one step: the spotter\'s view, not the report after it', () => {
    const r = rig({ bindings: { go: axis(5, DOWN) } });
    r.go('spotter');
    r.run(1);
    expect(r.flip(5, DOWN, FRAME).events).toEqual(['go']);
    r.go('result');
    expect(r.run(3).events).toEqual([]);
  });

  test('a gamepad has its defaults, and can be set otherwise', () => {
    const r = rig({ pads: [gamepad()] });
    expect(r.switches.bindings).toEqual(defaultBindings(true));
    expect(r.switches.count).toBe(6);
    r.go('flying');
    r.run(1);
    expect(r.press(2)).toEqual({ events: ['thermal'], pictures: [] });
    expect(r.press(3).events).toEqual(['night']);
    expect(r.press(1).events).toEqual(['prisoner']);
    expect(r.press(8).events).toEqual(['giveup']);
    expect(r.press(0).events).toEqual(['detonate']);
    r.go('paused');
    r.run(0.1);
    expect(r.press(9).events).toEqual(['go']);
    /* Learnt at once, on the press: nobody has to wait. */
    r.switches.learn('detonate');
    r.run(0.1);
    r.pad.buttons[7] = 1;
    r.run(FRAME);
    expect(r.switches.bindings.detonate).toEqual(button(7));
    /* An analog trigger that trembles at its threshold fires once. */
    r.pad.buttons[7] = 0;
    r.go('flying');
    r.run(1);
    expect(r.run(1, (i) => { r.pad.buttons[7] = 0.6 + 0.05 * Math.sin(i); }).events).toEqual(['detonate']);
  });
});

/* ---- The picture. ---- */

describe('the picture', () => {
  const THREE = { thermal: axis(5, 0), night: axis(5, DOWN) };

  test('one switch is day, thermal and night, and passes the middle in silence', () => {
    const r = rig({ bindings: THREE });
    r.go('flying');
    expect(r.run(1).pictures).toEqual([]);
    expect(r.flip(5, MID)).toEqual({ events: [], pictures: ['thermal'] });
    expect(r.flip(5, DOWN)).toEqual({ events: [], pictures: ['night'] });
    r.flip(5, MID, 0.08);
    expect(r.flip(5, UP).pictures).toEqual(['day']);
    r.flip(5, MID, 0.08);
    expect(r.flip(5, DOWN).pictures).toEqual(['night']);
    expect(r.pictures).toEqual(['thermal', 'night', 'day', 'night']);
  });

  test('asked for once, so the keyboard wins until the switch moves again', () => {
    const r = rig({ bindings: THREE });
    r.go('flying');
    r.run(1);
    r.flip(5, DOWN);
    r.go('impact');
    r.run(1);
    r.go('spotter');
    r.run(1);
    r.go('flying', 2);
    expect(r.run(5).pictures).toEqual([]);
  });

  test('moved where there is no picture, it counts when there is one', () => {
    const r = rig({ bindings: THREE });
    r.go('flying');
    r.run(1);
    r.go('impact');
    expect(r.flip(5, DOWN).pictures).toEqual([]);
    r.go('spotter');
    expect(r.run(1).pictures).toEqual(['night']);
  });

  test('a new order: a switch that stands at a picture asks again, one at day does not', () => {
    const r = rig({ bindings: THREE });
    r.go('flying');
    r.flip(5, DOWN);
    r.go('briefing');
    r.run(1);
    r.go('flying');
    expect(r.run(1).pictures).toEqual(['night']);
    r.flip(5, UP);
    r.go('briefing');
    r.run(1);
    r.go('flying');
    expect(r.run(1).pictures).toEqual([]);
  });

  test('the same radio plugged in again changes nothing, unless it was moved', () => {
    const r = rig({ bindings: THREE });
    r.go('flying');
    r.flip(5, DOWN);
    const pad = r.pads[0];
    r.pads[0] = null;
    r.run(1);
    r.pads[0] = pad;
    expect(r.run(1).pictures).toEqual([]);
    r.pads[0] = null;
    r.run(1);
    pad.axes[5] = UP;
    r.pads[0] = pad;
    expect(r.run(1).pictures).toEqual(['day']);
  });

  test('two switches: the last one to arrive, then the other one, then day', () => {
    const r = rig({ bindings: { thermal: axis(5, DOWN), night: button(4, false) } });
    r.go('flying');
    r.run(1);
    expect(r.flip(5, DOWN).pictures).toEqual(['thermal']);
    r.pad.buttons[4] = 1;
    expect(r.run(0.5).pictures).toEqual(['night']);
    r.pad.buttons[4] = 0;
    expect(r.run(0.5).pictures).toEqual(['thermal']);
    expect(r.flip(5, UP).pictures).toEqual(['day']);
  });

  test('on a button that springs back it is a toggle', () => {
    const r = rig({ bindings: { thermal: axis(6, DOWN, true) } });
    r.go('spotter');
    r.run(1);
    r.flip(6, DOWN, 0.2);
    r.flip(6, UP, 0.2);
    r.flip(6, DOWN, 0.2);
    expect([r.events, r.pictures]).toEqual([['thermal', 'thermal'], []]);
  });

  test('a trigger and a picture on one switch', () => {
    const r = rig({ bindings: { thermal: axis(5, 0), detonate: axis(5, DOWN) } });
    r.go('flying');
    r.run(1);
    expect(r.flip(5, MID)).toEqual({ events: [], pictures: ['thermal'] });
    expect(r.flip(5, DOWN).events).toEqual(['detonate']);
  });
});

/* ---- Storage. ---- */

test('kept per device, cleared for good, and a gamepad without anything stays without', () => {
  const storage = memoryStorage();
  const r = rig({ storage });
  r.switches.learn('detonate');
  r.run(0.1);
  r.flip(4, DOWN, 1);
  expect(rig({ storage }).switches.bindings).toEqual({ detonate: axis(4, DOWN) });
  expect(rig({ storage, pads: [radio({ id: 'another' })] }).switches.count).toBe(0);
  const pad = rig({ storage, pads: [gamepad()] });
  for (const action of ACTIONS) pad.switches.clear(action);
  expect(rig({ storage, pads: [gamepad()] }).switches.count).toBe(0);
});

test('storage that is missing, throws or holds rubbish does no harm', () => {
  const throwing = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } };
  for (const storage of [null, throwing]) {
    const r = rig({ storage });
    r.switches.learn('detonate');
    r.run(0.1);
    r.flip(4, DOWN, 1);
    expect(r.switches.count).toBe(1);
    /* Unplugged and back, it is still known for as long as the page lasts. */
    const pad = r.pads[0];
    r.pads[0] = null;
    r.run(0.5);
    r.pads[0] = pad;
    r.run(0.5);
    expect(r.switches.count).toBe(1);
  }
  for (const text of ['', '{', 'null', '7', '"x"', '[]', '{"detonate":7}', '{"detonate":{"input":"axis","index":-1,"at":1,"momentary":false}}', '{"detonate":{"input":"axis","index":4,"at":null,"momentary":false}}']) {
    const storage = { getItem: () => text, setItem() {} };
    expect(loadBindings(storage, 'x') ?? {}).toEqual({});
    expect(rig({ storage }).switches.count).toBe(0);
  }
  /* Two on one place: the more important keeps it. */
  expect(sanitizeBindings({ night: axis(5, 0.95), detonate: axis(5, 1), juggle: axis(6, 1) })).toEqual({ detonate: axis(5, 1) });
});

test('no pads, no navigator, no Gamepad API', () => {
  for (const nav of [undefined, {}, { getGamepads() { throw new Error('no'); } }, { getGamepads: () => [null, null] }]) {
    const s = createSwitches({ sticks: () => null, nav, storage: null, clock: () => 1 });
    expect(s.sample('flying', 1)).toEqual({ events: [], picture: null });
    expect(s.live('detonate')).toBe(false);
    expect(s.set('detonate', axis(4, 1))).toBe(false);
  }
});

test('with the real sticks: a switch hands no bird over, and a recalibrated axis is a stick', () => {
  const on = {};
  const pad = radio();
  const nav = { getGamepads: () => [{ ...pad, axes: [...pad.axes] }] };
  const storage = memoryStorage();
  const input = createInput({ target: { addEventListener: (type, fn) => { on[type] = fn; } }, storage, nav });
  let time = 0;
  const switches = createSwitches({ sticks: () => input.stickAxes, nav, storage, clock: () => time });
  const run = () => { const got = []; for (let i = 0; i < 60; i += 1) { time += FRAME; input.sample(FRAME); got.push(...switches.sample('flying', 1).events); } return got; };
  run();
  expect(input.stickAxes).toEqual([0, 1, 3, 2]);
  switches.set('detonate', axis(4, DOWN));
  on.keydown({ code: 'ArrowUp', preventDefault() {} });
  run();
  pad.axes[4] = DOWN;
  expect(run()).toEqual(['detonate']);
  expect(input.source).toBe('keyboard');
  pad.axes[0] = 0.4;
  run();
  expect(input.source).toBe('gamepad');
  /* The yaw turns out to be on channel 5. */
  const stick = (i) => ({ axis: i, lo: -1, centre: 0, hi: 1 });
  input.setMapping({ deadband: 0, roll: stick(0), pitch: stick(1), throttle: stick(2), yaw: stick(4) });
  pad.axes[4] = UP;
  expect(run()).toEqual([]);
  pad.axes[4] = DOWN;
  expect(run()).toEqual([]);
});

/* ---- Words. ---- */

test('what a control is called', () => {
  const words = (b, device = { id: 'radio', standard: false }) => switchWords(b, device);
  expect(words(axis(4, UP))).toBe('switch 5, up');
  expect(words(axis(5, MID))).toBe('switch 6, middle');
  expect(words(axis(5, DOWN))).toBe('switch 6, down');
  expect(words(axis(6, -0.6))).toBe('switch 7, at -60');
  expect(words(button(2))).toBe('button 3');
  expect(words(button(0), { id: 'Xbox', standard: true })).toBe('button A');
  /* Its X is what sets the bird off; nobody may be told that it is the thermal. */
  const sony = { id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', standard: true };
  expect(words(button(0), sony)).toBe('button CROSS');
  expect(words(button(2), sony)).toBe('button SQUARE');
  const r = rig({ bindings: { detonate: axis(4, DOWN), thermal: axis(5, 0), go: axis(5, UP), night: button(3) } });
  const caps = ['detonate', 'thermal', 'go', 'night', 'prisoner'].map((a) => switchCap(r.switches, a));
  expect(caps).toEqual(['SWITCH 5 ↓', 'SWITCH 6 -', 'SWITCH 6 ↑', 'BUTTON 4', null]);
  for (const ch of caps.join('').replaceAll(' ', '')) expect(CHARS).toContain(ch);
});

describe('a radio with nothing on its other channels', () => {
  const bare = () => radio({ axes: [MID, MID, -0.36, MID, MID, MID, MID, MID] });

  test('is seen to be silent, until a switch is put on a channel', () => {
    const r = rig({ pads: [bare()] });
    r.run(1);
    expect(r.switches.silent).toBe(true);
    expect(r.switches.channels.axes.map(({ n }) => n)).toEqual([5, 6, 7, 8]);
    const before = r.switches.revision;
    r.pad.axes[4] = UP;
    r.run(0.1);
    expect(r.switches.silent).toBe(false);
    expect(r.switches.revision).toBeGreaterThan(before);
    /* Its middle later on does not make it silent again. */
    r.pad.axes[4] = MID;
    r.run(1);
    expect(r.switches.silent).toBe(false);
  });

  test('one with a switch or a button is not, and nor is a gamepad or nothing', () => {
    for (const pads of [[radio()], [gamepad()], []]) {
      const r = rig({ pads });
      r.run(1);
      expect(r.switches.silent).toBe(false);
    }
    const r = rig({ pads: [bare()] });
    r.run(1);
    r.pad.buttons[3] = 1;
    r.run(0.1);
    expect([r.switches.silent, r.switches.channels.buttons]).toEqual([false, [4]]);
  });
});
