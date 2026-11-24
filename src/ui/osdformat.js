/*
 * osdformat.js: what the on-screen display says and where on its character
 * grid, as plain data. No DOM, so it runs under `bun test`
 * (tests/osd.test.js). src/ui/osd.js draws what this returns.
 *
 * Only glyphs from src/ui/osdfont.js may appear in the strings: capitals,
 * digits, a little punctuation and the three icons below.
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
 * Remembers the first position seen after each spawn. Flight time restarts
 * at a spawn, so a time that went backwards means a new home.
 */
export function createHomeTracker() {
  const home = { x: 0, y: 0, z: 0 };
  let lastTime = Infinity;
  return {
    /* Distance from home, metres. pos is copied, never kept. */
    update(time, pos) {
      if (time < lastTime) {
        home.x = pos.x;
        home.y = pos.y;
        home.z = pos.z;
      }
      lastTime = time;
      return homeDistance(pos, home);
    },
  };
}

/* The lines for the centre lower third, most urgent first. */
export function warnings(t) {
  const out = [];
  if (t.armState === 'wait-low') out.push('LOWER THROTTLE');
  else if (t.armState === 'ready') out.push('RAISE THROTTLE TO ARM');
  if (t.source === 'gamepad' && t.device && !t.calibrated) out.push('NOT CALIBRATED');
  if (t.lastContact && t.time >= t.lastContact.time && t.time - t.lastContact.time < 3) {
    out.push(`${t.lastContact.crash ? 'CRASH' : 'TOUCH'} ${String(t.lastContact.kind).toUpperCase()}`);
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
 * Laid out to fit the narrowest grid, 30 columns by 16 rows.
 */
export function osdItems(t, homeMetres) {
  const items = [
    { text: t.mode, ax: 'l', ay: 't', dx: 1, dy: 0.75 },
    { text: `${formatHeading(t.heading)}°`, ax: 'c', ay: 't', dx: 0, dy: 0.75 },
    { text: formatTime(t.time), ax: 'r', ay: 't', dx: 1, dy: 0.75 },
    /* Speed and altitude flank the crosshair, as on most Betaflight layouts. */
    { text: `${formatSpeed(t.speed)}KM/H`, ax: 'c', ay: 'm', dx: -4.5, dy: -0.5, align: 'r' },
    { text: `${ICON.up}${formatAltitude(t.altitude)}M`, ax: 'c', ay: 'm', dx: 4.5, dy: -0.5, align: 'l' },
    { text: `${ICON.battery}${formatVolts(t.volts)}`, ax: 'l', ay: 'b', dx: 1, dy: 2.75 },
    { text: ` ${formatCellVolts(t.volts)}`, ax: 'l', ay: 'b', dx: 1, dy: 1.75 },
    { text: formatAmps(t.amps), ax: 'l', ay: 'b', dx: 1, dy: 0.75 },
    { text: `THR${formatThrottle(t.throttle)}`, ax: 'r', ay: 'b', dx: 1, dy: 1.75 },
    { text: `${ICON.home}${formatDistance(homeMetres)}M`, ax: 'r', ay: 'b', dx: 1, dy: 0.75 },
  ];
  const lines = warnings(t);
  for (let i = 0; i < lines.length; i += 1) {
    items.push({ text: lines[i], ax: 'c', ay: 'm', dx: 0, dy: 2.5 + i * 1.25 });
  }
  return items;
}
