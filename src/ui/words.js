/*
 * words.js: the short words and number formats the paper screens share: the
 * order, the wait for the next bird, the report. Pure, no DOM. The long
 * lines are in src/mission/dossier.js.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/* Who is out there, by hunt kind: [one man, two men]. */
const KIND_WORDS = Object.freeze({
  field: ['One man, on foot', 'Two men, on foot'],
  treeline: ['One man, in the trees', 'Two men, in the trees'],
  trench: ['One man, dug in', 'Two men, dug in'],
  moto: ['Two men, one motorcycle', 'Two men, one motorcycle'],
  van: ['Two men, one UAZ van', 'Two men, one UAZ van'],
  armour: ['Armour, two men on top', 'Armour, two men on top'],
  washer: ['One washing machine', 'One washing machine'],
});

export function whoWords(kind, count) {
  const words = KIND_WORDS[kind] ?? KIND_WORDS.field;
  return words[count === 1 ? 0 : 1];
}

const NUMBERS = ['none', 'one', 'two', 'three', 'four', 'five', 'six'];
export const numberWord = (n) => (n === Infinity ? 'as many as it takes' : NUMBERS[n] ?? String(n));

/* The rubber stamp on a file. */
export const FATE_STAMP = Object.freeze({ dead: 'FILE CLOSED', captured: 'HELD', wounded: 'NOT FINISHED', escaped: 'NOT FOUND' });
/* And on the washing machine's. */
export const WASHER_STAMP = Object.freeze({ dead: 'STRUCK OFF', escaped: 'STILL THERE' });

/* One entry of result.people -> how it came to that. */
export function howWords(man) {
  const bird = man.bird ? `Bird ${man.bird}` : 'No bird';
  /* His hands were up: the number, and nothing else. */
  if (man.fate === 'dead' && man.surrendered) return `${bird}.`;
  if (man.fate === 'captured') return man.bird ? `Walked out behind bird ${man.bird}.` : 'Walked out by himself.';
  if (man.fate === 'escaped') return 'None.';
  if (man.fate === 'wounded') return `${bird}, partly.`;
  if (man.how === 'direct') return `${bird}. It hit him.`;
  if (man.how === 'vehicle') return `${bird}, by way of the vehicle.`;
  if (man.how === 'bled') return `${bird}, then some time.`;
  return `${bird}. It did not need to hit him.`;
}

/* The report's heading. */
export function headline(result) {
  if (result.kind === 'washer') return result.outcome === 'cleared' ? 'IT IS DEAD' : 'IT IS STILL THERE';
  const men = result.people ?? [];
  const count = (fate) => men.filter((m) => m.fate === fate).length;
  const dead = count('dead');
  const held = count('captured');
  if (dead === 2) return 'BOTH DEAD';
  if (held === 2) return 'BOTH TAKEN';
  if (dead && held) return 'ONE DEAD, ONE TAKEN';
  if (dead) return men.length === 1 ? 'HE IS DEAD' : 'ONE DEAD';
  if (held) return men.length === 1 ? 'TAKEN' : 'ONE TAKEN';
  if (count('wounded')) return men.length === 1 ? 'HE IS HURT' : 'SOMEBODY IS HURT';
  return result.outcome === 'abandoned' ? 'YOU LEFT' : 'NOBODY';
}

const STRUCK = { ground: 'field', tree: 'tree', house: 'house', trigger: 'air', shot: 'shot down', left: 'given up', strayed: 'flew off' };

/* One entry of result.strikes, for the log: 'field, 9 m off'. */
export function strikeWords(s) {
  const speed = s.impactSpeed > 0 ? `, ${Math.round(s.impactSpeed)} m/s` : '';
  if (s.kind === 'person') return `him${speed}`;
  if (s.kind === 'washer') return `the door${speed}`;
  if (s.kind === 'vehicle') return `${s.where ?? 'vehicle'}, ${s.verdict ?? 'struck'}${speed}`;
  const what = STRUCK[s.kind] ?? s.kind;
  const off = typeof s.nearest === 'number' && !['left', 'strayed', 'shot'].includes(s.kind) ? `, ${metres(s.nearest)} off` : '';
  return what + off;
}

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/* Compass degrees to one of eight points. */
export function compassPoint(degrees) {
  return POINTS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
}

export function pad(value, width) {
  return String(value).padStart(width, '0');
}

/* mission.brief -> 'About 220 m, bearing 140': tens of metres, whole tens of
 * degrees, since the circle it leads to is wider than that. */
export function whereWords({ distance, bearing }) {
  const ten = (n) => Math.round(n / 10) * 10;
  return `About ${ten(distance)} m, bearing ${pad(ten(bearing) % 360, 3)}`;
}

/* 75.4 -> '1:15.4' */
export function clock(seconds) {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}

/* 1234.5 -> '1.23 km', 87.3 -> '87 m' */
export function metres(m) {
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
}
