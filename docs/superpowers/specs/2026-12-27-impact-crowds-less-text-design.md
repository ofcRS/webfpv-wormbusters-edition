# Impact, crowds, fewer words

What the owner asked for after playing: vehicles that do not stop when a bird
comes near, a truck full of men, a death frame, limbs, less text that repeats
itself, a language picker that keeps out of the way, a radio that can be set up,
and new places with more humour. This page is the contract; where it differs from
an older spec, this one counts.

## Rules for all of it

- Every person is invented. The joke is on the army, the state, its paperwork,
  the looting and the war. Never on an ethnicity, never on civilians, animals are
  never hurt, no real private person, no picture taken from real footage.
- An object is funnier than a sentence. Whatever can be seen is not also said.
- No `Math.random()` in world, targets or mission: the same seed is the same hunt.
- Nothing flies for the player: no height hold, no aim or lock of any kind.
- Three languages: every new English text has its uk and ru.
- 60 frames a second on a laptop. A crowd is instanced.

## 1. Vehicles

A vehicle has a driver, and he drives. States per vehicle: `drive`, `flee`,
`rolling` (a wreck or a dead driver, running out), `stopped`.

- He hears an armed bird: `flee`. Faster by about a third, up to what the type
  can do; heads turn. Nobody jumps because a bird is near. The driver never
  stops for one.
- Speed changes in few steps from a fixed set: the module's tables are finite.
- A direct hit on a moving vehicle: explosion at the point of contact while it
  moves, a second one when the fuel goes 0.4 to 0.9 s later, and the wreck rolls
  on burning, 8 to 15 m (a tank less), fire and smoke going with it. The view
  from the second drone follows it.
- Dismount only from a vehicle that was hit but still holds living men, or after a
  near miss that disabled it, and only once it has all but stopped. Then
  whoever can, runs. After a hit that did not kill them all, some run, some
  smoking; not every survivor is wounded.
- A near miss that disables nothing: it drives on, faster.
- Each vehicle has its own clock, so one stopping does not stop another.
- The wheels of the tank and the truck turn, tracks move. An engine can be heard.

## 2. The death frame

The feed ends on him. When a man is hit, or killed from close by and in view, the
last picture in which he is still a man (about 1.1 to 2 m away) is held with the
display on it: about 0.6 s at quick pace, 1 s at real. Then static, then the
second drone. Any flight key ends it after 0.35 s. On by default; a setting
turns it off. The still is kept and is the picture on his file in the report.
Before that frame he looks up at the lens.

## 3. Limbs

A direct hit or a blast within about 1.2 m that kills takes one to three limbs
off: arms, forearms, legs, shins; a helmet or a boot goes with them. They fly, turn,
bounce once, and lie there for the rest of the hunt, in the same low-poly look. No
head. Decided from the seed. Setting: on by default, can be turned off.

## 4. Fewer words

- **Memory.** What has been shown is remembered between hunts and visits. The
  least recently shown line that fits comes next. A retry of the same sortie
  gives other lines.
- **What happened comes first.** A line about this flight (metres he ran, shots
  he fired, the birch that took two birds, how many birds, how he was found) goes
  before a line about nobody in particular. If there is nothing to say, silence.
- **Start sheet**: 45 words at most. Name, one line, FLY. Flight, help and pace
  are one folded line.
- **In the air**: never a shout and the operator at the same time, one line in
  eight seconds, and no line for what the picture shows already.
- **Report**: 60 words at most per sheet. The still, his portrait, name, age, one
  line about him, one about how he ended. The rest is behind OPEN FILE.
- **Pictures**: portraits by age and type, and photographs of single objects from
  his pockets, in place of the lists.

## 5. Language

One flag in the top right corner of the window, on paper screens, not in flight.
A click opens the three; a choice, Escape or a click elsewhere closes it.

## 6. The radio

- The throttle stick works at once from hover, wherever it lies.
- A radio that sends only its sticks is told so at once, with what to press on
  it, and the sheet shows its channels live.

## 7. New sorties

A second strip, "specials", after the ten; any can be picked at any time.

| | What | The joke |
|---|---|---|
| Works outing | a truck with 18 men on two benches | what is left of a roll call; one sheet with all the names, two files |
| Removal firm | a truck and a yard full of loot: thirty or forty things that break and fly | it rains washing machines; one drum rolls on by itself |
| Garden shed | a tank under a shed on tracks | only the back is open |
| Air army | a row of inflatable tanks, one real | they sag and fly off like balloons; thermal knows which is warm |
| The town is taken | a town; three men film a flag on a roof | the flag is the target, the town is empty |
| Parade | a square in that town, a stand, one very small old tank | everybody salutes it |

Works outing is won with 15 of 18; nobody has to hunt for eighteen runners.
