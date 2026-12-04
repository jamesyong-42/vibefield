// GP-5a and GP-5a2 (2026-12-03) — spark-gpu-stills-check.mjs's renderer, the Electron main it runs. One hidden,
// offscreen window of its own (a profile under its work directory) draws each case's rows three ways, as
// spark-stills-render.cjs draws a still:
// - the vendored engine's WebGL2 (`Engine`, `{ max: 1, preserve: true }`, the page's pixel ratio set to the job's
//   scale), fed the exact rows through a stand-in buddy;
// - the kit's shipped WebGPU renderer (`src/spark-face/gpu/face-renderer.ts`, bundled by the driver);
// - the same renderer with only h11's sine the engine's (the driver's second bundle, check (b)'s variant).
// All three read back premultiplied RGBA, 8 bits a channel, top row first. The WebGPU sides draw each case alone (one
// face, one target, one frame); for the stills the shipped renderer also draws every case in ONE frame, each on a
// target of its own through its per-target slots.
//
// The job (written by the driver, never by hand): `$SPARK_GPU_WORK/job.json` = { engine: sparks.js's path, bundles:
// { shipped, engineHash }, scale, cut, slots: whether to draw the one-frame pass, watchdogMs, cases: [{ id, box,
// time, rows }] }. The answer: `$SPARK_GPU_WORK/drawn.json` = { electron, chrome, webgl, adapter, cases: [{ id,
// width, height, shipped, variant, engine }], slots: [base64 per case] }. Run alone it does nothing useful:
// `node packages/design-kit/scripts/spark-gpu-stills-check.mjs` runs it.
"use strict";

const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { app, BrowserWindow } = require("electron");

const work = process.env.SPARK_GPU_WORK;
if (!work) {
  console.error("spark gpu stills: SPARK_GPU_WORK names no job; run spark-gpu-stills-check.mjs");
  process.exit(2);
}
const job = JSON.parse(readFileSync(join(work, "job.json"), "utf8"));

// a profile of the run's own, under its work directory: never the app's, never Electron's default
app.setPath("userData", join(work, "profile"));
app.dock?.hide();
// the watchdog: a run that hangs ends itself, red
setTimeout(() => {
  console.error(`spark gpu stills: the watchdog ended the run after ${job.watchdogMs} ms`);
  app.exit(3);
}, job.watchdogMs).unref();

/** Runs in the page, serialized: sets up the engine, the device and the renderer, and installs `window.sparkRig`. */
async function installRig({ scale, cut }) {
  // the job's scale, said to the engine as the window's pixel ratio (Engine.resize reads it, capped at dprCap)
  Object.defineProperty(window, "devicePixelRatio", { configurable: true, get: () => scale });
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position: fixed; inset-block-start: 0; inset-inline-start: 0;";
  document.body.append(canvas);
  const { Engine, PALETTES } = window.Sparklings;
  const engine = new Engine(canvas, { max: 1, preserve: true, dprCap: scale });
  const gl = engine.gl;
  const glInfo = gl.getExtension("WEBGL_debug_renderer_info");
  const webgl = glInfo
    ? gl.getParameter(glInfo.UNMASKED_RENDERER_WEBGL)
    : gl.getParameter(gl.RENDERER);
  if (!navigator.gpu) throw new Error("the page has no navigator.gpu");
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("WebGPU gave no adapter");
  const device = await adapter.requestDevice();
  const errors = [];
  device.addEventListener("uncapturederror", (event) => errors.push(event.error.message));
  const FORMAT = "rgba8unorm";
  // the shipped renderer, and (b)'s variant (h11 with the engine's own sin), on the same device
  const shipped = await window.SparkFaceGpu.createSparkFaceGpu(device, FORMAT, PALETTES);
  const variant = await window.SparkFaceGpuEngineHash.createSparkFaceGpu(device, FORMAT, PALETTES);

  const base64 = (bytes) => {
    let text = "";
    for (let at = 0; at < bytes.length; at += 0x8000)
      text += String.fromCharCode.apply(null, bytes.subarray(at, at + 0x8000));
    return btoa(text);
  };
  const side = (box) => Math.round(box * scale);

  /** Draws `list` with `faces` in ONE frame: one write, then each case on a target of its own; returns each picture's
   * bytes. */
  async function drawGpu(faces, list) {
    const rows = new Float32Array(list.length * 128);
    for (const [index, face] of list.entries()) rows.set(face.rows, index * 128);
    faces.write(rows, list.length);
    const encoder = device.createCommandEncoder();
    const reads = list.map((face, index) => {
      const size = side(face.box);
      const texture = device.createTexture({
        size: [size, size],
        format: FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      });
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: texture.createView(),
            loadOp: "clear",
            storeOp: "store",
            clearValue: [0, 0, 0, 0],
          },
        ],
      });
      faces.draw(
        pass,
        { width: face.box, height: face.box, ratio: scale, time: face.time, cut, shadow: false },
        index,
        1,
      );
      pass.end();
      const bytesPerRow = Math.ceil((size * 4) / 256) * 256;
      const buffer = device.createBuffer({
        size: bytesPerRow * size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, [size, size]);
      return { texture, buffer, size, bytesPerRow };
    });
    device.queue.submit([encoder.finish()]);
    const out = [];
    for (const { texture, buffer, size, bytesPerRow } of reads) {
      await buffer.mapAsync(GPUMapMode.READ);
      const padded = new Uint8Array(buffer.getMappedRange());
      const bytes = new Uint8Array(size * size * 4);
      for (let y = 0; y < size; y++)
        bytes.set(padded.subarray(y * bytesPerRow, y * bytesPerRow + size * 4), y * size * 4);
      buffer.unmap();
      buffer.destroy();
      texture.destroy();
      out.push({ width: size, height: size, bytes: base64(bytes) });
    }
    if (errors.length > 0) throw new Error(`WebGPU: ${errors.join("; ")}`);
    return out;
  }

  /** The engine's own draw of one case: a stand-in buddy that writes the case's rows, `render(time)`, readPixels. */
  function drawEngine(face) {
    canvas.style.inlineSize = `${face.box}px`;
    canvas.style.blockSize = `${face.box}px`;
    engine.resize();
    engine.clear();
    engine.data.fill(0);
    // Engine.render calls a buddy's update and write and reads hidden, dead and y (sparks.js :1174–1177)
    engine.add({
      y: face.rows[1],
      hidden: false,
      dead: false,
      update() {},
      write(data, offset) {
        data.set(face.rows, offset);
      },
    });
    engine.render(face.time);
    const width = canvas.width;
    const height = canvas.height;
    const upward = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, upward);
    const bytes = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++)
      bytes.set(
        upward.subarray((height - 1 - y) * width * 4, (height - y) * width * 4),
        y * width * 4,
      );
    engine.clear();
    return { width, height, bytes: base64(bytes) };
  }

  window.sparkRig = {
    async one(face) {
      const [ours] = await drawGpu(shipped, [face]);
      const [theirs] = await drawGpu(variant, [face]);
      const drawn = drawEngine(face);
      return {
        width: ours.width,
        height: ours.height,
        shipped: ours.bytes,
        variant: theirs.bytes,
        engine: drawn,
      };
    },
    async slots(list) {
      return (await drawGpu(shipped, list)).map((picture) => picture.bytes);
    },
  };
  const info = adapter.info ?? {};
  return {
    webgl,
    adapter: {
      vendor: info.vendor,
      architecture: info.architecture,
      device: info.device,
      description: info.description,
    },
  };
}

async function main() {
  await app.whenReady();
  const page = new BrowserWindow({
    show: false,
    width: 640,
    height: 640,
    webPreferences: {
      offscreen: true,
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  // a file page: a secure context, which WebGPU asks for
  const html = join(work, "page.html");
  writeFileSync(html, "<!doctype html><meta charset=utf-8><body style=margin:0></body>");
  await page.loadFile(html);
  const run = (code) => page.webContents.executeJavaScript(code);
  // the vendored engine as the window loads it (one IIFE that sets window.Sparklings), then the renderer's bundle
  await run(readFileSync(job.engine, "utf8"));
  await run(readFileSync(job.bundles.shipped, "utf8"));
  await run(readFileSync(job.bundles.engineHash, "utf8"));
  const host = await run(`(${installRig})(${JSON.stringify({ scale: job.scale, cut: job.cut })})`);
  const cases = [];
  for (const face of job.cases) {
    const drawn = await run(`window.sparkRig.one(${JSON.stringify(face)})`);
    cases.push({ id: face.id, ...drawn });
  }
  const slots = job.slots ? await run(`window.sparkRig.slots(${JSON.stringify(job.cases)})`) : [];
  writeFileSync(
    join(work, "drawn.json"),
    JSON.stringify({
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      ...host,
      cases,
      slots,
    }),
  );
}

main().then(
  () => app.exit(0),
  (error) => {
    console.error(`spark gpu stills: ${error?.stack ?? error}`);
    app.exit(1);
  },
);
