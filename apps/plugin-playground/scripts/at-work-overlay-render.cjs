// GP-6c (2026-12-03) — the at-work marks as the OVERLAY draws them, for risk R7 of the slice's design: Electron's main,
// run by at-work-overlay.mjs, never by hand. A hidden offscreen window (`show: false`, `offscreen: true`) on a profile of
// the run's own draws each job with at-work-shader.ts's GLSL exactly as the layer's `drawGl` draws it — the rows into an
// RGBA32F texture read by texelFetch (NEAREST), the atlas RG8 (LINEAR), the uniforms by name, one instanced draw of
// 4-vertex strips, premultiplied ONE / ONE_MINUS_SRC_ALPHA over clear — into a framebuffer of the still's size, and reads
// it back premultiplied RGBA8, rows top-down. The jobs are the very rows, block and atlas the host pass uploaded in the
// Dawn stills (test/at-work.dawn.test.ts), so the two shaders draw the same marks.
//
// The job list: `$AT_WORK_OVERLAY_WORK/jobs.json` = [{ name, job, out }] (each `job` a JSON the stills wrote, each `out`
// where its RGBA goes). The answer beside it: `drawn.json` = { electron, chrome, renderer, jobs: { name: the job's sha-256 } },
// so the stills' suite sets an overlay beside the very job it was drawn from, never a stale one.
"use strict";

const { createHash } = require("node:crypto");
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { app, BrowserWindow } = require("electron");

const work = process.env.AT_WORK_OVERLAY_WORK;
const profile = process.env.AT_WORK_OVERLAY_PROFILE;
if (!work || !profile) {
  console.error(
    "at-work overlay: run it through at-work-overlay.mjs (no work folder or profile named)",
  );
  process.exit(2);
}
const jobs = JSON.parse(readFileSync(join(work, "jobs.json"), "utf8"));

// a profile of the run's own, never the app's or Electron's default; no Dock tile
app.setPath("userData", profile);
app.dock?.hide();
// the run's own watchdog: a renderer that hangs is ended, never left
const watchdog = setTimeout(() => {
  console.error("at-work overlay: the watchdog ended the run after 5 min");
  app.exit(3);
}, 5 * 60_000);

/** Runs in the page, serialized: one job's marks, drawn as the layer's `drawGl` draws them. */
function drawOverlay(job) {
  const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (gl === null) throw new Error("this window has no WebGL2");
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = info
    ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
    : gl.getParameter(gl.RENDERER);
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error(`the GLSL did not compile: ${gl.getShaderInfoLog(shader)}`);
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, job.vs));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, job.fs));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(`the GLSL did not link: ${gl.getProgramInfoLog(program)}`);
  const { width, height } = job;
  // the still's own size: a framebuffer of it, cleared to nothing, as the overlay's canvas is each draw
  const target = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
  gl.viewport(0, 0, width, height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  // GP-6c (2026-12-03): WebGL's own `useProgram`, not a React hook
  // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's own call, not a hook
  gl.useProgram(program);
  gl.bindVertexArray(gl.createVertexArray());
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const texture = (unit, filter) => {
    const made = gl.createTexture();
    gl.activeTexture(unit);
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return made;
  };
  // the rows, RGBA32F, read texel by texel
  texture(gl.TEXTURE0, gl.NEAREST);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, job.rowTexels, job.rowsHigh);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  const rows = new Float32Array(bytes(job.rows).buffer);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, job.rowTexels, job.rowsHigh, gl.RGBA, gl.FLOAT, rows);
  // the atlas, RG8, row 0 at the top
  texture(gl.TEXTURE1, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const { atlas } = job;
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RG8,
    atlas.width,
    atlas.height,
    0,
    gl.RG,
    gl.UNSIGNED_BYTE,
    bytes(atlas.data),
  );
  const loc = (name) => gl.getUniformLocation(program, name);
  gl.uniform1i(loc("uData"), 0);
  gl.uniform1i(loc("uAtlas"), 1);
  for (const [name, v] of Object.entries(job.uniforms)) {
    if (name === "uCounts") gl.uniform4i(loc(name), v[0], v[1], v[2], v[3]);
    else if (v.length === 2) gl.uniform2f(loc(name), v[0], v[1]);
    else if (v.length === 3) gl.uniform3f(loc(name), v[0], v[1], v[2]);
    else gl.uniform4f(loc(name), v[0], v[1], v[2], v[3]);
  }
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, job.instances);
  const up = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, up);
  const error = gl.getError();
  if (error !== gl.NO_ERROR) throw new Error(`WebGL error ${error}`);
  // GL's rows run bottom-up: turned top-down, as the still's are
  const down = new Uint8Array(up.length);
  const stride = width * 4;
  for (let y = 0; y < height; y += 1)
    down.set(up.subarray((height - 1 - y) * stride, (height - y) * stride), y * stride);
  let text = "";
  for (let i = 0; i < down.length; i += 0x8000)
    text += String.fromCharCode(...down.subarray(i, i + 0x8000));
  return { renderer, rgba: btoa(text) };
}

async function main() {
  await app.whenReady();
  const page = new BrowserWindow({
    show: false,
    width: 64,
    height: 64,
    webPreferences: {
      offscreen: true,
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  const blank = "<!doctype html><meta charset=utf-8><body style=margin:0></body>";
  await page.loadURL(`data:text/html,${encodeURIComponent(blank)}`);
  let renderer = "";
  const drawnJobs = {};
  for (const { name, job, out } of jobs) {
    const text = readFileSync(job, "utf8");
    const drawn = await page.webContents.executeJavaScript(`(${drawOverlay})(${text})`);
    renderer = drawn.renderer;
    drawnJobs[name] = createHash("sha256").update(text).digest("hex");
    writeFileSync(out, Buffer.from(drawn.rgba, "base64"));
    console.log(`at-work overlay: ${name} drawn`);
  }
  writeFileSync(
    join(work, "drawn.json"),
    JSON.stringify({
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      renderer,
      jobs: drawnJobs,
    }),
  );
}

main().then(
  () => {
    clearTimeout(watchdog);
    app.exit(0);
  },
  (error) => {
    console.error(`at-work overlay: ${error?.stack ?? error}`);
    app.exit(1);
  },
);
