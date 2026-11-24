/*
 * osd.js: the on-screen display over the picture.
 *
 * INTERFACE (docs/interfaces.md, "OSD")
 *
 *   createOsd(container) -> {
 *     update(telemetry),   every rendered frame
 *     setVisible(on),      hidden behind full-screen menus
 *   }
 *
 * container is the #osd element: fixed, covers the window, ignores the
 * pointer. telemetry (makeTelemetry in src/sim/flight.js, plus what main.js
 * adds):
 *   time        flight time, seconds since spawn
 *   armed       motors live          armState   'wait-low' | 'ready' | 'armed'
 *   mode        'ACRO' | 'ANGLE'
 *   throttle    0..1                 speed      m/s        climb   m/s
 *   altitude    metres above the ground under the drone (0 when parked)
 *   roll, pitch, heading   radians; + right wing down, + nose up, heading
 *               0 = +x (north), counter-clockwise
 *   volts, amps pack voltage under load and current
 *   pos         { x, y, z } physics frame
 *   source      'gamepad' | 'keyboard'
 *   device      connected stick device name, or ''
 *   calibrated  false when that device is flying on a guessed mapping
 *   cameraTilt  radians, for placing a horizon line
 *   lastContact the latest contact event (src/sim/flight.js) or null
 *
 * STUB: a text readout in the corner.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

const ARM_TEXT = {
  'wait-low': 'DISARMED  lower the throttle',
  ready: 'READY  raise the throttle to launch',
  armed: 'ARMED',
};

export function createOsd(container) {
  const pre = document.createElement('pre');
  pre.className = 'readout';
  container.appendChild(pre);
  let last = '';
  return {
    update(t) {
      const lines = [
        `${ARM_TEXT[t.armState]}   ${t.mode}`,
        `SPD ${(t.speed * 3.6).toFixed(0).padStart(3)} km/h   ALT ${t.altitude.toFixed(1).padStart(6)} m   THR ${(t.throttle * 100).toFixed(0).padStart(3)} %`,
        `BAT ${t.volts.toFixed(1)} V   T ${t.time.toFixed(1)} s`,
        t.device ? `${t.source === 'gamepad' ? '>' : ' '} ${t.device}${t.calibrated ? '' : '  (not calibrated: Esc, Calibrate sticks)'}` : '  keyboard (no radio seen: move a stick)',
      ];
      if (t.lastContact && t.time - t.lastContact.time < 3) {
        lines.push(`${t.lastContact.crash ? 'CRASH' : 'TOUCH'} ${t.lastContact.kind} ${t.lastContact.speed.toFixed(1)} m/s`);
      }
      const text = lines.join('\n');
      if (text !== last) {
        pre.textContent = text;
        last = text;
      }
    },
    setVisible(on) {
      pre.style.display = on ? '' : 'none';
    },
  };
}
