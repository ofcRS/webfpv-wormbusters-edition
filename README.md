<p align="center">
  <img src="docs/media/hero-hunt.jpg" alt="Key art: a lone soldier in a snowed-over field looks back over his shoulder at the drone behind him" width="100%">
</p>

<h1 align="center">
  <img src="docs/media/emblem.png" alt="Wormbusters emblem" width="96"><br>
  WebFPV: Wormbusters Edition
</h1>

<p align="center">
  <b>A browser FPV strike drone simulator.</b><br>
  One man in a field. Three drones. Then his file.
</p>

Real Betaflight flight physics, a generated front-line steppe in December, and
an analog video feed that cuts to static. There is no convoy and no score.
There are one or two men, and you find them by their footprints.

It is a game against the war. It does not say so again.

Inspired by the FPV footage of Magyar's Birds (Птахи Мадяра). Fan project:
not affiliated with Magyar's Birds or WebFPV. Every person in it is invented.

> Contains killing, blood, and paperwork. You can kill a man who is
> surrendering. The game will write it down.

## A hunt

| | |
|---|---|
| ![The order](docs/media/01-order.jpg)<br>**1. The order.** A circle drawn by hand, one line of intel. | ![Search](docs/media/02-search.jpg)<br>**2. Search.** 600 to 1300 m of snow. Follow the footprints. |
| ![Thermal](docs/media/03-thermal.jpg)<br>**3. Thermal.** He is warm. The field is not. | ![Close](docs/media/04-close.jpg)<br>**4. He hears you.** He hides, runs, shoots, or swings the rifle at you. |
| ![Hands up](docs/media/05-hands-up.jpg)<br>**5. Or he gives up.** `E` takes him. `F` does not. | ![Spotter](docs/media/06-spotter.jpg)<br>**6. Static, then the spotter.** A second drone looks at what you did. If anyone is left, there is another bird. |

![The report](docs/media/07-report.jpg)
**7. The report.** One file per man, and the account.

Screenshots are from the game; for each one the drone was held in place by a
script. The banner, the emblem and the photographs in the files are generated
artwork.

## Features

- **Betaflight 4.5.1 in WebAssembly** at 1000 Hz, from
  [WebFPVSimulator](https://github.com/Mathew-Harvey/WebFPVSimulator).
- **Six kinds of hunt**: a field, a tree line, a trench, a motorcycle, a
  UAZ-452, or a T-72B3 or BTR-82A with two men riding on it. Never more than
  two people.
- **They react**: they hear the drone, hide behind trunks, dive, scatter from
  the vehicle, shoot at a drone that hovers, crawl when wounded, surrender.
- **Three birds, one world**: the next drone finds them where they went.
- **The warhead works by distance.** Near is often enough. Often it is not.
- **Thermal camera**, and now and then a poncho that nearly beats it.
- **A personnel file for every man**: where he is from, why he signed, what
  was in his pockets, and what his family received.
- **Generated steppe**, 4 x 4 km per seed: snow, stubble, bare tree lines,
  dirt roads, ruined villages, trenches, craters. Trees and houses are solid.
- **Analog picture** with a Betaflight-style display, 4:3 as in the goggles.
  Switch it off in the pause menu.
- **All sound is synthesised.** Off switch in the pause menu.
- **Radio support** with stick calibration. Tested device name: RadioMaster
  Pocket.

## Run

Needs [Bun](https://bun.sh). Runs in Chrome on macOS with a radio in USB
joystick mode or a keyboard.

    bun run dev             # open http://127.0.0.1:8000/
    bun test
    bun run check:browser   # plays whole hunts in headless Chromium

`?seed=123` picks the map and who is on it.

## Radio

1. On the radio, turn internal RF off for the model.
2. Plug in USB and choose **USB Joystick (HID)**.
3. Open the game and move a stick.
4. Press `Esc`, choose **Calibrate sticks**.

## Controls

| Action | Radio | Keyboard |
|---|---|---|
| Launch, next bird | | `Enter` |
| Throttle | stick | `W` / `S`, `X` cuts |
| Yaw | stick | `A` / `D` |
| Pitch, roll | stick | arrows |
| Arm | throttle down, then up | same, or `Space` |
| Set the warhead off | hit something | same, or `F` |
| Thermal camera | | `T` |
| Accept a surrender | | `E` |
| Acro / Angle | | `M` |
| Give this bird up; between birds, end the hunt | | `R` |
| Pause, settings | | `Esc` |

On the report: `R` retries the hunt, `N` takes a new one. If you have never
flown, press `M` for Angle mode first.

## Docs

- Design: `docs/superpowers/specs/2026-12-24-hunt-design.md` (the hunt),
  `docs/superpowers/specs/2026-11-24-fpv-strike-design.md` (flight and map)
- Module interfaces: `docs/interfaces.md`
- Physics module notes: `docs/physics-notes.md`
- Art direction: `branding/BRAND.md`

## Licence

GPL-3.0-or-later. Flight physics from WebFPVSimulator and Betaflight; see
`LICENSE` and `NOTICE`.
