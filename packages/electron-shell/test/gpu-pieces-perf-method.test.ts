/**
 * HOW THE GPU PIECES' LAB READS ITS RUNS (GP-0, 2026-12-03) — `scripts/perf-gpu-pieces-method.mjs`, the pure half of
 * `perf-gpu-pieces.mjs`: a launch's raw reads made per-second figures, the order a round launches its arms in, and
 * the paired reading (the effect B − A against the null arm A′ − A) that decides whether a row says anything.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { script } from "./godview-perf-runs";

type Arm = Record<string, number>;
interface Row {
  key: string;
  base: number | null;
  change: number | null;
  effect: number | null;
  nullArm: number | null;
  spread: number | null;
  clear: boolean;
}
interface Method {
  GPU_PIECES_METRICS: readonly (readonly [string, string, string, number])[];
  median(values: number[]): number | null;
  roundOrder(round: number): string[];
  sceneRows(rounds: { a?: Arm | null; b?: Arm | null; a2?: Arm | null }[]): Row[];
  sceneTable(scene: string, rows: Row[]): string;
  launchMetrics(raw: unknown): Arm;
}

let method: Method;
beforeAll(async () => {
  method = await script<Method>("perf-gpu-pieces-method.mjs");
});

const rowOf = (rows: Row[], key: string): Row => {
  const row = rows.find((each) => each.key === key);
  if (row === undefined) throw new Error(`no row ${key}`);
  return row;
};

describe("a launch's raw reads become figures over its span", () => {
  it("says the main thread's work a second, the frames a second, and only the canvases that are shown", () => {
    const metrics = method.launchMetrics({
      seconds: 4,
      before: {
        TaskDuration: 1,
        ScriptDuration: 0.5,
        LayoutDuration: 0.1,
        RecalcStyleDuration: 0.1,
      },
      after: {
        TaskDuration: 1.2,
        ScriptDuration: 0.58,
        LayoutDuration: 0.12,
        RecalcStyleDuration: 0.14,
      },
      cpu: { renderer: 5, gpu: 12 },
      frameIntervals: Array.from({ length: 240 }, (_, index) => (index === 239 ? 40 : 16.7)),
      canvases: [
        { width: 2000, height: 1000, shown: true },
        { width: 4000, height: 4000, shown: false },
      ],
    });
    expect(metrics["taskMs"]).toBeCloseTo(50);
    expect(metrics["scriptMs"]).toBeCloseTo(20);
    expect(metrics["layoutStyleMs"]).toBeCloseTo(15);
    expect(metrics["rendererCpu"]).toBe(5);
    expect(metrics["gpuCpu"]).toBe(12);
    expect(metrics["framesPerSecond"]).toBe(60);
    expect(metrics["frameP95Ms"]).toBeCloseTo(16.7);
    expect(metrics["canvases"]).toBe(1);
    expect(metrics["canvasMegapixels"]).toBe(2);
  });
});

describe("a round launches the change between two launches of its base", () => {
  it("turns the order each round, the change always in the middle", () => {
    expect(method.roundOrder(1)).toEqual(["a", "b", "a2"]);
    expect(method.roundOrder(2)).toEqual(["a2", "b", "a"]);
    expect(method.roundOrder(3)).toEqual(["a", "b", "a2"]);
  });
});

describe("a scene's rows are read paired, against the null arm", () => {
  const round = (a: number, b: number, a2: number) => ({
    a: { taskMs: a },
    b: { taskMs: b },
    a2: { taskMs: a2 },
  });

  it("calls an effect clear only when it is larger than the base differs from itself", () => {
    const rows = method.sceneRows([round(30, 20, 31), round(32, 21, 30), round(29, 20, 30)]);
    const task = rowOf(rows, "taskMs");
    expect(task.base).toBe(30);
    expect(task.change).toBe(20);
    expect(task.effect).toBe(-10);
    expect(task.spread).toBe(2);
    expect(task.clear).toBe(true);
  });

  it("calls a change the size of the weather inside the null arm", () => {
    const rows = method.sceneRows([round(30, 31, 33), round(32, 31, 29), round(29, 30, 31)]);
    const task = rowOf(rows, "taskMs");
    expect(task.effect).toBe(1);
    expect(task.spread).toBe(3);
    expect(task.clear).toBe(false);
  });

  it("pairs by round: a round whose arm gave no answer is left out of that pairing, never read as zero", () => {
    const rows = method.sceneRows([
      round(30, 20, 30),
      { a: { taskMs: 31 }, b: null, a2: { taskMs: 31 } },
    ]);
    const task = rowOf(rows, "taskMs");
    expect(task.effect).toBe(-10);
    expect(task.nullArm).toBe(0);
  });

  it("says a metric no launch reported as not read", () => {
    const rows = method.sceneRows([round(30, 20, 30)]);
    const gpu = rowOf(rows, "gpuCpu");
    expect(gpu.effect).toBeNull();
    expect(gpu.clear).toBe(false);
    expect(method.sceneTable("chat", rows)).toContain(
      "| GPU process | — % of a core | — % of a core | — | — | not read |",
    );
  });

  it("writes one table row a metric, in the metrics' own order", () => {
    const table = method.sceneTable(
      "chat",
      method.sceneRows([round(30, 20, 31), round(32, 21, 30)]),
    );
    const body = table.split("\n").slice(4);
    expect(body).toHaveLength(method.GPU_PIECES_METRICS.length);
    expect(body[0]).toContain(
      "| main thread, all tasks | 31.0 ms/s | 20.5 ms/s | -10.5 (-34%) | 2.0 | clear of the null arm |",
    );
  });
});

describe("the middle of a list", () => {
  it("is the middle value, the mean of the two middles, and nothing for none", () => {
    expect(method.median([3, 1, 2])).toBe(2);
    expect(method.median([4, 1, 2, 3])).toBe(2.5);
    expect(method.median([])).toBeNull();
    expect(method.median([Number.NaN, 5])).toBe(5);
  });
});
