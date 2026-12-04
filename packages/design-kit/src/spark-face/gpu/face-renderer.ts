/// <reference types="@webgpu/types" />
import type { SparkPalette } from "../engine";
import { SPARK_FACE_WGSL } from "./face-shader";

// GP-5a (2026-12-03) — THE SPARK FACE ON WEBGPU: the engine's one draw (`../vendor/sparks.js` :1170–1192,
// `Engine.render`) for ONE device and any number of targets. WebGL2 gives a canvas a context of its own (16 a page);
// a WebGPU device draws into as many canvases as there are faces, so a face can have a small canvas of its own and the
// same star can be handed to the desk. This is the draw alone: no DOM, no canvas, no window (it runs in a worker as it
// stands). The caller owns the canvases, the passes and the frame.
//
// A frame: `write(rows, count)` once, with every face's 32 vec4 rows (`Buddy.write`'s 128 float32s a face, the faces
// sorted by y as `Engine.render` sorts them), then `draw(pass, target, first, count)` once a target, then the caller
// submits. Each draw's target numbers (the engine's uniforms) ride a slot of their own in one uniform buffer, picked
// by a dynamic offset, so one big canvas with many faces and many canvases with a face each draw alike; a face is
// picked by the instance index (`firstInstance`).
//
// The rows ride a storage buffer of vec4f, not the engine's RGBA32F texture: the shader reads the same float32s by
// index (`uData[face * 32 + i]` where GLSL fetches texel (i, face)), the upload is one `writeBuffer`, and the number
// of faces is not held to a texture's height.

/** The vec4 rows a face is laid in, and its float32s (`Buddy.write`, sparks.js :1091). */
export const SPARK_FACE_ROWS = 32;
export const SPARK_FACE_FLOATS = SPARK_FACE_ROWS * 4;

/** What a draw's attachment is: the engine's uniforms for it. The attachment is `round(width × ratio)` by
 * `round(height × ratio)` pixels, as `Engine.resize` sizes its canvas (sparks.js :1162). */
export interface SparkFaceTarget {
  /** uView: the attachment's size in CSS px */
  readonly width: number;
  readonly height: number;
  /** uDpr: its pixels a CSS px */
  readonly ratio: number;
  /** uTime: the frame's time in seconds, the `t` the rows were written at */
  readonly time: number;
  /** uCut: the ground a framed face's badge is cut from where its own row 31 names none (the engine's is white) */
  readonly cut: readonly [number, number, number];
  /** uShadow: a flat face's floor shadow */
  readonly shadow: boolean;
}

export interface SparkFaceGpu {
  /** This frame's rows for `count` faces (`rows` holds at least `count × 128` float32s), uploaded once. */
  write(rows: Float32Array, count: number): void;
  /** Draws faces `[first, first + count)` of the written rows into `pass`, whose attachment `target` describes.
   * The caller clears the attachment and ends the pass. */
  draw(pass: GPURenderPassEncoder, target: SparkFaceTarget, first: number, count: number): void;
  /** Frees the renderer's buffers. */
  destroy(): void;
}

/** A target slot: (uView, uTime, uDpr), (uCut, uShadow), (the attachment's height in px, 0, 0, 0). */
const SLOT_FLOATS = 12;
const FIRST_FACES = 32;
const FIRST_SLOTS = 16;

/** The engine's `hex` (sparks.js :8): each channel / 255, read as float32; padded to a vec4 (a storage array's
 * stride). */
function channels(hex: string): [number, number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16) / 255,
    Number.parseInt(hex.slice(3, 5), 16) / 255,
    Number.parseInt(hex.slice(5, 7), 16) / 255,
    0,
  ];
}

function storage(device: GPUDevice, label: string, values: Float32Array<ArrayBuffer>): GPUBuffer {
  const buffer = device.createBuffer({
    label,
    size: Math.max(16, values.byteLength),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(buffer, 0, values);
  return buffer;
}

/** The renderer for `format` on `device`, with the engine's palettes (`PALETTES`: uPal, 8 colours each, and uDeep,
 * 2). Rejects, with the shader's own messages, where the device cannot build it. */
export async function createSparkFaceGpu(
  device: GPUDevice,
  format: GPUTextureFormat,
  palettes: readonly SparkPalette[],
): Promise<SparkFaceGpu> {
  const module = device.createShaderModule({ label: "spark face", code: SPARK_FACE_WGSL });
  const layout = device.createBindGroupLayout({
    label: "spark face",
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        buffer: { type: "read-only-storage" },
      },
      {
        binding: 1,
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        buffer: {
          type: "uniform",
          hasDynamicOffset: true,
          minBindingSize: SLOT_FLOATS * 4,
        },
      },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
    ],
  });
  // sparks.js :1190: premultiplied, ONE and ONE_MINUS_SRC_ALPHA on colour and alpha alike
  const blend: GPUBlendComponent = {
    srcFactor: "one",
    dstFactor: "one-minus-src-alpha",
    operation: "add",
  };
  let pipeline: GPURenderPipeline;
  try {
    pipeline = await device.createRenderPipelineAsync({
      label: "spark face",
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module, entryPoint: "vs" },
      fragment: {
        module,
        entryPoint: "fs",
        targets: [{ format, blend: { color: blend, alpha: blend } }],
      },
      primitive: { topology: "triangle-strip" },
    });
  } catch (error) {
    const info = await module.getCompilationInfo();
    const said = info.messages.map((m) => `${m.type} ${m.lineNum}:${m.linePos} ${m.message}`);
    throw new Error(
      `the spark face's pipeline did not build: ${error instanceof Error ? error.message : String(error)}${said.length > 0 ? `\n${said.join("\n")}` : ""}`,
    );
  }

  const pal = storage(
    device,
    "spark face uPal",
    new Float32Array(palettes.flatMap((p) => p.c.flatMap(channels))),
  );
  const deep = storage(
    device,
    "spark face uDeep",
    new Float32Array(palettes.flatMap((p) => p.deep.flatMap(channels))),
  );
  const stride =
    Math.ceil((SLOT_FLOATS * 4) / device.limits.minUniformBufferOffsetAlignment) *
    device.limits.minUniformBufferOffsetAlignment;
  const slotValues = new Float32Array(SLOT_FLOATS);

  let rows = device.createBuffer({
    label: "spark face rows",
    size: FIRST_FACES * SPARK_FACE_FLOATS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  let slots = device.createBuffer({
    label: "spark face slots",
    size: FIRST_SLOTS * stride,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  let faces = 0;
  let used = 0;
  // buffers outgrown during a frame, still named by draws not yet submitted: freed at the next frame's write
  let retired: GPUBuffer[] = [];
  const bind = (): GPUBindGroup =>
    device.createBindGroup({
      label: "spark face",
      layout,
      entries: [
        { binding: 0, resource: { buffer: rows } },
        { binding: 1, resource: { buffer: slots, size: SLOT_FLOATS * 4 } },
        { binding: 2, resource: { buffer: pal } },
        { binding: 3, resource: { buffer: deep } },
      ],
    });
  let group = bind();

  return {
    write(values, count) {
      if (count * SPARK_FACE_FLOATS > values.length)
        throw new RangeError(
          `${count} faces need ${count * SPARK_FACE_FLOATS} floats; the rows hold ${values.length}`,
        );
      for (const buffer of retired) buffer.destroy();
      retired = [];
      used = 0;
      faces = count;
      if (count === 0) return;
      const bytes = count * SPARK_FACE_FLOATS * 4;
      if (bytes > rows.size) {
        retired.push(rows);
        rows = device.createBuffer({
          label: "spark face rows",
          size: Math.max(bytes, rows.size * 2),
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        group = bind();
      }
      device.queue.writeBuffer(rows, 0, values.buffer, values.byteOffset, bytes);
    },
    draw(pass, target, first, count) {
      if (count === 0) return;
      if (first < 0 || first + count > faces)
        throw new RangeError(
          `faces ${first}…${first + count - 1} were not written (this frame wrote ${faces})`,
        );
      if ((used + 1) * stride > slots.size) {
        retired.push(slots);
        slots = device.createBuffer({
          label: "spark face slots",
          size: slots.size * 2,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        group = bind();
      }
      const [r, g, b] = target.cut;
      slotValues.set([
        target.width,
        target.height,
        target.time,
        target.ratio,
        r,
        g,
        b,
        target.shadow ? 1 : 0,
      ]);
      slotValues[8] = Math.round(target.height * target.ratio);
      device.queue.writeBuffer(slots, used * stride, slotValues);
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group, [used * stride]);
      pass.draw(4, count, 0, first);
      used += 1;
    },
    destroy() {
      for (const buffer of [rows, slots, pal, deep, ...retired]) buffer.destroy();
      retired = [];
    },
  };
}
