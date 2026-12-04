// AP-2 and IN-1 (2026-12-03) — the stand-ins main's dealt-icon tests share: a PNG as a drawing document would answer
// one, its first pixel read back, a colour per size, and the drawing document's surface.
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { DEALT_ICON, type DealtIconFace } from "@vibefield/contracts";
import type { DealtIconSurface } from "../src/main/dealt-icons/painter";

/** A solid square PNG (RGBA 8, filter 0), as a drawing document would answer one. */
export function solidPng(px: number, rgba: readonly [number, number, number, number]): Buffer {
  const row = Buffer.alloc(1 + px * 4);
  for (let x = 0; x < px; x++) row.set(rgba, 1 + x * 4);
  const raw = Buffer.concat(Array.from({ length: px }, () => row));
  const chunk = (type: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(px, 0);
  ihdr.writeUInt32BE(px, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** The first pixel of a PNG this file wrote (filter 0 rows). */
export function firstPixel(png: Buffer): number[] {
  let at = 8;
  const idat: Buffer[] = [];
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const type = png.toString("ascii", at + 4, at + 8);
    if (type === "IDAT") idat.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  return [...raw.subarray(1, 5)];
}

/** One colour per size, so a representation's pixels say which drawing it is. */
export const colourOf = (px: number): [number, number, number, number] => [
  px % 251,
  (px * 7) % 253,
  90,
  255,
];

/** The drawing document's stand-in: answers every size of the asked set, or what a test makes it answer. */
export function surface(answer?: (spec: { face: DealtIconFace; set: string }) => unknown) {
  const scripts: string[] = [];
  let destroyed = 0;
  let opened = 0;
  const open = async (): Promise<DealtIconSurface> => {
    opened += 1;
    return {
      run: async (script) => {
        scripts.push(script);
        const json = script.slice(script.indexOf(".draw(") + ".draw(".length, -1);
        const spec = JSON.parse(json) as { face: DealtIconFace; set: string };
        if (answer !== undefined) return answer(spec);
        const sizes = spec.set === "mac" ? DEALT_ICON.MAC_SIZES : DEALT_ICON.SIZES;
        return {
          engine: DEALT_ICON.ENGINE,
          files: sizes.map((px) => ({ px, png: solidPng(px, colourOf(px)).toString("base64") })),
        };
      },
      destroy: () => {
        destroyed += 1;
      },
    };
  };
  return {
    open,
    scripts,
    destroyed: () => destroyed,
    opened: () => opened,
  };
}

export const FACE: DealtIconFace = { pattern: "wormhole", palette: "saturn-blue" };
