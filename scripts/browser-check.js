/*
 * browser-check.js: load the game in headless Chromium and play it from the
 * keyboard and from a made-up radio, in four pages at the same time. Fails on
 * any console error or warning, a missing file, or a screen that does not
 * follow. Needs the dev server running (`bun run dev`).
 *
 *   THE START   what somebody sees who has never been here, all of it by
 *               real key presses: one key from the page to flying, the first
 *               two sorties to the end, how long a lost bird takes to be
 *               replaced, settings changed in the air, the strip of sorties,
 *               skipping, the open hunt, ?seed=
 *   THE HUNT    real pace, acro, no help, which is the game as it was: the
 *               order, launch, thermal, pause, a bird on a man, the static,
 *               the spotter's view, the slip of paper, the next bird in the
 *               same world, the report, retry, a man who gives up, a
 *               motorcycle, and giving up
 *
 *   AND AGAIN   a radio that only lies there; reading for a long time before
 *               the first key, a key held from one bird to the next, and
 *               failing a sortie that was cleared before
 *
 *   THE RADIO   a sortie and the next one with nothing but sticks and switches,
 *               as an EdgeTX radio sends them: setting a switch on its sheet,
 *               one left on that must not set a bird off, setting it off,
 *               skipping; the radio unplugged in the air; one switch with three
 *               positions for day, thermal and night; a hunt at night; the hit from a moment before
 *   TOUCH       a phone, and nothing but fingers on its glass: the first sortie
 *               from FLY to NEXT with two thumbs, the buttons, a call that comes
 *               in, a thumb that stays down through a pause, the phone turned upright
 *   THE WORDS   another language on the start sheet and in the air
 *   THE SPECIALS   each of the six picked from the second strip and brought to its
 *               report: what a click costs, the hit, the counts, the way on, a
 *               retry, a bird on rubber, the warm one, the report in another
 *               language, and that nothing of the last sortie is kept
 *
 *   bun run check:browser [screenshot.png]
 *
 * PARTS=specials or PARTS=start,words,... runs only those, one after another:
 * start, words, hunt, again, radio, switches, night, strip, specials, touch. For a
 * machine that has other things to do; without it all of them run, four at a time.
 *
 * With a file name, a picture of each stage is written beside it:
 * screenshot-briefing.png and so on. CHROME_PATH names the browser;
 * otherwise the newest Chromium in the Playwright cache is used. GAME_URL
 * overrides the address.
 *
 * The second part flies by moving the drone (window.game.sim.setPose);
 * everything after that is the game's own doing.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { chromium } from 'playwright-core';
import { readdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { generateTerrain } from '../src/world/terrain.js';
import { placeHunt } from '../src/targets/hunt.js';
import { SPECIALS, openLevel } from '../src/mission/ladder.js';
import { say, setLang } from '../src/i18n/index.js';

const URL = process.env.GAME_URL || 'http://127.0.0.1:8000/';
const PICTURE = process.argv[2];

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  const tail = 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const builds = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  for (const build of builds) {
    if (existsSync(join(cache, build, tail))) return join(cache, build, tail);
  }
  const system = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (existsSync(system)) return system;
  throw new Error('No Chromium found. Set CHROME_PATH.');
}

/* The first seed whose hunt of this kind has the men the check needs. */
function findSeed(kind, wanted) {
  for (let seed = 1; seed < 60; seed += 1) {
    const hunt = placeHunt(generateTerrain(seed), seed, { kind });
    if (hunt.kind === kind && wanted(hunt.people)) return seed;
  }
  throw new Error(`no ${kind} hunt fits the check`);
}
/* Two men too far apart for one warhead, neither of whom gives up. */
const PAIR = findSeed('field', (p) => p.length === 2 && Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) > 7.5 && p.every((m) => m.nerve > 0.4));
const MEEK = findSeed('field', (p) => p.length === 1 && p[0].nerve < 0.25);
/* An open hunt that is at night, and one that is not. */
const DARK_HEAT = 2;
const seedOf = (light) => Array.from({ length: 60 }, (_, i) => i + 1).find((seed) => openLevel(DARK_HEAT, seed, { pace: 'quick' }).light === light);

/* The papers do not take a key sooner than this after they open, ms. */
const REPORT_MS = 700;
const ORDER_MS = 500;

const problems = [];
const check = (ok, text) => { if (!ok) problems.push(text); };

/* A page with a storage of its own, whose every complaint is a problem. */
async function newPage(browser, how = { viewport: { width: 1280, height: 720 } }) {
  const context = await browser.newContext(how);
  const page = await context.newPage();
  /* The radio on the desk of whoever runs this would fly along. */
  await page.addInitScript(() => { navigator.getGamepads = () => []; });
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') problems.push(`console ${msg.type()}: ${msg.text()}`);
  });
  page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
  page.on('requestfailed', (req) => problems.push(`request failed: ${req.url()}`));
  page.on('response', (res) => { if (res.status() >= 400) problems.push(`${res.status()}: ${res.url()}`); });
  return page;
}

/* ==== The start. ==== */

/* What a player does and sees, for the two parts at quick pace. */
function player(page) {
  const press = (key) => page.keyboard.press(key);
  const wait = (ms) => page.waitForTimeout(ms);
  const onScreen = (name, timeout = 20000) => page.waitForFunction((want) => window.game && window.game.screen === want && !window.game.building, name, { timeout, polling: 30 });
  const picture = (tag) => (PICTURE ? page.screenshot({ path: PICTURE.replace(/\.png$/, `-${tag}.png`) }) : null);
  const read = () => page.evaluate(() => {
    const g = window.game;
    const shown = (selector) => { const e = document.querySelector(selector); return e && getComputedStyle(e).display !== 'none'; };
    return {
      screen: g.screen, level: g.level.id, seed: g.seed, mode: g.telemetry.mode, armed: g.telemetry.armed, waiting: g.waiting, thermal: g.thermal.on, altitude: g.telemetry.altitude,
      picture: g.picture, replaying: g.replaying, source: g.telemetry.source, osd: document.querySelector('.readout').textContent,
      throttle: g.telemetry.throttle, birds: { ...g.mission.birds }, air: Boolean(g.mission.launch.air), strike: g.mission.lastStrike,
      outcome: g.mission.result?.outcome ?? null, settings: g.settings.values, cue: g.cue, guide: shown('.guide-layer'),
      prompt: document.querySelector('.coach-mirror').textContent,
      text: [...document.querySelectorAll('.screen.open')].map((e) => e.textContent).join(' '),
      buttons: [...document.querySelectorAll('.screen.open button')].map((b) => b.textContent),
    };
  });
  const button = (name) => page.locator('.screen.open button', { hasText: name }).first();
  /* What is folded away on the sheet that lies there. */
  const unfold = (name) => page.locator('.screen.open .fold > summary', { hasText: name }).first().click();
  /* Hold the arrow up until this bird is gone. */
  const straightOn = async () => {
    await page.keyboard.down('ArrowUp');
    await onScreen('impact');
    await page.keyboard.up('ArrowUp');
  };

  /* From a report to the next order; a retry is in the air at once. */
  const onward = async (key = 'Enter') => {
    await onScreen('result');
    await wait(REPORT_MS);
    await press(key);
    await onScreen(key === 'KeyR' ? 'flying' : 'briefing');
    await wait(ORDER_MS);
  };
  const cleared = async (what) => {
    await onScreen('result');
    const r = await read();
    check(r.outcome === 'cleared', `${what}: ${JSON.stringify(r.strike)}`);
  };
  const order = async (id) => {
    await page.evaluate((level) => window.game.startLevel(level), id);
    await onScreen('briefing');
    await wait(ORDER_MS);
  };
  /* Give up every bird there is. */
  const waste = async () => {
    for (;;) {
      await page.waitForFunction(() => ['result', 'flying'].includes(window.game.screen));
      const { screen, birds } = await read();
      if (screen === 'result') return;
      await press('KeyR');
      await page.waitForFunction((n) => window.game.screen === 'result' || (window.game.screen === 'flying' && window.game.mission.birds.used > n), birds.used);
    }
  };

  return { press, wait, onScreen, picture, read, button, unfold, straightOn, onward, cleared, order, waste };
}

async function playTheStart(browser) {
  const page = await newPage(browser);
  const { press, wait, onScreen, picture, read, button, unfold, straightOn, onward, cleared } = player(page);
  await page.goto(URL);
  await onScreen('briefing');
  const opened = Date.now();
  const first = await read();
  await picture('start');
  check(first.level === 'whitegoods' && first.text.includes('White goods') && first.text.includes('FLY'), `the first thing seen is not the first sortie: ${first.text}`);
  check(first.settings.flight === 'angle' && first.settings.help === 'auto' && first.settings.pace === 'quick', 'the settings of a new player are wrong');
  await press('Enter');
  await onScreen('flying');
  const toFlying = Date.now() - opened;
  await wait(900);
  const up = await read();
  await picture('first');
  check(up.armed && up.altitude > 2 && up.mode === 'ANGLE', `the first bird does not hang in the air: ${up.altitude} m`);
  check(up.guide && up.cue.arrow && up.cue.bracket?.id === 'washer', 'nothing shows the way to the washing machine');
  check(/↑ +FLY INTO IT/.test(up.prompt), `nobody says which key: ${up.prompt}`);
  check(up.waiting && up.mode === 'ANGLE', 'the first bird does not wait for a key');
  /* This bird is lost on purpose: throttle off. How long until the next, by the
   * clock and as the game counts, which takes a long frame for a tenth of a
   * second: three other pages want the machine too. */
  await page.evaluate(() => {
    window.lost = { wall: 0, game: 0 };
    let last = null;
    const look = (now) => {
      const between = window.game.screen === 'impact' || window.game.screen === 'spotter';
      if (last !== null) {
        window.lost.wall += now - last;
        window.lost.game += Math.min(100, now - last);
        if (!between) return;
      }
      if (between) last = now;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.keyboard.down('KeyX');
  await wait(100);
  await page.keyboard.up('KeyX');
  await onScreen('impact');
  await onScreen('flying');
  await wait(50);
  const lost = await page.evaluate(() => window.lost);
  const toNextBird = Math.round(lost.wall);
  /* Reading costs nothing: it hangs there, and the arrow still hits. */
  await wait(3000);
  const again = await read();
  check(again.waiting && Math.abs(again.altitude - up.altitude) < 0.05, `it did not wait: ${up.altitude} m, then ${again.altitude} m`);
  check(again.birds.used === 2 && again.armed && again.altitude > 2, 'the next bird is not in the air');
  check(lost.game < 1500 && lost.wall < 2500, `a lost bird took ${toNextBird} ms to replace, ${Math.round(lost.game)} of the game's`);
  await straightOn();
  const one = await read();
  check(one.strike.verdict === 'destroyed', `one key held did not reach the washing machine: ${JSON.stringify(one.strike)}`);
  /* An Enter too many is not an answer. Pressed from inside the page, the moment
   * the report opens: from out here it may come late enough to be a real one. */
  const unread = await page.evaluate(() => new Promise((done) => {
    const look = () => {
      if (window.game.screen !== 'result') return requestAnimationFrame(look);
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true }));
      return done({ screen: window.game.screen, building: window.game.building });
    };
    look();
  }));
  check(unread.screen === 'result' && !unread.building, 'a second Enter took the report away unread');
  await onScreen('result');
  const firstCleared = Date.now() - opened;
  const report = await read();
  check(report.outcome === 'cleared' && report.text.includes('NEXT') && report.text.includes('Man, standing'), 'the report does not lead on');

  await picture('first-report');

  /* The second one, a man, the same way. */
  await onward();
  check((await read()).level === 'standing', 'Enter on the report is not the next sortie');
  await press('Enter');
  await onScreen('flying');
  await wait(1000);
  await straightOn();
  await cleared('one key held after 1 s did not clear the second sortie');
  const secondCleared = Date.now() - opened;

  /* All three settings, in the air. */
  await onward();
  await press('Enter');
  await onScreen('flying');
  await press('Escape');
  await onScreen('paused');
  const option = (name) => page.locator('.screen.open .option', { hasText: name }).first().click();
  await option('acro');
  await option('none');
  await option('real');
  await wait(100);
  await picture('settings');
  await press('Escape');
  await onScreen('flying');
  await wait(150);
  const plain = await read();
  check(plain.mode === 'ACRO' && !plain.guide && plain.air, `the settings did not take: ${JSON.stringify(plain.settings)}`);
  await press('Escape');
  await button('ANOTHER SORTIE').click();
  await onScreen('briefing');
  const real = await read();
  check(!real.air && real.text.includes('LAUNCH'), 'real pace did not come with the next order');
  await unfold('Flight, help, pace');
  await page.locator('.screen.open .option', { hasText: 'quick' }).click();
  await wait(200);
  check((await read()).air, 'quick pace did not come back');
  return { toFlying, firstCleared, toNextBird, secondCleared };
}

/* Any sortie from the strip; three failures, and it can be skipped. */
async function playTheStrip(browser) {
  const page = await newPage(browser);
  const { press, onScreen, read, onward, waste } = player(page);
  await page.goto(URL);
  await onScreen('briefing');
  /* The page must not stand still while the map is built: the click returns at
   * once with the ring moved, and the last sortie is still in the picture. */
  const picked = await page.evaluate(() => {
    const coupon = document.querySelectorAll('.screen.open .coupon')[5];
    coupon.click();
    return { ring: coupon.classList.contains('in-hand'), building: window.game.building, level: window.game.level.id };
  });
  check(picked.ring && picked.building && picked.level !== 'two', `a click on the strip holds the page up: ${JSON.stringify(picked)}`);
  await onScreen('briefing');
  check((await read()).level === 'two', 'the strip does not pick a sortie');
  await press('Enter');
  for (let failed = 1; failed <= 3; failed += 1) {
    await waste();
    const { buttons } = await read();
    check(buttons.some((b) => b.startsWith('SKIP')) === (failed === 3), `after ${failed} failures: ${buttons}`);
    await onward(failed < 3 ? 'KeyR' : 'KeyN');
  }
  check((await read()).level === 'shooter', 'skipping does not go on to the next one');

  await page.locator('.screen.open .coupon').last().click();
  await onScreen('briefing');
  const open = await read();
  check(open.level === 'open' && open.birds.total === 4 && open.text.includes('LAUNCH'), 'the open hunt has no order');
  await page.goto(`${URL}?seed=77`);
  await onScreen('briefing');
  const seeded = await read();
  check(seeded.level === 'open' && seeded.seed === 77, '?seed= does not open that hunt');
}

/* Long reading, a held key, and a failure at something done before. */
async function playItAgain(browser) {
  const page = await newPage(browser);
  const { press, wait, onScreen, read, straightOn, onward, cleared, order, waste } = player(page);
  await page.goto(URL);
  await onScreen('briefing');
  /* Read for a long time first. */
  await order('standing');
  await press('Enter');
  await onScreen('flying');
  await wait(8000);
  await straightOn();
  await cleared('one key held after 8 s did not clear the second sortie');
  /* The key down before there is a bird, through a lost one and into the next. */
  await order('whitegoods');
  await page.keyboard.down('ArrowUp');
  await press('Enter');
  await onScreen('flying');
  await wait(400);
  await press('KeyR');
  await page.waitForFunction(() => window.game.mission.birds.used === 2 && window.game.screen === 'flying');
  await onScreen('impact');
  await page.keyboard.up('ArrowUp');
  const through = await read();
  check(through.birds.used === 2 && through.strike.verdict === 'destroyed', `a key held over a lost bird did not fly the next: ${JSON.stringify(through.strike)}`);

  /* Cleared before, failed now: it does not have to be done again. The thermal
   * picture stays for a retry and goes with the next sortie. */
  await order('standing');
  await press('Enter');
  await onScreen('flying');
  await press('KeyT');
  await waste();
  const settled = await read();
  check(settled.outcome !== 'cleared' && settled.buttons.some((b) => b.startsWith('NEXT')), `a failed replay has no way on: ${settled.buttons}`);
  await onward('KeyR');
  check((await read()).thermal, 'a retry lost the thermal picture');
  await waste();
  await onward('KeyN');
  const third = await read();
  check(third.level === 'footprints' && !third.thermal, `after a failed replay: ${third.level}, thermal ${third.thermal}`);
}

/* ==== A calibrated radio, plugged in. ==== */

/* While it lies on the desk the keyboard flies, and that bird levels itself.
 * Whoever moves its sticks flies acro. Never in mid-air. */
async function playWithARadio(browser) {
  const page = await newPage(browser);
  await page.addInitScript(() => {
    const pad = { id: 'radio', index: 0, connected: true, mapping: '', axes: [0, 0, 0, -1], buttons: [], timestamp: 0 };
    const centred = (axis) => ({ axis, lo: -1, centre: 0, hi: 1 });
    localStorage.setItem('fpvstrike.sticks.v1:radio', JSON.stringify({ deadband: 0.02, roll: centred(0), pitch: centred(1), yaw: centred(2), throttle: centred(3) }));
    window.pad = pad;
    navigator.getGamepads = () => [pad];
  });
  const flying = () => page.waitForFunction(() => window.game?.screen === 'flying', null, { timeout: 20000, polling: 30 });
  const mode = () => page.evaluate(() => [window.game.telemetry.mode, window.game.telemetry.source]);
  const order = async (id) => {
    await page.waitForFunction(() => window.game?.screen === 'briefing', null, { timeout: 20000 });
    await page.evaluate((level) => window.game.startLevel(level), id);
    await page.keyboard.press('Enter');
    await flying();
  };
  await page.goto(URL);
  await order('footprints');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(400);
  const keys = await mode();
  await page.keyboard.up('ArrowUp');
  check(keys[0] === 'ANGLE', `a radio at rest put the keyboard player into ${keys}`);
  /* The sticks move later on: this bird stays what it is, the next is acro. */
  await page.evaluate(() => { window.pad.axes = [0.4, 0, 0, 0]; });
  await page.waitForTimeout(200);
  check((await mode())[0] === 'ANGLE', 'the flight mode changed in the air');
  await page.keyboard.press('KeyR');
  await page.waitForFunction(() => window.game.mission.birds.used === 2 && window.game.screen === 'flying');
  await page.waitForTimeout(200);
  const sticks = await mode();
  check(sticks[0] === 'ACRO', `a radio in use does not fly acro: ${sticks}`);
}

/* ==== An EdgeTX radio, and no key at all. ==== */

const RADIO = 'RadioMaster Pocket Joystick (Vendor: 1209 Product: 4f54)';
/* What EdgeTX sends for a switch or a stick in the middle: never quite 0, which
 * would mean that nothing has been heard of it yet. */
const MIDDLE = 0.0004885;
/* Which of its axes and buttons does what here. */
const [PITCH, PICTURES, TRIGGER] = [1, 4, 5];
const [GO, GIVE_UP] = [0, 1];

async function radioPage(browser, storage = {}) {
  const page = await newPage(browser);
  await page.addInitScript(({ id, middle, stored }) => {
    /* Sticks in the order AETR, throttle down; every switch up. */
    const pad = {
      id, index: 0, connected: true, mapping: '', timestamp: 0, axes: [middle, middle, -1, middle, -1, -1, -1, -1],
      buttons: Array.from({ length: 24 }, () => ({ pressed: false, value: 0 })),
    };
    window.pad = pad;
    window.unplugged = false;
    navigator.getGamepads = () => (window.unplugged ? [] : [pad]);
    for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, JSON.stringify(value));
  }, { id: RADIO, middle: MIDDLE, stored: storage });
  const axis = (index, value) => page.evaluate(([i, v]) => { window.pad.axes[i] = v; }, [index, value]);
  const push = async (index) => {
    const down = (on) => page.evaluate(([i, o]) => { window.pad.buttons[i] = { pressed: o, value: o ? 1 : 0 }; }, [index, on]);
    await down(true);
    await page.waitForTimeout(90);
    await down(false);
  };
  return { page, axis, push, ...player(page) };
}
const onButton = (index) => ({ input: 'button', index, at: 1, momentary: true });
const onSwitch = (index, at) => ({ input: 'axis', index, at, momentary: false });
const SWITCHES = `fpvstrike.switches.v1:${RADIO}`;

async function playWithSwitches(browser) {
  const { page, axis, push, wait, onScreen, picture, read, unfold } = await radioPage(browser, {
    [SWITCHES]: { go: onButton(GO), giveup: onButton(GIVE_UP), thermal: onSwitch(PICTURES, 0), night: onSwitch(PICTURES, 1) },
  });
  let keys = 0;
  await page.exposeFunction('keyPressed', () => { keys += 1; });
  await page.addInitScript(() => window.addEventListener('keydown', () => window.keyPressed(), true));
  await page.goto(URL);
  await onScreen('briefing');
  /* The one that is missing, with the mouse and the switch itself. */
  await unfold('Flight, help, pace');
  const line = page.locator('.screen.open .switch-line button');
  check((await line.textContent()).includes('4'), 'the start sheet does not count the switches');
  await line.click();
  await onScreen('switches');
  await page.locator('.switch-sheet li').first().locator('.set').click();
  await wait(350);
  await axis(TRIGGER, 1);
  await page.waitForFunction(() => window.game.switches.count === 5, null, { timeout: 5000 });
  await wait(100);
  await picture('switches');
  const row = await page.locator('.switch-sheet li').first().textContent();
  check(row.includes(`switch ${TRIGGER + 1}, down`), `the sheet does not say which switch it is: ${row}`);
  await page.locator('.switch-sheet .go').click();
  await onScreen('briefing');
  await wait(ORDER_MS);

  /* It was left on. The bird goes up all the same, and stays up. */
  await push(GO);
  await onScreen('flying');
  await axis(PITCH, 0.1);
  await wait(1200);
  await axis(PITCH, MIDDLE);
  const up = await read();
  check(up.screen === 'flying' && up.birds.used === 1 && !up.strike && up.source === 'gamepad', `a switch left on: ${up.screen}, bird ${up.birds.used}, ${JSON.stringify(up.strike)}`);

  /* One switch, three pictures; the display names them. */
  for (const [at, name, words] of [[MIDDLE, 'thermal', 'WHT HOT'], [1, 'night', 'NVG'], [-1, 'day', null]]) {
    await axis(PICTURES, at);
    await page.waitForFunction((want) => window.game.picture === want, name, { timeout: 3000 }).catch(() => {});
    await wait(150);
    const seen = await read();
    await picture(`switch-${name}`);
    check(seen.picture === name && seen.thermal === (name === 'thermal'), `the switch at ${at} gives ${seen.picture}, not ${name}`);
    check(words ? seen.osd.includes(words) : !/WHT HOT|NVG/.test(seen.osd), `the display at ${name}: ${seen.osd}`);
  }

  /* Given up: the next bird is out without a change of screen, and the switch is
   * still on. */
  await push(GIVE_UP);
  await page.waitForFunction(() => window.game.mission.birds.used === 2 && window.game.screen === 'flying');
  await wait(500);
  check((await read()).birds.used === 2, 'a switch left on set the second bird off');
  /* Back and on again is what sets it off. In the air near the machine. */
  await page.evaluate(() => {
    const { sim, mission } = window.game;
    sim.setPose(mission.target.x, mission.target.y, mission.target.z + 4.5);
    sim.rest();
  });
  await axis(PITCH, 0.2);
  await wait(420);
  await axis(PITCH, MIDDLE);
  await axis(TRIGGER, -1);
  await wait(100);
  await axis(TRIGGER, 1);
  await onScreen('spotter');
  const hit = await read();
  await picture('replay');
  check(hit.strike.kind === 'trigger' && hit.strike.verdict === 'destroyed', `the switch did not set it off beside the machine: ${JSON.stringify(hit.strike)}`);
  check(hit.replaying && hit.strike.replay, 'the hit is not shown from a moment before');
  await wait(400);
  await push(GO);
  await onScreen('result', 1500);
  await wait(REPORT_MS);
  await push(GO);
  await onScreen('briefing');
  await wait(ORDER_MS);
  check((await read()).level === 'standing', 'the switch does not lead on to the next sortie');
  await push(GO);
  await onScreen('flying');
  await wait(300);
  const next = await read();
  check(next.birds.used === 1 && next.screen === 'flying', 'the next sortie does not fly');

  /* Its cable comes out in the air: everything stops, and the sheet says why. */
  await axis(PITCH, 0.1);
  await wait(200);
  await page.evaluate(() => { window.unplugged = true; });
  await onScreen('paused', 1500);
  check(await page.locator('.pause-sheet .why').isVisible(), 'the pause does not say that the radio is gone');
  await page.evaluate(() => { window.unplugged = false; });
  await wait(700);
  check(!(await page.locator('.pause-sheet .why').isVisible()), 'the radio is back, and the pause does not know');
  await push(GO);
  await onScreen('flying');
  check((await read()).birds.used === 1, 'the bird did not wait for the radio');
  check(keys === 0, `${keys} keys were pressed in a sortie without a keyboard`);
}

/* At night: the picture he starts with, what the light is, and a man hit. */
async function playAtNight(browser) {
  const { page, press, wait, onScreen, picture, read } = await radioPage(browser, { 'fpvstrike.progress.v1': { current: 'open', heat: DARK_HEAT, sorties: {} } });
  await page.goto(`${URL}?seed=${seedOf('night')}`);
  await onScreen('briefing');
  const order = await read();
  check(order.picture === 'night' && order.text.includes('None until seven'), `the night hunt: ${order.picture}, ${order.text}`);
  await press('Enter');
  await onScreen('flying');
  await wait(300);
  await picture('night');
  await press('KeyN');
  await wait(150);
  await picture('night-day-camera');
  check((await read()).picture === 'day', 'N does not switch night vision off');
  await press('KeyT');
  await press('KeyN');
  await wait(100);
  check((await read()).picture === 'night', 'N does not go from the thermal picture to night vision');
  /* Falling on the first man, motors off. */
  await page.evaluate(() => {
    const { sim, people } = window.game;
    const [p] = people.list;
    sim.setPose(p.x, p.y, p.z + p.height + 1.8);
    sim.rest();
  });
  await page.keyboard.down('KeyX');
  await wait(60);
  await page.keyboard.up('KeyX');
  await onScreen('spotter');
  /* Nothing of the end may be told before it has been shown. */
  const before = await page.evaluate(() => new Promise((done) => {
    const seen = { frames: 0, told: 0, camera: 0 };
    const eye = window.game.view.camera.position;
    let last = null;
    const look = () => {
      if (!window.game.replaying) return done(seen);
      seen.frames += 1;
      if (window.game.telemetry.notice || !document.querySelector('.readout').textContent.includes('REPLAY')) seen.told += 1;
      if (last) seen.camera = Math.max(seen.camera, eye.distanceTo(last));
      last = eye.clone();
      return requestAnimationFrame(look);
    };
    look();
  }));
  check(before.frames > 5 && before.told === 0, `the replay: ${JSON.stringify(before)}`);
  await wait(200);
  check((await read()).screen === 'spotter', 'the spotter does not stay after the replay');
  await picture('night-hit');
  await press('Enter');
  await page.waitForFunction(() => window.game.screen !== 'spotter', null, { timeout: 1500 });
  /* By day it is off again. */
  await page.evaluate((seed) => window.game.startMission(seed), seedOf(null));
  await page.waitForFunction(() => window.game.screen === 'briefing' && !window.game.building);
  check((await read()).picture === 'day', 'night vision stays on for a hunt by day');
}

/* ==== The words. ==== */

/* What a language says for it: whatever the table has, English until then. */
function inLang(code, key, values) {
  setLang(code);
  const words = say(key, values);
  setLang('en');
  return words;
}

async function playTheWords(browser) {
  const page = await newPage(browser);
  const { press, wait, onScreen, picture, read } = player(page);
  /* The one flag in the corner, and then the name. */
  const choose = async (name) => {
    await page.locator('.corner .language').click();
    await page.locator('.languages button', { hasText: name }).click();
  };
  await page.goto(URL);
  await onScreen('briefing');
  for (const [name, code] of [['Українська', 'uk'], ['Русский', 'ru']]) {
    await choose(name);
    const sheet = await read();
    await picture(`start-${code}`);
    check(sheet.settings.lang === code && sheet.text.includes(inLang(code, 'FLY##the big button')) && !sheet.text.includes('White goods'), `the start sheet in ${code}: ${sheet.text}`);
    check(sheet.screen === 'briefing' && sheet.level === 'whitegoods', 'a flag does more than change the language');
  }
  /* Escape closes the menu and nothing else; Enter is still the big button. */
  await page.locator('.corner .language').click();
  await press('Escape');
  check(!(await page.locator('.languages').isVisible()), 'Escape does not close the languages');
  await press('Enter');
  await onScreen('flying');
  check(!(await page.locator('.corner').isVisible()), 'the flag stays in the air');
  await wait(300);
  /* In the air, straight from the pause sheet; the same bird goes on. */
  const bird = (code) => inLang(code, 'BIRD {n}##corner of the display', { n: 1 }).toUpperCase();
  check((await read()).osd.includes(bird('ru')), 'the display does not say it in Russian');
  await press('Escape');
  await onScreen('paused');
  await choose('Українська');
  await press('Escape');
  await onScreen('flying');
  await wait(200);
  const air = await read();
  await picture('flying-uk');
  check(air.osd.includes(bird('uk')) && air.birds.used === 1, `the display does not say it in Ukrainian: ${air.osd}`);
  /* And under way, without a sheet. */
  await page.evaluate(() => window.game.settings.set({ lang: 'en' }));
  await wait(200);
  check((await read()).osd.includes('BIRD 1') && (await page.evaluate(() => document.documentElement.lang)) === 'en', 'the display did not go back to English in the air');
  await page.evaluate(() => window.game.settings.set({ lang: 'ru' }));
  await page.reload();
  await onScreen('briefing');
  check((await read()).settings.lang === 'ru', 'the language was not kept');
}

/* ==== The specials. ==== */

/* Where a bird goes off that has been flown well: in the page, { x, y, z } of the
 * centre of the charge. */
const AIM = {
  /* Into the middle of the bench. */
  outing: () => { const v = window.game.flight.vehiclePoses[0]; return { x: v.x - 1.2 * v.hx, y: v.y - 1.2 * v.hy, z: v.z + 2.2 }; },
  /* What is on the truck, and then the gas bottle with the most round it. */
  removal: () => {
    const { flight, props } = window.game;
    const v = flight.vehiclePoses[0];
    const yard = props.list.filter((p) => p.counts && p.state === 'whole' && p.vehicle === null);
    if (props.list.some((p) => p.vehicle === 0)) return { x: v.x, y: v.y, z: v.z + 3.4 };
    const round = (p) => yard.filter((q) => Math.hypot(p.x - q.x, p.y - q.y) < 4).length;
    const best = yard.reduce((a, b) => (round(b) > round(a) ? b : a));
    return { x: best.x, y: best.y, z: best.z + 1.4 };
  },
  /* By the door. */
  shed: () => { const v = window.game.flight.vehiclePoses[0]; return { x: v.x - 3.9 * v.hx, y: v.y - 3.9 * v.hy, z: v.z + 1.7 }; },
  /* The first bird does not know better. */
  balloons: () => {
    const { mission, props } = window.game;
    const { x, y, z } = props.list.find((p) => p.type === (mission.birds.used === 1 ? 'rubbertank' : 'realtank'));
    return { x, y, z: z + 2.6, falls: true };
  },
  roof: () => {
    const { props, people } = window.game;
    const flag = props.list.find((p) => p.type === 'flag');
    if (flag.state === 'whole') return { x: flag.x, y: flag.y + 0.8, z: flag.z + 3 };
    const man = people.list.find((p) => p.health !== 'dead');
    return { x: man.x, y: man.y, z: man.z + man.height + 0.4 };
  },
  parade: () => { const v = window.game.flight.vehiclePoses[0]; return { x: v.x, y: v.y, z: v.z + 2.1 }; },
};

async function playTheSpecials(browser) {
  const page = await newPage(browser);
  const { press, wait, onScreen, picture, read } = player(page);
  const seen = {};
  await page.goto(URL);
  await onScreen('briefing');
  const held = () => page.evaluate(() => { const { geometries, textures } = window.game.view.renderer.info.memory; return { geometries, textures }; });

  /* How long the click itself takes, and the longest the page then stands still. */
  const pickOne = async (i) => {
    const cost = await page.evaluate(async (n) => {
      const from = performance.now();
      document.querySelectorAll('.screen.open .stamp')[n].click();
      const click = performance.now() - from;
      let still = 0;
      let last = performance.now();
      while (window.game.building) {
        await new Promise(requestAnimationFrame);
        still = Math.max(still, performance.now() - last);
        last = performance.now();
      }
      return { click: Math.round(click), still: Math.round(still) };
    }, i);
    await onScreen('briefing');
    await wait(ORDER_MS);
    return cost;
  };
  /* This bird is where it should be, and goes off. */
  const goOff = async (id) => {
    const falls = await page.evaluate((aim) => {
      const { sim, flight } = window.game;
      const at = (0, eval)(aim)();
      sim.setPose(at.x, at.y, at.z);
      sim.rest();
      if (!at.falls) flight.trigger();
      return at.falls === true;
    }, `(${AIM[id]})`);
    if (falls) await press('KeyX');
    await page.waitForFunction(() => window.game.screen !== 'flying', null, { timeout: 5000 });
  };
  /* Bird after bird until the report, without waiting for the spotter. */
  const bringDown = async (id, eachStrike = null) => {
    for (;;) {
      await wait(250);
      await goOff(id);
      await onScreen('spotter');
      await eachStrike?.(await read());
      await wait(450);
      if ((await read()).screen === 'spotter') await press('Enter');
      await page.waitForFunction(() => ['result', 'flying'].includes(window.game.screen), null, { timeout: 5000 });
      if ((await read()).screen === 'result') return;
    }
  };

  const ids = await page.evaluate(() => [...document.querySelectorAll('.stamp')].length);
  check(ids === SPECIALS.length, `${ids} specials on the strip, not ${SPECIALS.length}`);
  let first = null;
  for (const [i, special] of SPECIALS.entries()) {
    const { id } = special;
    const cost = await pickOne(i);
    const order = await read();
    await picture(`special-${id}`);
    check(order.level === id && order.text.includes(special.words.title), `${id}: the strip gave ${order.level}: ${order.text}`);
    check(cost.click < 150, `${id}: a click held the page up for ${cost.click} ms`);
    first ??= await held();
    await press('Enter');
    await onScreen('flying');
    await wait(200);
    if (id === 'balloons') {
      await press('KeyT');
      await wait(200);
      const warm = await read();
      await picture('special-balloons-warm');
      check(warm.thermal && warm.osd.includes('WHT HOT'), 'the tanks have no thermal picture');
      await press('KeyT');
    }
    const duds = [];
    await bringDown(id, async ({ strike }) => {
      duds.push(strike.dud);
      if (duds.length === 1) await picture(`special-${id}-hit`);
    });
    if (id === 'balloons') check(duds.join() === 'true,false', `a bird on rubber, then one on iron: ${duds}`);
    await wait(REPORT_MS);
    const report = await read();
    await picture(`special-${id}-report`);
    const { out, birds, things, men } = await page.evaluate(() => {
      const { result, birds: b } = window.game.mission;
      return { out: result.out ?? null, birds: b.used, things: result.things ?? null, men: result.people.map((p) => p.fate) };
    });
    check(report.outcome === 'cleared' && report.text.includes(special.words.won), `${id}: ${report.outcome} after ${birds} birds: ${JSON.stringify(report.strike)}`);
    if (things) {
      const sum = (what) => things.kinds.reduce((n, kind) => n + kind[what], 0);
      check(sum('out') === things.out && sum('all') === things.all && things.out >= things.enough, `${id}: the inventory does not add up: ${JSON.stringify(things)}`);
    }
    if (out !== null) check(out === men.filter((fate) => fate !== 'escaped').length, `${id}: ${out} in the heading, ${men} on the roll`);
    check(report.buttons[0].startsWith('NEXT') && report.buttons[1].startsWith('RETRY'), `${id}: no way on: ${report.buttons}`);
    seen[id] = { birds, ...cost };

    if (id === 'removal') {
      /* The same one again: in the air at once, and everything is back. */
      await press('KeyR');
      await onScreen('flying');
      const again = await page.evaluate(() => ({ level: window.game.level.id, used: window.game.mission.birds.used, broken: window.game.props.list.filter((p) => p.state !== 'whole').length }));
      check(again.level === id && again.used === 1 && again.broken === 0, `a retry of ${id}: ${JSON.stringify(again)}`);
      await press('Escape');
      await onScreen('paused');
      await page.locator('.screen.open button', { hasText: 'ANOTHER SORTIE' }).first().click();
    } else {
      if (id === 'outing') {
        await page.locator('.corner .language').click();
        await page.locator('.languages button', { hasText: 'Українська' }).click();
        const uk = await read();
        check(uk.text.includes(inLang('uk', special.words.won)) && !uk.text.includes(special.words.won), `the report in Ukrainian: ${uk.text}`);
        await page.evaluate(() => window.game.settings.set({ lang: 'en' }));
      }
      await press('Enter');
      const next = SPECIALS[i + 1];
      if (next) await page.waitForFunction((want) => window.game.level.id === want, next.id, { timeout: 20000 });
    }
    await onScreen('briefing');
    await wait(ORDER_MS);
  }
  /* The first of them again: nothing of the others is left. */
  await pickOne(0);
  const last = await held();
  check(last.geometries <= first.geometries + 6 && last.textures <= first.textures + 2, `six specials left something behind: ${JSON.stringify({ first, last })}`);
  return seen;
}

/* ==== The hunt, at real pace. ==== */

async function playTheHunt(browser) {
  const page = await newPage(browser);

  const press = (key) => page.keyboard.press(key);
  const wait = (ms) => page.waitForTimeout(ms);
  const onScreen = (name, timeout = 15000) => page.waitForFunction((want) => window.game && window.game.screen === want && !window.game.building, name, { timeout });
  const picture = (tag) => (PICTURE ? page.screenshot({ path: PICTURE.replace(/\.png$/, `-${tag}.png`) }) : null);
  const read = () => page.evaluate(() => {
    const g = window.game;
    const t = g.telemetry;
    const open = [...document.querySelectorAll('.screen.open')];
    return {
      screen: g.screen, seed: g.seed, papers: open.length, text: open.map((s) => s.textContent).join(' '),
      osd: document.querySelector('.osd-layer').style.display === 'none' ? '' : document.querySelector('.readout').textContent,
      armState: t.armState, throttle: t.throttle, altitude: t.altitude, speed: t.speed, time: t.time, mode: t.mode, link: t.link, bird: t.bird,
      state: g.mission.state, birds: { ...g.mission.birds }, result: g.mission.result, strike: g.mission.lastStrike,
      men: g.people.list.map((p) => ({ x: p.x, y: p.y, health: p.health, pose: p.pose, captured: p.captured })),
    };
  });
  const start = async (seed, kind) => {
    await page.evaluate(([s, k]) => window.game.startMission(s, { kind: k }), [seed, kind]);
    await page.waitForFunction(() => !window.game.building);
  };
  const armIt = async () => {
    await page.keyboard.down('KeyW');
    await page.waitForFunction(() => window.game.telemetry.armed);
    await page.keyboard.up('KeyW');
  };
  /* Let the drone go `up` metres over a man's head. */
  const dropOn = (id, up) => page.evaluate(([i, h]) => {
    const { sim, people } = window.game;
    const p = people.list[i];
    sim.setPose(p.x, p.y, p.z + p.height + h);
    sim.rest();
  }, [id, up]);
  /* Flown at his face, level, so that the last picture is one of him: whoever
   * is dropped on from above is under the lens and has none. */
  const flyAt = (id) => page.evaluate((i) => new Promise((done) => {
    const { sim, people } = window.game;
    const p = people.list[i];
    const [c, s] = [Math.cos(p.heading), Math.sin(p.heading)];
    const yaw = (p.heading + Math.PI) / 2;
    let left = 12;
    let last = performance.now();
    const step = (now) => {
      if (window.game.screen !== 'flying') { done(); return; }
      left -= 15 * Math.min(0.05, (now - last) / 1000);
      last = now;
      sim.setPose(p.x + left * c, p.y + left * s, p.z + p.height - 0.4 + 0.2 * left, Math.cos(yaw), 0, 0, Math.sin(yaw));
      sim.rest();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }), id);
  const strikeWords = (r) => JSON.stringify({ strike: r.strike, men: r.men });

  /* ---- The order. ---- */
  const wasm = page.waitForResponse((res) => res.url().endsWith('sim.wasm'));
  await page.goto(URL);
  const wasmRes = await wasm;
  check(wasmRes.status() === 200 && wasmRes.headers()['content-type'] === 'application/wasm', `sim.wasm: ${wasmRes.status()} ${wasmRes.headers()['content-type']}`);
  await onScreen('briefing');
  await page.evaluate(() => window.game.settings.set({ flight: 'acro', help: 'off', pace: 'real' }));
  await start(PAIR, 'field');
  await wait(200);
  const briefing = await read();
  const map = await page.evaluate(() => document.querySelector('.screen.open canvas')?.width ?? 0);
  await picture('briefing');
  check(briefing.text.includes('LAUNCH') && map > 100, 'the order has no map or no launch button');
  check(briefing.text.includes('Two men, on foot') && briefing.papers === 1, 'the order does not say who');
  check(briefing.osd === '', 'the display shows behind the order');

  /* ---- Flying. W raises the keyboard throttle: past 8 % the motors start. ---- */
  await press('Enter');
  await onScreen('flying');
  await wait(400);
  const parked = await read();
  check(parked.altitude < 0.05 && parked.armState === 'ready', 'the parked drone is not parked and ready');
  check(/WORMBUSTERS/.test(parked.osd) && /BIRD 1\/3/.test(parked.osd) && !/BLINK|READY/.test(parked.osd), `the display is wrong: ${parked.osd}`);
  await page.keyboard.down('KeyW');
  await wait(1300);
  await page.keyboard.up('KeyW');
  await page.keyboard.down('ArrowUp');
  await wait(250);
  await page.keyboard.up('ArrowUp');
  await wait(500);
  const flying = await read();
  await picture('flying');
  check(flying.altitude > 2 && flying.speed > 1 && flying.armState === 'armed', `the drone did not climb and move: ${flying.altitude} m, ${flying.speed} m/s`);
  check(!/ARMED/.test(flying.osd) && flying.link > 0.9, 'the display talks of the warhead, or a weak link at the launch point');

  /* ---- Thermal, pause, calibration. ---- */
  await press('KeyT');
  await wait(250);
  const hot = await read();
  await picture('thermal');
  check(/WHT HOT/.test(hot.osd) && (await page.evaluate(() => window.game.thermal.on)), 'T did not switch to thermal');
  await press('KeyT');
  await press('KeyM');
  await press('Escape');
  await wait(200);
  const paused = await read();
  await picture('paused');
  await wait(300);
  const still = await read();
  check(paused.screen === 'paused' && paused.mode === 'ANGLE', 'Esc did not pause or M did not switch to Angle');
  check(still.time === paused.time && still.men[0].x === paused.men[0].x, 'the world went on while paused');
  await page.locator('.pause-sheet .fold > summary', { hasText: 'Picture and sticks' }).click();
  await page.getByText('Calibrate sticks').first().click();
  await wait(100);
  const calibrating = await read();
  check(calibrating.screen === 'calibrate' && calibrating.text.includes('No radio'), 'the calibration screen did not open');
  await press('Escape');
  check((await read()).screen === 'paused', 'Esc did not leave calibration');
  await press('Escape');
  await press('KeyM');
  await wait(100);
  const resumed = await read();
  check(resumed.screen === 'flying', 'Esc did not resume');
  check(resumed.throttle === paused.throttle && resumed.throttle > 0.3, `the pause moved the throttle: ${paused.throttle} to ${resumed.throttle}`);

  /* ---- The first bird, onto the first man. ---- */
  await page.keyboard.down('KeyX');
  await wait(60);
  await page.keyboard.up('KeyX');
  await flyAt(0);
  await onScreen('impact');
  const impactAt = Date.now();
  check(await page.evaluate(() => window.game.frozen && Boolean(window.game.mission.lastStrike.casualties[0].still)), 'the last picture of him is not held, or not kept');
  await picture('impact');
  await onScreen('spotter');
  const staticMs = Date.now() - impactAt;
  check(staticMs > 1500 && staticMs < 3500, `the last picture and the static held ${staticMs} ms, not about two seconds`);
  await wait(1800);
  const spotter = await read();
  await picture('spotter');
  check(/SPOTTER/.test(spotter.osd), 'the spotter has no display');
  check(spotter.strike.kind === 'person' && spotter.men[0].health === 'dead', `the drop did not strike him: ${strikeWords(spotter)}`);
  await onScreen('next');
  await wait(300);
  const next = await read();
  await picture('next');
  check(next.text.includes('BIRD 2 OF 3') && next.papers === 1, `the slip is wrong: ${next.text}`);
  check(next.men[1].health !== 'dead', 'the second man is already dead');

  /* ---- The second bird: the same world, and the trigger beside the other man. ---- */
  await press('Enter');
  await onScreen('flying');
  await wait(200);
  const second = await read();
  check(second.bird === 2 && second.altitude < 0.05 && second.time < 1.5, 'the second bird is not parked at the launch point');
  check(second.men[0].health === 'dead' && second.men[0].x === next.men[0].x, 'the first man did not stay dead');
  await press('KeyF');
  await wait(100);
  check((await read()).screen === 'flying', 'the trigger works with the motors off');
  await armIt();
  await dropOn(1, 1.4);
  await press('KeyF');
  await onScreen('impact');
  await onScreen('result');
  await wait(400);
  const report = await read();
  await picture('result');
  const photos = await page.evaluate(() => [...document.querySelectorAll('.screen.open .photo img')].filter((i) => i.checkVisibility()).map((i) => i.naturalWidth));
  check(report.strike.kind === 'trigger' && report.result.outcome === 'cleared', `the trigger did not end it: ${strikeWords(report)}`);
  check(report.result.people.length === 2 && report.result.people.every((m) => m.fate === 'dead' && report.text.includes(m.file.name)), 'the report has no file on each man');
  check(photos.length === 4 && photos.every((w) => w > 100), `the portraits and what they had on them did not load: ${photos}`);
  await wait(REPORT_MS);
  await press('KeyO');
  await wait(300);
  check((await page.locator('.files .inside').first().isVisible()) && (await read()).screen === 'result', 'O does not open the files');
  check(report.result.flightTime > 1 && report.result.distance > 1 && report.result.birdsUsed === 2, 'the report has no flight time or distance');
  check(report.text.includes('RETRY') && report.osd === '', 'the report has no retry, or the display shows behind it');

  /* ---- Retry: the same seed, everyone where he was. ---- */
  await press('KeyR');
  await onScreen('briefing');
  await wait(ORDER_MS);
  const retried = await read();
  check(retried.seed === PAIR && retried.result === null && retried.birds.left === 3, 'retry did not restart the same hunt');
  check(retried.men.every((m, i) => m.health === 'ok' && m.x === briefing.men[i].x && m.y === briefing.men[i].y), 'retry did not put the men back');

  /* ---- A man who gives up. The bird hangs near him until he has had enough. ---- */
  await start(MEEK, 'field');
  await press('Enter');
  await onScreen('flying');
  await armIt();
  await page.evaluate(() => {
    const { sim, people } = window.game;
    const p = people.list[0];
    const at = { x: p.x, y: p.y };
    const hold = () => {
      if (window.game.screen !== 'flying') return;
      /* Behind him if he runs, facing him. */
      const dx = at.x - p.x;
      const dy = at.y - p.y;
      if (Math.hypot(dx, dy) > 7) { at.x = p.x + (dx / Math.hypot(dx, dy)) * 7; at.y = p.y + (dy / Math.hypot(dx, dy)) * 7; }
      const yaw = Math.atan2(p.y - at.y, p.x - at.x);
      /* Nose down by the camera's tilt, so that he is in the picture. */
      const [c, s, down, up] = [Math.cos(yaw / 2), Math.sin(yaw / 2), Math.sin(0.3), Math.cos(0.3)];
      sim.setPose(at.x, at.y, p.z + 2.5, c * up, -s * down, c * down, s * up);
      sim.rest();
      requestAnimationFrame(hold);
    };
    at.x -= 7;
    hold();
  });
  await page.waitForFunction(() => window.game.people.list[0].pose === 'handsup', null, { timeout: 20000 });
  await wait(1900);
  const hands = await read();
  await picture('surrender');
  check(/HANDS UP/.test(hands.osd) && /\[E\] PRISONER/.test(hands.osd), `nobody told the player: ${hands.osd}`);
  await press('KeyE');
  await onScreen('result');
  await wait(300);
  const taken = await read();
  await picture('captured');
  check(taken.result.people[0].fate === 'captured' && taken.result.outcome === 'cleared' && taken.text.includes('TAKEN'), 'E did not take him');

  /* ---- A new hunt, given up twice. ---- */
  await wait(REPORT_MS);
  await press('Enter');
  await onScreen('briefing');
  await wait(ORDER_MS);
  const fresh = await read();
  check(fresh.seed !== MEEK, 'Enter on an open hunt did not take a new seed');
  await press('Enter');
  await onScreen('flying');
  await press('KeyR');
  await onScreen('next');
  const lost = await read();
  check(lost.osd === '' && lost.birds.left === 2, 'a bird given up still has a picture, or was not counted');
  await press('KeyR');
  await onScreen('result');
  const left = await read();
  check(left.result.outcome === 'abandoned' && left.result.people.every((m) => m.fate === 'escaped'), 'leaving was not recorded as leaving');

  /* ---- Two men on a motorcycle, on the move. ---- */
  await start(1, 'moto');
  await wait(ORDER_MS);
  await press('Enter');
  await onScreen('flying');
  await armIt();
  await page.evaluate(() => {
    const { sim, flight } = window.game;
    const p = flight.vehiclePoses[0];
    /* A low drop with a lead for the fall, so it cannot drive out from under. */
    const lead = p.speed * 0.4;
    sim.setPose(p.x + lead * p.hx, p.y + lead * p.hy, p.z + 2.2);
    sim.rest();
  });
  await onScreen('spotter');
  await wait(2200);
  const moto = await read();
  await picture('motorcycle');
  check(moto.strike.kind === 'vehicle' && moto.strike.where && moto.strike.verdict, `the drop did not strike the motorcycle: ${strikeWords(moto)}`);
  const rolled = await page.evaluate(() => {
    const { flight, mission } = window.game;
    const p = flight.vehiclePoses[0];
    return Math.hypot(p.x - mission.focus.x, p.y - mission.focus.y);
  });
  check(rolled > 3, `the motorcycle stopped dead where it was hit: ${rolled.toFixed(1)} m`);

  return {
    seeds: { pair: PAIR, meek: MEEK }, staticMs, flying: { altitude: flying.altitude, speed: flying.speed, link: flying.link },
    first: spotter.strike, report: report.result.people.map((m) => [m.fate, m.how, m.bird, m.file.name]), ledger: report.result.ledger,
    taken: taken.result.line, moto: moto.strike,
  };
}

const began = Date.now();
/* Seconds each part took. */
const took = {};
/* On a Mac the graphics card draws; without it four pages would be one too many. */
const browser = await chromium.launch({ executablePath: findChrome(), headless: true, args: process.platform === 'darwin' ? ['--use-angle=metal'] : [] });
async function timed(name, part) {
  const from = Date.now();
  const seen = await part(browser);
  took[name] = Math.round((Date.now() - from) / 1000);
  return seen;
}
/* ==== Two thumbs. ==== */

/* Several fingers at once, as the glass reports them. */
async function fingersOn(page) {
  const cdp = await page.context().newCDPSession(page);
  const down = new Map();
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, [x, y]]) => ({ id, x, y })) });
  return {
    async put(id, x, y) {
      const type = down.has(id) ? 'touchMove' : 'touchStart';
      down.set(id, [x, y]);
      await send(type, [...down]);
    },
    async lift(id) {
      const at = down.get(id);
      down.delete(id);
      await send('touchEnd', [[id, at]]);
    },
    async lose() {
      down.clear();
      await send('touchCancel', []);
    },
  };
}

async function playWithThumbs(browser) {
  const page = await newPage(browser, { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  const { wait, onScreen, picture, read, cleared } = player(page);
  await page.goto(URL);
  await onScreen('briefing');
  const fingers = await fingersOn(page);
  const glass = () => page.evaluate(() => ({
    left: window.game.touch.thumbs.left !== null, right: window.game.touch.thumbs.right !== null, throttle: window.game.touch.throttle,
    buttons: Object.fromEntries([...document.querySelectorAll('.touch-button:not([hidden])')].map((b) => {
      const { x, y, width, height } = b.getBoundingClientRect();
      return [b.dataset.action, { x: x + width / 2, y: y + height / 2, size: Math.min(width, height) }];
    })),
  }));
  const tap = async (id, { x, y }) => {
    await fingers.put(id, x, y);
    await wait(40);
    await fingers.lift(id);
    await wait(80);
  };
  /* Everything there is to press on a sheet is as big as a thumb, or folded away. */
  const small = await page.evaluate(() => [...document.querySelectorAll('.screen.open button, .screen.open summary, .language')]
    .map((b) => [b.textContent || b.className, b.getBoundingClientRect()]).filter(([, r]) => r.width > 0 && (r.height < 43 || r.width < 40)).map(([name]) => name));
  check(small.length === 0, `too small for a thumb: ${small}`);
  check(!/ENTER/.test(await page.evaluate(() => document.querySelector('.screen.open').innerText)), 'the sheet speaks of a key');
  await page.locator('.screen.open button.go').first().tap();
  await onScreen('flying');
  await wait(900);
  const first = await read();
  check(first.source === 'touch' && first.waiting && first.prompt.includes('right-up'), `the thumbs are not asked for: ${first.source}, ${first.prompt}`);
  const { buttons } = await glass();
  check(Object.keys(buttons).join() === 'pause,mode,giveup,thermal,detonate', `the buttons are ${Object.keys(buttons)}`);
  check(Object.values(buttons).every((b) => b.size >= 48) && buttons.detonate.size >= 76, 'a button is too small');
  await picture('touch');
  /* Both down: resting them is not flying. */
  await fingers.put(1, 100, 260);
  await fingers.put(2, 745, 255);
  await wait(300);
  check((await read()).waiting, 'a thumb laid down is taken for a stick that has been moved');
  /* A call. */
  await fingers.lose();
  await onScreen('paused');
  await page.locator('.screen.open button.go').first().tap();
  await onScreen('flying');
  await wait(300);
  const back = await read();
  check(back.waiting && Math.abs(back.altitude - first.altitude) < 0.1, 'it flew on without a thumb');
  /* The other thumb does two things while this one keeps the throttle. */
  await fingers.put(1, 100, 260);
  const { throttle } = await glass();
  await tap(2, buttons.thermal);
  check((await read()).picture === 'thermal', 'the button for the thermal picture does nothing');
  await tap(2, buttons.thermal);
  const held = await glass();
  check(held.left && held.throttle === throttle, 'the button moved the other stick');
  /* Up, as the arrow key, and nothing else until it is over. */
  await fingers.put(2, 745, 255);
  for (let mm = 1; mm <= 7; mm += 1) {
    await fingers.put(2, 745 + mm, 255 - mm * 6.2);
    await wait(16);
  }
  await wait(500);
  await picture('touch-flying');
  await onScreen('impact');
  await fingers.lift(1);
  await fingers.lift(2);
  await cleared('the right thumb pushed up did not clear the first sortie');
  await picture('touch-report');
  await wait(REPORT_MS);
  await page.locator('.screen.open button.go').first().tap();
  await onScreen('briefing');
  check((await read()).level === 'standing', 'NEXT is not the next sortie');
  await wait(ORDER_MS);
  await page.locator('.screen.open button.go').first().tap();
  await onScreen('flying');
  await page.setViewportSize({ width: 390, height: 844 });
  await onScreen('paused');
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.turn')).display) === 'flex', 'upright, and nobody asks to turn it');
  await picture('touch-upright');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.locator('.screen.open button.go').first().tap();
  await onScreen('flying');
  await wait(200);
  /* The left thumb stays down through a pause, and has its stick again after. */
  await fingers.put(1, 100, 260);
  await wait(60);
  await tap(2, buttons.pause);
  await onScreen('paused');
  await wait(100);
  await tap(2, await page.evaluate(() => {
    const { x, y, width, height } = document.querySelector('.screen.open button.go').getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  }));
  await onScreen('flying');
  await wait(100);
  check((await read()).waiting, 'it went on before the thumb that stayed has moved');
  await fingers.put(1, 100, 250);
  await wait(60);
  await fingers.put(1, 100, 260);
  await wait(60);
  check((await glass()).left, 'the thumb that stayed on the glass has no stick any more');
  await fingers.lift(1);
  await tap(2, buttons.detonate);
  check(['impact', 'spotter'].includes((await read()).screen), 'the big button does not set it off');
}

const PLAYS = {
  start: playTheStart, words: playTheWords, hunt: playTheHunt, again: playItAgain, radio: playWithARadio,
  switches: playWithSwitches, night: playAtNight, strip: playTheStrip, specials: playTheSpecials, touch: playWithThumbs,
};
/* Four pages at a time, each with some of the parts one after another. */
const PAGES = [['start', 'words'], ['hunt'], ['again', 'specials'], ['radio', 'switches', 'night', 'strip', 'touch']];
const asked = process.env.PARTS?.split(',') ?? null;
const unknown = asked?.filter((name) => !PLAYS[name]) ?? [];
try {
  if (unknown.length > 0) throw new Error(`no such part: ${unknown}. There are ${Object.keys(PLAYS)}`);
  const seen = {};
  await Promise.all((asked ? [asked] : PAGES).map(async (names) => {
    for (const name of names) seen[name] = await timed(name, PLAYS[name]);
  }));
  const { start, hunt, specials } = seen;
  console.log({ ...(start && { milliseconds: start }), ...hunt, ...(specials && { specials }), took, seconds: Math.round((Date.now() - began) / 1000) });
} catch (err) {
  problems.push(err.stack);
} finally {
  await browser.close();
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('browser check passed');
