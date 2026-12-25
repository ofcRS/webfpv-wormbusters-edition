# Physics module notes

What stage 1 learned about `vendor/webfpv/sim.wasm`. The contract is
`vendor/webfpv/src/native/sim_abi.h`; the solid world is `world.c` beside it.
Numbers below were measured with this build under Bun.

## Frames and time

- World: right-handed, Z up, metres. Body: x forward, y left, z up. The game
  calls +x north and +y west. `src/render/frame.js` is the only conversion to
  Three.js.
- One step is 1 ms. `sim_step(16)` and sixteen `sim_step(1)` give the same
  bits; `tests/sim.test.js` holds that through `flight.advance`.
- The module has two frames, the plant's and the world's, tied by
  `sim_world_frame`. WebFPV moves the plant origin to each spawn. We pin them
  together (`clearWorld` calls `sim_world_frame(0, 0, 0, 0)`) and place the
  drone with `sim_set_pose`, so there is one coordinate system everywhere.

## Arming

- There is no disarmed state. `sim_reset` leaves the craft **armed**, airmode
  on, motors at zero speed; the first step spins them to idle (about
  2060 RPM).
- Our stand-in: `sim.holdMotors(true)` is `sim_motor_override(-1, 0)`, all
  four motors forced to zero duty while Betaflight keeps running. Held on the
  ground for seconds and then released, the craft did not twitch.
- Armed at zero throttle on the ground it idles and stays put (moved under
  0.1 mm in 3 s).
- Game rule (`src/sim/flight.js`): after a spawn the throttle must be seen
  below 5 %, then the motors start when it passes 8 %. `flight.arm()` and
  `flight.disarm()` do it by hand (Space).
- `sim_reset` clears the motor hold, the ground plane and the input queue.
  It keeps the world's shapes, the modes (gravity, air, angle mode), and the
  **vehicle clock**. `flight.spawn` puts each back.

## Parked height

- The 5-inch hull reaches 0.033 m below its centre (`hull_hz_down` in
  `plant.c`). Parked, the centre is 0.033 m above the surface
  (`PARKED_HEIGHT`). The contact solver then lets it rest 2 mm lower.
- `sim_reset` puts the craft at the origin in free air with no ground. A
  spawn is reset, `sim_set_pose`, `sim_rest`, then the ground plane.
- `sim_set_pose` writes position and attitude only. Velocity, body rates and
  motor speeds stay; `sim_rest` zeroes velocity and rates, nothing zeroes the
  motors except a reset.

## Ground under hills

The spec's plan works and is cheap.

- `sim_set_ground` stores a unit normal, one dot product and two material
  numbers. No allocation, no search. Calling it every step costs nothing
  that can be measured.
- The plane is infinite. `src/sim/ground.js` re-aims it to the tangent of
  `terrain.heightAt` under the craft whenever the craft has moved 0.1 m in
  plan: three `heightAt` calls (centre, +0.5 m in x, +0.5 m in y). At 40 m/s
  that is 400 re-aims, 1200 `heightAt` calls a second, so `heightAt` must be
  fast and must not allocate.
- The slope is clamped to 45 degrees (`GROUND_MAX_SLOPE`). A trench wall or a
  crater rim steeper than that is flown as a 45 degree bank. A vertical wall
  needs a box.
- The plane is the tangent under the **centre** of the craft. It is exact on a
  constant slope (tested on a 10 % slope across 750 m) and wrong by the
  curvature over the craft's own 0.2 m span, which is nothing on 15 m hills.
- A plane tangent to a hillside also exists far away, where it is under or
  over the real ground. That does not matter: only the craft touches it, and
  it is re-aimed before the craft gets anywhere.
- `sim_world_support` and roofs: when the craft's centre is over a **box**
  whose top is above the ground plane there, that top replaces the plane for
  the step. Houses can be landed on with no work from us. Capsules and
  vehicles are never ground.
- `sim_world_box_z` changes one box's vertical extent in place. Not needed:
  it cannot move a box sideways, so it cannot follow the drone, and the plane
  already does.
- The module's optional ground effect (`sim_set_realism` bit 4, off here)
  reads the same plane.

## Contacts and how a crash is detected

The module never says "crash". It resolves contacts and reports them;
`src/sim/flight.js` turns the reports into events and `CRASH_SPEED` (5 m/s)
into a verdict. WebFPV does the same in its shell (a 2 m/s landing gate plus
the world report).

- **Ground plane**: `sim_ground_contacts()` is how many hull points touched
  on the last step: 4 parked on its belly, 1 on a side or on its back, 0 in
  the air. It carries no speed. We emit a `ground` event when the count goes
  from 0 to non-zero, with the craft's speed **before** that step. It is the
  whole speed, not the vertical part, so skimming in at 20 m/s is a crash. A
  bounce gives a second event.
- **Boxes and capsules**: `sim_world_report` accumulates since the last read
  and clears: steps in contact, largest closing speed, the shape index of
  the hardest hit, its normal, and the box acting as ground. We read it every
  step and emit when a contact begins. Shape indices are upload order;
  `uploadWorld` returns the table back to `tree` / `house` and the index in
  the terrain arrays.
- A landing on a roof arrives as a ground contact (through the support box),
  and we label it `house`.
- **Vehicles**: `sim_world_vehicle_contacts` returns the **last step's**
  contacts only, each with the slot, the part (hull, lens, prop), the world
  point, the normal and the vehicle's surface velocity there. It must be read
  after every step or a hit is missed. The event carries the point in the
  vehicle's own frame (`local.along`, `.across`, `.up`), which is "where on
  the vehicle".
- A vehicle also shows in `sim_world_report` as shape `-2 - slot`. We take
  vehicles from the contact list and ignore that entry.
- Reading all three costs three small calls per step and no allocation while
  nothing touches. Without shapes or vehicles only the ground count is read.
- The craft does not break: the module has no damage model. After a hit it
  bounces and tumbles, and props touching a solid lose rotor speed for a
  moment. Ending the flight is the mission's job.

## Heavy feel

`sim_set_gravity` scales weight only. Thrust, mass and inertia do not change,
so the craft rotates exactly as before. Measured hover throttle, free air:

| gravity | hover throttle | climb rate 1 s after full throttle |
|---|---|---|
| 1.0 | 27 % | 28.6 m/s |
| 1.3 | 31 % | 27.6 m/s |
| 1.5 | 34 % | 26.9 m/s |
| 1.6 | 35 % | (in use) |
| 1.7 | 36 % | 26.2 m/s |
| 2.0 | 40 % | 25.2 m/s |

- The craft stays very powerful at any setting. Gravity cannot make it
  sluggish; only a rebuilt airframe can.
- The cost: it also falls at that multiple of g. At 1.6 a dive gains speed
  60 % faster than a real one. That is why the first guess is 1.6 and not 2.
- `sim_set_air` scales drag, 0.5 to 2.0. We use 0.8: less drag for the same
  mass reads as more mass, the craft carries further with the sticks centred.
- Both refuse values outside their range instead of clamping, and both
  survive reset and init.
- Not used and available: `sim_set_motor_kv` (0.8 to 1.2) would cut power by
  up to 20 %; `sim_set_realism` adds a pack that runs down.

## Rates and input

- Rates are Betaflight's. The vendored tune sets no rate profile on purpose;
  `src/config/rates.js` appends one as CLI text to the diff handed to
  `sim_init`. JavaScript sends raw sticks: roll, pitch, yaw -1..+1 (right,
  nose up, right) and throttle 0..1.
- `sim_input` takes a timestamp on the simulated clock, non-decreasing,
  starting again at 0 after a reset. A sample is consumed by the step its
  time falls in, and each one is an RC frame to Betaflight's feedforward and
  smoothing. We send 250 a second (`RC_HZ`), one every fourth step, like
  WebFPV. The queue holds 8192 samples; a sample per step is the most that
  is safe.
- The module keeps the last sample, so sticks need not be resent to hold.

## Roads and vehicles

- A road is a polyline of x y z points. The module cuts long segments to 1 m
  itself. It **refuses** a road with a point that turns more than 30 degrees
  in plan, a fold back, a segment under 1 cm, or more than 8192 points given.
  At most 16 roads and 16384 points in total after cutting: 4 km of road is
  4000 points, so sixteen 1 km roads fit and sixteen 2 km roads do not.
- A vehicle's pose is a pure function of the vehicle clock. An open road is
  driven out and back for ever (not checked here: what the turn at an end
  looks like). It slows for bends by its lateral acceleration limit.
- The body is an upright box on the road point under its centre. It takes the
  road's height but does not pitch or roll with the slope.
- The clock is advanced by `sim_step`, also while the drone is held on the
  ground, and is **not** reset by `sim_reset`. `flight.spawn` sets it to 0,
  except with `keepWorld`, when the vehicle goes on from where it is. A
  vehicle that has stopped is seated where it stands with its clock held.
- Poses read after a step are the poses the next step's contacts use: what
  is drawn is what is hit.

## Limits

- 49152 shapes. Boxes are axis aligned; there is no rotated box. A rotated
  house needs several boxes or a capsule.
- The collision grid has at most 262144 cells and starts at 8 m cells. A
  4 km map gets 8 m cells (500 x 500). `sim_world_build` fails only when the
  shape-in-cell entries pass 1048576, which needs very large boxes.
- 64 mover slots, shared by vehicles and plain moving boxes.
- 96 vehicle contacts kept per step.
- One ground plane, one craft.

## Determinism

- Same inputs, same bits, across runs and across how steps are batched. The
  module uses its own libm.
- Our additions use JavaScript `Math.sqrt` (exact by IEEE 754) for the ground
  normal, and `Math.cos` / `Math.sin` once per spawn for the yaw quaternion.
  The last two are not specified to the bit across engines, so a run is
  repeatable in one browser but a spawn yaw other than 0 may differ in the
  last bit between Chrome and Safari. Nothing depends on that today.
- `terrain.heightAt` feeds the ground plane, so it is part of the physics:
  if it uses `Math.sin` or similar, the same caveat applies to it.
