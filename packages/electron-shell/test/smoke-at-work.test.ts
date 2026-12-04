/**
 * GP-6f (2026-12-04) — the at-work rows' judges that the lane's gates corrected (testing/smoke-at-work.ts): a reading
 * row is judged on what the pass PRESENTS (its draws and the desk's submits, at the pass's pace), never on the desk's
 * steps, which are the engine's own (ICE's loop steps on every display frame until three quiet steps in a row, and a
 * pass due again within 12.5 ms never lets it count three: 120 steps and 60 draws a second on a 120 Hz display, read in
 * smoke:canvas); and a GPU-less desk may have been asked for the pass, its door ended at once.
 */
import { describe, expect, it } from "vitest";
import {
  type AtWorkSeen,
  judgeGpuLess,
  judgeMoving,
  type RestLook,
} from "../src/testing/smoke-at-work";

const look = (over: Partial<RestLook>): RestLook => ({
  asleep: false,
  steps: 0,
  timed: 0,
  sleeps: 0,
  submits: 0,
  draws: 0,
  frames: 0,
  ...over,
});

describe("REST, then a reading row — drawn at the pass's pace", () => {
  it("passes a 120 Hz display: the desk stepped on every frame and presented every other (the gate's own read)", () => {
    const b = look({ steps: 121, submits: 61, draws: 61, frames: 61 });
    expect(judgeMoving(look({}), b, 1002)).toEqual([]);
  });

  it("passes a 60 Hz display: a step, a submit and a draw a frame", () => {
    const b = look({ steps: 60, submits: 60, draws: 60, frames: 60 });
    expect(judgeMoving(look({}), b, 1000)).toEqual([]);
  });

  it("refuses a pass that drew on every frame of a 120 Hz display, and names the draws", () => {
    const b = look({ steps: 121, submits: 121, draws: 121, frames: 121 });
    const problems = judgeMoving(look({}), b, 1002);
    expect(problems.some((p) => /the pass drew 121 time\(s\) in 1002 ms/.test(p))).toBe(true);
    expect(problems.some((p) => /the desk presented 121 frame\(s\) in 1002 ms/.test(p))).toBe(true);
  });

  it("refuses a desk that presented past the pace while the pass kept to it (something else drew)", () => {
    const b = look({ steps: 121, submits: 121, draws: 61, frames: 61 });
    const problems = judgeMoving(look({}), b, 1002);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/the desk presented 121 frame\(s\)/);
  });

  it("refuses a reading row that drew nothing", () => {
    expect(judgeMoving(look({ draws: 4 }), look({ draws: 4, steps: 9 }), 1000)).toEqual([
      "a reading row drew nothing",
    ]);
  });
});

describe("the GPU-less modes — hidden with the desk, nothing drawn", () => {
  const seen = (pass: string): AtWorkSeen => ({
    record: {
      form: "dom",
      why: null,
      pass,
      hidden: "desk",
      objects: 0,
      onScreen: 0,
      stageContexts: 0,
      frames: 0,
    },
    draws: 0,
    stageFrames: 0,
    renders: 1,
    stageContexts: 0,
    held: 0,
  });

  it("passes a desk never asked for the pass, and one asked whose door ended at once", () => {
    expect(judgeGpuLess(true, seen("unasked"), 0)).toEqual([]);
    expect(judgeGpuLess(true, seen("ended"), 0)).toEqual([]);
  });

  it("refuses a pass that stands in any other state on a desk that does not draw", () => {
    for (const pass of ["pending", "ready", "refused", "struck"])
      expect(judgeGpuLess(true, seen(pass), 0), pass).toEqual([
        `the marks' pass stood ${pass} on a desk that does not draw`,
      ]);
  });

  it("refuses a draw, a stage or anything of the layer visible", () => {
    expect(judgeGpuLess(true, { ...seen("ended"), draws: 2 }, 0)).toHaveLength(1);
    expect(judgeGpuLess(true, { ...seen("ended"), stageContexts: 1 }, 0)).toHaveLength(1);
    expect(judgeGpuLess(true, seen("ended"), 3)).toHaveLength(1);
  });
});
