# The Chess Companion

A month of your Chess.com **or Lichess** games, analysed on your own device.
Performance, puzzles built from your own blunders, and opening help — with
Stockfish running inside the page, nothing uploaded and no account to sign in
to.

**Live site:** `https://<your-username>.github.io/chess-companion/`
*(fill this in once Pages is on)*

## What it does

* **Month** — pick a service, type the username you play under there, choose a
  month. It pulls that month from the site's public API and keeps it on the
  device, so it opens offline afterwards. Months from both services can sit on
  the device at once: they are stored under separate keys, because the same
  person is rarely the same name on both.
* **Insights** — record, performance rating, how games ended, how material gets
  lost and when, time trouble, and — once the engine has run — accuracy,
  centipawn loss by phase and your most common mistakes.
* **Puzzles** — every mistake Stockfish found, set up exactly as it stood on the
  board. Play the move you think is right; the engine checks it and explains
  what yours missed.
* **Openings** — what you played and how it scored, plus an engine check of the
  lines you actually reach: opponent replies worth punishing, and your own
  habits that give something away.

## Turning on GitHub Pages

1. Push this folder to a new repository called `chess-companion`.
2. On GitHub: **Settings → Pages**.
3. Under *Build and deployment*, set **Source** to *Deploy from a branch*, then
   **Branch** to `main` and the folder to `/ (root)`. Save.
4. Wait a minute, then open `https://<your-username>.github.io/chess-companion/`.

The site is plain static files, so nothing has to build and no Action is
needed. Pages serves it over https, which is the part that matters: a service
worker — and therefore installing the app and using it offline — will not run
without it.

### Pushing it the first time

```sh
cd chess-companion
git init -b main
git add .
git commit -m "The Chess Companion"
git remote add origin https://github.com/<your-username>/chess-companion.git
git push -u origin main
```

If you would rather not use the command line, create the repository on
github.com, choose **uploading an existing file**, and drag everything in this
folder (including the `icons`, `src` and `vendor` folders) into the page.

## Installing it on a phone

Open the Pages address on the phone.

* **Android (Chrome)** — `⋮` → *Install app*, or the **Install** button the app
  offers on its Month screen once Chrome is happy with it.
* **iPhone (Safari)** — *Share* → *Add to Home Screen*.

Installed, it opens with no browser bars, and months you have already loaded
work with no signal.

## What is in here

```
index.html              the whole app, Stockfish included — the built file
manifest.webmanifest    name, icons and colours the home screen reads
sw.js                   the service worker that makes it work offline
icons/                  the icon at every size Android and iOS ask for
.nojekyll               tells Pages to serve the files as they are
src/                    the app's source: one file per area of the app
vendor/                 Stockfish 19 Lite and chess.js, as bundled
build.py                assembles src/ + vendor/ into index.html
LICENSE                 GPL-3.0 — see "Licence" below
```

## Changing it

`index.html` is **generated**. Edit the files in `src/`, then rebuild:

```sh
python3 build.py --pack          # writes build/ChessCompanion.html and build/phone/
cp build/phone/index.html .      # and the manifest/sw/icons if those changed
git commit -am "..." && git push
```

Editing `index.html` by hand works but the next build throws the change away.

After replacing `index.html`, bump the cache version in `sw.js` (the number in
`chess-companion-v...`), or returning visitors keep the old copy until their
browser gives up on it.

## Where the games come from

| | Chess.com | Lichess |
|---|---|---|
| Endpoint | `/pub/player/{user}/games/{YYYY}/{MM}` | `/api/games/user/{user}?since=…&until=…` |
| Format | one JSON object | NDJSON, one game per line, PGN inside |
| How a game ended | a sentence, parsed | a status code, which is more exact |
| Accuracy figures | sometimes included | not offered — the engine supplies them |

Neither needs a key or a sign-in, and both allow browser requests. If a network
blocks one, the app offers a file route instead: download the month yourself
and load the JSON, NDJSON or PGN from disk.

## Privacy

Everything stays on the device. There is no account, no server of mine and no
analytics: games, engine verdicts and your puzzle record live in the browser's
own storage. The app makes exactly one kind of outside request — fetching a
month of public games from `api.chess.com` or `lichess.org` — and its Content
Security Policy refuses every other destination. Stockfish runs in web workers inside the page.

## Licence

**GPL-3.0-or-later.** Not a free choice: this app embeds
[Stockfish](https://stockfishchess.org/), which is GPLv3, so the whole of it is
GPLv3 and anyone you give it to is entitled to the source. Publishing this
repository is how that obligation is met — keep `src/`, `vendor/` and
`build.py` in it, and keep the repository public if the site is public.

Third-party components are listed in [THIRD-PARTY.md](THIRD-PARTY.md).

Worth knowing before any app-store plans: GPLv3 and Apple's App Store terms are
incompatible, so an iOS build is not an option while Stockfish is embedded this
way. Google Play is fine with GPLv3.
