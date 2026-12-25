/*
 * main.js: boot, the game loop and the screen state machine. It wires the
 * modules together and holds no game rules of its own:
 *
 *   mission/ladder     LEVELS, createProgress()    which sortie, how hard
 *   world/terrain      generateTerrain(seed)       map data
 *   targets/hunt       placeHunt(terrain, seed)    who is out there
 *   targets/people     createPeople(...)           the men, alive
 *   mission/mission    createMission(...)          briefing..result
 *   mission/guide      createGuide(...)            how much is given away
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
 * PACE. In quick pace a bird starts in the air: the one for the sortie hangs
 * there behind the start screen already, and the next follows the spotter's
 * view by itself. In real pace every bird is parked at the launch point and
 * a slip of paper comes between two. The mission knows which; here the one
 * rule is that whenever it says 'flying' with a bird this file has not put
 * out yet, that bird is put where mission.launch says. In the first two
 * sorties (level.waits) it then hangs there, and the world with it, until the
 * player touches a control: reading costs nothing.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createSim } from './sim/sim.js';
import { createFlight, makeTelemetry } from './sim/flight.js';
import { linkQuality } from './sim/link.js';
import { levelTilt } from './sim/attitude.js';
import { buildDiff } from './config/rates.js';
import { CAMERA_TILT_DEG } from './config/flight.js';
import { createInput } from './input/input.js';
import { FLIGHT_KEYS } from './input/keyboard.js';
import { generateTerrain } from './world/terrain.js';
import { placeHunt } from './targets/hunt.js';
import { createPeople } from './targets/people.js';
import { createMission } from './mission/mission.js';
import { LEVELS, levelById, openLevel, createProgress } from './mission/ladder.js';
import { createGuide, listTargets } from './mission/guide.js';
import { createView } from './render/scene.js';
import { poseFpvCamera } from './render/camera.js';
import { poseSpotter, createSpotterAim } from './render/spottercam.js';
import { buildTerrainMeshes } from './render/terrainmesh.js';
import { createHuntScene } from './render/huntscene.js';
import { loadModels } from './render/models.js';
import { createProjector } from './render/project.js';
import { createThermal } from './render/thermal.js';
import { createVideoLook } from './render/videolook.js';
import { createAudio } from './audio/audio.js';
import { createOsd } from './ui/osd.js';
import { createNotices } from './ui/notices.js';
import { createPauseMenu } from './ui/pause.js';
import { createSettings, nextOf, FLIGHTS } from './ui/settings.js';
import { createGuideLayer } from './ui/guide.js';
import { createCoach, approachOf } from './ui/coach.js';
import { shoutLowAt } from './ui/osdformat.js';
import { createCalibrateScreen } from './ui/calibrate.js';
import { createStart } from './ui/start.js';
import { createNextBird } from './ui/nextbird.js';
import { createResult } from './ui/result.js';

const WASM_URL = new URL('../vendor/webfpv/sim.wasm', import.meta.url);
const DIFF_URL = new URL('../vendor/webfpv/betaflight-default.diff', import.meta.url);

/* A frame longer than this is treated as this long: after a stall the game
 * slows down for a moment instead of running hundreds of steps at once. */
const MAX_FRAME_SECONDS = 0.1;
/* The second drone stands off with a better radio than the first had. */
const SPOTTER_LINK = 0.85;
/* A key already on its way down when the bird went off does not mean "get on
 * with it": the spotter's view cannot be skipped sooner than this, seconds. */
const SKIP_AFTER = 0.35;
/* Nor does a second Enter mean "and on": the report cannot be left by a key
 * sooner than this after it opens, nor the order that follows it. Seconds. */
const REPORT_AFTER = 0.6;
const ORDER_AFTER = 0.4;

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
/* Any of these ends the spotter's view in quick pace. */
const SKIP_KEYS = new Set([...FLIGHT_KEYS, 'Enter', 'Space']);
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
  const osdEl = document.getElementById('osd');
  const osd = createOsd(osdEl);
  const guideLayer = createGuideLayer(osdEl);
  const coach = createCoach(osdEl);
  const project = createProjector(view.camera, guideLayer.toWindow);
  const audio = createAudio();
  const notices = createNotices();
  const input = createInput();
  const spotterAim = createSpotterAim();
  const progress = createProgress();

  const [wasm, tune] = await Promise.all([
    fetchOk(WASM_URL).then((r) => r.arrayBuffer()),
    fetchOk(DIFF_URL).then((r) => r.text()),
    /* Before the first hunt is built. One that is missing is drawn from code. */
    loadModels(),
  ]);
  const sim = await createSim(wasm, buildDiff(tune));
  const flight = createFlight(sim);

  let screen = 'loading';
  /* The sortie in hand: one of LEVELS, or an openLevel. */
  let level = null;
  let seed = 0;
  /* A hunt kind forced from the console, kept for the retry; else null. */
  let forcedKind = null;
  /* The pace this sortie was built for; the setting may have moved on. */
  let pace = 'quick';
  /* The number of the bird that has been put out, whether it flies yet or not. */
  let birdOut = 0;
  let guide = null;
  /* What the guide says this frame, and the locked or bracketed target's id. */
  let cue = null;
  /* What the report has to say about the way on; null until there is one. */
  let onward = null;
  let terrain = null;
  let hunt = null;
  let people = null;
  let mission = null;
  let huntScene = null;
  /* Unpaused game time, the part of it in which the world went on, both in
   * seconds, and the fraction of a step not yet run. */
  let gameTime = 0;
  let worldTime = 0;
  /* What the picture's noise and the words on it run on: they go on while a
   * bird waits for its first key and the world with it. */
  let pictureTime = 0;
  let spotterSince = 0;
  /* When the screen last changed, page time, and what it was before. */
  let openedAt = 0;
  let cameFrom = 'loading';
  /* This bird hangs there until a control is touched; and whether one has
   * been, after which its flight mode is settled. */
  let waiting = false;
  let settled = false;
  /* Level id -> how often its report has been read, before this page too. */
  const read = {};
  let accumulatorMs = 0;
  let lastFrameMs = performance.now();
  /* The pause menu's picture settings change these two (settings.subscribe below). */
  let cameraTilt = (CAMERA_TILT_DEG * Math.PI) / 180;
  const telemetry = Object.assign(makeTelemetry(), {
    source: 'keyboard', device: '', calibrated: true, cameraTilt, lastContact: null,
    bird: 1, birds: 1, link: 1, thermal: false, spotter: false, notice: null, shoutLow: false,
  });

  /* The player's settings (src/ui/settings.js): applied now and on every change. */
  const settings = createSettings();
  settings.subscribe((s) => {
    cameraTilt = (s.cameraTiltDeg * Math.PI) / 180;
    videoLook.setEnabled(s.videoLook);
    videoLook.setLetterbox(s.letterbox);
    shapePicture();
    audio.setMuted(!s.sound);
    flight.setAngleMode(s.flight === 'angle');
    input.setGentle(s.flight === 'angle');
    guide?.setSetting(s.help);
    /* The order on the table is for the other pace now: draw it up again. */
    if (screen === 'briefing' && s.pace !== pace) startSortie(level, { kind: forcedKind });
  });

  /* Whatever is drawn over the picture has to know its shape. */
  function shapePicture() {
    for (const layer of [osd, guideLayer, coach]) layer.setPicture(videoLook.picture);
  }

  const pauseMenu = createPauseMenu(screensEl, {
    onResume: () => setScreen('flying'),
    onCalibrate: () => setScreen('calibrate'),
    onReset: abandon,
    onOrders: () => startSortie(level, { kind: forcedKind }),
  }, settings);
  const calibrateScreen = createCalibrateScreen(screensEl, {
    onDone: (mapping) => { input.setMapping(mapping); setScreen('paused'); },
    onCancel: () => setScreen('paused'),
  });
  const start = createStart(screensEl, settings);
  const nextBird = createNextBird(screensEl);
  const resultScreen = createResult(screensEl);
  const papers = [pauseMenu, calibrateScreen, start, nextBird, resultScreen];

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
    cameFrom = screen;
    openedAt = performance.now();
    screen = next;
    if (next === 'paused') pauseMenu.show({ device: deviceLine(), pace });
    if (next === 'calibrate') calibrateScreen.show(deviceLine());
    if (next === 'briefing') start.show({ mission, terrain, seed, level, levels: LEVELS, progress, onLaunch: launch, onPick: pick });
    if (next === 'next') nextBird.show({ mission, people, seed, onLaunch: launch, onAbandon: abandon });
    if (next === 'result') showResult();
    if (next === 'spotter') {
      const wentOff = mission.lastStrike.kind !== 'shot';
      const { target } = mission;
      spotterSince = gameTime;
      spotterAim.begin(mission.focus, wentOff, target?.destroyed ? target : null);
      if (target?.destroyed) notices.push({ type: 'stopped' }, pictureTime);
      if (wentOff) audio.play('spotterBlast');
    }
    telemetry.spotter = watching();
    videoLook.setStatic(next === 'impact' || (next === 'next' && !watching()) ? 1 : 0);
    osd.setVisible(next === 'flying' || next === 'paused' || watching());
    if (next !== 'flying') {
      guideLayer.hide();
      coach.hide();
    }
    /* The throttle is cut only when a bird is parked. */
    if (next !== 'flying') input.release();
    /* Time spent in a menu must not arrive as one long frame. */
    lastFrameMs = performance.now();
  }

  /* Follow the mission when it moves on. */
  function syncMissionScreen() {
    if (mission.state === 'flying' && mission.birds.used > birdOut) putOut(mission.birds.used);
    if (mission.state !== screen) setScreen(mission.state);
  }

  /* Bird number `bird` at mission.launch: parked there, or in the air over
   * it. After the first, into the world as it is by then. */
  function putOut(bird) {
    const { air = null } = mission.launch;
    birdOut = bird;
    flight.spawn(mission.launch, { keepWorld: bird > 1, air });
    telemetry.lastContact = null;
    accumulatorMs = 0;
    notices.clear();
    if (bird > 1 && mission.lastStrike?.kind === 'strayed') notices.push({ type: 'strayed' }, pictureTime);
    input.clear({ air: air !== null });
    coach.newBird();
    waiting = air !== null && level.waits;
    settled = false;
  }

  /* Build everything the sortie determines and put its first bird out. The
   * same level gives the same men in the same places. kind forces a hunt
   * kind, for the console and the browser check. */
  function startSortie(nextLevel, { kind = null } = {}) {
    ({ pace } = settings.values);
    /* The thermal picture was for the last one, unless this is the same one
     * or it is dark again. */
    const same = level !== null && nextLevel.id === level.id && nextLevel.seed === level.seed;
    if (thermal.on && !same && nextLevel.light !== 'evening') toggleThermal();
    /* The open hunt is a different one at each pace; its heat stays. */
    level = nextLevel.id === 'open' ? { ...openLevel(nextLevel.heat, nextLevel.seed, { pace }), heat: nextLevel.heat } : nextLevel;
    ({ seed } = level);
    forcedKind = kind;
    onward = null;
    cue = null;
    terrain = generateTerrain(seed);
    hunt = placeHunt(terrain, seed, { kind, level });
    people = createPeople(terrain, hunt, seed, { tuning: level.men });
    mission = createMission({ seed, terrain, hunt, people, pace, level });
    guide = createGuide({
      /* There is no lock to be had: no flight mode here flies at him by itself. */
      level: { ...level, lock: 0 },
      setting: settings.values.help, failures: progress.failures(level.id), terrain, area: mission.targetArea,
    });
    huntScene = createHuntScene({ terrain, hunt, people, thermal, target: mission.target });
    huntScene.setThermal(thermal.on);
    view.setWorld(buildTerrainMeshes(terrain), huntScene.groups);
    flight.load(terrain, hunt.vehicles, people, { target: hunt.target ?? null });
    gameTime = 0;
    worldTime = 0;
    putOut(1);
    /* The start screen may lie beside the live picture, so everybody has to
     * be standing in it. */
    huntScene.update({ time: 0, dt: 0, camera: view.camera, poses: flight.vehiclePoses });
    setScreen(mission.state);
  }

  const openHunt = (nextSeed = 1 + Math.floor(Math.random() * 0x7fffffff), heat = progress.heat) => ({ id: 'open', seed: nextSeed, heat });
  const sortieOf = (id) => levelById(id) ?? openHunt();

  /* From the strip on the start screen. */
  function pick(id) {
    progress.select(id);
    startSortie(sortieOf(id));
  }

  /* The report: write it down once, and find out what comes after. */
  function showResult() {
    if (!onward) {
      const { result } = mission;
      const cleared = result.outcome === 'cleared';
      const open = level.id === 'open';
      const before = progress.heat;
      const again = read[level.id] ?? (progress.done(level.id) ? 1 : 0);
      read[level.id] = again + 1;
      progress.record(level.id, { cleared, birds: result.birdsUsed, seconds: result.flightTime });
      /* An open hunt from the address bar does not end anybody's ladder. */
      const next = open ? 'open' : progress.next();
      onward = { next: levelById(next) ?? { id: 'open' }, heat: open ? { before, after: progress.heat } : null, again };
      if (cleared) audio.play('cleared');
    }
    resultScreen.show({
      result: mission.result, seed, level, next: onward.next, heat: onward.heat, offerSkip: progress.offersSkip(level.id),
      done: progress.done(level.id), again: onward.again,
      onNext: () => startSortie(sortieOf(onward.next.id)),
      onRetry: retry,
      onSkip: () => startSortie(sortieOf(progress.skip(level.id))),
    });
  }

  /* The same men in the same places. In quick pace nobody needs to read the
   * order twice. */
  function retry() {
    if (level.id !== 'open') progress.select(level.id);
    startSortie(level, { kind: forcedKind });
    if (pace === 'quick') launch();
  }

  /* The next bird: the first from the order, the others from the slip of
   * paper between two. */
  function launch() {
    if (screen !== 'briefing' && screen !== 'next') return;
    mission.dispatch({ type: 'launch' });
    syncMissionScreen();
  }

  /* Enough of the spotter's view. */
  function skip() {
    if (screen !== 'spotter' || pace !== 'quick' || gameTime - spotterSince < SKIP_AFTER) return;
    mission.dispatch({ type: 'skip' });
    syncMissionScreen();
  }

  /* From the air: this bird is lost. From between two: the hunt is over. */
  function abandon() {
    mission.dispatch({ type: 'abandon' });
    syncMissionScreen();
  }

  /* The subscriber above tells the flight and the keys. */
  function toggleMode() {
    settings.set({ flight: nextOf(FLIGHTS, settings.values.flight) });
  }

  /* A bird that starts in the air has no switch: off, it only falls. */
  function toggleArmed() {
    if (mission.launch.air) return;
    if (flight.armed) flight.disarm();
    else flight.arm();
  }

  /* Everything that has to know about the white-hot picture. */
  function toggleThermal() {
    const on = !thermal.on;
    thermal.setOn(on);
    videoLook.setThermal(on);
    huntScene?.setThermal(on);
    shapePicture();
    telemetry.thermal = on;
  }

  function takeHim() {
    const id = people.givingUp(telemetry.pos);
    if (id === null) return;
    mission.dispatch({ type: 'capture', id });
    notices.push({ type: 'captured' }, pictureTime);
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
      notices.push(event, pictureTime);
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
    KeyR: { flying: abandon, paused: abandon, next: abandon },
    KeyM: { flying: toggleMode, paused: toggleMode },
    KeyT: { flying: toggleThermal, spotter: toggleThermal, next: toggleThermal },
    KeyF: { flying: () => { waiting = false; flight.trigger(); } },
    KeyE: { flying: takeHim },
    Space: { flying: toggleArmed },
  };
  window.addEventListener('keydown', (ev) => {
    /* The browser lets sound start only from a key or a click. */
    audio.unlock();
    /* An Enter held down, or too soon after the last one, is still that one;
     * the button that has the focus must not take it for another. */
    const sinceOpened = (performance.now() - openedAt) / 1000;
    const tooSoon = sinceOpened < (screen === 'result' ? REPORT_AFTER : screen === 'briefing' && cameFrom === 'result' ? ORDER_AFTER : 0);
    if (ev.code === 'Enter' && screen !== 'paused' && screen !== 'calibrate' && (ev.repeat || tooSoon)) {
      ev.preventDefault();
      return;
    }
    if (ev.repeat || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    /* The keys on the report are printed on its buttons. */
    if (screen === 'result') {
      if (!tooSoon && resultScreen.press(ev.code)) ev.preventDefault();
      return;
    }
    const action = KEYS[ev.code]?.[screen] ?? (screen === 'spotter' && SKIP_KEYS.has(ev.code) ? skip : null);
    if (!action) return;
    /* Or Enter would also press the button that has the focus. */
    ev.preventDefault();
    action();
  });
  window.addEventListener('pointerdown', () => {
    audio.unlock();
    skip();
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
    telemetry.cameraTilt = flight.angleMode && mission.launch.air ? levelTilt(cameraTilt, telemetry.speed) : cameraTilt;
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

  /* A radio that knows its sticks means acro, until the player chooses: a
   * radio that is flown, not one that only lies there. Whoever touches the
   * controls first settles it, and nothing changes under a bird in the air. */
  function settleControls() {
    if (settled) return;
    settings.radio(input.source === 'gamepad' && input.device?.calibrated === true);
    if (screen === 'flying' && input.touched) {
      settled = true;
      waiting = false;
    }
  }

  /* The help over the picture: arrow, brackets, circle, one line or one
   * prompt. The camera has to be posed for this frame already. */
  function showHelp(dt, sticks) {
    const targets = listTargets({ hunt, people, mission, poses: flight.vehiclePoses });
    cue = guide.update({ time: gameTime, telemetry, targets, trail: hunt.people[0]?.trail ?? null, dt: waiting ? 0 : dt });
    const { pos } = telemetry;
    const handsUp = people.givingUp(pos) !== null;
    const metresTo = (t) => Math.hypot(t.x - pos.x, t.y - pos.y, t.z - pos.z);
    const nearest = targets.reduce((best, t) => (!best || metresTo(t) < metresTo(best) ? t : best), null);
    const distance = nearest ? metresTo(nearest) : Infinity;
    view.camera.updateMatrixWorld();
    if (nearest) {
      const spot = project(cue.bracket ?? nearest);
      const { rect } = guideLayer;
      telemetry.shoutLow = shoutLowAt(spot.visible && rect ? (spot.y - rect.y) / rect.height : null, telemetry.shoutLow);
    }
    /* The ticks give away as much as an arrow does. */
    audio.near(guide.help !== 'none' && Number.isFinite(distance) ? distance : null);
    if (settings.values.help === 'off') {
      guideLayer.hide();
      coach.hide();
      return;
    }
    coach.update({
      mode: telemetry.mode, source: telemetry.source, sticks, level: level.id, distance,
      handsUp, dark: level.light === 'evening', thermal: thermal.on, busy: telemetry.notice !== null,
      lost: mission.birds.used - 1, waiting, bearing: cue.arrow?.bearing ?? null, approach: approachOf(telemetry, nearest),
      astray: mission.astray, last: mission.birds.left <= 0,
    }, dt);
    guideLayer.update(cue, { project, ground: terrain.heightAt, pos, heading: telemetry.heading, quiet: coach.showing !== null || telemetry.notice !== null });
  }

  function frame(nowMs) {
    requestAnimationFrame(frame);
    const dt = Math.min(MAX_FRAME_SECONDS, Math.max(0, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    /* A bird that waits for the first key takes that key at once. */
    const sticks = input.sample(screen === 'flying' ? dt : 0);
    settleControls();

    const live = LIVE.has(screen) && !(waiting && screen === 'flying');
    const timed = TIMED.has(screen) && !(waiting && screen === 'flying');
    if (screen !== 'paused' && screen !== 'calibrate') pictureTime += dt;
    if (timed) gameTime += dt;
    if (live) worldTime += dt;
    if (screen === 'flying' && live) flight.advance(takeSteps(dt), sticks, onContact);
    else if (live) flight.coast(takeSteps(dt));
    else if (screen === 'calibrate') calibrateScreen.update(input.rawAxes(), dt);

    readTelemetry();
    /* Before the first step the display knows the throttle all the same. */
    if (screen === 'flying' && !live) telemetry.throttle = sticks.throttle;
    hearPeople();
    if (timed) {
      mission.dispatch({ type: 'frame', time: gameTime, telemetry });
      syncMissionScreen();
    }
    telemetry.notice = notices.current(pictureTime, screen === 'flying' && people.givingUp(telemetry.pos) !== null);
    /* The key that sets it off goes before whatever he is shouting. */
    if (telemetry.notice && coach.showing === 'trigger') telemetry.notice = { ...telemetry.notice, sub: null };

    /* accumulatorMs is the part of the next step already owed: 0..1. */
    if (watching()) poseSpotter(view.camera, spotterAim.follow(people.list, dt, screen === 'next'), gameTime - spotterSince);
    else poseFpvCamera(view.camera, flight.prev, flight.curr, screen === 'flying' ? accumulatorMs : 1, telemetry.cameraTilt);
    if (live) huntScene.update({ time: worldTime, dt, camera: view.camera, poses: flight.vehiclePoses });
    osd.update(telemetry);
    audio.update(telemetry, people, screen);
    if (screen === 'flying') showHelp(dt, sticks);
    videoLook.setLink(watching() ? SPOTTER_LINK : telemetry.link);
    videoLook.render(view.scene, view.camera, pictureTime);
  }

  resize();
  const asked = Number(new URLSearchParams(location.search).get('seed'));
  startSortie(asked ? openHunt(asked) : sortieOf(progress.current));
  /* For the browser console and automated checks; nothing in the game reads it. */
  window.game = {
    sim, flight, telemetry, view, audio, thermal, settings, progress,
    /* An open hunt on this map, with a hunt kind of one's own; or a sortie. */
    startMission: (nextSeed, options) => startSortie(openHunt(nextSeed), options),
    startLevel: pick,
    get level() { return level; },
    get cue() { return cue; },
    get waiting() { return waiting; },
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
