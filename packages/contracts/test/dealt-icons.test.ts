import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  IndexApp,
  IndexAppsResult,
  IndexArtifactPageResponse,
  IndexCatalogApp,
  MadeAppIconWord,
  madeAppIconWord,
} from "../src/agent-index";
import { AppTarget, appTargetKey } from "../src/app-target";
import {
  ARTIFACT_PREVIEW_ROUTE,
  ArtifactCatalogEntry,
  ArtifactView,
  artifactDealtIconUrl,
} from "../src/artifacts";
import { ArtifactIconDealParams, ArtifactIconDealResult } from "../src/dealt-icon-door";
import {
  DEALT_ICON_GLYPHS,
  DEALT_ICON_PALETTES,
  DEALT_ICON_PATTERNS,
  DealtIcon,
  DealtIconDeal,
  DealtIconGlyph,
  type DealtIconSize,
  dealtIconGlyphOf,
  dealtIconPath,
  dealtIconSizeFor,
  dealtIconVariant,
  ShellIconsDrawParams,
  ShellIconsDrawResult,
} from "../src/dealt-icons";
import { METHODS } from "../src/methods";
import { SETTINGS_DOC_SECTIONS } from "../src/plugin-distribution";
import { DEALT_ICON, LAYOUT, MADE_APP_LIMITS } from "../src/registries";
import { SHELL_CLIENT_PROVIDER_METHODS, SHELL_INTERNAL_PROVIDER_METHODS } from "../src/shell";

// AP-2 (2026-12-03; AP-D2 (a) and AP-D3 (a) of Apps and Pages; the lead's ruling 1, 2026-12-04) — the dealt icon: the
// deck's words, the icon on both rows (an app's, served; a page's, dealt only when installed), an app's picture's
// address, the target a deal is keyed by, the deal the settings document keeps, the deal door and the shell's
// drawing door.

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

describe("an app's icon (ArtifactView.icon, its origin's claim)", () => {
  it("rides the catalog entry to the view, and a word this build cannot read costs the icon alone", () => {
    const view = ArtifactView.parse(fixture("artifact-view.dealt-icon"));
    expect(view.icon).toEqual({
      pattern: "wormhole",
      palette: "saturn-blue",
      servedBy: view.originDeviceId,
    });
    const { artifactKey: _k, originDeviceName: _n, originOnline: _o, ...entry } = view;
    expect(ArtifactCatalogEntry.parse(entry).icon).toEqual(view.icon);
    const unread = ArtifactView.parse({ ...view, icon: { pattern: "spiral", palette: "prism" } });
    expect(unread.icon).toBeUndefined();
    expect(unread.title).toBe(view.title);
    expect(ArtifactView.parse(fixture("artifact-view.valid")).icon).toBeUndefined();
  });
});

describe("a page's icon (IndexApp.icon, dealt only when installed)", () => {
  const answer = () => IndexAppsResult.parse(fixture("index-apps.dealt-icons"));

  it("parses every state: dealt, dealt with a glyph, unreadable, not dealt; never served", () => {
    const rows = answer().rows;
    expect(rows.map((row) => row.icon?.pattern ?? null)).toEqual([
      "wormhole",
      "mobius",
      null,
      null,
    ]);
    expect(rows.every((row) => row.icon?.servedBy === undefined)).toBe(true);
    expect(rows[1]?.icon?.glyph).toBe("globe");
    expect(rows[2]?.title, "an unreadable icon costs the icon, never the row").toBeDefined();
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

// AP-2 (2026-12-04; AP-D2 (a), rosetta 0.1.13's RO-41) — the maker's icon word: rosetta keeps it, the apps row carries
// it, and the dealt icon names it as its glyph when §13 holds a glyph of that name.
describe("the maker's icon word (rosetta 0.1.13) and the glyph it names", () => {
  it("reads rosetta's 0.1.13 page: the golden's publication names its word", () => {
    const page = IndexArtifactPageResponse.parse(fixture("index-artifacts-response.icon-word"));
    expect(page.entries[0]?.publication.icon).toBe("chart");
    expect(madeAppIconWord(page.entries[0]?.publication.icon)).toBe("chart");
    // the protocol-30 golden (a library before 0.1.13) leaves the key out, and reads as no word
    const older = IndexArtifactPageResponse.parse(fixture("index-artifacts-response.rosetta-30"));
    expect(older.entries[0]?.publication.icon).toBeUndefined();
    expect(madeAppIconWord(older.entries[0]?.publication.icon)).toBeUndefined();
  });

  it("a mistyped word costs the word alone, never rosetta's page", () => {
    const page = fixture("index-artifacts-response.icon-word") as {
      entries: Array<{ publication: Record<string, unknown> }>;
    };
    const entry = page.entries[0];
    if (entry === undefined) throw new Error("the golden's entry");
    for (const icon of [7, { word: "chart" }, true]) {
      const read = IndexArtifactPageResponse.parse({
        ...page,
        entries: [{ ...entry, publication: { ...entry.publication, icon } }],
      });
      expect(read.entries[0]?.publication.icon, JSON.stringify(icon)).toBeUndefined();
    }
  });

  it("keeps a word by rosetta's own rule: trimmed, lower-cased, at most 40, ASCII letters, digits, hyphens, spaces", () => {
    const cases: Array<[unknown, string | undefined]> = [
      ["chart", "chart"],
      ["  Map Pin  ", "map pin"],
      ["type-text", "type-text"],
      ["-", "-"],
      [`${"a".repeat(39)} b`, "a".repeat(39)],
      ["x".repeat(41), "x".repeat(40)],
      ["map pin!", undefined],
      ["café", undefined],
      ["tab\there", undefined],
      ["   ", undefined],
      ["", undefined],
      [null, undefined],
      [undefined, undefined],
      [42, undefined],
    ];
    expect(MADE_APP_LIMITS.ICON_WORD_CHARS).toBe(40);
    for (const [raw, kept] of cases) {
      expect(madeAppIconWord(raw), JSON.stringify(raw)).toBe(kept);
      if (kept !== undefined) {
        expect(MadeAppIconWord.safeParse(kept).success, kept).toBe(true);
        // the rule is idempotent: a word rosetta kept comes out as it was kept
        expect(madeAppIconWord(kept), kept).toBe(kept);
      }
    }
    for (const unkept of ["Chart", " chart", "chart ", "map pin!", "x".repeat(41), ""]) {
      expect(MadeAppIconWord.safeParse(unkept).success, unkept).toBe(false);
    }
  });

  it("names a §13 glyph only when the set holds one of that name; any other word leaves the picture alone", () => {
    expect(DEALT_ICON_GLYPHS).toHaveLength(73);
    for (const name of DEALT_ICON_GLYPHS) {
      expect(DealtIconGlyph.safeParse(name).success, name).toBe(true);
      expect(dealtIconGlyphOf(name), name).toBe(name);
    }
    expect(dealtIconGlyphOf("code")).toBe("code");
    expect(dealtIconGlyphOf("type text"), "a space is the name's hyphen").toBe("type-text");
    expect(dealtIconGlyphOf("clear  marks"), "a run of spaces is one").toBe("clear-marks");
    // the Artifact tool's own examples that §13 does not hold, and words no glyph is named
    for (const word of ["chart", "calendar", "recipe", "map", "map pin", "-", "codes", "co de"]) {
      expect(dealtIconGlyphOf(word), word).toBeUndefined();
    }
    expect(dealtIconGlyphOf(undefined)).toBeUndefined();
  });

  it("rides the apps row beside its description, and the door's icon names its glyph only for a word §13 holds", () => {
    const row = IndexCatalogApp.parse(fixture("index-catalog-app.icon-word"));
    expect(row.iconWord).toBe("code");
    expect(IndexCatalogApp.parse(fixture("index-catalog-app.valid")).iconWord).toBeUndefined();
    const rows = IndexAppsResult.parse(fixture("index-apps.icon-word")).rows;
    expect(rows.map((each) => each.iconWord ?? null)).toEqual(["code", "chart", "globe", null]);
    expect(rows.map((each) => each.icon?.glyph ?? null)).toEqual(["code", null, null, null]);
    for (const each of rows) {
      if (each.icon === undefined) continue;
      expect(each.icon.glyph, each.title).toBe(dealtIconGlyphOf(each.iconWord));
    }
    expect(rows[3]?.title, "a word this build cannot read costs the word, never the row").toBe(
      "Packing list",
    );
  });
});

describe("an app's picture's address", () => {
  interface Case {
    url?: string;
    originDeviceId: string;
    icon?: { pattern: string; palette: string; glyph?: string; servedBy?: string };
    px: number;
    expect: string | null;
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

  it("derives every case of the vector, and nothing from a row, base or size it refuses", () => {
    for (const c of vector.cases) {
      const icon = c.icon === undefined ? undefined : DealtIcon.parse(c.icon);
      const row = { ...c, icon };
      expect(artifactDealtIconUrl(row, c.px as DealtIconSize) ?? null, JSON.stringify(c)).toBe(
        c.expect,
      );
    }
  });

  it("is under the app's preview route, beside its thumbnail", () => {
    const view = ArtifactView.parse(fixture("artifact-view.dealt-icon"));
    expect(view.thumbnailUrl).toContain(`${ARTIFACT_PREVIEW_ROUTE}/`);
    expect(artifactDealtIconUrl(view, 256)).toBe(
      `${view.url}${ARTIFACT_PREVIEW_ROUTE}/${dealtIconPath(view.icon as DealtIcon, 256)}`,
    );
    expect(
      dealtIconPath({ pattern: "night", palette: "prism" }, 100 as DealtIconSize),
    ).toBeUndefined();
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
});

describe("the target a deal is keyed by (AppTarget, PB-1's union)", () => {
  it("is an app by its artifactId or a page by its appId, and nothing else", () => {
    const page = AppTarget.parse({ kind: "page", appId: "a".repeat(64) });
    const app = AppTarget.parse({ kind: "app", artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" });
    expect(appTargetKey(page)).toBe(`page:${"a".repeat(64)}`);
    expect(appTargetKey(app)).toBe("app:01ARZ3NDEKTSV4RRFFQ69G5FAV");
    for (const bad of [
      { kind: "app", appId: "a".repeat(64) },
      { kind: "page", artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" },
      { kind: "page", appId: "not-hex" },
      { kind: "folder", artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" },
    ]) {
      expect(AppTarget.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe("the deal the settings document keeps", () => {
  it("parses the fixture and lives in its own section, named for both kinds", () => {
    expect(DealtIconDeal.parse(fixture("dealt-icon-deal.valid"))).toMatchObject({
      pattern: "print",
      palette: "oxblood",
    });
    expect(SETTINGS_DOC_SECTIONS.DEALT_ICONS).toBe("dealtIcons");
    expect(DealtIconDeal.safeParse({ pattern: "print", palette: "oxblood" }).success).toBe(false);
  });
});

describe("artifact.icon.deal — deal this thing now", () => {
  it("is apps.use, LOCAL and idempotent", () => {
    expect(METHODS.find((m) => m.method === "artifact.icon.deal")).toEqual({
      surface: "product",
      method: "artifact.icon.deal",
      scope: "apps.use",
      idempotent: true,
      locality: "local",
    });
  });

  it("takes a target of either kind and answers a face", () => {
    expect(
      ArtifactIconDealParams.parse(fixture("artifact-icon-deal-params.valid")).target.kind,
    ).toBe("page");
    expect(ArtifactIconDealParams.parse(fixture("artifact-icon-deal-params.app")).target.kind).toBe(
      "app",
    );
    expect(ArtifactIconDealParams.safeParse({ appId: "a".repeat(64) }).success).toBe(false);
    expect(ArtifactIconDealResult.parse(fixture("artifact-icon-deal.valid")).icon).toEqual({
      pattern: "contour",
      palette: "afterglow",
    });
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

  it("main writes into a folder of its own, never a served one", () => {
    expect(LAYOUT.ARTIFACT_DEALT_ICONS_DIR).toEqual(["artifacts", "dealt-icons"]);
    expect(LAYOUT.ARTIFACT_DEALT_ICONS_DIR).not.toEqual(LAYOUT.ARTIFACT_PREVIEWS_DIR);
    expect(LAYOUT.ARTIFACT_DEALT_ICONS_DIR).not.toEqual(LAYOUT.ARTIFACT_MADE_PREVIEWS_DIR);
  });
});
