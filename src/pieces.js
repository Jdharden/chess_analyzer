/* ============================================================================
   The Chess Companion — the pieces

   Drawn here rather than borrowed: the Unicode chess glyphs are a font's
   opinion, they differ on every phone, and the white ones arrive as outlines
   that need a shadow to be visible at all. These are plain shapes in a 45×45
   box, filled and outlined from CSS, so white and black read apart at any size
   and on any device.
   ========================================================================== */

const PIECE_PATHS = {
  p: `<circle cx="22.5" cy="13.6" r="5.1"/>
      <path d="M22.5 18.4c-4.1 0-7.2 2.7-7.2 6.1 0 2.3 1.3 3.9 2.5 5.1 1.6 1.6 1.9 3.3 1.5 5.2h6.4
               c-.4-1.9-.1-3.6 1.5-5.2 1.2-1.2 2.5-2.8 2.5-5.1 0-3.4-3.1-6.1-7.2-6.1z"/>
      <rect x="12.4" y="35.2" width="20.2" height="4" rx="1.6"/>`,
  r: `<path d="M12.6 10.6h4.3v3h3.5v-3h4.2v3h3.5v-3h4.3v6.6l-2.9 2.6v10.4l2.9 2.6v3.2H12.6v-3.2
               l2.9-2.6V19.8l-2.9-2.6z"/>
      <rect x="10.8" y="35.4" width="23.4" height="4" rx="1.6"/>`,
  n: `<path d="M16.2 35.2c0-4.6 1.4-7.3 4.3-10.1l2.9-2.8-4.6 1.7c-1.9.7-3.5.2-4.3-1.2-.9-1.6-.3-3.3
               1.2-4.6l4.9-4.1c.6-2.9 2.6-5.2 5.6-5.2 1.6 0 2.8.6 3.8 1.6l1.9 2c3 3.2 4.4 7 4.4 11.6
               v11.1z"/>
      <circle cx="19.6" cy="18.4" r="1.25" class="dot"/>
      <rect x="12.6" y="35.2" width="22.4" height="4" rx="1.6"/>`,
  b: `<circle cx="22.5" cy="10.4" r="3.1"/>
      <path d="M22.5 13.1c3.9 2.5 6.6 6 6.6 9.6 0 3.1-1.8 5.5-3.9 7h-5.4c-2.1-1.5-3.9-3.9-3.9-7
               0-3.6 2.7-7.1 6.6-9.6z"/>
      <path d="M18 31.4h9" class="slit"/>
      <rect x="13.4" y="30.6" width="18.2" height="3.4" rx="1.4"/>
      <rect x="10.8" y="35.4" width="23.4" height="4" rx="1.6"/>`,
  q: `<circle cx="9.8" cy="14.2" r="2.4"/><circle cx="16.2" cy="11.2" r="2.4"/>
      <circle cx="22.5" cy="10" r="2.6"/><circle cx="28.8" cy="11.2" r="2.4"/>
      <circle cx="35.2" cy="14.2" r="2.4"/>
      <path d="M10.6 16.4 13.4 30.6h18.2l2.8-14.2-5.9 4.4-3.3-6.6-2.7 6.6-2.7-6.6-3.3 6.6z"/>
      <rect x="12.4" y="31.2" width="20.2" height="3.4" rx="1.4"/>
      <rect x="10.8" y="35.6" width="23.4" height="4" rx="1.6"/>`,
  k: `<path d="M21.2 5.6h2.6v2.9h2.9v2.6h-2.9v3.6h-2.6v-3.6h-2.9V8.5h2.9z"/>
      <path d="M22.5 14.4c-5.2 0-9.1 3-9.1 7 0 2.4 1.3 4.2 2.8 5.7 1.6 1.6 2.3 3 2.1 4.6h8.4
               c-.2-1.6.5-3 2.1-4.6 1.5-1.5 2.8-3.3 2.8-5.7 0-4-3.9-7-9.1-7z"/>
      <rect x="12.4" y="31.4" width="20.2" height="3.4" rx="1.4"/>
      <rect x="10.8" y="35.6" width="23.4" height="4" rx="1.6"/>`,
};

/** One piece, as an inline SVG. `white` only picks the colour class. */
function pieceSvg(type, white) {
  return `<svg class="pc ${white ? 'w' : 'b'}" viewBox="0 0 45 45" aria-hidden="true">${
    PIECE_PATHS[type]}</svg>`;
}

const PIECE_WORD = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
