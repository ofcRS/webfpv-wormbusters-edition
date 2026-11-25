<p align="center">
  <img src="docs/media/hero.jpg" alt="Key art: an FPV strike drone chasing a truck down a muddy road" width="100%">
</p>

<h1 align="center">
  <img src="docs/media/emblem.png" alt="Wormbusters emblem" width="96"><br>
  WebFPV: Wormbusters Edition
</h1>

<p align="center">
  <b>A browser FPV strike drone simulator.</b><br>
  Read the order. Find the convoy. One drone, one attempt.
</p>

Real Betaflight flight physics, a generated front-line steppe, and an analog
video feed that cuts to static on impact. Runs in Chrome on macOS with a
radio in USB joystick mode or a keyboard.

Inspired by the FPV footage of Magyar's Birds (Птахи Мадяра). Fan project:
not affiliated with Magyar's Birds or WebFPV.

## A mission

| | |
|---|---|
| ![Strike order](docs/media/01-strike-order.jpg)<br>**1. Strike order.** Map, launch point, target area. | ![Search](docs/media/02-search.jpg)<br>**2. Search.** Fly 1 to 3 km over fields and tree lines. |
| ![Target acquired](docs/media/03-target-acquired.jpg)<br>**3. Target acquired.** A convoy on the road. | ![Dive](docs/media/04-dive.jpg)<br>**4. Dive.** Acro mode, full commitment. |
| ![Signal lost](docs/media/05-signal-lost.jpg)<br>**5. Signal lost.** Contact ends the feed. | ![Strike report](docs/media/06-strike-report.jpg)<br>**6. Strike report.** Where you hit and what it did. |

Screenshots are from the game, seed 3. The banner and emblem are generated
artwork, not gameplay.

## Features

- **Betaflight 4.5.1 in WebAssembly** at 1000 Hz, from
  [WebFPVSimulator](https://github.com/Mathew-Harvey/WebFPVSimulator).
- **Generated steppe**, 4 x 4 km per seed: fields, tree lines, dirt roads,
  villages, trenches, craters. Trees and houses are solid.
- **Targets**: truck, armoured carrier, tank. Alone or in convoys of 2 to 4.
- **Damage by hit location**: a tank dies to the engine deck, not the glacis.
- **Analog picture** with a Betaflight-style display. Switch it off in the
  pause menu.
- **Radio support** with stick calibration. Tested device name: RadioMaster
  Pocket.

## Run

Needs [Bun](https://bun.sh).

    bun run dev     # open http://127.0.0.1:8000/
    bun test

`?seed=123` picks the map.

## Radio

1. On the radio, turn internal RF off for the model.
2. Plug in USB and choose **USB Joystick (HID)**.
3. Open the game and move a stick.
4. Press `Esc`, choose **Calibrate sticks**.

## Controls

| Action | Radio | Keyboard |
|---|---|---|
| Throttle | stick | `W` / `S`, `X` cuts |
| Yaw | stick | `A` / `D` |
| Pitch, roll | stick | arrows |
| Arm | throttle down, then up | same, or `Space` |
| Acro / Angle | | `M` |
| Abandon flight | | `R` |
| Pause, settings | | `Esc` |

On the report screen: `R` retries the map, `N` takes a new one.

## Docs

- Design: `docs/superpowers/specs/2026-11-24-fpv-strike-design.md`
- Module interfaces: `docs/interfaces.md`
- Physics module notes: `docs/physics-notes.md`

## Licence

GPL-3.0-or-later. Flight physics from WebFPVSimulator and Betaflight; see
`LICENSE` and `NOTICE`.

<p align="center">
  <img src="docs/media/art-dive.jpg" alt="Concept art: the view from a diving FPV drone above a tank" width="100%"><br>
  <sub>Concept art.</sub>
</p>
