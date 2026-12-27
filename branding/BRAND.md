# Brand brief: WebFPV Wormbusters Edition

Written by Claude from the game's own look; the owner asked for README art
without specifying a brief, and in December 2026 for a game about people.
Change it freely.

- **Subject family:** analog FPV strike-drone footage over front-line steppe
  under snow: white fields with stubble through it, bare tree lines, dirt
  roads, overcast. One or two men in it, small and alone. The emblem family
  is a bird of prey taking a worm (birds bust worms). On the papers, three
  kinds of photograph, all by the same bored clerk with the same flash:
  - **Evidence**: one object from a man's pockets, or one gift to his family,
    from straight above on a stained grey cloth.
  - **Portraits**: passport pictures, photocopied once, taken a moment too
    early. He was not ready.
  - **Arrested objects**: the target of an order in front of a line-up wall, as
    if it had been arrested. A boot, a mug of tea, a tank squeezed in under a
    shed. Completely serious; that is the joke.
- **People:** allowed, and invented only. Never the likeness of a real
  person, never a face, pose or frame taken from published footage. At most
  two in a painted picture, their faces unrecognisable or turned away. The
  portraits are the exception: one ordinary face each, invented, and asked for
  as "not a likeness of any real person". They are funny because he blinked,
  never because of where he is from.
- **Material and style:** gritty painted illustration with analog video
  character: soft focus, film grain, slight chroma bleed, scan lines.
  Not cartoon, not glossy 3D. The photographs are the exception: plain flash
  photography, sepia and khaki for the wall, nearly grey for the portraits.
- **Palette:** dirty white, cold grey, khaki, mud brown. One accent: amber
  (#E0B030 family), used sparingly. No saturated red or blue in artwork.
- **Mood:** quiet, tense, lonely; bored about it.
- **Tone of any words:** deadpan, short, no exclamation marks, no
  moralising. The joke is the machinery, never the man's nationality.
- **Forbidden:** real people, corpses and gore as key art, national flags,
  real unit insignia, logos or number plates, real brand marks, medals that
  exist, numbers on the line-up wall, lettering
  unless the prompt quotes it, sci-fi elements, lens flares.
- **Models:** made in Blender from the scripts in `branding/models`, one per
  file in `assets/models`. Plain base colours only: the game adds snow, mud,
  soot and heat. No markings, plates or letters. The one bright colour is the
  faded blue tarpaulin under the washing machine, so that it can be found.
  What stands about in the specials (the loot, the shed, the rubber tanks, the
  town) is built in code, `src/render/props` and `src/world/maps`, by the same
  rule: few polygons, plain colours, no letters. There the bright things are
  the ones the joke is about: balloons, a lampshade, a gnome's hat.
- **Surfaces:** README banner (`branding/hunt/hero.png`, 1536x1024), a square
  emblem (transparent, readable at 128 px), and the photographs on the papers,
  JPEG in `assets`:

  | Folder | What | Size | Shown |
  |---|---|---|---|
  | `orders` | arrested objects, one a kind of target | 3:2, 600 px wide | on the order, and small on the strip of the specials |
  | `portraits` | `young`, `mid`, `old` and `zone` (from a prison) men | square, 360 px | on his file; the age picks the group |
  | `pockets` | one object each | 3:2, 600 px wide, the oldest 900 | on his file, when there is no last picture of him |
  | `paid` | what the family received | 3:2, 600 px wide | in the opened file |

## How the pictures are made

With an image model, from prompts that are kept here, so that a new one matches:

1. `branding/pictures/make-jobs.js` has one sentence for each kind of
   photograph and a few words for each picture. Add yours to its list, and run
   `bun branding/pictures/make-jobs.js`: it writes `portraits.json`,
   `arrested.json`, `things.json` and `paid.json`, the jobs with the full prompts.
2. Make the images of those jobs. They land beside it as PNG, in `portraits`,
   `orders`, `pockets` and `paid`.
3. Look at every one. Throw it away if there are letters, numbers, a flag, a
   sign of a real unit, a second person, or a face you think you know.
4. Save it as JPEG in the folder of the same name in `assets`, at the size above
   and under about 60 KB, and run `bun scripts/list-pictures.js`. The game asks for no
   picture that is not in that list.
