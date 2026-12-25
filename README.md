<p align="center">
  <img src="docs/media/hero-hunt.jpg" alt="Key art: a lone soldier in a snowed-over field looks back over his shoulder at the drone behind him" width="100%">
</p>

<h1 align="center">
  <img src="docs/media/emblem.png" alt="Wormbusters emblem" width="96"><br>
  WebFPV: Wormbusters Edition
</h1>

<p align="center">
  <b>A browser FPV strike drone simulator.</b><br>
  One key and you are flying. First a washing machine. Then a man, and his file.
</p>

Real Betaflight flight physics, a generated front-line steppe in December, and
an analog video feed that cuts to static. There is no convoy and no score.
There are one or two men, and you find them by their footprints. The first
ten sorties show you how, one thing at a time.

It is a game against the war. It does not say so again.

Inspired by the FPV footage of Magyar's Birds (Птахи Мадяра). Fan project:
not affiliated with Magyar's Birds or WebFPV. Every person in it is invented.

> Contains killing, blood, and paperwork. You can kill a man who is
> surrendering. The game will write it down.

## A sortie

| | |
|---|---|
| ![The start screen](docs/media/01-start.jpg)<br>**1. Enter.** The drone already hangs in the air behind the paper. It waits until you touch a key. | ![The first target](docs/media/02-first-target.jpg)<br>**2. White goods.** Something to hit that has no mother. |
| ![Footprints](docs/media/03-footprints.jpg)<br>**3. Footprints.** They lead to him. He hears you at the end of them. | ![Thermal](docs/media/04-thermal.jpg)<br>**4. Thermal.** He is somewhere in the circle, and he is warm. |
| ![Hands up](docs/media/05-hands-up.jpg)<br>**5. Or he gives up.** `E` takes him. `F` does not. | ![Armour](docs/media/06-armour.jpg)<br>**6. Forty-six tonnes.** Thick at the front. The men got off. |
| ![Spotter](docs/media/07-spotter.jpg)<br>**7. Static, then the spotter.** A second drone looks at what you did. Then you have the next bird. | ![The report](docs/media/08-report.jpg)<br>**8. The report.** One file per man, and the account. |

![The order of an open hunt](docs/media/09-open-hunt.jpg)
**After the ten, the open hunt.** A new map every time, a circle drawn by hand.

Screenshots are from the game; for most of them the drone was held in place by
a script. The banner, the emblem and the photographs in the files are generated
artwork.

## The ladder

| | Sortie | New |
|---|---|---|
| 1 | White goods | flying, and hitting something |
| 2 | Man, standing | a person |
| 3 | Size 43 | footprints |
| 4 | Body heat | the thermal camera |
| 5 | Hands | he may give up |
| 6 | Plus one | another one |
| 7 | Good eyesight | he shoots; do not hover |
| 8 | Two up | something that moves |
| 9 | Delivery van | a vehicle, then whoever gets out |
| 10 | Forty-six tonnes | the soft part of a tank |

Any of them can be picked at any time from the strip on the start screen, and
one you have failed three times in a row can be skipped. Then comes the open
hunt, for ever: any kind of hunt, four birds, and three once you are good at
it. It gets harder with every one you clear and easier when you fail.

## Settings

On the start screen and in the pause menu. None of them is called easy.

| | | |
|---|---|---|
| **Flight** | angle, acro | `angle` levels itself. `acro` does what the sticks say. Whoever flies with a calibrated radio starts in `acro` |
| **Help** | as needed, always, none | an arrow, brackets, a circle, key prompts, and a second operator who is not impressed. As needed: less with every sortie, more when you are lost |
| **Pace** | quick, real | `quick` starts in the air near him, and the next bird is up a second after the last. `real` starts on the ground, up to 1300 m away |

`acro`, `none` and `real` together are the simulator without any of it.
Why it is built this way: `docs/design-notes.md`.

## Features

- **Betaflight 4.5.1 in WebAssembly** at 1000 Hz, from
  [WebFPVSimulator](https://github.com/Mathew-Harvey/WebFPVSimulator).
- **Ten sorties that teach one thing each**, then an open hunt that follows
  how well you do.
- **Six kinds of hunt**: a field, a tree line, a trench, a motorcycle, a
  UAZ-452, or a T-72B3 or BTR-82A with two men riding on it. Never more than
  two people.
- **Models made in Blender** from scripts (`branding/models`), read by a
  small loader of our own. One that is missing is drawn from code.
- **They react**: they hear the drone, hide behind trunks, dive, scatter from
  the vehicle, shoot at a drone that hovers, crawl when wounded, surrender.
- **Several birds, one world**: the next drone finds them where they went.
- **The warhead works by distance.** Near is often enough. Often it is not.
- **Thermal camera**, and now and then a poncho that nearly beats it.
- **A personnel file for every man**: where he is from, why he signed, what
  was in his pockets, and what his family received.
- **Generated steppe**, 4 x 4 km per seed: snow, stubble, bare tree lines,
  dirt roads, ruined villages, trenches, craters. Trees and houses are solid.
- **Analog picture** with a Betaflight-style display, 4:3 as in the goggles.
  Switch it off in the pause menu.
- **All sound is synthesised**, the ticking that quickens as you get near him
  included. Off switch in the pause menu.
- **Radio support** with stick calibration. Tested device name: RadioMaster
  Pocket.

## Run

Needs [Bun](https://bun.sh). Runs in Chrome on macOS with a radio in USB
joystick mode or a keyboard.

    bun run dev             # open http://127.0.0.1:8000/
    bun test
    bun run check:browser   # plays the start and whole hunts in headless Chromium

`?seed=123` opens the open hunt on that map.

## Radio

1. On the radio, turn internal RF off for the model.
2. Plug in USB and choose **USB Joystick (HID)**.
3. Open the game and move a stick.
4. Press `Esc`, choose **Calibrate sticks**. From then on a bird flown with
   the radio is in `acro`, and one flown from the keyboard in `angle`, unless
   you have picked a flight mode yourself.

At quick pace the drone hangs at hover throttle until your throttle stick has
come up to meet it.

## Controls

| Action | Radio | Keyboard |
|---|---|---|
| Fly, next sortie | | `Enter` |
| Throttle | stick | `W` / `S`, `X` cuts |
| Yaw | stick | `A` / `D` |
| Pitch, roll | stick | arrows |
| Arm (real pace only) | throttle down, then up | same, or `Space` |
| Set the warhead off | hit something | same, or `F` |
| Thermal camera | | `T` |
| Accept a surrender | | `E` |
| Angle / Acro | | `M` |
| Give this bird up; at real pace between birds, end the hunt | | `R` |
| Enough of the spotter's view (quick pace) | | any flight key, `Enter`, or a click |
| Pause, settings | | `Esc` |

On the report: `Enter` is the red button, `R` flies the same one again, `N` goes
on without clearing it when that is offered. If you have never flown: in the
first two sorties the up arrow is all you need. After that, tap `W` or `S` to
stay at a height. At quick pace a bird that flies off for good is written off
by itself.

## Docs

- Why the start works as it does: `docs/design-notes.md`
- Design: `docs/superpowers/specs/2026-12-25-gentle-start-design.md` (the
  ladder, help and pace), `docs/superpowers/specs/2026-12-24-hunt-design.md` (the hunt),
  `docs/superpowers/specs/2026-11-24-fpv-strike-design.md` (flight and map)
- Module interfaces: `docs/interfaces.md`
- Physics module notes: `docs/physics-notes.md`
- Art direction: `branding/BRAND.md`

## Licence

GPL-3.0-or-later. Flight physics from WebFPVSimulator and Betaflight; see
`LICENSE` and `NOTICE`.
