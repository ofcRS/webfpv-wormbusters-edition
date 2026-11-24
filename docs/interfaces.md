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
| Targets and mission | `src/targets/targets.js`, `src/mission/mission.js`, `src/render/vehicles.js`, `src/ui/briefing.js`, `src/ui/result.js` | more files in `src/targets`, `src/mission` |
| Video look and display | `src/render/videolook.js`, `src/ui/osd.js`, sky/fog/light in `src/render/scene.js` | shaders under `src/render` |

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
      mission.dispatch({type: 'frame', time, telemetry})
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
ribbon is transparent with a polygon offset and does not write depth. Sky colour, fog and
lights live in `src/render/scene.js` (`SKY`, `FOG_NEAR`, `FOG_FAR`); the
camera's far plane is 7000 m and its near plane 0.03 m.

## Targets: `src/targets/targets.js`

    VEHICLE_TYPES = { truck, apc, tank }     // { length, width, height, clearance, speed }

    placeTargets(terrain, seed) -> [{
      type,                 // key of VEHICLE_TYPES
      road,                 // index into terrain.roads
      startDistance,        // metres along the road at time 0
      speed,                // top speed, m/s, 0.1..100
      length, width, height, clearance,     // metres
    }]

Array index = physics vehicle slot, at most 64. The physics drives them, out
and back along an open road, slowing for bends. Positions come back each
frame in `flight.vehiclePoses[i]`:

    { on, x, y, z, hx, hy, speed, distance, vx, vy, vz, yawRate }

`x, y, z` is the road point under the body's centre, `hx, hy` the unit
heading. The body box is `length` along the heading, `width` across,
`height` tall, starting `clearance` above that point, always upright.

To know where a vehicle is before any physics runs (for the briefing map),
use the road points and `startDistance`; `roadInfo(sim, i)` in
`src/sim/world.js` gives the module's own road length.

## Vehicle meshes: `src/render/vehicles.js`

    createVehicleMeshes(vehicles) -> { group, update(poses) }

`update(flight.vehiclePoses)` every frame. Build each model nose along
Three.js -z, standing on y = 0, and place it with `simPosToThree(pose.x,
pose.y, pose.z, mesh.position)` and `simHeadingToThree(pose.hx, pose.hy,
mesh.quaternion)`. The stub already does this with plain boxes.

## Mission: `src/mission/mission.js`

    createMission({ seed, terrain, targets }) -> {
      state,          // 'briefing' | 'flying' | 'impact' | 'result'
      launch,         // { x, y, yaw }   yaw radians, counter-clockwise from +x
      targetArea,     // { x, y, radius } | null
      result,         // null, then { hit, vehicle, type, where, impactSpeed, flightTime }
      dispatch(event) -> state,
    }

Events:

| Event | When |
|---|---|
| `{ type: 'launch' }` | the player accepted the briefing |
| `{ type: 'frame', time, telemetry }` | every rendered frame in `flying` and `impact`; `time` is unpaused seconds |
| `{ type: 'contact', ... }` | from the physics, only in `flying` |

What `main.js` does per state: `briefing` shows `src/ui/briefing.js`;
`flying` runs the physics; `impact` stops the physics (the step that made
the contact is the last one) and calls `videoLook.setStatic(1)`; `result`
shows `src/ui/result.js`. To hold the static for a second, leave `impact`
from a `frame` event once `time` has advanced enough. `R` while flying
respawns at `mission.launch` without telling the mission: decide whether the
real mission should allow that (the `KeyR` branch in `main.js` is the place).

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
to ignore. `tests/world.test.js` drops a drone on a moving truck and reads
this event; copy it for the mission's own hit test.

A mission test needs no browser:

    const flight = createFlight(await loadTestSim());   // tests/helpers.js
    flight.load(terrain, targets);
    flight.spawn(mission.launch);
    flight.advance(steps, sticks, (ev) => mission.dispatch(ev) !== 'flying');

## Briefing and result screens: `src/ui/briefing.js`, `src/ui/result.js`

    createBriefing(container) -> { show({ mission, terrain, targets, seed, onLaunch }), hide() }
    createResult(container)   -> { show({ result, seed, onRetry, onNewSeed }), hide() }

`container` is `#screens`. `src/ui/dom.js` has `el` and `makeScreen`;
`styles.css` has the `.screen` / `.panel` look. `main.js` also binds Enter
(launch), R (retry) and N (new seed).

## Video look: `src/render/videolook.js`

    createVideoLook(renderer) -> {
      render(scene, camera, timeSeconds),
      setStatic(amount),        // 0..1
      setSize(width, height),   // CSS pixels; the renderer's pixel ratio is min(dpr, 2)
      setEnabled(on),
    }

`main.js` calls `render` once per frame and nothing else draws. `setEnabled`
is not called yet: a settings screen is a `HOOK`.

## OSD: `src/ui/osd.js`

    createOsd(container) -> { update(telemetry), setVisible(on) }

`container` is `#osd`, a fixed full-window layer over the canvas that ignores
the pointer. Telemetry, reused object, do not keep references to it:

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
