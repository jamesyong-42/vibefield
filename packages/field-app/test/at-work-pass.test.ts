// @vitest-environment node
/**
 * GP-6c V2 (2026-12-03) — THE AT-WORK MARKS AS A HOST'S PASS (`at-work-pass.ts`; ICE petition I63; DESIGN.md §8 "At work
 * on the mat", §6 M5). Node has no WebGPU, so the pass is made on a device that records what it is asked (its shader
 * compiles only on a GPU: the pictures, `apps/plugin-playground/test/at-work.dawn.test.ts`). What holds:
 *   PREPARE: a marked object on screen uploads its rows once and draws its instances (one band of eight quads, one quad a
 *     seat, 4-vertex strips); one off screen draws nothing; a capture asked for no marks draws nothing; the held copy
 *     and the hand's target draw nothing (V6); a capture draws the presented frame again without stepping, a still is
 *     stepped once at its own clock; a held frame's presented target is placed from `HostFrame.view` and never writes
 *     the root's view block; each target keeps its own block, rows and group; unspelled tokens draw nothing;
 *   THE PENCIL comes from the desk's own marks at their lock-on (ICE's `selectionGeometry`): the brackets, the union,
 *     none without marks;
 *   DUE (the brief's rule 1): a moving mark asks the next frame 0.75 × (1000 / 60) after the one drawn, a still mark asks
 *     none, a needs-you mark at rest asks its next ring's time, a mark off screen asks none;
 *   THE ATLAS is uploaded once per revision and remade on a new size;
 *   THE CAMERA: the placement's port of `frameOnScreen` and ICE's export agree number for number.
 * GP-6e (2026-12-04), the switch: a presented frame while the layer stands hidden draws nothing and asks nothing, and a
 * capture then draws what that frame drew (nothing); each presented frame is handed back to the layer (`present`),
 * whose live star keeps the frames coming; the pass steps the layer's memory; only the presented frame's draws are
 * counted (`atWorkDraws`); and THE MASK: the shader's `pencilMask`, ported, holds no ink on ICE's brackets at any point
 * of their lock-on, at the band this frame's marks give.
 */
import { frameOnScreen, type HostFrame, selectionGeometry } from "@vibecook/ice/desk";
import { DAY_LIGHT, type MarkFrame, type MatPass } from "@vibecook/ice/desk/kit";
import { AGENT_CATALOG, type AtWorkState } from "@vibefield/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AT_WORK_ATLAS, type AtWorkAtlas } from "../src/field/desk/at-work/at-work-atlas";
import {
  type AtWorkInks,
  neutralInkOf,
  starlightInkOf,
} from "../src/field/desk/at-work/at-work-ink";
import {
  AT_WORK_INK_PACE,
  AT_WORK_PACE,
  type AtWorkPresented,
  atWorkDraws,
  atWorkMemory,
} from "../src/field/desk/at-work/at-work-layer";
import { AT_WORK, AT_WORK_MOTION, screenFrameOf } from "../src/field/desk/at-work/at-work-model";
import {
  AT_WORK_PASS,
  type AtWorkPassSeams,
  atWorkHostPass,
  atWorkPencilOfMarks,
} from "../src/field/desk/at-work/at-work-pass";
import type { AtWorkRow } from "../src/field/desk/at-work/at-work-rows";
import {
  AT_WORK_NO_PENCIL,
  AT_WORK_ROWS,
  AT_WORK_SHADER,
  type AtWorkPencil,
  atWorkShaderColours,
} from "../src/field/desk/at-work/at-work-shader";
import type { AtWorkBoard } from "../src/field/desk/at-work/at-work-store";
import { AT_WORK_WGSL, AtWorkUniforms } from "../src/field/desk/at-work/at-work-wgsl";

type MarksInput = NonNullable<HostFrame["marks"]>;

beforeEach(() => {
  vi.stubGlobal("GPUShaderStage", { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 });
  vi.stubGlobal("GPUBufferUsage", {
    MAP_READ: 1,
    COPY_SRC: 4,
    COPY_DST: 8,
    UNIFORM: 64,
    STORAGE: 128,
  });
  vi.stubGlobal("GPUTextureUsage", {
    COPY_SRC: 1,
    COPY_DST: 2,
    TEXTURE_BINDING: 4,
    RENDER_ATTACHMENT: 16,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function must<T>(value: T | null): T {
  if (value === null) throw new Error("the fixture did not read");
  return value;
}

/** The root's tokens as a fixture theme spells them (the layer's test's own). */
const TOKENS: Readonly<Record<string, string>> = {
  "--vf-atwork-neutral": "rgb(177 170 157)",
  "--vf-atwork-pearl": "rgb(240 231 214)",
  "--vf-atwork-pearl-deep": "rgb(137 130 153)",
  "--vf-atwork-pearl-rose": "rgb(253 196 227)",
  "--vf-atwork-pearl-aqua": "rgb(167 237 236)",
  "--vf-atwork-print": "rgb(22 23 27)",
  "--vf-atwork-cast": "rgb(14 26 10)",
  "--vf-atwork-cast-night": "rgb(5 5 9)",
  "--vf-sticker-edge": "rgb(255 255 255)",
  "--vf-sticker-cut": "rgb(0 0 0 / 12%)",
};
const read = (token: string): string => TOKENS[token] ?? "";
const STARLIGHT = must(starlightInkOf(read));
const INKS: AtWorkInks = {
  neutral: must(neutralInkOf(read("--vf-atwork-neutral"), STARLIGHT)),
  starlight: STARLIGHT,
};
const COLOURS = must(atWorkShaderColours(read));

// agents by their catalog ids, never spelled here (R23b's spirit: a mark is looked up by id)
const AGENT = AGENT_CATALOG[0]?.id ?? "agent";
const KEY = "k1";
const ENTITY = 7;
/** The object as the desk drew it, world units: 240 × 160, its corner 10, square to the mat. */
const WORLD: MarkFrame = { cx: 400, cy: 300, hx: 120, hy: 80, angle: 0, r: 10 };
const VIEW = { camX: 0, camY: 0, zoom: 1, width: 800, height: 600, dpr: 2 } as const;

function row(run: string, state: AtWorkState, since = 1): AtWorkRow {
  return { run, handle: `${run} in vibe-field`, agent: AGENT, state, since };
}

/** A board of one object; `landed`: its runs were at work when the feed began, so they stand settled. */
function boardOf(rows: readonly AtWorkRow[], landed = true, epoch = 0): AtWorkBoard {
  return {
    docId: "doc",
    objects: new Map([[KEY, { ref: "vf:obj/abcd1234", key: KEY, agents: rows }]]),
    landed: landed ? new Map([[KEY, new Set(rows.map((r) => r.run))]]) : new Map(),
    epoch,
  };
}

/** An atlas that bakes nothing but answers every cell; its revision and its rows the test's. */
function stubAtlas(opts: { bake?: boolean } = {}) {
  const { cell, cols } = AT_WORK_ATLAS;
  const state = { revision: 1, rows: 1 };
  const atlas: AtWorkAtlas = {
    canBake: () => opts.bake ?? true,
    mark: () => 2,
    count: () => 3,
    star: () => null,
    crewSeat: () => [1.5, -2.5] as const,
    texels: () => ({
      data: new Uint8Array(cols * cell * cell * state.rows * 2),
      width: cols * cell,
      height: cell * state.rows,
      revision: state.revision,
    }),
    subscribe: () => () => {},
  };
  return { atlas, state };
}

/** A device that records what the pass asks of it: writes by buffer, textures written, bind groups, pipelines. */
function fakeDevice() {
  const made = {
    modules: [] as string[],
    pipelines: [] as GPURenderPipelineDescriptor[],
    textures: [] as { label: string; width: number; height: number; destroyed: boolean }[],
    /** each queue write, its bytes copied as written (the pass writes its rows from one buffer it reuses) */
    writes: [] as { buffer: string; bytes: Uint8Array }[],
    textureWrites: 0,
    groups: [] as string[],
  };
  const buffer = (label: string, size: number) => {
    const b = {
      label,
      size,
      destroyed: false,
      getMappedRange: () => new ArrayBuffer(size),
      destroy() {
        b.destroyed = true;
      },
    };
    return b;
  };
  const device = {
    createBindGroupLayout: (d: GPUBindGroupLayoutDescriptor) => ({ label: d.label ?? "" }),
    createPipelineLayout: (d: GPUPipelineLayoutDescriptor) => ({ label: d.label ?? "" }),
    createShaderModule({ code }: GPUShaderModuleDescriptor) {
      made.modules.push(code);
      return { code, getCompilationInfo: async () => ({ messages: [] }) };
    },
    async createRenderPipelineAsync(d: GPURenderPipelineDescriptor) {
      made.pipelines.push(d);
      return { label: d.label ?? "" };
    },
    createSampler: (d: GPUSamplerDescriptor) => ({ label: d.label ?? "" }),
    createBuffer: (d: GPUBufferDescriptor) => buffer(d.label ?? "", d.size),
    createTexture(d: GPUTextureDescriptor) {
      const [width, height] = d.size as number[];
      const t = {
        label: d.label ?? "",
        width: width ?? 0,
        height: height ?? 0,
        destroyed: false,
        createView: () => ({ label: `${d.label ?? ""} view` }),
        destroy() {
          t.destroyed = true;
        },
      };
      made.textures.push(t);
      return t;
    },
    createBindGroup(d: GPUBindGroupDescriptor) {
      made.groups.push(d.label ?? "");
      return { label: d.label ?? "" };
    },
    queue: {
      writeBuffer(
        b: { label: string },
        _offset: number,
        data: ArrayBufferView,
        from = 0,
        size?: number,
      ) {
        // a typed array's offset and size are in its elements
        const per = (data as { BYTES_PER_ELEMENT?: number }).BYTES_PER_ELEMENT ?? 1;
        const start = data.byteOffset + from * per;
        const length = size === undefined ? data.byteLength - from * per : size * per;
        made.writes.push({
          buffer: b.label,
          bytes: new Uint8Array(data.buffer.slice(start, start + length)),
        });
      },
      writeTexture() {
        made.textureWrites += 1;
      },
    },
  } as unknown as GPUDevice;
  return { device, made };
}

/** The root slot's mat as a kind is handed it: a view block (never written here), a gobo, a noise tile. */
function fakeMat(device: GPUDevice): MatPass {
  return {
    view: device.createBuffer({ label: "mat view", size: 1024, usage: 0 }),
    silhouette: { label: "silhouette" } as unknown as GPUTextureView,
    noiseTexture: device.createTexture({
      label: "noise",
      size: [64, 64],
      format: "rgba8unorm",
      usage: 0,
    }),
    glyphTexture: device.createTexture({
      label: "glyphs",
      size: [1, 1],
      format: "r8unorm",
      usage: 0,
    }),
    glyphs: {} as MatPass["glyphs"],
    assetVersion: 0,
  };
}

/** A render pass that logs what it is told. */
function recordingPass(log: string[]): GPURenderPassEncoder {
  return {
    setPipeline: (p: { label: string }) => log.push(`pipeline ${p.label}`),
    setBindGroup: (i: number, g: { label: string }) => log.push(`group ${i} ${g.label}`),
    draw: (...a: number[]) => log.push(`draw ${a.join(",")}`),
  } as unknown as GPURenderPassEncoder;
}

const ENCODER = {} as GPUCommandEncoder;

interface Fixture {
  board: AtWorkBoard;
  world: MarkFrame | undefined;
  inks: AtWorkInks | null;
}

async function harness(opts: { bake?: boolean; seams?: Partial<AtWorkPassSeams> } = {}) {
  const { device, made } = fakeDevice();
  const mat = fakeMat(device);
  const { atlas, state } = stubAtlas(opts);
  const fx: Fixture = { board: boardOf([row("r1", "open")]), world: WORLD, inks: INKS };
  const seams: AtWorkPassSeams = {
    board: () => fx.board,
    reads: {
      resolve: (key) => (key === KEY ? (ENTITY as never) : undefined),
      // the object's own frame, read only where the frame answers none: never in these rows
      worldFrame: () => null,
      heldFrame: () => null,
      handOn: () => false,
      inHand: () => undefined,
      carried: () => undefined,
      fade: () => 1,
    },
    inks: () => fx.inks,
    colours: () => COLOURS,
    atlas,
    sparkSeed: () => null,
    sparkStatus: () => null,
    reducedMotion: () => false,
    ...opts.seams,
  };
  const program = atWorkHostPass(seams);
  const pass = await program.create(device, "bgra8unorm", mat);
  /** One target of one frame, as the ground hands it. */
  const frame = (over: Partial<HostFrame> = {}): HostFrame => ({
    target: "frame",
    now: 1_000,
    view: VIEW,
    size: { w: VIEW.width * VIEW.dpr, h: VIEW.height * VIEW.dpr },
    light: DAY_LIGHT,
    theme: {} as HostFrame["theme"],
    marks: undefined,
    frameOf: (e) => (e === ENTITY ? fx.world : undefined),
    ...over,
  });
  return { program, pass, made, mat, fx, atlas, state, frame };
}

/** The rows the pass last wrote into `target`'s storage. */
function rowsOf(
  made: ReturnType<typeof fakeDevice>["made"],
  target: "frame" | "capture",
): Float32Array {
  const w = made.writes.filter((x) => x.buffer === `host/at-work ${target} rows`).at(-1);
  if (w === undefined) throw new Error(`no rows written for ${target}`);
  return new Float32Array(w.bytes.buffer);
}

/** A field of the block the pass last wrote into `target`'s uniforms. */
function uniformOf(
  made: ReturnType<typeof fakeDevice>["made"],
  target: "frame" | "capture",
  field: keyof typeof AtWorkUniforms.slots,
): number[] {
  const w = made.writes.filter((x) => x.buffer === `host/at-work ${target} uniforms`).at(-1);
  if (w === undefined) throw new Error(`no uniforms written for ${target}`);
  const f = new Float32Array(w.bytes.buffer);
  const slot = AtWorkUniforms.slots[field];
  return Array.from(f.subarray(slot.byte / 4, slot.byte / 4 + slot.n));
}

const texelOf = (data: Float32Array, r: number, t: number): number[] => {
  const at = (r * AT_WORK_ROWS.texels + t) * 4;
  return Array.from(data.subarray(at, at + 4));
};

// ———————————————————————————————————————————————————————————————— prepare

describe("prepare — what one target of one frame draws (GP-6c V2)", () => {
  it("a marked object on screen: its rows uploaded once, its instances drawn as 4-vertex strips", async () => {
    const { pass, made, frame } = await harness();
    const n = pass.prepare(ENCODER, frame());
    // one band of eight quads round the object, one quad for its sticker
    expect(n).toBe(AT_WORK_ROWS.pieces + 1);
    expect(made.writes.filter((w) => w.buffer === "host/at-work frame rows")).toHaveLength(1);
    // its object row: its frame on screen (the camera at the origin, zoom 1), its turn and the marks' scale
    const rows = rowsOf(made, "frame");
    expect(texelOf(rows, 0, AT_WORK_ROWS.object.frame)).toEqual([400, 300, 120, 80]);
    expect(texelOf(rows, 0, AT_WORK_ROWS.object.turn).slice(0, 3)).toEqual([1, 0, 10]);
    const log: string[] = [];
    pass.draw(recordingPass(log));
    expect(log).toEqual([
      `pipeline ${AT_WORK_PASS.label}`,
      `group 0 ${AT_WORK_PASS.label} frame`,
      `draw 4,${n}`,
    ]);
    // the pipeline: a strip, premultiplied, its label the desk's `host/<name>`
    const pipeline = made.pipelines[0];
    expect(pipeline?.label).toBe(`host/${AT_WORK_PASS.name}`);
    expect(pipeline?.primitive?.topology).toBe("triangle-strip");
    const target = [...(pipeline?.fragment?.targets ?? [])][0];
    expect(target?.blend?.color).toEqual({
      srcFactor: "one",
      dstFactor: "one-minus-src-alpha",
      operation: "add",
    });
    expect(made.modules[0]).toMatch(/fn lit_gobo\(/u);
  });

  it("an object whose marks reach nowhere into the view draws nothing", async () => {
    const { pass, made, fx, frame } = await harness();
    fx.world = { ...WORLD, cx: 5_000 };
    expect(pass.prepare(ENCODER, frame())).toBe(0);
    expect(made.writes.filter((w) => w.buffer.endsWith("rows"))).toHaveLength(0);
    expect(pass.due?.(1_000)).toBe(Number.POSITIVE_INFINITY);
  });

  it("a capture asked for no marks draws nothing (\"Send to…\"'s still: a mark about who works is never the object's)", async () => {
    const { pass, frame } = await harness();
    expect(pass.prepare(ENCODER, frame())).toBeGreaterThan(0);
    expect(pass.prepare(ENCODER, frame({ target: "capture", capture: { marks: false } }))).toBe(0);
    expect(pass.prepare(ENCODER, frame({ target: "capture", capture: { marks: true } }))).toBe(
      AT_WORK_ROWS.pieces + 1,
    );
  });

  it("the held desk's copy and the hand's own target draw nothing, and write nothing (V6's)", async () => {
    const { pass, made, frame } = await harness();
    const held = { entity: 9, e: 0.5 };
    expect(pass.prepare(ENCODER, frame({ target: "copy", held }))).toBe(0);
    expect(pass.prepare(ENCODER, frame({ target: "hand", held }))).toBe(0);
    expect(made.writes).toHaveLength(0);
    const log: string[] = [];
    pass.draw(recordingPass(log));
    expect(log).toEqual([]);
  });

  it("a capture draws the presented frame again — at its own dpr, never stepping the marks", async () => {
    const { pass, made, fx, frame } = await harness();
    // an arriving mark: its stroke draws on, so a step at another clock would write other rows
    fx.board = boardOf([row("r1", "reading")], false);
    const n = pass.prepare(ENCODER, frame({ now: 1_000 }));
    const due = pass.due?.(1_000);
    expect(
      pass.prepare(
        ENCODER,
        frame({
          target: "capture",
          now: 1_300,
          view: { ...VIEW, dpr: 4 },
          capture: { marks: true },
        }),
      ),
    ).toBe(n);
    expect(rowsOf(made, "capture")).toEqual(rowsOf(made, "frame"));
    expect(uniformOf(made, "capture", "view")).toEqual([VIEW.width, VIEW.height, 4, 0]);
    expect(pass.due?.(1_300)).toBe(due);
  });

  it("a still — a capture with no frame before it — is stepped once, at its own clock", async () => {
    const { pass, made, frame } = await harness();
    expect(pass.prepare(ENCODER, frame({ target: "capture", now: 0 }))).toBe(
      AT_WORK_ROWS.pieces + 1,
    );
    expect(texelOf(rowsOf(made, "capture"), 0, AT_WORK_ROWS.object.frame)).toEqual([
      400, 300, 120, 80,
    ]);
  });

  it("a held frame's presented target is placed from HostFrame.view, and never writes the root's view block", async () => {
    const { pass, made, frame } = await harness();
    const view = { ...VIEW, camX: 100, camY: 50, zoom: 2 };
    pass.prepare(ENCODER, frame({ view, held: { entity: 9, e: 0.5 } }));
    // (400 − 100) · 2, (300 − 50) · 2; the half extents at zoom 2
    expect(texelOf(rowsOf(made, "frame"), 0, AT_WORK_ROWS.object.frame)).toEqual([
      600, 500, 240, 160,
    ]);
    expect(uniformOf(made, "frame", "camera")).toEqual([100, 50, 2, 0]);
    expect(made.writes.some((w) => w.buffer === "mat view")).toBe(false);
    // a held frame lays no marks over the host: no pencil
    expect(uniformOf(made, "frame", "pencilBox")[2]).toBe(0);
  });

  it("keeps its own block, rows and group for each target it draws", async () => {
    const { pass, made, frame } = await harness();
    pass.prepare(ENCODER, frame());
    pass.prepare(ENCODER, frame({ target: "capture", capture: { marks: true } }));
    const written = new Set(made.writes.map((w) => w.buffer));
    for (const name of ["frame uniforms", "frame rows", "capture uniforms", "capture rows"])
      expect(written.has(`host/at-work ${name}`), name).toBe(true);
    expect(made.groups).toEqual([`${AT_WORK_PASS.label} frame`, `${AT_WORK_PASS.label} capture`]);
    // the group stands while nothing it was made over moves
    pass.prepare(ENCODER, frame({ now: 1_016 }));
    expect(made.groups).toHaveLength(2);
  });

  it("draws nothing while the root spells no ink, or where the window can bake no sticker", async () => {
    const unspelled = await harness();
    unspelled.fx.inks = null;
    expect(unspelled.pass.prepare(ENCODER, unspelled.frame())).toBe(0);
    const unbaked = await harness({ bake: false });
    expect(unbaked.pass.prepare(ENCODER, unbaked.frame())).toBe(0);
  });

  it("takes the night from the frame's light, and never the overlay's mean light", async () => {
    const { pass, made, frame } = await harness();
    pass.prepare(ENCODER, frame({ light: { ...DAY_LIGHT, night: 0.4 } }));
    const light = uniformOf(made, "frame", "light");
    expect(light[0]).toBeCloseTo(0.4, 6);
    expect(light.slice(1)).toEqual([0, 0, 0]);
  });
});

// ———————————————————————————————————————————————————————————————— the pencil

/** A frame's marks: none but what a row lays. */
const marksOf = (over: Partial<MarksInput>): MarksInput => ({
  view: { width: VIEW.width, height: VIEW.height, dpr: VIEW.dpr },
  night: false,
  tape: [],
  objects: [],
  union: null,
  marquee: null,
  guides: [],
  bars: [],
  strike: 0,
  ruler: null,
  ...over,
});

describe("the pencil's band comes from the desk's own marks, at their lock-on (GP-6c V2; DESIGN.md §7)", () => {
  const F: MarkFrame = { cx: 400, cy: 300, hx: 120, hy: 80, angle: 0.3, r: 3 };

  it("a sole selection's brackets: ICE's selectionGeometry at their progress, turned with the frame, nothing kept further", () => {
    for (const t of [0, 0.4, 1]) {
      const g = selectionGeometry(F, t, 1);
      const pencil = atWorkPencilOfMarks(
        marksOf({ objects: [{ frame: F, style: "brackets", t, alpha: 1, knobs: false }] }),
      );
      expect(pencil.box).toEqual([F.cx, F.cy, g.X, g.Y]);
      expect(pencil.turn).toEqual([Math.cos(F.angle), Math.sin(F.angle), g.R, 0]);
    }
    // at rest the brackets stand 6 out, their corner the frame's + 6
    const rest = atWorkPencilOfMarks(
      marksOf({ objects: [{ frame: F, style: "brackets", t: 1, alpha: 1, knobs: false }] }),
    );
    expect(rest.box).toEqual([F.cx, F.cy, F.hx + 6, F.hy + 6]);
    expect(rest.turn).toEqual([Math.cos(F.angle), Math.sin(F.angle), F.r + 6, 0]);
  });

  it("follows the selection most present while one fades out and the next locks on", () => {
    const next: MarkFrame = { ...F, cx: 100 };
    const pencil = atWorkPencilOfMarks(
      marksOf({
        objects: [
          { frame: F, style: "brackets", t: 1, alpha: 0.2, knobs: false },
          { frame: next, style: "brackets", t: 0.5, alpha: 0.9, knobs: false },
        ],
      }),
    );
    expect(pencil.box[0]).toBe(100);
  });

  it("several: the union's box grown to its gap, square to the mat, its corner as ICE draws it", () => {
    const box = { x0: 100, y0: 80, x1: 500, y1: 380 };
    const pencil = atWorkPencilOfMarks(
      marksOf({
        objects: [{ frame: F, style: "member", t: 1, alpha: 1, knobs: false }],
        union: { box, t: 1, alpha: 1 },
      }),
    );
    const grown: MarkFrame = { cx: 300, cy: 230, hx: 204, hy: 154, angle: 0, r: 4 };
    const g = selectionGeometry(grown, 1, 1);
    expect(pencil.box).toEqual([300, 230, g.X, g.Y]);
    // 10 out at rest, as the overlay's union band
    expect(pencil.box[2]).toBe(210);
    expect(pencil.turn).toEqual([1, 0, g.R, 0]);
  });

  it("keeps off nothing without marks (a held frame, a still), for a member's ticks alone, or for a selection gone", () => {
    expect(atWorkPencilOfMarks(undefined)).toBe(AT_WORK_NO_PENCIL);
    expect(
      atWorkPencilOfMarks(
        marksOf({ objects: [{ frame: F, style: "member", t: 1, alpha: 1, knobs: false }] }),
      ),
    ).toBe(AT_WORK_NO_PENCIL);
    expect(
      atWorkPencilOfMarks(
        marksOf({ objects: [{ frame: F, style: "brackets", t: 1, alpha: 0, knobs: false }] }),
      ),
    ).toBe(AT_WORK_NO_PENCIL);
  });

  it("writes the band into the marks' block", async () => {
    const { pass, made, frame } = await harness();
    const sole = frameOnScreen(WORLD, { x: 0, y: 0, zoom: 1 });
    pass.prepare(
      ENCODER,
      frame({
        marks: marksOf({
          objects: [{ frame: sole, style: "brackets", t: 1, alpha: 1, knobs: false }],
        }),
      }),
    );
    expect(uniformOf(made, "frame", "pencilBox")).toEqual([400, 300, 126, 86]);
  });
});

// ———————————————————————————————————————————————————————————————— due

describe("due — the desk's frames for the marks (the brief's rule 1; DESIGN.md §6 M5)", () => {
  it("a moving mark asks the next frame 0.75 × (1000 / 60) after the one drawn", async () => {
    const { pass, fx, frame } = await harness();
    fx.board = boardOf([row("r1", "reading")], false);
    pass.prepare(ENCODER, frame({ now: 1_000 }));
    expect(AT_WORK_PACE).toBe(12.5);
    expect(pass.due?.(1_000)).toBe(1_000 + AT_WORK_PACE);
    pass.prepare(ENCODER, frame({ now: 1_013 }));
    expect(pass.due?.(1_013)).toBe(1_013 + AT_WORK_PACE);
  });

  it("a still mark asks no frame", async () => {
    const { pass, frame } = await harness();
    pass.prepare(ENCODER, frame({ now: 1_000 }));
    expect(pass.due?.(1_000)).toBe(Number.POSITIVE_INFINITY);
    pass.prepare(ENCODER, frame({ now: 5_000 }));
    expect(pass.due?.(5_000)).toBe(Number.POSITIVE_INFINITY);
  });

  it("a needs-you mark at rest asks its next ring's time, and is paced at the long motions' pace while a ring is out (GP-8)", async () => {
    const { pass, fx, frame } = await harness();
    fx.board = boardOf([row("r1", "needs-you")]);
    let now = 1_000;
    pass.prepare(ENCODER, frame({ now }));
    // the first ring leaves as it asks: paced while it is drawn, at about 30 a second (it lasts as long as the wait)
    expect(pass.due?.(now)).toBe(now + AT_WORK_INK_PACE);
    while ((pass.due?.(now) ?? 0) === now + AT_WORK_INK_PACE && now < 4_000) {
      now += 50;
      pass.prepare(ENCODER, frame({ now }));
    }
    // then the next ring's time, one ring after the first
    expect(pass.due?.(now)).toBe(1_000 + AT_WORK_MOTION.ringMs);
    pass.prepare(ENCODER, frame({ now: 1_000 + AT_WORK_MOTION.ringMs }));
    expect(pass.due?.(1_000 + AT_WORK_MOTION.ringMs)).toBe(
      1_000 + AT_WORK_MOTION.ringMs + AT_WORK_INK_PACE,
    );
  });

  it("asks nothing before its first frame, nor once disposed", async () => {
    const { pass, fx, frame } = await harness();
    expect(pass.due?.(0)).toBe(Number.POSITIVE_INFINITY);
    fx.board = boardOf([row("r1", "reading")], false);
    pass.prepare(ENCODER, frame());
    pass.dispose();
    expect(pass.due?.(1_000)).toBe(Number.POSITIVE_INFINITY);
    expect(pass.prepare(ENCODER, frame())).toBe(0);
  });
});

// ———————————————————————————————————————————————————————————————— the atlas

describe("the sticker atlas on the desk's device (GP-6c V2)", () => {
  it("is uploaded once per revision, and remade, its group with it, on a new size", async () => {
    const { pass, made, state, frame } = await harness();
    const atlases = () => made.textures.filter((t) => t.label === "host/at-work atlas");
    pass.prepare(ENCODER, frame({ now: 1_000 }));
    pass.prepare(ENCODER, frame({ now: 1_016 }));
    expect(made.textureWrites).toBe(1);
    state.revision = 2;
    pass.prepare(ENCODER, frame({ now: 1_032 }));
    expect(made.textureWrites).toBe(2);
    expect(atlases()).toHaveLength(1);
    const groups = made.groups.length;
    state.rows = 2;
    state.revision = 3;
    pass.prepare(ENCODER, frame({ now: 1_048 }));
    expect(atlases()).toHaveLength(2);
    expect(atlases()[0]?.destroyed).toBe(true);
    expect(atlases()[1]?.height).toBe(AT_WORK_ATLAS.cell * 2);
    expect(made.textureWrites).toBe(3);
    expect(made.groups.length).toBe(groups + 1);
    // the block says the atlas's rows
    expect(uniformOf(made, "frame", "atlasGrid")).toEqual([AT_WORK_ATLAS.cols, 2]);
  });
});

// ———————————————————————————————————————————————————————————————— the camera

describe("placement's camera is ICE's frameOnScreen (GP-6c V2)", () => {
  it("the placement's port and ICE's export agree number for number", () => {
    const f: MarkFrame = { cx: 123.5, cy: -40.25, hx: 77, hy: 31.5, angle: 0.7, r: 6 };
    for (const cam of [
      { x: 0, y: 0, zoom: 1 },
      { x: -310.5, y: 92.25, zoom: 0.37 },
      { x: 1_200, y: -800, zoom: 2.2 },
    ])
      expect(screenFrameOf(f, cam)).toEqual(frameOnScreen(f, cam));
  });
});

// ———————————————————————————————————————————————————————————————— the switch (GP-6e)

describe("the pass in the desk's frame, wired to the layer (GP-6e)", () => {
  it("draws nothing and asks nothing while the layer stands hidden, and a capture then draws what that frame drew", async () => {
    let hidden = false;
    const { pass, frame } = await harness({ seams: { hidden: () => hidden } });
    expect(pass.prepare(ENCODER, frame({ now: 1_000 }))).toBe(AT_WORK_ROWS.pieces + 1);
    hidden = true;
    expect(pass.prepare(ENCODER, frame({ now: 1_016 }))).toBe(0);
    expect(pass.due?.(1_016)).toBe(Number.POSITIVE_INFINITY);
    expect(pass.prepare(ENCODER, frame({ target: "capture", capture: { marks: true } }))).toBe(0);
    hidden = false;
    expect(pass.prepare(ENCODER, frame({ now: 1_032 }))).toBe(AT_WORK_ROWS.pieces + 1);
  });

  it("hands each presented frame back to the layer — its objects, its view, its clock — and never a capture", async () => {
    const seen: AtWorkPresented[] = [];
    const { pass, frame } = await harness({
      seams: {
        present: (presented) => {
          seen.push(presented);
          return false;
        },
      },
    });
    pass.prepare(ENCODER, frame({ now: 1_000 }));
    expect(seen).toHaveLength(1);
    expect(seen[0]?.now).toBe(1_000);
    expect(seen[0]?.view).toEqual({ width: VIEW.width, height: VIEW.height });
    expect(seen[0]?.hand).toBeNull();
    expect(seen[0]?.drawn.map((d) => [d.key, d.frame.cx, d.frame.cy])).toEqual([[KEY, 400, 300]]);
    pass.prepare(ENCODER, frame({ target: "capture", now: 1_000, capture: { marks: true } }));
    expect(seen).toHaveLength(1);
  });

  it("keeps asking for frames while the layer's stage draws a live star, and asks none once it does not", async () => {
    let staged = true;
    let status: "reviewing" | "asking" = "reviewing";
    const { pass, fx, frame } = await harness({
      seams: {
        sparkSeed: () => 7,
        sparkStatus: () => status,
        present: () => staged,
      },
    });
    // a spark's own run on the object, open and landed: its work does not move, so its star is a still and at rest
    fx.board = boardOf([{ ...row("s1", "open"), spark: "sp-vela0001" }]);
    pass.prepare(ENCODER, frame({ now: 1_000 }));
    pass.prepare(ENCODER, frame({ now: 20_000 }));
    expect(pass.due?.(20_000)).toBe(Number.POSITIVE_INFINITY);
    // its status moves in Chat's list: its star is live for the ambient, its frames asked while the stage draws it
    status = "asking";
    pass.prepare(ENCODER, frame({ now: 20_100 }));
    expect(pass.due?.(20_100)).toBe(20_100 + AT_WORK_PACE);
    // the stage gone (lost, or none to be had): the live star is a still, and its frames are not asked for it
    staged = false;
    pass.prepare(ENCODER, frame({ now: 20_116 }));
    expect(pass.due?.(20_116)).not.toBe(20_116 + AT_WORK_PACE);
  });

  it("steps the layer's memory, a new epoch dropping what it kept", async () => {
    const memory = atWorkMemory();
    const { pass, fx, frame } = await harness({ seams: { memory } });
    pass.prepare(ENCODER, frame());
    expect([...memory.states.keys()]).toEqual([KEY]);
    expect(memory.epoch).toBe(0);
    const kept = memory.states.get(KEY);
    fx.board = boardOf([row("r1", "open")], true, 1);
    pass.prepare(ENCODER, frame({ now: 1_016 }));
    expect(memory.epoch).toBe(1);
    // stepped afresh, never from the state the old epoch kept
    expect(memory.states.get(KEY)).not.toBe(kept);
  });

  it("counts the presented frame's draws on the smokes' witness, never a capture's", async () => {
    const { pass, frame } = await harness();
    const before = atWorkDraws();
    pass.prepare(ENCODER, frame());
    pass.draw(recordingPass([]));
    expect(atWorkDraws()).toBe(before + 1);
    pass.prepare(ENCODER, frame({ target: "capture", capture: { marks: true } }));
    pass.draw(recordingPass([]));
    expect(atWorkDraws()).toBe(before + 1);
  });
});

// ———————————————————————————————————————————————————————————————— the mask

/** WGSL's `smoothstep`. */
function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

/** The shader's `sdRoundBox`, ported. */
function sdRoundBox(px: number, py: number, bx: number, by: number, corner: number): number {
  const r = Math.min(corner, Math.min(bx, by));
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}

/** The shader's `pencilMask`, ported: 1 where the marks may lie, 0 in the band along the pencil. */
function pencilMask(px: number, py: number, pencil: AtWorkPencil, aaCss: number): number {
  const [bx0, by0, bx, by] = pencil.box;
  if (bx <= 0) return 1;
  const [c, s, corner, travel] = pencil.turn;
  const wx = px - bx0;
  const wy = py - by0;
  const d = sdRoundBox(c * wx + s * wy, -s * wx + c * wy, bx, by, corner);
  const h = 0.5 * AT_WORK_SHADER.pencilBand;
  const outer = travel + h;
  const inBand = smoothstep(-h - aaCss, -h, d) * (1 - smoothstep(outer, outer + aaCss, d));
  return 1 - inBand;
}

describe("the marks never cover the pencil (DESIGN.md §7)", () => {
  it("the port is the shader's own mask", () => {
    for (const line of [
      "let r = min(r0, min(b.x, b.y));",
      "let q = abs(p) - b + r;",
      "return min(max(q.x, q.y), 0.0) + length(max(q, vec2f(0.0))) - r;",
      "let l = vec2f(c.x * w.x + c.y * w.y, -c.y * w.x + c.x * w.y);",
      "let d = sdRoundBox(l, aw.pencilBox.zw, aw.pencilTurn.z);",
      "let h = 0.5 * PENCIL_BAND;",
      "let outer = aw.pencilTurn.w + h;",
      "let inBand = smoothstep(-h - aaCss, -h, d) * (1.0 - smoothstep(outer, outer + aaCss, d));",
    ])
      expect(AT_WORK_WGSL).toContain(line);
  });

  it("holds no ink on ICE's brackets at any point of their lock-on, where the stroke at its deepest wobble would lie", () => {
    /** the pencil's line, 1.5 px, and the stroke's deepest wobble (DESIGN.md §8 "The stroke": up to 8) */
    const PENCIL_HALF = 0.75;
    const DEEPEST = 8;
    /** at a pixel density of 2 (the shader's `aaCss`) */
    const AA = 0.75;
    const { hw, gap } = AT_WORK.stroke;
    const FRAME: MarkFrame = { cx: 400, cy: 300, hx: 120, hy: 80, angle: 0, r: 10 };
    for (const angle of [0, 0.3]) {
      const frame: MarkFrame = { ...FRAME, angle };
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      let onPencil = 0;
      let inked = 0;
      let underInk = 0;
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        // the band this frame's marks give: ICE's brackets where they stand at this point of their lock-on
        const pencil = atWorkPencilOfMarks(
          marksOf({ objects: [{ frame, style: "brackets", t, alpha: 1, knobs: false }] }),
        );
        const g = selectionGeometry(frame, t, 1);
        for (let y = -(frame.hy + 20); y <= frame.hy + 20; y += 0.5) {
          for (let x = -(frame.hx + 20); x <= frame.hx + 20; x += 0.5) {
            const line = sdRoundBox(x, y, g.X, g.Y, g.R);
            if (Math.abs(line) > PENCIL_HALF) continue;
            onPencil += 1;
            const px = frame.cx + cos * x - sin * y;
            const py = frame.cy + sin * x + cos * y;
            // sufficient: nothing of the marks lies on the pencil
            if (pencilMask(px, py, pencil, AA) !== 0) inked += 1;
            // needed: unmasked, the stroke at its deepest wobble in would lie there (zoom 1: an ink px a screen px)
            const ink = sdRoundBox(x, y, frame.hx + gap, frame.hy + gap, frame.r + gap) + DEEPEST;
            if (Math.abs(ink) <= hw) underInk += 1;
          }
        }
      }
      expect(onPencil).toBeGreaterThan(1_000);
      expect(inked).toBe(0);
      expect(underInk).toBeGreaterThan(0);
    }
  });
});
