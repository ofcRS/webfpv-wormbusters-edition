# Radio switches, night vision, three languages, the hit from a moment before

What the player asked for, 26 December, in their words:

- "Currently, there is no way to switch between thermal and night vision and to
  detonate the drone from the controller. I have to do it on the keyboard."
- "Language switching between Ukrainian, Russian, and English."
- "For Russian, I need the Russian Volunteer Corps flag instead of the Russian
  Federation flag."
- The camera after the hit "should be shown from the time slightly before hit,
  just to see impact more clearly."

They fly a RadioMaster Pocket (EdgeTX, USB joystick) on a Mac. The house rules
in `docs/interfaces.md` and the tone rules in the hunt design hold for all of
this. No flight mode aims or flies at anybody by itself; nothing here adds one.

## 1. Switches: `src/input/switches.js`, `src/ui/switches.js`

A whole evening can be flown without touching the keyboard.

**What EdgeTX sends.** In Classic mode channels 1 to 8 are axes and 9 to 32 are
buttons 1 to 24. So a switch may arrive as an axis (two or three positions, or a
knob) or as a button. A switch that no mix uses sends nothing: then the radio
needs a line in MODEL, MIXES (for example CH5 with source SA), and the screen
has to say so in those words, because the player cannot guess it.

**Actions**, in this order of importance:

| id | what it does | works while |
|---|---|---|
| `detonate` | sets it off, as F | flying |
| `thermal` | thermal picture | flying, spotter, next |
| `night` | night vision | flying, spotter, next |
| `prisoner` | takes the man who gives up, as E | flying |
| `go` | the red button: FLY, NEXT, skip the spotter's view, as Enter | briefing, next, spotter, result, paused (resumes) |
| `giveup` | gives the bird up, as R | flying |

**A binding** is `{ input: 'axis' | 'button', index, at, momentary }`, `at` the
learnt raw value for an axis. Learnt by doing: click the action, flip the
switch (or press the button). What changes most from the rest is the control;
the four stick axes of the current mapping are never candidates. If it springs
back within about 0.7 s it is momentary.

- `detonate`, `prisoner`, `go`, `giveup` fire once on arriving at the learnt
  position. A switch that already stands there when a bird is put out, when the
  screen changes or when the radio is plugged in does nothing until it has left
  and come back. This is a safety rule: a bird must never go off by itself.
- `thermal` and `night` on a switch that stays put: the picture follows the
  position, so one three-position switch can be day, thermal, night. On a
  momentary control each press toggles. The keyboard still works; the last one
  to move wins.
- Two actions may sit on one control at different positions, not on the same
  one: the newer takes it over, and the screen shows that.
- Stored per device id in localStorage, like the stick mapping. Bad or missing
  storage must not matter.
- A device with the `standard` mapping has defaults: A detonate, X thermal,
  Y night, B prisoner, Start go, Back give up. A radio has none until learnt.
- Moving a switch must not by itself make the radio the thing that flies.

**Screen**: from the pause menu, and from the start sheet whenever a radio is
connected: a line "Switches" that says how many are set and opens the sheet. One
row per action: what it is, what it is set to ("switch 5, up" / "button 3" /
"not set"), SET and CLEAR. Live: a row lights up when its control is where it
was learnt, so the player sees that it works. Same paper look. All of it can be
done with the mouse and one hand on the radio.

The prompts (`src/ui/coach.js`) name the control the player has: with the radio
flying and `detonate` set the F prompt shows the switch; not set, it shows F and
the operator's note on the start sheet says that switches can be set.

## 2. Night vision

A third picture beside day and thermal: `picture` is `'day' | 'thermal' | 'night'`,
one at a time; T and N toggle theirs, back to day.

- An image intensifier: green, or white phosphor if that reads better through
  the analog look; strong gain, fine sparkle in the noise that grows as it gets
  darker, bright things bloom, soft round vignette. Men are not hot in it: they
  are shapes. Thermal finds a man, night vision shows where he stands and what
  is round him; that difference is the reason to have both.
- In daylight it is washed out but not useless white, as the real thing is.
- It needs a night. `SKIES` gets a `night`: a dark overcast one with snow light,
  in which the day camera shows nearly nothing but shapes against snow. Used by
  the open hunt only, from heat 1 on, for about one hunt in three, chosen by the
  seed, and said on the order. The ten sorties and every map's present sky stay
  as they are. `level.light === 'night'` says so.
- At night the start picks a sensible picture by itself for a player who has not
  chosen: night vision on.
- The display says `NVG` where thermal says `WHT HOT`.

## 3. The hit, from a moment before: `src/render/replay.js`

When a bird has hit somebody or something, the second drone's view begins about
1.2 s before the contact and plays into it: the bird comes in, the man does what
he did, the blast, and then on as now.

- While flying, the last two seconds are recorded: world time, the bird's pose,
  the vehicles' poses, and of each man what the drawing needs. Fixed buffers, no
  allocation per frame.
- During the replay the world stands still (`flight.coast` is not called) and the
  recorded men are drawn. At the contact the blast, the wreck and the blood
  appear, with the sound, and the live world goes on from there without a jump.
  Nothing of the outcome may be visible before the contact.
- The bird itself has to be seen: a small quadcopter with a warhead slung under
  it, propellers a blur, big enough on the screen to follow for a second. It has
  a thin trail or shadow on the snow if that is what it takes to find it.
- The camera is close enough to see what happens: it frames the last metres of
  the approach and the man together, from the side and above, not from 48 m
  straight up, and then rises into the present view without a cut. Slow the last
  0.4 s to about half speed.
- The mission's spotter time is longer by the length of the replay, in both
  paces. Any flight key, click or `go` skips, as now. A bird that hit nobody and
  nothing has no replay at quick pace.
- Works with the washing machine, men on foot, both riders, vehicles, thermal
  and night, and for a bird set off by hand beside him.

## 4. Languages: `src/i18n/`

`settings.lang`: `'en' | 'uk' | 'ru'`. A new player gets the browser's language
if it is one of them, else English. Changing it redraws everything at once, on
any screen; no reload, no new hunt.

- `say(text, values)` with the English text as the key. Whole sentences with
  named gaps, never glued pieces. `count(n, ...)` for plurals (Ukrainian and
  Russian have three forms). `src/i18n/uk.js` and `ru.js` are plain tables.
- The seed picks the same line in every language, so a hunt is the same hunt.
  `dossier.js` still chooses in English and translates what it has chosen; its
  conditions on age, family and prison stay where they are.
- Names, regions and units are written the way each language writes them.
- What the men shout stays Russian. English shows Russian and English as now,
  Ukrainian shows Russian and Ukrainian, Russian shows the Russian line once.
- The display font gets Ґ Є І Ї. Terms that a real display shows in Latin
  letters (`ANGL`, `ACRO`, `KM/H`, `THR`) stay.
- Key prompts and operator lines stay within eight words, and every line within
  the width it has.
- A test collects every key used and fails on a missing translation, a missing
  or invented gap, a letter the display cannot draw, or a line that is too long.

**Tone.** Not a translation of English jokes: lines that a Ukrainian or a Russian
speaker would have written, equally dry. Bureaucratic Russian and Ukrainian are
funny by themselves; use that. No slurs, no surnames, no exclamation marks, no
moralising, no Latin transliteration.

**Switch**: three small flags with the languages' own names, on the start sheet
and in the pause menu: Ukrainian flag, `Українська`; the flag of the Russian
Volunteer Corps, `Русский`; Union Jack, `English`. Never the flag of the Russian
Federation. Inline SVG, no download. The Corps' flag: a dark blue field
(`#003366`) with its white emblem upright in the middle, about 7/8 of the
height. The emblem is on Wikimedia Commons, public domain
(`File:Russian Volunteer Corps logo.svg`); note that in `NOTICE`.

    <svg viewBox="0 0 192 343"><path d="m96 0-26 22v28h-19v20h-51v109a105 105 0 0 0 67 98l29 66 29-66a105 105 0 0 0 67-98v-109h-51v-20h-19v-28" fill="#f8fcfc"/><path d="m96 14-15 13v34h-19v20h-51v98a94 94 0 0 0 67 90v6l18 41 18-41v-6a94 94 0 0 0 67-90v-98h-51v-20h-19v-34z" fill="none" stroke="#14252c" stroke-width="10"/><path d="m66 85v19h-32v26l48 35v-80zm44 0v80l48-35v-26h-32v-19zm-76 69v22a74 74 0 0 0 48 69v-56zm124 0-48 35v56a74 74 0 0 0 48-69" fill="#14252c"/></svg>

On the flag the dark parts of that drawing are the field's blue.

## Done when

- With a simulated EdgeTX device a sortie is flown, set off, skipped and followed
  by the next one without a key press, and a switch left on never sets a bird off.
- One three-position switch goes day, thermal, night.
- The hit is seen coming, on the washing machine, a man, and a vehicle.
- All three languages: every screen and prompt, no English left over, nothing
  overflowing at 1280 x 720 and 900 x 600.
- Choosing a sortie still answers within a frame or two (`window.game.building`).
- `bun test` and `bun run check:browser` pass.
