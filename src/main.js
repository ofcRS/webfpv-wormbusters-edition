/*
 * main.js: boot, the game loop and the screen state machine. It wires the
 * modules together and holds no game rules of its own:
 *
 *   world/terrain      generateTerrain(seed)       map data
 *   targets/hunt       placeHunt(terrain, seed)    who is out there
 *   targets/people     createPeople(...)           the men, alive
 *   mission/mission    createMission(...)          briefing..result
 *   sim/flight         createFlight(sim)           1 kHz physics, contacts
 *   render/*           meshes, effects, cameras, video look
 *   audio/audio        createAudio()               everything heard
 *   ui/*               display and paper
 *
 * TIME. Physics steps are exactly 1 ms, taken from an accumulator; the
 * frame time only decides HOW MANY steps run, never their size. The camera
 * is drawn between the two latest states. While the picture is static the
 * world stands still, so the spotter's view opens on the blast itself; from
 * then on, and while the next bird waits, the world goes on without one.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createSim } from './sim/sim.js';
import { createFlight, makeTelemetry } from './sim/flight.js';
import { linkQuality } from './sim/link.js';
import { buildDiff } from './config/rates.js';
import { CAMERA_TILT_DEG } from './config/flight.js';
import { createInput } from './input/input.js';
import { generateTerrain } from './world/terrain.js';
import { placeHunt } from './targets/hunt.js';
import { createPeople } from './targets/people.js';
import { createMission } from './mission/mission.js';
import { createView } from './render/scene.js';
import { poseFpvCamera } from './render/camera.js';
import { poseSpotter, createSpotterAim } from './render/spottercam.js';
import { buildTerrainMeshes } from './render/terrainmesh.js';
import { createHuntScene } from './render/huntscene.js';
import { createThermal } from './render/thermal.js';
import { createVideoLook } from './render/videolook.js';
import { createAudio } from './audio/audio.js';
import { createOsd } from './ui/osd.js';
import { createNotices } from './ui/notices.js';
import { createPauseMenu } from './ui/pause.js';
import { createSettings } from './ui/settings.js';
import { createCalibrateScreen } from './ui/calibrate.js';
import { createBriefing } from './ui/briefing.js';
import { createNextBird } from './ui/nextbird.js';
import { createResult } from './ui/result.js';

const WASM_URL = new URL('../vendor/webfpv/sim.wasm', import.meta.url);
const DIFF_URL = new URL('../vendor/webfpv/betaflight-default.diff', import.meta.url);

/* A frame longer than this is treated as this long: after a stall the game
 * slows down for a moment instead of running hundreds of steps at once. */
const MAX_FRAME_SECONDS = 0.1;
/* What a bare address opens: one armed man crossing a field. */
const FIRST_SEED = 3;
/* The second drone stands off with a better radio than the first had. */
const SPOTTER_LINK = 0.85;

/*
 * SCREENS. Exactly one is current.
 *   loading    fetching the module
 *   briefing, flying, impact, spotter, next, result
 *              the mission's own states, under the same names
 *   paused     over flying; Esc toggles
 *   calibrate  from the pause menu; returns to paused
 */
/* The world goes on in these. */
const LIVE = new Set(['flying', 'spotter', 'next']);
/* The mission is told of every frame in these. */
const TIMED = new Set(['flying', 'impact', 'spotter', 'next']);

async function fetchOk(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url.pathname}: HTTP ${res.status}`);
  return res;
}

async function boot() {
  const screensEl = document.getElementById('screens');
  const view = createView(document.getElementById('view'));
  const videoLook = createVideoLook(view.renderer);
  const thermal = createThermal(view.scene);
  const osd = createOsd(document.getElementById('osd'));
  const audio = createAudio();
  const notices = createNotices();
  const input = createInput();
  const spotterAim = createSpotterAim();

  const [wasm, tune] = await Promise.all([
    fetchOk(WASM_URL).then((r) => r.arrayBuffer()),
    fetchOk(DIFF_URL).then((r) => r.text()),
  ]);
  const sim = await createSim(wasm, buildDiff(tune));
  const flight = createFlight(sim);

  let screen = 'loading';
  let seed = Number(new URLSearchParams(location.search).get('seed')) || FIRST_SEED;
  /* A hunt kind forced from the console, kept for the retry; else null. */
  let forcedKind = null;
  let terrain = null;
  let hunt = null;
  let people = null;
  let mission = null;
  let huntScene = null;
  /* Unpaused game time, the part of it in which the world went on, both in
   * seconds, and the fraction of a step not yet run. */
  let gameTime = 0;
  let worldTime = 0;
  let spotterSince = 0;
  let accumulatorMs = 0;
  let lastFrameMs = performance.now();
  /* The pause menu's picture settings change these two (settings.subscribe below). */
  let cameraTilt = (CAMERA_TILT_DEG * Math.PI) / 180;
  const telemetry = Object.assign(makeTelemetry(), {
    source: 'keyboard', device: '', calibrated: true, cameraTilt, lastContact: null,
    bird: 1, birds: 1, link: 1, thermal: false, spotter: false, notice: null,
  });

  /* The player's settings (src/ui/settings.js): applied now and on every change. */
  const settings = createSettings();
  settings.subscribe((s) => {
    cameraTilt = (s.cameraTiltDeg * Math.PI) / 180;
    telemetry.cameraTilt = cameraTilt;
    videoLook.setEnabled(s.videoLook);
    videoLook.setLetterbox(s.letterbox);
    osd.setPicture(videoLook.picture);
    audio.setMuted(!s.sound);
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
  const nextBird = createNextBird(screensEl);
  const resultScreen = createResult(screensEl);
  const papers = [pauseMenu, calibrateScreen, briefing, nextBird, resultScreen];

  function deviceLine() {
    const d = input.device;
    if (!d) return 'No radio or gamepad seen. Flying on the keyboard.';
    return `${d.name}: ${d.calibrated ? 'calibrated' : 'not calibrated'}`;
  }

  /* The second drone has the picture, unless the last bird was given up:
   * then nobody is looking at anything. */
  const watching = () => screen === 'spotter' || (screen === 'next' && mission.lastStrike.kind !== 'left');

  /* The only place the screen changes. */
  function setScreen(next) {
    for (const paper of papers) paper.hide();
    screen = next;
    if (next === 'paused') pauseMenu.show({ device: deviceLine(), mode: flight.angleMode ? 'Angle' : 'Acro' });
    if (next === 'calibrate') calibrateScreen.show(deviceLine());
    if (next === 'briefing') briefing.show({ mission, terrain, seed, onLaunch: launch });
    if (next === 'next') nextBird.show({ mission, people, seed, onLaunch: launch, onAbandon: abandon });
    if (next === 'result') resultScreen.show({ result: mission.result, seed, onRetry: retry, onNewSeed: newSeed });
    if (next === 'spotter') {
      const wentOff = mission.lastStrike.kind !== 'shot';
      spotterSince = gameTime;
      spotterAim.begin(mission.focus, wentOff);
      if (wentOff) audio.play('spotterBlast');
    }
    telemetry.spotter = watching();
    videoLook.setStatic(next === 'impact' || (next === 'next' && !watching()) ? 1 : 0);
    osd.setVisible(next === 'flying' || next === 'paused' || watching());
    /* The throttle is cut only when a bird is parked. */
    if (next !== 'flying') input.release();
    /* Time spent in a menu must not arrive as one long frame. */
    lastFrameMs = performance.now();
  }

  /* Follow the mission when it moves on. */
  function syncMissionScreen() {
    if (mission.state !== screen) setScreen(mission.state);
  }

  function park(keepWorld) {
    flight.spawn(mission.launch, { keepWorld });
    telemetry.lastContact = null;
    accumulatorMs = 0;
    notices.clear();
    input.clear();
  }

  /* Build everything a seed determines and park the drone at its launch
   * point. Retry calls this with the same seed and gets the same hunt.
   * kind forces a hunt kind, for the console and the browser check. */
  function startMission(nextSeed, { kind = null } = {}) {
    seed = nextSeed;
    forcedKind = kind;
    terrain = generateTerrain(seed);
    hunt = placeHunt(terrain, seed, { kind });
    people = createPeople(terrain, hunt, seed);
    mission = createMission({ seed, terrain, hunt, people });
    huntScene = createHuntScene({ terrain, hunt, people, thermal });
    huntScene.setThermal(thermal.on);
    view.setWorld(buildTerrainMeshes(terrain), huntScene.groups);
    flight.load(terrain, hunt.vehicles, people);
    gameTime = 0;
    worldTime = 0;
    park(false);
    setScreen(mission.state);
  }

  function retry() {
    startMission(seed, { kind: forcedKind });
  }

  function newSeed() {
    startMission(1 + Math.floor(Math.random() * 0x7fffffff));
  }

  /* The next bird: the first from the order, the others from the slip of
   * paper between two, into the world as it is by then. */
  function launch() {
    if (screen !== 'briefing' && screen !== 'next') return;
    const again = screen === 'next';
    mission.dispatch({ type: 'launch' });
    if (again) park(true);
    syncMissionScreen();
  }

  /* From the air: this bird is lost. From between two: the hunt is over. */
  function abandon() {
    mission.dispatch({ type: 'abandon' });
    syncMissionScreen();
  }

  function toggleMode() {
    flight.setAngleMode(!flight.angleMode);
  }

  /* Everything that has to know about the white-hot picture. */
  function toggleThermal() {
    const on = !thermal.on;
    thermal.setOn(on);
    videoLook.setThermal(on);
    huntScene.setThermal(on);
    osd.setPicture(videoLook.picture);
    telemetry.thermal = on;
  }

  function takeHim() {
    const id = people.givingUp(telemetry.pos);
    if (id === null) return;
    mission.dispatch({ type: 'capture', id });
    notices.push({ type: 'captured' }, gameTime);
    audio.play('notice');
    syncMissionScreen();
  }

  /* From flight.advance. Returning true stops the physics mid-frame. */
  function onContact(event) {
    telemetry.lastContact = event;
    mission.dispatch(event);
    if (mission.state === 'flying') return false;
    huntScene.strike(event, mission.lastStrike);
    /* What was on the display was about a bird that is gone. */
    notices.clear();
    if (event.kind !== 'shot') audio.play('blast');
    return true;
  }

  /* What the men did since the last frame. */
  function hearPeople() {
    for (const event of people.takeEvents()) {
      notices.push(event, gameTime);
      if (event.type === 'shot') {
        huntScene.shot(event, telemetry.pos);
        audio.play('shot', event);
      } else if (event.type === 'droneHit' || event.type === 'surrender') {
        audio.play(event.type);
      } else if (event.type === 'spotted') {
        audio.play('notice');
      }
    }
  }

  const KEYS = {
    Escape: { flying: () => setScreen('paused'), paused: () => setScreen('flying'), calibrate: () => setScreen('paused') },
    Enter: { briefing: launch, next: launch },
    KeyR: { flying: abandon, paused: abandon, next: abandon, result: retry },
    KeyN: { result: newSeed },
    KeyM: { flying: toggleMode, paused: () => { toggleMode(); setScreen('paused'); } },
    KeyT: { flying: toggleThermal, spotter: toggleThermal, next: toggleThermal },
    KeyF: { flying: () => flight.trigger() },
    KeyE: { flying: takeHim },
    Space: { flying: () => (flight.armed ? flight.disarm() : flight.arm()) },
  };
  window.addEventListener('keydown', (ev) => {
    /* The browser lets sound start only from a key or a click. */
    audio.unlock();
    if (ev.repeat || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const action = KEYS[ev.code]?.[screen];
    if (!action) return;
    /* Or Enter would also press the button that has the focus. */
    ev.preventDefault();
    action();
  });
  window.addEventListener('pointerdown', () => audio.unlock());

  function resize() {
    const { width, height } = view.resize();
    videoLook.setSize(width, height);
  }
  window.addEventListener('resize', resize);
  /* A hidden tab gets no frames; do not fly blind when it comes back. */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === 'flying') setScreen('paused');
  });

  /* Whole milliseconds owed to the world; the rest stays in the accumulator. */
  function takeSteps(dt) {
    accumulatorMs += dt * 1000;
    const steps = Math.floor(accumulatorMs);
    accumulatorMs -= steps;
    return steps;
  }

  function readTelemetry() {
    const wasArmed = telemetry.armed;
    flight.telemetry(telemetry);
    if (telemetry.armed && !wasArmed) audio.play('arm');
    const { pos } = telemetry;
    telemetry.link = linkQuality({
      distance: Math.hypot(pos.x - mission.launch.x, pos.y - mission.launch.y),
      altitude: telemetry.altitude,
      outside: Math.max(Math.abs(pos.x), Math.abs(pos.y)) - terrain.size / 2,
    });
    const { device } = input;
    telemetry.source = input.source;
    telemetry.device = device ? device.name : '';
    telemetry.calibrated = device ? device.calibrated : true;
    telemetry.bird = Math.max(1, mission.birds.used);
    telemetry.birds = mission.birds.total;
  }

  function frame(nowMs) {
    requestAnimationFrame(frame);
    const dt = Math.min(MAX_FRAME_SECONDS, Math.max(0, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    const sticks = input.sample(screen === 'flying' ? dt : 0);

    const live = LIVE.has(screen);
    if (TIMED.has(screen)) gameTime += dt;
    if (live) worldTime += dt;
    if (screen === 'flying') flight.advance(takeSteps(dt), sticks, onContact);
    else if (live) flight.coast(takeSteps(dt));
    else if (screen === 'calibrate') calibrateScreen.update(input.rawAxes(), dt);

    readTelemetry();
    hearPeople();
    if (TIMED.has(screen)) {
      mission.dispatch({ type: 'frame', time: gameTime, telemetry });
      syncMissionScreen();
    }
    telemetry.notice = notices.current(gameTime, screen === 'flying' && people.givingUp(telemetry.pos) !== null);

    /* accumulatorMs is the part of the next step already owed: 0..1. */
    if (watching()) poseSpotter(view.camera, spotterAim.follow(people.list, dt, screen === 'next'), gameTime - spotterSince);
    else poseFpvCamera(view.camera, flight.prev, flight.curr, screen === 'flying' ? accumulatorMs : 1, cameraTilt);
    if (live) huntScene.update({ time: worldTime, dt, camera: view.camera, poses: flight.vehiclePoses });
    osd.update(telemetry);
    audio.update(telemetry, people, screen);
    videoLook.setLink(watching() ? SPOTTER_LINK : telemetry.link);
    videoLook.render(view.scene, view.camera, gameTime);
  }

  resize();
  startMission(seed);
  /* For the browser console and automated checks; nothing in the game reads it. */
  window.game = {
    sim, flight, telemetry, view, audio, thermal, startMission,
    get screen() { return screen; },
    get mission() { return mission; },
    get seed() { return seed; },
    get terrain() { return terrain; },
    get hunt() { return hunt; },
    get people() { return people; },
  };
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error(err);
  const pre = document.createElement('pre');
  pre.className = 'readout';
  pre.textContent = `Could not start: ${err.message}`;
  document.body.appendChild(pre);
});
