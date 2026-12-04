// GP-5a and GP-5a2 (2026-12-03) — spark-gpu-stills-check.mjs's renderer, the Electron main it runs. One hidden,
// offscreen window of its own (a profile under its work directory) draws each case's rows three ways, as
// spark-stills-render.cjs draws a still:
// - the vendored engine's WebGL2 (`Engine`, `{ max: 1, preserve: true }`, the page's pixel ratio set to the job's
//   scale), fed the exact rows through a stand-in buddy;
// - the kit's shipped WebGPU renderer (`src/spark-face/gpu/face-renderer.ts`, bundled by the driver);
// - the same renderer with only h11's line the engine's (the driver's second bundle, check (b)'s variant).
// All three read back premultiplied RGBA, 8 bits a channel, top row first. The WebGPU sides draw each case alone (one
// face, one target, one frame); for the stills the shipped renderer also draws every case in ONE frame, each on a
// target of its own through its per-target slots.
// GP-5b, the worker run (`mode: "worker"`): the page also takes the faces' client (`stage-client.ts`, bundled as
// `window.SparkStageRig`) with the window's own env but for the worker's maker, which makes the faces' worker from the
// job's worker bundle. Three live faces are mounted on canvases of their own and shown; once the client says ready
// and a second has passed, the page is captured and each canvas's pixels that are not the bare page are counted.
// Then the 58 stills are asked of the client (its PNGs) and each case is drawn alone by the shipped renderer here.
//
// The job (written by the driver, never by hand): `$SPARK_GPU_WORK/job.json` = { engine: sparks.js's path, bundles:
// { shipped, engineHash }, scale, cut, slots: whether to draw the one-frame pass, watchdogMs, cases: [{ id, box,
// time, rows }] }. The answer: `$SPARK_GPU_WORK/drawn.json` = { electron, chrome, webgl, adapter, cases: [{ id,
// width, height, shipped, variant, engine }], slots: [base64 per case] }. The worker run's job adds `mode`, the
// `client` and `worker` bundles and `live` (the faces); its answer is { electron, chrome, webgl, adapter, format,
// worker: { pictures: [base64 PNG or null per case], said, live: { state, rects, lit } }, direct: [{ width, height,
// bytes } per case] }. Run alone it does nothing useful:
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
async function installRig({ scale, cut, worker }) {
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
  // the shipped renderer, and (b)'s variant (h11 the engine's own line), on the same device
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
    async direct(face) {
      const [ours] = await drawGpu(shipped, [face]);
      return ours;
    },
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
  if (worker) {
    // GP-5b: the product's client, the window's own env but for the worker's maker
    const url = URL.createObjectURL(new Blob([worker], { type: "text/javascript" }));
    const { createSparkStageClient, sparkStageWindowEnv } = window.SparkStageRig;
    const said = [];
    const client = createSparkStageClient({
      ...sparkStageWindowEnv(),
      worker: () => new Worker(url, { type: "module" }),
      log: (event, message) => said.push(`${event}: ${message}`),
    });
    const ready = () =>
      new Promise((resolve, reject) => {
        const look = () => {
          const { phase } = client.state();
          if (phase === "ready") resolve();
          else if (phase === "flat") reject(new Error(`the faces are flat: ${said.join("; ")}`));
        };
        client.subscribe(look);
        look();
      });
    window.sparkRig.worker = {
      async live(faces) {
        let left = 16;
        const canvases = faces.map((face) => {
          const side = face.size * 1.5;
          const canvas = document.createElement("canvas");
          canvas.style.cssText = `position: fixed; inset-block-start: 16px; inset-inline-start: ${left}px; inline-size: ${side}px; block-size: ${side}px;`;
          left += side + 16;
          document.body.append(canvas);
          const handle = client.mountFace(canvas, face);
          if (!handle) throw new Error(`the client would not mount the face of seed ${face.seed}`);
          handle.show();
          return canvas;
        });
        await ready();
        // a second of the worker's frames
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return {
          state: client.state(),
          rects: canvases.map((canvas) => {
            const { x, y, width, height } = canvas.getBoundingClientRect();
            return { x, y, width, height };
          }),
        };
      },
      async stills(cases) {
        const pictures = await Promise.all(
          cases.map(({ seed, status, size, framed, cut: ground }) =>
            client.picture({ seed, status, size, framed, cut: ground }),
          ),
        );
        const out = [];
        for (const picture of pictures)
          out.push(picture ? base64(new Uint8Array(await picture.arrayBuffer())) : null);
        return { pictures: out, said };
      },
    };
  }
  const info = adapter.info ?? {};
  return {
    format: navigator.gpu.getPreferredCanvasFormat(),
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
  if (job.mode === "worker") {
    await run(readFileSync(job.bundles.client, "utf8"));
    const worker = readFileSync(job.bundles.worker, "utf8");
    const host = await run(
      `(${installRig})(${JSON.stringify({ scale: job.scale, cut: job.cut, worker })})`,
    );
    const live = await run(`window.sparkRig.worker.live(${JSON.stringify(job.live)})`);
    // the page as it is shown, and in each live canvas the pixels that are not the bare page
    const image = await page.webContents.capturePage();
    const { width } = image.getSize();
    const bitmap = image.toBitmap();
    const bare = [bitmap[0], bitmap[1], bitmap[2]];
    live.lit = live.rects.map((rect) => {
      let lit = 0;
      for (let y = Math.ceil(rect.y); y < Math.floor(rect.y + rect.height); y++)
        for (let x = Math.ceil(rect.x); x < Math.floor(rect.x + rect.width); x++) {
          const at = (y * width + x) * 4;
          if (bare.some((channel, index) => Math.abs(bitmap[at + index] - channel) > 8)) lit += 1;
        }
      return lit;
    });
    const stills = await run(`window.sparkRig.worker.stills(${JSON.stringify(job.cases)})`);
    const direct = [];
    for (const face of job.cases)
      direct.push(await run(`window.sparkRig.direct(${JSON.stringify(face)})`));
    writeFileSync(
      join(work, "drawn.json"),
      JSON.stringify({
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        ...host,
        worker: { ...stills, live },
        direct,
      }),
    );
    return;
  }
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
