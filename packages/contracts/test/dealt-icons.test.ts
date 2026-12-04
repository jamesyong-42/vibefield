import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { IndexApp, IndexAppsResult } from "../src/agent-index";
import {
  DEALT_ICON_PALETTES,
  DEALT_ICON_PATTERNS,
  DealtIcon,
  DealtIconDeal,
  DealtIconGlyph,
  type DealtIconSize,
  dealtIconImageUrl,
  dealtIconSizeFor,
  dealtIconUrl,
  dealtIconVariant,
  ShellIconsDrawParams,
  ShellIconsDrawResult,
} from "../src/dealt-icons";
import { SETTINGS_DOC_SECTIONS } from "../src/plugin-distribution";
import { DEALT_ICON, LAYOUT } from "../src/registries";
import { SHELL_CLIENT_PROVIDER_METHODS, SHELL_INTERNAL_PROVIDER_METHODS } from "../src/shell";

// A2 (2026-12-03; AP-D2 (a), AP-D3 (a)) — an app's dealt icon: the deck's words, the row's field, the picture's
// address every reader derives, the deal the settings document keeps and the shell's drawing door.

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));

describe("the deck's words", () => {
  it("seven patterns and 28 palettes, each spelled as one path segment", () => {
    expect(DEALT_ICON_PATTERNS).toHaveLength(7);
    expect(DEALT_ICON_PALETTES).toHaveLength(28);
    expect(new Set(DEALT_ICON_PALETTES).size).toBe(28);
    for (const word of [...DEALT_ICON_PATTERNS, ...DEALT_ICON_PALETTES]) {
      expect(word).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
    }
  });

  it("a glyph is a §13 name's spelling and nothing else", () => {
    for (const ok of ["globe", "type-text", "clear-marks", "a1"]) {
      expect(DealtIconGlyph.safeParse(ok).success).toBe(true);
    }
    for (const bad of ["", "Globe", "../x", "a.b", "a--b", "-a", "a-", `a${"b".repeat(32)}`]) {
      expect(DealtIconGlyph.safeParse(bad).success).toBe(false);
    }
  });
});

describe("the row's icon (IndexApp.icon)", () => {
  const answer = () => IndexAppsResult.parse(fixture("index-apps.dealt-icons"));

  it("parses every state: drawn here, dealt and not drawn, with a glyph, not dealt", () => {
    const rows = answer().rows;
    expect(rows.map((row) => row.icon?.pattern ?? null)).toEqual([
      "wormhole",
      "contour",
      "mobius",
      null,
    ]);
    expect(rows[0]?.icon?.servedBy).toBe(answer().sources[0]?.device);
    expect(rows[1]?.icon?.servedBy).toBeUndefined();
    expect(rows[2]?.icon?.glyph).toBe("globe");
  });

  it("a word this build cannot read costs the icon, never the row", () => {
    const row = answer().rows[0] as Record<string, unknown>;
    const unknown = IndexApp.parse({ ...row, icon: { pattern: "rings", palette: "prism" } });
    expect(unknown.icon).toBeUndefined();
    expect(unknown.title).toBe(row["title"]);
    const glyph = IndexApp.parse({
      ...row,
      icon: { pattern: "night", palette: "prism", glyph: "Not A Glyph", servedBy: "" },
    });
    expect(glyph.icon).toEqual({ pattern: "night", palette: "prism" });
  });

  it("an unknown field rides through (the tolerant reader)", () => {
    expect(DealtIcon.parse({ pattern: "print", palette: "pearl", later: 1 })).toEqual({
      pattern: "print",
      palette: "pearl",
      later: 1,
    });
  });
});

describe("the picture's address", () => {
  interface Case {
    previewsBase: string;
    face: { pattern: string; palette: string; glyph?: string };
    px: number;
    url: string | null;
  }
  const vector = fixture("dealt-icon-url.vector") as {
    engine: number;
    sizes: number[];
    cases: Case[];
    sizeFor: [number, number][];
  };

  it("pins the engine and the served sizes", () => {
    expect(vector.engine).toBe(DEALT_ICON.ENGINE);
    expect(vector.sizes).toEqual([...DEALT_ICON.SIZES]);
  });

  it("derives every case of the vector, and nothing from a base or size it refuses", () => {
    for (const c of vector.cases) {
      const face = DealtIcon.parse(c.face);
      expect(dealtIconUrl(c.previewsBase, face, c.px as DealtIconSize) ?? null).toBe(c.url);
    }
  });

  it("picks the smallest served size at or above what is shown", () => {
    for (const [pixels, size] of vector.sizeFor) expect(dealtIconSizeFor(pixels)).toBe(size);
  });

  it("a variant is one path segment: the pattern, the palette, and the glyph when worn", () => {
    expect(dealtIconVariant({ pattern: "warp", palette: "comet" })).toBe("warp.comet");
    expect(dealtIconVariant({ pattern: "warp", palette: "comet", glyph: "type-text" })).toBe(
      "warp.comet.type-text",
    );
  });

  it("a row's picture is the source its icon names, or none (today's icon)", () => {
    const answer = IndexAppsResult.parse(fixture("index-apps.dealt-icons"));
    const [drawn, undrawn, glyph, undealt] = answer.rows;
    expect(dealtIconImageUrl(drawn as IndexApp, answer.sources, 256)).toBe(
      "https://studio.tail1234.ts.net:14211/icons/v1/wormhole.saturn-blue/256.png",
    );
    expect(dealtIconImageUrl(glyph as IndexApp, answer.sources, 64)).toBe(
      "https://studio.tail1234.ts.net:14211/icons/v1/mobius.golden-rings.globe/64.png",
    );
    expect(dealtIconImageUrl(undrawn as IndexApp, answer.sources, 256)).toBeUndefined();
    expect(dealtIconImageUrl(undealt as IndexApp, answer.sources, 256)).toBeUndefined();
    // a source with no previews serve derives nothing
    const bare = answer.sources.map(({ previewsBase: _base, ...source }) => source);
    expect(dealtIconImageUrl(drawn as IndexApp, bare, 256)).toBeUndefined();
  });
});

describe("the deal the settings document keeps", () => {
  it("parses the fixture and lives in its own section", () => {
    expect(DealtIconDeal.parse(fixture("dealt-icon-deal.valid"))).toMatchObject({
      pattern: "print",
      palette: "oxblood",
    });
    expect(SETTINGS_DOC_SECTIONS.MADE_APPS_DEALT).toBe("madeApps.dealt");
    expect(DealtIconDeal.safeParse({ pattern: "print", palette: "oxblood" }).success).toBe(false);
  });
});

describe("shell.icons.draw", () => {
  it("is an internal method, never a client's", () => {
    expect(SHELL_INTERNAL_PROVIDER_METHODS).toContain("shell.icons.draw");
    expect(SHELL_CLIENT_PROVIDER_METHODS as readonly string[]).not.toContain("shell.icons.draw");
  });

  it("parses its fixtures, and refuses a set it does not know", () => {
    expect(ShellIconsDrawParams.parse(fixture("shell-icons-draw-params.valid"))).toMatchObject({
      set: "served",
    });
    expect(ShellIconsDrawResult.parse(fixture("shell-icons-draw-result.valid")).files).toBe(4);
    expect(
      ShellIconsDrawParams.safeParse({ face: { pattern: "night", palette: "prism" }, set: "all" })
        .success,
    ).toBe(false);
  });

  it("main writes into a folder of its own, never the served one", () => {
    expect(LAYOUT.ARTIFACT_DEALT_ICONS_DIR).toEqual(["artifacts", "dealt-icons"]);
    expect(LAYOUT.ARTIFACT_DEALT_ICONS_DIR).not.toEqual(LAYOUT.ARTIFACT_MADE_PREVIEWS_DIR);
  });
});
