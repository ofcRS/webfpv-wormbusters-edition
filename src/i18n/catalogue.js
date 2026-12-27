/*
 * catalogue.js: everything the game can say, for whoever translates it and
 * for tests/i18n.test.js. A tool: the game never loads it.
 *
 *   bun src/i18n/catalogue.js            the whole list as JSON
 *   bun src/i18n/catalogue.js uk         only what uk.js still lacks
 *   bun src/i18n/catalogue.js check uk   what is wrong with uk.js, in lines
 *
 *   catalogue() -> [entry]
 *   check(table, code, entries) -> [text]     one line for each fault
 *
 *   entry {
 *     key,        as it stands in the tables, note after ## included
 *     where,      the files and lists that ask for it
 *     note,       what it is about: who, how old, what was said before
 *     gaps,       { name: example }; every one has to come back
 *     plural,     true: from count(), { one, few, many } unless nothing in it
 *                 depends on {n}
 *     fills,      gaps of other sentences this is put into. A sentence that
 *                 asks for {region:loc} needs a loc in everything that fills it
 *     display,    true: drawn by the display, in capitals: only its letters
 *     words,      at most so many words
 *     line, lines the display cuts it at \`line\` characters; so many lines
 *     chars,      at most so many characters, on paper
 *     word,       and no single word longer than this
 *     russian,    for a shout, what he shouts. Not wanted in ru.js
 *   }
 *
 * WHERE THE KEYS COME FROM. The literals in say, count, term, mark and said
 * are read out of the source; the long lists are imported. The test runs the
 * game's words with an ear on say() and fails on a key that is not here.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MATERIAL, MORE, OPERATOR, HEAT_LINES, HANDS_UP } from '../mission/dossier.js';
import { REMARKS } from '../mission/remarks.js';
import { SPECIALS } from '../mission/specials.js';
import { DAMAGE_RULES, FALLBACK_RULE } from '../mission/damage.js';
import { CAL_PROMPTS } from '../input/calibration.js';
import { CHARS } from '../ui/osdfont.js';
import { wrapText } from '../ui/osdformat.js';
import { plainEnglish } from './index.js';

const SRC = fileURLToPath(new URL('..', import.meta.url));

/* ---- What a gap may hold. ---- */

/* One of the words with this note, for the reader of the list; a line is
 * measured with the longest of them (exampleIn). */
const oneOf = (context) => `(one of the words "##${context}")`;
const ONE_OF = /^\(one of the words "##(.+)"\)$/;

const EXAMPLES = {
  n: '3', total: '10', number: oneOf('of birds'), max: '5', time: '1:15.4', name: 'RadioMaster Pocket', price: '$430', bird: '$430',
  title: 'White goods', kind: oneOf('kind of hunt'), distance: '87 m', point: 'north-east', bearing: '045', radius: '220', speed: '17',
  where: '(see fills)', verdict: 'destroyed', what: 'field, 9 m off', min: '3', sec: '07', flying: '3', forms: '40', points: '12', dead: '11', held: '2', hurt: '5', region: 'Samara region',
  first: 'Nikita', initial: 'A', percent: '-40', action: 'Night vision', key: 'SWITCH 5 ↑', message: 'sim.wasm: HTTP 404',
  nth: '4', age: '51', km: '1.4', kmh: '96', all: '18',
};
const EXAMPLE_OF = {
  'Hunt {number}': { number: '004217' },
  'Hunt {number}, {kind}, {time} in the air': { number: '004217' },
  'About {distance} m, bearing {bearing}': { distance: '220' },
  'BIRD {n}/{total}': { n: '3', total: '4' },
  'LINK {n}%': { n: '88' },
};

/* ---- Limits and notes by the file that asks. ---- */

const DISPLAY = { display: true, line: 28, lines: 1 };
/* Beside the name of the game, on the narrowest grid; and in the row under it. */
const CORNER = { display: true, line: 8, lines: 1, note: 'In a corner of the display.' };
const UNDER = { ...CORNER, line: 11 };
const PROMPT = { display: true, words: 8, line: 28, lines: 1, note: 'A key prompt in the air: beside the drawn key, what it does.' };
const CAP = { display: true, line: 14, lines: 1, note: 'What is written on a drawn key, or the control of a radio.' };

const BY_FILE = {
  'ui/osdformat.js': DISPLAY,
  'ui/coach.js': PROMPT,
  'ui/briefingmap.js': { chars: 24, note: 'Lettering on the map.' },
};

const BY_KEY = {
  'BIRD {n}##corner of the display': { ...CORNER, note: 'Which drone this is, in a corner of the display. The number may have two figures.' }, 'BIRD {n}/{total}': CORNER, 'LINK {n}%': { ...CORNER, note: 'Quality of the radio link, in a corner of the display.' },
  REPLAY: { ...UNDER, note: 'The second drone\'s picture is that of a moment before the hit. In a corner of the display.' },
  SPENT: { ...UNDER, note: 'The bird of the line above it is used up. In a corner of the display.' },
  DAY: { ...CORNER, note: 'The camera\'s ordinary picture, where WHT HOT and NVG stand otherwise. In a corner of the display.' },
  SPOTTER: { ...DISPLAY, line: 11, note: 'Name of the second drone\'s picture, in the middle at the top.' },
  'HANDS UP  [E] PRISONER  [F] SET IT OFF': { ...DISPLAY, lines: 2, note: 'Two keys and what they do to a man with his hands up. Two spaces between the three parts: the first gets a line of its own, the other two share one of 28 characters. [E] and [F] stay.' },
  /* The name of the switch may be four letters longer than in the example. */
  '[{key}] PRISONER': { ...DISPLAY, line: 24, note: 'Under HANDS UP: which control takes him prisoner. {key} is what "SWITCH {n} ↑" and its like are in this language, or one letter.' }, '[{key}] SET IT OFF': { ...DISPLAY, line: 24, note: 'Under HANDS UP: which control sets the drone off beside him.' },
  'HE HIT IT': { ...DISPLAY, note: 'He has hit the drone with his rifle.' },
  'HE WILL WAIT': { ...DISPLAY, note: 'He has been taken prisoner and waits for whoever fetches him.' },
  'THAT ONE FLEW OFF': { ...DISPLAY, note: 'The last drone got lost.' },
  'ARROWS##the arrow keys': CAP, 'SPACE##the space bar': CAP, ARROWS: { ...CAP, note: 'The arrow keys, in the list of keys.' }, SPACE: { ...CAP, note: 'The space bar, in the list of keys.' }, 'RIGHT STICK': CAP, 'LEFT STICK': CAP,
  'SWITCH {n}': CAP, 'SWITCH {n} ↑': CAP, 'SWITCH {n} ↓': CAP, 'SWITCH {n} -': CAP, 'BUTTON {n}': CAP, CROSS: CAP, CIRCLE: CAP, SQUARE: CAP, TRIANGLE: CAP,
  'FLY INTO IT': { ...PROMPT, note: 'Beside the arrow-up key. "It" is the washing machine.' }, 'FLY INTO HIM': { ...PROMPT, note: 'Beside the arrow-up key. "Him" is the man.' },
  'HOLD. IT KNOWS THE WAY': { ...PROMPT, note: 'Not in use at present. Keep the key down; the machine flies by itself.' },
  'THERMAL. HE IS WARM': { ...PROMPT, note: 'Switch to the thermal camera: the man is warm.' }, FLY: { ...PROMPT, note: 'Beside the arrow keys.' },
  THROTTLE: { ...PROMPT, note: 'Beside the W and S keys.' }, 'GIVE IT UP': { ...PROMPT, note: 'Beside the R key: write this drone off.' },
  'FLY##the big button': { chars: 14, note: 'The big red button of the start sheet: fly.' }, LAUNCH: { chars: 18, note: 'The big button of the full order: launch the drone.' },
  'FILE CLOSED': { chars: 17, note: 'Rubber stamp on a dead man\'s file.' }, HELD: { chars: 17, note: 'Rubber stamp: he is a prisoner.' },
  'NOT FINISHED': { chars: 17, note: 'Rubber stamp: he was wounded and is still out there.' }, 'NOT FOUND': { chars: 17, note: 'Rubber stamp: he got away.' },
  'STRUCK OFF': { chars: 17, note: 'Rubber stamp on the washing machine\'s file: written off.' }, 'STILL THERE': { chars: 17, note: 'Rubber stamp on the washing machine\'s file: missed.' },
  'YOU##on the map, where the drone starts': { chars: 10 }, 'N##north, on the map': { chars: 2, note: 'One or two letters.' },
  NEXT: { chars: 14 }, RETRY: { chars: 14 }, SKIP: { chars: 14, note: 'Give this sortie up for good and go on.' },
  'one bird, {time}': { note: 'The best this sortie has been flown: how many drones, how long.' },
  '{number} birds, {time}': { note: 'The best this sortie has been flown: how many drones, how long. {n} is there too, as a figure.', also: ['n'] },
  '{first} {initial}.': { note: 'A man\'s first name and the initial of his patronymic. Never a surname.' },
  'In the {region} they are already knocking at the next door.': { note: 'He came from there and is dead: they are looking for the next one to sign. {region:loc} asks for the form for "in".' },
  'Daughter, {n}.': { note: 'Her age, 3 to 32.' }, 'Son, {n}.': { note: 'His age, 3 to 32.' },
  '{n}##his age, after his name': { note: 'Printed after the name: "Nikita A. 34". 19 to 58.' }, ', {n}##its age, after its name': { note: 'Printed after "Washing machine". Always 9.' },
  '{n} washing machines': { note: 'What the drones would have bought. In the count.' },
  '{n}, grey': { note: 'Blankets, one or two.' }, 'T-72B3, {price}': { note: 'The name stays.' },
  'struck off by one at {bird}': { note: 'The tank, by one drone at so much.' },
  '{points}. A new drone is 14': { note: 'Units get points for the dead and buy with them.' },
  'Of these, surrendering': { note: 'Flat. He was killed with his hands up.' }, [HANDS_UP]: { note: 'Flat, no joke: he was killed all the same.' },
  'None until seven.': { note: 'The hunt is at night. In answer to "Light".' },
  'Light': { note: 'On the order: how much light there is.' }, 'With him.': { note: 'His pockets: he got away with them.' },
  'If nobody showed you': { note: 'Heading over the list of keys.' }, 'Signed for': { note: 'Why he signed the contract. What follows is a reason, or a thing he wanted money for.' },
  '{where}, {verdict}': { note: 'Where a drone hit a vehicle, and what came of it.' },
  '{where}, {distance} off': { note: 'What the drone hit instead, and how far that was from the nearest man.' },
  'Bird {n}: {what}': { note: 'One line of the log.' }, 'Cancel  [Esc]': { note: 'Two spaces before [Esc], which stays.' },
};

/* Bird: a drone, one of those the player has for this sortie. Said once, here. */
export const GLOSSARY = Object.freeze({
  bird: 'One of the player\'s drones ("птах", "птица"): army slang for a drone. The display numbers them.',
  sortie: 'One mission of the ladder of ten.',
  worm: 'The unit\'s form calls the enemy that. The joke is on the form.',
  'the second operator': 'Sits beside the pilot and says short things: "Left.", "He is behind you." Speaks to one person he knows well.',
  'the clerk': 'Writes everything on paper: bored, exact, never raises his voice. No exclamation marks.',
});

/* ---- Who a line can be about: the conditions of dossier.js in words. ---- */

const FACTS = {
  wife: 'he is married', ex: 'he is divorced', single: 'he has never married', nowife: 'he has no wife now', mum: 'his mother is alive', nomum: 'his mother is dead',
  dad: 'his father is alive', nokid: 'he has no children', kid: 'he has a son or a daughter', boy: 'he has a son', girl: 'he has a daughter', small: 'the child is 3 to 10',
  teen: 'the child is 11 to 17', grown: 'the child is grown up', grand: 'he has grandchildren', con: 'he came from a penal colony', free: 'he did not come from prison',
};
const SOURCES = [['before', MATERIAL.before], ['reason', MATERIAL.reason], ['service', MATERIAL.service], ['pocket', MATERIAL.pocket]];

/* The lines that set a fact: what this one answers. */
function saidBefore(fact) {
  if (fact === 'drawing') return ['a child\'s drawing in his pocket'];
  return SOURCES.flatMap(([, list]) => list).filter((e) => e[e.length - 1].split(' ').includes(`+${fact}`)).map((e) => `"${e[e.length - 2]}"`);
}

function about(condition) {
  const out = [];
  for (const word of condition.split(' ').filter(Boolean)) {
    const fact = word.replace(/^[+?=-]/, '');
    if (/^\d+-\d+$/.test(word)) out.push(`he is ${word.replace('-', ' to ')} years old`);
    else if (word[0] === '?' || word[0] === '=') out.push(`answers ${saidBefore(fact).join(' or ')}`);
    else if (word[0] === '-' && FACTS[fact]) out.push(`never when ${FACTS[fact]}`);
    else if (FACTS[word]) out.push(FACTS[word]);
  }
  return out.join('; ');
}

/* ---- Gathering. ---- */

function sources(dir = SRC) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((f) => {
    const path = join(dir, f.name);
    if (f.isDirectory()) return path === join(SRC, 'i18n') ? [] : sources(path);
    return f.name.endsWith('.js') ? [path] : [];
  });
}

const TEXT = "'((?:[^'\\\\]|\\\\.)*)'";
const ASKED = new RegExp(`\\b(?:say|term|mark|said)\\(\\s*${TEXT}|\\bmakeScreen\\(\\s*\\w+,\\s*${TEXT}`, 'g');
const COUNTED = new RegExp(`\\b(?:count|counted)\\([^'\`;]*?,\\s*(?:null|${TEXT}),\\s*${TEXT}`, 'g');
const unquote = (text) => text.replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/\\(.)/g, '$1');

/* A say() whose first word is not a literal but has one further in cannot be
 * read here: say(x ? 'a' : 'b'). */
const HIDDEN = /\b(?:say|term|said)\([^'`()\n]*[^?]\?\s*'/g;

export function hiddenKeys() {
  return sources().flatMap((path) => (readFileSync(path, 'utf8').match(HIDDEN) ?? []).map((call) => `${relative(SRC, path)}: ${call}`));
}

export function catalogue() {
  const entries = new Map();
  function add(key, where, extra = {}) {
    if (key === '') return;
    const entry = entries.get(key) ?? { key, where: [] };
    entries.set(key, entry);
    if (!entry.where.includes(where)) entry.where.push(where);
    const { note, fills, ...rest } = extra;
    if (note && !(entry.note ?? '').includes(note)) entry.note = entry.note ? `${entry.note} / ${note}` : note;
    if (fills) entry.fills = [...new Set([...(entry.fills ?? []), ...fills])];
    /* Asked for in two places, the narrower one counts. */
    for (const [name, value] of Object.entries(rest)) entry[name] = typeof value === 'number' && entry[name] ? Math.min(entry[name], value) : value;
  }

  for (const path of sources()) {
    const file = relative(SRC, path);
    const code = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const limits = BY_FILE[file];
    for (const [, a, b] of code.matchAll(ASKED)) add(unquote(a ?? b), file, BY_KEY[unquote(a ?? b)] ?? limits);
    for (const [, one, many] of code.matchAll(COUNTED)) {
      const key = unquote(many);
      add(key, file, { ...(BY_KEY[key] ?? limits), plural: true });
      if (one) add(key, file, { note: `English for one: "${unquote(one)}".` });
    }
  }
  /* The words that fill a gap. */
  for (const { key } of [...entries.values()]) {
    const [, context] = key.split('##');
    if (context === 'of birds' || key === 'as many as it takes') add(key, 'ui/words.js', { note: 'How many birds he has: alone on the form, and in a sentence.', fills: ['number'] });
    if (context === 'kind of hunt') add(key, 'ui/words.js', { note: 'Between commas in the head of the report.' });
    if (context === 'what a bird hit') add(key, 'ui/words.js', { fills: ['where'] });
    if (context === 'verdict') add(key, 'ui/words.js', { fills: ['verdict'], note: 'About the whole vehicle, after the place that was hit, whatever its gender: an impersonal form.' });
    if (context === 'key') add(key, 'ui/briefing.js', { chars: 20, note: 'What a key does, in the list on the order.' });
    if (/^(north|south|east|west)/.test(key)) add(key, 'ui/words.js', { fills: ['point'], note: 'The way to them, after the distance.' });
  }

  const list = (name, texts, extra = {}) => texts.forEach((text) => add(text, `dossier: ${name}`, extra));
  list('first names', MATERIAL.names, { fills: ['first'], chars: 14, note: 'A man\'s first name, as his own mother tongue, Russian, has it.' });
  list('initials', MATERIAL.initials.map((i) => `${i}##initial`), { fills: ['initial'], chars: 2, note: 'Initial of a patronymic, without the full stop.' });
  list('regions', MATERIAL.regions.map((r) => `${r} region`), { fills: ['region'], chars: 30, note: 'Forms: nom as an answer to "From", and one for "In the {region} they are already knocking"' });
  const people = [
    ['before', 'What he did before, on the form.'], ['reason', 'Why he signed the contract, on the form under "Signed for".'], ['service', 'How his service went.'],
    ['pocket', 'A thing in his pocket.'], ['paid', 'What the family got for a dead man.'], ['prisoner', 'The clerk on a prisoner, alive in the next room.'],
  ];
  for (const [name, note] of people) {
    for (const [text, condition] of MATERIAL[name]) add(text, `dossier: ${name}`, { note: [note, about(condition)].filter(Boolean).join(' ') });
  }
  for (const [to, text, condition] of MATERIAL.message) {
    add(to, 'dossier: message', { note: 'Whose message and in what state: the small label over it.' });
    add(text, 'dossier: message', { note: [`On his phone or on paper, in the writer's own words. ${to}.`, about(condition)].filter(Boolean).join(' ') });
  }
  list('lost', MATERIAL.lost.escaped, { note: 'The clerk on a man who got away unhurt.' });
  list('lost', MATERIAL.lost.wounded, { note: 'The clerk on a man who was wounded and is still out there.' });
  for (const [kind, lines] of Object.entries(MATERIAL.intel)) {
    if (Array.isArray(lines)) list('intel', lines, { note: `One line on the order. The hunt: ${kind}${kind === 'washer' ? '' : ', two men'}.` });
    else for (const n of [1, 2]) list('intel', lines[n], { note: `One line on the order. The hunt: ${kind}, ${n === 1 ? 'one man' : 'two men'}.` });
  }
  for (const [situation, lines] of Object.entries(MATERIAL.shouts)) {
    for (const [ru, en, who] of lines) {
      const said = who === 'two' ? ' Said to the other man.' : who === 'one' ? ' Said to nobody.' : '';
      add(en, 'dossier: shouts', { ...DISPLAY, russian: ru, note: `Shown under the Russian "${ru}": what it means. Translate the Russian, not the English. When: ${situation}.${said}` });
    }
  }
  const [thing, person] = [' About the washing machine.', ''];
  for (const [situation, pools] of Object.entries(OPERATOR)) {
    pools.forEach((lines, i) => list('operator', lines, { display: true, words: 8, line: 28, lines: 2, note: `The second operator, in the air. When: ${situation}.${i === 1 ? thing : person}` }));
  }
  for (const [ending, lines] of Object.entries(MORE.closings)) {
    for (const [text, , values] of lines) add(text, 'dossier: closing', { ...BY_KEY[text], ...(text.includes('{n}') && values ? { plural: true } : {}), note: `The last line of the report. The hunt ended: ${ending}.${BY_KEY[text] ? ` ${BY_KEY[text].note}` : ''}` });
  }
  for (const [about, lines] of Object.entries(REMARKS)) {
    for (const [text] of lines) add(text, 'remarks', { ...(text.includes('{n}') ? { plural: true } : {}), note: `The clerk on what happened in this very hunt: ${{ lastWords: 'the last thing he shouted', deeds: 'what the man did', hunt: 'the birds' }[about]}. {n} is never 1.` });
  }
  for (const [what, lines] of Object.entries(MORE.next)) list('next', lines, { note: `Between two drones. The last one, or how they are: ${what}.` });
  list('same money', Object.values(MORE.sameMoney).flat(), { note: 'What the drones would have bought instead: a thing at that price, after the label "Same money elsewhere".' });
  for (const row of Object.values(MORE.vehicles)) list('vehicles', row, { note: 'A vehicle written off, in the account.' });
  for (const words of Object.values(MORE.levels)) {
    add(words.title, 'dossier: levels', { chars: 24, word: 12, note: `Name of a sortie, on a narrow coupon. Its order: "${words.order}"` });
    add(words.order, 'dossier: levels', { chars: 115, note: `The order for the sortie "${words.title}".` });
    add(words.adds, 'dossier: levels', { chars: 60, note: `What is new in the sortie "${words.title}".` });
  }
  for (const { title, order, adds, words } of SPECIALS) {
    add(title, 'specials', { chars: 24, note: `Name of a special sortie. Its order: "${order}"` });
    add(order, 'specials', { chars: 115, note: `The order for the special sortie "${title}".` });
    add(adds, 'specials', { chars: 60, note: `What is new in the special sortie "${title}".` });
    if (words.who) add(words.who, 'specials', { chars: 40, note: `Who is out there, on the order for "${title}".` });
    if (words.kind) add(words.kind, 'specials', { note: 'Between commas in the head of the report.' });
    for (const text of [words.won, words.lost]) if (text) add(text, 'specials', { chars: 24, note: `The heading of the report on "${title}", in capitals.` });
    list('specials', (words.closing ?? []).map((line) => [line].flat()[0]), { note: `The last line of the report on "${title}", when it was cleared.` });
    for (const [situation, lines] of Object.entries(words.operator ?? {})) {
      list('specials', lines, { display: true, words: 8, line: 28, lines: 2, note: `The second operator, in the air, in "${title}". When: ${situation}.` });
    }
  }
  for (const [part, lines] of Object.entries(MORE.washer)) list(`washing machine, ${part}`, lines, { note: 'The file of the washing machine, filled in as if it were a man\'s.' });
  for (const [way, lines] of Object.entries(HEAT_LINES)) list('heat', lines, { note: `After an open hunt, after "Heat ... of 5.": ${way}.` });
  add(HANDS_UP, 'dossier', BY_KEY[HANDS_UP]);
  for (const [step, text] of Object.entries(CAL_PROMPTS)) add(text, 'input/calibration.js', { note: `Calibrating the sticks of the radio, step "${step}".` });
  for (const [vehicle, rules] of Object.entries({ ...DAMAGE_RULES, unknown: [FALLBACK_RULE] })) {
    for (const { where } of rules) {
      for (const side of where.includes('{side}') ? ['left', 'right'] : ['']) {
        add(where.replace('{side}', side), 'mission/damage.js', { fills: ['where'], note: `Where a drone hit the ${vehicle}, in the log: "engine deck, destroyed, 20 m/s".` });
      }
    }
  }

  for (const entry of entries.values()) {
    const own = EXAMPLE_OF[entry.key] ?? {};
    const names = [...entry.key.matchAll(/\{(\w+)\}/g)].map(([, name]) => name);
    if (names.length > 0) entry.gaps = Object.fromEntries(names.map((name) => [name, own[name] ?? EXAMPLES[name] ?? '?']));
    if (entry.plural && !entry.gaps) entry.gaps = { n: EXAMPLES.n };
    /* What the paper has room for: src/ui was looked at with everything 30 %
     * longer. */
    if (!entry.display && !entry.chars) entry.chars = Math.round(plainEnglish(entry.key).length * 1.35) + 8;
  }
  return [...entries.values()];
}

/* ---- Checking a table. ---- */

const FOREIGN = { uk: /[ыэёъ]/i, ru: /[іїєґ]/i };
const gapsOf = (text) => [...text.matchAll(/\{(\w+)(?::(\w+))?\}/g)].map(([, name, form]) => ({ name, form }));
const FIGURE = new Set(['n', 'number']);

/* What stands in a gap when a line is measured. */
function exampleIn(table, entry, name) {
  const example = entry.gaps?.[name] ?? EXAMPLES[name] ?? '?';
  const context = ONE_OF.exec(example)?.[1];
  if (!context) return example;
  const words = Object.entries(table).filter(([key]) => key.endsWith(`##${context}`))
    .flatMap(([, value]) => (typeof value === 'string' ? [value] : Object.values(value)));
  return words.reduce((a, b) => (b.length > a.length ? b : a), '');
}

function checkText(text, entry, table, code, form, wrong) {
  const wanted = Object.keys(entry.gaps ?? {});
  const has = gapsOf(text);
  for (const { name } of has) if (!wanted.includes(name) && !entry.also?.includes(name)) wrong(`invented gap {${name}}`);
  for (const name of wanted) {
    const there = has.some((g) => g.name === name || (FIGURE.has(name) && FIGURE.has(g.name)));
    /* "one bird" may do without its figure, and so may "both". */
    if (!there && !(FIGURE.has(name) && /^\d+$|^one$/.test(form ?? ''))) wrong(`missing gap {${name}}`);
  }
  if (/[{}]/.test(text.replace(/\{\w+(:\w+)?\}/g, ''))) wrong('a broken gap');
  if (text.trim() === '') wrong('empty');
  if (text.includes('!') && !entry.key.includes('!')) wrong('raises its voice');
  if (FOREIGN[code]?.test(text)) wrong('a letter of the other language');
  const shown = text.replace(/\{(\w+)(?::\w+)?\}/g, (_, name) => exampleIn(table, entry, name));
  if (entry.display) {
    for (const ch of new Set(shown.toUpperCase())) if (!' \n'.includes(ch) && !CHARS.includes(ch)) wrong(`the display has no ${ch}`);
    const lines = entry.lines === 1 ? [shown] : wrapText(shown, entry.line);
    if (lines.length > entry.lines) wrong(`${lines.length} lines, ${entry.lines} fit`);
    for (const line of lines) if (line.length > entry.line) wrong(`"${line}" has ${line.length} characters, ${entry.line} fit`);
  }
  if (entry.words && shown.split(/\s+/).length > entry.words) wrong(`more than ${entry.words} words`);
  if (entry.chars && shown.length > entry.chars) wrong(`${shown.length} characters, ${entry.chars} fit`);
  if (entry.word) for (const word of shown.split(/[\s-]+/)) if (word.length > entry.word) wrong(`"${word}" is wider than its coupon`);
}

const wantedIn = (entry, code) => !(code === 'ru' && entry.russian && entry.where.every((w) => w === 'dossier: shouts'));

export const missing = (table, code, entries = catalogue()) => entries.filter((e) => wantedIn(e, code) && !Object.hasOwn(table, e.key));

/* What is wrong with what is there; what is not there is missing(). */
export function check(table, code, entries = catalogue()) {
  const faults = [];
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const asked = new Map();        // gap name -> the forms some sentence wants
  for (const [key, value] of Object.entries(table)) {
    const entry = byKey.get(key);
    if (!entry) {
      faults.push(`${key}: nobody asks for this`);
      continue;
    }
    const forms = typeof value === 'string' ? [[null, value]] : Object.entries(value);
    for (const [form, text] of forms) {
      checkText(text, entry, table, code, form, (what) => faults.push(`${key}${form ? ` (${form})` : ''}: ${what}`));
      for (const g of gapsOf(text)) if (g.form) asked.set(g.name, (asked.get(g.name) ?? new Set()).add(g.form));
    }
    if (entry.plural && typeof value !== 'string') {
      for (const form of ['one', 'few', 'many']) if (!(form in value)) faults.push(`${key}: no form for "${form}"`);
    }
  }
  for (const entry of entries) {
    for (const name of entry.fills ?? []) {
      for (const form of asked.get(name) ?? []) {
        const value = table[entry.key];
        if (value !== undefined && (typeof value === 'string' || !(form in value))) faults.push(`${entry.key}: a sentence asks for its form "${form}"`);
      }
    }
  }
  return faults;
}

if (import.meta.main) {
  const [first, second] = process.argv.slice(2);
  const code = first === 'check' ? second : first;
  const table = code ? (await import(`./${code}.js`)).default : null;
  if (first === 'check') {
    const lacks = missing(table, code);
    console.log([...check(table, code), `${lacks.length} missing${lacks.length ? `: bun src/i18n/catalogue.js ${code}` : ''}`].join('\n'));
  } else {
    console.log(JSON.stringify({ glossary: GLOSSARY, keys: table ? missing(table, code) : catalogue() }, null, 1));
  }
}
