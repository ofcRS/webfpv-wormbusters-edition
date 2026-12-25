/*
 * notices.js: which one warning the display shows now. The men can shout,
 * shoot and give up within the same second, and a bullet comes three times a
 * second; the player should read one thing at a time. Pure, no DOM; the
 * words are in osdformat.js.
 *
 *   createNotices() -> {
 *     push(event, time),        a person event (src/targets/people.js), or
 *                               one of main.js's own; time in game seconds
 *     current(time, waiting),   { text, sub } or null. waiting: somebody has
 *                               his hands up within reach, and that notice
 *                               stays for as long as he does: first what he
 *                               shouts, then the two keys, never both
 *     clear(),
 *   }
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { noticeFor, BOTH_DIED, SURRENDER_CHOICE } from './osdformat.js';

/* How long a notice stays, seconds. */
export const NOTICE_SECONDS = 2.6;
/* His own words come first, this long; the keys work from the start. */
export const HANDS_SECONDS = 1.4;
/* A higher one is not pushed aside by a lower one while it shows. */
const RANK = { shout: 0, spotted: 1, dismount: 2, shot: 2, died: 3, stopped: 3, strayed: 3, surrender: 4, captured: 5, droneHit: 6 };

export function createNotices() {
  let showing = null;       // { type, notice, until }
  let hands = null;         // the latest surrender: { notice, at }
  const choice = { text: SURRENDER_CHOICE, sub: '' };

  return {
    push(event, time) {
      const notice = noticeFor(event);
      if (!notice) return;
      if (event.type === 'surrender') hands = { notice, at: time };
      const live = showing !== null && time < showing.until;
      /* The next shot of a burst keeps the words of the first; the second of
       * two men makes it both. */
      if (live && showing.type === event.type) {
        if (event.type === 'died' && event.id !== showing.id) showing.notice = { ...showing.notice, text: BOTH_DIED };
        showing.until = time + NOTICE_SECONDS;
        return;
      }
      if (live && (RANK[event.type] ?? 0) < (RANK[showing.type] ?? 0)) return;
      showing = { type: event.type, id: event.id, notice, until: time + NOTICE_SECONDS };
    },
    current(time, waiting = false) {
      if (showing !== null && time < showing.until && showing.type !== 'surrender') return showing.notice;
      if (!waiting || !hands) return null;
      return time < hands.at + HANDS_SECONDS ? hands.notice : choice;
    },
    clear() {
      showing = null;
      hands = null;
    },
  };
}
