/*
 * browser-check.js: load the game in headless Chromium and fly it from the
 * keyboard. Fails on any console error, a missing module, or a drone that
 * does not climb. Needs the dev server running (`bun run dev`).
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
  await page.waitForFunction(() => window.game && window.game.screen === 'flying', null, { timeout: 10000 });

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
  if (process.argv[2]) await page.screenshot({ path: process.argv[2].replace(/\.png$/, '-paused.png') });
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
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(300);
  const reset = await read();

  console.log({ parked, flying, paused, reset });
  if (parked.altitude > 0.05 || parked.armState !== 'ready') problems.push('the parked drone is not parked and ready');
  if (!(flying.altitude > 2) || flying.armState !== 'armed') problems.push(`the drone did not climb: ${flying.altitude} m`);
  if (!(flying.speed > 1)) problems.push('the drone is not moving');
  if (paused.screen !== 'paused' || paused.mode !== 'ANGLE') problems.push('Esc did not pause or M did not switch to Angle');
  if (stillPaused.time !== paused.time) problems.push('physics ran while paused');
  if (reset.screen !== 'flying' || reset.altitude > 0.05 || reset.time > 0.5) problems.push('R did not reset the drone');
} finally {
  await browser.close();
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('browser check passed');
