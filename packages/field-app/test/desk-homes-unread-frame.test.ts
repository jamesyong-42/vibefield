// @vitest-environment node
// WO mend A3, 2026-11-28 (T7) — a frame whose `unread` names more keys than 256 (the live entries' bound), or more than
// the contract's sanity bound, or one bad key: the board stays readable, and every key that parses is kept.
import { OBJECT_HOME_LIMITS } from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { readHomeFrame } from "../src/field/desk/homes/home-door";

const frame = (unread: readonly unknown[]) => ({
  docId: "doc-homes",
  device: "local-a",
  entries: [],
  unread,
});

describe("a frame with many unread keys", () => {
  it("is still read at 257, past the live entries' bound, every key kept", () => {
    const unread = Array.from({ length: 257 }, (_, i) => `k${i}`);
    expect(readHomeFrame(frame(unread.slice(0, 256)))?.unread).toHaveLength(256);
    expect(readHomeFrame(frame(unread))?.unread).toEqual(unread);
  });

  it("is still read past the contract's sanity bound, and with a key that is none, which alone is left out", () => {
    const unread = Array.from({ length: OBJECT_HOME_LIMITS.UNREAD + 1 }, (_, i) => `k${i}`);
    expect(readHomeFrame(frame(unread))?.unread).toEqual(unread);
    expect(readHomeFrame(frame([...unread.slice(0, 3), 7, ""]))?.unread).toEqual(
      unread.slice(0, 3),
    );
  });
});
