import { describe, expect, it } from "vitest";
import { SanitizedContributions } from "../src/plugin-registry";
import {
  HOST_SERVED_ROWS,
  PluginManifestV1,
  type SettingsActRow,
  SettingsContribution,
  type SettingsListRow,
  SettingsRowDone,
  SettingsRowItems,
  SettingsRowRequest,
  validatePluginManifest,
} from "../src/plugins";

// BP-S6 (2026-11-27; DESIGN.md §8 "Its settings", "Two more kinds of row"; BP-D21 A): a plugin's settings gain two rows
// that keep no value — a list the plugin keeps, each item with its acts, and an act that asks first. Each row declares
// what serves it: a method of the plugin's own service, or the host, for a power the plugin asks for. The law refuses a
// row whose server the plugin does not declare, and an act with no ask.

// (BP mend 3, 2026-11-28: a row the host serves says the host's words, HOST_SERVED_ROWS; these took shorter ones of
// their own)
const PROFILES: SettingsListRow = {
  ...(HOST_SERVED_ROWS["surface.browser"]?.["profiles"] as Omit<
    SettingsListRow,
    "id" | "servedBy"
  >),
  id: "profiles",
  servedBy: { power: "surface.browser", source: "profiles" },
};

const CLEAR_ALL: SettingsActRow = {
  ...(HOST_SERVED_ROWS["surface.browser"]?.["clear-all"] as Omit<
    SettingsActRow,
    "id" | "servedBy"
  >),
  id: "clear-all",
  servedBy: { power: "surface.browser", source: "clear-all" },
};

/** A plugin with a renderer, asking for the browser's power, and declaring the given settings. */
const manifest = (settings: unknown, extra: Record<string, unknown> = {}) => ({
  manifestVersion: 1,
  id: "com.example.pages",
  version: "0.1.0",
  title: "Pages",
  engines: { app: "^0.1.0", contracts: "^0.1.0" },
  entries: { renderer: "./dist/renderer.js" },
  activation: ["onObject:com.example.pages"],
  capabilities: ["surface.attach", "surface.browser"],
  contributes: {
    objects: [
      {
        type: "com.example.pages",
        title: "Pages",
        schemaVersion: 1,
        size: { w: 100, h: 100 },
        props: {},
        groups: {},
        binding: { kind: "pages" },
      },
    ],
    settings,
  },
  ...extra,
});

/** The same plugin running a service that declares one method, `x.com.example.pages.rows`. */
const withService = (settings: unknown) =>
  manifest(settings, {
    entries: { renderer: "./dist/renderer.js", service: "./dist/service.js" },
    capabilities: ["surface.attach", "surface.browser", "services.provide"],
    contributes: {
      ...manifest(settings).contributes,
      services: [
        {
          namespace: "x.com.example.pages",
          methods: [
            {
              name: "rows",
              kind: "mutation",
              requiredCapability: "storage.self",
              idempotent: false,
              locality: "local",
              input: {},
              output: {},
            },
          ],
        },
      ],
    },
  });

const issues = (raw: unknown): string => {
  const result = validatePluginManifest(raw);
  return result.ok ? "" : result.issues.join("\n");
};

describe("the settings rows that keep no value (BP-S6; DESIGN.md §8 'Two more kinds of row')", () => {
  it("accepts a list and an act served by the host for a power the plugin asks for — no storage.self, for nothing is read from code", () => {
    const result = validatePluginManifest(
      manifest({ properties: {}, rows: [PROFILES, CLEAR_ALL] }),
    );
    if (!result.ok) throw new Error(result.issues.join(" · "));
    const rows = result.manifest.contributes?.settings?.rows ?? [];
    expect(rows.map((row) => [row.kind, row.id])).toEqual([
      ["list", "profiles"],
      ["act", "clear-all"],
    ]);
    // a list's items' acts and its own act are kept in the order declared
    const list = rows[0];
    expect(list?.kind === "list" ? list.itemActs?.map((act) => act.id) : null).toEqual([
      "clear",
      "delete",
    ]);
    expect(list?.kind === "list" ? list.add : null).toEqual({
      act: "New browser profile…",
      confirm: "Create",
    });
  });

  it("still asks storage.self of a plugin with code that declares a VALUE it reads", () => {
    const value = { theme: { title: "Theme", scope: "user", schema: { type: "string" } } };
    expect(issues(manifest({ properties: value }))).toMatch(
      /requires the storage\.self capability/,
    );
    expect(issues(manifest({ properties: value, rows: [CLEAR_ALL] }))).toMatch(
      /requires the storage\.self capability/,
    );
  });

  it("refuses a row served for a power the plugin does not ask for", () => {
    const out = issues(
      manifest(
        { properties: {}, rows: [CLEAR_ALL] },
        { capabilities: ["surface.attach"], activation: ["onObject:com.example.pages"] },
      ),
    );
    expect(out).toMatch(/settings row clear-all is served for surface\.browser/);
  });

  it("refuses a row served by a method the plugin's services do not declare", () => {
    const served = { ...CLEAR_ALL, servedBy: { service: "x.com.example.pages.nothing" } };
    expect(issues(withService({ properties: {}, rows: [served] }))).toMatch(
      /settings row clear-all is served by x\.com\.example\.pages\.nothing/,
    );
    // a declared method serves it
    const good = { ...CLEAR_ALL, servedBy: { service: "x.com.example.pages.rows" } };
    expect(issues(withService({ properties: {}, rows: [good] }))).toBe("");
    // and a plugin with no service at all declares none
    expect(issues(manifest({ properties: {}, rows: [good] }))).toMatch(
      /settings row clear-all is served by x\.com\.example\.pages\.rows/,
    );
  });

  it("refuses a row served by both a service and a power, and one served by neither", () => {
    const both = {
      ...CLEAR_ALL,
      servedBy: { service: "x.com.example.pages.rows", power: "surface.browser", source: "x" },
    };
    expect(issues(withService({ properties: {}, rows: [both] }))).toMatch(
      /served by a service or for a power, never both/,
    );
    const neither = { ...CLEAR_ALL, servedBy: {} };
    expect(issues(manifest({ properties: {}, rows: [neither] }))).not.toBe("");
    // a power names its source
    const sourceless = { ...CLEAR_ALL, servedBy: { power: "surface.browser" } };
    expect(issues(manifest({ properties: {}, rows: [sourceless] }))).not.toBe("");
  });

  it("an act asks first: its ask has a line and the confirm word, and it says whether it destroys", () => {
    const { ask: _ask, ...askless } = CLEAR_ALL;
    expect(issues(manifest({ properties: {}, rows: [askless] }))).not.toBe("");
    const { destroys: _destroys, ...silent } = CLEAR_ALL;
    expect(issues(manifest({ properties: {}, rows: [silent] }))).not.toBe("");
    const lineless = { ...CLEAR_ALL, ask: { line: "", confirm: "Clear all data" } };
    expect(issues(manifest({ properties: {}, rows: [lineless] }))).not.toBe("");
    const wordless = { ...CLEAR_ALL, ask: { line: "It clears.", confirm: "" } };
    expect(issues(manifest({ properties: {}, rows: [wordless] }))).not.toBe("");
    // an item's act the same
    const [clear, remove] = PROFILES.itemActs ?? [];
    const { destroys: _gone, ...itemSilent } = clear ?? {};
    const list = { ...PROFILES, itemActs: [itemSilent, remove] };
    expect(issues(manifest({ properties: {}, rows: [list] }))).not.toBe("");
  });

  it("an act that asks first says so with its ellipsis (§9: a command that asks before it acts)", () => {
    const bare = { ...CLEAR_ALL, act: "Clear all data" };
    expect(issues(manifest({ properties: {}, rows: [bare] }))).toMatch(
      /settings row clear-all: an act that asks first ends its word with …/,
    );
    const [clear, remove] = PROFILES.itemActs ?? [];
    const item = { ...PROFILES, itemActs: [{ ...clear, act: "Clear data" }, remove] };
    expect(issues(manifest({ properties: {}, rows: [item] }))).toMatch(
      /settings row profiles: an act that asks first ends its word with …/,
    );
    const add = { ...PROFILES, add: { act: "New browser profile", confirm: "Create" } };
    expect(issues(manifest({ properties: {}, rows: [add] }))).toMatch(
      /settings row profiles: an act that asks first ends its word with …/,
    );
  });

  it("keeps each row's id apart from every other row's and every value's key, and each item act's within its list", () => {
    expect(issues(manifest({ properties: {}, rows: [CLEAR_ALL, CLEAR_ALL] }))).toMatch(
      /duplicate settings ids: clear-all/,
    );
    const value = { "clear-all": { title: "Clear", scope: "device", schema: { type: "boolean" } } };
    expect(
      issues(manifest({ properties: value, rows: [CLEAR_ALL] }, { capabilities: [] })),
    ).toMatch(/duplicate settings ids: clear-all/);
    const [clear] = PROFILES.itemActs ?? [];
    const twice = { ...PROFILES, itemActs: [clear, clear] };
    expect(issues(manifest({ properties: {}, rows: [twice] }))).toMatch(
      /settings row profiles: duplicate item acts: clear/,
    );
  });

  it("is a tolerant reader: a field it does not know on a row survives a parse", () => {
    const parsed = SettingsContribution.parse({
      properties: {},
      rows: [{ ...CLEAR_ALL, later: { field: 1 } }],
    });
    expect((parsed.rows?.[0] as Record<string, unknown> | undefined)?.later).toEqual({ field: 1 });
    // and the registry carries the rows to the window as declared
    const carried = SanitizedContributions.parse({
      settings: { properties: {}, rows: [PROFILES, CLEAR_ALL] },
    });
    expect(carried.settings?.rows?.map((row) => row.id)).toEqual(["profiles", "clear-all"]);
    expect(PluginManifestV1.safeParse(manifest({ properties: {} })).success).toBe(true);
  });
});

describe("what a row's service method is sent, and answers (BP-S6)", () => {
  it("is sent a read of a list, an act on an item or on the row, or a new item's name — and nothing else", () => {
    expect(SettingsRowRequest.parse({ op: "read", row: "profiles" })).toEqual({
      op: "read",
      row: "profiles",
    });
    expect(
      SettingsRowRequest.parse({ op: "act", row: "profiles", act: "clear", item: "p-1" }),
    ).toEqual({ op: "act", row: "profiles", act: "clear", item: "p-1" });
    expect(SettingsRowRequest.parse({ op: "act", row: "clear-all", act: "clear-all" }).op).toBe(
      "act",
    );
    expect(SettingsRowRequest.parse({ op: "add", row: "profiles", name: "  Work " })).toEqual({
      op: "add",
      row: "profiles",
      name: "Work",
    });
    expect(SettingsRowRequest.safeParse({ op: "add", row: "profiles", name: "   " }).success).toBe(
      false,
    );
    expect(SettingsRowRequest.safeParse({ op: "drop", row: "profiles" }).success).toBe(false);
  });

  it("answers a list's items, each with its name, its line and the acts it takes; and an act's words, or none", () => {
    const items = SettingsRowItems.parse({
      items: [
        { id: "a", name: "Alpha", line: "2 cards", acts: ["clear"] },
        { id: "b", name: "Beta" },
      ],
    });
    expect(items.items.map((item) => [item.id, item.acts])).toEqual([
      ["a", ["clear"]],
      ["b", []],
    ]);
    expect(SettingsRowItems.safeParse({ items: [{ id: "a" }] }).success).toBe(false);
    expect(SettingsRowDone.parse({ said: "Cleared." }).said).toBe("Cleared.");
    expect(SettingsRowDone.parse({}).said).toBeUndefined();
  });
});

// BP mend 3 (2026-11-28; contracts HOST_SERVED_ROWS) — THE HOST PINS THE WORDS OF A ROW IT SERVES: a plugin holding the
// Browser's power could put main's Clear all and Delete… under its own words ("Refresh…", in no danger ink, sending
// {all: true}). A manifest may place such a row, never word it: the law refuses a row whose words differ from the host's,
// and one for a source the host does not serve.
describe("BP mend 3 — a row the host serves says the host's words", () => {
  const refusedFor = (rows: unknown[]): string[] => {
    const parsed = validatePluginManifest(manifest({ properties: {}, rows }));
    return parsed.ok ? [] : parsed.issues;
  };

  it("refuses Clear all under a plugin's own word, in no danger ink", () => {
    const disguised = { ...CLEAR_ALL, act: "Refresh…", destroys: false };
    expect(refusedFor([disguised]).some((m) => /the host's words/u.test(m))).toBe(true);
    const asked = { ...CLEAR_ALL, ask: { line: "Refresh your pages.", confirm: "Refresh" } };
    expect(refusedFor([asked]).some((m) => /the host's words/u.test(m))).toBe(true);
  });

  it("refuses the profiles list with Delete… under its own word, or taking nothing off the list", () => {
    const acts = PROFILES.itemActs ?? [];
    for (const changed of [
      [acts[0], { ...acts[1], act: "Archive…" }],
      [acts[0], { ...acts[1], removes: false }],
      [acts[0]],
    ]) {
      const row = { ...PROFILES, itemActs: changed };
      expect(refusedFor([row]).some((m) => /the host's words/u.test(m))).toBe(true);
    }
    expect(
      refusedFor([{ ...PROFILES, title: "Accounts" }]).some((m) => /the host's words/u.test(m)),
    ).toBe(true);
  });

  it("refuses a source the host does not serve for the power; the host's own words pass", () => {
    const stray = { ...CLEAR_ALL, servedBy: { power: "surface.browser", source: "history" } };
    expect(refusedFor([stray]).some((m) => /serves no history/u.test(m))).toBe(true);
    expect(refusedFor([PROFILES, CLEAR_ALL])).toEqual([]);
  });
});
