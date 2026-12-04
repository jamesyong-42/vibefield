// IN-1 (2026-12-03; IN-D1 (a)) — an app's Mac icon file, packed by main itself from its Mac set and read back: every
// size macOS asks for, each the very PNG drawn for it, its pixels the drawn picture's. On a Mac the file is also handed
// to the system's own `iconutil`, which must read it.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AppTarget, DEALT_ICON } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { ICNS_REPRESENTATIONS, ICNS_SIZES, packIcns, readIcns } from "../src/main/dealt-icons/icns";
import {
  createDealtIconInstaller,
  createDealtMacIcons,
  fielddDealer,
} from "../src/main/dealt-icons/mac-icon";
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

// *Amended 2026-12-04 (the person's ruling of that day: a page gets no icon; AP-7a):* an install names an APP, and
// fieldd deals it; a page is no face, and no dealer is asked for one.
describe("IN-1 — an install names the app, and fieldd deals it (AP-7a: never a page)", () => {
  const app: AppTarget = { kind: "app", artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" };
  const other: AppTarget = { kind: "app", artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAW" };
  const page: AppTarget = { kind: "page", appId: "a".repeat(64) };

  it("asks fieldd for the app's face, then writes that face's file; no face is no file, and a page is never asked", async () => {
    const painter = new DealtIconPainter({ dataDir: tempRoot(), open: surface().open });
    cleanup.push(() => painter.dispose());
    const asked: AppTarget[] = [];
    const icons = createDealtMacIcons({
      painter,
      deal: async (target) => {
        asked.push(target);
        return target.kind === "app" && target.artifactId === app.artifactId ? FACE : null;
      },
    });
    const dest = join(tempRoot(), "app.icns");
    const written = await icons.writeFor(app, dest);
    expect(written).toMatchObject({ written: true, path: dest, face: FACE });
    expect(await icons.writeFor(other, dest)).toEqual({ written: false, reason: "not-dealt" });
    expect(await icons.writeFor(page, join(tempRoot(), "page.icns"))).toEqual({
      written: false,
      reason: "not-dealt",
    });
    expect(asked, "the page was never asked for").toEqual([app, other]);
    expect(
      await createDealtMacIcons({ painter }).writeFor(app, join(tempRoot(), "x.icns")),
      "no dealer: nothing is dealt",
    ).toEqual({ written: false, reason: "not-dealt" });
  });

  it("the dealer asks artifact.icon.deal on the live client, keeps the face alone, and answers none for a refusal", async () => {
    const calls: Array<[string, unknown]> = [];
    let answer: unknown = { icon: { pattern: "night", palette: "neptune", servedBy: "dev-a" } };
    const client = {
      request: async (method: string, params: unknown) => {
        calls.push([method, params]);
        if (answer instanceof Error) throw answer;
        return answer;
      },
    };
    const deal = fielddDealer(() => client);
    expect(await deal(app)).toEqual({ pattern: "night", palette: "neptune" });
    expect(calls).toEqual([["artifact.icon.deal", { target: app }]]);
    expect(await deal(page), "a page is no face").toBeNull();
    expect(calls, "and fieldd is never asked for one").toHaveLength(1);
    answer = { icon: { pattern: "spiral", palette: "neptune" } };
    expect(await deal(app), "an answer outside the contract").toBeNull();
    answer = new Error("PRECONDITION_FAILED");
    expect(await deal(app), "a refusal").toBeNull();
    expect(await fielddDealer(() => null)(app), "no client").toBeNull();
  });
});

describe("IN-1 — the installer's two functions (dealNow, macIcon)", () => {
  const app: AppTarget = { kind: "app", artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" };
  const page: AppTarget = { kind: "page", appId: "b".repeat(64) };

  it("dealNow deals through fieldd, draws the Mac set, and answers the face; macIcon packs it without a second drawing", async () => {
    const stand = surface();
    const painter = new DealtIconPainter({
      dataDir: tempRoot(),
      open: stand.open,
      lingerMs: 1_000,
    });
    cleanup.push(() => painter.dispose());
    const installer = createDealtIconInstaller({ painter, deal: async () => FACE });
    expect(await installer.dealNow(page), "a page wears no icon (AP-7a)").toBeNull();
    expect(stand.scripts, "and nothing is drawn for it").toHaveLength(0);
    expect(await installer.dealNow(app)).toEqual(FACE);
    expect(painter.drawn(FACE, "mac"), "drawn at the deal").toBe(true);
    expect(stand.scripts).toHaveLength(1);
    const bytes = await installer.macIcon(FACE);
    expect(bytes).not.toBeNull();
    const read = readIcns(bytes as Uint8Array);
    expect(read.map((r) => r.type)).toEqual(ICNS_REPRESENTATIONS.map(([type]) => type));
    expect(stand.scripts, "the kept set is packed, never drawn twice").toHaveLength(1);
  });

  it("no deal is no face; a drawing that fails keeps the face and leaves macIcon to answer none", async () => {
    const failing = new DealtIconPainter({ dataDir: tempRoot(), open: surface(() => null).open });
    cleanup.push(() => failing.dispose());
    const none = createDealtIconInstaller({ painter: failing, deal: async () => null });
    expect(await none.dealNow(app)).toBeNull();
    const dealt = createDealtIconInstaller({ painter: failing, deal: async () => FACE });
    expect(await dealt.dealNow(app), "the deal stands though the drawing failed").toEqual(FACE);
    expect(await dealt.macIcon(FACE)).toBeNull();
  });
});
