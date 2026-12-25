# Gentle start: design and build contract

> Status: built, except assisted flight and the `Space` lock (section 2). The
> default is Angle mode. `docs/design-notes.md` says what shipped.

The hunt is good and its first ten minutes are not. The owner flew five or six
birds and never found anybody, and wants no waiting by default. This changes
how the game begins, how it gets harder, and how fast it moves. The hunt
itself (`2026-12-24-hunt-design.md`) and its tone stay.

## What the player said

- "I tried to find a target for five or six tries and didn't get it."
- More gradual and friendlier at the start, more challenging as you go.
- "I don't like the delay... I'd like to just have fun at the beginning. Maybe
  there should be a toggle for it, but by default it just doesn't work for me."

"The delay" is read as every wait between wanting to fly at a man and flying at
him: the 600 to 1300 m way out, arming on the ground, the static, the six
seconds of spotter view, the slip of paper. The game has no added control lag.
One setting, **Pace**, holds them all: `quick` (default) or `real`.

## What the sources say, and what we do about it

| Advice | Source | Here |
|---|---|---|
| Get to the fun quickly; interest is decided within minutes | [Roblox, onboarding](https://create.roblox.com/docs/production/game-design/onboarding.md) | One key from page load to flying. First target in sight, first explosion within 30 s |
| The tutorial should not feel like one; get the player to do it once | [George Fan, GDC 2012](https://www.gamedeveloper.com/design/gdc-2012-10-tutorial-tips-from-i-plants-vs-zombies-i-creator-george-fan) | Ten real sorties, each adding one thing, no tutorial mode |
| At most eight words on the screen; do not stop the player to read | same | Prompts of eight words or fewer, in flight, gone once done |
| Tell only the player who is doing the wrong thing | same | Prompts and hints appear only when the thing has not been done |
| Timed hints for players who are stuck | [Roblox, techniques](https://create.roblox.com/docs/production/game-design/onboarding-techniques.md) | Help grows with time in the air and with birds lost |
| One step at a time; earlier parts guide more, later ones challenge; skippable | [Apple](https://developer.apple.com/app-store/onboarding-for-games/) | The ladder below; every sortie can be skipped or picked |
| If players are stuck, fix what is confusing instead of explaining it | [Filament](https://www.filamentgames.com/blog/how-design-first-five-minutes-your-game) | Assisted flight and starting in the air, instead of more key help |
| Granular assists, no judgement in the wording | [Celeste's assist options](https://www.gamedeveloper.com/design/check-out-i-celeste-s-i-remarkably-granular-assist-options) | Three separate settings: Flight, Help, Pace. None is called easy |
| Self-levelling first, acro later | [Oscar Liang](https://oscarliang.com/learn-flying-fpv-multirotors) | Assisted, then Angle, then Acro |

No source gave a tested number for restart delay; "under a second" is our call.

## 1. Three settings

Stored with the others (new keys, same storage object), shown on the start
screen and in the pause menu.

- `flight`: `assisted` (default) | `angle` | `acro`. `M` cycles them. When a
  calibrated radio is present and the player has never chosen, `acro`.
- `help`: `auto` (default) | `always` | `off`.
- `pace`: `quick` (default) | `real`.

`real` + `off` + `acro` is the game as it was before this change.

## 2. Assisted flight: `src/sim/assist.js`

The real flight model still flies; a small controller works the sticks. Angle
mode underneath plus altitude hold: throttle becomes climb rate.

- Keyboard: `W`/`S` climb and sink, arrows move, `A`/`D` turn. Let go of
  everything and it stops climbing, levels out and brakes to a hover (braking
  uses the horizontal speed). Snappier key easing than in acro.
- Radio: throttle stick around the middle (dead band) holds height.
- Armed from the first moment. `Space` does not disarm in assisted.
- **Lock.** With a man (or the washing machine, or a vehicle) inside the frame,
  in the lock range and not behind something solid, the display shows
  brackets. Holding `Space` flies the drone into him: real drones do this now,
  so it is in the fiction. A man can still jump aside, and a tree breaks the
  lock. Lock range comes from the level (0 = no lock). In angle and acro there
  is no lock.
- The ground is not a trap: assisted flight limits the sink rate near it unless
  `S` is held or the lock is flying.

```
createAssist() -> {
  reset(),
  sticks(state20, input, { groundZ, target, hold }) -> { roll, pitch, yaw, throttle }
}
```
`flight.setMode('assisted' | 'angle' | 'acro')` replaces `setAngleMode` (keep
`angleMode` readable). `flight.setLock(target | null)` is
`{ x, y, z, vx, vy, vz }`, set each frame by main.js. The assist runs inside
`flight.advance` at the radio rate. `flight.spawn(launch, { keepWorld, air })`:
`air` is `{ altitude, speed }`; the drone starts there, level, armed, motors
turning, hovering or flying forward without a drop.

## 3. Pace

| | quick | real |
|---|---|---|
| Start | in the air, 15 m up, facing the way to go | on the ground, armed by throttle |
| Way out | from the level, 90 to 450 m | 600 to 1300 m |
| Static | 0.25 s | 1 s |
| Spotter view | 2.5 s after a hit on somebody, 0.9 s after a miss; any flight key, Enter or a click skips it | 6 s |
| Next bird | straight into the air, no paper, at most 140 m from the nearest man still at large, facing him roughly | slip of paper, from the launch point |
| Report | `Enter` is the next sortie | same |

`createMission({ ..., pace, level })`; `dispatch({ type: 'skip' })` ends
`spotter`. In quick pace the state goes `spotter -> flying` by itself, and
`mission.launch` is already the new launch, with `mission.launch.air`.

## 4. The ladder: `src/mission/ladder.js`

Pure data plus small functions. Each sortie adds ONE thing. Seeds are fixed and
chosen by looking at them. Numbers are first guesses to tune by playing.

| # | id | New thing | Who | Way out | Birds | Help | Lock |
|---|---|---|---|---|---|---|---|
| 1 | `whitegoods` | fly, hit | a looted washing machine, alone in a field | 90 m | no limit | full | 80 m |
| 2 | `standing` | a person | one man, slow to understand | 130 m | 5 | full | 70 m |
| 3 | `footprints` | follow the trail | one man; the arrow points at his trail, not at him | 200 m | 5 | full, trail | 60 m |
| 4 | `warm` | thermal `T` | one man among trees at dusk | 220 m | 5 | some | 55 m |
| 5 | `hands` | `E` or not | one man who will give up | 220 m | 5 | some | 50 m |
| 6 | `two` | two of them | two men, field | 280 m | 4 | some | 45 m |
| 7 | `shooter` | he shoots: do not hover | one steady armed man | 300 m | 4 | some | 40 m |
| 8 | `moto` | a moving target | two on a motorcycle | 350 m | 4 | some | 40 m |
| 9 | `van` | a vehicle, then the men | UAZ-452 | 400 m | 4 | some | 35 m |
| 10 | `armour` | find the soft part | T-72B3, two men on the roof | 450 m | 4 | some | 35 m |

Then **open hunt**, for ever: random seed, three birds, all kinds. Its `heat`
grows with every cleared hunt in a row (0 to 5, falls by two after a failure):
longer way out, wider circle, sharper ears, shorter lock, less help. Open hunt
can be picked from the start.

```
LEVELS: [{ id, title, order, adds, seed, kind, target: 'washer' | 'men',
           launch: { min, max }, birds (Infinity allowed), help: 'full' | 'some' | 'none',
           pointAt: 'man' | 'trail', lock, men: MEN_TUNING, light? }]
openLevel(heat, seed) -> the same shape
createProgress(storage?) -> { current, done(id), record(id, { cleared, birds, seconds }),
           best(id), next(), heat, skip(id), reset() }   guarded storage like settings.js
MEN_TUNING: { hearRadius, reactSeconds, shotChance, runScale, blastScale }
```
`createPeople(..., { tuning })`; missing tuning is today's behaviour, unchanged.
`blastScale` above 1 forgives near misses in the first sorties only.

A sortie is **cleared** when its target is destroyed, dead or captured. Failing
never sends the player back. Two failures in a row on one sortie raise its help
one step and widen its lock; after three, `SKIP` is offered beside `RETRY`.

## 5. Help: `src/mission/guide.js`

Pure. `createGuide({ level, setting, failures }) -> { update({ time, telemetry,
targets, trail, dt }) -> cue }`

```
cue = { arrow: { bearing, distance } | null,   relative bearing, radians
        bracket: { id, locked } | null,        whom to frame
        area: { x, y, radius } | null,         'some': the circle, shrinking
        line: string | null }                  the operator beside you, 8 words at most
```
- `full`: arrow with distance all the time; bracket within 250 m.
- `some`: arrow to the circle at first; at 20 s in the air without having seen a
  man the circle halves; at 40 s the arrow points at him; at 60 s the bracket
  too. "Seen" is in frame, within 60 m and not hidden.
- `none`: nothing, except after 90 s when setting is not `off`.
- A lost bird moves the clock 20 s on. `always` is `full`; `off` is no cue.

Drawn by `src/ui/guide.js` over the picture: an arrow at the frame's edge with
metres, corner brackets on the man, following the lens distortion. Shapes and
numbers, hardly any words. Not drawn over the static or the spotter view.

`line` comes from the second operator, deadpan and useful: "Left. More left."
"Warmer." "He is under you."

## 6. Prompts: `src/ui/coach.js`

One prompt at a time, at most eight words, with the keys drawn as keys. It
appears when the thing is new and possible now, and goes the moment it is done;
what has been done once is remembered. `ARROWS  FLY`, `W S  UP AND DOWN`,
`A D  TURN`, `SPACE  HOLD. IT KNOWS THE WAY`, `F  SET IT OFF`, `T  HE IS WARM`,
`E  TAKE HIM`, and in open hunt `M  LESS HELP FROM THE MACHINE`.

## 7. Screens

- **Start screen** replaces the order in quick pace: title of the sortie, its
  one line, the button `FLY  ENTER`, a strip of ten numbered sorties plus OPEN
  HUNT, and the three settings. No table of ten keys. The map and the full
  order stay in open hunt and in `real`.
- **Report**: buttons `NEXT` (Enter), `RETRY` (R), `SKIP` when offered. The man's
  file stays. The washing machine has a file too.
- The open hunt report says the heat went up or down in one short line.
- Copy follows the tone rules of the hunt design. Friendlier means clearer and
  quicker, not sweeter.

## 8. Models: GPT-6.3-Astra and Blender

Astra (`codex exec -m gpt-6.3-astra`) writes the Blender script; the script is
read, then run on a cloud machine; the render goes back to Astra with
criticism. Sources live in `branding/models/<name>.py`, output in
`assets/models/<name>.glb`.

Wanted: washing machine; T-72B3 with cage; BTR-82A; UAZ-452; two-up enduro
motorcycle; for the soldier a helmet, winter hat, plate carrier with pouches,
rucksack and AK-12; small litter near the men (crate, jerrycan, stove, sleeping
mat, cartons).

- `src/render/models.js`: `loadModels(names) -> Promise`, `model(name)` gives
  `{ nodes: { nodeName: { geometry, position } } }` or null. A small reader for
  our own GLB files, or the vendored r170 GLTFLoader; no network at run time.
- Geometry only: material base colours become the vertex colours our own
  materials use, so snow, mud, burning and thermal go on working. Node names
  carry meaning: `turret`, `wheel_*`, `glass_*`, `canvas_*`, `tyre_*`, `body`.
- Fits the collision box and `VEHICLE_LAYOUT` exactly. Under 15,000 triangles a
  vehicle, 3,000 a kit piece, 1.5 MB a file. No markings, plates or letters.
- A new model ships only if it looks better than the coded one in the game, side
  by side. A file that does not load falls back to the coded one, silently for
  the player, with no console error in normal use.

## Rules that still hold

No `Math.random()` in world, targets or mission. Three.js only under
`src/render`. Physics frame is Z-up. Modules have header comments. No surnames,
slurs, real people, units or events. Works offline.

## Done when

1. `bun test` and `bun run check:browser` pass, both extended to the above.
2. A scripted beginner who only follows what the screen shows clears sorties 1
   and 2 within a minute each, and most of 3 to 6 within the birds given.
3. Page load to flying is one key; a lost bird to flying again is under 1.5 s
   after a miss.
4. `real` pace with help off and acro behaves as before.
