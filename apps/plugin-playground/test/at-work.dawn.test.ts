// GP-6c (2026-12-03) — THE AT-WORK MARKS' OWN STILLS ON DAWN (ICE petition I63: `createStill({ hostPasses })`; DESIGN.md §8
// "At work on the mat"). A host's own drawing has stills through ICE's still door, so the marks' host pass
// (`at-work-pass.ts`) is drawn here on Node's WebGPU (the `webgpu` package, this CLI's devDependency) exactly as a desk
// draws it, its WGSL compiled on a real device: a fixture desk — two notes, one an agent reads on, one whose agent needs
// you, each with its sticker — by day and by night, with the marks and without them. What holds:
//  - the pass is made and draws: the marked still differs from the bare one, and only round the two notes (inside each
//    note's rect grown by the marks' farthest reach);
//  - drawn twice, the same bytes (nothing reads a wall clock: the still's clock is 0);
//  - held to `test/at-work.golden.json` when one stands; NONE IS BLESSED IN THIS SLICE (the look is the lead's to read
//    first), so with none the comparison is skipped and the run says so.
// It writes the PNGs and, for the side-by-side against the overlay's GLSL (risk R7 of the slice's design), the exact
// rows, block and atlas the pass uploaded, beside the bare still's bytes, into `AT_WORK_STILLS_OUT` (default:
// `.vibefield-still/at-work`, gitignored). Host-bound and out of CI, as every still here: `pnpm still` runs it.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, Path2D } from "@napi-rs/canvas";
import type { Entity } from "@vibecook/ice";
import { createStill, type ThemeName } from "@vibecook/ice/desk";
import { NOTE_TYPE, Note } from "@vibecook/ice/desk/objects";
import { AGENT_CATALOG } from "@vibefield/contracts";
import { productPalette } from "@vibefield/plugin-sdk/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAtWorkAtlas } from "../../../packages/field-app/src/field/desk/at-work/at-work-atlas";
import { readAtWorkInks } from "../../../packages/field-app/src/field/desk/at-work/at-work-ink";
import {
  type AtWorkPassSeams,
  atWorkHostPass,
} from "../../../packages/field-app/src/field/desk/at-work/at-work-pass";
import type { AtWorkRow } from "../../../packages/field-app/src/field/desk/at-work/at-work-rows";
import {
  AT_WORK_FS,
  AT_WORK_MEAN_LIGHT,
  AT_WORK_ROWS,
  AT_WORK_VS,
  atWorkShaderColours,
} from "../../../packages/field-app/src/field/desk/at-work/at-work-shader";
import type { AtWorkBoard } from "../../../packages/field-app/src/field/desk/at-work/at-work-store";
import { AtWorkUniforms } from "../../../packages/field-app/src/field/desk/at-work/at-work-wgsl";
import { STILL_SHOTS, type StillGpu, stillGpu, stillPng } from "../src/still";

const HERE = dirname(fileURLToPath(import.meta.url));
const PLAYGROUND = resolve(HERE, "..");
const REPO = resolve(PLAYGROUND, "..", "..");
const OUT = process.env.AT_WORK_STILLS_OUT ?? join(PLAYGROUND, STILL_SHOTS, "at-work");
const GOLDEN = join(HERE, "at-work.golden.json");

/** The still: 640 × 400 CSS px at 2 device px each, the world's origin at its centre, zoom 1. */
const SIZE = { width: 640, height: 400 } as const;
const DPR = 2;
/** How far a mark reaches past its object's rect, CSS px at zoom 1, at most: the band's quads (the outermost stroke's
 * gap and 48 past it) and a seat's quad (46 round a seat that stands past the band) — `atWorkOnScreen`'s bound. */
const REACH = 31.2 + 48 + 2 * 46;

// agents by their catalog ids, never spelled here (R23b's spirit)
const AGENT_A = AGENT_CATALOG[0]?.id ?? "agent";
const AGENT_B = AGENT_CATALOG[1]?.id ?? AGENT_A;

function row(run: string, agent: string, state: AtWorkRow["state"], seq: number): AtWorkRow {
  return { run, handle: `${run} in vibe-field`, agent, state, since: -1_000, project: { seq } };
}

/** The fixture desk: two notes, world units (their top-left and size), each with one agent at work on it. */
const NOTES = [
  { key: "note-a", x: -280, y: -130, w: 220, h: 160, rows: [row("r1", AGENT_A, "reading", 2)] },
  { key: "note-b", x: 20, y: -40, w: 220, h: 160, rows: [row("r2", AGENT_B, "needs-you", 5)] },
] as const;

/** Their board, as the store holds one: both runs at work when the feed began, so they stand settled. */
const BOARD: AtWorkBoard = {
  docId: "doc",
  objects: new Map(
    NOTES.map((n) => [n.key, { ref: `vf:obj/${n.key}`, key: n.key, agents: n.rows }] as const),
  ),
  landed: new Map(NOTES.map((n) => [n.key, new Set(n.rows.map((r) => r.run))] as const)),
  epoch: 0,
};

/** tokens.css as the root holds it in `theme`: a `var()` followed to its own value (the shader test's reader). */
const TOKENS = readFileSync(join(REPO, "packages/design-kit/src/tokens.css"), "utf8");
function tokenOf(name: string, theme: ThemeName): string {
  const block = (selector: string): string => {
    const start = TOKENS.indexOf(`\n${selector} {`);
    return start < 0 ? "" : TOKENS.slice(start, TOKENS.indexOf("\n}", start));
  };
  const pick = (selector: string): string | undefined =>
    new RegExp(`\\s${name}:\\s*([^;]+);`).exec(block(selector))?.[1]?.trim();
  const value = (theme === "dark" ? pick(".dark") : undefined) ?? pick(":root") ?? "";
  const alias = /^var\((--[\w-]+)\)$/u.exec(value)?.[1];
  return alias === undefined ? value : tokenOf(alias, theme);
}

/** The sticker atlas, baked on Node's own 2D canvas (the playground's, as its text raster is): a catalog mark is paths. */
function nodeAtlas() {
  Object.assign(globalThis, { Path2D });
  return createAtWorkAtlas({
    canvas: (width, height) => createCanvas(width, height) as unknown as HTMLCanvasElement,
    mono: () => "monospace",
    sans: () => "sans-serif",
    sparklings: () => Promise.reject(new Error("no spark engine in a still")),
    stage: () => null,
    ratio: () => 1,
    later: (run) => {
      setTimeout(run, 0);
    },
  });
}

/** The device, every queue write it is asked for copied by its buffer's label (what the pass uploaded, for R7). */
function recording(device: GPUDevice): { device: GPUDevice; writes: Map<string, Uint8Array> } {
  const writes = new Map<string, Uint8Array>();
  const forward = <T extends object>(target: T, own: Partial<Record<PropertyKey, unknown>>): T =>
    new Proxy(target, {
      get(t, key) {
        if (key in own) return own[key];
        const value = Reflect.get(t, key, t) as unknown;
        return typeof value === "function" ? value.bind(t) : value;
      },
    });
  const queue = forward(device.queue, {
    writeBuffer: (
      buffer: GPUBuffer,
      offset: number,
      data: GPUAllowSharedBufferSource,
      ...rest: number[]
    ) => {
      // the marks' own writes, copied as written: a typed array's offset and size count its elements, a buffer's bytes
      if (buffer.label.startsWith("host/at-work")) {
        const [from = 0, size] = rest;
        const view = ArrayBuffer.isView(data) ? data : new Uint8Array(data);
        const per = (view as { BYTES_PER_ELEMENT?: number }).BYTES_PER_ELEMENT ?? 1;
        const start = view.byteOffset + from * per;
        const length = size === undefined ? view.byteLength - from * per : size * per;
        writes.set(buffer.label, new Uint8Array(view.buffer.slice(start, start + length)));
      }
      return device.queue.writeBuffer(buffer, offset, data, ...rest);
    },
  });
  return { device: forward(device, { queue }), writes };
}

interface Drawn {
  readonly rgba: Uint8Array<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
  /** what the pass wrote: its capture block and rows (absent for a bare still) */
  readonly writes: Map<string, Uint8Array>;
  readonly atlas: { readonly data: Uint8Array; readonly width: number; readonly height: number };
}

let gpu: StillGpu;

/** One still of the fixture desk in `theme`, with the marks' pass or without. */
async function draw(theme: ThemeName, marks: boolean): Promise<Drawn> {
  const { device, writes } = recording(gpu.device);
  const atlas = nodeAtlas();
  const entities = new Map<string, Entity>();
  const read = (name: string): string => tokenOf(name, theme);
  const inks = readAtWorkInks(read);
  const colours = atWorkShaderColours(read);
  expect(inks, "the inks read off tokens.css").not.toBeNull();
  expect(colours, "the colours read off tokens.css").not.toBeNull();
  const seams: AtWorkPassSeams = {
    board: () => BOARD,
    reads: {
      resolve: (key) => entities.get(key),
      worldFrame: () => null,
      heldFrame: () => null,
      handOn: () => false,
      inHand: () => undefined,
      carried: () => undefined,
      fade: () => 1,
    },
    inks: () => inks,
    colours: () => colours,
    atlas,
    sparkSeed: () => null,
    sparkStatus: () => null,
    reducedMotion: () => false,
  };
  const still = await createStill({
    device,
    format: "rgba8unorm",
    size: SIZE,
    dpr: DPR,
    objects: [Note],
    theme,
    palette: productPalette[theme],
    stage: ({ engine }) => {
      for (const n of NOTES) {
        const e = engine.ops.spawnWidget(NOTE_TYPE, {
          x: n.x,
          y: n.y,
          w: n.w,
          h: n.h,
          undoable: false,
        });
        entities.set(n.key, e);
      }
    },
    ...(marks ? { hostPasses: [atWorkHostPass(seams)] } : {}),
  });
  const texels = atlas.texels();
  const drawn: Drawn = {
    rgba: still.rgba,
    width: still.width,
    height: still.height,
    writes,
    atlas: { data: texels.data, width: texels.width, height: texels.height },
  };
  still.dispose();
  return drawn;
}

const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** The block's fields as the pass wrote them, by name (`AtWorkUniforms`' own layout). */
function blockOf(bytes: Uint8Array): Record<string, number[]> {
  const f = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const i = new Int32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const out: Record<string, number[]> = {};
  for (const [name, type] of AtWorkUniforms.fields) {
    const slot = AtWorkUniforms.slots[name];
    const from = slot.byte / 4;
    out[name] = Array.from((type === "i32" ? i : f).subarray(from, from + slot.n));
  }
  return out;
}

/** What the overlay's GLSL is given for the same marks (its uniforms by its own names): the rows, the atlas and the
 * block the pass uploaded, its mean light `meanLight` — so R7's renderer draws exactly these marks the overlay's way. */
function overlayJob(d: Drawn, meanLight: number) {
  const block = blockOf(must(d.writes.get("host/at-work capture uniforms"), "the pass's block"));
  const rows = must(d.writes.get("host/at-work capture rows"), "the pass's rows");
  const at = (name: string): number[] => must(block[name] ?? null, name);
  const counts = at("objects").concat(at("seats"), at("firstSeat"), [0]);
  return {
    vs: AT_WORK_VS,
    fs: AT_WORK_FS,
    width: d.width,
    height: d.height,
    rowTexels: AT_WORK_ROWS.texels,
    rowsHigh: rows.byteLength / (AT_WORK_ROWS.texels * 16),
    rows: Buffer.from(rows).toString("base64"),
    atlas: { ...d.atlas, data: Buffer.from(d.atlas.data).toString("base64") },
    instances: (counts[0] ?? 0) * AT_WORK_ROWS.pieces + (counts[1] ?? 0),
    uniforms: {
      uAtlasGrid: at("atlasGrid"),
      uView: at("view"),
      uCounts: counts,
      uLight: [at("light")[0] ?? 0, meanLight, 0, 0],
      uMoonlight: at("moonlight"),
      uMoon: at("moon"),
      uRod: at("rod"),
      uEigen: at("eigen"),
      uPrint: at("print"),
      uCast: at("castDay"),
      uCastNight: at("castNight"),
      uPaper: at("paper"),
      uCut: at("cut"),
      uPencilBox: at("pencilBox"),
      uPencilTurn: at("pencilTurn"),
      uHandBox: at("handBox"),
      uHandTurn: at("handTurn"),
    },
  };
}

function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`no ${what}`);
  return value;
}

beforeAll(async () => {
  gpu = await stillGpu();
  mkdirSync(OUT, { recursive: true });
});
afterAll(async () => {
  await gpu?.destroy();
});

describe("the at-work marks' host pass, drawn on Dawn through ICE's still door (GP-6c)", () => {
  it.each(["light", "dark"] as const)(
    "draws the fixture desk's marks by %s — round the two notes alone, the same bytes twice",
    async (theme) => {
      const bare = await draw(theme, false);
      const marked = await draw(theme, true);
      const again = await draw(theme, true);
      expect(marked.width).toBe(SIZE.width * DPR);
      expect(sha(again.rgba)).toBe(sha(marked.rgba));
      // where the marks changed the still: some thousands of device px, every one round a note
      const grown = NOTES.map((n) => ({
        x0: (n.x - REACH + SIZE.width / 2) * DPR,
        y0: (n.y - REACH + SIZE.height / 2) * DPR,
        x1: (n.x + n.w + REACH + SIZE.width / 2) * DPR,
        y1: (n.y + n.h + REACH + SIZE.height / 2) * DPR,
      }));
      let changed = 0;
      let stray = 0;
      for (let p = 0; p < marked.width * marked.height; p += 1) {
        const k = p * 4;
        const same =
          marked.rgba[k] === bare.rgba[k] &&
          marked.rgba[k + 1] === bare.rgba[k + 1] &&
          marked.rgba[k + 2] === bare.rgba[k + 2];
        if (same) continue;
        changed += 1;
        const x = p % marked.width;
        const y = Math.floor(p / marked.width);
        if (!grown.some((g) => x >= g.x0 && x < g.x1 && y >= g.y0 && y < g.y1)) stray += 1;
      }
      expect(changed).toBeGreaterThan(5_000);
      expect(stray).toBe(0);
      // the pictures, and the side-by-side's inputs: the bare still's bytes and the marks the overlay's GLSL draws
      writeFileSync(join(OUT, `${theme}-bare.png`), stillPng(bare));
      writeFileSync(join(OUT, `${theme}-marks.png`), stillPng(marked));
      writeFileSync(join(OUT, `${theme}-bare.rgba`), bare.rgba);
      writeFileSync(join(OUT, `${theme}-marks.rgba`), marked.rgba);
      for (const [name, meanLight] of [
        ["shipped", AT_WORK_MEAN_LIGHT],
        ["lit", 1],
      ] as const)
        writeFileSync(
          join(OUT, `${theme}-overlay-${name}.json`),
          JSON.stringify(overlayJob(marked, meanLight)),
        );
      // the golden: none is blessed in this slice, so with none the comparison is skipped, and said
      if (!existsSync(GOLDEN)) {
        console.info(
          `at-work stills (${theme}): no golden at ${GOLDEN} — comparison skipped; the look is read first. ` +
            `sha-256 ${sha(marked.rgba)} on ${gpu.host}; PNGs in ${OUT}`,
        );
        return;
      }
      const golden = JSON.parse(readFileSync(GOLDEN, "utf8")) as Record<string, string>;
      expect(sha(marked.rgba), `the ${theme} still against its golden`).toBe(golden[theme]);
    },
  );
});
