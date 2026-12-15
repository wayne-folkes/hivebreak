// The fixed colour palette the finished picture is snapped to, so everything on screen shares
// one limited set of colours, like old pixel art. The same list feeds the post-process shader.

/**
 * The palette, as 0xRRGGBB. Index 0 is the background and outline colour. The rest came from
 * clustering the colours a whole autopiloted run actually draws (models at their three toon
 * levels, stars, shots, explosions), so every role keeps a bright, a mid and a dark shade.
 */
export const PALETTE: readonly number[] = [
  0x07040f, 0x181226, 0x3d2475, 0x5f28a0, 0x883ecd, 0xac55f7,
  0x604da8, 0x7869aa, 0x9391b9, 0xc1c3eb, 0xffffff, 0xd3f1ff,
  0x9dfafd, 0x52ddeb, 0x2db3dd, 0x278da6, 0x2a5b80, 0x1b3a4b,
  0xff56da, 0x8f2a8a, 0xcd6037, 0xe9a251, 0xffe164, 0xff8a45,
  // Green and true purple, with a darker shade of each, so the Helper and Slow pickups keep their
  // colours (the HUD chips use 0x4fff9b and 0x9b7bff) instead of snapping to cyan and lavender.
  0x4fff9b, 0x1f9e63, 0x9b7bff, 0x5b3fd0,
  // Sector 2 (appended, so nothing above moves): the red sky and nebula levels, the Splitter and
  // Hive Mind reds, beam red, the warm stars, and the bunkers' green-teal (also the Carrier's hull).
  0x12040a, 0x2a0812, 0x4a0f24, 0x6e1830, 0x8e2a3c, 0xc0392b, 0x9e2a1e, 0xd04a64,
  0xff5a5a, 0xc41e8e, 0x6b2a3a, 0xa8503f, 0xd9826b, 0x3fd6a0, 0x1f7a66, 0x7af0c8,
  // Sector 3 (appended too): the green-black sky, the three nebula levels, acid green in three
  // shades, gold and its dark shade, the acid stars, and the Warper's teal with a dark shade.
  0x090f05, 0x0f1a08, 0x18290c, 0x253f10, 0xc6f23c, 0x8db52a, 0x4f6e18, 0xf5c542,
  0x8a6a1a, 0x3a4a1e, 0x76902c, 0x3fe8d0, 0x1d8a7c,
  // Sector 4 (appended too): the indigo sky, the three nebula levels, pearl and its rose-gold in
  // three shades, the Stinger's sting pink, the resin's amber with a dark shade, the lilac stars,
  // and the Arc's electric blue.
  0x0a0618, 0x150c2c, 0x221547, 0x30205e, 0xeae0f5, 0xd98aae, 0x8a3f64, 0xff7ab8,
  0xd9973a, 0x6e4216, 0x9a7ac8, 0x2d7fd9,
];

/** Channel weights for colour distance: green counts most, blue least. */
const WEIGHT = [0.3, 0.59, 0.11] as const;

/** Index of the palette entry nearest to an 8-bit colour. */
export function nearestPaletteIndex(r: number, g: number, b: number, palette: readonly number[] = PALETTE): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const c = palette[i];
    const dr = r - ((c >> 16) & 255);
    const dg = g - ((c >> 8) & 255);
    const db = b - (c & 255);
    const dist = WEIGHT[0] * dr * dr + WEIGHT[1] * dg * dg + WEIGHT[2] * db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

export { WEIGHT as PALETTE_WEIGHT };
