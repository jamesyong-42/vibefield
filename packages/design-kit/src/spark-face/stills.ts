import type { SparkRgb } from "./engine";
import type { SparkStatus } from "./statuses";

// A still (DESIGN.md §2.10): a face that is not moving, drawn once and kept as a picture. Since GP-5b (2026-12-03) the
// window's faces' worker draws it with WebGPU and makes the picture off the main thread (./gpu/stage-core.ts), and
// the page keeps the last 256 (./gpu/stage-client.ts). What stays here is what both sides read: the face a still is
// of, its key, and its room.

export interface StillFace {
  readonly seed: number;
  readonly status: SparkStatus;
  readonly size: number;
  readonly framed: boolean;
  /** the ground behind the face, for its cut ring */
  readonly cut: SparkRgb;
  /** A free face's box over its size: FREE_FACE_ROOM unless said. 1 draws it edge to edge, with no room for its
   * props, as Godview's views draw a host's picture inside their own box (TH-3, 2026-11-19). */
  readonly room?: number;
  /** whether it wears its props; absent, the engine's own way (a free face does, a framed one does not). The desk's
   * at-work star sets it by its switch (item 550, 2026-11-18; DESIGN.md §2.10). */
  readonly props?: boolean | undefined;
}

/** A free face's picture is half again its box, so its props (thought dots, Zzz, hearts) are whole. Since GP-5b a
 * live face's canvas is too, framed or free, so a hop is whole. */
export const FREE_FACE_ROOM = 1.5;

/** A free face's room where it is not the default, else null (a framed face has none): a key names it only then,
 * so every key a face without one makes is the key it made before. */
function roomOf(face: StillFace): number | null {
  return face.framed || face.room === undefined || face.room === FREE_FACE_ROOM ? null : face.room;
}

/** A still's box in CSS px: its size framed; free, its size times its room (FREE_FACE_ROOM unless said). */
export function stillBox(face: StillFace): number {
  return face.framed ? face.size : face.size * (roomOf(face) ?? FREE_FACE_ROOM);
}

export function stillKey(face: StillFace, pixelRatio: number): string {
  const cut = face.cut.map((channel) => Math.round(channel * 255)).join(",");
  const parts: (string | number)[] = [
    face.seed,
    face.status,
    face.size,
    face.framed ? "framed" : "free",
    cut,
    pixelRatio,
  ];
  const room = roomOf(face);
  if (room !== null) parts.push(`room=${room}`);
  // a face that names its props keys apart; one that does not keeps the key it always had
  if (face.props !== undefined) parts.push(face.props ? "props" : "no-props");
  return parts.join("|");
}
