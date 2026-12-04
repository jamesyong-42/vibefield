// @vitest-environment node

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// GP-5a (2026-12-03) — the spark face's WGSL is the engine's shader, held without a GPU. Its pixels are held by the
// host-bound `packages/design-kit/scripts/spark-gpu-stills-check.mjs` (against the engine's stills and the engine
// itself); here, against the vendored engine read at test time: the WGSL names every number `Engine.render` sets and
// carries every function of the engine's GLSL, a face's rows are what `Buddy.write` lays (32 vec4s, 128 float32s) and
// the WGSL reads them at that stride, the palettes are indexed at the engine's lengths, and neither file carries a
// TODO. The vendored engine and the goldens are untouched (spark-face.test.tsx and spark-face-goldens.test.ts).

const KIT = join(dirname(fileURLToPath(import.meta.url)), "../../design-kit");
const ENGINE = readFileSync(join(KIT, "src/spark-face/vendor/sparks.js"), "utf8");
const SHADER_TS = readFileSync(join(KIT, "src/spark-face/gpu/face-shader.ts"), "utf8");
const RENDERER_TS = readFileSync(join(KIT, "src/spark-face/gpu/face-renderer.ts"), "utf8");
const WGSL = SHADER_TS.slice(SHADER_TS.indexOf("/* wgsl */ `") + 12, SHADER_TS.lastIndexOf("`;"));
/** The WGSL without its comments: what runs. */
const WGSL_CODE = WGSL.replace(/\/\/.*$/gmu, "");

/** The engine's GLSL source as sparks.js writes it: `VS` or `FS`. */
function glsl(name: "VS" | "FS"): string {
  const from = ENGINE.indexOf(`const ${name} = \`#version 300 es`);
  const to = ENGINE.indexOf("}`;", from);
  expect(from, `sparks.js's ${name}`).toBeGreaterThan(0);
  return ENGINE.slice(from, to + 1);
}

interface Engine {
  readonly PALETTES: readonly { readonly c: readonly string[]; readonly deep: readonly string[] }[];
  readonly Buddy: new (options: object) => { write(data: Float32Array, offset: number): void };
}

/** The engine in a realm of its own, as spark-rows-golden.mjs loads it (an IIFE that sets window.Sparklings). */
function engine(): Engine {
  const context = vm.createContext({ window: {} as { Sparklings?: Engine } });
  vm.runInContext(ENGINE, context);
  const loaded = (context.window as { Sparklings?: Engine }).Sparklings;
  if (!loaded) throw new Error("sparks.js set no window.Sparklings");
  return loaded;
}

const hasWord = (text: string, word: string): boolean =>
  new RegExp(`\\b${word}\\b`, "u").test(text);

describe("GP-5a — the spark face's WGSL is the engine's shader", () => {
  it("names every number Engine.render sets: the rows and palettes as buffers, the rest from the target's slot", () => {
    const set = [...ENGINE.matchAll(/gl\.uniform\w+\(P\.u\.(\w+)/gu)].map(([, name]) => name ?? "");
    const declared = [...`${glsl("VS")}\n${glsl("FS")}`.matchAll(/uniform \w+ ([^;]+);/gu)].flatMap(
      ([, names]) => (names ?? "").split(",").map((name) => name.trim().replace(/\[.*$/u, "")),
    );
    expect(new Set(set)).toEqual(new Set(declared));
    expect(set).toEqual(["uData", "uView", "uTime", "uDpr", "uShadow", "uCut", "uPal", "uDeep"]);
    for (const name of set) expect(hasWord(WGSL, name), name).toBe(true);
    for (const name of ["uData", "uPal", "uDeep"])
      expect(WGSL, name).toContain(`var<storage, read> ${name}: array<vec4f>;`);
    for (const name of ["uView", "uTime", "uDpr", "uShadow", "uCut"])
      expect(WGSL, name).toMatch(new RegExp(`\\b${name} = slot\\.[abc]\\.[xyzw]+;`, "u"));
  });

  it("carries every function of the engine's GLSL, and its two entries", () => {
    const functions = [...glsl("FS").matchAll(/^(?:float|vec[234]|int|bool|void)\s+(\w+)\s*\(/gmu)]
      .map(([, name]) => name ?? "")
      .filter((name) => name !== "main");
    expect(functions.length).toBeGreaterThan(30);
    for (const name of functions) expect(WGSL, name).toContain(`fn ${name}(`);
    expect(WGSL).toContain("@vertex fn vs(");
    expect(WGSL).toContain("@fragment fn fs(");
  });

  it("reads a face's rows as Buddy.write lays them: 32 vec4s, 128 float32s a face", () => {
    // a face written at the second slot of three: every float it writes falls inside that slot, and its last row is
    // written (row 31, the cut)
    const data = new Float32Array(3 * 128).fill(Number.NaN);
    new (engine().Buddy)({ seed: 4211 }).write(data, 128);
    const written = [...data.keys()].filter((index) => !Number.isNaN(data[index]));
    expect(Math.min(...written)).toBe(128);
    expect(Math.max(...written)).toBe(255);
    expect(ENGINE).toContain("list.forEach((b, i) => b.write(this.data, i * 128));");
    expect(ENGINE).toMatch(/texStorage2D\(gl\.TEXTURE_2D, 1, gl\.RGBA32F, 32, /u);
    expect(RENDERER_TS).toContain("export const SPARK_FACE_ROWS = 32;");
    expect(RENDERER_TS).toContain("export const SPARK_FACE_FLOATS = SPARK_FACE_ROWS * 4;");
    expect(WGSL).toContain("return uData[vId * 32u + u32(i)];");
    expect(WGSL).toContain("let d0 = uData[id * 32u]; let d1 = uData[id * 32u + 1u];");
  });

  it("indexes the palettes at the engine's lengths: 8 colours and 2 deeps a palette", () => {
    const { PALETTES } = engine();
    expect(PALETTES.length).toBeGreaterThan(0);
    for (const palette of PALETTES) {
      expect(palette.c).toHaveLength(8);
      expect(palette.deep).toHaveLength(2);
    }
    // the engine sizes its uniform arrays from PALETTES in its template source
    expect(ENGINE).toMatch(/uniform vec3 uPal\[\$\{PALETTES\.length \* 8\}\];/u);
    expect(ENGINE).toMatch(/uniform vec3 uDeep\[\$\{PALETTES\.length \* 2\}\];/u);
    expect(glsl("FS")).toContain("pb = int(d1.y + .5) * 8;");
    expect(glsl("FS")).toContain("int di = int(d1.y + .5) * 2;");
    expect(WGSL).toContain("pb = i32(d1.y + .5) * 8;");
    expect(WGSL).toContain("let di = i32(d1.y + .5) * 2;");
    expect(RENDERER_TS).toContain("palettes.flatMap((p) => p.c.flatMap(channels))");
    expect(RENDERER_TS).toContain("palettes.flatMap((p) => p.deep.flatMap(channels))");
  });

  it("carries no TODO in the shader or the renderer", () => {
    for (const [file, text] of [
      ["face-shader.ts", SHADER_TS],
      ["face-renderer.ts", RENDERER_TS],
    ] as const)
      expect(text, file).not.toMatch(/\b(?:TODO|FIXME|XXX)\b/u);
  });
});

/** Every `sin`, `cos` and `tan` call in `text`: its function, its argument (parentheses matched), and what stands
 * just before and after it. */
function trigCalls(text: string): { fn: string; arg: string; before: string; after: string }[] {
  return [...text.matchAll(/\b(sin|cos|tan)\(/gu)].map((match) => {
    const start = (match.index ?? 0) + match[0].length;
    let at = start;
    for (let depth = 1; depth > 0; at++) {
      if (text[at] === "(") depth++;
      else if (text[at] === ")") depth--;
    }
    return {
      fn: match[1] ?? "",
      arg: text.slice(start, at - 1),
      before: text.slice(Math.max(0, (match.index ?? 0) - 6), match.index),
      after: text.slice(at, at + 24),
    };
  });
}

// GP-5a2 (2026-12-03): every trigonometric call of the WGSL but the hash's, by its argument, and how far that argument
// reaches. "bounded" stays within a few tens of radians, where a GPU's sin and cos are accurate. "clock" grows with
// the page's clock (uTime is the stage's frame time in seconds since the page loaded): a device's error there grows
// with the argument, but no such output is amplified (each enters the face at a scale of 1 or less), so it shifts an
// animation's phase by about |x|·10⁻⁷ rad and never makes a different face. The hash alone multiplies its sine by
// 43758.5453 and keeps the fraction, which turns that error into a different value; it alone is reduced precisely.
// A new call is red here until it is placed in this table.
const TRIG_REACH: Readonly<Record<string, readonly ["bounded" | "clock", string]>> = {
  r: ["bounded", "sinPrecise's remainder: |r| ≤ π/4 and the reduction's error"],
  a: [
    "clock",
    "rot's angle (rotations and tilts ≤ 0.4, constants ≤ 3.93, the hourglass's flip ≤ π; props 7 and 17 turn by uTime·3 and uTime·(2…4) + i) and bodyD's point angle (|a| ≲ 8)",
  ],
  an: ["bounded", "sdStar's π/n, n ≥ 2: (0, π/2]"],
  en: ["bounded", "sdStar's π/m, m ≥ 2: (0, π/2]"],
  bn: ["bounded", "sdStar's angle within a sector: |bn| ≤ π/n"],
  ap: ["bounded", "sdArc's aperture, constants .55…2.05"],
  "t7.y + ph": [
    "clock",
    "the wiggle's phase (Buddy's wigPhase, ∫ wiggleFreq dt, ≤ 14 rad/s) + h11·2π",
  ],
  "1.5708 - a": ["bounded", "bodyD's point angle: |x| ≲ 10"],
  "uTime * 9.": ["clock", "the waving point's swing and the anger mark's pulse"],
  la: ["bounded", "the lid's angle: |la| ≤ 0.62"],
  "x * 60.": ["bounded", "the wavy mouth: x ∈ [−.075, .075], |x·60| ≤ 4.5"],
  ang: [
    "clock",
    "a sparkle's h11·2π ∈ [0, 2π); the dizzy stars' uTime·2.6 + i·2.094 and the bug's −uTime·.8 + seed·.7",
  ],
  "uTime * (2.2 + 1.6 * h11(fi + seed)) + fi * 2.3": ["clock", "a sparkle's twinkle"],
  "uTime * 2.3 + fi * 2.": ["clock", "the hearts' sway"],
  "uTime * 2.": ["clock", "the question mark's bob"],
  "uTime * 1.3": ["clock", "the question mark's tilt"],
  "age * 18.": ["clock", "the check's pop since it came, damped by exp(−6·age)"],
  "uTime * 4. - fi * 1.1": ["clock", "the thought dots' pulse"],
  "age * 17.": ["clock", "a badge prop's pop, damped by exp(−7·age)"],
  "age * 34.": ["clock", "the cross's shake, damped by exp(−2.5·age)"],
  head: ["clock", "the progress ring's head: uTime·2.4 + seed"],
  "uTime * 22. + fk * 2.1": ["clock", "the bug's legs"],
  "uTime * 3.": ["clock", "the dizzy stars' spin and the padlock's bob"],
  "ph * 8. + fi": ["bounded", "a note's sway: ph ∈ [0, 1), ≤ 9"],
  "uTime * 2. + fi": ["clock", "the confetti's drift"],
  "uTime * 4. + fi * 1.7": ["clock", "the confetti's flip"],
  "sp.y * 18. - uTime * 3. + fi * 2.": ["clock", "the coffee's steam"],
  "t30.z": ["bounded", "the nightcap's anchor angle, an atan2: |x| ≤ π"],
  "uTime * 1.3 + seed": ["clock", "the nightcap's sway"],
  "atan2(u.y - .01, u.x) * 9.": ["bounded", "the nightcap band's scallops: |x| ≤ 9π"],
  "q.y * 26. + uTime * 7. + side * 2.": ["clock", "the tears' wobble"],
  "q.y * 18. - uTime * 11.": ["clock", "the tears' width"],
  "uTime * 4.2": ["clock", "the pulse ring"],
};

/** sparks.js's h11 body (:207): `fract(sin(n * 91.345 + 47.853) * 43758.5453)`. */
function engineHash(): string {
  const found =
    /float h11\(float n\)\{ return (fract\(sin\(n \* 91\.345 \+ 47\.853\) \* 43758\.5453\)); \}/u.exec(
      glsl("FS"),
    );
  expect(found, "sparks.js's h11").not.toBeNull();
  return found?.[1] ?? "";
}

/** The shipped h11 line: the engine's with its sine reduced (GP-5a2) and its argument one fma (GP-5a3). */
const shippedHash = (): string =>
  `fn h11(n: f32) -> f32 { return ${engineHash()
    .replace("sin(", "sinPrecise(")
    .replace("n * 91.345 + 47.853", "fma(n, 91.345, 47.853)")}; }`;

describe("GP-5a2 — the hash's sine is reduced precisely, so every device draws the golden's face", () => {
  it("h11 is the engine's line with only its sin reduced by π/2 in three float32 parts through fma", () => {
    expect(WGSL).toContain(shippedHash());
    const constant = (name: string): number => {
      const found = new RegExp(`const ${name}: f32 = (-?[\\d.]+(?:e-?\\d+)?);`, "u").exec(WGSL);
      expect(found, name).not.toBeNull();
      return Number(found?.[1]);
    };
    const parts = ["PIO2_1", "PIO2_2", "PIO2_3"].map(constant);
    for (const part of parts) expect(Math.fround(part)).toBe(part);
    expect(
      Math.abs((parts[0] ?? 0) + (parts[1] ?? 0) + (parts[2] ?? 0) - Math.PI / 2),
    ).toBeLessThan(1e-15);
    expect(constant("TWO_OVER_PI")).toBe(Math.fround(2 / Math.PI));
    const body = /fn sinPrecise\(x: f32\) -> f32 \{([\s\S]*?)\n\}/u.exec(WGSL)?.[1] ?? "";
    expect(body).toContain("let k = round(x * TWO_OVER_PI);");
    expect(body).toContain("var r = fma(-k, PIO2_1, x);");
    expect(body).toContain("r = fma(-k, PIO2_2, r);");
    expect(body).toContain("r = fma(-k, PIO2_3, r);");
    expect(body).toContain("let q = i32(k) & 3;");
    // the hash is the reduction's only caller
    expect(WGSL_CODE.match(/\bsinPrecise\(/gu)).toHaveLength(2);
  });

  it("no other sine reaches past the GPU's accuracy and is amplified: each call is placed in its reach", () => {
    const calls = trigCalls(WGSL_CODE);
    expect(calls.length).toBeGreaterThan(50);
    expect(new Set(calls.map(({ arg }) => arg))).toEqual(new Set(Object.keys(TRIG_REACH)));
    for (const { fn, arg, before, after } of calls) {
      // no raw sine is the hash's: none kept as a fraction, none multiplied by a large constant
      expect(before, `${fn}(${arg})`).not.toMatch(/fract\($/u);
      const factor = /^\s*\*\s*(\d+(?:\.\d*)?)/u.exec(after);
      expect(Number(factor?.[1] ?? 0), `${fn}(${arg})`).toBeLessThan(100);
    }
  });
});

describe("GP-5a3 — the hash's argument is one fma, so every compiler rounds it once", () => {
  it("h11's argument n·91.345 + 47.853 is written as fma(n, 91.345, 47.853), and nowhere as a sum", () => {
    expect(engineHash()).toContain("sin(n * 91.345 + 47.853)");
    expect(WGSL_CODE).toContain("fract(sinPrecise(fma(n, 91.345, 47.853)) * 43758.5453)");
    expect(WGSL_CODE).not.toContain("n * 91.345 + 47.853");
  });
});

describe("GP-5a3 — the parity rig's variant is the engine's whole h11 line", () => {
  it("swaps the shipped h11 (found once) for sparks.js's own line, its sine and its argument's sum both", () => {
    const rig = readFileSync(join(KIT, "scripts/spark-gpu-stills-check.mjs"), "utf8");
    const line = (name: string): string => {
      const found = new RegExp(`const ${name} =\\s*"([^"]+)";`, "u").exec(rig);
      expect(found, name).not.toBeNull();
      return found?.[1] ?? "";
    };
    expect(line("SHIPPED_HASH")).toBe(shippedHash());
    expect(WGSL_CODE.split(line("SHIPPED_HASH"))).toHaveLength(2);
    // this host's WebGL2 engine rounds the argument twice: the variant is the engine's line, sum and sine
    expect(line("ENGINE_HASH")).toBe(`fn h11(n: f32) -> f32 { return ${engineHash()}; }`);
  });
});
