/*
 * serve.js: static dev server for the game. `bun run dev`, then open
 * http://127.0.0.1:8000/. Nothing is cached, so a reload always shows the
 * files on disk. PORT overrides the port.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { resolve, sep, extname } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const PORT = Number(process.env.PORT) || 8000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.diff': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: PORT,
  async fetch(req) {
    let path;
    try {
      path = decodeURIComponent(new URL(req.url).pathname);
    } catch {
      return new Response('Bad request', { status: 400 });
    }
    if (path.endsWith('/')) path += 'index.html';
    const file = resolve(ROOT, `.${path}`);
    /* Stay inside the project, and keep dot directories (.git) private. */
    if (!file.startsWith(ROOT + sep) || path.split('/').some((part) => part.startsWith('.'))) {
      return new Response('Not found', { status: 404 });
    }
    const body = Bun.file(file);
    if (!(await body.exists())) return new Response('Not found', { status: 404 });
    return new Response(body, {
      headers: {
        'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      },
    });
  },
});

console.log(`FPV strike sim: http://${server.hostname}:${server.port}/`);
