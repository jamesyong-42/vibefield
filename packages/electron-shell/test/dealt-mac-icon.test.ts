// IN-1 (2026-12-03; IN-D1 (a)) — an app's Mac icon file, packed by main itself from its Mac set and read back: every
// size macOS asks for, each the very PNG drawn for it, its pixels the drawn picture's. On a Mac the file is also handed
// to the system's own `iconutil`, which must read it.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEALT_ICON } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { ICNS_REPRESENTATIONS, ICNS_SIZES, packIcns, readIcns } from "../src/main/dealt-icons/icns";
import { createDealtMacIcons } from "../src/main/dealt-icons/mac-icon";
import { DealtIconPainter } from "../src/main/dealt-icons/painter";
import { pngSize } from "../src/main/dealt-icons/png";
import { colourOf, FACE, firstPixel, solidPng, surface } from "./dealt-icons-fixtures";

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.reverse()) fn();
  cleanup = [];
});

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), "vf-dealt-main-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

describe("icns — the Mac icon file, packed by main itself", () => {
  const pngs = new Map(ICNS_SIZES.map((px) => [px, solidPng(px, colourOf(px))]));

  it("asks for exactly the Mac set's sizes", () => {
    expect(ICNS_SIZES).toEqual([...DEALT_ICON.MAC_SIZES]);
  });

  it("holds every representation, each the PNG of its size, and reads back as written", () => {
    const file = packIcns(pngs);
    expect(file.toString("ascii", 0, 4)).toBe("icns");
    expect(file.readUInt32BE(4)).toBe(file.length);
    const read = readIcns(file);
    expect(read.map((r) => r.type)).toEqual(ICNS_REPRESENTATIONS.map(([type]) => type));
    for (const [i, [, px]] of ICNS_REPRESENTATIONS.entries()) {
      expect(read[i]?.data.equals(pngs.get(px) as Buffer)).toBe(true);
    }
  });

  it("refuses a missing size or a PNG of the wrong size", () => {
    const missing = new Map(pngs);
    missing.delete(1024);
    expect(() => packIcns(missing)).toThrow(/1024px/);
    const wrong = new Map(pngs);
    wrong.set(512, solidPng(500, [0, 0, 0, 255]));
    expect(() => packIcns(wrong)).toThrow(/512px/);
  });
});

describe("IN-1 — an app's Mac icon file", () => {
  it("is drawn once, packed with every size macOS asks for, each the drawing of its size", async () => {
    const root = tempRoot();
    const stand = surface();
    const painter = new DealtIconPainter({ dataDir: root, open: stand.open, lingerMs: 1_000 });
    cleanup.push(() => painter.dispose());
    const icons = createDealtMacIcons({ painter });
    const dest = join(tempRoot(), "Trip Planner.app", "Contents", "Resources", "app.icns");
    const result = await icons.write(FACE, dest);
    expect(result).toMatchObject({ written: true, path: dest });
    const file = readFileSync(dest);
    const read = readIcns(file);
    expect(read.map((r) => r.type)).toEqual(ICNS_REPRESENTATIONS.map(([type]) => type));
    for (const [i, [, px]] of ICNS_REPRESENTATIONS.entries()) {
      const data = read[i]?.data as Buffer;
      expect(pngSize(data)).toEqual({ width: px, height: px });
      expect(data.equals(readFileSync(join(painter.folderOf(FACE, "mac"), `${px}.png`)))).toBe(
        true,
      );
      expect(firstPixel(data), `${px}px is the ${px}px drawing`).toEqual(colourOf(px));
    }
    // a second file of the same picture packs the kept drawings: no second drawing
    const again = await icons.write(FACE, join(tempRoot(), "again.icns"));
    expect(again.written).toBe(true);
    expect(stand.scripts).toHaveLength(1);
    if (process.platform === "darwin" && existsSync("/usr/bin/iconutil")) {
      const out = join(tempRoot(), "read.iconset");
      execFileSync("/usr/bin/iconutil", ["--convert", "iconset", "--output", out, dest]);
      expect(
        readdirSync(out).length,
        "the system's iconutil reads the file",
      ).toBeGreaterThanOrEqual(ICNS_SIZES.length);
    }
  });

  it("says why it wrote none: no drawing could be made, or main is closing", async () => {
    const failing = new DealtIconPainter({ dataDir: tempRoot(), open: surface(() => null).open });
    cleanup.push(() => failing.dispose());
    expect(
      await createDealtMacIcons({ painter: failing }).write(FACE, join(tempRoot(), "a.icns")),
    ).toEqual({
      written: false,
      reason: "not-drawn",
    });
    const closing = new DealtIconPainter({ dataDir: tempRoot(), open: surface().open });
    closing.dispose();
    expect(
      await createDealtMacIcons({ painter: closing }).write(FACE, join(tempRoot(), "b.icns")),
    ).toEqual({
      written: false,
      reason: "unavailable",
    });
  });
});
