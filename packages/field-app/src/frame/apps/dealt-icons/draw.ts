import { DEALT_ICON, type DealtIconFace, type DealtIconPattern } from "@vibefield/contracts";
import { GLYPH_NAMES, type GlyphName, glyphSvg } from "@vibefield/design-kit/glyphs/svg";
import {
  LAB_STILL_SECONDS,
  labValues,
  linearOf,
  poolOf,
  sketchFamily,
  sketchInks,
  sourceOf,
} from "./faces";
import { animate, createEngine, MARK_WGSL, type MarkEngine } from "./lab/mark-lab.js";
import { pooled } from "./pool";
import { SKETCH_FS, SKETCH_VS } from "./sketch-shader.generated";

// AP-2 (2026-12-03; DESIGN.md §8 "The dealt icon") — the drawing of one dealt picture, in a browser that has WebGPU and
// WebGL2: the lab's own engine for its five looks (`mark-lab.js`, unchanged), the first drawing's own shader for Warp
// and Contour (`sketch-shader.generated.ts`, unchanged, its uniforms laid as icons.js laid them), then, for a face
// that names a glyph, the pool (`pool.ts`) and the glyph (§13's own drawing, `glyphSvg`) on it. Electron main runs it
// in a hidden window of its own (`shell.icons.draw`); the catalog runs it in the page to show the deck.
//  - Each size is drawn at twice its pixels and shrunk once (the page drew at about three times and let the browser
//    shrink); the shaders' size-dependent detail reads the drawn size, as the page's did.
//  - A served square wears the iOS squircle in its own alpha (the lab's `mask: "iOS"`, the first drawing's `uMask`).
//  - A Mac icon (IN-1) is the same picture on the Mac's grid: the body 824 of 1024, centred, with the lab's macOS
//    shadow (its `frame.z` 0.35, offset 0.028 down, its squircle at exponent 5), computed here for every pattern.

const SUPERSAMPLE = 2;

/** The glyph on its pool (the design page's AP-D2 (a), its `.ic .gl` rule): 52% of the side at 24% in, stroke 2.2 of
 * its 24 units, and its fine edge, the page's drop shadows, measured in px of an icon `SHOWN` px wide and scaled to
 * the drawn side: a white glyph `0 0 .6px` black at 70% and `0 .5px 1px` black at 35%; a dark glyph `0 0 .6px` white
 * at 70%. A CSS shadow's blur is twice its sigma, as a canvas's is. */
export const GLYPH_DRAWING = {
  INSET: 0.24,
  SIDE: 0.52,
  STROKE: 2.2,
  SHOWN: 60,
} as const;

interface GlyphShadow {
  readonly dy: number;
  readonly blur: number;
  readonly colour: string;
}
const WHITE_GLYPH_SHADOWS: readonly GlyphShadow[] = [
  { dy: 0.5, blur: 1, colour: "rgb(0 0 0 / 35%)" },
  { dy: 0, blur: 0.6, colour: "rgb(0 0 0 / 70%)" },
];
const DARK_GLYPH_SHADOWS: readonly GlyphShadow[] = [
  { dy: 0, blur: 0.6, colour: "rgb(255 255 255 / 70%)" },
];

/** The Mac's icon grid, as the lab's macOS frame draws it. */
export const MAC_GRID = {
  BODY: 824 / 1024,
  SQUIRCLE: 5,
  SHADOW: 0.35,
  SHADOW_DROP: 0.028,
} as const;

export interface DealtIconFile {
  readonly px: number;
  /** the PNG's bytes, base64 */
  readonly png: string;
}

export interface DealtIconDrawer {
  /** The pattern alone, drawn at `px` exactly as the design page drew it (no shrink, no glyph): what its bake read. */
  raw(face: DealtIconFace, px: number): Promise<Uint8ClampedArray>;
  /** One picture at `px`: straight-alpha RGBA, top row first, its glyph drawn on when the face names one. */
  picture(face: DealtIconFace, px: number): Promise<Uint8ClampedArray>;
  /** One Mac icon at `px` (IN-1): the picture on the Mac's grid, with its shadow. */
  macIcon(face: DealtIconFace, px: number): Promise<Uint8ClampedArray>;
  /** Every size of one set, each a PNG. */
  set(face: DealtIconFace, set: "served" | "mac"): Promise<DealtIconFile[]>;
}

/** FNV-1a and Park–Miller, the page's: a first-drawing composition is fixed per pattern and palette. */
function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function rng(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const UNIFORMS = [
  "uRes",
  "uFam",
  "uS",
  "uN",
  "uBg",
  "uDark",
  "uLight",
  "uAcc",
  "uA",
  "uB",
  "uDetail",
  "uTone",
  "uMask",
  "uLift",
] as const;

interface SketchGl {
  readonly canvas: HTMLCanvasElement;
  readonly gl: WebGL2RenderingContext;
  readonly u: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
}

function sketchGl(doc: Document): SketchGl {
  const canvas = doc.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    premultipliedAlpha: true,
    preserveDrawingBuffer: true,
    antialias: false,
  });
  if (gl === null) throw new Error("no WebGL2");
  const shader = (type: number, src: string): WebGLShader => {
    const s = gl.createShader(type);
    if (s === null) throw new Error("WebGL2 made no shader");
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (gl.getShaderParameter(s, gl.COMPILE_STATUS) !== true)
      throw new Error(gl.getShaderInfoLog(s) ?? "the sketch shader did not compile");
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, SKETCH_VS));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, SKETCH_FS));
  gl.linkProgram(prog);
  if (gl.getProgramParameter(prog, gl.LINK_STATUS) !== true)
    throw new Error(gl.getProgramInfoLog(prog) ?? "the sketch shader did not link");
  // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's useProgram, no React hook
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "aP");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u = Object.fromEntries(
    UNIFORMS.map((name) => [name, gl.getUniformLocation(prog, name)]),
  ) as SketchGl["u"];
  return { canvas, gl, u };
}

/** The first drawing's sketchDraw, its uniforms laid as icons.js laid them. */
function drawSketch(g: SketchGl, pattern: DealtIconPattern, face: DealtIconFace, px: number): void {
  const { gl, u, canvas } = g;
  const k = sketchInks(pattern, face.palette);
  const r = rng(hashStr(`${pattern}|${face.palette}`) + 7);
  canvas.width = px;
  canvas.height = px;
  gl.viewport(0, 0, px, px);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  const st = new Float32Array(36);
  k.stops.slice(0, 12).forEach((h, i) => {
    st.set(linearOf(h), i * 3);
  });
  gl.uniform2f(u.uRes, px, px);
  gl.uniform1i(u.uFam, sketchFamily(pattern));
  gl.uniform3fv(u.uS, st);
  gl.uniform1i(u.uN, Math.min(k.stops.length, 12));
  gl.uniform3fv(u.uBg, linearOf(k.bg));
  gl.uniform3fv(u.uDark, linearOf(k.dark));
  gl.uniform3fv(u.uLight, linearOf(k.light));
  gl.uniform3fv(u.uAcc, linearOf(k.acc));
  gl.uniform4fv(u.uA, [r(), r(), r(), r()]);
  gl.uniform4fv(u.uB, [r(), r(), r(), r()]);
  gl.uniform1f(u.uDetail, px >= 160 ? 1 : 0.65);
  gl.uniform1f(u.uTone, k.t);
  gl.uniform1f(u.uMask, 1);
  gl.uniform1f(u.uLift, px <= 200 ? 1 : px <= 300 ? 0.55 : 0.2);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function canvas2d(doc: Document, w: number, h = w): CanvasRenderingContext2D {
  const c = doc.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (ctx === null) throw new Error("no 2D canvas");
  return ctx;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** The lab's macOS shadow over a Mac icon's pixels, in place: `alpha += sh (1 - alpha)` with the colour kept
 * (premultiplied black), sh = 0.35 (1 − smoothstep(0.93, 1.07, superellipse((p − (0, 0.028)) / 0.8047, 5))). */
export function macShadow(rgba: Uint8ClampedArray, px: number): void {
  const half = px / 2;
  for (let y = 0; y < px; y++) {
    for (let x = 0; x < px; x++) {
      const fx = (x + 0.5 - half) / half / MAC_GRID.BODY;
      const fy = (y + 0.5 - half - MAC_GRID.SHADOW_DROP * half) / half / MAC_GRID.BODY;
      const n = MAC_GRID.SQUIRCLE;
      const ms = (Math.max(Math.abs(fx), 1e-6) ** n + Math.max(Math.abs(fy), 1e-6) ** n) ** (1 / n);
      const sh = MAC_GRID.SHADOW * (1 - smoothstep(0.93, 1.07, ms));
      if (sh <= 0) continue;
      const i = (y * px + x) * 4;
      const a = (rgba[i + 3] ?? 0) / 255;
      const a2 = a + sh * (1 - a);
      const k = a2 > 0 ? a / a2 : 0;
      rgba[i] = (rgba[i] ?? 0) * k;
      rgba[i + 1] = (rgba[i + 1] ?? 0) * k;
      rgba[i + 2] = (rgba[i + 2] ?? 0) * k;
      rgba[i + 3] = a2 * 255;
    }
  }
}

/** The Mac grid's body for an icon of `px`: 824 of 1024, with an even margin so it stands on whole pixels. */
export function macBody(px: number): { body: number; margin: number } {
  const margin = Math.round((px * (1 - MAC_GRID.BODY)) / 2);
  return { body: px - 2 * margin, margin };
}

/** The glyph as SVG in its ink (§13's own drawing), its strokes 2.2 of its 24 units where the kit draws 2. */
export function glyphDrawing(name: GlyphName, ink: string, size: number): string {
  return glyphSvg(name, { size, ink }).replace(
    / stroke-width="2"/g,
    ` stroke-width="${GLYPH_DRAWING.STROKE}"`,
  );
}

const isGlyph = (name: string | undefined): name is GlyphName =>
  name !== undefined && (GLYPH_NAMES as readonly string[]).includes(name);

export function createDealtIconDrawer(doc: Document = document): DealtIconDrawer {
  let engine: Promise<MarkEngine> | null = null;
  let gl: SketchGl | null = null;
  const lab = (): Promise<MarkEngine> => {
    engine ??= createEngine({ source: MARK_WGSL });
    return engine;
  };

  /** One picture, drawn at `px` exactly, in its squircle, with no glyph. */
  async function raw(face: DealtIconFace, px: number): Promise<Uint8ClampedArray> {
    if (sourceOf(face.pattern) === "lab") {
      const P = labValues(face.pattern, face.palette);
      return (await lab()).pixels(P, animate(P, LAB_STILL_SECONDS), px);
    }
    gl ??= sketchGl(doc);
    drawSketch(gl, face.pattern, face, px);
    const ctx = canvas2d(doc, px);
    ctx.drawImage(gl.canvas, 0, 0);
    return ctx.getImageData(0, 0, px, px).data;
  }

  /** `rgba` (n × n) shrunk to `to` × `to`, once, by the canvas's own high-quality filter. */
  function shrink(rgba: Uint8ClampedArray, n: number, to: number): Uint8ClampedArray {
    if (n === to) return rgba;
    const from = canvas2d(doc, n);
    from.putImageData(new ImageData(new Uint8ClampedArray(rgba), n, n), 0, 0);
    const out = canvas2d(doc, to);
    out.imageSmoothingEnabled = true;
    out.imageSmoothingQuality = "high";
    out.drawImage(from.canvas, 0, 0, to, to);
    return out.getImageData(0, 0, to, to).data;
  }

  async function svgImage(svg: string): Promise<HTMLImageElement> {
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await img.decode();
    return img;
  }

  /** The face's glyph on its pool, over `rgba` (n × n); the picture alone when the face names none this kit holds. */
  async function withGlyph(
    face: DealtIconFace,
    rgba: Uint8ClampedArray,
    n: number,
  ): Promise<Uint8ClampedArray> {
    if (!isGlyph(face.glyph)) return rgba;
    const pool = poolOf(face.pattern, face.palette);
    const under = pooled(rgba, n, pool.veil, pool.light);
    const ctx = canvas2d(doc, n);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(under), n, n), 0, 0);
    const side = GLYPH_DRAWING.SIDE * n;
    const at = GLYPH_DRAWING.INSET * n;
    const glyph = await svgImage(glyphDrawing(face.glyph, pool.ink, Math.max(1, Math.round(side))));
    // each shadow alone first (the glyph drawn far off the canvas, its shadow thrown back onto it), then the ink
    const scale = n / GLYPH_DRAWING.SHOWN;
    const away = 4 * n;
    for (const shadow of pool.light ? DARK_GLYPH_SHADOWS : WHITE_GLYPH_SHADOWS) {
      ctx.shadowColor = shadow.colour;
      ctx.shadowBlur = shadow.blur * scale;
      ctx.shadowOffsetX = away;
      ctx.shadowOffsetY = shadow.dy * scale;
      ctx.drawImage(glyph, at - away, at, side, side);
    }
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.drawImage(glyph, at, at, side, side);
    return ctx.getImageData(0, 0, n, n).data;
  }

  async function picture(face: DealtIconFace, px: number): Promise<Uint8ClampedArray> {
    const drawn = await raw(face, px * SUPERSAMPLE);
    return withGlyph(face, shrink(drawn, px * SUPERSAMPLE, px), px);
  }

  async function macIcon(face: DealtIconFace, px: number): Promise<Uint8ClampedArray> {
    const { body, margin } = macBody(px);
    const pic = await picture(face, body);
    const ctx = canvas2d(doc, px);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(pic), body, body), margin, margin);
    const out = ctx.getImageData(0, 0, px, px).data;
    macShadow(out, px);
    return out;
  }

  function png(rgba: Uint8ClampedArray, px: number): string {
    const ctx = canvas2d(doc, px);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), px, px), 0, 0);
    const url = ctx.canvas.toDataURL("image/png");
    const comma = url.indexOf(",");
    if (!url.startsWith("data:image/png;base64,") || comma < 0)
      throw new Error("the canvas gave no PNG");
    return url.slice(comma + 1);
  }

  return {
    raw,
    picture,
    macIcon,
    async set(face, set) {
      const sizes = set === "served" ? DEALT_ICON.SIZES : DEALT_ICON.MAC_SIZES;
      const files: DealtIconFile[] = [];
      for (const px of sizes) {
        const rgba = set === "served" ? await picture(face, px) : await macIcon(face, px);
        files.push({ px, png: png(rgba, px) });
      }
      return files;
    },
  };
}
