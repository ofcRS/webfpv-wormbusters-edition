# Module interfaces

The map of the modules and the rules between them. Every file repeats its
own interface in its header comment, in more detail; where the two disagree,
the header is right and this page is a bug. The game design is in
`docs/superpowers/specs/2026-12-24-hunt-design.md`, for the ladder, help and
pace `2026-12-25-gentle-start-design.md`, and for switches, night vision, the
replay and the languages `2026-12-26-controls-night-languages-replay-design.md`;
`docs/design-notes.md` says why and what of it is not built.

## Rules

- **Physics frame everywhere except inside `src/render`**: right-handed, Z
  up, metres, seconds, radians. +x is north (the drone's forward at yaw 0),
  +y is west (left). The map is the square `[-size/2, +size/2]` in x and y,
  centred on the origin. The render modules take and give positions in the
  physics frame too, unless their header says otherwise (`particles.js`).
- **`src/render/frame.js` is the only conversion to Three.js.** Use
  `simPosToThree`, `simDirToThree`, `simSizeToThree`, `simQuatToThree`,
  `simHeadingToThree`. Never write `-y, z, -x` anywhere else.
- **Three.js is imported only under `src/render`.** Only the core `three`
  module is vendored (r170, `vendor/three/three.module.min.js`); there is no
  `examples/jsm`.
- `src/world`, `src/targets`, `src/mission`, `src/sim`, `src/util`,
  `src/config`, `src/audio/sound.js` and the pure parts of `src/input` and
  `src/ui` run under `bun test` with no browser. No `Math.random()` in
  world, targets or mission: use `createRng(seed, label)` from
  `src/util/rng.js`.
- `main.js` wires modules, owns the screen and the clock, and holds no game
  rules.
- **Every word on the screen goes through `say()`** (`src/i18n/index.js`), as a
  whole English sentence in single quotes. `tests/i18n.test.js` holds the rest.
- **Every person is invented.** No real names, faces, units or insignia, in
  words, models or images. The one exception is the flag beside the Russian
  language (`src/ui/flags.js`), which the owner chose.

## The data flow

    once: loadModels(FIRST_MODELS)                 the Blender models; the vehicles follow by themselves,
                                                   and a sortie that has one waits for them

    level = levelById(id), or openLevel(heat, seed, { pace })
    seed  = level.seed
      generateTerrain(seed)                        -> terrain
      placeHunt(terrain, seed, { kind, level })    -> hunt { kind, vehicles, people, target? }
      createPeople(terrain, hunt, seed, { tuning: level.men }) -> people, alive
      createMission({ seed, terrain, hunt, people, pace, level }) -> mission
      createGuide({ level, setting, failures, terrain, area }) -> guide
      createHuntScene({ terrain, hunt, people, thermal, target: mission.target }) -> what moves
      buildTerrainMeshes(terrain)                  -> what does not
      flight.load(terrain, hunt.vehicles, people, { target: hunt.target })  the solid world
      flight.spawn(mission.launch, { air: mission.launch.air })  the first bird

    every frame, in main.js
      input.sample(dt) -> sticks; switches.sample(screen, bird) -> what was flipped
      flight.advance(steps, sticks, onContact)     while flying
      huntScene.record(flight)                     after it, for the replay
      huntScene.play(dt)                           while the replay runs, and then the world stands still
      flight.coast(steps)                          in 'spotter' and 'next' otherwise
      people.takeEvents()                          -> notices, shots, sound
      mission.dispatch({ type: 'frame', time, telemetry })
      the screen follows mission.state
      camera: poseFpvCamera with telemetry.cameraTilt, or spotterAim.pose for the second drone
      huntScene.update, osd.update, audio.update
      guide.update -> cue; coach.update, guideLayer.update(cue)   while flying
      videoLook.render

`startSortie(level, { kind, go })` runs the top block; `go` flies at once. With
the seed in hand (a retry, another pace) it is done when the call returns.
Another map is built by `buildSortie`, some 12 ms of work at the end of every
frame, so that a click never stops the page: the order shows after a frame or
two, and until `adopt` puts the new sortie in place everything still belongs to
the last one. `window.game.building` is true meanwhile, FLY pressed early waits
for it, and another choice drops it. Do not add slow work to one step of it:
yield between the parts.

A retry calls it with the
same level, which gives the same men in the same places. The next bird calls
only `flight.spawn(mission.launch, { keepWorld: true, air })` and
`huntScene.newBird()`: the men and the
vehicle go on from where they are. `main.js` does that whenever the mission
says `flying` with a bird that has not been put out yet, so quick pace, where
the mission goes on by itself, and real pace are the same rule.

With `level.waits` (the first two sorties) such a bird hangs where it is, and
no time passes for the men, the guide or the mission, until `input.touched` or
F. The picture's noise and the notices run on a clock of their own meanwhile.

`flight` steps the men itself, every 20 ms of world time, so they are solid
where they are drawn. Nobody else calls `people.step`.

## Screens and keys: `src/main.js`

Screens are the mission's states (`briefing`, `flying`, `impact`, `spotter`,
`next`, `result`) plus `loading`, `paused`, `calibrate` and `switches`, which
goes back to the pause menu or the order, wherever it was opened. A radio that was
flying and is gone pauses the flight, and the sheet says why. The world goes
on in `flying`, `spotter` and `next`; it stands still during `impact` and while
the spotter's view shows the hit from a moment before.

| Key | Where | Does |
|---|---|---|
| Enter | briefing, next | launch |
| Enter, R, N | result | whatever is printed on the button: next, retry, skip (`resultScreen.press`), but not in the report's first 0.6 s. Enter also waits 0.4 s on the order that follows a report |
| flight keys, Enter, Space, a click | spotter | on to the next bird, quick pace only |
| F | flying | sets the warhead off |
| E | flying | accepts the surrender of the nearest man with his hands up |
| T, N | flying, spotter, next | thermal picture, night vision; each back to day |
| M | flying, paused | the next flight mode, through `settings` |
| Space | flying | arm, disarm; nothing for a bird that started in the air |
| R | flying, paused | gives this bird up |
| R | next | ends the hunt |
| Esc | flying, paused, calibrate, switches | pause and back |

The radio's switches do the same things through the same functions (`SWITCHED`
in `main.js`, `src/input/switches.js` below).

The flight keys are in `src/input/keyboard.js`. They count only while
`flying`, but one held down through a pause or a lost bird goes on counting
afterwards; the keyboard throttle keeps its place through a pause, is cut when a
bird is parked and set to hover when one starts in the air. In the browser
console `window.game` has `sim`, `flight`, `telemetry`, `view`, `audio`,
`thermal`, `settings`, `progress`, `switches`, `level`, `cue`, `waiting`,
`building` (another sortie is on its way), `picture`, `replaying`, `mission`,
`terrain`, `hunt`, `people`, `screen`, `seed`, `startLevel(id)` and
`startMission(seed, { kind })`, which is an open hunt.
`scripts/browser-check.js` uses it.

## The ladder: `src/mission/ladder.js`

    LEVELS, levelById(id), openLevel(heat, seed, { pace }), helpedLevel(level, failures)
    level = { id, title, order, adds, seed, kind, target, who, launch: { min, max, glide? },
              waits, area, birds, help, pointAt, lock, men, light }
    createProgress(storage) -> { current, heat, done, best, record, failures, offersSkip,
                                 next, select, skip, reset }

Ten sorties with fixed seeds, then the open hunt, whose `heat` (0 to 5) rises
with every one cleared and falls by two after a failure. `men` is a
`MEN_TUNING` (`src/targets/tuning.js`): how far they hear, how long they stare,
how well they shoot, how fast they run, how far the warhead reaches, and how
near, how slow and for how long a drone has to be before a meek one gives up
(`meek`). An
open hunt at real pace has `men: null` and is the hunt with nothing turned.
`birds` may be Infinity. `launch.glide`: every bird starts at just the height
from which the up arrow alone comes down on the target (`plan.js`). An open hunt from `?seed=` does not touch `current`.
`lock` is for a flight mode that does not exist yet; main.js hands the guide 0.
`light` is null, 'evening' or, from heat 1 on in about one open hunt of three,
'night'; the seed decides, and the ten sorties never have it.

## Help: `src/mission/guide.js`, `src/ui/guide.js`, `src/ui/coach.js`

    guide.update({ time, telemetry, targets, trail, dt }) -> cue
    guide.setSetting('auto' | 'always' | 'off'), guide.help
    listTargets({ hunt, people, mission, poses }) -> targets
    cue = { arrow: { bearing, distance, x, y, z }, bracket: { id, locked, x, y, z, height, width },
            area: { x, y, radius }, line }        // each may be null; bearing + to the left

One guide lasts one sortie, through all its birds. It decides how much is
given away; `createGuideLayer(osd).update(cue, view)` draws it, with
`createProjector(camera, guideLayer.toWindow)` (`src/render/project.js`) to
say where a point of the world is in the window, lens and 4:3 frame included.
`src/targets/sight.js` answers what can be seen from where.

`createCoach(osd).update(now, dt)` shows one key prompt at a time and remembers
what has been done. One voice at a time: `busy`, a notice being up, holds the
lessons back, except the key that sets the warhead off, and `view.quiet` keeps
the operator's line away while a prompt or a notice is up. `now` also carries
`waiting`, `lost` (birds so far), `bearing` of the arrow, `astray`, `last` and
`approach`, which is `approachOf(telemetry, target)`: when and by how much the
bird will pass him if nobody touches anything, and `above` (metres over the
ground) and `climb`: a radio pilot who hangs above 40 m is told once where down is. Height is taught only when it
is the height that is wrong, turning only when he is not ahead. With the radio
flying and `switches` in `now`, a prompt names the switch instead of the key;
`used(action)` says that one was used. `dark` offers the thermal picture, `blind`
(night, and the day camera on) night vision. Both layers and the
display need `setPicture(videoLook.picture)` whenever it changes.

## Terrain: `src/world/terrain.js`

    generateTerrain(seed) -> {
      seed,
      size,                              // metres; 4000
      heightAt(x, y),                    // metres
      roads:    [{ points: [{x, y, z}], width, closed, kind, length }],
      trees:    [{ x, y, z, height, radius, kind, tone }],
      houses:   [{ x, y, z, sx, sy, height, wall, roof, ridge, damaged, shed, tone }],
      trenches: [{ points: [{x, y}], width, depth }],
      craters:  [{ x, y, radius, depth }],
      fields:   [{ polygon: [{x, y}], kind, dir, tone }],
      // added by the terrain stage:
      treeLines:   [{ points: [{x, y}], width }],
      villages:    [{ x, y, radius, road, yards: [[{x, y}]] }],
      launchSites: [{ x, y, z, yaw, clearance, edge }],
      detail:      { cell, n, level },
    }

`terrain.js` is a short composer; each stage is a module beside it in
`src/world` (layout, heights, roads, fields, villages, treelines, trenches,
craters, carve, launch).

- `heightAt` is **part of the physics**: the ground plane is aimed at it
  about 1200 times a second in fast flight, and the altitude readout calls it
  every frame. Defined for any x, y; continuous; fast; no allocation.
  Roads are levelled into it (level across the road, eased back to the
  hillside over 6 m) and trenches and craters are carved into it; the arrays
  for those are for drawing. Nothing in it is steeper than 45 degrees.
  Beyond the map edge the hills fade to level ground over 400 m and stay
  level for ever, so flying off the map is safe.
- `roads`: at most 16, array index = physics road index. `z` is the road
  surface, normally `heightAt`. No point may turn more than 30 degrees in
  plan and no road may fold back, or the upload throws. Ease bends: a point
  every metre or closer on a bend. Up to 8192 points per road; all roads
  together must stay under 16384 points after the module cuts straights to
  1 m, so keep total road length under about 16 km. The generator stays
  under 13 km, with a point every 0.95 m. Roads 0 and 1 always cross the
  whole map, one along x and one along y (`kind: 'through'`, 3.9 km);
  road 2 (`'road'`) is 2 km or more and ends on road 1; road 3 is a
  `'track'` joining roads 0 and 2; the rest are short village
  `'street'`s that end blind. `length` is in metres. Roads cross and
  meet but are separate polylines: a vehicle stays on its own road.
- `trees`: solid. Each becomes one upright capsule of that `radius` from the
  ground to `height`. `z` is the ground at the trunk. Draw what collides: a
  wide crown on a thin trunk needs a radius that is honest about one of them.
  The generator's radius is the crown's (1.2 to 3.2 m), and crowns are drawn
  low to the ground. No tree stands within 6 m plus its radius of a road's
  centre line. `kind` and `tone` are for drawing.
- `houses`: solid, **axis aligned**. `x, y` centre, `z` ground, `sx, sy` full
  extents along world x and y, `height` to the top. Each becomes one box,
  reaching 1.5 m below `z`. Its top can be landed on. A pitched roof is
  visual only: `height` is half way up it, `wall` the eaves, `roof` the rise
  (0 on a `damaged` house), `ridge` 'x' or 'y'. `shed` marks outbuildings.
  No wall is within 6.5 m of a road's centre line.
- `fields`: `kind` is 'ploughed', 'stubble', 'fallow' or 'unharvested';
  `dir` ('x' or 'y') the way the furrows run, `tone` 0..1 a shade.
- `villages`: centre, rough radius, the index of the road it stands on, and
  its yards as polygons. One or two.
- `launchSites`: level, open places 200 to 300 m inside the map edge, best
  first, at most two per edge: no tree, house, trench or crater within
  `clearance` metres (40 or more, capped at 150), not on a road. `yaw` faces
  into the map; `edge` is 'south' (low x), 'north', 'east' (low y) or
  'west'. Also, 25 m round the map centre is always clear of trees, houses,
  trenches and craters, so (0, 0) is a safe default.
- `detail`: which 16 m cells hold a road, crater or trench
  (`src/world/carve.js`); the ground mesh puts its triangles there.
- `trees.length + houses.length` under 49152.
- `src/sim/upload.js` (`uploadWorld`) is what turns these into shapes. A new
  solid kind (a wall, a wreck) is added there with a `kind` of its own;
  contact events carry it through.

## Terrain meshes: `src/render/terrainmesh.js`

    buildTerrainMeshes(terrain) -> THREE.Group      // userData.seed is set
    terrainMeshSteps(terrain)                       // the same, as a generator that stops
                                                    // between parts; it yields a texture when
                                                    // one is ready to be sent, and returns the group

Static: nothing has to call into it per frame. Trees swap between geometry
and cards and weeds are planted round the camera from a hook that runs when
the group is drawn. Geometries, materials and `material.map` are disposed
when the mission is replaced; everything else is released with them. At most
47 draw calls: 26 for the ground, one road ribbon, up to 12 for trees, 3 for
weeds, up to 5 for houses.

The ground is one Lambert material. Two painted maps feed it: the colour of
the land as it would be without snow, and `paintCover`, which says how much
snow lies on each place and how thick and tall the dead weeds stand there.
The shader breaks the snow into patches; `weedmesh.js` plants by the same
map. Weeds are not solid. Trees are drawn as wood that fills their collision
capsule (`treeshape.js`).

Sky, fog and light belong to `src/render/scene.js` and `src/render/sky.js`.
`pickSky(seed)` chooses flat white, dark lead or a low yellow evening;
`skyFor(seed, light)` gives a sortie the one it asks for, and `SKIES.night` is
only ever had that way. `lightLevel.value` is 1 by day and a few hundredths at
night. Lambert materials go dark by themselves; whatever is drawn without lights
has to be told: `dimUnlit(material)` for a `MeshBasicMaterial`, `lightLevel` as
a uniform for a `ShaderMaterial`. The
fog is `THREE.FogExp2`: an object keeps `exp(-(FOG_DENSITY * d)^2)` of its
own colour at distance d. `FOG_DENSITY` is 0.001, so `FOG_NEAR` (5 % gone)
is about 230 m and `FOG_FAR` (99 % gone) about 2150 m. A custom
`ShaderMaterial` needs `fog: true` and the fog chunks.

    view.setWorld(terrainGroup, movers, { seed, light })   // movers: one group or an array; light: level.light

swaps in a new hunt and sets the sky. What is in both worlds stays. The old one
is kept until `view.tidy()`, which `main.js` calls once the new one has been
drawn: freed earlier, its shaders would be thrown away and compiled again.

## The hunt: `src/targets/hunt.js`

    HUNT_KINDS = { field, treeline, trench, moto, van, armour }   // shares

    placeHunt(terrain, seed, { kind }) -> {
      kind,
      target,      // only in a 'washer' hunt, with nobody in it: { type, x, y, z, heading }
      vehicles: [{ type, road, startDistance, speed, length, width, height,
                   clearance, primary, crew }],       // none or one
      people:   [{ id, x, y, heading, path, trail, vehicle, seat, armed,
                   nerve, cloak, kit }],              // one or two
    }

Array index = physics vehicle slot, and `people[i].id === i`. `kind` forces a
kind; a map that cannot hold it gets a `field` hunt instead, so read
`hunt.kind` back. `trail` is where a man came from, 80 to 250 m, which is
what the footprints are laid from. `nerve` near 0 gives up, near 1 shoots.
`cloak` is a thermal poncho.

`VEHICLE_TYPES` (`targets.js`) has `truck`, `apc`, `tank`, `moto` and `van`.
`layout.js` says where the cab, the turret, the engine and the seats are
inside each type's box; the drawn models, the riders and the hit naming all
read it. `route.js` turns a distance along a road into a position without
the physics. `nav.js` answers what is underfoot: free ground, trunks, holes;
`navFor(terrain).withHulls(hulls)` is the same map with standing vehicles in
the men's way.

## The men: `src/targets/people.js`

    createPeople(terrain, hunt, seed, { shout, tuning }) -> {
      list, vehicles,
      step(seconds, drone, poses), ride(poses),       // called by flight.js
      blast(pos, { direct }), wreck(slot, verdict, pos),   // called by the mission
      givingUp(pos), capture(id), takeEvents(),
    }

The header lists every field of a person and every event. In short:

- `pose`: walk, run, crouch, prone, aim, handsup, crawl, dead, ride, sit,
  flail. `health`: ok, wounded, dead. `how`: direct, blast, vehicle, bled.
- `heat` 0..1 is how warm he looks: low under a poncho, falling in a dead man.
- `givingUp(pos)` is the id of the nearest man with his hands up within
  `TAKE_RADIUS` (60 m), or null. The E key and the notice both ask it.
- `takeEvents()` empties the queue: `spotted`, `shot` (with `hit`),
  `droneHit`, `surrender`, `died`, `dismount`, `shout`, each with `id` and
  the shouted `line` `{ ru, en }` or null. A man killed outright, or after
  he had surrendered, says nothing.
- A vehicle that stands is an obstacle to the men, as a house is. A rider who
  jumps off nearer the map edge than men may walk stays where he landed and
  comes back in.
- `blast` and `wreck` return `[{ id, before, after, distance, surrendered,
  how }]` for everyone near enough to notice, unhurt men included.

He hears a drone with running motors within about 130 m. What he does then is
`mind.js`; how much room he takes up in each pose is `body.js`. The same seed
and the same flight give the same hunt.

## Flight: `src/sim/flight.js`

    createFlight(sim) -> {
      load(terrain, vehicles, people, { target }),
      spawn({ x, y, yaw }, { keepWorld, air: { altitude } }),
      advance(steps, sticks, onContact), coast(ms),
      trigger(), arm(), disarm(), setAngleMode(on), stopVehicle(slot),
      telemetry(out), prev, curr, vehiclePoses, armed, armState, angleMode,
    }

With `air` the bird hangs level over the point, armed, motors running, and
sags about 0.4 m while they catch; without it, it is parked and disarmed.

`trigger()` returns false with the motors off: the charge is not live yet.
Otherwise the next `advance` reports a contact of kind `trigger`.

`vehiclePoses[i]` is `{ on, x, y, z, hx, hy, speed, distance, vx, vy, vz,
yawRate }`: `x, y, z` the road point under the body's centre, `hx, hy` the
unit heading. The body box is `length` along the heading, `width` across,
`height` tall, starting `clearance` above that point, always upright. A
vehicle stops for good when a man jumps off it or when it is struck.

Contact events, passed to `onContact`; return true to stop stepping:

    {
      type: 'contact',
      kind,      // 'ground' | 'tree' | 'house' | 'vehicle' | 'person' | 'washer' | 'shot' | 'trigger'
      speed,     // m/s, relative to what was touched
      crash,     // speed >= CRASH_SPEED (5 m/s); always true for the last five
      time, pos, // seconds since spawn; { x, y, z } of the drone
      index,     // tree / house: index in the terrain array
      person,    // person: whom it struck; shot: who fired
      vehicle, part, point, local,   // vehicle; see the header
    }

An event fires when a contact begins. An event with `crash` false is a touch,
and nothing happens.

`src/sim/link.js`: `linkQuality({ distance, altitude, outside })` is 0..1. It
falls with distance and more for a drone flying low far out. On the map it
never drops below `LINK_FLOOR` (0.45), so the men can be seen; past the edge
it goes. It feeds the picture, the display and the sound, never the sticks.

## Mission: `src/mission/mission.js`

    createMission({ seed, terrain, hunt, people, words, pace, level }) -> {
      state,        // 'briefing' | 'flying' | 'impact' | 'spotter' | 'next' | 'result'
      launch,       // { x, y, yaw, air? }, where the next bird starts; air in quick pace only
      target,       // the washing machine and whether it is `destroyed`, or null
      targetArea,   // { x, y, radius }, the circle on the map
      brief,        // { kind, count, distance, bearing, intel }
      birds,        // { total, used, left }; three without a level, Infinity where there is no limit
      focus,        // { x, y, z } of the last detonation, or null
      astray,       // the bird is so high or so far off that R is the way back; quick pace only
      lastStrike,   // how the last bird ended, or null
      result,       // null until 'result'
      dispatch(event) -> state,
    }

| Event | When |
|---|---|
| `{ type: 'launch' }` | from `briefing` and `next` |
| `{ type: 'frame', time, telemetry }` | every frame after the briefing; `time` is unpaused seconds |
| `{ type: 'contact', ... }` | from the physics |
| `{ type: 'capture', id }` | the player accepts his surrender |
| `{ type: 'abandon' }` | from `flying` the bird is lost; from `next` the hunt is over |
| `{ type: 'skip' }` | ends `spotter` |

Any hard contact, or the trigger, sets the warhead off there and then; the
men are struck inside the same `dispatch`. A bird that is shot down falls
without going off. Then `impact` for 1 s, `spotter` for 6 s, and `next` if a
man is left and a bird is, else `result`. When the last man dies or is
captured while a bird is up or waiting, the hunt ends at once.

A strike with something to see is shown from `REPLAY.lead` (1.2 s) before it, and
`spotter` lasts that much longer at both paces: `lastStrike.replay` is
`{ lead, seconds }`, or null for a bird shot down, given up or flown off, for
one that flew under 0.3 s, and at quick pace for one that hit nobody and nothing.

In quick pace there is no `next`: `impact` (0.25 s), `spotter` (2.5 s after a
hit on somebody, 0.9 s after a miss), and `flying` again by itself, with
`mission.launch` already the new one. The washing machine goes when it is
struck or the warhead goes off within 6 m of it, which is where the F prompt
comes up. A bird more than 150 m up, or more than 100 m past the map edge, for
3 s has flown off: it is lost without a bang, and the next one is up.

    strike = { bird, kind, impactSpeed, casualties, where, verdict, cause, nearest, replay }
             // kind: a contact kind, 'left' for a bird given up, or 'strayed'
    result = { outcome, kind, vehicle, birdsUsed, birdsTotal, target?, flightTime, distance, people, strikes, ledger, line }
             // outcome: 'cleared' | 'partial' | 'nothing' | 'abandoned'
             // people: [{ id, fate, surrendered, how, bird, file }]
             // fate: 'dead' | 'wounded' | 'captured' | 'escaped'

- `blast.js` holds the radii: dead within 2.5 m, dead or wounded within 6 m,
  shaken within 12 m; lying down or in a hole brings that down to two thirds.
- `damage.js` and `hitlocation.js` turn a point on a vehicle into words and a
  verdict: `destroyed`, `disabled` or `damaged`.
- `plan.js` picks the launch point, 600 to 1300 m from every man, and the
  circle, which holds them but is not centred on them. In quick pace the level
  says how far, and `nextLaunch` puts a later bird 95 to 140 m from the nearest
  man, facing him roughly, or exactly where the help is full. `glideDrop` is
  how much height the up arrow alone costs; `tests/plan.test.js` holds it
  against the physics.
- `dossier.js` writes every word about a man: `makeFile`, `closing`,
  `intelLine`, `shout`, `lostNote`, `nextLine`. It is handed to the mission as
  `words`, so tests can pass their own.

A hunt needs no browser to be played; `tests/missionflight.test.js` flies
whole ones on the map in `tests/fixtures/terrain.js`.

## What moves in the picture: `src/render/huntscene.js`

    createHuntScene({ terrain, hunt, people, thermal, target }) -> {
      groups,                                // for view.setWorld
      update({ time, dt, camera, poses }),   // every frame the world goes on
      shot(event, drone),                    // a person event of type 'shot'
      strike(contact, strike),               // the contact and mission.lastStrike
      setThermal(on),
      newBird(), record(flight, contact?),   // for the replay: see below
      holding, startReplay(aspect), replaying, play(dt), endReplay(),
    }

**The hit from a moment before.** `record` is called after every
`flight.advance`, and once more with the contact event before the mission hears
of it, while the men are still as they were. `strike` then holds back everything
it would show (`holding`), and nobody may tell: main.js leaves
`people.takeEvents()` alone until then. `startReplay` opens the spotter's view
with the bird on its way in; `play(dt)` returns true in the one frame that gets
to the contact, in which blast, wreck and blood appear and the world goes on.
`endReplay()` is for whoever does not wait. `replay.js` keeps the last two
seconds in fixed buffers, `replaycam.js` finds the place to look from,
`dronemesh.js` is the bird as seen from outside. `tracks.js` must go on growing
at the end only: the replay hides what was not there yet.

It decides which effect belongs to which event and puts together:

| Module | Gives |
|---|---|
| `peoplemesh.js` | `createPeopleMeshes(list, { terrain, vehicles })` -> `{ group, figures, update(list, time, camera, vehiclePoses), muzzle(id, out) }` |
| `soldiermodel.js`, `soldierparts.js`, `soldierpose.js` | one jointed man, his shapes, his poses as plain numbers |
| `vehicles.js`, `vehiclemodels.js` | `createVehicleMeshes(vehicles)` -> `{ group, models, update(poses, dt), wreck(slot, verdict), firePoint(slot, out) }` |
| `washermesh.js` | `createWasherMesh(target, { terrain })` -> `{ group, wreck() }` |
| `littermesh.js` | `createLitter(terrain, hunt)` -> `{ group }`: what the men have put down where they start |
| `models.js` | `loadModels()` once at boot; `model(name)` -> `{ nodes }` or null; `joinPieces` |
| `tracks.js` | `createTracks(terrain, hunt)` -> `{ group, update(list, vehiclePoses) }` |
| `effects.js` | `createEffects(terrain)` -> `{ group, blast, blood, shot, burn, setThermal, update(dt, camera) }`, made of `particles.js` and `marks.js`; `blast(pos, { size, ground, clears, near })`, with `near` for a camera close by: less flash and less smoke, so that what was hit can be seen |
| `meshkit.js` | the tool the men and the vehicles are built with |

The models are `assets/models/*.glb`, made by `branding/models/*.py` in
Blender: geometry and base colours only. `MODEL_NAMES` must list exactly the
files there. `model` is synchronous, and whoever builds a mesh from it has a
shape in code for null, so a file that does not load costs only looks. The
truck exists only in code.

`src/render/spottercam.js`: `poseSpotter(camera, focus, t)` looks down on a
point; `focus.view` is how many metres of ground it closes in to.
`createSpotterAim()` -> `{ begin(focus, wentOff, thing, replay), pose(camera, list, dt, paper) }`
goes through the replay, rises from it without a cut and then chooses both: the body, close, with whoever is beside
it; the washing machine, from nearer and from low; with nobody dead, or once the slip for the next bird is out, the hole
drawn towards the nearest man who can still move. The slip covers the lower
part of the picture, so everything is then held higher in it.

## Thermal: `src/render/thermal.js`

    createThermal(scene) -> { setOn(on), on, markHot(object3d, heatFn), clear() }

Everything under a marked object is drawn with a heat material while thermal
is on, in values far above daylight; the video pass knows hot from cold by
that alone. A mesh may carry `userData.heat`, a factor on `heatFn`'s answer.

## Day, thermal, night: `src/render/picture.js`

    createPicture({ thermal, videoLook, onChange }) -> { name, set(name), toggle(name), begin(scene, { light, same }) }

One picture at a time, `'day' | 'thermal' | 'night'`, for T, N, the switches and
the start of a sortie alike. It calls `thermal.setOn`, `videoLook.setPicture` and
`huntScene.setThermal` together; nobody else does. `begin` decides what a sortie
starts with: a retry keeps the picture, a night starts with night vision unless
the thermal one is on, a day with neither.

## Video look: `src/render/videolook.js`

    createVideoLook(renderer) -> {
      render(scene, camera, timeSeconds, still) -> bool,  // still: keep the last picture; true if the scene was drawn
      setStatic(amount),        // 0..1; 1 is snow
      setLink(quality),         // 1 strong .. 0 about to go; always short of static
      setPicture(name),         // 'day' | 'thermal' | 'night'; the last two are drawn through the look even if it is off
      setSize(width, height),   // CSS pixels
      setEnabled(on),           // false: a clean picture; static at 1 is still drawn
      setLetterbox(on),         // true: a centred 4:3 frame
      picture,                  // { barrel, letterbox } as drawn now, for osd.setPicture
    }

`main.js` calls `render` once a frame and nothing else draws. `render` sets
`camera.aspect` to the shape of the picture. The constants are `LOOK` in
`videoshader.js`; the lens model shared with the display is `lens.js`.

## Sound: `src/audio/audio.js`

    createAudio() -> { unlock(), update(telemetry, people, screen), play(name, opts), near(metres), setMuted(on), muted }

All synthesised. Browsers start sound only from a key or a click, so `unlock`
is called on every one; before it nothing exists and every call does
nothing. A switch on the radio is neither, so whoever touches nothing else hears
nothing. `play` names: `arm`, `blast`, `spotterBlast` (`{ distance }`: nearer
after a replay), `shot`, `droneHit`,
`surrender`, `notice`, `lock`, `cleared`, `report`. The `result` screen starts
`report` by itself. `near` is called every frame while flying with the metres
to the target, for the ticks of the search, or null for silence. `sound.js` is the arithmetic, tested under Bun.

## Display: `src/ui/osd.js`

    createOsd(container) -> { update(telemetry), setVisible(on), setPicture({ barrel, letterbox }) }

What it says is decided in `osdformat.js` and `horizon.js` (pure, tested).
The state of the warhead and the warnings (throttle, NOT CALIBRATED, contacts) are
in the top rows in every mode, and in the air a notice goes before a warning. That
the sticks are not calibrated is said until the bird is armed and for its first five
seconds. What is shouted goes under the crosshair in acro and to the bottom edge on
the spotter's view. Where the drone levels itself it goes into the half of the
picture he is not in: `shoutLow`, which `shoutLowAt` decides. The horizon line
gives way to words. The font (`osdfont.js`) has Latin and Cyrillic capitals, the Ukrainian ones too. A hidden `.readout`
element mirrors the text for `scripts/browser-check.js`. Which single warning
is up comes from `src/ui/notices.js`:

    createNotices() -> { push(event, time), current(time, waiting, caps), clear() }

A surrender is two steps: his words for 1.4 s, then the choice of keys for as
long as he stands there, or of switches: `caps` is `handsCaps(switches)` of
`src/ui/switches.js`. Besides the men's events, `main.js` pushes
`captured`, `stopped` (the washing machine) and `strayed`.

Telemetry is one reused object; do not keep references to it:

| Field | Meaning |
|---|---|
| `time` | seconds since spawn |
| `armed`, `armState` | `'wait-low'` (lower the throttle), `'ready'` (raise it), `'armed'` |
| `mode` | `'ACRO'` or `'ANGLE'` |
| `throttle` | 0..1, the stick |
| `speed`, `climb` | m/s |
| `vel` | `{ x, y, z }`, m/s |
| `altitude` | metres above the ground under the drone, 0 parked |
| `roll`, `pitch`, `heading` | radians; + right wing down, + nose up, heading 0 = north, counter-clockwise (compass degrees = `-heading`) |
| `volts`, `amps` | pack, 6S: 25.2 V full; it does not run down |
| `pos` | `{ x, y, z }` |
| `source`, `device`, `calibrated` | `'gamepad'` or `'keyboard'`, device name or `''`, false on a guessed mapping |
| `cameraTilt` | radians, as the camera is posed: in angle mode, for a bird that started in the air, `levelTilt` (`src/sim/attitude.js`) looks up to 12 degrees lower in a hover than the setting |
| `lastContact` | latest contact event or null |
| `bird`, `birds` | this bird's number and how many there are |
| `link` | 0..1, `linkQuality` |
| `picture`, `thermal` | 'day', 'thermal' or 'night'; and whether it is the second |
| `spotter` | the second drone's display instead of this one's |
| `replaying` | its picture is still from before the hit: REPLAY, and not yet SPENT |
| `notice` | `{ text, sub }` or null: the warning, and what was shouted |
| `shoutLow` | the shouted words go to the foot of the picture |

## Paper: start, order, next bird, report

    createStart(container, settings, { switches, radio }) -> { show({ mission, terrain, seed, level, levels, progress, onLaunch, onPick }), hide(), update() }
    createNextBird(container) -> { show({ mission, people, seed, onLaunch, onAbandon }), hide() }
    createResult(container)   -> { show({ result, seed, level, next, offerSkip, heat, done, again, onNext, onRetry, onSkip }), press(code), hide() }
    createPauseMenu(container, { onResume, onCalibrate, onReset, onOrders }, settings, { switches }) -> { show({ device, pace, lost }), update(device), hide() }

`container` is `#screens`. `dom.js` has `el`, `makeScreen` and `said`; the look is
in `styles.css`. `switches` is a function that makes the line about the radio's
switches (`createSwitchLine`), called once for every sheet that has it. `radio`
is `createSwitches`' own object: the keys on an order are named by the switches that
are set, and `update()`, every frame while the order is shown, keeps them right.
`device` is `input.device`; `lost` says that the radio went away in the air, until
`update` is handed one again. `flags.js` is the row with the three languages. A sheet too
high for the window is drawn smaller, down to 0.78, before it scrolls. A ladder sortie in quick pace gets a slip beside the live
picture; the open hunt, and any sortie at real pace, gets the whole order with
its map (`briefing.js`), which reads only `mission.launch`, `targetArea`,
`brief` and `birds`, never the hunt, so it cannot give anyone away.
`coupons.js` is the strip of sorties. `choices.js` is the three settings with a
pencil ring round what holds, and `createForm` the same for other settings;
the pause menu is a sheet with both. After a failure `done` (this sortie was
cleared before) puts NEXT beside RETRY, and `again` (how often this report has
been read) turns the washing machine's file to another page. The
report shows one file per man with a photograph from `assets/pockets`
(`phone`, `drawing`, `icon`, `keys`, `tag`, `gift`, `.jpg`); a photograph
that does not load is replaced by the words "No photograph".

## Settings: `src/ui/settings.js`

    createSettings(storage) -> { values, set(patch), subscribe(fn), radio(calibrated) }
    values = { videoLook, letterbox, cameraTiltDeg, sound,
               flight: 'angle' | 'acro', help: 'auto' | 'always' | 'off', pace: 'quick' | 'real',
               lang: 'en' | 'uk' | 'ru' }

They reach the modules through one `settings.subscribe` block in `main.js`.
Flight and help change in the air; the pace of a sortie is fixed when it is
built, so a change counts from the next one, or at once while the order is on
the table. `radio(true)` makes `acro` the mode of a player who never chose.
`main.js` calls it for whatever is flying this bird, radio or keyboard, and no
more once the bird's controls have been touched: a radio that only lies on the
desk changes nothing, and nothing changes in the air.

## Languages: `src/i18n/`

    say(text, values), count(n, one, many, values), term(text), mark(text), number(n, digits)
    lang(), setLang(code), onLang(fn), LANGS

The English sentence is the key; `uk.js` and `ru.js` are plain tables, and what
one lacks is shown in English. `settings.lang` is the choice, and `createSettings`
the only caller of `setLang`; a player who has not chosen gets the browser's
language. Whatever is written once listens with `onLang` or is made with `said`,
so a change shows at once on any screen and changes nothing else. The same seed
picks the same line in every language: `mission` and `guide` keep their lines in
English, and they are said where they are shown. The men shout in Russian in all
three.

`bun src/i18n/catalogue.js` lists everything the game can say with its limits,
`bun src/i18n/catalogue.js uk` what a table still lacks, and
`bun src/i18n/catalogue.js check uk` what is wrong with it. It reads `say()` calls
out of the source, so the key has to be a literal in single quotes.

## Input: `src/input/input.js`

    createInput() -> { sample(dt), source, touched, device, stickAxes, rawAxes(), setMapping(m), release(),
                       clear({ air }), setGentle(on), setAssisted(on) }

`touched`: a flight key or a stick has been used since the last `clear`. A key
still held down counts. `release()` and `clear()` centre the keyboard sticks
but do not forget which keys are down.

`setGentle` slows the throttle and yaw keys and is on in `angle`. After
`clear({ air: true })` the throttle is at hover, and a radio's stick takes over
once it has come up to meet it. `setAssisted` turns the throttle into a climb
command; no flight mode reads it that way yet, and nothing calls it. Only a stick
makes the radio the thing that flies, never a switch; `stickAxes` are the raw axes
they are on.

## Switches: `src/input/switches.js`, `src/ui/switches.js`

    createSwitches({ sticks }) -> { sample(screen, bird) -> { events, picture }, live(action), device,
                       bindings, count, learn(action), learning, found, displaced,
                       set(action, binding), clear(action), revision }
    ACTIONS = detonate, thermal, night, prisoner, go, giveup     // bindings.js
    binding = { input: 'axis' | 'button', index, at, momentary }

`sample` is called once a frame on **every** screen, right after `input.sample`:
that is how it knows which switches were left on. **A bird never goes off by
itself**: an action fires on arriving at its place, and not until it has been
seen elsewhere on this screen, with this bird, since the radio was plugged in.
`events` are actions to carry out now. `picture` is asked for once per move by a
switch that stays put, so the keyboard wins until it moves again. `go` waits
`GO_AFTER` on a sheet that has just opened, as Enter does.

`padreader.js` decides when to believe what the browser says of an axis,
`switchlearn.js` finds the control somebody moves, `bindings.js` keeps them per
device. EdgeTX sends channels 1 to 8 as axes and 9 to 32 as buttons 1 to 24; a
switch no mix uses sends nothing, and the sheet says what to do about it.

    createSwitchSheet(container, switches, { onClose }) -> { show(), hide(), update(), escape() }
    createSwitchLine(switches, { onOpen }) -> { nodes, update() }
    switchCap(switches, action), handsCaps(switches)      // their names on the display

## Physics, for anyone who needs more

- `src/sim/sim.js`: `createSim(wasmBytes, diffText)`; input, step, state,
  reset, pose, motors, ground plane, gravity and air.
- `src/sim/world.js`: solid shapes, roads, vehicle slots, and `setMover` for
  the men's boxes. A hunt uses at most three slots: the vehicle, then the men.
- `src/sim/upload.js`: which collision shape each map object becomes.
- `src/config/flight.js`: gravity and air scales, crash speed, camera tilt
  and field of view, arming thresholds.
- `docs/physics-notes.md`: what the module does, its limits and surprises.
