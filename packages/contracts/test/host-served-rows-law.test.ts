// BP mend 4 (2026-11-29) — THE HOST'S WORDS, AS THE LAW HOLDS THEM ON THE BROWSER'S OWN MANIFEST (BP mend 3's P10, as its
// reader probed it): the Browser's manifest parses; a row the host serves may be PLACED by a manifest, never worded by
// it, so a trailing space in an ask's line or Delete… and Clear data… in another order is refused; and a field this build
// does not know passes, as a tolerant reader's does. Who may place them is the page's to hold (field-app plugins-model:
// the plugin that contributes the Browser's kind alone).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PluginManifestV1 } from "../src/index";

const MANIFEST = join(import.meta.dirname, "../../../plugins/browser-pane/vibefield.plugin.json");
/** A settings row as a manifest carries it, loosely: the rows below rewrite it as a manifest might. */
interface LooseRow {
  id?: string;
  servedBy?: { source?: string };
  ask: { line: string };
  itemActs: Record<string, unknown>[];
  [field: string]: unknown;
}
interface LooseManifest {
  contributes: { settings: { rows: LooseRow[] } };
}
const raw = (): LooseManifest => JSON.parse(readFileSync(MANIFEST, "utf8"));
const rows = (m: LooseManifest): LooseRow[] => m.contributes.settings.rows;

describe("BP mend 4 — the host's words on the Browser's manifest", () => {
  it("the Browser's own manifest parses", () => {
    expect(PluginManifestV1.safeParse(raw()).success).toBe(true);
  });

  it("a trailing space in Clear all's ask is refused: the words are the host's", () => {
    const m = raw();
    const clearAll = rows(m).find((row) => row.id === "clear-all");
    if (clearAll === undefined) throw new Error("no clear-all row");
    clearAll.ask.line = `${clearAll.ask.line} `;
    expect(PluginManifestV1.safeParse(m).success).toBe(false);
  });

  it("the profiles list's acts in another order are refused", () => {
    const m = raw();
    const list = rows(m).find((row) => row.servedBy?.source === "profiles");
    if (list === undefined) throw new Error("no profiles row");
    list.itemActs = [...list.itemActs].reverse();
    expect(PluginManifestV1.safeParse(m).success).toBe(false);
  });

  it("a field this build does not know, on a served row or its act, passes", () => {
    const m = raw();
    const list = rows(m).find((row) => row.servedBy?.source === "profiles");
    if (list === undefined) throw new Error("no profiles row");
    const act = list.itemActs[1];
    if (act === undefined) throw new Error("no second act");
    act["extraDanger"] = false;
    list["laterField"] = "x";
    expect(PluginManifestV1.safeParse(m).success).toBe(true);
  });
});
