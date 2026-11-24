/*
 * browser-check.js: load the game in headless Chromium and play it from the
 * keyboard: briefing, launch, fly, pause, abandon, result, retry, crash,
 * new mission. Fails on any console error, a missing module, a drone that
 * does not climb, or a screen that does not follow. Needs the dev server
 * running (`bun run dev`).
 *
 *   bun run check:browser [screenshot.png]
 *
 * CHROME_PATH names the browser; otherwise the newest Chromium in the
 * Playwright cache is used. GAME_URL overrides the address.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { chromium } from 'playwright-core';
import { readdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const URL = process.env.GAME_URL || 'http://127.0.0.1:8000/';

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

const problems = [];
const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') problems.push(`console ${msg.type()}: ${msg.text()}`);
  });
  page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
  page.on('requestfailed', (req) => problems.push(`request failed: ${req.url()}`));
  const wasm = page.waitForResponse((res) => res.url().endsWith('sim.wasm'));
  await page.goto(URL);
  const wasmRes = await wasm;
  if (wasmRes.status() !== 200 || wasmRes.headers()['content-type'] !== 'application/wasm') {
    problems.push(`sim.wasm: ${wasmRes.status()} ${wasmRes.headers()['content-type']}`);
  }
  const onScreen = (name, timeout = 10000) => page.waitForFunction((want) => window.game && window.game.screen === want, name, { timeout });
  const shot = (tag) => (process.argv[2] ? page.screenshot({ path: process.argv[2].replace(/\.png$/, `-${tag}.png`) }) : null);

  /* The mission opens on its briefing; Enter launches. */
  await onScreen('briefing');
  await page.waitForTimeout(200);
  const briefing = await page.evaluate(() => ({
    text: document.querySelector('.screen.open').textContent,
    map: (() => { const c = document.querySelector('.screen.open canvas'); return c ? c.width : 0; })(),
    hasTargets: Boolean(window.game.mission.targetArea),
    seed: window.game.seed,
  }));
  await shot('briefing');
  if (!briefing.text.includes('LAUNCH') || !(briefing.map > 100)) problems.push('the briefing has no map or no launch button');
  await page.keyboard.press('Enter');
  await onScreen('flying');

  const read = () => page.evaluate(() => {
    const t = window.game.telemetry;
    return { screen: window.game.screen, armState: t.armState, altitude: t.altitude, speed: t.speed, time: t.time, mode: t.mode, readout: document.querySelector('.readout').textContent };
  });

  await page.waitForTimeout(500);
  const parked = await read();
  /* W raises the keyboard throttle: past 8 % the motors start. */
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1300);
  await page.keyboard.up('KeyW');
  /* A short push forward, so it is moving but still upright. */
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(250);
  await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(600);
  const flying = await read();
  if (process.argv[2]) await page.screenshot({ path: process.argv[2] });

  await page.keyboard.press('KeyM');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const paused = await read();
  await shot('paused');
  await page.waitForTimeout(300);
  const stillPaused = await read();
  /* The calibration screen opens, says there is no radio, and Esc leaves. */
  await page.getByText('Calibrate sticks').first().click();
  await page.waitForTimeout(200);
  const calibrating = await page.evaluate(() => ({ screen: window.game.screen, text: document.querySelector('.screen.open').textContent }));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  if (calibrating.screen !== 'calibrate' || !calibrating.text.includes('No radio')) problems.push('the calibration screen did not open');
  if ((await read()).screen !== 'paused') problems.push('Esc did not leave calibration');
  /* One drone, one attempt: R gives the flight up, which is a miss. */
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(300);
  const mission = () => page.evaluate(() => ({
    screen: window.game.screen, seed: window.game.seed, result: window.game.mission.result,
    text: (document.querySelector('.screen.open') || { textContent: '' }).textContent,
  }));
  const abandoned = await mission();
  await shot('abandoned');
  if (abandoned.screen !== 'result' || !abandoned.result || abandoned.result.outcome !== 'abandoned' || abandoned.result.hit) problems.push('R did not abandon the flight as a miss');
  if (!(abandoned.result && abandoned.result.distance > 1 && abandoned.result.flightTime > 1)) problems.push('the result has no flight time or distance');
  if (!abandoned.text.includes('RETRY')) problems.push('the result screen has no retry');

  /* Retry: the same seed, back at its briefing, the drone parked again. */
  await page.keyboard.press('KeyR');
  await onScreen('briefing');
  const retried = await mission();
  if (retried.seed !== briefing.seed || retried.result !== null) problems.push('retry did not restart the same seed');
  await page.keyboard.press('Enter');
  await onScreen('flying');
  await page.waitForTimeout(300);
  const reset = await read();

  /* Climb, cut the motors, fall: a crash holds the static, then is a miss. */
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyW');
  await page.keyboard.press('Space');
  await onScreen('impact', 15000);
  const impactAt = Date.now();
  await onScreen('result');
  const staticMs = Date.now() - impactAt;
  const crashed = await mission();
  await shot('crashed');
  if (crashed.result.hit || crashed.result.outcome !== 'miss' || crashed.result.cause !== 'ground') problems.push(`the crash was not a miss into the ground: ${JSON.stringify(crashed.result)}`);
  if (staticMs < 700 || staticMs > 2000) problems.push(`the static held ${staticMs} ms, not about a second`);

  /* New mission: another seed. If the map has a vehicle, put the drone over
   * it by hand and let it fall: a hit with a place and a verdict. */
  await page.keyboard.press('KeyN');
  await onScreen('briefing');
  const fresh = await mission();
  if (fresh.seed === briefing.seed) problems.push('N did not take a new seed');
  let struck = null;
  if (await page.evaluate(() => window.game.flight.vehiclePoses[0].on)) {
    await page.keyboard.press('Enter');
    await onScreen('flying');
    await page.evaluate(() => {
      const g = window.game;
      const p = g.flight.vehiclePoses[0];
      /* Low drop with a lead for the fall time, so a fast vehicle cannot drive out from under it. */
      const lead = p.speed * 0.3;
      g.sim.setPose(p.x + lead * p.hx, p.y + lead * p.hy, p.z + 4);
      g.sim.rest();
    });
    await onScreen('result');
    struck = (await mission()).result;
    await shot('hit');
    if (!struck.hit || !struck.where || !struck.verdict || struck.vehicle !== 0) problems.push(`the drop onto the vehicle was not a hit: ${JSON.stringify(struck)}`);
  }

  console.log({ briefing: { hasTargets: briefing.hasTargets, seed: briefing.seed }, parked, flying, paused, abandoned: abandoned.result, reset, crashed: crashed.result, staticMs, struck });
  if (parked.altitude > 0.05 || parked.armState !== 'ready') problems.push('the parked drone is not parked and ready');
  if (!(flying.altitude > 2) || flying.armState !== 'armed') problems.push(`the drone did not climb: ${flying.altitude} m`);
  if (!(flying.speed > 1)) problems.push('the drone is not moving');
  if (paused.screen !== 'paused' || paused.mode !== 'ANGLE') problems.push('Esc did not pause or M did not switch to Angle');
  if (stillPaused.time !== paused.time) problems.push('physics ran while paused');
  if (reset.screen !== 'flying' || reset.altitude > 0.05 || reset.time > 0.5 || reset.armState !== 'ready') problems.push('the retry did not park the drone again');
} finally {
  await browser.close();
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('browser check passed');
