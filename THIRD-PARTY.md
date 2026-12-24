# Third-party components

## Stockfish 19 Lite (bundled in `vendor/sfworker.js`)

The chess engine, compiled to WebAssembly and inlined into the built page as
base64 so it runs with no download. "Lite" is the small neural net — about
1.8 MB rather than ~94 MB — and the single-threaded build, because the
multi-threaded ones need SharedArrayBuffer, which needs cross-origin isolation
headers that a plain static site cannot rely on.

* Upstream: https://stockfishchess.org/ · https://github.com/official-stockfish/Stockfish
* WebAssembly build: the `stockfish.js` package maintained by Chess.com
* Copyright: T. Romstad, M. Costalba, J. Kiiski, G. Linscott and the Stockfish
  developers
* Licence: **GNU General Public License v3 or later** — full text in `LICENSE`

Because Stockfish is GPLv3 and is distributed inside `index.html`, this whole
project is GPLv3. That is why the source sits in this repository alongside the
built file.

## chess.js (bundled in `vendor/chesslib.js`)

Move generation, legality and SAN parsing — everything the app knows about the
rules of chess.

* Upstream: https://github.com/jhlywa/chess.js
* Copyright (c) 2025 Jeff Hlywa
* Licence: **BSD 2-Clause**

## Material Design 3

The interface follows Material 3. The colour scheme was generated from the
app's blue with Google's `material-color-utilities`, and the type, shape,
elevation and motion values come from the published Material token files. No
Material code or font is bundled: the tokens are written out as plain CSS and
the icons are drawn as inline SVG, so the app needs nothing from the network.

* https://m3.material.io/
* https://github.com/material-foundation/material-color-utilities (Apache-2.0)

## Chess.com public API

One endpoint: `https://api.chess.com/pub/player/{user}/games/{YYYY}/{MM}`. No
key, no sign-in, and it returns games that are already public. Nothing is sent
to it beyond the request itself.

* https://www.chess.com/news/view/published-data-api

## Lichess API

One endpoint: `https://lichess.org/api/games/user/{user}`, bounded with `since`
and `until` to a single month and asked for `pgnInJson`, `clocks` and `opening`.
It answers with NDJSON, one game per line. No key is needed for public games.
Lichess asks that clients identify themselves and not hammer the endpoint; the
app fetches one month per request, only when asked.

* https://lichess.org/api
* Lichess is free software (AGPL-3.0); this app only reads its public API.
