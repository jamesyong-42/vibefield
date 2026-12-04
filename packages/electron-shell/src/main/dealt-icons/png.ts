// AP-2 (2026-12-03) — what main reads of a PNG the drawing window handed it: that it is one, and its size. Main never
// decodes the pixels; it holds the bytes to the size its set asks for before a byte is written.

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A PNG's width and height from its first chunk (IHDR), or null for bytes that are not a PNG. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  if (buf.readUInt32BE(8) !== 13 || buf.toString("ascii", 12, 16) !== "IHDR") return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** The bytes are a square PNG of exactly `px`. */
export function isSquarePng(bytes: Uint8Array, px: number): boolean {
  const size = pngSize(bytes);
  return size !== null && size.width === px && size.height === px;
}
