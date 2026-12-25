/*
 * osdformat.js: what the on-screen display says and where on its character
 * grid, as plain data. No DOM, so it runs under `bun test`
 * (tests/osd.test.js). src/ui/osd.js draws what this returns.
 *
 * Only glyphs from src/ui/osdfont.js may appear in the strings: Latin and
 * Cyrillic capitals, digits, punctuation and the icons.
 *
 * Fields the hunt adds to the telemetry (all optional): bird, birds
 * (Infinity when nobody is counting), link (0..1), thermal, spotter, notice. notice is { text, sub } or null: text is
 * the warning under the craft name, sub the words shouted from the ground,
 * under the crosshair, or at the bottom of the spotter's picture. noticeFor(event) makes one from a person event of
 * src/targets/people.js, or from one of main.js's own: { type: 'captured' }
 * when the player has taken him, 'stopped' for the washing machine and
 * 'strayed' for a bird that flew off; null for an event with nothing to show.
 * shoutLow (true: at the foot of the picture) says where the shouted words go
 * in a drone that levels itself; shoutLowAt decides it. Which of them shows at
 * any moment is src/ui/notices.js.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const ICON = Object.freeze({ battery: '▮', home: '⌂', up: '↑' });

/* The pack is a 6S: telemetry volts / 6 is the per-cell figure pilots watch. */
export const CELLS = 6;

/* Seconds as MM:SS, the way a Betaflight timer shows flight time. */
export function formatTime(seconds) {
  const s = Math.min(99 * 60 + 59, Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0)));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function formatVolts(volts) {
  return `${Math.max(0, volts).toFixed(1).padStart(4)}V`;
}

export function formatCellVolts(volts, cells = CELLS) {
  return `${(Math.max(0, volts) / cells).toFixed(2)}V`;
}

export function formatAmps(amps) {
  return `${Math.max(0, amps).toFixed(1).padStart(5)}A`;
}

/* Stick position 0..1 as a whole percentage. */
export function formatThrottle(throttle) {
  return `${String(Math.round(Math.min(1, Math.max(0, throttle)) * 100)).padStart(3)}%`;
}

/* m/s in, whole km/h out. */
export function formatSpeed(metresPerSecond) {
  return String(Math.round(Math.abs(metresPerSecond) * 3.6)).padStart(3);
}

/* One decimal while it matters (near the ground), whole metres above. */
export function formatAltitude(metres) {
  const m = Math.max(0, metres);
  return (m < 100 ? m.toFixed(1) : String(Math.round(m))).padStart(5);
}

/*
 * Telemetry heading is radians counter-clockwise from north; a compass
 * counts clockwise: 0 north, 90 east, 180 south, 270 west.
 */
export function compassDegrees(heading) {
  const deg = Math.round((-heading * 180) / Math.PI) % 360;
  return (deg + 360) % 360;
}

export function formatHeading(heading) {
  return String(compassDegrees(heading)).padStart(3, '0');
}

/* Distance over the ground; height does not count, as on a real OSD. */
export function homeDistance(pos, home) {
  return Math.hypot(pos.x - home.x, pos.y - home.y);
}

export function formatDistance(metres) {
  return String(Math.min(99999, Math.round(metres))).padStart(4);
}

/*
 * Remembers where the bird was parked. Flight time restarts at a spawn, so
 * a time that went backwards, or is still zero, means a new home.
 */
export function createHomeTracker() {
  const home = { x: 0, y: 0, z: 0 };
  let lastTime = Infinity;
  return {
    /* Distance from home, metres. pos is copied, never kept. */
    update(time, pos) {
      if (time < lastTime || time === 0) {
        home.x = pos.x;
        home.y = pos.y;
        home.z = pos.z;
      }
      lastTime = time;
      return homeDistance(pos, home);
    },
  };
}

/* What the display calls each thing that ended, or touched, a flight. */
const CONTACT_WORDS = { shot: 'SHOT DOWN', trigger: 'DETONATED', person: 'CONTACT', washer: 'CONTACT' };

const NOTICE_TEXT = {
  spotted: 'HE HEARS YOU',
  shot: 'TAKING FIRE',
  droneHit: 'HE HIT IT',
  surrender: 'HANDS UP',
  captured: 'HE WILL WAIT',
  dismount: 'THEY ARE OUT',
  died: 'HE STOPPED',
  stopped: 'IT STOPPED',
  strayed: 'THAT ONE FLEW OFF',
};
export const BOTH_DIED = 'THEY STOPPED';
/* What the two keys do to a man with his hands up. */
export const SURRENDER_CHOICE = 'HANDS UP  [E] PRISONER  [F] SET IT OFF';

/* Whether shouted words go to the foot of the picture. y is where the man
 * looked for is, 0 at its top and 1 at its foot, or null when he is not in
 * it; was, what it said before. They keep out of his half, and do not
 * change sides while he stands on the line between. */
export function shoutLowAt(y, was = false) {
  if (y === null) return was;
  return y < (was ? 0.56 : 0.46);
}

export function noticeFor(event) {
  const line = event.line;
  const sub = !line ? '' : typeof line === 'string' ? line : `${line.ru}\n${line.en}`;
  const text = NOTICE_TEXT[event.type] ?? '';
  return text || sub ? { text, sub } : null;
}

/*
 * Text cut into lines of at most `width` characters, in capitals. A line
 * break always breaks. Two spaces mark parts that should stay whole: when
 * the text is too long its first part gets a line of its own.
 */
export function wrapText(text, width = 28) {
  const out = [];
  for (const row of String(text ?? '').toUpperCase().split('\n')) {
    if (row.trim() === '') continue;
    if (row.length <= width) { out.push(row.trim()); continue; }
    const [head, ...rest] = row.split(/ {2,}/);
    for (const piece of rest.length > 0 ? [head, rest.join('  ')] : [head]) {
      let line = '';
      for (const word of piece.split(' ')) {
        if (line !== '' && line.length + 1 + word.length > width) { out.push(line.trimEnd()); line = word; }
        else line = line === '' ? word : `${line} ${word}`;
      }
      if (line !== '') out.push(line);
    }
  }
  return out;
}

/* A weak link is worth looking at, so its figure blinks. */
const LINK_LOW = 0.35;

/* Tops out at 99, as a link does, which also keeps it to two digits. */
export function formatLink(link) {
  return `LINK ${String(Math.min(99, Math.max(0, Math.round(link * 100)))).padStart(2)}%`;
}

/* The lines under the crosshair, most urgent first. */
export function warnings(t) {
  const out = [];
  if (t.armState === 'wait-low') out.push('LOWER THROTTLE');
  else if (t.armState === 'ready') out.push('RAISE THROTTLE TO ARM');
  if (t.source === 'gamepad' && t.device && !t.calibrated) out.push('NOT CALIBRATED');
  if (t.lastContact && t.time >= t.lastContact.time && t.time - t.lastContact.time < 3) {
    const { crash, kind } = t.lastContact;
    out.push(CONTACT_WORDS[kind] ?? `${crash ? 'CRASH' : 'TOUCH'} ${String(kind).toUpperCase()}`);
  }
  return out;
}

/*
 * Every text element for one telemetry sample.
 *
 * Each item: { text, ax, ay, dx, dy }. The anchor (ax: 'l' | 'c' | 'r',
 * ay: 't' | 'm' | 'b') names a picture edge or its middle; dx, dy are whole
 * or half character cells inward from it (for 'c' and 'm': right and down
 * from the centre). Text at 'l' starts there, at 'r' ends there, at 'c' is
 * centred, unless `align` ('l' | 'r') says which end sits on the point.
 * `slant` draws the text leaning, which the craft name and the warhead do.
 * Laid out to fit the narrowest grid, 30 columns by 16 rows: the name and
 * the warhead on the centre line, every number in a corner, and the middle
 * of the picture left alone, because that is where he is.
 *
 * Where the machine keeps itself level, the warhead goes up under the name:
 * from a hover he comes into the picture at the foot of it, on the centre
 * line. In assisted flight it minds the throttle and the cells too, so those
 * two are left out.
 */
const NAME = 'WORMBUSTERS';
const WARHEAD = 'BLINK 10';

function noticeItems(t) {
  const items = wrapText(t.notice?.text).slice(0, 2)
    .map((text, i) => ({ text, ax: 'c', ay: 't', dx: 0, dy: 2.75 + i * 1.1 }));
  if (t.spotter) {
    /* What was done lies in the middle of this picture: nothing over it. */
    const said = wrapText(t.notice?.sub).slice(0, 3);
    return items.concat(said.map((text, i) => ({ text, ax: 'c', ay: 'b', dx: 0, dy: 0.75 + (said.length - 1 - i) * 1.1 })));
  }
  const shouted = wrapText(t.notice?.sub);
  const rows = items.length;
  /* What he shouts is not written across him: in a level drone it goes
   * under the warning at the top, or above the numbers at the foot. */
  const high = t.mode !== 'ACRO';
  [...warnings(t), ...(high ? [] : shouted)].slice(0, 3).forEach((text, i) => {
    items.push({ text, ax: 'c', ay: 'm', dx: 0, dy: 1.75 + i * 1.1 });
  });
  if (high) {
    const said = shouted.slice(0, 2);
    /* On the ground the foot of the picture is for how to arm it. */
    said.forEach((text, i) => items.push(t.shoutLow && t.armState === 'armed'
      ? { text, ax: 'c', ay: 'b', dx: 0, dy: 3.9 + (said.length - 1 - i) * 1.1 }
      : { text, ax: 'c', ay: 't', dx: 0, dy: 2.75 + (rows + i) * 1.1 }));
  }
  return items;
}

/* With no limit there is nothing to divide by. */
const birdText = (t) => (t.birds === Infinity ? `BIRD ${t.bird ?? 1}` : `BIRD ${t.bird ?? 1}/${t.birds ?? 1}`);

const MODE_WORDS = { ANGLE: 'ANGL', ASSISTED: 'ASSIST' };

/* The second drone, looking straight down at what the first one did. */
function spotterItems(t) {
  return [
    { text: 'SPOTTER', ax: 'c', ay: 't', dx: 0, dy: 0.75, slant: true },
    { text: birdText(t), ax: 'l', ay: 't', dx: 1, dy: 0.75 },
    { text: 'SPENT', ax: 'l', ay: 't', dx: 1, dy: 1.75 },
    { text: t.thermal ? 'WHT HOT' : 'DAY', ax: 'r', ay: 't', dx: 1, dy: 0.75 },
    ...noticeItems(t),
  ];
}

export function osdItems(t, homeMetres) {
  if (t.spotter) return spotterItems(t);
  const link = t.link ?? 1;
  const assisted = t.mode === 'ASSISTED';
  const level = t.mode !== 'ACRO';
  const items = [
    { text: NAME, ax: 'c', ay: 't', dx: 0, dy: 0.75, slant: true },
    { text: `${WARHEAD} ${t.armState === 'armed' ? 'ARMED' : 'READY'}`, ax: 'c', ay: level ? 't' : 'b', dx: 0, dy: 1.75, slant: true },
    { text: birdText(t), ax: 'l', ay: 't', dx: 1, dy: 0.75 },
    { text: formatTime(t.time), ax: 'l', ay: 't', dx: 1, dy: 1.75 },
    { text: link >= LINK_LOW || Math.floor(t.time * 3) % 2 === 0 ? formatLink(link) : '', ax: 'r', ay: 't', dx: 1, dy: 0.75 },
    { text: `${formatHeading(t.heading)}°`, ax: 'r', ay: 't', dx: 1, dy: 1.75 },
    /* Mode on the left edge, a little above the middle, and under whatever
     * is being shouted. */
    { text: MODE_WORDS[t.mode] ?? t.mode, ax: 'l', ay: 'm', dx: 1, dy: level ? -0.6 : -1.5 },
    { text: `${ICON.battery}${formatVolts(t.volts)}`, ax: 'l', ay: 'b', dx: 1, dy: assisted ? 0.75 : 2.75 },
    ...(assisted ? [] : [
      { text: ` ${formatCellVolts(t.volts)}`, ax: 'l', ay: 'b', dx: 1, dy: 1.75 },
      { text: `THR${formatThrottle(t.throttle)}`, ax: 'l', ay: 'b', dx: 1, dy: 0.75 },
    ]),
    { text: `${formatSpeed(t.speed)}KM/H`, ax: 'r', ay: 'b', dx: 1, dy: 2.75 },
    { text: `${ICON.up}${formatAltitude(t.altitude)}M`, ax: 'r', ay: 'b', dx: 1, dy: 1.75 },
    { text: `${ICON.home}${formatDistance(homeMetres)}M`, ax: 'r', ay: 'b', dx: 1, dy: 0.75 },
  ];
  if (t.thermal) items.push({ text: 'WHT HOT', ax: 'r', ay: 'm', dx: 1, dy: level ? -0.6 : -1.5 });
  items.push(...noticeItems(t));
  return items;
}
