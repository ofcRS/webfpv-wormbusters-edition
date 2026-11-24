# FPV Strike Sim: design

Date: 2026-11-24. Status: approved by the owner for implementation.

## Goal

A browser game for macOS (Chrome, Safari) where the player flies a heavy FPV
drone in acro mode over generated front-line steppe, finds a moving vehicle,
and dives onto it. Inspiration: published FPV strike footage. Version one is
one mission type, played alone, with a RadioMaster radio in USB joystick mode
or the keyboard.

Out of scope for version one: Mavic spotter and bomber drones, signal loss
and jamming, battery range, enemies firing back, multiplayer, a campaign.

## Licence

GPL-3.0-or-later, public source. The flight physics is WebFPVSimulator's
`sim.wasm` (Betaflight 4.5.1 compiled to WebAssembly plus a rigid-body
plant), which is GPLv3. We ship its corresponding source (`src/native`,
`patches`, the build script, the upstream commit hash) and a NOTICE file.

## Stack

- Plain JavaScript ES modules, no bundler, no TypeScript.
- Three.js loaded through an import map, pinned version, vendored locally so
  the game runs offline.
- Bun for the dev server (`bun run dev`) and tests (`bun test`).
- No physics engine besides `sim.wasm`.

## Rules that hold everywhere

- Physics is Z-up, right-handed, SI units. Three.js is Y-up. The conversion
  happens in exactly one module (`src/render/frame.js`).
- Physics runs at a fixed 1000 Hz step from an accumulator. The frame delta
  never reaches the integrator. Rendering interpolates between two states.
- World generation is deterministic from a seed. No `Math.random()` in
  `src/world`, `src/targets` or `src/mission`; use the seeded generator in
  `src/util/rng.js`.
- Generation and game logic are pure data modules that run under Bun with no
  browser. Three.js is imported only under `src/render`.
- Each file has one job and stays small enough to read in one sitting.

## Layout

    index.html
    package.json
    LICENSE, NOTICE
    vendor/webfpv/        sim.wasm, native source, patches, default diff
    vendor/three/         pinned Three.js build
    scripts/serve.js      Bun dev server
    src/main.js           boot, game loop, screen state machine
    src/util/rng.js       seeded random numbers
    src/sim/sim.js        load sim.wasm, wrap the ABI, 1 kHz stepping
    src/sim/world.js      upload colliders, roads and vehicles to the module
    src/input/            gamepad, keyboard, calibration, stored mapping
    src/world/            terrain data: heights, fields, roads, trees, houses
    src/targets/          vehicle types and convoy placement
    src/mission/          mission state: briefing, flight, impact, result
    src/render/           scene, terrain meshes, vehicles, camera, video look
    src/ui/               menus, briefing map, result screen, on-screen display
    tests/                bun tests

## Part one: flight

- `src/sim/sim.js` loads `vendor/webfpv/sim.wasm`, runs `sim_init` with the
  default Betaflight diff, and exposes `input`, `step`, `state`, `reset`,
  `setPose`. The state is decoded into a plain object: time, position,
  velocity, attitude quaternion, body rates, motor RPM, voltage, current.
- Airframe: the module's 5-inch airframe. A strike drone carries a payload,
  so the game makes it feel heavier with the module's own settings (gravity
  and air), tuned by flying. A true 7-inch airframe needs a rebuild of the
  module with Emscripten and is a later step.
- Flight mode: acro by default, Angle available in settings.
- Input: Gamepad API and keyboard. A calibration screen records which axis
  is roll, pitch, yaw and throttle, its direction, and its centre and end
  points. The mapping is stored in `localStorage` per device id. We write
  this ourselves and keep it small; WebFPV's input code is tied to its own
  menus.
- Camera: fixed to the drone, tilted up 30 degrees by default (setting),
  wide field of view.

## Part two: world and mission

Terrain
- Map 4 x 4 km from a seed. Gentle hills, at most about 15 m.
- Patchwork fields, tree lines on field edges, dirt roads, one or two
  villages, trench lines, craters.
- Trees and houses are solid and are uploaded to the physics module as
  capsules and boxes within its limits (49152 shapes).
- Ground under hills: the module has one ground plane. Each step the game
  re-aims that plane to the terrain surface under the drone.

Targets
- Truck, armoured carrier, tank. They differ in size and speed.
- They drive along the generated roads. The physics module moves them
  (`sim_world_road`, `sim_world_vehicle`), so each run repeats exactly.
- Roads bend at most 30 degrees per point, which is the module's limit. At
  most 16 roads.

Mission flow
1. Briefing: top-down map with the launch point and a rough target area.
2. Launch, fly 1 to 3 km, find the vehicle.
3. Dive onto it. One drone, one attempt.
4. Impact: the picture cuts to static.
5. Result: hit or miss, where on the vehicle, impact speed, flight time.
   Retry with the same seed or take a new one.

A hit is contact between the drone and a vehicle. Any other contact above a
crash speed, with a tree, a house or the ground, ends the flight as a miss.

## Part three: picture and display

- Analog video look as one post-processing pass: lower resolution, slight
  blur, chroma bleed, noise, scan lines, lens distortion and vignette.
  Static on impact. A setting turns it off.
- On-screen display in the Betaflight style: flight time, pack voltage,
  throttle, speed, altitude, a centre crosshair, an artificial horizon line.
  Drawn as monospace text over the picture.
- Look: muted late-autumn steppe, overcast sky, distance haze. Simple flat
  shaded shapes; no downloaded art.

## Testing

- `bun test` covers: the module loads and hovers; the same inputs give the
  same state bit for bit; terrain generation is the same for the same seed
  and stays inside the module's limits; roads obey the bend limit; a drone
  dropped onto a vehicle registers a hit; the mission state machine.
- Browser check by hand and by an automated page load with no console
  errors.

## Build order

1. Foundation: project, vendored physics, sim wrapper, input and
   calibration, a flat test field, camera. The drone flies.
2. In parallel: terrain; targets and mission; video look and display.
3. Integration and a full mission flown end to end.
