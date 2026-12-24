#!/usr/bin/env python3
"""Assemble The Chess Companion into one self-contained HTML file.

The Stockfish WebAssembly engine and chess.js are inlined, so the page runs
with no install and no network once it has been opened — which is also what
makes it straightforward to wrap as an Android app.
"""
import base64
import json
import pathlib
import re
import shutil
import sys
import urllib.parse

ROOT = pathlib.Path(__file__).parent
SRC = ROOT / 'src'
VENDOR = ROOT / 'vendor'
ARGS = [a for a in sys.argv[1:] if not a.startswith('-')]
OUT = pathlib.Path(ARGS[0]) if ARGS else ROOT / 'build' / 'ChessCompanion.html'

MODULES = ('data.js', 'engine.js', 'analysis.js', 'explain.js', 'analyse.js',
           'insights.js', 'openings.js', 'install.js', 'pieces.js', 'ui.js', 'main.js')

ICONS = ROOT / 'icons'
# The sizes a home screen asks for: Android reads the manifest, iOS reads the
# apple-touch-icon link, and both want PNG rather than the SVG.
MANIFEST_ICONS = ((192, False), (512, False), (192, True), (512, True))


def icon() -> str:
    """The app mark, inlined as a data URI so the file stays self-contained."""
    svg = (SRC / 'icon.svg').read_text(encoding='utf-8')
    svg = re.sub(r'<!--.*?-->', '', svg, flags=re.S)
    svg = re.sub(r'>\s+<', '><', svg).strip()
    svg = re.sub(r'\s{2,}', ' ', svg)
    return urllib.parse.quote(svg, safe="/:=?&;,()[]{}@!$*+-._~ '")


def png_data(name: str) -> str:
    raw = (ICONS / name).read_bytes()
    return 'data:image/png;base64,' + base64.b64encode(raw).decode()


def icon_script() -> str:
    """The icon set, inlined, for the manifest the page builds at runtime."""
    entries = []
    for size, maskable in MANIFEST_ICONS:
        name = f'{"maskable" if maskable else "icon"}-{size}.png'
        entries.append('{src:"%s",sizes:"%dx%d",maskable:%s}'
                       % (png_data(name), size, size, 'true' if maskable else 'false'))
    return 'window.__CC_ICONS=[' + ','.join(entries) + '];'


def esc(js: str) -> str:
    """Keep an inline script block from ending early."""
    return js.replace('</script>', '<\\/script>')


def main():
    ic = icon()
    parts = ['<!doctype html>\n<html lang="en">\n'
             '<meta charset="utf-8">\n'
             '<meta name="viewport" content="width=device-width,initial-scale=1,'
             'viewport-fit=cover">\n'
             '<link rel="icon" href="data:image/svg+xml,%s">\n' % ic +
             '<link rel="apple-touch-icon" sizes="180x180" href="%s">\n' % png_data('icon-180.png') +
             '<style>:root{--brand-mark:url("data:image/svg+xml,%s")}</style>\n' % ic]
    parts.append(SRC.joinpath('shell.html').read_text(encoding='utf-8'))

    parts.append('<script>%s</script>\n' % icon_script())
    parts.append('\n<script id="sfworker" type="text/js-worker">\n')
    parts.append(VENDOR.joinpath('sfworker.js').read_text(encoding='utf-8'))
    parts.append('\n</script>\n')

    app = [VENDOR.joinpath('chesslib.js').read_text(encoding='utf-8')]
    for name in MODULES:
        app.append('\n/* ==== %s ==== */\n' % name)
        app.append(SRC.joinpath(name).read_text(encoding='utf-8'))
    parts.append('<script>\n' + esc(''.join(app)) + '\n</script>\n')
    parts.append('</html>\n')

    html = ''.join(parts)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(html, encoding='utf-8')
    print(f'wrote {OUT}  ({len(html)/1e6:.2f} MB)')
    if '--pack' in sys.argv:
        write_pack(html)


PACK_SW = """/* The Chess Companion — offline cache.
   One version, one cache, cache-first: the app is a single file that changes
   only when a new version is published, and the only request it makes beyond
   itself go to Chess.com and Lichess, which must never be served from here. */
const CACHE = 'chess-companion-v__V__';
const SHELL = ['./', './index.html', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png',
  './icons/maskable-192.png', './icons/maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;  // never the API
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});
"""

PACK_README = """# The Chess Companion — phone pack

Everything needed to install the app properly on a phone: its own icon, no
browser bars, and the months you have loaded opening with no signal.

## What is here

    index.html            the whole app, Stockfish included
    manifest.webmanifest  name, icons, colours — what the home screen reads
    sw.js                 the service worker that makes it work offline
    icons/                the icon at every size Android and iOS ask for

## Putting it online

It is static — any host that serves files over **https** will do, and https is
the part that matters: a service worker will not run without it.

* **GitHub Pages**: make a repository, drop these files in the root, turn Pages
  on in Settings, and open the address it gives you.
* **Netlify Drop**: drag this folder onto https://app.netlify.com/drop.
* **Your own server**: copy the folder into any web root.

Opening `index.html` straight off the phone's storage works too, but without
https there is no install and no offline cache — it is a page, not an app.

## Putting it on the phone

**Android (Chrome)** — open the address, then `⋮` → *Install app* (or *Add to
Home screen*). The app also offers an **Install** button on the Month screen
once Chrome is happy with it.

**iPhone (Safari)** — open the address, tap *Share*, then *Add to Home Screen*.

## Updating it later

Replace `index.html`, then raise the version in `sw.js` (the `v1` in
`chess-companion-v1`). The old cache is dropped and the new file is fetched the
next time the app is opened twice.

## What it does on your phone

* It stores your games, the engine's verdicts and your puzzle record in the
  browser's own storage on the device. Nothing is uploaded; there is no account.
* It makes one kind of outside request: fetching a month of public games from
  `api.chess.com` or `lichess.org`. The service worker is written so it never
  touches those calls.
* Stockfish runs in web workers inside the page. Analysis stops when you leave
  the app, and the screen is only held awake while it is actually running.
"""


def write_pack(html: str) -> None:
    """A folder ready to host: the app, a manifest, a service worker, icons."""
    pack = OUT.parent / 'phone'
    (pack / 'icons').mkdir(parents=True, exist_ok=True)
    page = html.replace('<title>', '<link rel="manifest" href="manifest.webmanifest">\n<title>', 1)
    (pack / 'index.html').write_text(page, encoding='utf-8')
    manifest = {
        'name': 'The Chess Companion', 'short_name': 'Companion',
        'description': "Your Chess.com or Lichess month, analysed on your own device.",
        'start_url': './', 'scope': './', 'display': 'standalone',
        'orientation': 'portrait-primary',
        'background_color': '#F8F9FF', 'theme_color': '#F8F9FF',
        'categories': ['games', 'sports', 'education'],
        'icons': [
            {'src': 'icons/icon-192.png', 'sizes': '192x192', 'type': 'image/png'},
            {'src': 'icons/icon-512.png', 'sizes': '512x512', 'type': 'image/png'},
            {'src': 'icons/maskable-192.png', 'sizes': '192x192', 'type': 'image/png',
             'purpose': 'maskable'},
            {'src': 'icons/maskable-512.png', 'sizes': '512x512', 'type': 'image/png',
             'purpose': 'maskable'},
        ],
    }
    (pack / 'manifest.webmanifest').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    version = str(abs(hash(html)) % 10000)
    (pack / 'sw.js').write_text(PACK_SW.replace('__V__', version), encoding='utf-8')
    (pack / 'README.md').write_text(PACK_README, encoding='utf-8')
    for f in ICONS.glob('*.png'):
        shutil.copy(f, pack / 'icons' / f.name)
    print(f'wrote {pack} (installable folder)')


if __name__ == '__main__':
    main()
