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
