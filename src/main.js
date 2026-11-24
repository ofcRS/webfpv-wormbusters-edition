/*
 * main.js: boot, the game loop and the screen state machine. It wires the
 * modules together and holds no game rules of its own:
 *
 *   world/terrain      generateTerrain(seed)        map data
 *   targets/targets    placeTargets(terrain, seed)  vehicles
 *   mission/mission    createMission(...)           briefing..result
 *   sim/flight         createFlight(sim)            1 kHz physics, contacts
 *   render/*           meshes, camera, video look
 *   ui/*               display and menus
 *
 * Later stages replace those modules behind their interfaces
 * (docs/interfaces.md). The places a stage might need here are marked
 * HOOK.
 *
 * TIME. Physics steps are exactly 1 ms, taken from an accumulator; the
 * frame time only decides HOW MANY steps run, never their size. The camera
 * is drawn between the two latest states.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createSim } from './sim/sim.js';
import { createFlight, makeTelemetry } from './sim/flight.js';
import { buildDiff } from './config/rates.js';
import { CAMERA_TILT_DEG } from './config/flight.js';
import { createInput } from './input/input.js';
import { generateTerrain } from './world/terrain.js';
import { placeTargets } from './targets/targets.js';
import { createMission } from './mission/mission.js';
import { createView } from './render/scene.js';
import { poseFpvCamera } from './render/camera.js';
import { buildTerrainMeshes } from './render/terrainmesh.js';
import { createVehicleMeshes } from './render/vehicles.js';
import { createVideoLook } from './render/videolook.js';
import { createOsd } from './ui/osd.js';
import { createPauseMenu } from './ui/pause.js';
import { createSettings } from './ui/settings.js';
import { createCalibrateScreen } from './ui/calibrate.js';
import { createBriefing } from './ui/briefing.js';
import { createResult } from './ui/result.js';

const WASM_URL = new URL('../vendor/webfpv/sim.wasm', import.meta.url);
const DIFF_URL = new URL('../vendor/webfpv/betaflight-default.diff', import.meta.url);

/* A frame longer than this is treated as this long: after a stall the game
 * slows down for a moment instead of running hundreds of steps at once. */
const MAX_FRAME_SECONDS = 0.1;

/*
 * SCREENS. Exactly one is current.
 *   loading    fetching the module
 *   briefing   mission.state 'briefing'
 *   flying     physics running
 *   impact     mission.state 'impact': physics stopped, picture is static
 *   result     mission.state 'result'
 *   paused     over flying; Esc toggles
 *   calibrate  from the pause menu; returns to paused
 *   error      boot failed
 * The first three after loading follow the mission; paused and calibrate
 * are the shell's own.
 */
const MISSION_SCREEN = { briefing: 'briefing', flying: 'flying', impact: 'impact', result: 'result' };

async function fetchOk(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url.pathname}: HTTP ${res.status}`);
  return res;
}

async function boot() {
  const screensEl = document.getElementById('screens');
  const view = createView(document.getElementById('view'));
  const videoLook = createVideoLook(view.renderer);
  const osd = createOsd(document.getElementById('osd'));
  const input = createInput();

  const [wasm, tune] = await Promise.all([
    fetchOk(WASM_URL).then((r) => r.arrayBuffer()),
    fetchOk(DIFF_URL).then((r) => r.text()),
  ]);
  const sim = await createSim(wasm, buildDiff(tune));
  const flight = createFlight(sim);

  let screen = 'loading';
  let seed = Number(new URLSearchParams(location.search).get('seed')) || 1;
  let terrain = null;
  let targets = null;
  let mission = null;
  let vehicleMeshes = null;
  /* Unpaused game time, seconds, and the fraction of a step not yet run. */
  let gameTime = 0;
  let accumulatorMs = 0;
  let lastFrameMs = performance.now();
  /* The pause menu's picture settings change these two (settings.subscribe below). */
  let cameraTilt = (CAMERA_TILT_DEG * Math.PI) / 180;
  const telemetry = Object.assign(makeTelemetry(), {
    source: 'keyboard', device: '', calibrated: true, cameraTilt, lastContact: null,
  });

  /* Picture settings (src/ui/settings.js): applied now and on every change. */
  const settings = createSettings();
  settings.subscribe((s) => {
    cameraTilt = (s.cameraTiltDeg * Math.PI) / 180;
    telemetry.cameraTilt = cameraTilt;
    videoLook.setEnabled(s.videoLook);
    videoLook.setLetterbox(s.letterbox);
    osd.setPicture(videoLook.picture);
  });

  const pauseMenu = createPauseMenu(screensEl, {
    onResume: () => setScreen('flying'),
    onCalibrate: () => setScreen('calibrate'),
    onReset: abandon,
    onToggleMode: () => { toggleMode(); setScreen('paused'); },
  }, settings);
  const calibrateScreen = createCalibrateScreen(screensEl, {
    onDone: (mapping) => { input.setMapping(mapping); setScreen('paused'); },
    onCancel: () => setScreen('paused'),
  });
  const briefing = createBriefing(screensEl);
  const resultScreen = createResult(screensEl);

  function deviceLine() {
    const d = input.device;
    if (!d) return 'No radio or gamepad seen. Flying on the keyboard.';
    return `${d.name}: ${d.calibrated ? 'calibrated' : 'not calibrated'}`;
  }

  /* The only place the screen changes. */
  function setScreen(next) {
    pauseMenu.hide();
    calibrateScreen.hide();
    briefing.hide();
    resultScreen.hide();
    screen = next;
    if (next === 'paused') pauseMenu.show({ device: deviceLine(), mode: flight.angleMode ? 'Angle' : 'Acro' });
    if (next === 'calibrate') calibrateScreen.show(deviceLine());
    if (next === 'briefing') briefing.show({ mission, terrain, targets, seed, onLaunch: launch });
    if (next === 'result') resultScreen.show({ result: mission.result, seed, onRetry: () => startMission(seed), onNewSeed: newSeed });
    videoLook.setStatic(next === 'impact' ? 1 : 0);
    osd.setVisible(next === 'flying' || next === 'paused');
    if (next !== 'flying') input.clear();
    /* Time spent in a menu must not arrive as one long frame. */
    lastFrameMs = performance.now();
  }

  /* Follow the mission when it moves on. */
  function syncMissionScreen() {
    const want = MISSION_SCREEN[mission.state];
    if (want !== screen) setScreen(want);
  }

  function respawn() {
    flight.spawn(mission.launch);
    telemetry.lastContact = null;
    accumulatorMs = 0;
    input.clear();
  }

  /* Build everything a seed determines and park the drone at its launch
   * point. Retry calls this with the same seed and gets the same run. */
  function startMission(nextSeed) {
    seed = nextSeed;
    terrain = generateTerrain(seed);
    targets = placeTargets(terrain, seed);
    mission = createMission({ seed, terrain, targets });
    vehicleMeshes = createVehicleMeshes(targets);
    view.setWorld(buildTerrainMeshes(terrain), vehicleMeshes.group);
    flight.load(terrain, targets);
    gameTime = 0;
    respawn();
    setScreen(MISSION_SCREEN[mission.state]);
  }

  function newSeed() {
    startMission(1 + Math.floor(Math.random() * 0x7fffffff));
  }

  function launch() {
    if (screen !== 'briefing') return;
    mission.dispatch({ type: 'launch' });
    syncMissionScreen();
  }

  /* One drone, one attempt: giving the flight up ends the mission as a miss. */
  function abandon() {
    mission.dispatch({ type: 'abandon' });
    syncMissionScreen();
  }

  function toggleMode() {
    flight.setAngleMode(!flight.angleMode);
  }

  /* From flight.advance. Returning true stops the physics mid-frame. */
  function onContact(event) {
    telemetry.lastContact = event;
    mission.dispatch(event);
    return mission.state !== 'flying';
  }

  window.addEventListener('keydown', (ev) => {
    if (ev.repeat || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.code === 'Escape') {
      if (screen === 'flying') setScreen('paused');
      else if (screen === 'paused') setScreen('flying');
      else if (screen === 'calibrate') setScreen('paused');
    } else if (ev.code === 'KeyR') {
      if (screen === 'flying' || screen === 'paused') abandon();
      else if (screen === 'result') startMission(seed);
    } else if (ev.code === 'KeyN' && screen === 'result') {
      newSeed();
    } else if (ev.code === 'KeyM' && (screen === 'flying' || screen === 'paused')) {
      toggleMode();
      if (screen === 'paused') setScreen('paused');
    } else if (ev.code === 'Space' && screen === 'flying') {
      ev.preventDefault();
      if (flight.armed) flight.disarm();
      else flight.arm();
    } else if (ev.code === 'Enter' && screen === 'briefing') {
      launch();
    }
  });

  function resize() {
    const { width, height } = view.resize();
    videoLook.setSize(width, height);
  }
  window.addEventListener('resize', resize);
  /* A hidden tab gets no frames; do not fly blind when it comes back. */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === 'flying') setScreen('paused');
  });

  function frame(nowMs) {
    requestAnimationFrame(frame);
    const dt = Math.min(MAX_FRAME_SECONDS, Math.max(0, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    const sticks = input.sample(dt);

    if (screen === 'flying') {
      gameTime += dt;
      accumulatorMs += dt * 1000;
      const steps = Math.floor(accumulatorMs);
      accumulatorMs -= steps;
      flight.advance(steps, sticks, onContact);
    } else if (screen === 'impact') {
      gameTime += dt;
    } else if (screen === 'calibrate') {
      calibrateScreen.update(input.rawAxes(), dt);
    }

    flight.telemetry(telemetry);
    const device = input.device;
    telemetry.source = input.source;
    telemetry.device = device ? device.name : '';
    telemetry.calibrated = device ? device.calibrated : true;

    if (screen === 'flying' || screen === 'impact') {
      mission.dispatch({ type: 'frame', time: gameTime, telemetry, vehicles: flight.vehiclePoses });
      syncMissionScreen();
    }

    /* accumulatorMs is the part of the next step already owed: 0..1. */
    poseFpvCamera(view.camera, flight.prev, flight.curr, screen === 'flying' ? accumulatorMs : 1, cameraTilt);
    vehicleMeshes.update(flight.vehiclePoses);
    osd.update(telemetry);
    videoLook.render(view.scene, view.camera, gameTime);
  }

  resize();
  startMission(seed);
  /* For the browser console and automated checks; nothing reads it. */
  window.game = { sim, flight, telemetry, get screen() { return screen; }, get mission() { return mission; }, get seed() { return seed; }, startMission };
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error(err);
  const pre = document.createElement('pre');
  pre.className = 'readout';
  pre.textContent = `Could not start: ${err.message}`;
  document.body.appendChild(pre);
});
