/*
 * i18n.test.js: the languages. say() and count(); that the English is word
 * for word what it was before there were others; that everything the game can
 * say is in the catalogue the translators work from; and that the tables hold:
 * gaps, letters, lengths, plural forms.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  LANGS, browserLang, count, lang, listen, number, onLang, plainEnglish, pluralForm, say, setLang, setTable, term, unsaid,
} from '../src/i18n/index.js';
import uk from '../src/i18n/uk.js';
import ru from '../src/i18n/ru.js';
import { catalogue, check, hiddenKeys, missing } from '../src/i18n/catalogue.js';
import {
  HANDS_UP, OPERATOR, closing, heatLine, intelLine, levelWords, lostNote, makeFile, nextLine, operatorLine, shout, washerFile,
} from '../src/mission/dossier.js';
import {
  bestWords, clock, compassPoint, deviceWords, fateStamp, headline, howWords, kindWord, metres, numberWord, placeWords,
  strikeWords, washerStamp, whereWords, whoWords,
} from '../src/ui/words.js';
import { noticeFor, osdItems, warnings } from '../src/ui/osdformat.js';
import { countWords } from '../src/ui/nextbird.js';
import { CHARS } from '../src/ui/osdfont.js';
import { makeTelemetry } from '../src/sim/flight.js';

const TABLES = { uk, ru };

/* The modules are shared by all test files. */
afterEach(() => {
  listen(null);
  setTable('uk', uk);
  setTable('ru', ru);
  setLang('en');
});

/* ---- Everything a hunt says, for some seeds. ---- */

const KINDS = ['field', 'treeline', 'trench', 'moto', 'van', 'armour'];
const LEVELS = ['whitegoods', 'standing', 'footprints', 'warm', 'hands', 'two', 'shooter', 'moto', 'van', 'armour', 'open'];
const FATES = [
  ['dead'], ['escaped'], ['wounded'], ['captured'], ['dead', 'dead'], ['dead', 'escaped'], ['dead', 'wounded'], ['captured', 'dead'],
  ['captured', 'captured'], ['captured', 'escaped'], ['escaped', 'escaped'], ['wounded', 'wounded'],
];
const FIELDS = [
  'name', 'age', 'region', 'family', 'before', 'reason', 'service', 'pocket', 'pocketImage', 'paidImage', 'portrait', 'messageTo', 'message', 'paid', 'prisoner',
];
const STRIKES = ['ground', 'tree', 'house', 'shot', 'trigger', 'vehicle', 'person', 'left', 'strayed'];

function hunts(seeds, put) {
  for (let seed = 1; seed <= seeds; seed += 1) {
    const files = [makeFile(seed, 0), makeFile(seed, 1)];
    for (const file of files) put(FIELDS.map((k) => file[k]));
    for (const fates of FATES) {
      const none = !fates.includes('dead') && !fates.includes('captured');
      const result = {
        outcome: none ? (seed % 2 ? 'nothing' : 'abandoned') : 'cleared', kind: KINDS[seed % 6], vehicle: [null, 'tank', 'apc', 'moto', 'van'][seed % 5],
        birdsUsed: seed % 4, birdsTotal: 3, flightTime: seed * 1.7,
        strikes: [{ kind: ['tree', 'house', 'shot', 'ground'][seed % 4], verdict: seed % 3 ? 'destroyed' : 'damaged' }],
        people: fates.map((fate, id) => ({
          id, fate, surrendered: fate === 'dead' && seed % 11 === 0, how: ['blast', 'direct', 'bled', 'vehicle'][seed % 4], bird: 1 + (seed % 3), file: files[id],
        })),
      };
      put(closing(result, seed));
      put(headline(result));
      put(result.people.map(howWords));
    }
    for (let again = 0; again < 3; again += 1) put(washerFile(seed, again));
    for (const outcome of ['cleared', 'abandoned']) {
      put(closing({ outcome, kind: 'washer', birdsUsed: seed % 4, flightTime: seed, people: [], strikes: [] }, seed));
    }
    for (const kind of [...KINDS, 'washer']) {
      for (const n of [1, 2]) {
        put(intelLine(kind, n, seed, seed % 2 ? 'tank' : 'apc'));
        put(whoWords(kind, n));
      }
    }
    for (const what of Object.keys(OPERATOR)) put([operatorLine(what, seed, seed % 5), operatorLine(what, seed, 1, true)]);
    for (const what of ['spotted', 'shot', 'droneHit', 'surrender', 'died', 'dismount', 'shout']) put(shout(what, seed, seed % 9, 1 + (seed % 2)));
    for (const fate of ['escaped', 'wounded']) put(lostNote(fate, seed, seed % 2));
    put([heatLine(2, 3, seed), heatLine(4, 2, seed), heatLine(0, 0, seed), heatLine(5, 5, seed)]);
    const [ok, hurt, dead, held] = [{ health: 'ok' }, { health: 'wounded' }, { health: 'dead' }, { health: 'ok', captured: true }];
    for (const kind of STRIKES) {
      for (const men of [[ok], [ok, ok], [hurt], [dead, ok], [dead, hurt], [held, ok]]) {
        put(nextLine({ bird: 1 + (seed % 3), kind, cause: null, nearest: seed % 40 }, men, seed));
        if (seed < 3) put(countWords(men));
      }
    }
    for (const kind of [...STRIKES, 'washer']) {
      put(strikeWords({ kind, nearest: seed * 7.3, impactSpeed: (seed % 3) * 6.4, where: 'track, left side', verdict: 'disabled' }));
    }
    put([compassPoint(seed), whereWords({ distance: seed * 3, bearing: seed }), clock(seed * 1.37), metres(seed * 9.1), numberWord(seed % 9)]);
  }
  for (const id of LEVELS) {
    const words = levelWords(id);
    put([words.title, words.order, words.adds]);
  }
  put([countWords([]), numberWord(Infinity), HANDS_UP]);
}

/* The same for more than two of them, and for men who are driven on. */
const CREWS = [
  { dead: 11, wounded: 5, escaped: 2 }, { dead: 18 }, { dead: 9 }, { dead: 9, captured: 9 }, { captured: 18 }, { captured: 3, escaped: 15 }, { wounded: 18 }, { escaped: 18 },
];
function crowds(seeds, put) {
  const files = [makeFile(1, 0), makeFile(1, 1)];
  for (let id = 0; id < 24; id += 1) {
    const file = makeFile(seeds, id);
    put(FIELDS.map((k) => file[k]));
  }
  const aboard = [{ health: 'ok', vehicle: 0 }, { health: 'wounded', vehicle: 0 }];
  for (let seed = 1; seed <= seeds; seed += 1) {
    put([intelLine('lorry', 18, seed, 'truck'), whoWords('lorry', 18), kindWord('lorry')]);
    for (const crew of CREWS) {
      const fates = Object.entries(crew).flatMap(([fate, n]) => Array(n).fill(fate));
      const result = {
        outcome: seed % 3 ? 'cleared' : 'abandoned', kind: 'lorry', vehicle: 'truck', birdsUsed: 1 + (seed % 3), birdsTotal: 3, flightTime: seed,
        strikes: [{ kind: 'vehicle', verdict: 'destroyed' }], people: fates.map((fate, id) => ({ id, fate, surrendered: false, how: 'vehicle', bird: 1, file: files[id % 2] })),
      };
      put([closing(result, seed), headline(result)]);
      const health = { dead: 'dead', wounded: 'wounded', escaped: 'ok', captured: 'ok' };
      const men = fates.map((fate) => ({ health: health[fate], captured: fate === 'captured' }));
      put([countWords(men), nextLine({ bird: seed, kind: 'vehicle' }, men, seed)]);
    }
    put(nextLine({ bird: seed, kind: 'ground', nearest: 5 }, aboard, seed));
  }
}

/* ---- say(), count() and the rest. ---- */

describe('saying it', () => {
  test('English is its own table, and a note to the translator is not read out', () => {
    expect(say('Sortie {n} of {total}', { n: 3, total: 10 })).toBe('Sortie 3 of 10');
    expect(say('Taken##how he was captured')).toBe('Taken');
    expect(say('{gone} stays')).toBe('{gone} stays');
    expect(say('A {kind}.', { kind: term('van##kind') })).toBe('A van.');
    expect(count(1, 'one bird', '{n} birds')).toBe('one bird');
    expect(count(0, 'one bird', '{n} birds')).toBe('0 birds');
    expect(count(1, null, 'Bird {n}')).toBe('Bird 1');
    expect(plainEnglish('one##of birds')).toBe('one');
    expect(number(1234567)).toBe('1,234,567');
    expect(number(1234.56, 1)).toBe('1,234.6');
  });

  test('another language: gaps in any order, the form the sentence asks for, English where it is lacking', () => {
    setTable('uk', {
      'From {region}, {n}.': '{n}: у {region:loc}.', 'In {region}.': '{region}',
      'Tula region': { nom: 'Тульська область', loc: 'Тульській області' }, 'Omsk region': 'Омська область',
    });
    setLang('uk');
    unsaid.clear();
    expect(say('From {region}, {n}.', { n: 2, region: term('Tula region') })).toBe('2: у Тульській області.');
    expect(say('In {region}.', { region: term('Tula region') })).toBe('Тульська область');
    expect(say('From {region}, {n}.', { n: 2, region: term('Omsk region') })).toBe('2: у Омська область.');
    expect(unsaid.size).toBe(0);
    expect(say('Nobody translated {n}##yet', { n: 4 })).toBe('Nobody translated 4');
    expect(say('constructor')).toBe('constructor');
    expect([...unsaid]).toEqual(['Nobody translated {n}##yet', 'constructor']);
    expect(number(1234567)).toBe('1\u00a0234\u00a0567');
    expect(number(1234.56, 1)).toBe('1\u00a0234,6');
  });

  test('plural forms go by the last figures; an exact number goes first', () => {
    const forms = (list) => list.map(pluralForm);
    expect(forms([1, 21, 101])).toEqual(['one', 'one', 'one']);
    expect(forms([2, 3, 4, 22, 104])).toEqual(['few', 'few', 'few', 'few', 'few']);
    expect(forms([0, 5, 11, 12, 13, 14, 19, 20, 111, 112])).toEqual(Array(10).fill('many'));
    setTable('ru', { '{n} birds': { 1: 'одна', one: '{n} птица', few: '{n} птицы', many: '{n} птиц' }, '{n} days': { many: '{n} дней' } });
    setLang('ru');
    expect([1, 2, 5, 11, 21, 23].map((n) => count(n, 'one bird', '{n} birds'))).toEqual(['одна', '2 птицы', '5 птиц', '11 птиц', '21 птица', '23 птицы']);
    expect(count(1, 'a day', '{n} days')).toBe('1 дней');
  });

  test('who listens hears every change once, and no change that is none', () => {
    const heard = [];
    const stop = onLang((code) => heard.push(code));
    setLang('uk');
    setLang('uk');
    setLang('de');
    expect(lang()).toBe('uk');
    setLang('ru');
    stop();
    setLang('en');
    expect(heard).toEqual(['uk', 'ru']);
  });

  test('a new player gets the language of his browser, if it is one of the three', () => {
    expect(LANGS).toEqual(['en', 'uk', 'ru']);
    expect(['uk-UA', 'ru', 'RU-ru', 'en-GB', 'de-DE', 'u', '', undefined].map((l) => browserLang(l ?? '')))
      .toEqual(['uk', 'ru', 'ru', 'en', 'en', 'en', 'en', 'en']);
  });
});

/* ---- The English of before. ---- */

test('the English is word for word what it was', () => {
  /* Whoever changes the English on purpose takes it anew. Last done when the
   * report got its photographs, the weak lines went, the truck came and so did the town. */
  const hash = createHash('sha256');
  let n = 0;
  const put = (said) => {
    n += 1;
    hash.update(`${JSON.stringify(said)}\n`);
  };
  hunts(200, put);
  crowds(40, put);
  expect(n).toBe(32864);
  expect(hash.digest('hex')).toBe('9095e98c0c8cd49eb1bfbda4649214e3e3de7f6cb868c47ed4e4771a4a0ac535');
}, 60000);

/* ---- The same hunt in all three. ---- */

test('the language changes the words and never the man: same seed, same lines chosen', () => {
  const asked = {};
  for (const code of LANGS) {
    /* A table that says which line it was. */
    if (code !== 'en') setTable(code, new Proxy({}, { getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true, value: '' }), get: (_, key) => `<${String(key)}>` }));
    setLang(code);
    const keys = [];
    listen((key) => keys.push(key));
    for (let seed = 1; seed <= 60; seed += 1) {
      const file = makeFile(seed, seed % 2);
      intelLine('field', 1, seed);
      levelWords(LEVELS[seed % LEVELS.length]).order;
      nextLine({ bird: 1, kind: 'tree', nearest: 5 }, [{ health: 'ok' }], seed);
      keys.push(file.age, file.pocketImage, file.portrait);
    }
    listen(null);
    asked[code] = keys;
  }
  expect(asked.uk).toEqual(asked.en);
  expect(asked.ru).toEqual(asked.en);
});

test('what he shouts: his Russian, and under it what it means; in Russian once', () => {
  const event = { type: 'shot', id: 0, line: { ru: 'Мимо', en: 'Missed' } };
  setTable('uk', { Missed: 'Повз' });
  expect(noticeFor(event).sub).toContain('Мимо');
  expect(noticeFor(event).sub).toContain('Missed');
  setLang('uk');
  expect(noticeFor(event).sub).toContain('Мимо');
  expect(noticeFor(event).sub).toContain('Повз');
  setLang('ru');
  expect(noticeFor(event).sub.split('Мимо').length).toBe(2);
  expect(noticeFor(event).sub).not.toContain('Missed');
});

/* ---- The catalogue. ---- */

describe('the catalogue', () => {
  const entries = catalogue();
  const keys = new Map(entries.map((e) => [e.key, e]));

  test('it has everything the game asks for', () => {
    const asked = new Set();
    listen((key) => asked.add(key));
    hunts(120, () => {});
    crowds(40, () => {});
    for (const n of [0, 1, 2, 5, 7]) bestWords({ birds: n, seconds: 61.2 });
    for (const verdict of ['destroyed', 'disabled', 'damaged', 'struck']) strikeWords({ kind: 'vehicle', where: 'engine compartment, right side', verdict, impactSpeed: 20, nearest: 3 });
    for (const fate of ['dead', 'captured', 'wounded', 'escaped']) fateStamp(fate);
    washerStamp('dead');
    washerStamp('escaped');
    placeWords({ distance: 1800, bearing: 45 });
    for (const device of [null, { name: 'Pocket', kind: 'radio', calibrated: false }, { name: 'Pad', kind: 'gamepad', calibrated: true }]) deviceWords(device);
    const flying = Object.assign(makeTelemetry(), {
      source: 'keyboard', device: '', calibrated: true, cameraTilt: 0.5, lastContact: null, volts: 24, amps: 1, throttle: 0, speed: 1, altitude: 1, bird: 2,
    });
    for (const armState of ['disarmed', 'armed', 'refused', 'crashed']) {
      for (const more of [{ birds: 3, picture: 'day' }, { birds: Infinity, picture: 'night', source: 'radio', calibrated: false }, { birds: 1, spotter: true, picture: 'thermal' }]) {
        const t = { ...flying, armState, link: 0.4, ...more };
        warnings(t, 1);
        osdItems(t, 1);
      }
    }
    for (const type of ['spotted', 'shot', 'droneHit', 'surrender', 'died', 'dismount', 'captured', 'strayed']) {
      for (const two of [false, true]) noticeFor({ type, id: 0, two, line: null });
    }
    asked.delete('');
    expect(asked.size).toBeGreaterThan(900);
    expect([...asked].filter((key) => !keys.has(key))).toEqual([]);
  }, 60000);

  test('it could read every call: a literal, and not one of two', () => {
    expect(hiddenKeys()).toEqual([]);
  });

  test('every gap has an example, and no key comes twice', () => {
    expect(keys.size).toBe(entries.length);
    for (const { key, gaps = {} } of entries) for (const [name, example] of Object.entries(gaps)) expect(`${key} ${name}: ${example}`).not.toEndWith(': ?');
  });

  test('the English itself fits the display, so the limits are honest', () => {
    const wide = entries.filter((e) => e.display).flatMap((e) => check({ [e.key]: plainEnglish(e.key) }, 'en', [e]));
    /* A shout has Russian above it and may be as long as it is. */
    expect(wide.filter((fault) => !/raises/.test(fault))).toEqual([]);
  });

  test('the check finds what is wrong', () => {
    const faults = check({
      'Nobody asks for this': 'x',
      'Sortie {n} of {total}': 'Виліт {n}',
      'Heat {n} of {max}': 'Напруга {n} з {max}, {what}',
      Best: 'Рекорд!',
      Where: 'Гдеы',
      SPENT: 'ДУЖЕ ДОВГЕ СЛОВО ТУТ',
      'DAY': '日',
      'White goods': 'Електропобутова техніка',
      '{number} birds, {time}': { one: '{n} птах, {time}', many: '{n} птахів, {time}' },
    }, 'uk', entries).join('\n');
    for (const fault of [
      'Nobody asks for this: nobody asks', 'missing gap {total}', 'invented gap {what}', 'Best: raises its voice', 'Where: a letter of the other language',
      'SPENT: "ДУЖЕ', 'the display has no 日', 'is wider than its coupon', 'no form for "few"',
    ]) expect(faults).toContain(fault);
  });

  test('a gap that takes one of some words is measured with the longest of them', () => {
    const line = { '{title}, {kind}, {time} in the air': '{title}, {kind}, {time} у повітрі' };
    expect(check({ ...line, 'field##kind of hunt': 'поле', 'van##kind of hunt': 'буханка' }, 'uk', entries)).toEqual([]);
    expect(check({ ...line, 'field##kind of hunt': 'поле', 'van##kind of hunt': 'автомобіль підвищеної прохідності' }, 'uk', entries).join()).toContain('characters, 54 fit');
  });

  test('a form that a sentence asks for has to be there', () => {
    const table = { 'In the {region} they are already knocking at the next door.': 'У {region:loc} вже стукають.', 'Tula region': { nom: 'Тульська область' } };
    expect(check(table, 'uk', entries)).toContain('Tula region: a sentence asks for its form "loc"');
  });
});

/* ---- The tables. ---- */

for (const [code, table] of Object.entries(TABLES)) {
  describe(code, () => {
    const entries = catalogue();
    const lacks = missing(table, code, entries);

    test('what is there is right', () => {
      expect(check(table, code, entries)).toEqual([]);
    });

    /* PENDING until the table is written: it wakes up by itself once more
     * than half of it is there, and then nothing may be missing. */
    test.skipIf(lacks.length > entries.length / 2)('nothing is missing', () => {
      expect(lacks.map((e) => e.key)).toEqual([]);
    });
  });
}

test('the display has the letters of all three', () => {
  for (const ch of 'АБВГҐДЕЄЖЗИІЇЙКЛМНОПРСТУФХЦЧШЩЬЮЯЁЪЫЭ') expect(CHARS).toContain(ch);
});
