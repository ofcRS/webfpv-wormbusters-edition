/*
 * result.js: the report: one personnel file per man, the account, the last
 * line, and the way on.
 *
 * INTERFACE (docs/interfaces.md, "Briefing and result screens")
 *
 *   createResult(container) -> {
 *     show({ result, seed, onRetry, onNewSeed }),
 *     hide(),
 *   }
 *
 * Shown while mission.state is 'result'. result is mission.result (see
 * buildResult in src/mission/mission.js). onRetry() restarts the same seed,
 * onNewSeed() takes a new one; main.js also binds them to R and N.
 * container is the #screens element.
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
import { HANDS_UP, lostNote } from '../mission/dossier.js';
import { FATE_STAMP, headline, howWords, strikeWords, clock, pad } from './words.js';

const POCKETS = new URL('../../assets/pockets/', import.meta.url);
const KIND = { field: 'field', treeline: 'tree line', trench: 'trench', moto: 'motorcycle', van: 'van', armour: 'armour' };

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

export function createResult(container) {
  const title = el('h1', { className: 'outcome' });
  const where = el('p', { className: 'form-no' });
  const sheets = el('div', { className: 'files' });
  const ledger = el('dl');
  const log = el('ol', { className: 'log' });
  const line = el('p', { className: 'closing' });
  const retry = el('button', { className: 'go' }, 'RETRY', el('kbd', {}, 'R'));
  const fresh = el('button', { className: 'go' }, 'NEW HUNT', el('kbd', {}, 'N'));
  const screen = makeScreen(
    container, '',
    el('header', { className: 'report-head' }, title, where),
    sheets,
    el('section', { className: 'paper ledger' }, el('h2', {}, 'Account'), ledger),
    el('section', { className: 'end' }, line, log, el('div', { className: 'choices' }, retry, fresh)),
  );
  screen.panel.firstElementChild.remove();       // the plain menu heading
  screen.panel.classList.add('desk', 'report');
  screen.panel.parentElement.classList.add('opaque');

  return {
    show({ result, seed, onRetry, onNewSeed }) {
      const men = result.people;
      screen.panel.classList.toggle('single', men.length < 2);
      title.textContent = headline(result);
      where.textContent = `Hunt ${pad(seed, 6)}, ${KIND[result.kind] ?? result.kind}, ${clock(result.flightTime)} in the air`;
      sheets.replaceChildren(...men.map((m) => fileSheet(m, seed)));
      ledger.replaceChildren(...rows(result.ledger));
      log.replaceChildren(...result.strikes.map((s) => el('li', {}, `Bird ${s.bird}: ${strikeWords(s)}`)));
      line.textContent = result.line;
      retry.onclick = () => onRetry();
      fresh.onclick = () => onNewSeed();
      screen.show();
    },
    hide: screen.hide,
  };
}
