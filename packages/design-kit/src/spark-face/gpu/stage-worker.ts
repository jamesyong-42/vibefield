/// <reference types="@webgpu/types" />
import type { Sparklings } from "../engine";
import { createSparkFaceGpu } from "./face-renderer";
import { createStageCore, type SparkStageCore } from "./stage-core";
import type { StageFromWorker, StageToWorker } from "./stage-protocol";

// GP-5b (2026-12-03) — THE FACES' WORKER (DESIGN.md §2.10): one a window, made by the page's client on the first face
// that needs it. It loads the vendored engine for its CPU side (the faces' Buddy, their DNA, their motions; its WebGL2
// `Engine` is never made here), opens ONE low-power WebGPU device, builds the face's pipeline for the canvases' format,
// and hands all of it to the stage (`stage-core.ts`), which does the work. The frame is the worker's own
// requestAnimationFrame, asked for only while a live face is on screen. Words that come before the device is ready
// wait, in order. Anything that keeps the faces from drawing here is said once (`refused`) and the worker ends; a lost
// device is said (`lost`) and the worker ends, and the page makes the faces again on a new one.

const scope = globalThis as unknown as {
  window?: unknown;
  Sparklings?: Sparklings;
  onmessage: ((event: MessageEvent<StageToWorker>) => void) | null;
  postMessage(message: StageFromWorker): void;
  requestAnimationFrame(callback: (now: number) => void): number;
  close(): void;
};

// sparks.js is an IIFE that writes `window.Sparklings` and reads `window` nowhere else as it loads: here, the worker's
// own scope is its window
scope.window = scope;

const post = (message: StageFromWorker): void => scope.postMessage(message);

const waiting: StageToWorker[] = [];
let core: SparkStageCore | null = null;
scope.onmessage = ({ data }) => {
  if (core) core.receive(data);
  else waiting.push(data);
};

let asked = false;
const tick = (now: number): void => {
  asked = false;
  if (core?.frame(now)) wake();
};
function wake(): void {
  if (asked) return;
  asked = true;
  scope.requestAnimationFrame(tick);
}

async function start(): Promise<void> {
  if (!navigator.gpu) throw new Error("this window has no WebGPU in a worker");
  await import("../vendor/sparks.js");
  const engine = scope.Sparklings;
  if (!engine) throw new Error("the spark engine loaded but set no Sparklings");
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "low-power" });
  if (!adapter) throw new Error("WebGPU gave no adapter");
  const device = await adapter.requestDevice();
  const format = navigator.gpu.getPreferredCanvasFormat();
  const gpu = await createSparkFaceGpu(device, format, engine.PALETTES);
  void device.lost.then((info) => {
    post({ type: "lost", why: info.message || info.reason });
    scope.close();
  });
  const made = createStageCore({
    engine,
    gpu,
    device,
    format,
    canvas: (width, height) => new OffscreenCanvas(width, height),
    post,
    wake,
  });
  core = made;
  post({ type: "ready" });
  for (const message of waiting.splice(0)) made.receive(message);
}

start().catch((error: unknown) => {
  post({ type: "refused", why: error instanceof Error ? error.message : String(error) });
  scope.close();
});
