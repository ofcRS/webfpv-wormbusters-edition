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
ten sorties show you how, one thing at a time. Six more are beside the point:
a birthday on a truck, a stolen bathtub, a tank in a garden shed.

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
| ![Spotter](docs/media/07-spotter.jpg)<br>**7. Static, then the spotter.** A second drone saw it from the side, and looks at what you did. Then you have the next bird. | ![The report](docs/media/08-report.jpg)<br>**8. The report.** One file per man, and the account. |

![The order of an open hunt](docs/media/09-open-hunt.jpg)
**After the ten, the open hunt.** A new map every time, a circle drawn by hand.

Screenshots are from the game; for most of them the drone was held in place by
a script. The banner, the emblem and the photographs on the papers are generated
artwork. Nobody in them exists.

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

## The specials

![The six specials, as the second drone saw them](docs/media/10-specials.jpg)

The second strip on the start screen. Pick any of them, whenever you like. A
minute or two each, four birds, and none of them changes the ladder.

| Special | What is there |
|---|---|
| Works outing | Eighteen men on an open truck. One of them is forty today. There is cake |
| Removal firm | Everything one village owned, on one truck. Please see that it is not delivered |
| Garden shed | Somebody has built a shed round a tank. The back was left open, for the air |
| Air army | Nine tanks have arrived by post. One is not made of rubber |
| The town is taken | They are filming it on a roof. Nobody lives there. Spoil the take |
| Parade | A parade of the whole army. It has one tank, and that is older than the general |

## Settings

On the start screen and in the pause menu. None of them is called easy.

| | | |
|---|---|---|
| **Flight** | angle, acro | `angle` levels itself. `acro` does what the sticks say. Whoever flies with a calibrated radio starts in `acro` |
| **Help** | as needed, always, none | an arrow, brackets, a circle, key prompts, and a second operator who is not impressed. As needed: less with every sortie, more when you are lost |
| **Pace** | quick, real | `quick` starts in the air near him, and the next bird is up a second after the last. `real` starts on the ground, up to 1300 m away |

`acro`, `none` and `real` together are the simulator without any of it.

In the pause menu besides: the last picture of him, held or cut; limbs, come off
or stay on; the analog picture, the camera angle, and the sound.
Why it is built this way: `docs/design-notes.md`.

## Features

- **Betaflight 4.5.1 in WebAssembly** at 1000 Hz, from
  [WebFPVSimulator](https://github.com/Mathew-Harvey/WebFPVSimulator).
- **Ten sorties that teach one thing each**, six specials that teach nothing,
  and an open hunt that follows how well you do.
- **Seven kinds of open hunt**: a field, a tree line, a trench, an empty town, a
  motorcycle, a UAZ-452, or a T-72B3 or BTR-82A with two men riding on it. One
  or two men each. The truck with eighteen is a special.
- **Things that break**: washing machines, a piano, gas bottles, a flag, a shed
  plank by plank. The report has the inventory.
- **Models made in Blender** from scripts (`branding/models`), read by a
  small loader of our own. One that is missing is drawn from code.
- **They react**: they hear the drone, hide behind trunks, dive, put
  their foot down when driven, shoot at a drone that hovers, crawl when wounded, surrender.
- **Several birds, one world**: the next drone finds them where they went.
- **The warhead works by distance.** Near is often enough. Often it is not.
- **Thermal camera**, and now and then a poncho that nearly beats it.
- **Night vision**, and nights that need it: about one open hunt in three, once
  you have cleared one. Thermal finds him; night vision shows what he stands in.
- **The last picture of him**: it stands still for a moment before the static, and
  is then pinned to his file. A switch in the pause menu cuts it.
- **The hit from a moment before**: the second drone watches the bird come in.
- **A direct hit takes limbs off.** Another switch leaves them on.
- **A personnel file for every man**: where he is from, why he signed, what
  was in his pockets, and what his family received. More than two, and the rest
  get a line each.
- **Generated steppe**, 4 x 4 km per seed: snow, stubble, bare tree lines,
  dirt roads, ruined villages, trenches, craters, and an empty town of concrete
  blocks. Trees and houses are solid.
- **Analog picture** with a Betaflight-style display, 4:3 as in the goggles.
  Switch it off in the pause menu.
- **All sound is synthesised**, the ticking that quickens as you get near him
  included. Off switch in the pause menu.
- **Radio support** with stick calibration, and any switch or button for
  everything else. Tested device name: RadioMaster Pocket.
- **On a phone** with two thumbs: floating sticks as on a radio, in mode 2. It
  can go on the home screen, and plays without a network from there.
- **Three languages**: Ukrainian, Russian and English. The flag in the corner is
  the button. The men shout in Russian in all of them.

## Run

Play it at [shck.dev/wormbuster](https://shck.dev/wormbuster/), or run it yourself.
Needs [Bun](https://bun.sh). Runs in Chrome on macOS with a radio in USB
joystick mode or a keyboard, and on a phone held sideways.

    bun run dev             # open http://127.0.0.1:8000/
    bun test
    bun run check:browser   # plays the start, whole hunts and the specials in headless Chromium
    PARTS=specials bun run check:browser   # one part of that, or several with commas
    bun scripts/build-site.js <folder>   # the game as static files, for any web server

That folder also has what makes the game work without a network (`sw.js`), and
nothing outside it is touched. `bun run dev` has no such thing: a reload always shows
the files on disk.

To publish a new version, build into `public/wormbuster` of the `shck.dev`
repository, commit and push there. Building over the last version keeps its
files for pages that are still open.

`?seed=123` opens the open hunt on that map.

## Radio

1. On the radio, turn internal RF off for the model.
2. Plug in USB and choose **USB Joystick (HID)**.
3. Open the game and move a stick.
4. Press `Esc`, choose **Calibrate sticks**. From then on a bird flown with
   the radio is in `acro`, and one flown from the keyboard in `angle`, unless
   you have picked a flight mode yourself.

5. Choose **Switches** on the start screen or in the pause menu. Click `SET`
   beside a line, then flip the switch or press the button it should be. One
   switch with three positions can be day, thermal and night vision.

Unplug the radio in the air and the game pauses.

At quick pace the drone hangs at hover throttle until you move a stick. The
throttle works from there at once, wherever its stick lies.

**A switch that does nothing** is not being sent. An EdgeTX radio sends its
channels, not its switches, and **a new model has only four of them: the
sticks**. The game says so when it sees such a radio. On the radio:

1. Press `MDL` and page to **MIXES**.
2. Go to `CH5` and press the wheel for a new line.
3. Stand on **Source** and flip the switch. It writes itself in.
4. The same with `CH6`, `CH7` and `CH8` for the others. Up to 32 are free.

A switch that is already on when a bird goes up does nothing until it has been
off and on again. No bird goes off because of a switch somebody forgot.

A gamepad the browser knows has all of it set from the start: `A` sets it off,
`B` takes a prisoner, `X` is thermal, `Y` night vision, Start goes on, Back gives
the bird up.

Browsers start sound only after a key or a click. Touch one of the two once.

## Phone

Hold it sideways. The middle of each stick is wherever the thumb lands: left is
throttle and yaw, right is pitch and roll. The throttle stays where you leave it, as on
a radio, and nothing holds the height for you. The buttons are in the black bars: pause,
flight mode, give it up, thermal, and night vision when it is dark. The big one on the
right sets it off. When somebody has his hands up, the big one on the left takes him.

A call, a turned phone or another page pauses the game, and it goes on when a thumb
lands. On an iPhone, Share, then **Add to Home Screen** gives it the whole screen;
elsewhere FLY does. A phone that cannot keep up gets a coarser picture between two
birds. A radio or a keyboard on the phone hides the sticks, and a touch brings them back.

## Controls

| Action | Radio | Keyboard | Thumbs |
|---|---|---|---|
| Fly, next bird, next sortie | switch: go on | `Enter` | the red button |
| Throttle | stick | `W` / `S`, `X` cuts | left, up and down |
| Yaw | stick | `A` / `D` | left, sideways |
| Pitch, roll | stick | arrows | right |
| Arm (real pace only) | throttle down, then up | same, or `Space` | throttle up |
| Set the warhead off | hit something, or a switch | hit something, or `F` | hit something, or the big button |
| Thermal camera | switch | `T` | button |
| Night vision | switch | `N` | button, when it is dark |
| Accept a surrender | switch | `E` | button |
| Angle / Acro | | `M` | button |
| Give this bird up | switch | `R` | button |
| At real pace between birds, end the hunt | | `R` | button |
| Enough of the spotter's view (quick pace) | switch: go on | any flight key, `Enter`, or a click | a tap |
| Pause, settings | | `Esc` | button |

A switch does nothing until you have set it, see **Radio** above.

On the report: `Enter` is the red button, `R` flies the same one again, `O` opens
the files, `N` goes on without clearing it when that is offered. If you have never flown: in the
first two sorties the up arrow is all you need. After that, tap `W` or `S` to
stay at a height. At quick pace a bird that flies off for good is written off
by itself.

## Docs

- Why the start works as it does: `docs/design-notes.md`
- Design: `docs/superpowers/specs/2026-12-25-gentle-start-design.md` (the
  ladder, help and pace), `docs/superpowers/specs/2026-12-24-hunt-design.md` (the hunt),
  `docs/superpowers/specs/2026-12-26-controls-night-languages-replay-design.md`
  (switches, night vision, the replay, languages),
  `docs/superpowers/specs/2026-12-27-impact-crowds-less-text-design.md`
  (the last picture, crowds, vehicles that are driven, fewer words, the specials),
  `docs/superpowers/specs/2026-11-24-fpv-strike-design.md` (flight and map)
- Module interfaces: `docs/interfaces.md`
- Physics module notes: `docs/physics-notes.md`
- Art direction: `branding/BRAND.md`

## Licence

GPL-3.0-or-later. Flight physics from WebFPVSimulator and Betaflight; see
`LICENSE` and `NOTICE`.
