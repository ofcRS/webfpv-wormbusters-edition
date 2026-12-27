# The Hunt: design and build contract

Date: 2026-12-24. The owner asked for this rework and delegated the design.
It replaces the convoy mission of `2026-11-24-fpv-strike-design.md`; flight,
input, terrain generation and the physics module stay.

## Why

The first version hunts anonymous vehicles in a line. Current published FPV
footage (414th brigade, weekly episodes 73 and 74, December 2026) is
personal: one or two men in snow, alone in a field, behind a tree, curled up
in a hole, on a motorcycle. The pilot searches for minutes, and the last
second is face to face. The game must be that.

## Tone

Aggressive, amoral, nihilistic, very dark humour. The game is against the
war and says so by never saying so: it does not lecture. It is efficient,
bureaucratic and bored about killing, and then it shows who it was. Both
sides' machinery is the joke. The dead man is never the joke because of his
nationality; he is a specific idiot with a mortgage.

- Deadpan. Short sentences. No exclamation marks, no memes, no moralising.
- The soldiers are Russian, with real kit and real vehicle types. Every
  person is INVENTED: first name, patronymic initial, age, region. Never a
  surname, never a real person, never a real event, unit or number plate.
- No ethnic slurs. "Worm" is allowed in the unit's own voice (the project is
  called Wormbusters) and must feel worse each time it is used.
- Violence is shown at the fidelity of a bad analog feed: a body thrown, red
  in the snow, a man crawling. No torture. Limbs come off
  (2026-12-27 spec, section 3), but never in a close-up.
- A man can surrender. The game never prevents the player from killing him.
  It records it in the same flat voice as everything else.

## The loop

1. **Order.** Map, a rough circle, one line of intel.
2. **Search.** 600 to 1300 m of snow. Footprints, thermal camera, movement.
3. **They hear you.** They freeze, hide, run, shoot, or put their hands up.
4. **Strike.** Any hard contact or the trigger sets off the warhead. It kills
   by distance, so near is often enough and often not.
5. **Static**, one second.
6. **Spotter view**, about six seconds: a second drone looks straight down at
   what you did. Survivors crawl or run.
7. If anyone is left and there are birds left: next bird, same world, they
   are where they went. Three birds a hunt.
8. **Report.** One file per man.

## Hunt kinds

| kind | share | what |
|---|---|---|
| `field` | 25 | one or two men crossing open snow |
| `treeline` | 25 | one or two men moving along a shelter belt |
| `trench` | 15 | one or two men living in a trench or a crater |
| `moto` | 18 | two men on one motorcycle on a road |
| `van` | 10 | two men in a UAZ-452 |
| `armour` | 7 | T-72B3 or BTR-82A with two men riding on top |

Never more than two people. No convoys and no unrelated traffic.

# Build contract

All rules in `docs/interfaces.md` stay (physics frame Z-up outside
`src/render`; `frame.js` the only conversion; no `Math.random()` in world,
targets, mission; Three.js only in `src/render`; pure modules run under Bun;
each file one job and short; the header comment states the interface).
Where this page and `interfaces.md` differ, this page wins.

## `src/targets/hunt.js` (owner: LOGIC)

    placeHunt(terrain, seed) -> {
      kind,
      vehicles: [ vehicle ],     // 0 or 1; the old placeTargets entry shape
                                 // plus { crew: [personId, ...] }
      people:   [ {
        id,                      // 0 or 1, index in this array
        x, y, heading,           // start; heading radians ccw from +x
        path: [{x, y}],          // where he means to walk; may be empty
        trail: [{x, y}],         // where he came from, oldest first, 80 to
                                 // 250 m; [] if he came by vehicle
        vehicle, seat,           // slot and seat index, or null
        armed, nerve,            // bool, 0..1 (low surrenders, high shoots)
        cloak,                   // wears a thermal poncho
        kit,                     // 'white' | 'olive' | 'mixed'
      } ],
    }

`VEHICLE_TYPES` in `targets.js` gains real names and two types: `moto`
(2.1 x 0.8 x 1.5 m with riders, 14 m/s) and `van` (UAZ-452, 4.4 x 2.0 x 2.1 m,
13 m/s); `tank` is a T-72B3, `apc` a BTR-82A, `truck` a Ural-4320.

## `src/targets/people.js` (owner: LOGIC)

    createPeople(terrain, hunt, seed) -> {
      list: [ person ],
      step(seconds, drone),      // fixed tick; drone is null with no bird up,
                                 // else { x, y, z, vx, vy, vz, armed }
      blast(pos, { direct }) -> [{ id, before, after, distance, surrendered }],
                                 // direct: person id struck bodily, or null
      wreck(slot, verdict),      // his vehicle was hit
      capture(id) -> bool,       // true if he was surrendering
      takeEvents() -> [ event ], // since the last call
    }

    person = {
      id, x, y, z, heading, speed,
      pose,       // 'walk' 'run' 'crouch' 'prone' 'aim' 'handsup' 'crawl'
                  // 'dead' 'ride' 'sit' 'flail'
      phase,      // gait angle, radians, grows with distance covered
      poseTime,   // seconds in this pose
      health,     // 'ok' 'wounded' 'dead'
      heat,       // 0..1 on the thermal picture; cloak while prone about 0.15
      vehicle, seat, armed, kit, cloak,
      captured, surrendered,   // surrendered: hands were up at least once
      thrown,     // null, or { x, y } unit direction the blast threw him
      height, radius,          // collision size now, by pose
    }

    event = { type: 'spotted' | 'shot' | 'droneHit' | 'surrender' | 'died'
                    | 'dismount' | 'shout', id, line }  // line: optional words

Behaviour, all from the seeded rng and the drone's motion:
hears a drone inside about 130 m; reacts by nerve and cover: prone or behind
the nearest trunk if it is far or passing, run in a jinking line if it closes,
stop and aim if armed and nervy (fires inside 45 m, about 2 to 4 % a shot at
three shots a second, worse against a fast drone), freeze and stare, flail
with a rifle inside 5 m. Low nerve and a slow drone (under 5 m/s) within
30 m for three seconds: hands up. Riders dismount and scatter when the drone
comes within 40 m of the vehicle or it is wrecked. Wounded men crawl, slowly,
toward each other or cover, and may bleed out after 40 to 120 s. Never walks
through a house or trunk, keeps off the map edge. Must stay cheap: nearest
trees through a grid.

Warhead, in `src/mission/blast.js`: dead inside 2.5 m or on direct contact,
wounded inside 6 m (dead on a seeded roll that falls with distance), shaken
to 12 m. Prone, or in a trench while the blast is outside it, takes a third
off the radii.

## `src/sim/flight.js`, `src/sim/upload.js` (owner: LOGIC)

- `flight.load(terrain, vehicles, people)`: people are movers in the slots
  after the vehicles, written every 20 ms tick; the tick also runs
  `people.step`.
- `spawn(launch, { keepWorld })`: with `keepWorld` the vehicle clock and the
  people go on from where they are.
- `coast(ms)`: the world goes on with no drone (vehicle clock, people).
- `stopVehicle(slot)`: the vehicle stands where it is, as a mover box.
- Contact events gain `kind: 'person'` (`person`: id, always `crash`), and
  `kind: 'shot'` when a bullet downs the drone, and `kind: 'trigger'` from
  `flight.trigger()`, the player's own detonation in the air.

## `src/mission/mission.js` (owner: LOGIC)

    createMission({ seed, terrain, hunt, people }) -> {
      state,      // 'briefing' 'flying' 'impact' 'spotter' 'next' 'result'
      launch, targetArea,
      brief,      // { kind, count, distance, bearing, intel }
      birds: { total: 3, used, left },
      focus,      // { x, y, z } the last detonation, for the spotter camera
      lastStrike, // see strikes below, or null
      result, dispatch(event) -> state,
    }

Events: `launch` (briefing or next -> flying), `frame`, `contact`, `capture`
(`id`), `abandon` (from flying: the bird is lost, goes to next or result; from
next: straight to result). `impact` holds 1 s, `spotter` 6 s of frame time.
`next` waits for `launch`. The hunt ends when every person is dead or
captured, or the birds are gone. A wounded man still counts as alive.

    result = {
      outcome,    // 'cleared' 'partial' 'nothing' 'abandoned'
      kind, birdsUsed, flightTime, distance,
      people: [{ id, fate, surrendered, how, bird, file }],
                  // fate 'dead' 'wounded' 'captured' 'escaped'
                  // how 'direct' 'blast' 'vehicle' 'bled' null
      strikes: [{ bird, kind, impactSpeed, casualties, where, verdict, cause, nearest }],
      ledger: [[label, value]],   // deadpan accounting lines
      line,       // one closing sentence
    }

## `src/mission/dossier.js` (owner: WORDS)

    makeFile(seed, id) -> { name, age, region, before, reason, service,
                            pocket: [text], pocketImage, message, paid }
    closing(result, seed) -> { ledger, line }
    intelLine(kind, count, seed) -> string
    shout(situation, seed, n) -> { ru, en }   // situation: a person event type

Pure data and seeded choice. `pocketImage` is one of `phone`, `drawing`,
`icon`, `keys`, `tag`, `gift`: `assets/pockets/<name>.jpg`. Enough material
that ten hunts do not repeat a file.

## `src/render` (owners: BODIES and WINTER)

BODIES:

    peoplemesh.js   createPeopleMeshes(people.list) -> { group, update(list, time) }
    soldiermodel.js the jointed figure: helmet or hat, face, vest, rucksack,
                    rifle, boots; poses blended, not snapped; reads as a man
                    at 60 m and has a face at 3 m
    vehiclemodels.js  add moto (with room for riders) and van; T-72B3,
                    BTR-82A and Ural recognisable; a wrecked look
    effects.js      createEffects() -> { group, blast(pos, opts), blood(pos, dir),
                    shot(from, to), update(dt, camera) }  flash, smoke, dirt
                    and snow thrown up, scorch, tracer
    tracks.js       createTracks(terrain, hunt) -> { group, update(list, vehiclePoses) }
                    footprints and wheel tracks in the snow, the hunting clue:
                    visible from 40 m up, longer behind a walking man

WINTER: snow on the fields with stubble and earth showing through, bare trees
with trunks and branches in place of closed crowns (same capsule), snow on
roofs, white winter sky. `src/render/thermal.js`:

    createThermal(scene) -> { setOn(on), markHot(object3d, heatFn), on }

and `videoLook.setThermal(on)`: white-hot picture, people glow by `heat`,
warm engines, cold ground. Also `videoLook.setLink(quality)` 0..1: breakup
short of static. `src/render/spottercam.js`: `poseSpotter(camera, focus, t)`:
high, nearly straight down, slow drift, slight zoom. 4:3 is the default frame.

## `src/audio/audio.js` (owner: WORDS)

    createAudio() -> { unlock(), update(telemetry, people, screen), play(name, opts), setMuted(on) }

WebAudio, all synthesised, no files: motor whine from throttle and speed,
wind, video static, blast (muffled, then nothing), distant rifle shots, a
low drone for the report screen. Starts on the first key or click.

## UI (owner: WORDS)

`briefing.js`, `result.js`, new `nextbird.js`, `osdformat.js`, `osd.js`,
`styles.css`, `osd.css`. Display: craft name line `WORMBUSTERS`, `BLINK 10
READY` / `ARMED`, `BIRD 1/3`, link quality; warnings like `HE HEARS YOU`,
`TAKING FIRE`, `HANDS UP  [E] TAKE HIM  [F] DONT`. The telemetry object gains
`bird`, `birds`, `link` (0..1), `thermal`, `spotter`, `notice` ({ text, sub }
or null). The report shows one file per man with the pocket photograph.

## Keys (`src/main.js`, owner: INTEGRATION)

`F` trigger, `T` thermal, `E` accept surrender, `Enter` launch or next bird,
the rest as before.
