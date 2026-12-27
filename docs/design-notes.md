# Why the start works as it does

The hunt was good and its first ten minutes were not: a first player flew five
or six birds, found nobody, and disliked the waiting in between. This page says
what was changed about that and why. The full contract is
`docs/superpowers/specs/2026-12-25-gentle-start-design.md`.

## Three ideas

**Fly first.** One key leads from the page to flying. The drone hangs in the
air behind the start screen already, and the target is in front of it. In the
first two sorties holding the up arrow is enough to hit, with the first bird
and with every later one: the height of the start is worked out from what the
physics loses on the way (`glideDrop` in `src/mission/plan.js`). Nobody has to
know what a throttle is to make something go off.

**Reading is free.** In those two sorties the bird and the world hang still
until a control is touched. Before that, somebody who read the screen for three
seconds missed, because a hovering drone drifts and the target did not wait.

**One new thing at a time.** There is no tutorial. There are ten real sorties,
and each adds one thing to the last. Any of them can be picked, and one failed
three times can be skipped, because a lesson that locks the door is a wall.

**Help that leaves.** Full help is an arrow with metres and brackets round him.
It thins out with every sortie, and comes back with time in the air and birds
lost. A prompt is shown only to whoever has not done the thing yet, and goes
the moment he has. A key that would spoil a good line is not taught on it: the
height keys come up only when the bird is going to pass well over or under him,
the turning keys only when he is not ahead. The words on the screen speak one at a time: a warning goes
before a lesson, and the operator is quiet while either is up.

## Waiting

"The delay" was everything between wanting to fly at a man and flying at him:
600 to 1300 m of field, arming on the ground, a second of static, six of the
spotter's view, a slip of paper. All of it is one setting, **Pace**. At `quick`
a lost bird is flying again after about 1.2 s (static 0.25 s, spotter 0.9 s
after a miss). `real` keeps every wait, because for some players it is the
point.

## The last picture

The feed of a real one ends in his coat, and so did this one: the man the player
had come for was a brown blur for a fiftieth of a second. Now the picture stands
still at the last moment in which he is a man with a face, and then it is static.
It costs 0.6 s, any flight key ends it, and one setting cuts it. It is not a
reward: the same picture is pinned to his file, beside the photograph from his
papers, and that is where it is meant to be looked at. Limbs have a setting of
their own, because who minds the one need not mind the other.

## The hit, from a moment before

A bird that hits somebody ends its own picture: what the player worked for was
the one thing he never saw. So the second drone's view begins 1.2 s before the
contact and watches it from the side, the last 0.4 s at half speed, and rises
into the view from above without a cut. The world stands still for it and goes on
from the blast. It costs 1.6 s. At `quick` a bird that hit nothing has none and is
replaced after about a second as before, and any flight key ends the view.
What is shown is what was recorded, not a second try, and until the contact
nothing says how it ends.

## The radio does everything

A pilot with a radio in both hands should not have to look for F. Any switch or
button can be given any of the six things a key does, by doing it: click, flip.
Two decisions are worth keeping:

- **A switch left on never sets a bird off.** A key springs back and a switch does
  not. An action happens when its switch arrives, and arriving means it was seen
  somewhere else before, with this bird, on this screen. Every change, a new
  bird, a menu, a cable pulled out and put back, asks for that anew.
- **A switch does not take over the bird.** Only the sticks say who flies, so a
  radio on the desk can hold the switches for somebody at the keyboard.

A radio starts with nothing set, because nobody can guess what its channels
carry. A gamepad with the browser's standard layout has all six. A new EdgeTX model
sends its four sticks and nothing else, so a switch that does nothing is not the
player's mistake, and the game says at once what to press on the radio.

## Two thumbs

A phone has the two sticks of a radio and nothing that helps besides. What is there to
be decided is only how far a thumb goes and what it means:

- **The middle is where the thumb lands**, because nobody looks at his thumbs. The
  throttle is the exception to springing back, as on a radio, and goes on from its
  value under the next thumb.
- **Millimetres, not shares of the screen.** A thumb is as long on a small phone.
- **In `angle` the end comes early.** A key is all or nothing, and the first sorties
  are made for the one it gives. Thumbs that went only 60 % of the way did not reach
  him, until most of the way became nearly all of it.
- **A slow throttle near the middle.** Fifty millimetres from end to end where a height
  is held, and quicker further off.
- **Yaw does not hear the throttle.** A thumb turns about its root, so its way up is
  never straight; the middle of yaw goes along with it.
- **The charge goes off when the finger lands, everything else when it lifts.** There is
  no time for the one, and no hurry with the others. A thumb that rests on a button is
  one that has missed its stick, and one that comes down again where it has just pushed
  on over the charge gets to push on.
- **The dot shows it.** Where a prompt asks for a thumb and there is none, the dot in
  the ring goes the way that is meant. It is quicker read than any word.

A scripted pilot flew the same sorties with keys and with thumbs, 30 times each, in the
real physics without a browser; sorties cleared, `angle`, quick pace, no prompts:

| | Keys | Thumbs | Keys, 0.5 s late | Thumbs, 0.5 s late | Thumbs, jerky | Thumbs, 60 % of the way |
|---|---|---|---|---|---|---|
| 3 Size 43 | 97 % | 100 % | 47 % | 73 % | 70 % | 63 % |
| 4 Body heat | 87 | 87 | 37 | 80 | 83 | 63 |
| 5 Hands | 87 | 97 | 13 | 97 | 90 | 63 |
| Garden shed | 63 | 53 | 13 | 40 | 13 | 27 |
| Removal firm | 77 | 77 | 3 | 43 | 23 | 30 |
| The town is taken | 100 | 97 | 37 | 70 | 80 | 47 |

The first two sorties are cleared by all of them. The numbers compare hands, not
beginners: this pilot does not brake, and gets no better.

## Night, and why there are two ways to see in it

Thermal finds a man and shows nothing of where he is. Night vision shows the
field, the trees and the tracks, and him only as one more dark shape. A night
hunt needs both, and one switch with three positions is the natural place for
them. Nights come only in the open hunt, once somebody has cleared one: the ten
sorties teach one thing each, and the dark is not on the list. A night starts
with night vision on, since the day camera shows next to nothing.

## Three languages

The English sentence is the key, so the code can be read, and a line nobody has
translated yet shows in English instead of failing. The seed picks the line before
it is translated: a hunt is the same hunt in all three. What the men shout stays
Russian everywhere, because that is what they would shout. Russian stands under
the flag of the Russian Volunteer Corps; the state's flag is not in this game.

The language is one flag in the corner of every sheet, not a row of three on the
first: whoever needs it looks for a flag, and nobody else has to read past it.

## Fewer words

A sheet had to be read before anything could be flown. An order is now a title, a
sentence or two and a photograph, and what else there is lies folded away under it. The
report shows one line about how he ended; his file opens for whoever wants to know
him. Anything that could be shown was taken out of the text.

## Settings, not difficulties

Flight, Help and Pace are separate, because people want different ones: a
drone pilot may want acro with an arrow, a new player real pace in angle mode.
None of them is called easy. `acro`, `none` and `real` together are the game as
it was before.

## The specials

One occasion each, and one joke that needs no text. An object is funnier than a
sentence: the truck has balloons, and everybody knows what it is before he has
read a word. Each is found within ten seconds, one good hit is nearly all of it,
and there are four birds for the rest. They stand beside the ladder because a
joke that has to be earned is an obstacle.

After the bang the spotter looks at one thing more, from close by: the cake comes
down last, the right way up, with the candles lit. That is the whole report on
the war, and it takes two seconds. There is one such thing a sortie, or none.

The removal firm is the one with a lot of things in it. Breaking them has to feel
good, so they go up slowly enough to be counted, the camera stays down among them,
and there is a second of quiet between the bang and the first one landing. A bird
that stops the truck empties it, however it was hit; the yard takes one or two more.

The town has nobody in it, and it has to be seen at once that nobody was there
when it was hit: no washing, no lights, boards on the windows, snow on the swings
that no foot has touched. The jokes in it are on people who came afterwards, to
be filmed or to be saluted.

It is wide where a real one is narrow: a street has 16 m from wall to wall and a
yard 28, and there are no wires, which a beginner would only find by hitting them.
Whoever does not like streets flies over the roofs: every bird starts above all
but the tallest, and the target of each special can be reached from there. What is
on a roof is on one that no higher house stands next to.

The men of these two go on with what they do for a moment after they have
understood. That moment is the joke, and it is also the time a beginner needs.

A target that can be got wrong has to be worth getting wrong. A bird that strikes
a rubber tank is lost, and what the tank does then is the best thing in the
sortie, so there are birds to spare for it. The shed is the same the other way
round: a hit on the wall is no failure but a third of the shed, and the hole is
the way in for the next one.

The report has what the sortie was about at the top: the inventory for things, the
tank for the parade, and only then who came into it. Whoever was not asked for gets a line
at most.

## What is not there: assisted flight

The design asked for a third flight mode, `assisted`, as the default: the drone
holds its height and stops when the keys are let go, and flies at a man by
itself while Space is held. It has not been built, and nothing in the game
pretends otherwise. `angle` is the default instead, and three things make up
for some of it:

- a bird starts in the air at hover throttle, and keeps its height within
  about a metre for a quarter of a minute with no key pressed;
- in `angle` the throttle and yaw keys are slow, so that a tap is a nudge;
- the men are slower, and the warhead reaches further, than they would be with
  a drone that aims.

Holding height in `angle` is the largest thing a beginner still has to learn,
and it was left alone: a hold would be half of assisted flight, and the two
should be decided together.

What is ready for such a mode, should it come: the input side
(`input.setAssisted`), the display, the prompt and the words on the screens,
`guide.target` and the `lock` of every level. `FLIGHTS` in
`src/ui/settings.js` is what offers a mode to the player, and `startSortie`
in `src/main.js` hands the guide a lock range of 0.

## Setting the numbers

Every sortie was flown some dozens of times without a browser by two scripted
beginners, in the real physics, through the real keyboard, guide and prompts.
The slow one acts half a second late, takes the wrong turning key one time in
eight, misjudges distances and brakes for nothing; the quicker one is about what
that person is after an hour. The share of sorties cleared, quick pace, help as needed:

| | Slow, before | after | Quicker, before | after |
|---|---|---|---|---|
| 1 White goods | 100 % | 100 % | 100 % | 100 % |
| 2 Man, standing | 100 | 100 | 100 | 100 |
| 3 Size 43 | 98 | 98 | 100 | 100 |
| 4 Body heat | 100 | 100 | 90 | 100 |
| 5 Hands | 95 | 100 | 100 | 100 |
| 6 Plus one | 15 | 100 | 95 | 100 |
| 7 Good eyesight | 70 | 98 | 98 | 100 |
| 8 Two up | 10 | 90 | 80 | 100 |
| 9 Delivery van | 28 | 90 | 63 | 98 |
| 10 Forty-six tonnes | 8 | 73 | 35 | 98 |
| Open hunt, heat 0 | 27 | 77 | 67 | 88 |
| Open hunt, heat 2 | 33 | 54 | 63 | 77 |
| Open hunt, heat 5 | 6 | 31 | 42 | 69 |

40 flights each for the sorties and 48 for the open hunt, so a figure is good
to about 7 points at best, and 15 in the middle. The cliff was sortie 6, where a second man had to
be found with the same birds. What moved it: six birds for two men, men who run
slower and a warhead that reaches further from there on, and prompts that no
longer make a beginner climb away. In sortie 5 the man now gives up to a drone
that comes near at a beginner's pace: he was taken prisoner in 32 of 40 flights
of the slow player and 37 of 40 of the quicker, against 16 and 3.

Since then the drivers hear the bird and go a third faster instead of letting
their passengers jump, and nobody can catch up with a motorcycle at 34 km/h by
flying at half speed. So the three sorties with a vehicle got slower ones:
5.2 m/s for the motorcycle, 5 for the van and the tank, before they are
frightened. A pair of scripted beginners written anew for this (they do not
see the prompts, and give a bird up after 150 s) cleared, in 40 flights each:

| | Slow, old speeds | now | Quicker, now |
|---|---|---|---|
| 8 Two up | 0 % | 85 % | 90 % |
| 9 Delivery van | 0 | 85 | 100 |
| 10 Forty-six tonnes | 17 | 95 | 100 |

The old speeds were flown 12 times each.

The specials and the sorties with a vehicle were flown again by five scripted
beginners, each with a fault of his own (timid, wobbling, in a hurry, new, and
one who is getting the hang of it), six flights each. They read the prompts.
Cleared, of 30, and the median time of a clear:

| | Cleared | Time, s |
|---|---|---|
| Works outing | 26 | 61 |
| Removal firm | 22 | 75 |
| Garden shed | 24 | 79 |
| Air army | 29 | 30 |
| The town is taken | 25 | 75 |
| Parade | 21 | 67 |
| 8 Two up | 27 | 94 |
| 9 Delivery van | 15 | 125 |
| 10 Forty-six tonnes | 29 | 63 |

The outing was 9 and the removal 4 before. What moved them: a charge beside a
full truck does nearly as much as one on it, and the removal starts with the
truck and asks for 32 things, not 40. The prompt to set it off is shown only
where that does something. The van is still the wall of the ladder.

A script does not get bored, laugh or look out of the window. These numbers say
where a wall is; they do not say that the way up is fun.

## Sources

| Advice | Source | Here |
|---|---|---|
| Get to the fun quickly; interest is decided within minutes | [Roblox, onboarding](https://create.roblox.com/docs/production/game-design/onboarding.md) | One key from page load to flying. First target in sight, first explosion within 30 s |
| The tutorial should not feel like one; get the player to do it once | [George Fan, GDC 2012](https://www.gamedeveloper.com/design/gdc-2012-10-tutorial-tips-from-i-plants-vs-zombies-i-creator-george-fan) | Ten real sorties, each adding one thing, no tutorial mode |
| At most eight words on the screen; do not stop the player to read | same | Prompts of eight words or fewer, in flight, gone once done |
| Tell only the player who is doing the wrong thing | same | Prompts and hints appear only when the thing has not been done, and height only when it is wrong |
| Timed hints for players who are stuck | [Roblox, techniques](https://create.roblox.com/docs/production/game-design/onboarding-techniques.md) | Help grows with time in the air and with birds lost |
| One step at a time; earlier parts guide more, later ones challenge; skippable | [Apple](https://developer.apple.com/app-store/onboarding-for-games/) | The ladder; every sortie can be picked, a hard one skipped |
| If players are stuck, fix what is confusing instead of explaining it | [Filament](https://www.filamentgames.com/blog/how-design-first-five-minutes-your-game) | Starting in the air, and slower keys, instead of more key help |
| Granular assists, no judgement in the wording | [Celeste's assist options](https://www.gamedeveloper.com/design/check-out-i-celeste-s-i-remarkably-granular-assist-options) | Three separate settings: Flight, Help, Pace. None is called easy |
| Self-levelling first, acro later | [Oscar Liang](https://oscarliang.com/learn-flying-fpv-multirotors) | Angle, then acro |

No source gave a tested number for the wait after a failure; "about a second"
is our own call.
