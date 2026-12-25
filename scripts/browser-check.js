/*
 * browser-check.js: load the game in headless Chromium and play whole hunts
 * from the keyboard: the order, launch, thermal, pause, a bird on a man, the
 * static, the spotter's view, the next bird in the same world, the report,
 * retry, a man who gives up, a motorcycle, and giving up. Fails on any
 * console error or warning, a missing file, or a screen that does not
 * follow. Needs the dev server running (`bun run dev`).
 *
 *   bun run check:browser [screenshot.png]
 *
 * With a file name, a picture of each stage is written beside it:
 * screenshot-briefing.png and so on. CHROME_PATH names the browser;
 * otherwise the newest Chromium in the Playwright cache is used. GAME_URL
 * overrides the address.
 *
 * The check flies by moving the drone (window.game.sim.setPose); everything
 * after that is the game's own doing.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { chromium } from 'playwright-core';
import { readdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { generateTerrain } from '../src/world/terrain.js';
import { placeHunt } from '../src/targets/hunt.js';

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

const problems = [];
const check = (ok, text) => { if (!ok) problems.push(text); };
const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') problems.push(`console ${msg.type()}: ${msg.text()}`);
  });
  page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
  page.on('requestfailed', (req) => problems.push(`request failed: ${req.url()}`));
  page.on('response', (res) => { if (res.status() >= 400) problems.push(`${res.status()}: ${res.url()}`); });

  const press = (key) => page.keyboard.press(key);
  const wait = (ms) => page.waitForTimeout(ms);
  const onScreen = (name, timeout = 15000) => page.waitForFunction((want) => window.game && window.game.screen === want, name, { timeout });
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
  const start = (seed, kind) => page.evaluate(([s, k]) => window.game.startMission(s, { kind: k }), [seed, kind]);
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
  const strikeWords = (r) => JSON.stringify({ strike: r.strike, men: r.men });

  /* ---- The order. ---- */
  const wasm = page.waitForResponse((res) => res.url().endsWith('sim.wasm'));
  await page.goto(URL);
  const wasmRes = await wasm;
  check(wasmRes.status() === 200 && wasmRes.headers()['content-type'] === 'application/wasm', `sim.wasm: ${wasmRes.status()} ${wasmRes.headers()['content-type']}`);
  await onScreen('briefing');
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
  check(/WORMBUSTERS/.test(parked.osd) && /BIRD 1\/3/.test(parked.osd) && /BLINK 10 READY/.test(parked.osd), `the display is wrong: ${parked.osd}`);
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
  check(/ARMED/.test(flying.osd) && flying.link > 0.9, 'not armed on the display, or a weak link at the launch point');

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
  await dropOn(0, 2);
  await onScreen('impact');
  const impactAt = Date.now();
  await picture('impact');
  await onScreen('spotter');
  const staticMs = Date.now() - impactAt;
  check(staticMs > 700 && staticMs < 2500, `the static held ${staticMs} ms, not about a second`);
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
  const photos = await page.evaluate(() => [...document.querySelectorAll('.screen.open .photo img')].map((i) => i.naturalWidth));
  check(report.strike.kind === 'trigger' && report.result.outcome === 'cleared', `the trigger did not end it: ${strikeWords(report)}`);
  check(report.result.people.length === 2 && report.result.people.every((m) => m.fate === 'dead' && report.text.includes(m.file.name)), 'the report has no file on each man');
  check(photos.length === 2 && photos.every((w) => w > 100), `pocket photographs did not load: ${photos}`);
  check(report.result.flightTime > 1 && report.result.distance > 1 && report.result.birdsUsed === 2, 'the report has no flight time or distance');
  check(report.text.includes('RETRY') && report.osd === '', 'the report has no retry, or the display shows behind it');

  /* ---- Retry: the same seed, everyone where he was. ---- */
  await press('KeyR');
  await onScreen('briefing');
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
  await wait(600);
  const hands = await read();
  await picture('surrender');
  check(/HANDS UP/.test(hands.osd) && /\[E\] TAKE HIM/.test(hands.osd), `nobody told the player: ${hands.osd}`);
  await press('KeyE');
  await onScreen('result');
  await wait(300);
  const taken = await read();
  await picture('captured');
  check(taken.result.people[0].fate === 'captured' && taken.result.outcome === 'cleared' && taken.text.includes('TAKEN'), 'E did not take him');

  /* ---- A new hunt, given up twice. ---- */
  await press('KeyN');
  await onScreen('briefing');
  const fresh = await read();
  check(fresh.seed !== MEEK, 'N did not take a new seed');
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
  await press('Enter');
  await onScreen('flying');
  await armIt();
  await page.evaluate(() => {
    const { sim, flight } = window.game;
    const p = flight.vehiclePoses[0];
    /* A low drop with a lead for the fall, so it cannot drive out from under. */
    const lead = p.speed * 0.28;
    sim.setPose(p.x + lead * p.hx, p.y + lead * p.hy, p.z + 2.2);
    sim.rest();
  });
  await onScreen('spotter');
  await wait(2200);
  const moto = await read();
  await picture('motorcycle');
  check(moto.strike.kind === 'vehicle' && moto.strike.where && moto.strike.verdict, `the drop did not strike the motorcycle: ${strikeWords(moto)}`);

  console.log({
    seeds: { pair: PAIR, meek: MEEK }, staticMs, flying: { altitude: flying.altitude, speed: flying.speed, link: flying.link },
    first: spotter.strike, report: report.result.people.map((m) => [m.fate, m.how, m.bird, m.file.name]), ledger: report.result.ledger,
    taken: taken.result.line, moto: moto.strike,
  });
} finally {
  await browser.close();
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('browser check passed');
