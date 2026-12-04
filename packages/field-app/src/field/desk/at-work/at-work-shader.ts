import type { MatLight } from "@vibecook/ice/desk/kit";
import { colourOf } from "../../../frame/cards/press/press-colours";
import type { Rgb01 } from "./at-work-ink";
import { AT_WORK, type ScreenFrame } from "./at-work-model";

/**
 * THE AT-WORK SHADER'S NUMBERS (item 550, 2026-11-18; GP-6e, 2026-12-04; DESIGN.md §8 "At work on the mat", §5 "The
 * at-work mark's shadows and its light", §2.8 the at-work sticker, §2.10 the printed star). What the marks' shader
 * (`at-work-wgsl.ts`, drawn by their host pass in the desk's own frame, `at-work-pass.ts`) and the packing
 * (`at-work-layer.ts`'s `packAtWork`) read alike: the rows' table, the shader's own numbers, the colours it reads off
 * the root's tokens, the theme's light, and the pencil's and the hand's boxes. The overlay's GLSL, which drew the marks
 * on a WebGL2 canvas of its own over the desk, retired with that canvas at the switch to the pass (GP-6e).
 *
 * THE ROWS: storage rows of `AT_WORK_ROWS.texels` `vec4f`s each, one row a record. Object rows are rows `[0, objects)`,
 * in the band instances' order; stroke rows sit wherever their object's row names them; seat rows follow from the
 * block's `firstSeat`, in the seat instances' order. Lengths in ink px unless said; colours sRGB-encoded 0–1, the space
 * the marks are mixed in.
 *
 * | Row    | Texel | x                  | y                 | z                    | w                        |
 * |--------|-------|--------------------|-------------------|----------------------|--------------------------|
 * | object | 0     | centre x (CSS px)  | centre y (CSS px) | half width (CSS px)  | half height (CSS px)     |
 * | object | 1     | cos(turn)          | sin(turn)         | corner (CSS px)      | screen px per ink px     |
 * | object | 2     | strokes (0–3)      | first stroke row  | the marks' clock (s) | under the hand 0 / 1     |
 * | stroke | 0     | drawn 0–1          | gap edge→centre   | travel (px along)    | wet 0–1                  |
 * | stroke | 1     | ink r              | ink g             | ink b                | glow                     |
 * | stroke | 2     | deep r             | deep g            | deep b               | seam (its seat's rank)   |
 * | stroke | 3     | lean A r           | lean A g          | lean A b             | quiet 0–1                |
 * | stroke | 4     | lean B r           | lean B g          | lean B b             | close (px past its start)|
 * | stroke | 5     | seed               | shiver            | form (0 1 2)         | opacity 0–1              |
 * | stroke | 6     | half-width         | —                 | —                    | —                        |
 * | seat   | 0     | centre x (CSS px)  | centre y (CSS px) | its object's row     | form (0 1 2)             |
 * | seat   | 1     | ink r              | ink g             | ink b                | seal 0–1.15              |
 * | seat   | 2     | lean A r           | lean A g          | lean A b             | lift 0–1                 |
 * | seat   | 3     | lean B r           | lean B g          | lean B b             | sweep 0–1                |
 * | seat   | 4     | seed               | atlas cell        | shiver               | quiet 0–1                |
 * | seat   | 5     | ring phase 0–1     | ring strength 0–1 | opacity 0–1          | seated 0–1 (a star's)    |
 * | seat   | 6     | star cell (−1 none)| crew grown 0–1    | crew seat x          | crew seat y              |
 * | seat   | 7     | star tone r        | star tone g       | star tone b          | —                        |
 * | seat   | 8     | star lean A r      | g                 | b                    | —                        |
 * | seat   | 9     | star lean B r      | g                 | b                    | —                        |
 *
 * A stroke's form: 0 an agent's marker, 1 a spark's starlight (it closes on its star, no flick), 2 the far band's thin
 * line. A seat's form: 0 a foil sticker, 1 a paper count, 2 a spark's free star (only its shadow: the stage draws the
 * star). A stroke's inks are its `ink` and `inkFrom` mixed by `inkMix`, tone by tone, in the encoded space. The marks'
 * clock is the model's `marks.clock` in seconds; a seat's cell is the atlas's `mark(agent)` or `count(n)`; its crew
 * seat is the atlas's `crewSeat(cell, star.cell)`. A star's `seated` is `clamp((drawn − 0.9) / 0.1)` of its line while
 * the line draws on, else 1: its shadow lands as it settles where the line closes (DESIGN.md §6).
 *
 * THE BLOCK (`at-work-wgsl.ts`'s `AtWorkUniforms`), and what feeds each field beyond the frame's own view and camera: the
 * theme's night and its night model (`atWorkLight` over ICE's `MatLight`); the root tokens `--vf-atwork-print` (the
 * mark printed on the foil, a count's figure), `--vf-atwork-cast` and `--vf-atwork-cast-night` (every at-work shadow by
 * day and by night), `--vf-sticker-edge` (a sticker's paper) and `--vf-sticker-cut` (the cut line, its colour and its
 * alpha), through `atWorkShaderColours`; the pencil's band (`AtWorkPencil`) and the hand's silhouette (`AtWorkHand`). In
 * the rows: a project's ink (`projectInkOf`), the neutral (`--vf-atwork-neutral`) and the starlight
 * (`--vf-atwork-pearl`, `-pearl-deep`, `-pearl-rose`, `-pearl-aqua`), all through `at-work-ink.ts`; a printed star's
 * tone through the atlas (its palette's c[0], c[2], c[4]).
 */

// ———————————————————————————————————————————————————————————————— the numbers both sides read

/** Item 550 (2026-11-18): the rows' layout, texel by texel (the table above). The packing writes by these names. */
export const AT_WORK_ROWS = {
  texels: 10,
  object: { frame: 0, turn: 1, strokes: 2 },
  stroke: { motion: 0, ink: 1, deep: 2, leanA: 3, leanB: 4, hand: 5, width: 6 },
  seat: {
    place: 0,
    ink: 1,
    leanA: 2,
    leanB: 3,
    hand: 4,
    ring: 5,
    crew: 6,
    crewInk: 7,
    crewLeanA: 8,
    crewLeanB: 9,
  },
  form: { marker: 0, starlight: 1, line: 2 },
  seatForm: { sticker: 0, count: 1, star: 2 },
  /** a band is this many quads: four edges, four corners */
  pieces: 8,
  /** an object draws at most this many strokes (the model's `AT_WORK.stroke.most`) */
  strokes: AT_WORK.stroke.most,
  /** no star cell */
  noStar: -1,
} as const;

/** Item 550 (2026-11-18): the shader's own numbers (DESIGN.md §5, §8 "At work on the mat"). */
export const AT_WORK_SHADER = {
  /** the iridescence's strength (DESIGN.md §2.9, the leans) */
  irid: 0.6,
  /** nothing of a stroke is drawn further than this from its centre line */
  bandReach: 44,
  /** a band's quads stand this far either side of the strokes' centre lines: the reach, the shiver (2.4), an edge */
  quadReach: 48,
  /** a seat's quad's half side: a seat draws nothing further than √2100 (45.8) from its centre */
  seatReach: 46,
  /** the band along the pencil where nothing of the marks lies, CSS px (DESIGN.md §7) */
  pencilBand: 2.5,
  /** the tooth's grain and the flecks' cells, ink px in the stroke's own coordinates (DESIGN.md §8) */
  tooth: 2.2,
  fleck: 1.6,
  /** every shadow falls away from this, and a stroke's falls along its normal's share of this (DESIGN.md §5) */
  toLight: [-0.2891, -0.9573],
  strokeShadow: [0.9, 1.9],
} as const;

/** A number as a shader's float literal: never a bare integer, which a shader reads as an integer. PURE. */
export function shaderFloat(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`no shader float spells ${n}`);
  return Number.isInteger(n) ? n.toFixed(1) : String(n);
}

// ———————————————————————————————————————————————————————————————— the colours and the light, read

/** Item 550 (2026-11-18): the root tokens the shader's colour fields read (DESIGN.md first, then tokens.css). */
export const AT_WORK_SHADER_TOKENS = {
  print: "--vf-atwork-print",
  cast: "--vf-atwork-cast",
  castNight: "--vf-atwork-cast-night",
  paper: "--vf-sticker-edge",
  cut: "--vf-sticker-cut",
} as const;

/** The shader's colour fields, sRGB-encoded 0–1. */
export interface AtWorkShaderColours {
  readonly print: Rgb01;
  readonly cast: Rgb01;
  readonly castNight: Rgb01;
  readonly paper: Rgb01;
  readonly cut: { readonly rgb: Rgb01; readonly alpha: number };
}

/** The colour fields, each read through `token` (the root, `rootToken`), or null when any is missing or not a colour:
 * then the pass cannot draw, and the DOM form stands. PURE but for `token`. */
export function atWorkShaderColours(token: (name: string) => string): AtWorkShaderColours | null {
  const read = (name: string): { readonly rgb: Rgb01; readonly alpha: number } | null => {
    const colour = colourOf(token(name).trim());
    if (colour === null) return null;
    const [r, g, b] = colour.rgb;
    return { rgb: [r / 255, g / 255, b / 255], alpha: colour.alpha };
  };
  const opaque = (name: string): Rgb01 | null => {
    const colour = read(name);
    return colour === null || colour.alpha !== 1 ? null : colour.rgb;
  };
  const T = AT_WORK_SHADER_TOKENS;
  const print = opaque(T.print);
  const cast = opaque(T.cast);
  const castNight = opaque(T.castNight);
  const paper = opaque(T.paper);
  const cut = read(T.cut);
  if (print === null || cast === null || castNight === null || paper === null || cut === null)
    return null;
  return { print, cast, castNight, paper, cut };
}

/** The light fields: the theme's night and its night model. The mat's light itself is the desk's, read where each mark
 * lies (DESIGN.md §5, amended 2026-12-04). */
export interface AtWorkLightUniforms {
  /** 0 by day … 1 by night */
  readonly night: number;
  /** lux, exposure, snow, fill */
  readonly moonlight: readonly [number, number, number, number];
  readonly moon: Rgb01;
  readonly rod: Rgb01;
  readonly eigengrau: Rgb01;
}

/** The light fields for a theme's light (`HostFrame.light`, the theme's `matLight`). PURE. */
export function atWorkLight(light: MatLight): AtWorkLightUniforms {
  const three = (c: MatLight["moon"]): Rgb01 => [c[0], c[1], c[2]];
  return {
    night: light.night,
    moonlight: [light.lux, light.exposure, light.snow, light.fill],
    moon: three(light.moon),
    rod: three(light.rod),
    eigengrau: three(light.eigengrau),
  };
}

/** The pencil's band the marks keep off (the block's `pencilBox`, `pencilTurn`): the box's centre and half extents (CSS
 * px; none: z ≤ 0), then its cos, sin, corner and how far further out it may stand. */
export interface AtWorkPencil {
  readonly box: readonly [number, number, number, number];
  readonly turn: readonly [number, number, number, number];
}

/** No selection: nothing is kept off. */
export const AT_WORK_NO_PENCIL: AtWorkPencil = { box: [0, 0, 0, 0], turn: [1, 0, 0, 0] };

/** The block's `handBox` and `handTurn`: the silhouette of the object in hand, which covers the marks behind it
 * (2026-11-24). */
export interface AtWorkHand {
  readonly box: readonly [number, number, number, number];
  readonly turn: readonly [number, number, number, number];
}

/** Nothing in hand: nothing is covered. */
export const AT_WORK_NO_HAND: AtWorkHand = { box: [0, 0, 0, 0], turn: [1, 0, 0, 0] };

/** Item 550 (2026-11-24): the hand's fields for the silhouette of the object in hand on screen, or none. PURE. */
export function atWorkHandUniforms(frame: ScreenFrame | null): AtWorkHand {
  if (frame === null) return AT_WORK_NO_HAND;
  return {
    box: [frame.cx, frame.cy, frame.hx, frame.hy],
    turn: [Math.cos(frame.angle), Math.sin(frame.angle), Math.max(frame.r, 0), 0],
  };
}
