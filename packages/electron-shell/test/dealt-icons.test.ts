// AP-2 (2026-12-03) — main's painter of dealt icons: a hidden drawing window (stood in for here by a surface that answers
// as the drawing document does), what it writes and where, and what it refuses.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEALT_ICON, type DealtIconFace, LAYOUT } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { DealtIconPainter, DealtIconPainterError } from "../src/main/dealt-icons/painter";
import { isSquarePng, pngSize } from "../src/main/dealt-icons/png";
import { colourOf, FACE, solidPng, surface } from "./dealt-icons-fixtures";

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

describe("png", () => {
  it("reads a PNG's size and refuses what is not one", () => {
    expect(pngSize(solidPng(17, [1, 2, 3, 4]))).toEqual({ width: 17, height: 17 });
    expect(isSquarePng(solidPng(64, [0, 0, 0, 0]), 64)).toBe(true);
    expect(isSquarePng(solidPng(64, [0, 0, 0, 0]), 128)).toBe(false);
    expect(pngSize(Buffer.from("not a png at all, but long enough to read"))).toBeNull();
  });
});

describe("the painter — a hidden drawing window, held to what it answers", () => {
  it("writes every served size where fieldd links from, each by a rename, and closes its window after", async () => {
    const root = tempRoot();
    const stand = surface();
    const painter = new DealtIconPainter({ dataDir: root, open: stand.open, lingerMs: 10 });
    cleanup.push(() => painter.dispose());
    expect(painter.drawn(FACE, "served")).toBe(false);
    expect(await painter.draw(FACE, "served")).toEqual({ files: 4, engine: DEALT_ICON.ENGINE });
    const dir = join(root, ...LAYOUT.ARTIFACT_DEALT_ICONS_DIR, "v1", "wormhole.saturn-blue");
    expect(painter.folderOf(FACE, "served")).toBe(dir);
    expect(readdirSync(dir).sort()).toEqual(["128.png", "256.png", "512.png", "64.png"]);
    expect(readFileSync(join(dir, "64.png")).equals(solidPng(64, colourOf(64)))).toBe(true);
    expect(painter.drawn(FACE, "served")).toBe(true);
    expect(stand.scripts[0]).toContain(
      '{"face":{"pattern":"wormhole","palette":"saturn-blue"},"set":"served"}',
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(stand.destroyed(), "closed once its drawings are done").toBe(1);
  });

  it("draws one at a time on one window, and a glyph's picture in a folder of its own", async () => {
    const root = tempRoot();
    const stand = surface();
    const painter = new DealtIconPainter({ dataDir: root, open: stand.open, lingerMs: 1_000 });
    cleanup.push(() => painter.dispose());
    const glyph: DealtIconFace = { ...FACE, glyph: "globe" };
    await Promise.all([painter.draw(FACE, "served"), painter.draw(glyph, "mac")]);
    expect(stand.opened()).toBe(1);
    expect(existsSync(join(painter.folderOf(glyph, "mac"), "1024.png"))).toBe(true);
    expect(painter.folderOf(glyph, "mac")).toMatch(/wormhole\.saturn-blue\.globe[/\\]mac$/);
  });

  it("refuses an answer of another engine, another set of sizes, or a PNG of the wrong size, and writes nothing", async () => {
    const bad: Array<(spec: { face: DealtIconFace; set: string }) => unknown> = [
      () => null,
      () => ({ engine: 99, files: [] }),
      () => ({
        engine: DEALT_ICON.ENGINE,
        files: [{ px: 64, png: solidPng(64, [0, 0, 0, 255]).toString("base64") }],
      }),
      () => ({
        engine: DEALT_ICON.ENGINE,
        files: DEALT_ICON.SIZES.map((px) => ({
          px,
          png: solidPng(px + 1, [0, 0, 0, 255]).toString("base64"),
        })),
      }),
    ];
    for (const answer of bad) {
      const root = tempRoot();
      const stand = surface(answer);
      const painter = new DealtIconPainter({ dataDir: root, open: stand.open });
      cleanup.push(() => painter.dispose());
      const error = await painter.draw(FACE, "served").catch((e: unknown) => e);
      expect(error).toBeInstanceOf(DealtIconPainterError);
      expect((error as DealtIconPainterError).kind).toBe("INTERNAL");
      expect(existsSync(painter.folderOf(FACE, "served"))).toBe(false);
      await new Promise((resolve) => setImmediate(resolve));
      expect(stand.destroyed(), "a failed drawing closes its window").toBe(1);
    }
  });

  it("a drawing past its deadline, or cancelled, is TIMEOUT and closes its window", async () => {
    const root = tempRoot();
    const stand = surface(() => new Promise(() => undefined));
    const painter = new DealtIconPainter({ dataDir: root, open: stand.open, deadlineMs: 20 });
    cleanup.push(() => painter.dispose());
    await expect(painter.draw(FACE, "served")).rejects.toMatchObject({ kind: "TIMEOUT" });
    const cancel = new AbortController();
    const asked = painter.draw(FACE, "served", cancel.signal);
    cancel.abort();
    await expect(asked).rejects.toMatchObject({ kind: "TIMEOUT" });
  });

  it("is UNAVAILABLE once main is closing", async () => {
    const painter = new DealtIconPainter({ dataDir: tempRoot(), open: surface().open });
    painter.dispose();
    await expect(painter.draw(FACE, "served")).rejects.toMatchObject({ kind: "UNAVAILABLE" });
  });
});
