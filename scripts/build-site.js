/*
 * build-site.js: the game as a folder that any static web server can serve,
 * at any path. `bun scripts/build-site.js <folder>`; the folder is replaced.
 *
 *   index.html            the page. It and sw.js are all that changes in place
 *   sw.js                 what makes it work without a network (scripts/sw.js)
 *   LICENSE.txt, NOTICE.txt
 *   <hash>/               everything else, unchanged, named after its contents:
 *                         a cache that keeps files for hours can then never
 *                         mix the modules of two versions
 *   <the hash before>/    the last version, for pages that are still open
 *   <hash>/source.zip     what the game is made from, tests and Blender
 *                         scripts included, for whoever wants to change it (GPL)
 *
 * Nothing is bundled or minified. The page names every module in advance
 * (modulepreload), so they are fetched together and not one import after
 * another. The manifest of the home screen lies with everything else, so it says
 * that the game is one folder up.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, resolve, sep } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const URL_OF_THE_PAGE = 'https://shck.dev/wormbuster/';
/* What people look for, and the name in full. */
const TITLE = 'Wormbusters: free FPV drone simulator in the browser';
const NAME = 'WebFPV: Wormbusters Edition';
const ABOUT = 'A browser FPV drone simulator, and a game against the war. First a washing machine. Then a man, and his file. Contains killing, blood, and paperwork.';

/* The same for search engines: https://schema.org/VideoGame. */
const gameData = (name) => JSON.stringify({
  '@context': 'https://schema.org',
  '@type': ['VideoGame', 'WebApplication'],
  name: 'Wormbusters',
  alternateName: NAME,
  url: URL_OF_THE_PAGE,
  description: ABOUT,
  image: `${URL_OF_THE_PAGE}${name}/preview.jpg`,
  genre: ['Simulation', 'Flight simulator'],
  applicationCategory: 'GameApplication',
  operatingSystem: 'Any, in a browser with WebGL',
  gamePlatform: 'Web browser',
  playMode: 'https://schema.org/SinglePlayer',
  inLanguage: ['en', 'uk', 'ru'],
  isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
  license: 'https://www.gnu.org/licenses/gpl-3.0.html',
}).replaceAll('<', '\\u003c');

/* What the running game asks for besides its modules. */
const RUNTIME = [
  'styles.css', 'osd.css', 'touch.css', 'assets',
  'vendor/three/three.module.min.js', 'vendor/three/LICENSE',
  'vendor/webfpv/sim.wasm', 'vendor/webfpv/betaflight-default.diff', 'vendor/webfpv/LICENSE',
];
/* What it takes to change it. The specs and the README's
 * pictures (5 MB, a new copy with every version) stay at home. */
const PREVIEW = 'docs/media/hero-hunt.jpg';
const SOURCE = [
  'index.html', 'styles.css', 'osd.css', 'touch.css', 'app.webmanifest', 'package.json', 'bun.lock', 'README.md', 'LICENSE', 'NOTICE',
  'src', 'assets', 'vendor', 'scripts', 'tests', 'branding/models', 'branding/readme/icons.py',
  'docs/interfaces.md', 'docs/design-notes.md', 'docs/physics-notes.md', PREVIEW,
];

/* Every module that src/main.js leads to, itself first. */
async function modulesFrom(entry) {
  const found = [entry];
  for (const path of found) {
    const text = await Bun.file(join(ROOT, path)).text();
    for (const { path: to } of new Bun.Transpiler({ loader: 'js' }).scanImports(text)) {
      if (!to.startsWith('.')) continue;
      const next = posix.join(posix.dirname(path), to);
      if (!found.includes(next)) found.push(next);
    }
  }
  return found;
}

async function filesUnder(path) {
  const entries = await readdir(join(ROOT, path), { recursive: true, withFileTypes: true }).catch(() => null);
  if (!entries) return [path];
  return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(ROOT.length + 1))
    .filter((file) => !file.split('/').some((part) => part.startsWith('.') || part === '__pycache__')).sort();
}

const listed = async (paths) => (await Promise.all(paths.map(filesUnder))).flat();

async function copy(files, to) {
  for (const file of files) {
    await mkdir(dirname(join(to, file)), { recursive: true });
    await cp(join(ROOT, file), join(to, file));
  }
}

function once(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`expected once: ${from}`);
  return text.replace(from, () => to);
}

/* The version folder of a build made earlier, or null: that it has one is how
 * a folder is known to be a build, and nothing else is ever replaced. */
async function versionIn(out) {
  const page = await Bun.file(join(out, 'index.html')).text().catch(() => '');
  return page.includes(`<link rel="canonical" href="${URL_OF_THE_PAGE}">`) ? page.match(/<link id="source" [^>]*href="\.\/([0-9a-f]{10})\/source\.zip"/)?.[1] ?? null : null;
}

async function build(target) {
  /* Beside it first, so that a build that fails changes nothing. */
  const out = `${target}.new`;
  const modules = await modulesFrom('src/main.js');
  const files = [...modules, ...await listed(RUNTIME)];
  const source = await listed(SOURCE);
  const hash = createHash('sha256');
  for (const file of [...new Set([...files, ...source])].sort()) {
    hash.update(file).update(await Bun.file(join(ROOT, file)).bytes());
  }
  const name = hash.digest('hex').slice(0, 10);

  await rm(out, { recursive: true, force: true });
  await copy(files, join(out, name));
  for (const text of ['LICENSE', 'NOTICE']) await cp(join(ROOT, text), join(out, `${text}.txt`));
  await cp(join(ROOT, PREVIEW), join(out, name, 'preview.jpg'));

  const work = await mkdtemp(join(tmpdir(), 'wormbusters-'));
  await copy(source, join(work, 'wormbusters'));
  /* One date for all: the same source gives the same file. */
  await Bun.$`find wormbusters -exec touch -t 202601010000 {} +`.cwd(work);
  await Bun.$`zip -q -X -r ${join(out, name, 'source.zip')} wormbusters`.cwd(work);
  await rm(work, { recursive: true });

  let page = await Bun.file(join(ROOT, 'index.html')).text();
  page = once(page, `<title>${NAME}</title>`, `<meta name="description" content="${ABOUT}">
  <link rel="canonical" href="${URL_OF_THE_PAGE}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${TITLE}">
  <meta property="og:description" content="${ABOUT}">
  <meta property="og:url" content="${URL_OF_THE_PAGE}">
  <meta property="og:image" content="${URL_OF_THE_PAGE}${name}/preview.jpg">
  <meta name="twitter:card" content="summary_large_image">
  <!-- Free software, GPL-3.0-or-later: ./LICENSE.txt, ./NOTICE.txt, and all of its source in ./${name}/source.zip -->
  <link rel="license" href="./LICENSE.txt">
  <link id="source" rel="alternate" type="application/zip" href="./${name}/source.zip">
  <script type="application/ld+json">${gameData(name)}</script>
  <title>${TITLE}</title>`);
  for (const file of ['styles.css', 'osd.css', 'touch.css', 'app.webmanifest', 'assets/icons/apple-touch-icon.png', 'vendor/three/three.module.min.js', 'src/main.js']) {
    page = once(page, `"./${file}"`, `"./${name}/${file}"`);
  }
  const preload = ['vendor/three/three.module.min.js', ...modules]
    .map((file) => `  <link rel="modulepreload" href="./${name}/${file}">\n`).join('');
  page = once(page, '</head>', `${preload}</head>`);
  /* When the game is there, and not while it still loads. */
  page = once(page, '</body>', `  <script>
    if ('serviceWorker' in navigator) addEventListener('load', () => setTimeout(async () => {
      const tell = (worker) => worker?.postMessage('${name}');
      const site = await navigator.serviceWorker.register('./sw.js').catch(() => null);
      tell(site?.waiting);
      site?.addEventListener('updatefound', () => {
        const { installing } = site;
        installing.addEventListener('statechange', () => { if (installing.state === 'installed' && site.active) tell(installing); });
      });
    }, 3000));
  </script>
</body>`);
  await Bun.write(join(out, 'index.html'), page);

  const manifest = await Bun.file(join(ROOT, 'app.webmanifest')).json();
  await Bun.write(join(out, name, 'app.webmanifest'), JSON.stringify({ ...manifest, start_url: '../', scope: '../' }, null, 2));
  let worker = await Bun.file(join(ROOT, 'scripts/sw.js')).text();
  worker = once(worker, "'@VERSION@'", `'${name}'`);
  worker = once(worker, "['@FILES@']", JSON.stringify([...files, 'app.webmanifest'].map((file) => `./${name}/${file}`)));
  await Bun.write(join(out, 'sw.js'), worker);

  /* The version before this one stays for whoever still has its page open, or in
   * the browser's cache. */
  const before = await versionIn(target);
  if (before && before !== name && existsSync(join(target, before))) {
    await cp(join(target, before), join(out, before), { recursive: true });
  }
  await rm(target, { recursive: true, force: true });
  await rename(out, target);
  return { name, modules: modules.length, files: files.length };
}

const out = process.argv[2] && resolve(process.argv[2]);
if (!out) throw new Error('usage: bun scripts/build-site.js <folder>');
if (ROOT === out || ROOT.startsWith(out + sep) || out.startsWith(ROOT + sep)) throw new Error('not into the project itself');
if (existsSync(out) && (await readdir(out)).length && !await versionIn(out)) {
  throw new Error(`${out} is not empty, and not a build of the game`);
}
const made = await build(out);
console.log(`${out}: version ${made.name}, ${made.modules} modules, ${made.files} files`);
