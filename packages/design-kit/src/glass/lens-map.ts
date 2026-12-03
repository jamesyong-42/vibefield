// The liquid glass's displacement map (DESIGN.md §5 "The liquid glass"; LG-1, 2026-12-03): the bytes of the image a
// lens displaces its backdrop by, for one piece's size. Pure — no DOM — so a unit row pins it, and the registry
// (lens-registry.ts) only encodes what this returns.
//
// Each pixel says where its backdrop is read from: red the x push and green the y push, 128 meaning none. Inside a
// band along the rim (the band, or the piece's radius where that is smaller) the push points out of the piece along
// the rim's normal, so what stands just outside the rim is drawn inside it: the rim pushes what is behind it inward.
// The push is the square of how near the rim a pixel stands — full at the rim, nothing at the band's inner edge — and
// nothing at all in the flat middle or outside a rounded corner. Blue is 128 and alpha full throughout.

/** The middle of a channel: no push. */
export const LENS_FLAT = 128;

/** RGBA bytes, row by row, `width × height × 4` long, for a piece of that size with corners of `radius` and a rim
 * band of `band` (taken as the radius where the radius is smaller). Sizes are whole pixels: a fractional box is
 * rounded, and the radius is held to half the shorter side, as CSS draws it. */
export function lensMap(
  width: number,
  height: number,
  radius: number,
  band: number,
): Uint8ClampedArray {
  const w = Math.max(0, Math.round(width));
  const h = Math.max(0, Math.round(height));
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const reach = Math.max(0, Math.min(band, r));
  const bytes = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) {
    for (let column = 0; column < w; column++) {
      // the pixel's centre, and the nearest point of the rectangle the corners' centres span
      const x = column + 0.5;
      const y = row + 0.5;
      const dx = x - Math.min(Math.max(x, r), w - r);
      const dy = y - Math.min(Math.max(y, r), h - r);
      const out = Math.hypot(dx, dy);
      // inside that rectangle nothing pushes: no rim is nearer than the radius, which is at least the band
      const depth = r - out;
      const push = out > 0 && depth >= 0 && depth < reach ? (1 - depth / reach) ** 2 : 0;
      const at = (row * w + column) * 4;
      bytes[at] = LENS_FLAT + (out > 0 ? dx / out : 0) * push * 127;
      bytes[at + 1] = LENS_FLAT + (out > 0 ? dy / out : 0) * push * 127;
      bytes[at + 2] = LENS_FLAT;
      bytes[at + 3] = 255;
    }
  }
  return bytes;
}
