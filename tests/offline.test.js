/*
 * offline.test.js: scripts/sw.js in a made-up browser: what it keeps, when it asks
 * the network, and what it leaves alone. And what a phone's home screen is told.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { test, expect, describe } from 'bun:test';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const CODE = await Bun.file(join(ROOT, 'scripts/sw.js')).text();
const SCOPE = 'https://example.org/game/';
const OLD = '0123456789';
const NEW = 'abcdef0123';
const pageOf = (version) => `<script src="./${version}/src/main.js"></script>`;

/* A site: a network that can be cut or slow, and the caches of this origin. */
function browser() {
  const net = { files: new Map(), down: false, delay: 0, asked: [], refused: false, full: false };
  const stores = new Map();
  const urlOf = (r) => (typeof r === 'string' ? r : r.url);
  const fetch = async (r) => {
    net.asked.push(urlOf(r));
    if (net.delay) await new Promise((done) => { setTimeout(done, net.delay); });
    if (net.down) throw new TypeError('no network');
    const body = net.files.get(urlOf(r).split('?')[0]);
    return body === undefined ? new Response('', { status: 404 }) : new Response(body);
  };
  const caches = {
    async open(name) {
      if (net.refused) throw new DOMException('refused', 'UnknownError');
      if (!stores.has(name)) stores.set(name, new Map());
      const held = stores.get(name);
      return {
        async addAll(urls) {
          const got = await Promise.all(urls.map((u) => fetch(u)));
          if (got.some((r) => !r.ok)) throw new TypeError('one is missing');
          for (const [i, u] of urls.entries()) held.set(u, await got[i].text());
        },
        async put(u, res) { if (net.full) throw new DOMException('full', 'QuotaExceededError'); held.set(u, await res.text()); },
        async match(r) { return held.has(urlOf(r)) ? new Response(held.get(urlOf(r))) : undefined; },
      };
    },
    has: async (name) => stores.has(name),
    keys: async () => { if (net.refused) throw new DOMException('refused', 'UnknownError'); return [...stores.keys()]; },
    delete: async (name) => stores.delete(name),
  };
  const publish = (version) => {
    net.files.set(SCOPE, pageOf(version));
    net.files.set(`${SCOPE}${version}/a.js`, `a of ${version}`);
  };
  function worker(version, { windows = 1 } = {}) {
    const on = {};
    let skipped = false;
    const self = {
      registration: { scope: SCOPE }, addEventListener: (type, fn) => { on[type] = fn; }, skipWaiting: async () => { skipped = true; },
      clients: { matchAll: async () => Array.from({ length: windows }, () => ({ url: SCOPE })) },
    };
    const code = CODE.replace("'@VERSION@'", `'${version}'`).replace("['@FILES@']", `['./${version}/a.js']`).replace('PATIENCE = 3000', 'PATIENCE = 30');
    new Function('self', 'caches', 'fetch', code)(self, caches, fetch);
    const send = async (type, ev = {}) => {
      let wait = Promise.resolve();
      on[type]({ ...ev, waitUntil: (p) => { wait = p; } });
      await wait;
    };
    /* What it answers, or null when it does not. */
    const ask = async (path, how = {}) => {
      let answer = null;
      on.fetch({ request: { url: new URL(path, SCOPE).href, method: 'GET', mode: 'no-cors', ...how }, respondWith: (p) => { answer = p; } });
      return answer === null ? null : (await answer).text();
    };
    return { send, ask, open: (path = '') => ask(path, { mode: 'navigate' }), get skipped() { return skipped; } };
  }
  return { net, stores, publish, worker };
}

describe('without a network', () => {
  test('the whole of it is there', async () => {
    const { net, publish, worker } = browser();
    publish(OLD);
    const w = worker(OLD);
    await w.send('install');
    net.down = true;
    expect(await w.open()).toBe(pageOf(OLD));
    expect(await w.open('?seed=5')).toBe(pageOf(OLD));
    expect(await w.ask(`./${OLD}/a.js`)).toBe(`a of ${OLD}`);
  });

  test('the page is the newest there is, and a line that does not answer is not waited for', async () => {
    const { net, publish, worker } = browser();
    publish(OLD);
    const w = worker(OLD);
    await w.send('install');
    publish(NEW);
    expect(await w.open()).toBe(pageOf(NEW));
    expect(await w.ask(`./${NEW}/a.js`)).toBe(`a of ${NEW}`);
    net.delay = 200;
    expect(await w.open()).toBe(pageOf(OLD));
    net.delay = 0;
    net.files.delete(SCOPE);
    expect(await w.open()).toBe(pageOf(OLD));
  });

  test('a file that is kept is not asked for again', async () => {
    const { net, publish, worker } = browser();
    publish(OLD);
    const w = worker(OLD);
    await w.send('install');
    net.asked = [];
    await w.ask(`./${OLD}/a.js`);
    expect(net.asked).toEqual([]);
  });
});

describe('another version', () => {
  test('the old one stays complete until the new one takes over, gone from the server or not', async () => {
    const { net, stores, publish, worker } = browser();
    stores.set('of somebody else', new Map());
    publish(OLD);
    const before = worker(OLD);
    await before.send('install');
    net.files.clear();
    publish(NEW);
    const after = worker(NEW);
    await after.send('install');
    net.down = true;
    expect(await before.open()).toBe(pageOf(OLD));
    expect(await before.ask(`./${OLD}/a.js`)).toBe(`a of ${OLD}`);
    await after.send('activate');
    expect(await after.open()).toBe(pageOf(NEW));
    expect([...stores.keys()].filter((name) => name.includes(OLD))).toEqual([]);
    expect(stores.has('of somebody else')).toBe(true);
  });

  test('half published is not taken', async () => {
    const { net, stores, publish, worker } = browser();
    publish(OLD);
    await expect(worker(NEW).send('install')).rejects.toThrow();
    publish(NEW);
    net.files.delete(`${SCOPE}${NEW}/a.js`);
    await expect(worker(NEW).send('install')).rejects.toThrow();
    /* And no page is kept whose files are not. */
    for (const held of stores.values()) expect(held.has(SCOPE)).toBe(false);
  });

  test('one that could not be taken leaves nothing lying about, and the one in use is not touched', async () => {
    const { net, stores, publish, worker } = browser();
    publish(OLD);
    const before = worker(OLD);
    await before.send('install');
    publish(NEW);
    net.files.delete(`${SCOPE}${NEW}/a.js`);
    await expect(worker(NEW).send('install')).rejects.toThrow();
    publish(NEW);
    net.full = true;
    await expect(worker(NEW).send('install')).rejects.toThrow();
    expect([...stores.keys()].filter((name) => name.includes(NEW))).toEqual([]);
    /* The last version published once more, over itself. */
    publish(OLD);
    await expect(worker(OLD).send('install')).rejects.toThrow();
    net.down = true;
    expect(await before.open()).toBe(pageOf(OLD));
    expect(await before.ask(`./${OLD}/a.js`)).toBe(`a of ${OLD}`);
  });

  test('it takes over at once only from a single window that shows it already', async () => {
    const { publish, worker } = browser();
    publish(NEW);
    for (const [windows, says, want] of [[1, NEW, true], [2, NEW, false], [1, OLD, false]]) {
      const w = worker(NEW, { windows });
      await w.send('message', { data: says });
      expect(w.skipped).toBe(want);
    }
  });
});

test('a storage that breaks is not the end of the game', async () => {
  const { net, publish, worker } = browser();
  publish(OLD);
  const w = worker(OLD);
  await w.send('install');
  net.refused = true;
  expect(await w.open()).toBe(pageOf(OLD));
  expect(await w.ask(`./${OLD}/a.js`)).toBe(`a of ${OLD}`);
  /* Nor what the server says, when there is nothing better. */
  net.files.clear();
  expect(await w.open()).toBe('');
});

test('it keeps out of everything else', async () => {
  const { publish, worker } = browser();
  publish(OLD);
  const w = worker(OLD);
  await w.send('install');
  expect(await w.open('https://example.org/')).toBe(null);
  expect(await w.open('LICENSE.txt')).toBe(null);
  expect(await w.ask('https://example.org/other/0123456789/a.js')).toBe(null);
  expect(await w.ask('sw.js')).toBe(null);
  expect(await w.ask(`./${OLD}/a.js`, { method: 'POST' })).toBe(null);
});

test('the manifest names icons that are there, in the sizes it says', async () => {
  const manifest = await Bun.file(join(ROOT, 'app.webmanifest')).json();
  expect(manifest).toMatchObject({ orientation: 'landscape', display: 'fullscreen', start_url: './', scope: './' });
  const size = async (path) => {
    const png = new DataView(await Bun.file(join(ROOT, path)).arrayBuffer());
    return `${png.getUint32(16)}x${png.getUint32(20)}`;
  };
  for (const { src, sizes } of manifest.icons) expect(await size(src)).toBe(sizes);
  expect(manifest.icons.map((i) => i.sizes)).toEqual(['192x192', '512x512', '512x512']);
  expect(manifest.icons.filter((i) => i.purpose === 'maskable')).toHaveLength(1);
  expect(await size('assets/icons/apple-touch-icon.png')).toBe('180x180');
});
