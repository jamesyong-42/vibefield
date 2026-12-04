#!/usr/bin/env node
// GP-5a and GP-5a2 (2026-12-03) — the spark face's WebGPU renderer held to the engine. The face's shader is ported to
// WGSL (`src/spark-face/gpu/face-shader.ts`) and drawn by `face-renderer.ts`. This check holds two things:
// (a) THE SHIPPED SHADER AGAINST THE STILLS GOLDEN. The rows golden's 58 still cases are drawn at the phone's @3x and
//     compared with the engine's own WebGL2 PNGs (`fixtures/spark-stills/`) as the phone's SparkStarStillTests
//     compares SparkStar.metal's: both premultiplied, sRGB, 8 bits a channel, within the bound ruled for that port
//     (IOS-12e, 2026-11-06). At least 99.5% of a still's pixels within 6/255 on every channel, a mean |Δ| of at most
//     1/255, every pixel past 32/255 counted. Since GP-5a2 the shader reduces the hash's sine precisely, so (a) no
//     longer rests on how this host's GPU rounds that sine: it depends on no fact of the host.
// (b) EVERYTHING ELSE IS THE ENGINE'S. The same shader with ONLY h11's line swapped back for the engine's own (its
//     sine, and its argument as the engine's sum: this host's WebGL2 engine rounds n·91.345 + 47.853 twice, where
//     the shipped one fma rounds it once, GP-5a3) is drawn beside this host's own WebGL2 engine, in the same window
//     and from the same rows: worst channel |Δ| at most 1/255. The variant is made here, at bundle time, by one exact
//     replacement that throws unless the shipped line is found once; it is never shipped and never exported. (b)
//     depends on this host's engine and nothing else.
// The stills are drawn a third way to catch a slot bug: every case as one face on a target of its own in ONE frame,
// through the shipped renderer's per-target slots, each byte-equal to the case drawn alone.
//
// Per case and reading the report gives the largest channel |Δ|, how many pixels differ by more than 1, 2 and 8, the
// mean, the share within 6, the count past 32 and the verdict. The readings are `golden` (a), `faithful` (b),
// `engine` (this host's engine against the PNGs: what this host's GPU does to the engine's own pixels) and `slot`.
// `--live` draws the rows golden's moving cases (live, the status change, reduced motion: rows at t = n / 60) for
// (b), with `shipped` (the shipped shader against the same engine) beside it as a reading.
//
// Host-bound and out of CI, like spark-stills-golden.mjs: Electron with a GPU, a hidden offscreen window of its own
// under a profile of the run's own (`spark-gpu-stills-render.cjs`). The renderer's TypeScript reaches the page as
// bundles made by the workspace's esbuild (electron-shell's).
//   node packages/design-kit/scripts/spark-gpu-stills-check.mjs --out <dir>          the stills: exit 0 when (a)
//                                                                                     holds for every case and every
//                                                                                     slot picture is its own
//   node packages/design-kit/scripts/spark-gpu-stills-check.mjs --out <dir> --live   the moving cases: exit 0 when
//                                                                                     (b) holds for every case
// Writes `<dir>/report.json` (or `live-report.json`) and the worst cases' three-up pictures: for the stills the five
// worst by (a) (the PNG, the shipped renderer's, |Δ| × 16), for `--live` the three worst by (b) (the engine's, the
// variant's, |Δ| × 16).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { encodePng } from "../../../scripts/capture-godview-diff.mjs";
import { ensureElectronBinary } from "../../../scripts/electron-binary.mjs";
import { freeFaceRoom } from "./spark-rows-golden.mjs";

const SCRIPTS = dirname(fileURLToPath(import.meta.url));
const KIT = join(SCRIPTS, "..");
const REPO = join(KIT, "../..");
const ENGINE = join(KIT, "src/spark-face/vendor/sparks.js");
const RENDERER_TS = join(KIT, "src/spark-face/gpu/face-renderer.ts");
const ROWS = join(KIT, "fixtures/spark-rows.golden.json");
const MANIFEST = join(KIT, "fixtures/spark-stills.manifest.json");
const ELECTRON_MAIN = join(SCRIPTS, "spark-gpu-stills-render.cjs");

/** The phone's port's bound (SparkStarStillTests): the share within 6/255 and the mean |Δ|, of 255. */
export const SPARK_GPU_BOUND = Object.freeze({ within: 6, share: 0.995, mean: 1, named: 32 });
/** The engine's own cut (`Engine.cut`, sparks.js :1156): a face names its own in row 31. */
const ENGINE_CUT = [1, 1, 1];
const WORST_PICTURES = { stills: 5, live: 3 };
/** (b)'s bound: the variant against this host's engine, the largest channel |Δ| of 255. */
const FAITHFUL_MAX = 1;
/** The shipped h11 line (GP-5a2's reduced sine, GP-5a3's one fma), and the engine's own (sparks.js :207 in WGSL):
 * (b)'s variant swaps the first for the second. */
const SHIPPED_HASH =
  "fn h11(n: f32) -> f32 { return fract(sinPrecise(fma(n, 91.345, 47.853)) * 43758.5453); }";
const ENGINE_HASH =
  "fn h11(n: f32) -> f32 { return fract(sin(n * 91.345 + 47.853) * 43758.5453); }";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** An 8-bit RGBA, non-interlaced PNG's straight pixels (what toDataURL writes); throws on any other kind. */
export function decodePng(png) {
  if (png.readUInt32BE(12) !== 0x49484452) throw new Error("no IHDR first");
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const [depth, kind, , , interlace] = png.subarray(24, 29);
  if (depth !== 8 || kind !== 6 || interlace !== 0)
    throw new Error(
      `a PNG of depth ${depth}, colour type ${kind}, interlace ${interlace}: not 8-bit RGBA`,
    );
  const data = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    if (type === "IDAT") data.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * 4;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? out[y * stride + x - 4] : 0;
      const up = y > 0 ? out[(y - 1) * stride + x] : 0;
      const corner = x >= 4 && y > 0 ? out[(y - 1) * stride + x - 4] : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const [pa, pb, pc] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        guess = pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
      } else if (filter !== 0) throw new Error(`row ${y}: filter ${filter}`);
      out[y * stride + x] = (line[x] + guess) & 0xff;
    }
  }
  return { width, height, rgba: out };
}

/** Straight RGBA premultiplied to 8 bits a channel, rounded, as CoreGraphics draws a PNG into a premultiplied
 * bitmap for the phone's comparison. */
export function premultiply(rgba) {
  const out = Buffer.alloc(rgba.length);
  for (let at = 0; at < rgba.length; at += 4) {
    const alpha = rgba[at + 3];
    for (let channel = 0; channel < 3; channel++)
      out[at + channel] = Math.round((rgba[at + channel] * alpha) / 255);
    out[at + 3] = alpha;
  }
  return out;
}

/** Two premultiplied pictures' channel differences, as the phone's `measure` reads them, with the 1, 2 and 8 counts,
 * and the difference picture (each pixel's largest |Δ| × 16). */
export function measure(got, want) {
  const pixels = want.length / 4;
  let max = 0;
  let total = 0;
  let within = 0;
  const over = { 1: 0, 2: 0, 8: 0, [SPARK_GPU_BOUND.named]: 0 };
  const diff = Buffer.alloc(want.length);
  for (let pixel = 0; pixel < pixels; pixel++) {
    let most = 0;
    for (let channel = 0; channel < 4; channel++) {
      const delta = Math.abs(got[pixel * 4 + channel] - want[pixel * 4 + channel]);
      total += delta;
      most = Math.max(most, delta);
    }
    max = Math.max(max, most);
    if (most <= SPARK_GPU_BOUND.within) within += 1;
    for (const step of Object.keys(over)) if (most > Number(step)) over[step] += 1;
    const shade = Math.min(255, most * 16);
    diff.fill(shade, pixel * 4, pixel * 4 + 3);
    diff[pixel * 4 + 3] = 255;
  }
  const mean = total / want.length;
  const share = within / Math.max(1, pixels);
  return {
    numbers: {
      pixels,
      max,
      over1: over[1],
      over2: over[2],
      over8: over[8],
      mean: Number(mean.toFixed(4)),
      within6: Number(share.toFixed(5)),
      past32: over[SPARK_GPU_BOUND.named],
      inBound: share >= SPARK_GPU_BOUND.share && mean <= SPARK_GPU_BOUND.mean,
    },
    diff,
  };
}

/** A premultiplied picture over a mid grey, opaque, for a person to read. */
function overGrey(premultiplied) {
  const out = Buffer.alloc(premultiplied.length);
  for (let at = 0; at < premultiplied.length; at += 4) {
    const rest = 255 - premultiplied[at + 3];
    for (let channel = 0; channel < 3; channel++)
      out[at + channel] = Math.round(premultiplied[at + channel] + (128 * rest) / 255);
    out[at + 3] = 255;
  }
  return out;
}

/** Three pictures of one size side by side, a 4 px gutter between. */
function threeUp(width, height, pictures) {
  const gutter = 4;
  const wide = width * 3 + gutter * 2;
  const out = Buffer.alloc(wide * height * 4);
  pictures.forEach((picture, index) => {
    for (let y = 0; y < height; y++)
      picture.copy(
        out,
        (y * wide + index * (width + gutter)) * 4,
        y * width * 4,
        (y + 1) * width * 4,
      );
  });
  return encodePng(out, wide, height);
}

/** The renderer and its shader as one script for the page: the workspace's own esbuild (electron-shell's). With
 * `engineHash`, (b)'s variant: face-shader.ts as loaded with its h11 line swapped for the engine's, once, or the
 * bundle throws. */
export async function bundleRenderer({ engineHash }) {
  const esbuild = createRequire(join(REPO, "packages/electron-shell/package.json"))("esbuild");
  const swapHash = {
    name: "engine-hash",
    setup(build) {
      // esbuild reads the filter as a Go regular expression: no JavaScript flags
      build.onLoad({ filter: /face-shader\.ts$/ }, (args) => {
        const text = readFileSync(args.path, "utf8");
        const found = text.split(SHIPPED_HASH).length - 1;
        if (found !== 1)
          throw new Error(
            `face-shader.ts holds the shipped h11 line ${found} times, not once: (b)'s variant cannot be made`,
          );
        return { contents: text.replace(SHIPPED_HASH, ENGINE_HASH), loader: "ts" };
      });
    },
  };
  const built = await esbuild.build({
    entryPoints: [RENDERER_TS],
    bundle: true,
    format: "iife",
    globalName: engineHash ? "SparkFaceGpuEngineHash" : "SparkFaceGpu",
    platform: "browser",
    target: "es2022",
    write: false,
    plugins: engineHash ? [swapHash] : [],
  });
  return built.outputFiles[0].text;
}

/** The cases to draw: the stills (each with its PNG) or the moving rows, as `{ id, box, time, rows }`. */
function casesOf(live) {
  const golden = JSON.parse(readFileSync(ROWS, "utf8"));
  const engineSha = sha256(readFileSync(ENGINE));
  if (golden.engine.sha256 !== engineSha)
    throw new Error("the rows golden is not the vendored engine's: it is regenerated first");
  if (live) {
    const moving = [
      ...golden.live.flatMap(({ seed, status, size, samples }) =>
        samples.map(({ t, rows }) => ({
          id: `live-${status}-${seed}-t${t}`,
          box: size,
          time: t,
          rows,
        })),
      ),
      ...golden.change.samples.map(({ t, rows }) => ({
        id: `change-${golden.change.from}-${golden.change.to}-${golden.change.seed}-t${t}`,
        box: golden.change.size,
        time: t,
        rows,
      })),
      ...golden.reduced.map(({ seed, status, size, t, rows }) => ({
        id: `reduced-${status}-${seed}-t${t}`,
        box: size,
        time: t,
        rows,
      })),
    ];
    return { cases: moving, pngs: null };
  }
  const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
  if (manifest.engine.sha256 !== engineSha || manifest.rows.sha256 !== sha256(readFileSync(ROWS)))
    throw new Error(
      "the stills' manifest is not of this engine and rows golden: they are redrawn first",
    );
  const rows = new Map(golden.stills.map((still) => [still.id, still.rows]));
  const room = freeFaceRoom();
  const cases = manifest.cases.map(({ id, size, framed }) => {
    const kept = rows.get(id);
    if (!kept) throw new Error(`the rows golden holds no rows for ${id}`);
    return { id, box: framed ? size : size * room, time: 0, rows: kept };
  });
  const pngs = new Map(manifest.cases.map((entry) => [entry.id, entry]));
  return { cases, pngs, scale: manifest.scale };
}

async function check({ out, live }) {
  const { cases, pngs, scale = 3 } = casesOf(live);
  const electron = ensureElectronBinary(REPO);
  if (electron === null)
    throw new Error("no Electron resolves from apps/desktop: install the workspace first");
  const work = mkdtempSync(join(tmpdir(), "spark-gpu-stills-"));
  const bundles = {
    shipped: join(work, "face-renderer.js"),
    engineHash: join(work, "face-renderer-engine-hash.js"),
  };
  writeFileSync(bundles.shipped, await bundleRenderer({ engineHash: false }));
  writeFileSync(bundles.engineHash, await bundleRenderer({ engineHash: true }));
  writeFileSync(
    join(work, "job.json"),
    JSON.stringify({
      engine: ENGINE,
      bundles,
      scale,
      cut: ENGINE_CUT,
      slots: !live,
      watchdogMs: 8 * 60_000,
      cases,
    }),
  );
  // Electron as itself: run as Node, it would have no window to draw in
  const env = { ...process.env, SPARK_GPU_WORK: work };
  delete env.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electron.binary, [ELECTRON_MAIN], {
    env,
    stdio: "inherit",
    timeout: 10 * 60_000,
  });
  if (run.status !== 0)
    throw new Error(`the renderer exited ${run.status ?? run.signal}; its work is kept at ${work}`);
  const drawn = JSON.parse(readFileSync(join(work, "drawn.json"), "utf8"));

  mkdirSync(out, { recursive: true });
  const rows = [];
  const pictures = new Map();
  const faithfulOf = (picture, reference) => {
    const { numbers, diff } = measure(picture, reference);
    return { numbers: { ...numbers, inBound: numbers.max <= FAITHFUL_MAX }, diff };
  };
  drawn.cases.forEach((picture, index) => {
    const face = cases[index];
    if (picture.id !== face.id)
      throw new Error(`case ${index} came back as ${picture.id}, not ${face.id}`);
    const shipped = Buffer.from(picture.shipped, "base64");
    const variant = Buffer.from(picture.variant, "base64");
    const engine = Buffer.from(picture.engine.bytes, "base64");
    const { width, height } = picture;
    if (picture.engine.width !== width || picture.engine.height !== height)
      throw new Error(
        `${face.id}: the engine drew ${picture.engine.width}×${picture.engine.height}, the renderer ${width}×${height}`,
      );
    const row = { id: face.id, width, height };
    const faithful = faithfulOf(variant, engine);
    if (pngs) {
      const entry = pngs.get(face.id);
      const png = readFileSync(join(KIT, entry.file));
      if (sha256(png) !== entry.sha256)
        throw new Error(`${entry.file} is not the manifest's bytes`);
      const decoded = decodePng(png);
      if (decoded.width !== width || decoded.height !== height)
        throw new Error(
          `${face.id}: the PNG is ${decoded.width}×${decoded.height}, the renderer drew ${width}×${height}`,
        );
      const golden = premultiply(decoded.rgba);
      const against = measure(shipped, golden);
      row.golden = against.numbers;
      row.faithful = faithful.numbers;
      row.engine = measure(engine, golden).numbers;
      row.slot = measure(Buffer.from(drawn.slots[index], "base64"), shipped).numbers;
      pictures.set(face.id, {
        width,
        height,
        reference: golden,
        drawn: shipped,
        diff: against.diff,
      });
    } else {
      row.faithful = faithful.numbers;
      row.shipped = measure(shipped, engine).numbers;
      pictures.set(face.id, {
        width,
        height,
        reference: engine,
        drawn: variant,
        diff: faithful.diff,
      });
    }
    rows.push(row);
  });

  const verdictOf = (row) => (pngs ? row.golden : row.faithful);
  const worst = [...rows]
    .sort((a, b) => verdictOf(b).mean - verdictOf(a).mean || verdictOf(b).max - verdictOf(a).max)
    .slice(0, pngs ? WORST_PICTURES.stills : WORST_PICTURES.live);
  for (const row of worst) {
    const { width, height, reference, drawn: picture, diff } = pictures.get(row.id);
    writeFileSync(
      join(out, `${live ? "live-" : ""}worst-${row.id}.png`),
      threeUp(width, height, [overGrey(reference), overGrey(picture), diff]),
    );
  }
  const of = (key) => rows.map((row) => row[key]);
  const reading = (key) => ({
    inside: of(key).filter((numbers) => numbers.inBound).length,
    worstMax: Math.max(...of(key).map((numbers) => numbers.max)),
    worstMean: Math.max(...of(key).map((numbers) => numbers.mean)),
    worstWithin6: Math.min(...of(key).map((numbers) => numbers.within6)),
    over1: of(key).reduce((sum, numbers) => sum + numbers.over1, 0),
  });
  const summary = {
    cases: rows.length,
    ...(pngs
      ? {
          a: reading("golden"),
          b: reading("faithful"),
          engine: reading("engine"),
          slotsEqual: rows.filter((row) => row.slot.max === 0).length,
        }
      : { b: reading("faithful"), shipped: reading("shipped") }),
    worst: worst.map((row) => row.id),
  };
  const report = {
    "//": live
      ? "GP-5a2/GP-5a3 (b): the rows golden's moving cases. `faithful`: the shader with only h11's line the engine's, against this host's vendored engine (WebGL2) drawn in the same window, inside when its largest channel |Δ| is at most 1. `shipped`: the shipped shader against the same engine, a reading. Premultiplied, 8 bits a channel."
      : "GP-5a2/GP-5a3: the rows golden's stills. `golden` (a, the verdict): the shipped shader against the engine's PNGs, within the phone's port's bound. `faithful` (b): the shader with only h11's line the engine's, against this host's engine drawn in the same window, inside when its largest channel |Δ| is at most 1. `engine`: this host's engine against the PNGs. `slot`: the one-frame per-target draw against the case drawn alone.",
    bound: { golden: SPARK_GPU_BOUND, faithful: { max: FAITHFUL_MAX } },
    host: {
      electron: drawn.electron,
      chrome: drawn.chrome,
      webgl: drawn.webgl,
      adapter: drawn.adapter,
    },
    summary,
    cases: rows,
  };
  writeFileSync(
    join(out, live ? "live-report.json" : "report.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  return { report, work };
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const at = process.argv.indexOf("--out");
  const out = at > 0 ? process.argv[at + 1] : undefined;
  if (!out) {
    console.error("spark gpu stills: --out <dir> names where the report and the pictures go");
    process.exit(2);
  }
  const live = process.argv.includes("--live");
  const { report, work } = await check({ out, live });
  const { summary } = report;
  console.log(`spark gpu stills: ${JSON.stringify(summary)}`);
  console.log(
    `spark gpu stills: drawn on ${report.host.adapter.description || report.host.adapter.architecture} (WebGL: ${report.host.webgl}); work kept at ${work}`,
  );
  const said = (name, { inside }) => `${name} ${inside} of ${summary.cases} inside`;
  if (live) {
    console.log(`spark gpu stills: ${said("(b) faithful", summary.b)}`);
    process.exit(summary.b.inside === summary.cases ? 0 : 1);
  }
  console.log(
    `spark gpu stills: ${said("(a) golden", summary.a)}; ${said("(b) faithful", summary.b)}; slots ${summary.slotsEqual} of ${summary.cases} their own`,
  );
  const red = summary.a.inside !== summary.cases || summary.slotsEqual !== summary.cases;
  process.exit(red ? 1 : 0);
}
