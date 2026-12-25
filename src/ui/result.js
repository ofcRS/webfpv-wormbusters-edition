/*
 * result.js: the report: one personnel file per man, the account, the last
 * line, and the way on.
 *
 * INTERFACE (docs/interfaces.md, "Briefing and result screens")
 *
 *   createResult(container) -> {
 *     show({ result, seed, level, next, offerSkip, done, again, heat,
 *            onNext, onRetry, onSkip }),
 *     press(code) -> bool,    Enter, KeyR or KeyN: the button with that key
 *     hide(),
 *   }
 *
 * Shown while mission.state is 'result'. result is mission.result (see
 * buildResult in src/mission/mission.js). level is the sortie just flown;
 * next is the one NEXT leads to, both with an id, and next may be null;
 * offerSkip is progress.offersSkip(level.id); done, that it was cleared
 * before or now; again, how often this report has been read before; heat is { before, after },
 * after an open hunt only. onNext() goes on, onRetry() flies the same again,
 * onSkip() gives the sortie up for good. main.js hands Enter, R and N to
 * press, so a key does what the button with its name on it says.
 * container is the #screens element.
 *
 *   reportChoices({ outcome, open, offerSkip, done }) -> [{ id, label, codes, key }]
 * is the pure part: which buttons, the first of them the big one.
 *
 * WHAT A FILE SHOWS depends on how it ended. Dead: everything, and what came
 * after. Captured: everything, and how he is getting on. Dead with his hands
 * up: everything, then HANDS_UP and nothing after it. Wounded: what fell out
 * of his pocket. Escaped: an empty form, because he still has the rest.
 *
 * Every size in the report is in units of --u, a share of the window, so
 * two files fit without scrolling at any 16:9 size.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { el, makeScreen } from './dom.js';
import { HANDS_UP, lostNote, washerFile, levelWords, heatLine } from '../mission/dossier.js';
import { washerMugshot } from './mugshot.js';
import { FATE_STAMP, WASHER_STAMP, headline, howWords, strikeWords, clock, pad } from './words.js';

const POCKETS = new URL('../../assets/pockets/', import.meta.url);
const KIND = { field: 'field', treeline: 'tree line', trench: 'trench', moto: 'motorcycle', van: 'van', armour: 'armour', washer: 'appliance' };

/* A cleared sortie goes on, a failed one is flown again; the open hunt
 * always goes on, there being nothing to finish. One that was cleared some
 * other day may be left as it is. */
export function reportChoices({ outcome, open = false, offerSkip = false, done = false }) {
  if (outcome === 'cleared' || open) {
    return [{ id: 'next', label: 'NEXT', codes: ['Enter'], key: 'ENTER' }, { id: 'retry', label: 'RETRY', codes: ['KeyR'], key: 'R' }];
  }
  const out = [{ id: 'retry', label: 'RETRY', codes: ['Enter', 'KeyR'], key: 'ENTER' }];
  if (done) out.push({ id: 'next', label: 'NEXT', codes: ['KeyN'], key: 'N' });
  else if (offerSkip) out.push({ id: 'skip', label: 'SKIP', codes: ['KeyN'], key: 'N' });
  return out;
}

function rows(pairs) {
  return pairs.flatMap(([k, v, className]) => [el('dt', {}, k), el('dd', { className: className ?? '' }, v)]);
}

/* The photograph, or the space for one. */
function photograph(name, note) {
  const frame = el('div', { className: name ? 'photo' : 'photo none' });
  const blank = () => { frame.className = 'photo none'; frame.replaceChildren(el('span', {}, note)); };
  if (name) frame.append(el('img', { src: new URL(`${name}.jpg`, POCKETS).href, alt: note, onerror: blank }));
  else blank();
  return frame;
}

function fileSheet(man, seed) {
  const f = man.file;
  const flat = man.fate === 'dead' && man.surrendered;
  const known = man.fate === 'dead' || man.fate === 'captured';
  /* The family's kitchen table is only for the family of a dead man. */
  const photo = man.fate === 'dead' && !flat ? f.pocketImage : f.pocketPhoto;
  const sheet = el('article', { className: `paper file ${man.fate}` });
  const stamp = flat ? [] : [el('span', { className: 'rubber' }, FATE_STAMP[man.fate])];

  const left = el('div', { className: 'evidence' });
  if (known) {
    left.append(
      photograph(photo, 'No photograph'),
      el('h3', {}, photo === 'gift' ? 'Received by the family' : 'Pockets'),
      el('ul', {}, ...(photo === 'gift' ? [f.paid] : f.pocket).map((t) => el('li', {}, t))),
    );
    if (photo === 'gift') left.append(el('h3', {}, 'Pockets'), el('ul', {}, ...f.pocket.slice(2).map((t) => el('li', {}, t))));
  } else if (man.fate === 'wounded') {
    left.append(photograph(f.pocketPhoto, 'No photograph'), el('h3', {}, 'Dropped'), el('ul', {}, el('li', {}, f.pocket[0])));
  } else {
    left.append(photograph(null, 'No photograph'), el('h3', {}, 'Pockets'), el('ul', {}, el('li', {}, 'With him.')));
  }

  const right = el('div', { className: 'particulars' });
  if (known) {
    right.append(
      el('p', { className: 'who' }, el('b', {}, f.name), ` ${f.age}`),
      el('dl', { className: 'form' }, ...rows([
        ['From', f.region], ['Family', f.family], ['Before', f.before], ['Signed for', f.reason], ['Service', f.service],
        [man.fate === 'dead' ? 'Cause' : 'Taken', howWords(man)],
      ])),
      el('blockquote', {}, el('cite', {}, f.messageTo), f.message),
    );
    if (flat) right.append(el('p', { className: 'hands-up' }, HANDS_UP));
    else if (man.fate === 'captured') right.append(el('p', { className: 'after' }, el('i', {}, 'Remarks'), f.prisoner));
    else if (photo !== 'gift') right.append(el('p', { className: 'after' }, el('i', {}, 'Paid'), f.paid));
  } else {
    right.append(
      el('p', { className: 'who unknown' }, el('b', {}, 'Not known')),
      el('dl', { className: 'form blank' }, ...rows([['From', ''], ['Family', ''], ['Before', ''], ['Signed for', ''], ['Service', ''], ['Cause', howWords(man)]])),
      el('p', { className: 'after' }, el('i', {}, 'Remarks'), lostNote(man.fate, seed, man.id)),
    );
    if (man.surrendered && man.fate === 'wounded') right.append(el('p', { className: 'hands-up' }, HANDS_UP));
  }
  sheet.append(el('header', {}, el('span', {}, 'Personal file'), el('span', {}, `Form 9, sheet ${man.id + 1}`)), ...stamp, left, right);
  return sheet;
}

/* The washing machine has one too. Somebody filled it in to the end. */
function washerSheet(result, seed, again) {
  const f = washerFile(seed, again);
  const done = result.outcome === 'cleared';
  const sheet = el('article', { className: `paper file washer ${done ? 'dead' : 'escaped'}` });
  const bird = result.birdsUsed === 1 ? 'Bird 1. It did not move.' : `Bird ${result.birdsUsed}. It had not moved for any of them.`;
  sheet.append(
    el('header', {}, el('span', {}, 'Personal file'), el('span', {}, 'Form 9, sheet 1. No form exists for appliances')),
    el('span', { className: 'rubber' }, WASHER_STAMP[done ? 'dead' : 'escaped']),
    el('div', { className: 'evidence' },
      el('div', { className: 'photo mugshot' }, washerMugshot()),
      el('h3', {}, done ? 'In the drum' : 'Believed to be in the drum'),
      el('ul', {}, ...f.pocket.map((t) => el('li', {}, t)))),
    el('div', { className: 'particulars' },
      el('p', { className: 'who' }, el('b', {}, f.name), `, ${f.age}`),
      el('dl', { className: 'form' }, ...rows([
        ['From', f.region], ['Family', f.family], ['Before', f.before], ['Signed for', f.reason], ['Service', f.service],
        ['Cause', done ? bird : 'None.'],
      ])),
      el('blockquote', {}, el('cite', {}, f.messageTo), f.message),
      el('p', { className: 'after' }, el('i', {}, done ? 'Paid' : 'Remarks'), done ? f.paid : f.lost)),
  );
  return sheet;
}

export function createResult(container) {
  const title = el('h1', { className: 'outcome' });
  const where = el('p', { className: 'form-no' });
  const sheets = el('div', { className: 'files' });
  const ledger = el('dl');
  const log = el('ol', { className: 'log' });
  const line = el('p', { className: 'closing' });
  const warmth = el('p', { className: 'warmth' });
  const onward = el('p', { className: 'onward' });
  const choices = el('div', { className: 'choices' });
  const screen = makeScreen(
    container, '',
    el('header', { className: 'report-head' }, title, where),
    sheets,
    el('section', { className: 'paper ledger' }, el('h2', {}, 'Account'), ledger),
    el('section', { className: 'end' }, line, warmth, log, onward, choices),
  );
  screen.panel.firstElementChild.remove();       // the plain menu heading
  screen.panel.classList.add('desk', 'report');
  screen.panel.parentElement.classList.add('opaque');

  /* code of a key -> what it does now. */
  let keys = new Map();

  return {
    show({ result, seed, level = null, next = null, offerSkip = false, done = false, again = 0, heat = null, onNext, onRetry, onSkip }) {
      const men = result.people;
      const does = { next: onNext, retry: onRetry, skip: onSkip };
      screen.panel.classList.toggle('single', men.length < 2);
      title.textContent = headline(result);
      where.textContent = `${level && level.id !== 'open' ? levelWords(level.id).title : `Hunt ${pad(seed, 6)}`}, ${KIND[result.kind] ?? result.kind}, ${clock(result.flightTime)} in the air`;
      sheets.replaceChildren(...(result.kind === 'washer' ? [washerSheet(result, seed, again)] : men.map((m) => fileSheet(m, seed))));
      ledger.replaceChildren(...rows(result.ledger));
      /* With no limit of birds only the last few are worth the paper. */
      log.replaceChildren(...result.strikes.slice(-5).map((s) => el('li', {}, `Bird ${s.bird}: ${strikeWords(s)}`)));
      warmth.textContent = heat ? heatLine(heat.before, heat.after, seed) : '';
      line.textContent = result.line;
      const offered = reportChoices({ outcome: result.outcome, open: level?.id === 'open', offerSkip, done });
      const goesOn = offered[0].id === 'next' && next && next.id !== level?.id;
      onward.replaceChildren(...(goesOn ? [el('b', {}, `${levelWords(next.id).title}. `), levelWords(next.id).order] : []));
      keys = new Map();
      choices.replaceChildren(...offered.map(({ id, label, codes, key }, i) => {
        for (const code of codes) keys.set(code, does[id]);
        return el('button', { className: i === 0 ? 'go first' : 'go', onclick: () => does[id]() }, label, el('kbd', {}, key));
      }));
      screen.show();
      choices.firstElementChild.focus();
    },
    press(code) {
      const act = keys.get(code);
      act?.();
      return Boolean(act);
    },
    hide() {
      keys = new Map();
      screen.hide();
    },
  };
}
