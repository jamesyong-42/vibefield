// @vitest-environment node
/**
 * Item 550 (2026-11-18) — THE AT-WORK SHADER (DESIGN.md §5 "The at-work mark's shadows and its light", §8 "At work
 * on the mat"). Its WGSL (`at-work-wgsl.ts`, drawn by the host pass in the desk's own frame since GP-6e, 2026-12-04;
 * the overlay's GLSL it was ported from retired with the overlay) spells no ink: every colour reaches it as a uniform
 * read from a root token, an ink in the rows or a printed star's palette. The only colour numbers it writes are light,
 * not ink, its own numbers as the press keeps its lamp (DESIGN.md §5): 0 and 1, and the printed star's warm night eye,
 * `EYE_NIGHT`, allowed by its name alone and held to its one value. The rows the layer packs and the rows the shader
 * reads are one table, parsed back out of the WGSL here, with its numbers spelled from the one source. Its floats are
 * never bare integers. It takes the mat's own light through its own camera. Its colour fields read from tokens.css as
 * the root holds it, by day and by night. The hand's silhouette covers the marks its rows say lie under it. Red first:
 * each row says what the shader must hold.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compose } from "@vibecook/ice/desk/engine";
import { describe, expect, it } from "vitest";
import { AT_WORK } from "../src/field/desk/at-work/at-work-model";
import {
  AT_WORK_NO_HAND,
  AT_WORK_ROWS,
  AT_WORK_SHADER,
  AT_WORK_SHADER_TOKENS,
  atWorkHandUniforms,
  atWorkShaderColours,
  shaderFloat,
} from "../src/field/desk/at-work/at-work-shader";
import { AT_WORK_WGSL, AtWorkUniforms, atWorkShader } from "../src/field/desk/at-work/at-work-wgsl";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A shader's source with its comments taken out, so a number in a comment is never read as code. */
const codeOf = (source: string): string =>
  source.replace(/\/\/[^\n]*/gu, "").replace(/\/\*[\s\S]*?\*\//gu, "");

/** Every `vec3f(…)`/`vec4f(…)` call's arguments, split at their own top-level commas. */
function vectorCalls(
  source: string,
): { readonly call: string; readonly args: readonly string[] }[] {
  const code = codeOf(source);
  const out: { call: string; args: string[] }[] = [];
  const opener = /\b(?:vec3|vec4)f?\s*\(/gu;
  for (let found = opener.exec(code); found !== null; found = opener.exec(code)) {
    let depth = 1;
    let at = found.index + found[0].length;
    let from = at;
    const args: string[] = [];
    while (depth > 0 && at < code.length) {
      const c = code[at];
      if (c === "(") depth += 1;
      if (c === ")") depth -= 1;
      if ((c === "," && depth === 1) || depth === 0) {
        args.push(code.slice(from, at).trim());
        from = at + 1;
      }
      at += 1;
    }
    out.push({ call: code.slice(found.index, at), args });
  }
  return out;
}

const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/u;

function near(actual: readonly number[], expected: readonly number[]): void {
  expect(actual).toHaveLength(expected.length);
  for (const [i, value] of expected.entries()) expect(actual[i]).toBeCloseTo(value, 9);
}

/** The one light the shader spells past 0 and 1, by its name: the printed star's eyes by night (DESIGN.md §5, light as
 * the press keeps its lamp; tokens.css keeps no token for it). Only its own declaration is passed over. */
const EYE_NIGHT_DECLARED = /const EYE_NIGHT = (vec3f\([^)]*\));/u;
const EYE_NIGHT_LIGHT = "vec3f(1.0, 0.99, 0.965)";

/** Every vec3/vec4 call that spells a number but 0 or 1, the night eye's own declaration passed over. */
function colourCallsOf(source: string): string[] {
  const offenders: string[] = [];
  for (const { call, args } of vectorCalls(source.replace(EYE_NIGHT_DECLARED, ""))) {
    if (args.some((arg) => NUMBER.test(arg) && Number(arg) !== 0 && Number(arg) !== 1))
      offenders.push(call);
  }
  return offenders;
}

/** A shader float literal: a fraction or an exponent, never a bare integer. */
const FLOAT = /^-?(?:\d+\.\d*|\.\d+|\d+(?:\.\d*)?[eE][-+]?\d+)$/u;

/** tokens.css as the root holds it: one theme's block, a `var()` followed to its own value. */
const TOKENS = readFileSync(join(PACKAGE_ROOT, "../design-kit/src/tokens.css"), "utf8");
function block(theme: ":root" | ".dark"): string {
  const start = TOKENS.indexOf(`\n${theme} {`);
  return start < 0 ? "" : TOKENS.slice(start, TOKENS.indexOf("\n}", start));
}
function tokenOf(name: string, theme: ":root" | ".dark"): string {
  const pick = (from: ":root" | ".dark"): string | undefined =>
    new RegExp(`\\s${name}:\\s*([^;]+);`).exec(block(from))?.[1]?.trim();
  const value = (theme === ".dark" ? pick(".dark") : undefined) ?? pick(":root") ?? "";
  const alias = /^var\((--[\w-]+)\)$/u.exec(value)?.[1];
  return alias === undefined ? value : tokenOf(alias, theme);
}

/** The shader's named constants of a type: `const N: i32 = 1;` / `const N: f32 = 1.0;`. */
const constsOf = (type: "i32" | "f32"): Map<string, string> =>
  new Map(
    [...AT_WORK_WGSL.matchAll(new RegExp(`^const (\\w+): ${type} = ([^;]+);$`, "gmu"))].map(
      (m) => [m[1] ?? "", m[2] ?? ""] as const,
    ),
  );

describe("the shader spells no ink — its light is 0 and 1 and the one named eye, ink is a uniform (DESIGN.md §5)", () => {
  it("holds its numbers to 0 and 1, the named eye aside", () => {
    expect(colourCallsOf(AT_WORK_WGSL)).toEqual([]);
  });

  it("finds the calls it holds — the reader is not blind — and catches a colour planted in its spelling", () => {
    const calls = vectorCalls(AT_WORK_WGSL);
    expect(calls.length).toBeGreaterThan(10);
    expect(calls.some(({ call }) => call === "vec3f(1.0)")).toBe(true);
    const planted = vectorCalls(`let a = mix(b, ${EYE_NIGHT_LIGHT}, 0.5);`);
    expect(planted.flatMap(({ args }) => args.filter((arg) => NUMBER.test(arg)))).toEqual([
      "1.0",
      "0.99",
      "0.965",
    ]);
  });

  it("passes over the night eye by its name alone: its value under another name, or spelled inline, is caught", () => {
    expect(colourCallsOf(`const EYE_NIGHT = ${EYE_NIGHT_LIGHT};`)).toEqual([]);
    expect(colourCallsOf(`const EYE_DAY = ${EYE_NIGHT_LIGHT};`)).toEqual([EYE_NIGHT_LIGHT]);
    expect(colourCallsOf(`let a = mix(paper, ${EYE_NIGHT_LIGHT}, lit);`)).toEqual([
      EYE_NIGHT_LIGHT,
    ]);
    // a second declaration is no allowance: only the first is passed over
    const twice = `const EYE_NIGHT = ${EYE_NIGHT_LIGHT};\nconst EYE_NIGHT = vec3f(0.5);`;
    expect(colourCallsOf(twice)).toEqual(["vec3f(0.5)"]);
  });

  it("writes no hex and no colour function", () => {
    expect(codeOf(AT_WORK_WGSL)).not.toMatch(/#[\da-f]{3,8}\b|\b0x[\da-f]+\b/iu);
    expect(codeOf(AT_WORK_WGSL)).not.toMatch(/\b(?:rgba?|hsla?|oklch|lab|lch)\(/iu);
  });

  it("names the printed star's night eye, its one warm light, in one place", () => {
    expect(EYE_NIGHT_DECLARED.exec(AT_WORK_WGSL)?.[1]).toBe(EYE_NIGHT_LIGHT);
    // declared once and read once
    expect(codeOf(AT_WORK_WGSL).match(/\bEYE_NIGHT\b/gu)).toHaveLength(2);
  });

  it("says its light's wide spread as a spill, never a halo", () => {
    expect(AT_WORK_WGSL).not.toMatch(/\bhalo\b/iu);
  });
});

describe("the rows: one table, the layer's and the shader's", () => {
  it("reads every row's texel where the layer writes it", () => {
    const R = AT_WORK_ROWS;
    const ints = Object.fromEntries([...constsOf("i32")].map(([k, v]) => [k, Number(v)]));
    expect(ints).toEqual({
      ROW_TEXELS: R.texels,
      O_FRAME: R.object.frame,
      O_TURN: R.object.turn,
      O_STROKES: R.object.strokes,
      S_MOTION: R.stroke.motion,
      S_INK: R.stroke.ink,
      S_DEEP: R.stroke.deep,
      S_LEAN_A: R.stroke.leanA,
      S_LEAN_B: R.stroke.leanB,
      S_HAND: R.stroke.hand,
      S_WIDTH: R.stroke.width,
      E_PLACE: R.seat.place,
      E_INK: R.seat.ink,
      E_LEAN_A: R.seat.leanA,
      E_LEAN_B: R.seat.leanB,
      E_HAND: R.seat.hand,
      E_RING: R.seat.ring,
      E_CREW: R.seat.crew,
      E_CREW_INK: R.seat.crewInk,
      E_CREW_A: R.seat.crewLeanA,
      E_CREW_B: R.seat.crewLeanB,
      PIECES: R.pieces,
      MOST: R.strokes,
    });
    // each texel is read by the name it is written under
    for (const name of Object.keys(ints).filter((n) => /^[OSE]_/u.test(n)))
      expect(codeOf(AT_WORK_WGSL), name).toContain(`, ${name})`);
  });

  it("reads the forms, the reaches and the band as floats of the same numbers", () => {
    const floats = constsOf("f32");
    expect(Number(floats.get("FORM_STARLIGHT"))).toBe(AT_WORK_ROWS.form.starlight);
    expect(Number(floats.get("FORM_LINE"))).toBe(AT_WORK_ROWS.form.line);
    expect(Number(floats.get("SEAT_COUNT"))).toBe(AT_WORK_ROWS.seatForm.count);
    expect(Number(floats.get("SEAT_STAR"))).toBe(AT_WORK_ROWS.seatForm.star);
    expect(Number(floats.get("QUAD_REACH"))).toBe(AT_WORK_SHADER.quadReach);
    expect(Number(floats.get("SEAT_REACH"))).toBe(AT_WORK_SHADER.seatReach);
    expect(Number(floats.get("PENCIL_BAND"))).toBe(AT_WORK_SHADER.pencilBand);
    expect(Number(floats.get("IRID"))).toBe(AT_WORK_SHADER.irid);
    expect(Number(floats.get("SEAT_FIRST"))).toBe(AT_WORK.seat.first);
    expect(Number(floats.get("SEAT_APART"))).toBe(AT_WORK.seat.apart);
    // at most the model's three strokes an object
    expect(AT_WORK_ROWS.strokes).toBe(AT_WORK.stroke.most);
  });
});

describe("the shader in the desk's frame (GP-6c V1; GP-6e)", () => {
  it("takes the mat's own light through its own camera: lit_gobo at the fragment's world point, never u's camera", () => {
    const code = codeOf(AT_WORK_WGSL);
    expect(code.match(/\blit_gobo\(/gu)).toHaveLength(1);
    expect(code).toMatch(/aw\.camera\.xy \+ in\.screen \/ max\(aw\.camera\.z/u);
    // the root view block is read for the light alone: no camera, zoom or dpr of its own
    expect(code).not.toMatch(/\bu\.(?:cam|view|box)\b|mat_zoom\(|mat_dpr\(/u);
    // no constant stands in for the mat's light: the night alone is read off `light`
    expect(code).not.toMatch(/aw\.light\.[yzw]/u);
  });

  it("keeps its uniforms in one block, the camera beside them", () => {
    expect(AtWorkUniforms.fields.map(([name]) => name)).toEqual([
      "view",
      "camera",
      "light",
      "moonlight",
      "moon",
      "rod",
      "eigen",
      "print",
      "castDay",
      "castNight",
      "paper",
      "cut",
      "pencilBox",
      "pencilTurn",
      "handBox",
      "handTurn",
      "atlasGrid",
      "objects",
      "seats",
      "firstSeat",
    ]);
  });

  it("composes the kit's view and light before its own block and text, the kit's hash12 declared once", () => {
    const { code } = compose(atWorkShader());
    expect(code).toMatch(/struct MatUniforms \{/u);
    expect(code).toMatch(/struct AtWorkUniforms \{/u);
    expect(code).toMatch(/fn lit_gobo\(/u);
    expect(code.match(/\bfn hash12\(/gu)).toHaveLength(1);
    expect(code.indexOf("fn lit_gobo(")).toBeLessThan(code.indexOf("fn marker("));
    // and declares neither of the kit's own: composed with it, a second declaration would not compile
    const own = new Set([...codeOf(AT_WORK_WGSL).matchAll(/^fn (\w+)\(/gmu)].map((m) => m[1]));
    expect(own.has("hash12")).toBe(false);
    expect(own.has("value_noise")).toBe(false);
  });
});

describe("its floats are never bare integers", () => {
  it("spells a whole number with its point, and any other as it is", () => {
    expect(shaderFloat(0)).toBe("0.0");
    expect(shaderFloat(1)).toBe("1.0");
    expect(shaderFloat(-3)).toBe("-3.0");
    expect(shaderFloat(0.6)).toBe("0.6");
    expect(shaderFloat(-0.2891)).toBe("-0.2891");
    for (const n of [0, 1, 2, -3, 48, 0.5, 1e-7, 1e21, -0.10471975511965977])
      expect(shaderFloat(n)).toMatch(FLOAT);
  });

  it("refuses a number no shader float spells", () => {
    expect(() => shaderFloat(Number.NaN)).toThrow();
    expect(() => shaderFloat(Number.POSITIVE_INFINITY)).toThrow();
  });

  it("gives every float constant a fraction or an exponent", () => {
    const values = [...constsOf("f32").values()].filter((v) => NUMBER.test(v));
    expect(values.length).toBeGreaterThan(0);
    for (const value of values) expect(value).toMatch(FLOAT);
  });
});

describe("its colours, read from the root", () => {
  it.each([":root", ".dark"] as const)("reads each colour field from tokens.css %s", (theme) => {
    const colours = atWorkShaderColours((name) => tokenOf(name, theme));
    expect(colours).not.toBeNull();
    // the cut keeps its own alpha; the rest are opaque
    expect(colours?.cut.alpha).toBeGreaterThan(0);
    expect(colours?.cut.alpha).toBeLessThan(1);
  });

  it("gives the pass nothing to draw with when a token is missing or not a colour", () => {
    for (const missing of Object.values(AT_WORK_SHADER_TOKENS)) {
      const read = (name: string): string => (name === missing ? "" : tokenOf(name, ":root"));
      expect(atWorkShaderColours(read), missing).toBeNull();
    }
    const translucent = (name: string): string =>
      name === AT_WORK_SHADER_TOKENS.print ? "rgb(22 23 27 / 50%)" : tokenOf(name, ":root");
    expect(atWorkShaderColours(translucent)).toBeNull();
  });
});

describe("the hand's cover", () => {
  it("covers the marks behind the object in hand by its silhouette, and only those its rows say lie under it (2026-11-24)", () => {
    // the hand's silhouette, as the pencil's box: centre and half extents, then its turn and its corner; none: z ≤ 0
    expect(atWorkHandUniforms(null)).toBe(AT_WORK_NO_HAND);
    expect(AT_WORK_NO_HAND.box[2]).toBeLessThanOrEqual(0);
    const hand = atWorkHandUniforms({ cx: 600, cy: 400, hx: 200, hy: 120, angle: 0.3, r: 16 });
    expect(hand.box).toEqual([600, 400, 200, 120]);
    near(hand.turn, [Math.cos(0.3), Math.sin(0.3), 16, 0]);
    // the object's row says it lies under the hand (its strokes texel's w), and the fragment stage reads it for a band
    // piece and for a seat (through the seat's object row), masking the whole fragment out of the silhouette
    const code = codeOf(AT_WORK_WGSL);
    expect(code).toMatch(/fn handMask\(/u);
    expect(code).toMatch(/row\(\w+, O_STROKES\)\.w < 0\.5/u);
    expect(code).toMatch(/\* handMask\(/u);
  });
});
