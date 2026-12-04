// AP-2 (2026-12-03; AP-D2 (a), DESIGN.md §8 "The dealt icon") — the pool a glyph stands on, ported from the design page
// Apps and Pages (`tools/glyph-pool.js`, the arithmetic its measure ran over all 196 icons), unchanged: under the
// glyph the icon's own picture is blurred (three box passes, close to a Gaussian of sigma 0.05 of the side) and
// veiled (black under a white glyph, white under a dark one), whole out to 0.26 of the side from the centre and gone
// by 0.44 (a smoothstep). The veil's strength is the one measured for that icon (pools.generated.ts). Pixels are
// straight-alpha RGBA bytes, n × n, top row first.

export const POOL = {
  /** WCAG 2.1, 1.4.11: a graphic keeps 3:1 against what is beside it */
  NEED: 3,
  R_GLYPH: 0.26,
  R_OUT: 0.44,
  SIGMA: 0.05,
} as const;

function boxPass(src: Float32Array, n: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const w = 2 * r + 1;
  const at = (i: number): number => src[i] ?? 0;
  for (let y = 0; y < n; y++) {
    for (let c = 0; c < 4; c++) {
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += at((y * n + Math.min(n - 1, Math.max(0, x))) * 4 + c);
      for (let x = 0; x < n; x++) {
        tmp[(y * n + x) * 4 + c] = acc / w;
        acc +=
          at((y * n + Math.min(n - 1, x + r + 1)) * 4 + c) -
          at((y * n + Math.max(0, x - r)) * 4 + c);
      }
    }
  }
  const tm = (i: number): number => tmp[i] ?? 0;
  for (let x = 0; x < n; x++) {
    for (let c = 0; c < 4; c++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tm((Math.min(n - 1, Math.max(0, y)) * n + x) * 4 + c);
      for (let y = 0; y < n; y++) {
        out[(y * n + x) * 4 + c] = acc / w;
        acc +=
          tm((Math.min(n - 1, y + r + 1) * n + x) * 4 + c) -
          tm((Math.max(0, y - r) * n + x) * 4 + c);
      }
    }
  }
  return out;
}

/** Three passes of a box 2r + 1 wide have sigma sqrt(r (r + 1)); r is the one nearest SIGMA n. */
export function blur(px: ArrayLike<number>, n: number): Float32Array {
  const want = POOL.SIGMA * n;
  let r = 1;
  while (Math.sqrt((r + 1) * (r + 2)) <= want) r += 1;
  let f: Float32Array = Float32Array.from(px);
  for (let i = 0; i < 3; i++) f = boxPass(f, n, r);
  return f;
}

/** How much of the pool stands at a pixel: whole to R_GLYPH, nothing past R_OUT, a smoothstep between. */
export function poolMask(x: number, y: number, n: number): number {
  const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / n;
  const t = Math.min(1, Math.max(0, (POOL.R_OUT - d) / (POOL.R_OUT - POOL.R_GLYPH)));
  return t * t * (3 - 2 * t);
}

/** The picture with its pool: `veil` is the veil's strength, `light` picks a white veil (under a dark glyph). */
export function pooled(
  px: ArrayLike<number>,
  n: number,
  veil: number,
  light: boolean,
): Uint8ClampedArray {
  const b = blur(px, n);
  const out = new Uint8ClampedArray(px.length);
  const to = light ? 255 : 0;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      const m = poolMask(x, y, n);
      for (let c = 0; c < 3; c++) {
        const p = px[i + c] ?? 0;
        const soft = b[i + c] ?? 0;
        const veiled = soft + (to - soft) * veil;
        out[i + c] = p + (veiled - p) * m;
      }
      out[i + 3] = px[i + 3] ?? 0;
    }
  }
  return out;
}

const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** WCAG's relative luminance of an sRGB byte triple. */
export const luminance = (r: number, g: number, b: number): number =>
  0.2126 * lin(r / 255) + 0.7152 * lin(g / 255) + 0.0722 * lin(b / 255);
export const contrast = (a: number, b: number): number =>
  (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** The least contrast an ink keeps over every pixel inside the glyph's reach (R_GLYPH): the measure's own reading. */
export function leastContrast(
  px: ArrayLike<number>,
  n: number,
  ink: readonly [number, number, number],
): number {
  const li = luminance(ink[0], ink[1], ink[2]);
  let least = Number.POSITIVE_INFINITY;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / n > POOL.R_GLYPH) continue;
      const i = (y * n + x) * 4;
      least = Math.min(least, contrast(li, luminance(px[i] ?? 0, px[i + 1] ?? 0, px[i + 2] ?? 0)));
    }
  }
  return least;
}
