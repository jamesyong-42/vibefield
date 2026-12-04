import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * HN-8 — the Hub on the Apps sheet (PL-D3). Its host is Live's island, a CSS container (VibeField
 * DESIGN.md §8 "Artifacts — the Artifacts shelf's contents"). There the panel takes no padding and
 * its header keeps the Hub's words at the island's size; Publish… turns the island to its step,
 * "Publish", whose two choices are two cards side by side. AP-3 (2026-12-04; the lead's ruling 1):
 * every serve is an icon on the islands, so the tile form's tiles, their chip menu, Publish… as a
 * tile and the round plus retired, and every catalog is ONE ROW, its line and Publish…. The 152
 * column's narrow form retired with the edges' drawer, and the side panel's "Close panel" with it.
 */
const CSS = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "src", "frame", "apps", "live-apps.css"),
  "utf8",
);
const tiles = ((): string => {
  const from = CSS.indexOf("@container (min-width: 320px) {");
  if (from < 0) return "";
  const end = CSS.indexOf("\n}\n", from);
  return CSS.slice(from, end < 0 ? CSS.length : end);
})();
/** The reduced-motion block (M6), to the stylesheet's end. */
const still = ((): string => {
  const from = CSS.indexOf("@media (prefers-reduced-motion: reduce) {");
  return from < 0 ? "" : CSS.slice(from);
})();
/** A rule inside a block, by its whole selector list, one selector to a line as biome writes it. */
const ruleIn = (block: string, ...selectors: string[]): string => {
  const from = block.indexOf(`  ${selectors.join(",\n  ")} {`);
  return from < 0 ? "" : block.slice(from, block.indexOf("}", from));
};
/** A rule inside the tile form's query. */
const rule = (...selectors: string[]): string => ruleIn(tiles, ...selectors);
/** A rule outside any query: the list form's, or the Publish… tile's own. */
const outside = CSS.slice(0, CSS.indexOf("@container"));
const base = (selector: string): string => {
  const from = outside.indexOf(`\n${selector} {`);
  return from < 0 ? "" : outside.slice(from, outside.indexOf("}", from));
};

describe("the Hub on Live's island (HN-8, PL-D3; AP-3)", () => {
  it("answers a container of the island's width with no padding of its own and its header at the island's size", () => {
    expect(tiles).not.toBe("");
    // the island is the padding: the panel takes none of its own
    expect(rule(".vf-artifact-panel")).toContain("padding: 0;");
    expect(rule(".vf-artifact-header")).toContain("min-height: 32px;");
    expect(rule(".vf-artifact-header h2")).toContain("font-size: 13px;");
  });

  it("lays the Publish step's two choices side by side as cards on the island, one under the other in the list (ruling 11)", () => {
    expect(base(".vf-artifact-choices")).toContain("display: grid;");
    expect(base(".vf-artifact-choices")).not.toContain("grid-template-columns");
    expect(rule(".vf-artifact-choices")).toContain(
      "grid-template-columns: repeat(2, minmax(0, 1fr));",
    );
    // the ruled page's card: its glyph over its name and its line, 8 apart, on the fill
    const card = rule(".vf-artifact-choices > .vf-artifact-choice");
    expect(card).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(card).toContain("gap: 8px;");
    expect(card).toContain("padding: 16px;");
    expect(card).toContain("border-radius: 14px;");
    expect(card).toContain("background: var(--vf-fill);");
    expect(rule(".vf-artifact-choices > .vf-artifact-choice > span")).toContain("gap: 8px;");
    expect(rule(".vf-artifact-choices > .vf-artifact-choice strong")).toContain("font-size: 14px;");
    expect(rule(".vf-artifact-choices .vf-artifact-chevron")).toContain("display: none;");
  });

  it("AP-3: retires the serves' list, its tiles, their chip menu, Publish… as a tile and the round plus", () => {
    for (const gone of [
      ".vf-artifact-list",
      ".vf-artifact-row",
      ".vf-artifact-preview",
      ".vf-artifact-menu",
      ".vf-artifact-rename",
      ".vf-artifact-publish",
      ".vf-artifact-add",
      ".vf-artifact-status",
    ]) {
      expect(CSS, gone).not.toContain(gone);
    }
    expect(CSS).not.toContain("@container (max-width: 200px)");
    expect(CSS).not.toContain(".vf-artifact-close");
    expect(CSS.match(/@container/g)).toHaveLength(1);
  });

  it("holds the panel's own transitions short under reduced motion (M6)", () => {
    expect(still).toContain("transition-duration: 90ms;");
    expect(still).not.toContain("transform");
  });

  it("MA-D16, AP-3: says every catalog in one row 32 high, its line and Publish… at the two ends", () => {
    const row = base(".vf-artifact-empty-row");
    expect(row).toContain("min-height: 32px;");
    expect(row).toContain("justify-content: space-between;");
    expect(row).toContain("color: var(--vf-text-secondary);");
  });
});
