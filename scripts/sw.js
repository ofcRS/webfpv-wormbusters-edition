/*
 * sw.js: the published game without a network. scripts/build-site.js fills in the
 * two lines below and puts this beside the page; the page registers it there, and
 * the folder it lies in is all it ever looks at. `bun run dev` has none.
 *
 * ONE CACHE FOR ONE VERSION, with its page and every file that page can ask for,
 * all of them or none: so a page out of a cache never asks for a file that is
 * gone. It is filled while the last version goes on working. A cache that cannot be read
 * is as good as none, and the network is asked.
 *
 * THE PAGE comes from the network, and from the cache when that has not answered
 * within PATIENCE or has nothing good to say. THE FILES, whose folder is named after
 * what is in them, come from the cache of whichever version they belong to, else
 * from the network. About anything else nothing is said, and the browser does as
 * it would.
 *
 * THE LAST VERSION goes when no window needs it. The browser waits with
 * 'activate' until all of them are closed; and where there is only one and that
 * shows this version already (it says so, see the page), there is nothing to
 * wait for.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

const VERSION = '@VERSION@';
const FILES = ['@FILES@'];

/* Milliseconds: long for somebody who wants to fly, short for a bad line. */
const PATIENCE = 3000;

const { scope } = self.registration;
/* The caches of a site are one heap: ours have the folder in their names. */
const OURS = `wormbusters ${scope} `;
const cacheName = OURS + VERSION;

async function fill() {
  const page = await fetch(scope, { cache: 'no-cache' });
  /* In the middle of being published: another time, then. */
  if (!page.ok || !(await page.clone().text()).includes(`"./${VERSION}/src/main.js"`)) throw new Error(`not the page of ${VERSION}`);
  /* This version may be the one in use, published once more. */
  const had = await caches.has(cacheName);
  try {
    const cache = await caches.open(cacheName);
    await cache.addAll(FILES.map((file) => new URL(file, scope).href));
    await cache.put(scope, page);
  } catch (err) {
    if (!had) await caches.delete(cacheName);
    throw err;
  }
}

async function dropOthers() {
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith(OURS) && name !== cacheName).map((name) => caches.delete(name)));
}

async function pageFor(request) {
  const kept = caches.open(cacheName).then((cache) => cache.match(scope)).catch(() => null);
  const asked = fetch(request, { cache: 'no-cache' });
  /* A redirect is the browser's to follow. */
  const good = asked.then((res) => (res.ok || res.type === 'opaqueredirect' ? res : null), () => null);
  const late = new Promise((done) => { setTimeout(done, PATIENCE, null); });
  return await Promise.race([good, late]) ?? await kept ?? asked;
}

async function keptFile(request) {
  for (const name of await caches.keys()) {
    if (!name.startsWith(OURS)) continue;
    const found = await (await caches.open(name)).match(request);
    if (found) return found;
  }
  return null;
}
const fileFor = async (request) => await keptFile(request).catch(() => null) ?? fetch(request);

self.addEventListener('install', (ev) => ev.waitUntil(fill()));
self.addEventListener('activate', (ev) => ev.waitUntil(dropOthers()));
self.addEventListener('message', (ev) => {
  if (ev.data !== VERSION) return;
  ev.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then((windows) => { if (windows.filter(({ url }) => url.startsWith(scope)).length === 1) return self.skipWaiting(); }));
});
self.addEventListener('fetch', (ev) => {
  const { request } = ev;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const path = request.url.slice(scope.length).split(/[?#]/)[0];
  if (request.mode === 'navigate') {
    if (path === '' || path === 'index.html') ev.respondWith(pageFor(request));
  } else if (/^[0-9a-f]{10}\//.test(path)) ev.respondWith(fileFor(request));
});
