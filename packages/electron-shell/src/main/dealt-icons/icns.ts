import { isSquarePng } from "./png";

// IN-1 (2026-12-03; IN-D1 (a), its own Mac app with its own Dock tile) — a Mac icon file (`.icns`), written by main
// itself: no tool, so nothing beyond a stock Mac is asked for. The file is Apple's container: `icns`, its whole length
// (u32, big-endian), then one entry per representation, each its four-letter type, its own length with its 8-byte
// head, and a PNG. Every size macOS asks for is here, each one a PNG of exactly its pixels (the 1x and 2x of 16, 32,
// 128, 256 and 512).

/** Each representation: its type and the pixels of the PNG it holds, in the order written. */
export const ICNS_REPRESENTATIONS: readonly (readonly [type: string, px: number])[] = [
  ["icp4", 16],
  ["ic11", 32],
  ["icp5", 32],
  ["ic12", 64],
  ["ic07", 128],
  ["ic13", 256],
  ["ic08", 256],
  ["ic14", 512],
  ["ic09", 512],
  ["ic10", 1024],
];

/** The pixel sizes an icon file is made from (each drawn once): 16, 32, 64, 128, 256, 512, 1024. */
export const ICNS_SIZES: readonly number[] = [...new Set(ICNS_REPRESENTATIONS.map(([, px]) => px))];

/** Pack one PNG per size into an icon file. Every size of ICNS_SIZES must be given, each a square PNG of its px. */
export function packIcns(pngs: ReadonlyMap<number, Uint8Array>): Buffer {
  const entries: Buffer[] = [];
  for (const [type, px] of ICNS_REPRESENTATIONS) {
    const png = pngs.get(px);
    if (png === undefined) throw new Error(`no ${px}px drawing for ${type}`);
    if (!isSquarePng(png, px)) throw new Error(`the ${px}px drawing is not a ${px}px PNG`);
    const head = Buffer.alloc(8);
    head.write(type, 0, 4, "ascii");
    head.writeUInt32BE(8 + png.byteLength, 4);
    entries.push(head, Buffer.from(png));
  }
  const body = Buffer.concat(entries);
  const head = Buffer.alloc(8);
  head.write("icns", 0, 4, "ascii");
  head.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([head, body]);
}

/** An icon file's representations, as written: its type and its bytes. Throws on a file that is not one. */
export function readIcns(file: Uint8Array): { type: string; data: Buffer }[] {
  const buf = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  if (
    buf.length < 8 ||
    buf.toString("ascii", 0, 4) !== "icns" ||
    buf.readUInt32BE(4) !== buf.length
  )
    throw new Error("not an icon file");
  const out: { type: string; data: Buffer }[] = [];
  let at = 8;
  while (at < buf.length) {
    if (at + 8 > buf.length) throw new Error("a representation's head runs past the file");
    const type = buf.toString("ascii", at, at + 4);
    const length = buf.readUInt32BE(at + 4);
    if (length < 8 || at + length > buf.length)
      throw new Error(`representation ${type} runs past the file`);
    out.push({ type, data: buf.subarray(at + 8, at + length) });
    at += length;
  }
  return out;
}
