import {
  DEALT_ICON_PALETTES,
  DEALT_ICON_PATTERNS,
  type DealtIconPalette,
  type DealtIconPattern,
} from "@vibefield/contracts";
import {
  findPalette,
  hexToRgb,
  type MarkValues,
  oklchHex,
  type PaletteColour,
  PRESETS,
  paletteValues,
  presetValues,
  srgbToOklab,
} from "./lab/mark-lab.js";
import { POOLS } from "./pools.generated";

// AP-2 (2026-12-03; DESIGN.md §8 "The dealt icon") — what each of the deck's 196 pictures is drawn from, ported from the
// design page Apps and Pages (`src/icons.js`), its arithmetic unchanged: the lab's five looks in a palette's tone with
// the loop lifted, the first drawing's Warp and Contour laid as it laid each tone, and the ink and pool a glyph takes.

/** The lab's looks the deck keeps; Warp and Contour are the first drawing's (`sketch.ts`). */
export type DealtSource = "lab" | "sketch";

const SKETCH: Readonly<Partial<Record<DealtIconPattern, 0 | 1>>> = { warp: 0, contour: 1 };

export function sourceOf(pattern: DealtIconPattern): DealtSource {
  return SKETCH[pattern] === undefined ? "lab" : "sketch";
}

/** The first drawing's family index (its shader's `uFam`): Warp 0, Contour 1. */
export function sketchFamily(pattern: DealtIconPattern): 0 | 1 {
  return SKETCH[pattern] ?? 0;
}

/** The loop lifted: its ink at nothing, its plates, edge light and glint off; the lab's iOS squircle. */
const NO_MARK = {
  mark: "calligraphy",
  inkAlpha: 0,
  plates: false,
  edgeGlow: 0,
  plateGlow: 0,
  glint: 0,
  mask: "iOS",
} as const;

/** The moment drawn: the lab's still. */
export const LAB_STILL_SECONDS = 0;

const lookOf = (pattern: DealtIconPattern) => {
  const look = PRESETS.find((p) => p.id === pattern);
  if (look === undefined) throw new Error(`the lab has no look ${pattern}`);
  return look;
};

/** A lab look in a palette: the lab's lookValues (the palette in the look's tone), the loop lifted. */
export function labValues(pattern: DealtIconPattern, palette: DealtIconPalette): MarkValues {
  return { ...presetValues(pattern), ...paletteValues(palette, lookOf(pattern).tone), ...NO_MARK };
}

const hx = (h: string): string => String(h).replace("#", "");
/** "#RRGGBB" → linear sRGB, as the first drawing's shader takes its uniforms. */
export const linearOf = (hex: string): [number, number, number] => {
  const n = Number.parseInt(hx(hex), 16);
  const ch = (v: number): number => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [ch((n >> 16) & 255), ch((n >> 8) & 255), ch(n & 255)];
};
const mixHex = (a: string, b: string, t: number): string => {
  const x = Number.parseInt(hx(a), 16);
  const y = Number.parseInt(hx(b), 16);
  const ch = (s: number): number => Math.round(((x >> s) & 255) * (1 - t) + ((y >> s) & 255) * t);
  return ((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, "0");
};
const labL = (hex: string): number => srgbToOklab(hexToRgb(`#${hx(hex)}`))[0];
const stopsOf = (v: Record<string, unknown>): string[] =>
  Array.from({ length: Number(v["palCount"] ?? 0) }, (_, i) => String(v[`pal${i + 1}`]));
const toHex = (x: PaletteColour): string =>
  typeof x === "string" ? x : oklchHex(x[0] as number, x[1] as number, x[2] as number);

/** A palette's darkness on a dark ground: the first drawing's dealing rule. */
function avgL(palette: DealtIconPalette): number {
  const st = stopsOf(paletteValues(palette, "dark"));
  return st.reduce((s, h) => s + labL(h), 0) / st.length;
}
/** A palette's colourfulness, over its dark and light stops. */
function chromaOf(palette: DealtIconPalette): number {
  return Math.max(
    ...stopsOf(paletteValues(palette, "dark"))
      .concat(stopsOf(paletteValues(palette, "light")))
      .map((h) => {
        const [, a, b] = srgbToOklab(hexToRgb(`#${hx(h)}`));
        return Math.hypot(a, b);
      }),
  );
}

export type SketchTone = "paper" | "light" | "dark";

/** The tone a first-drawing pattern is drawn in: Warp is dark. Contour turns through paper, light and dark from
 * palette to palette, with the first drawing's rules: a colourless palette only on paper, the dark tone only where
 * the palette's stops average OKLab L 0.38 or more (else light). */
export function sketchTone(pattern: DealtIconPattern, palette: DealtIconPalette): SketchTone {
  if (pattern === "warp") return "dark";
  if (chromaOf(palette) < 0.05) return "paper";
  const qi = DEALT_ICON_PALETTES.indexOf(palette);
  const t = (["paper", "light", "dark"] as const)[qi % 3] ?? "paper";
  return t === "dark" && avgL(palette) < 0.38 ? "light" : t;
}

/** The colours of a first-drawing pattern, laid as that drawing laid its tone, from the lab palette in that tone. */
export interface SketchInks {
  readonly stops: readonly string[];
  readonly bg: string;
  readonly dark: string;
  readonly light: string;
  readonly acc: string;
  /** the shader's `uTone`: 0 dark, 1 light, 2 paper */
  readonly t: 0 | 1 | 2;
}

export function sketchInks(pattern: DealtIconPattern, palette: DealtIconPalette): SketchInks {
  const tone = sketchTone(pattern, palette);
  if (tone === "paper") {
    const p = findPalette(palette);
    if (p === null) throw new Error(`the lab has no palette ${palette}`);
    const flood = toHex(p.print.flood ?? (p.print.spots[0] as PaletteColour));
    const stock = toHex(p.ground);
    const ink = toHex(p.print.ink);
    return {
      stops: [flood, mixHex(flood, stock, 0.35), mixHex(flood, ink, 0.3)],
      bg: stock,
      dark: ink,
      light: "fbfaf7",
      acc: flood,
      t: 2,
    };
  }
  if (tone === "light") {
    const v = paletteValues(palette, "light");
    const stops = stopsOf(v);
    const bone = mixHex(
      mixHex(String(v["lineInk"]), "f1ece2", 0.5),
      stops[Math.floor(stops.length / 2)] as string,
      0.16,
    );
    return {
      stops,
      bg: bone,
      dark: String(v["throatInk"]),
      light: "ffffff",
      acc: String(v["glowInk"]),
      t: 1,
    };
  }
  const v = paletteValues(palette, "dark");
  const stops = stopsOf(v);
  const darkest = stops.reduce((a, h) => (labL(h) < labL(a) ? h : a), stops[0] as string);
  return {
    stops,
    bg: mixHex("000000", darkest, 0.6),
    dark: "000000",
    light: String(v["lineInk"]),
    acc: String(v["glowInk"]),
    t: 0,
  };
}

/** The tone a picture is drawn in: a lab look's own, or the first drawing's. */
export function toneOf(pattern: DealtIconPattern, palette: DealtIconPalette): string {
  return sourceOf(pattern) === "sketch" ? sketchTone(pattern, palette) : lookOf(pattern).tone;
}

/** The dark ink a glyph takes where the picture under it is light: the print ink on paper, else the palette's deep. */
export function darkInk(pattern: DealtIconPattern, palette: DealtIconPalette): string {
  if (toneOf(pattern, palette) === "paper") return String(paletteValues(palette, "paper")["ink"]);
  const p = findPalette(palette);
  if (p === null) throw new Error(`the lab has no palette ${palette}`);
  return toHex(p.deep);
}

/** Whether the baked pools answer this deck: 196 rows, in the contracts' order. */
export function poolsRead(): boolean {
  return (
    POOLS.d.length === DEALT_ICON_PATTERNS.length * DEALT_ICON_PALETTES.length &&
    POOLS.pats.every((id, i) => id === DEALT_ICON_PATTERNS[i]) &&
    POOLS.pals.every((id, i) => id === DEALT_ICON_PALETTES[i])
  );
}

/** The pool under a glyph, as measured once per icon (pools.generated.ts): its ink ("#RRGGBB"), whether that ink is
 * the dark one (its veil then white), and its veil's strength, the least that gives every pixel under the glyph 3:1. */
export interface GlyphPool {
  readonly ink: string;
  readonly light: boolean;
  readonly veil: number;
}

export function poolOf(pattern: DealtIconPattern, palette: DealtIconPalette): GlyphPool {
  const row =
    POOLS.d[
      DEALT_ICON_PATTERNS.indexOf(pattern) * DEALT_ICON_PALETTES.length +
        DEALT_ICON_PALETTES.indexOf(palette)
    ];
  if (row === undefined) throw new Error(`no pool for ${pattern}.${palette}`);
  const [dark, veil] = row;
  const light = dark === 1;
  const ink = light ? darkInk(pattern, palette) : "#FFFFFF";
  return { ink: ink.startsWith("#") ? ink : `#${ink}`, light, veil };
}
