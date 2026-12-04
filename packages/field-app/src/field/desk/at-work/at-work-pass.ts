import type { Entity } from "@vibecook/ice";
import {
  type HostFrame,
  type HostPass,
  type HostPassProgram,
  MARKS,
  selectionGeometry,
} from "@vibecook/ice/desk";
import {
  bindGroup,
  bindLayout,
  compile,
  compose,
  renderPipeline,
  storageBuffer,
  uniformBuffer,
} from "@vibecook/ice/desk/engine";
import type { MarkFrame, MatPass } from "@vibecook/ice/desk/kit";
import type { SparkId } from "@vibefield/contracts";
import type { SparkStatus } from "@vibefield/design-kit/spark-face";
import { AT_WORK_ATLAS, type AtWorkAtlas } from "./at-work-atlas";
import type { AtWorkInks } from "./at-work-ink";
import {
  AT_WORK_GL,
  type AtWorkMemory,
  atWorkCellsOf,
  atWorkFocusFading,
  atWorkOnScreen,
  atWorkWithoutStage,
  packAtWork,
  stepAtWorkPlaced,
} from "./at-work-layer";
import { atWorkBoardWake, type ScreenFrame } from "./at-work-model";
import { type AtWorkDeskReads, atWorkHandFrame, placeAtWork } from "./at-work-reflector";
import {
  AT_WORK_NO_PENCIL,
  AT_WORK_ROWS,
  type AtWorkPencil,
  type AtWorkShaderColours,
  atWorkHandUniforms,
  atWorkLight,
} from "./at-work-shader";
import type { AtWorkDrawnObject } from "./at-work-shape";
import type { AtWorkBoard } from "./at-work-store";
import { AT_WORK_BINDING, AtWorkUniforms, atWorkShader } from "./at-work-wgsl";

// THE AT-WORK MARKS AS A HOST'S PASS IN ICE'S FRAME (GP-6c V2, 2026-12-03; ICE petition I63; DESIGN.md §8 "At work on
// the mat", §5 "The ink's light"). The program the desk's `hostPass` takes: the marks drawn inside ICE's own frame, on
// ICE's device, over every object, the live insides and the rulers and under ICE's marks and the drawer, lit by the
// mat's own light (`at-work-wgsl.ts`). NOT WIRED YET: the overlay (`at-work-layer.ts`) still draws the product's marks,
// and the next slice (V3) switches the layer over to this pass and retires its WebGL2 path; until then two shaders stand.
//
// EACH FRAME (`prepare`, the `frame` target): every marked object is placed from the frame itself — its silhouette as
// the desk drew it (`HostFrame.frameOf`, world units) through THIS target's camera (`HostFrame.view`), by the reflector's
// own `placeAtWork` over the frame's reads — stepped as the overlay steps it (`stepAtWorkPlaced`, the layer's step, one
// function), packed by the layer's `packAtWork` unchanged into a storage buffer, the atlas's cells uploaded on a new
// revision (a new texture on a new size), the theme's light and the root's colours into the marks' own block, the
// pencil's band from the desk's own marks laid over the pass this frame (`atWorkPencilOfMarks`, ICE's
// `selectionGeometry`). It draws one instanced draw of 4-vertex strips: per object a band of eight quads, one quad a
// seat. What the frame does not carry is the desk's reads (the reflector's): key → entity, the hand on an object, its
// fade, and the object in hand with where the hand draws it (ICE's `frameOf` answers the root's records alone, so the
// object in hand is framed by its own reads, as the overlay frames it).
//
// THE TARGETS. `frame` steps and draws; `capture` draws the last frame again, never stepping (its clock is the presented
// frame's), and nothing at all when the capture asks for no marks (`capture.marks === false`, "Send to…"'s still) — a
// still (`createStill`), which presents no frame first, is stepped once at its own clock. `copy` and `hand` draw nothing
// (the hand's cover inside ICE is V6). Each target keeps its own uniform block, rows buffer and bind group, as ICE's
// hazard asks (a held frame prepares several targets before one submit).
//
// SLEEP AND WAKE (DESIGN.md §6 M5). `due` is the marks' own: while one on screen moves (or a focus fades) the next
// frame `0.75 × (1000 / 60)` after the one drawn, so the desk draws about 60 a second whatever the display; at rest the
// next timed change (the needs-you ring, a chip's end, a bud), else Infinity — a still mark costs no frame. What moves
// outside a frame (a row, a status, the tokens, a bake) is the caller's `door.wake()` (V3).

/** GP-6c (2026-12-03): the pass's own numbers. */
export const AT_WORK_PASS = {
  /** its name on the desk: its pipeline is `host/at-work`, its faults are said under it */
  name: "at-work",
  label: "host/at-work",
  /** a moving mark asks the desk for about this many frames a second (GP-1's pace) */
  perSecond: 60,
  /** …the next at this share of the period after the last, so a 120 Hz display draws every second vsync */
  lead: 0.75,
} as const;

/** GP-6c: how long after a frame a moving mark asks for the next, ms: `0.75 × (1000 / 60)`, 12.5. */
export const AT_WORK_PACE = AT_WORK_PASS.lead * (1000 / AT_WORK_PASS.perSecond);

/** What the pass reads beyond the frame: the overlay's seams, as parameters (a unit drives it on a fake device). */
export interface AtWorkPassSeams {
  /** the board the desk shows: the store's, for the mounted desk's document */
  readonly board: () => AtWorkBoard;
  /** the desk's reads the frame does not carry (the reflector's `deskReadsOf`): key → entity, the hand on an object,
   * its fade, what is in hand or flying home and where the hand draws it, and an object's own frame where the frame
   * answers none (the object in hand) */
  readonly reads: Omit<AtWorkDeskReads, "camera" | "selection">;
  /** the inks and the shader's colours, read off the root's tokens outside the desk's frame; null while unspelled: the
   * pass draws nothing (the DOM form is the caller's) */
  readonly inks: () => AtWorkInks | null;
  readonly colours: () => AtWorkShaderColours | null;
  /** the window's sticker atlas (it bakes on the CPU; a window that can bake none draws nothing here) */
  readonly atlas: AtWorkAtlas;
  /** a spark's face seed and its status as Chat's list holds them, or null while it holds none */
  readonly sparkSeed: (spark: SparkId) => number | null;
  readonly sparkStatus: (spark: SparkId) => SparkStatus | null;
  readonly reducedMotion: () => boolean;
}

type MarksInput = NonNullable<HostFrame["marks"]>;
type MarkObject = MarksInput["objects"][number];

/** The pencil's band round a frame on screen at lock-on `t`, presence `alpha`: ICE's own geometry, its box turned with
 * the frame, nothing kept further out (the brackets stand where they are drawn this frame). */
function pencilAround(f: MarkFrame, t: number, alpha: number): AtWorkPencil {
  const g = selectionGeometry(f, t, alpha);
  return { box: [f.cx, f.cy, g.X, g.Y], turn: [Math.cos(f.angle), Math.sin(f.angle), g.R, 0] };
}

/** GP-6c (2026-12-03): where the marks keep off the pencil this frame, read from the desk's marks as the marks pass lays
 * them over the host (`HostFrame.marks`): several's union, else the sole selection's brackets most present (a
 * selection moving on fades its last out as the next locks on), each at its lock-on's progress through ICE's
 * `selectionGeometry` — the band the overlay kept the whole arrival wide (its `√2` guess) and copied ICE's numbers for.
 * None where no marks are drawn (a held frame, a still). PURE. */
export function atWorkPencilOfMarks(marks: HostFrame["marks"]): AtWorkPencil {
  if (marks === undefined) return AT_WORK_NO_PENCIL;
  const union = marks.union;
  if (union !== null && union.alpha > 0.001) {
    // ICE's union (marks/layout.ts `union`): the members' box grown to the union's gap, square to the mat, its corner
    const grow = MARKS.union.gap - MARKS.select.gap;
    const { x0, y0, x1, y1 } = union.box;
    const frame: MarkFrame = {
      cx: (x0 + x1) / 2,
      cy: (y0 + y1) / 2,
      hx: (x1 - x0) / 2 + grow,
      hy: (y1 - y0) / 2 + grow,
      angle: 0,
      r: MARKS.union.radius,
    };
    return pencilAround(frame, union.t, union.alpha);
  }
  let sole: MarkObject | null = null;
  for (const o of marks.objects) {
    if (o.style !== "brackets" || o.alpha <= 0.001) continue;
    if (sole === null || o.alpha > sole.alpha) sole = o;
  }
  return sole === null ? AT_WORK_NO_PENCIL : pencilAround(sole.frame, sole.t, sole.alpha);
}

/** One target's own GPU state: its block, its rows, its group (made over the mat's assets and the atlas's texture). */
interface Slot {
  readonly uniforms: GPUBuffer;
  readonly rows: GPUBuffer;
  group: GPUBindGroup | null;
  assets: number;
  atlas: GPUTexture | null;
  count: number;
}

/** The last frame the pass stepped: what a capture draws again. */
interface Stepped {
  readonly drawn: readonly AtWorkDrawnObject[];
  readonly hand: ScreenFrame | null;
}

const PREMULTIPLIED: GPUBlendState = {
  color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
};

const NO_SELECTION: readonly Entity[] = [];

/** GP-6c V2 (2026-12-03): the at-work marks as a host's pass — handed to `DeskLayerHandle.hostPass` (V3) or to a still
 * (`createStill({ hostPasses })`). */
export function atWorkHostPass(seams: AtWorkPassSeams): HostPassProgram {
  return {
    name: AT_WORK_PASS.name,
    create: (device, format, mat) => createAtWorkPass(device, format, mat, seams),
  };
}

async function createAtWorkPass(
  device: GPUDevice,
  format: GPUTextureFormat,
  mat: MatPass,
  seams: AtWorkPassSeams,
): Promise<HostPass> {
  const label = AT_WORK_PASS.label;
  const B = AT_WORK_BINDING;
  const layout = bindLayout(
    device,
    [
      { binding: B.view, stages: ["fragment"], buffer: "uniform" },
      { binding: B.gobo, stages: ["fragment"], texture: "float" },
      { binding: B.goboSampler, stages: ["fragment"], sampler: "filtering" },
      { binding: B.noise, stages: ["fragment"], texture: "float" },
      { binding: B.noiseSampler, stages: ["fragment"], sampler: "filtering" },
      { binding: B.uniforms, stages: ["vertex", "fragment"], buffer: "uniform" },
      { binding: B.rows, stages: ["vertex", "fragment"], buffer: "read-only-storage" },
      { binding: B.atlas, stages: ["fragment"], texture: "float" },
      { binding: B.atlasSampler, stages: ["fragment"], sampler: "filtering" },
    ],
    label,
  );
  const module = await compile(device, compose(atWorkShader()));
  const pipeline = await renderPipeline(device, {
    label,
    layout: device.createPipelineLayout({ label, bindGroupLayouts: [layout] }),
    module,
    format,
    // premultiplied, as the overlay's context: ink, foil, paper and shadow as colour with alpha, the light added
    blend: PREMULTIPLIED,
    // the GLSL's own draw: four vertices an instance, a strip
    topology: "triangle-strip",
  });
  const linear = (name: string, repeat: boolean): GPUSampler =>
    device.createSampler({
      label: `${label} ${name}`,
      magFilter: "linear",
      minFilter: "linear",
      addressModeU: repeat ? "repeat" : "clamp-to-edge",
      addressModeV: repeat ? "repeat" : "clamp-to-edge",
    });
  const goboSampler = linear("gobo", false);
  const noiseSampler = linear("noise", true);
  const atlasSampler = linear("atlas", false);
  /** the rows' storage, the most a draw writes (`AT_WORK_GL.rows` records), made once a target */
  const rowsBytes = AT_WORK_ROWS.texels * AT_WORK_GL.rows * 16;
  const slotOf = (target: string): Slot => ({
    uniforms: uniformBuffer(device, AtWorkUniforms.size, `${label} ${target} uniforms`),
    rows: storageBuffer(device, rowsBytes, `${label} ${target} rows`),
    group: null,
    assets: -1,
    atlas: null,
    count: 0,
  });
  const slots = { frame: slotOf("frame"), capture: slotOf("capture") };
  const uniforms = AtWorkUniforms.alloc();
  /** the rows' one CPU buffer, written in place each frame (queue writes copy it as they are made) */
  const rowsData = new Float32Array(AT_WORK_ROWS.texels * AT_WORK_GL.rows * 4);
  const memory: AtWorkMemory = { states: new Map(), focus: new Map(), levels: new Map() };
  let epoch = -1;
  let atlas: GPUTexture | null = null;
  let atlasRevision = -1;
  let last: Stepped | null = null;
  let current: Slot | null = null;
  let next = Number.POSITIVE_INFINITY;
  let disposed = false;

  /** This frame's step: every marked object placed from the frame, stepped as the overlay steps it. */
  const step = (frame: HostFrame, inks: AtWorkInks): Stepped => {
    const board = seams.board();
    if (board.epoch !== epoch) {
      // a clear: what was drawn is dropped at once, with no leaving (the store's `epoch`)
      epoch = board.epoch;
      memory.states.clear();
      memory.focus.clear();
      memory.levels.clear();
    }
    const r = seams.reads;
    const camera = { x: frame.view.camX, y: frame.view.camY, zoom: frame.view.zoom };
    // the reflector's reads over THIS frame: the frames the desk drew and its camera; the hand and the rest the desk's
    const reads: AtWorkDeskReads = {
      resolve: (key) => r.resolve(key),
      worldFrame: (e) => frame.frameOf(e) ?? r.worldFrame(e),
      heldFrame: (e, world) => r.heldFrame(e, world),
      handOn: (e) => r.handOn(e),
      inHand: () => r.inHand(),
      carried: () => r.carried(),
      fade: (e) => r.fade(e),
      camera: () => camera,
      selection: () => NO_SELECTION,
    };
    const keys = new Set<string>(board.objects.keys());
    for (const key of memory.states.keys()) keys.add(key);
    const hand = atWorkHandFrame(reads);
    const { drawn } = stepAtWorkPlaced(
      memory,
      { board, placed: placeAtWork(keys, reads), zoom: camera.zoom, hand },
      frame.now,
      { still: seams.reducedMotion(), focusStill: false, inks, sparkStatus: seams.sparkStatus },
    );
    return { drawn, hand };
  };

  /** When the marks on screen next need a frame, after one drawn at `now`. */
  const dueAfter = (shown: readonly AtWorkDrawnObject[], now: number): number => {
    if (shown.length === 0) return Number.POSITIVE_INFINITY;
    const on = shown.flatMap((d) => {
      const state = memory.states.get(d.key);
      // the pass draws no live star's stage: every star it steps is a still
      return state === undefined ? [] : [atWorkWithoutStage(state)];
    });
    const wake = atWorkBoardWake(on, now);
    if (wake.raf || shown.some((d) => atWorkFocusFading(memory.focus, d.key, now)))
      return now + AT_WORK_PACE;
    return wake.at ?? Number.POSITIVE_INFINITY;
  };

  /** The atlas's texture as the window has baked it: a new one on a new size, its texels uploaded on a new revision. */
  const atlasTexture = (): { texture: GPUTexture; rows: number } => {
    const texels = seams.atlas.texels();
    if (atlas === null || atlas.width !== texels.width || atlas.height !== texels.height) {
      // the old one is bound by no unsubmitted draw: only the frame and the capture draw, each in a submit of its own
      atlas?.destroy();
      atlas = device.createTexture({
        label: `${label} atlas`,
        size: [texels.width, texels.height],
        format: "rg8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      atlasRevision = -1;
    }
    if (texels.revision !== atlasRevision) {
      // RG8, row 0 at the top (the atlas's own layout), uploaded whole when a cell is added
      device.queue.writeTexture(
        { texture: atlas },
        texels.data,
        { bytesPerRow: texels.width * 2, rowsPerImage: texels.height },
        [texels.width, texels.height],
      );
      atlasRevision = texels.revision;
    }
    return { texture: atlas, rows: texels.height / AT_WORK_ATLAS.cell };
  };

  const pass: HostPass = {
    prepare(_encoder, frame) {
      current = null;
      if (disposed) return 0;
      // the held desk's copy and the hand's own target carry no marks yet (the hand's cover inside ICE is V6)
      if (frame.target !== "frame" && frame.target !== "capture") return 0;
      const presented = frame.target === "frame";
      const inks = seams.inks();
      const colours = seams.colours();
      if (inks === null || colours === null || !seams.atlas.canBake()) {
        if (presented) next = Number.POSITIVE_INFINITY;
        return 0;
      }
      // "Send to…"'s still: a mark about who works is never the object's
      if (frame.capture?.marks === false) return 0;
      // a capture draws the presented frame again, never stepping; a still, which presents none first, is stepped once
      if (presented || last === null) last = step(frame, inks);
      const view = { width: frame.view.width, height: frame.view.height };
      const shown = last.drawn.filter((d) => atWorkOnScreen(d.frame, d.marks, view));
      if (presented) next = dueAfter(shown, frame.now);
      // the cells first (a first sight bakes a mark), then the texels
      const packed = packAtWork(shown, atWorkCellsOf(seams.atlas, seams.sparkSeed), rowsData);
      if (packed.instances === 0) return 0;
      const slot = slots[frame.target];
      device.queue.writeBuffer(slot.rows, 0, packed.data, 0, packed.width * packed.height * 4);
      const atlasNow = atlasTexture();
      const light = atWorkLight(frame.light);
      const pencil = atWorkPencilOfMarks(frame.marks);
      const hand = atWorkHandUniforms(last.hand);
      uniforms.set({
        view: [view.width, view.height, frame.view.dpr, 0],
        camera: [frame.view.camX, frame.view.camY, frame.view.zoom, 0],
        // the night alone: the mat's own light is read where each mark lies, never the overlay's constant
        light: [light.light[0], 0, 0, 0],
        moonlight: light.moonlight,
        moon: light.moon,
        rod: light.rod,
        eigen: light.eigengrau,
        print: colours.print,
        castDay: colours.cast,
        castNight: colours.castNight,
        paper: colours.paper,
        cut: [...colours.cut.rgb, colours.cut.alpha],
        pencilBox: pencil.box,
        pencilTurn: pencil.turn,
        handBox: hand.box,
        handTurn: hand.turn,
        atlasGrid: [AT_WORK_ATLAS.cols, atlasNow.rows],
        objects: packed.objects,
        seats: packed.seats,
        firstSeat: packed.firstSeat,
      });
      device.queue.writeBuffer(slot.uniforms, 0, uniforms.view());
      if (
        slot.group === null ||
        slot.assets !== mat.assetVersion ||
        slot.atlas !== atlasNow.texture
      ) {
        slot.group = bindGroup(
          device,
          layout,
          [
            mat.view,
            mat.silhouette,
            goboSampler,
            mat.noiseTexture.createView(),
            noiseSampler,
            slot.uniforms,
            slot.rows,
            atlasNow.texture.createView(),
            atlasSampler,
          ],
          `${label} ${frame.target}`,
        );
        slot.assets = mat.assetVersion;
        slot.atlas = atlasNow.texture;
      }
      slot.count = packed.instances;
      current = slot;
      return packed.instances;
    },
    draw(target) {
      const slot = current;
      if (slot === null || slot.group === null || slot.count === 0) return;
      target.setPipeline(pipeline);
      target.setBindGroup(0, slot.group);
      target.draw(4, slot.count);
    },
    due: () => next,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const slot of Object.values(slots)) {
        slot.uniforms.destroy();
        slot.rows.destroy();
      }
      atlas?.destroy();
      atlas = null;
      current = null;
      next = Number.POSITIVE_INFINITY;
    },
  };
  return pass;
}
