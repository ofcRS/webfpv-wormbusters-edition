# WebFPV: Wormbusters Edition

A browser FPV strike drone simulator. Read a strike order, launch a heavy FPV
drone over generated front-line steppe, find a moving truck, armoured carrier
or tank on the roads, and dive onto it. One drone, one attempt.

Inspired by the published FPV footage of Magyar's Birds (Птахи Мадяра), the
Ukrainian unmanned systems unit. This is a fan project. It is not affiliated
with or endorsed by Magyar's Birds or by the WebFPV project.

Built on the flight physics of
[WebFPVSimulator](https://github.com/Mathew-Harvey/WebFPVSimulator)
(Betaflight 4.5.1 compiled to WebAssembly plus a rigid-body model). The
terrain, targets, mission, picture and input code are our own. Licence:
GPL-3.0-or-later, see `LICENSE` and `NOTICE`. Design:
`docs/superpowers/specs/2026-11-24-fpv-strike-design.md`.

## Run

Needs [Bun](https://bun.sh). Nothing to build, nothing to download.

    bun run dev          # then open http://127.0.0.1:8000/ in Chrome or Safari
    bun test             # physics, input and generator tests
    bun run check:browser   # with the dev server running: loads the page in
                            # headless Chromium and flies it (needs `bun install`)

## Connect a radio

1. On the radio (EdgeTX, for example a RadioMaster Pocket) pick a model with
   no receiver bound, or switch the internal RF off.
2. Plug in the USB cable and choose **USB Joystick (HID)** on the radio.
3. Open the game and **move a stick**. A browser only shows a joystick to a
   page after it has seen it move.
4. Press **Esc**, choose **Calibrate sticks**, and follow the six steps. The
   result is saved in the browser for that radio.

A throttle stick that stays where you leave it is expected: calibration starts
with the throttle fully down.

Until it is calibrated a radio is read as channels 1 to 4 = roll, pitch,
throttle, yaw (AETR), and a standard gamepad as mode 2.

## Controls

| | Radio | Keyboard |
|---|---|---|
| Throttle | throttle stick | `W` up, `S` down, `X` cut. It stays where you leave it |
| Yaw | yaw stick | `A` / `D` |
| Pitch | pitch stick | `Arrow Up` nose down, `Arrow Down` nose up |
| Roll | roll stick | `Arrow Left` / `Arrow Right` |
| Start the motors | throttle fully down, then raise it | the same, or `Space` |
| Stop the motors | | `Space` |
| Abandon the flight (counts as a miss) | | `R` |
| Acro / Angle mode | | `M` |
| Pause menu | | `Esc` |

The motors start when the throttle is raised from the bottom. If the throttle
is not at the bottom when the drone appears, lower it first.

Keys deflect the sticks only about half way, and acro on keys is still hard:
press `M` for Angle mode, which levels itself.

`?seed=123` in the address picks the map seed. On the report screen `R`
retries the same map and `N` takes a new one.

## Layout

See the design document, `docs/interfaces.md` for the module interfaces and
`docs/physics-notes.md` for what the physics module does and does not do.
