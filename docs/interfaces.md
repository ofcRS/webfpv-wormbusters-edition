# Module interfaces

One page for everyone building on stage 1. Each stub file repeats its own
interface in its header; this page is the map and the rules between them.

## Rules

- **Physics frame everywhere except `src/render`**: right-handed, Z up,
  metres, seconds, radians. +x is north (the drone's forward at yaw 0), +y is
  west (left). The map is the square `[-size/2, +size/2]` in x and y, centred
  on the origin.
- **`src/render/frame.js` is the only conversion to Three.js.** Use
  `simPosToThree`, `simDirToThree`, `simSizeToThree`, `simQuatToThree`,
  `simHeadingToThree`. Never write `-y, z, -x` anywhere else.
- **Three.js is imported only under `src/render`.** Only the core `three`
  module is vendored (r170, `vendor/three/three.module.min.js`); there is no
  `examples/jsm`.
- `src/world`, `src/targets`, `src/mission`, `src/sim`, `src/util`,
  `src/config` and the pure parts of `src/input` run under `bun test` with no
  browser. No `Math.random()` in world, targets or mission: use
  `createRng(seed, label)` from `src/util/rng.js`.
- `main.js` wires modules and owns the screen state machine. Replace a stub
  behind its interface and `main.js` does not change. Places a later stage
  may still need are marked `HOOK` in it.

## Who owns what

| Stage | Files to replace | May add |
|---|---|---|
| Terrain | `src/world/terrain.js`, `src/render/terrainmesh.js` | more files in `src/world`, `src/render` |
| Targets and mission | `src/targets/targets.js`, `src/mission/mission.js`, `src/render/vehicles.js`, `src/ui/briefing.js`, `src/ui/result.js` | more files in `src/targets`, `src/mission`; `src/render/vehiclemodels.js`, `src/ui/briefingmap.js`, `src/ui/words.js` |
| Video look and display | `src/render/videolook.js`, `src/ui/osd.js`, sky/fog/light in `src/render/scene.js`, picture settings in `src/ui/pause.js` | shaders under `src/render`, helpers under `src/ui`, `osd.css` |

Stage 1 code that all three call and none should need to edit: `src/sim/*`,
`src/util/rng.js`, `src/render/frame.js`, `src/render/camera.js`,
`src/input/*`, `src/config/*`, `src/main.js`. If one of these is wrong for
you, say so rather than working around it.

## The data flow

    seed
      generateTerrain(seed)            -> terrain          src/world/terrain.js
      placeTargets(terrain, seed)      -> targets          src/targets/targets.js
      createMission({seed, terrain, targets}) -> mission   src/mission/mission.js
      buildTerrainMeshes(terrain)      -> THREE.Group      src/render/terrainmesh.js
      createVehicleMeshes(targets)     -> {group, update}  src/render/vehicles.js
      flight.load(terrain, targets)    uploads the solid world to the physics
      flight.spawn(mission.launch)     parks the drone

    every frame, in main.js
      sticks = input.sample(dt)
      flight.advance(steps, sticks, onContact)   -> contact events -> mission.dispatch
      mission.dispatch({type: 'frame', time, telemetry, vehicles})
      screen follows mission.state
      vehicleMeshes.update(flight.vehiclePoses)
      osd.update(telemetry)
      videoLook.render(scene, camera, gameTime)

`startMission(seed)` in `main.js` runs the top block. Retry calls it with the
same seed, a new map with another.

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
- `src/sim/upload.js` (`uploadWorld`) is what turns these into shapes. If the
  terrain stage needs another solid kind (a wall, a wreck), add it there and
  give it a `kind`; contact events carry that kind through.

## Terrain meshes: `src/render/terrainmesh.js`

    buildTerrainMeshes(terrain) -> THREE.Group

Static. Added to the scene as returned; geometries, materials and
`material.map` are disposed when the mission is replaced (the ground's two
extra textures and the instance buffers are released with their material
and geometry). About 32 draw calls and 1.1 million triangles: the ground in
5 x 5 chunks plus an apron beyond the map edge, one road ribbon, three
instanced tree meshes, two for houses. The ground is one Lambert material
with detail added in its shader (`src/render/groundmaterial.js`); the road
ribbon is transparent with a polygon offset and does not write depth.

Sky, fog and
lights live in `src/render/scene.js`, which exports `SKY` (haze and horizon
colour), `SKY_ZENITH`, `FOG_DENSITY`, `FOG_NEAR` and `FOG_FAR`. The fog is
`THREE.FogExp2`: an object keeps `exp(-(FOG_DENSITY * d)^2)` of its own
colour at distance d; `FOG_NEAR` (about 280 m) and `FOG_FAR` (about 2700 m)
are where 5 % and 99 % of it is gone. Built-in materials pick the fog up by
themselves; a custom `ShaderMaterial` needs `fog: true` and the fog chunks.
The light is a strong hemisphere fill and a weak sun, no shadows. The sky is
a dome that follows the camera, so nothing needs to be drawn beyond the map
edge. The camera's far plane is 7000 m and its near plane 0.03 m.

## Targets: `src/targets/targets.js`

    VEHICLE_TYPES = { truck, apc, tank }     // { length, width, height, clearance, speed, name }

    placeTargets(terrain, seed) -> [{
      type,                 // key of VEHICLE_TYPES
      road,                 // index into terrain.roads
      startDistance,        // metres along the ROUTE at time 0
      speed,                // top speed, m/s, 0.1..100
      length, width, height, clearance,     // metres
      primary,              // true: the mission's target group; false: traffic
    }]

Array index = physics vehicle slot, at most 64. The primary group comes
first: one vehicle, or a convoy of two to four on one of the longer roads,
slot 0 its lead. Up to two unrelated vehicles follow, on other roads. A map
with no road of 260 m or more gets an empty array, and the mission is then a
free flight.

`startDistance` is a distance along the vehicle's route, which on an open
road is out and back: a value past the road's length is a vehicle on its way
back, facing the other way. `src/targets/route.js` turns it into a position
without the physics (`startPose(terrain, vehicle)`, `routePose(road,
distance)`, `roadLength(road)`).

The physics drives them, out and back along an open road, slowing for bends
and stopping at each end to turn round. All vehicles on a road follow the
same speed table shifted in time, so a convoy keeps its spacing only while
all of it is on one leg and clear of the ends; after the turn the lead
drives back through the rest. `placeTargets` starts a group in the first
half of a leg, so that happens only minutes into a mission. Positions come
back each frame in `flight.vehiclePoses[i]`:

    { on, x, y, z, hx, hy, speed, distance, vx, vy, vz, yawRate }

`x, y, z` is the road point under the body's centre, `hx, hy` the unit
heading. The body box is `length` along the heading, `width` across,
`height` tall, starting `clearance` above that point, always upright.

To know where a vehicle is before any physics runs, use
`src/targets/route.js`; `roadInfo(sim, i)` in `src/sim/world.js` gives the
module's own road length. `src/targets/layout.js` says where the cab, the
turret and the engine sit inside each type's box; the drawn models and the
hit naming both read it.

## Vehicle meshes: `src/render/vehicles.js`

    createVehicleMeshes(vehicles) -> { group, update(poses) }

`update(flight.vehiclePoses)` every frame. Build each model nose along
Three.js -z, standing on y = 0, and place it with `simPosToThree(pose.x,
pose.y, pose.z, mesh.position)` and `simHeadingToThree(pose.hx, pose.hy,
mesh.quaternion)`. The models are in `src/render/vehiclemodels.js`: they
fill the collision box, only wheels and tracks reach below it, and the
tank's gun reaches out of it and is not solid.

## Mission: `src/mission/mission.js`

    createMission({ seed, terrain, targets }) -> {
      state,          // 'briefing' | 'flying' | 'impact' | 'result'
      launch,         // { x, y, yaw }   yaw radians, counter-clockwise from +x
      targetArea,     // { x, y, radius } | null
      brief,          // { count, types, distance, bearing, heading } | null
      result,         // null, then the object below
      dispatch(event) -> state,
    }

`launch` is an open, flat spot near a map edge, 1 to 3 km from where the
primary target starts, facing the target area. `targetArea` is a circle that
holds the lead vehicle's first minute and a half of driving and is pushed
off centre, so its middle is not the target. `brief` is for the mission
text: how many vehicles and their types (lead first), distance and compass
bearing from the launch point to the area's centre, and the compass heading
the group drives at the start. With no targets, `targetArea` and `brief` are
null and the launch point is any open spot by an edge.

    result = {
      hit,            // a vehicle was struck
      outcome,        // 'hit' | 'miss' | 'abandoned'
      vehicle, type,  // struck slot and type, else null
      primary,        // it was one of the briefed group
      where,          // 'engine deck', 'cab, left door', ... else null
      verdict,        // 'destroyed' | 'disabled' | 'damaged', else null
      local, part,    // the contact point and drone part, else null
      cause,          // a miss: 'ground' | 'tree' | 'house', else null
      nearest,        // miss or abandon: { distance, vehicle, type } | null
      impactSpeed,    // m/s; relative to the vehicle for a hit
      flightTime,     // seconds from the motors starting
      distance,       // metres flown
      freeFlight,     // the map had no targets
    }

`where` and `verdict` come from the rule table in `src/mission/damage.js`.

Events:

| Event | When |
|---|---|
| `{ type: 'launch' }` | the player accepted the briefing |
| `{ type: 'frame', time, telemetry, vehicles }` | every rendered frame in `flying` and `impact`; `time` is unpaused seconds; `vehicles` is `flight.vehiclePoses` (optional: without it a miss distance is estimated) |
| `{ type: 'contact', ... }` | from the physics, only in `flying` |
| `{ type: 'abandon' }` | the player gave the flight up (R, or the pause menu's reset) |

What `main.js` does per state: `briefing` shows `src/ui/briefing.js`;
`flying` runs the physics; `impact` stops the physics (the step that made
the contact is the last one) and calls `videoLook.setStatic(1)`; `result`
shows `src/ui/result.js`. The mission holds `impact` for one second of
`frame` time (`IMPACT_SECONDS`), then moves to `result`.

One drone, one attempt: `R` while flying or paused does not respawn. It
sends `abandon`, the mission goes straight to `result` as a miss, and the
retry there starts the same seed again from its briefing.

Contact event (`src/sim/flight.js` has the full comment):

    {
      type: 'contact',
      kind,        // 'ground' | 'tree' | 'house' | 'vehicle'
      speed,       // m/s; for a vehicle, relative to its surface
      crash,       // speed >= CRASH_SPEED (5 m/s); always true for a vehicle
      time,        // seconds since spawn
      pos,         // { x, y, z } of the drone
      index,       // tree / house: index in the terrain array
      vehicle,     // vehicle: slot = index in targets
      part,        // vehicle: 0 hull, 1 lens, 2 prop
      point,       // vehicle: { x, y, z } world
      local,       // vehicle: { along, across, up } metres in its own frame
    }

It fires when a contact begins. The spec's rule maps to: `kind === 'vehicle'`
is a hit; any other event with `crash` true is a miss; the rest are touches
to ignore. `tests/missionflight.test.js` flies whole missions this way on
the fixture map in `tests/fixtures/terrain.js`.

A mission test needs no browser:

    const flight = createFlight(await loadTestSim());   // tests/helpers.js
    flight.load(terrain, targets);
    flight.spawn(mission.launch);
    flight.advance(steps, sticks, (ev) => mission.dispatch(ev) !== 'flying');

## Briefing and result screens: `src/ui/briefing.js`, `src/ui/result.js`

    createBriefing(container) -> { show({ mission, terrain, targets, seed, onLaunch }), hide() }
    createResult(container)   -> { show({ result, seed, onRetry, onNewSeed }), hide() }

`container` is `#screens`. `src/ui/dom.js` has `el` and `makeScreen`;
`styles.css` has the `.screen` / `.panel` look, and `.sheet` for these two.
`main.js` also binds Enter (launch), R (retry) and N (new seed). The
briefing reads only `mission.launch`, `mission.targetArea` and
`mission.brief`, never the targets, and draws its map from the terrain data
(`src/ui/briefingmap.js`): fields by `kind`, roads, trees, houses, trenches,
craters, and relief from `heightAt`.

## Video look: `src/render/videolook.js`

    createVideoLook(renderer) -> {
      render(scene, camera, timeSeconds),
      setStatic(amount),        // 0..1
      setSize(width, height),   // CSS pixels; the renderer's pixel ratio is min(dpr, 2)
      setEnabled(on),           // false: clean full-resolution render
      setLetterbox(on),         // true: the analog picture is a centred 4:3 frame
      picture,                  // { barrel, letterbox } as drawn now, for osd.setPicture
    }

`main.js` calls `render` once per frame and nothing else draws. `render`
sets `camera.aspect` to the shape of the picture it draws. `setStatic`
degrades the picture progressively: noise and tearing first, then colour
and vertical hold go, and at 1 it is snow over the last frame (the scene is
not rendered again). The look's constants are `LOOK` in
`src/render/videoshader.js`; the lens model shared with the OSD is
`src/render/lens.js`.

The pause menu's picture settings (`src/ui/settings.js`, kept in
`localStorage`: video look on or off, fill or 4:3, camera tilt) reach the
modules through one `settings.subscribe` block in `main.js`, which calls
`setEnabled`, `setLetterbox`, `osd.setPicture` and sets `telemetry.cameraTilt`.

## OSD: `src/ui/osd.js`

    createOsd(container) -> { update(telemetry), setVisible(on), setPicture({ barrel, letterbox }) }

`container` is `#osd`, a fixed full-window layer over the canvas that ignores
the pointer. `setPicture` takes `videoLook.picture`, so the character grid
stays inside a 4:3 frame and the horizon line follows the lens. What it
shows is decided in `src/ui/osdformat.js` and `src/ui/horizon.js` (pure,
tested); its styles are in `osd.css`. A hidden `.readout` element mirrors
the text for `scripts/browser-check.js`. Telemetry, reused object, do not keep references to it:

| Field | Meaning |
|---|---|
| `time` | seconds since spawn |
| `armed`, `armState` | `'wait-low'` (lower the throttle), `'ready'` (raise it), `'armed'` |
| `mode` | `'ACRO'` or `'ANGLE'` |
| `throttle` | 0..1, the stick |
| `speed`, `climb` | m/s |
| `altitude` | metres above the ground under the drone, 0 parked |
| `roll`, `pitch`, `heading` | radians; + right wing down, + nose up, heading 0 = north, counter-clockwise (compass degrees = `-heading`) |
| `volts`, `amps` | pack, 6S: 25.2 V full |
| `pos` | `{ x, y, z }` |
| `source`, `device`, `calibrated` | `'gamepad'` or `'keyboard'`, device name or `''`, false on a guessed mapping |
| `cameraTilt` | radians; the horizon line sits this far below screen centre in pitch |
| `lastContact` | latest contact event or null |

The pack does not run down (the module's battery model is off), so `volts`
only sags under load.

## Physics, for anyone who needs more

- `src/sim/sim.js`: `createSim(wasmBytes, diffText)`; `input`, `step`,
  `state`, `readInto`, `reset`, `setPose`, `rest`, `holdMotors`,
  `setAngleMode`, `setGround`, `groundContacts`, `setGravity`, `setAir`.
- `src/sim/world.js`: `clearWorld`, `addBox`, `addCapsule`, `buildWorld`,
  `addRoad`, `roadInfo`, `addVehicle`, `removeVehicle`, `setVehicleClock`,
  `readVehiclePoses`, `readContacts`, `readVehicleContacts`.
- `src/sim/flight.js`: `createFlight(sim)`; `load`, `spawn`, `advance`,
  `arm`, `disarm`, `setAngleMode`, `telemetry`, `prev`, `curr`,
  `vehiclePoses`.
- `src/config/flight.js`: gravity and air scales, crash speed, camera tilt
  and field of view, arming thresholds.
- `docs/physics-notes.md`: what the module does, its limits and surprises.

In the browser console `window.game` exposes `sim`, `flight`, `telemetry`,
`mission`, `screen`, `seed` and `startMission(seed)`.
