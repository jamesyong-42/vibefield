import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BROWSER_PROFILE_COLORS,
  BROWSER_PROFILES_NAMED_MAX,
  type BrowserDataClearAnswer,
  type BrowserDataClearRequest,
  type BrowserProfileRecord,
  BrowserProfiles,
  type BrowserProfilesRefusal,
} from "@vibefield/contracts";
import { describe, expect, it, vi } from "vitest";
import { hostRows, nextLight } from "../src/frame/plugins/plugins-host-rows";
import type { RowItem } from "../src/frame/plugins/plugins-rows";
import { BROWSER_ROW_WORDS, SIGN_INS_UNTIL_QUIT } from "../src/frame/plugins/plugins-words";
import type { FieldBrowserProfilesHost } from "../src/host";

// BP-S6 (2026-11-27; DESIGN.md §8 "Its settings", "The Browser's rows"; §9's words; BP-D19 A, BP-D21 A) — what the host
// serves under the Browser's power, `surface.browser`, on the Browser's page in Plugins…: this Mac's browser profiles,
// a list with Clear data… and Delete… (Default's Clear data… alone) and New browser profile…, and Clear all browsing
// data, an act; each over main's door from BP-S3 (`host.browserProfiles`). Main's counts are said and never more, and
// each refusal in DESIGN.md's words, never the error's own. BP-D4's card in Settings › General went (this file was its
// test); its honest state, BP-1c, moved here word for word.

const WORK: BrowserProfileRecord = {
  id: `p-${"a".repeat(24)}`,
  label: "Work",
  color: "violet",
  createdAt: "2026-11-27T00:00:00.000Z",
};
const HOME: BrowserProfileRecord = {
  id: `p-${"b".repeat(24)}`,
  label: "Personal",
  color: "aqua",
  createdAt: "2026-11-27T00:01:00.000Z",
};

const REFUSALS: readonly BrowserProfilesRefusal[] = [
  "unreadable",
  "unwritable",
  "full",
  "not-listed",
];

interface Fake extends FieldBrowserProfilesHost {
  readonly calls: unknown[][];
  change(): void;
}

/** Main's door over a list of Default, Work and Personal; each door answers as `answers` says, and records its call. */
function fake(answers: Partial<Record<keyof FieldBrowserProfilesHost, unknown>> = {}): Fake {
  const calls: unknown[][] = [];
  const heard = new Set<(list: BrowserProfiles) => void>();
  const list = BrowserProfiles.parse({ profiles: [WORK, HOME], removed: [], lastUsed: "desk" });
  const answer = async (
    door: keyof FieldBrowserProfilesHost,
    args: unknown[],
    fallback: unknown,
  ) => {
    calls.push([door, ...args]);
    const given = answers[door];
    if (given instanceof Error) throw given;
    return (given ?? fallback) as never;
  };
  return {
    calls,
    change: () => {
      for (const handler of heard) handler(list);
    },
    list: () => answer("list", [], { status: "listed", list }),
    create: (params) =>
      answer("create", [params], {
        status: "done",
        profile: { ...params, id: `p-${"c".repeat(24)}`, createdAt: WORK.createdAt },
      }),
    rename: (params) => answer("rename", [params], { status: "done", profile: WORK }),
    recolor: (params) => answer("recolor", [params], { status: "done", profile: WORK }),
    delete: (params) => answer("delete", [params], { status: "done" }),
    setLastUsed: (params) => answer("setLastUsed", [params], { status: "done" }),
    clear: (request: BrowserDataClearRequest) =>
      answer("clear", [request], { profiles: 1, pages: 0 } satisfies BrowserDataClearAnswer),
    onChanged: (handler) => {
      heard.add(handler);
      return () => heard.delete(handler);
    },
  };
}

const profilesOf = (host: Fake) => {
  const door = hostRows({ browserProfiles: host }).list("surface.browser", "profiles");
  if (door === null) throw new Error("the host serves the Browser's profiles");
  return door;
};

const clearAllOf = (host: Fake) => {
  const door = hostRows({ browserProfiles: host }).act("surface.browser", "clear-all");
  if (door === null) throw new Error("the host serves the Browser's Clear all");
  return door;
};

const item = (over: Partial<RowItem> & Pick<RowItem, "id" | "name">): RowItem => ({
  light: null,
  line: null,
  acts: [],
  edits: false,
  ...over,
});
const DEFAULT = item({ id: "desk", name: "Default", acts: ["clear"] });
const WORK_ITEM = item({
  id: WORK.id,
  name: "Work",
  light: "violet",
  acts: ["clear", "delete"],
  edits: true,
});

describe("the Browser's profiles on its page (BP-S6; §8 'The Browser's rows')", () => {
  it("lists Default first, unlit, with Clear data… alone and its name its own; then each profile on this Mac, lit, with Clear data… and Delete…", async () => {
    const door = profilesOf(fake());
    expect(await door.read()).toEqual({
      kind: "items",
      items: [
        DEFAULT,
        WORK_ITEM,
        item({
          id: HOME.id,
          name: "Personal",
          light: "aqua",
          acts: ["clear", "delete"],
          edits: true,
        }),
      ],
    });
    // nothing on this Mac counts a profile's panes or its sites yet, so no item says a count (BP-S4, and main)
    expect(door.lights).toEqual(["violet", "aqua", "rose", "lime"]);
  });

  it("reads a list main can't read as unread — never as an empty list", async () => {
    expect(
      await profilesOf(fake({ list: { status: "unreadable", problem: "corrupt" } })).read(),
    ).toEqual({ kind: "unread" });
    expect(
      await profilesOf(fake({ list: new Error("browser profiles: no user attached") })).read(),
    ).toEqual({ kind: "unread" });
  });

  it("Clear data… clears that one profile and says main's counts, never more", async () => {
    const host = fake({ clear: { profiles: 1, pages: 1 } });
    expect(await profilesOf(host).act(WORK_ITEM, "clear")).toEqual({
      kind: "done",
      said: "Cleared: Work is signed out of every site · 1 open page reloaded.",
    });
    expect(host.calls).toEqual([["clear", { profile: WORK.id }]]);
    const words = async (profiles: number, pages: number, what: RowItem) =>
      (await profilesOf(fake({ clear: { profiles, pages } })).act(what, "clear")).said;
    expect(await words(1, 0, WORK_ITEM)).toBe("Cleared: Work is signed out of every site.");
    expect(await words(1, 3, DEFAULT)).toBe(
      "Cleared: Default is signed out of every site · 3 open pages reloaded.",
    );
    expect(await words(0, 0, WORK_ITEM)).toBe("Nothing to clear: Work holds no site data yet.");
    // Default's is the desk's profile, by its ref
    const desk = fake();
    await profilesOf(desk).act(DEFAULT, "clear");
    expect(desk.calls).toEqual([["clear", { profile: "desk" }]]);
  });

  // BP-S7 (2026-11-27): Delete… is main's own delete door, one request: main takes the profile off the list, clears it
  // at once and ends its open pages. The page clears nothing of its own first (BP-S6 cleared, then removed, from here).
  it("Delete… asks main's delete door alone, once; a delete refused says so; Default is never deleted", async () => {
    const host = fake();
    expect(await profilesOf(host).act(WORK_ITEM, "delete")).toEqual({ kind: "done", said: null });
    expect(host.calls).toEqual([["delete", { id: WORK.id }]]);
    const refused = fake({ delete: { status: "refused", reason: "not-listed" } });
    expect(await profilesOf(refused).act(WORK_ITEM, "delete")).toEqual({
      kind: "refused",
      said: BROWSER_ROW_WORDS.deleteRefused,
    });
    expect(refused.calls).toEqual([["delete", { id: WORK.id }]]);
    // a door that failed (a stranger, no user attached) is refused in the form's words too
    const failed = fake({ delete: new Error("browser profiles refused: unregistered sender 7") });
    expect(await profilesOf(failed).act(WORK_ITEM, "delete")).toEqual({
      kind: "refused",
      said: BROWSER_ROW_WORDS.deleteRefused,
    });
    // Default is never deleted, whatever is asked
    const desk = fake();
    expect((await profilesOf(desk).act(DEFAULT, "delete")).kind).toBe("refused");
    expect(desk.calls).toEqual([]);
  });

  it("says each refusal from main in DESIGN.md's words, by the act refused — never the error's own text", async () => {
    for (const reason of REFUSALS) {
      const refusal = { status: "refused", reason };
      const said = [
        (await profilesOf(fake({ clear: refusal })).act(WORK_ITEM, "clear")).said,
        (await profilesOf(fake({ delete: refusal })).act(WORK_ITEM, "delete")).said,
        (await profilesOf(fake({ create: refusal })).add?.("Travel"))?.said,
        (
          await profilesOf(fake({ rename: refusal })).edit?.(WORK_ITEM, {
            name: "Office",
            light: "violet",
          })
        )?.said,
        (await clearAllOf(fake({ clear: refusal })).act()).said,
      ];
      expect(said, reason).toEqual([
        BROWSER_ROW_WORDS.clearRefused,
        BROWSER_ROW_WORDS.deleteRefused,
        // BP-S7 (the cap): a new profile refused `full` says the cap's own words (the row below)
        reason === "full" ? BROWSER_ROW_WORDS.profilesFull : BROWSER_ROW_WORDS.saveRefused,
        BROWSER_ROW_WORDS.saveRefused,
        BROWSER_ROW_WORDS.clearRefused,
      ]);
      expect(said.join(" ")).not.toContain(reason);
    }
    const thrown = new Error("browser profiles refused: unregistered sender 7");
    const said = [
      (await profilesOf(fake({ clear: thrown })).act(WORK_ITEM, "clear")).said,
      (await profilesOf(fake({ create: thrown })).add?.("Travel"))?.said,
      (await clearAllOf(fake({ clear: thrown })).act()).said,
    ];
    expect(said).toEqual([
      BROWSER_ROW_WORDS.clearRefused,
      BROWSER_ROW_WORDS.saveRefused,
      BROWSER_ROW_WORDS.clearRefused,
    ]);
    expect(said.join(" ")).not.toContain("unregistered");
    // DESIGN.md §9's words, as the form says a refusal
    expect([
      BROWSER_ROW_WORDS.clearRefused,
      BROWSER_ROW_WORDS.deleteRefused,
      BROWSER_ROW_WORDS.saveRefused,
    ]).toEqual([
      "Couldn't clear that. Try again.",
      "Couldn't delete it. Try again.",
      "Couldn't save that. Try again.",
    ]);
  });

  it("New browser profile… makes one in the next free light, its name trimmed; a name already on the list says so, Default's too", async () => {
    const host = fake();
    expect(await profilesOf(host).add?.("  Travel ")).toEqual({ kind: "done", said: null });
    // Work wears violet and Personal aqua: the next free is rose
    expect(host.calls.filter(([door]) => door === "create")).toEqual([
      ["create", { label: "Travel", color: "rose" }],
    ]);
    for (const [typed, named] of [
      ["work", "Work"],
      ["Default", "Default"],
      [" PERSONAL ", "Personal"],
    ] as const) {
      const taken = fake();
      expect(await profilesOf(taken).add?.(typed)).toEqual({
        kind: "refused",
        said: `There's already a profile named ${named}.`,
      });
      expect(taken.calls.some(([door]) => door === "create")).toBe(false);
    }
    expect(BROWSER_ROW_WORDS.taken("Work")).toBe("There's already a profile named Work.");
  });

  // BP-S7 (2026-11-27, the cap; DESIGN.md §8 "A pane's browser profile", §9): a Mac keeps at most 63 browser profiles
  // besides Default, 64 in all. Main refuses a 64th as `full`, and the page says so in its own words,
  // never the form's "Try again" (trying again cannot help until one is deleted).
  it("a 64th named profile is refused in the cap's own words: This Mac keeps at most 63 browser profiles besides Default", async () => {
    const full = BrowserProfiles.parse({
      profiles: Array.from({ length: BROWSER_PROFILES_NAMED_MAX }, (_, n) => ({
        id: `p-${String(n).padStart(24, "0")}`,
        label: `Profile ${n + 1}`,
        color: BROWSER_PROFILE_COLORS[n % BROWSER_PROFILE_COLORS.length],
        createdAt: WORK.createdAt,
      })),
      removed: [],
      lastUsed: "desk",
    });
    const host = fake({
      list: { status: "listed", list: full },
      create: { status: "refused", reason: "full" },
    });
    expect(await profilesOf(host).add?.("Travel")).toEqual({
      kind: "refused",
      said: "This Mac keeps at most 63 browser profiles besides Default. Delete one to make another.",
    });
    expect(host.calls.filter(([door]) => door === "create")).toHaveLength(1);
    expect(BROWSER_ROW_WORDS.profilesFull).toBe(
      "This Mac keeps at most 63 browser profiles besides Default. Delete one to make another.",
    );
    // §9 holds the sentence: DESIGN.md is read here, so the doc and the words move together
    const design = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../../DESIGN.md"),
      "utf8",
    ).replace(/\s+/gu, " ");
    expect(design).toContain(`keeps says "${BROWSER_ROW_WORDS.profilesFull}"`);
  });

  // BP mend 3 (2026-11-28): main holds the name rule, so a name another window took meanwhile comes back `taken`, said in
  // the name's own words, never the form's "Try again"; and a list holding a light this build does not know (a later
  // build's) deals as if none wore it
  it("a name main says is taken (another window made it meanwhile) is said in its own words; a light this build does not know is worn by none of the four", async () => {
    const host = fake({ create: { status: "refused", reason: "taken" } });
    expect(await profilesOf(host).add?.(" Travel ")).toEqual({
      kind: "refused",
      said: "There's already a profile named Travel.",
    });
    const renamed = fake({ rename: { status: "refused", reason: "taken" } });
    expect(
      await profilesOf(renamed).edit?.(WORK_ITEM, { name: "Clients", light: "violet" }),
    ).toEqual({ kind: "refused", said: "There's already a profile named Clients." });
    expect(nextLight(["amber", "violet"])).toBe("aqua");
  });

  it("deals the lights violet, aqua, rose, lime, then the one the fewest wear, first in that order (§2.11)", () => {
    expect(nextLight([])).toBe("violet");
    expect(nextLight(["violet"])).toBe("aqua");
    expect(nextLight(["violet", "aqua", "lime"])).toBe("rose");
    expect(nextLight(["violet", "aqua", "rose", "lime"])).toBe("violet");
    expect(nextLight(["violet", "aqua", "rose", "lime", "violet", "rose"])).toBe("aqua");
  });

  it("changes a profile's name and light on its row: only what changed is sent, and a name on the list says so", async () => {
    const recolour = fake();
    expect(await profilesOf(recolour).edit?.(WORK_ITEM, { name: "Work", light: "rose" })).toEqual({
      kind: "done",
      said: null,
    });
    expect(recolour.calls.filter(([what]) => what !== "list")).toEqual([
      ["recolor", { id: WORK.id, color: "rose" }],
    ]);
    const rename = fake();
    await profilesOf(rename).edit?.(WORK_ITEM, { name: " Office ", light: "violet" });
    expect(rename.calls.filter(([what]) => what !== "list")).toEqual([
      ["rename", { id: WORK.id, label: "Office" }],
    ]);
    // its own name in another case is its own, not another's
    const own = fake();
    await profilesOf(own).edit?.(WORK_ITEM, { name: "work", light: "violet" });
    expect(own.calls.filter(([what]) => what !== "list")).toEqual([
      ["rename", { id: WORK.id, label: "work" }],
    ]);
    const taken = fake();
    expect(
      await profilesOf(taken).edit?.(WORK_ITEM, { name: "Personal", light: "violet" }),
    ).toEqual({ kind: "refused", said: "There's already a profile named Personal." });
    expect(taken.calls.filter(([what]) => what !== "list")).toEqual([]);
  });

  it("follows main's list as main changes it, until the row lets it go", () => {
    const host = fake();
    const heard = vi.fn();
    const stop = profilesOf(host).onChange?.(heard);
    host.change();
    expect(heard).toHaveBeenCalledOnce();
    stop?.();
    host.change();
    expect(heard).toHaveBeenCalledOnce();
  });
});

describe("Clear all browsing data (BP-S6; §8 'The Browser's rows', BP-D19 A)", () => {
  // BP mend 3 (2026-11-28): Clear all is never taken away — while main can't read this Mac's list whole it clears Default and
  // every open page's profile, and the page says the others were not reached, never "every browser profile"
  it("while main could not reach every profile, says what it cleared and that the others were not", async () => {
    const host = fake({ clear: { profiles: 1, pages: 2, unreached: true } });
    expect(await clearAllOf(host).act()).toEqual({
      kind: "done",
      said: "Cleared: Default and every open page are signed out of every site · 2 open pages reloaded. VibeField can't read this Mac's other browser profiles, so they weren't cleared.",
    });
  });

  it("clears every profile on the list, open or not, and says main's counts", async () => {
    const host = fake({ clear: { profiles: 3, pages: 3 } });
    expect(await clearAllOf(host).act()).toEqual({
      kind: "done",
      said: "Cleared: every browser profile is signed out of every site · 3 open pages reloaded.",
    });
    expect(host.calls).toEqual([["clear", { all: true }]]);
    expect((await clearAllOf(fake({ clear: { profiles: 2, pages: 0 } })).act()).said).toBe(
      "Cleared: every browser profile is signed out of every site.",
    );
    expect((await clearAllOf(fake({ clear: { profiles: 0, pages: 0 } })).act()).said).toBe(
      BROWSER_ROW_WORDS.nothingAll,
    );
  });
});

describe("BP-1c's honest state, moved from Settings › General's card (BP-S6)", () => {
  it("says over the rows that this Mac's browser keeps sign-ins only until VibeField quits, word for word", () => {
    const rows = hostRows({ browserProfiles: fake() }, "until-quit");
    expect(rows.notice("surface.browser")).toEqual({
      title: "The desk browser can't keep sign-ins here",
      description:
        "Sites on your desk stay signed in only until VibeField quits. This copy keeps its data outside its browser's own folder, and the browser saves sign-ins to disk only inside it. To keep them, start VibeField with its data inside that folder; the log in Settings › Diagnostics names both.",
    });
    expect(rows.notice("surface.browser")).toEqual(SIGN_INS_UNTIL_QUIT);
    // a desktop that keeps them, or said nothing, says nothing; nor does another power
    expect(hostRows({ browserProfiles: fake() }, "kept").notice("surface.browser")).toBeNull();
    expect(hostRows({ browserProfiles: fake() }).notice("surface.browser")).toBeNull();
    expect(rows.notice("surface.attach")).toBeNull();
  });
});

describe("where the host serves a row (BP-S6)", () => {
  it("serves nothing where main keeps no list, nor for another power, source or kind", () => {
    const none = hostRows({});
    expect([
      none.list("surface.browser", "profiles"),
      none.act("surface.browser", "clear-all"),
    ]).toEqual([null, null]);
    const rows = hostRows({ browserProfiles: fake() });
    expect(rows.list("surface.browser", "elsewhere")).toBeNull();
    expect(rows.list("surface.attach", "profiles")).toBeNull();
    expect(rows.act("surface.browser", "profiles")).toBeNull();
    expect(rows.list("surface.browser", "clear-all")).toBeNull();
  });
});
