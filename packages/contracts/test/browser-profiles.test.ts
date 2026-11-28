import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  BROWSER_DESK_PROFILE_REF,
  BROWSER_PROFILE_COLORS,
  BROWSER_PROFILE_ID_MINTED_CHARS,
  BROWSER_PROFILE_ID_PATTERN,
  BROWSER_PROFILE_LABEL_MAX,
  BROWSER_PROFILE_NAME_MAX,
  BROWSER_PROFILES_FILE_MAX_BYTES,
  BROWSER_PROFILES_MAX,
  BROWSER_PROFILES_NAMED_MAX,
  BROWSER_PROFILES_REMOVED_MAX,
  BrowserProfileColorSchema,
  BrowserProfileIdSchema,
  BrowserProfileLabelSchema,
  BrowserProfileRecord,
  BrowserProfiles,
  emptyBrowserProfiles,
  isBrowserProfileRef,
  LiveSurfaceRuntimeSummaryV1,
} from "../src/live-surfaces";
import { IPC_CHANNELS, LAYOUT } from "../src/registries";
import {
  BrowserDataClearAnswer,
  BrowserDataClearRequest,
  BrowserDataClearResult,
  BrowserProfileCreateParams,
  BrowserProfileDeleteParams,
  BrowserProfileRecolorParams,
  BrowserProfileRenameParams,
  BrowserProfileResult,
  BrowserProfilesDoneResult,
  BrowserProfilesLastUsedParams,
  BrowserProfilesListResult,
  BrowserProfilesRefused,
} from "../src/shell";

// BP-S1b (2026-11-27) — a person's named browser profiles, as main keeps them on this Mac: the record, the list with its
// removals and the one used last, and the door's shapes (list, create, rename, recolour, remove, the one used last,
// Clear by one or all, the changed event). Fixtures are read beside each shape: main's store and the preload read them too.

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));

const id = (seed: string) => `p-${seed.repeat(24).slice(0, 24)}`;
const WORK = id("w0");
const HOME = id("h1");
const GONE = id("g2");
const record = (profileId: string, label = "Work", color = BROWSER_PROFILE_COLORS[0]) => ({
  id: profileId,
  label,
  color,
  createdAt: "2026-11-27T06:20:11.482Z",
});

describe("BP-S1b — a named profile's id is a `p-` id, never the desk's", () => {
  it("takes every `p-` id of the rule, minted ones' length among them, and each is a browser profile's ref", () => {
    for (const good of [id("a1").slice(0, 18), id("z9"), `p-${"a".repeat(32)}`, WORK]) {
      expect(BrowserProfileIdSchema.safeParse(good).success, good).toBe(true);
      expect(isBrowserProfileRef(good), good).toBe(true);
    }
    expect(BROWSER_PROFILE_ID_MINTED_CHARS).toBe(24);
    expect(
      BROWSER_PROFILE_ID_PATTERN.test(`p-${"k".repeat(BROWSER_PROFILE_ID_MINTED_CHARS)}`),
    ).toBe(true);
  });

  it("refuses the desk's ref and every shape the ref rule refuses", () => {
    for (const bad of [
      BROWSER_DESK_PROFILE_REF,
      "",
      "p-",
      `p-${"a".repeat(15)}`,
      `p-${"a".repeat(33)}`,
      `p-${"A".repeat(16)}`,
      `run:${WORK}`,
      "Work",
    ])
      expect(BrowserProfileIdSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});

describe("BP-S1b — a profile's label is the person's words, trimmed, 1 to 64 characters, with no control character", () => {
  it("trims, and keeps what is left as written", () => {
    expect(BrowserProfileLabelSchema.parse("  Work  ")).toBe("Work");
    expect(BrowserProfileLabelSchema.parse("Côté client 🧪")).toBe("Côté client 🧪");
    expect(BrowserProfileLabelSchema.parse("x".repeat(BROWSER_PROFILE_LABEL_MAX))).toHaveLength(64);
    expect(BrowserProfileLabelSchema.parse(` ${"x".repeat(64)} `)).toHaveLength(64);
  });

  it("refuses nothing once trimmed, one character past the bound, and a control character inside", () => {
    for (const bad of [
      "",
      "   ",
      "\t\n",
      "x".repeat(BROWSER_PROFILE_LABEL_MAX + 1),
      "Wo\u0000rk",
      "Wo\u0007rk",
      "Wo\nrk",
      "Wo\u001brk",
      "Wo\u007frk",
    ])
      expect(BrowserProfileLabelSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});

describe("BP-S1b — a profile's light is one of DESIGN.md §2.11's four, by id, in their dealing order", () => {
  it("names the four ids and nothing else: never a hex, never a token, never Default's", () => {
    expect([...BROWSER_PROFILE_COLORS]).toEqual(["violet", "aqua", "rose", "lime"]);
    for (const color of BROWSER_PROFILE_COLORS)
      expect(BrowserProfileColorSchema.parse(color)).toBe(color);
    for (const bad of ["", "Violet", "#cec0ff", "--vf-profile-violet", "orchid", "blue", "none"])
      expect(BrowserProfileColorSchema.safeParse(bad).success, bad).toBe(false);
  });
});

describe("BP-S1b — a profile's record", () => {
  it("is its id, its label, its light and when main made it; a field it does not know rides through", () => {
    const parsed = BrowserProfileRecord.parse({ ...record(WORK, " Work "), later: 1 });
    expect(parsed).toEqual({ ...record(WORK), later: 1 });
  });

  it("refuses the desk's id, a missing or non-ISO createdAt, and a light outside the set", () => {
    for (const bad of [
      record(BROWSER_DESK_PROFILE_REF),
      { ...record(WORK), createdAt: undefined },
      { ...record(WORK), createdAt: "yesterday" },
      { ...record(WORK), createdAt: 1764224411482 },
      { ...record(WORK), color: "#cec0ff" },
      { ...record(WORK), label: "" },
    ])
      expect(BrowserProfileRecord.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});

// BP mend 3 (2026-11-28) — read tolerantly, written strictly: a record keeps a light a later build deals (this build draws it
// as none) and its record stands, while a change this build asks names one of its own four; a name the person gives is
// at most 40 (a record's label still reads to 64); and the new named states and refusals cross as their fixtures.
describe("BP mend 3 — tolerant records, strict changes", () => {
  it("a record keeps a light it does not know (a later build's), and stands; a create or a recolour names one of the four", () => {
    expect(BrowserProfileRecord.parse({ ...record(WORK), color: "orchid" }).color).toBe("orchid");
    expect(BrowserProfileCreateParams.safeParse({ label: "Work", color: "orchid" }).success).toBe(
      false,
    );
    expect(BrowserProfileRecolorParams.safeParse({ id: WORK, color: "orchid" }).success).toBe(
      false,
    );
    for (const bad of ["", "Orchid", "#cec0ff", "x".repeat(33), "or chid"])
      expect(BrowserProfileRecord.safeParse({ ...record(WORK), color: bad }).success, bad).toBe(
        false,
      );
  });

  it("a name the person gives is at most 40 once trimmed; a record's label still reads to 64", () => {
    expect(BROWSER_PROFILE_NAME_MAX).toBe(40);
    const name = "x".repeat(BROWSER_PROFILE_NAME_MAX);
    expect(BrowserProfileCreateParams.parse({ label: ` ${name} `, color: "violet" }).label).toBe(
      name,
    );
    for (const params of [
      { label: `${name}x`, color: "violet" },
      { label: "Wo\u0007rk", color: "violet" },
    ])
      expect(BrowserProfileCreateParams.safeParse(params).success).toBe(false);
    expect(BrowserProfileRenameParams.safeParse({ id: WORK, label: `${name}x` }).success).toBe(
      false,
    );
    expect(BrowserProfileRecord.parse(record(WORK, "y".repeat(64))).label).toHaveLength(64);
  });

  it("the list's file past its bound is `oversize`; a name taken is `taken`; Clear that could not reach every profile says `unreached`", () => {
    expect(BROWSER_PROFILES_FILE_MAX_BYTES).toBe(1024 * 1024);
    expect(
      BrowserProfilesListResult.parse(fixture("browser-profiles-list-result.oversize")),
    ).toEqual({ status: "unreadable", problem: "oversize" });
    expect(BrowserProfileResult.parse(fixture("browser-profile-result.taken"))).toEqual({
      status: "refused",
      reason: "taken",
    });
    expect(BrowserDataClearAnswer.parse(fixture("browser-data-clear-answer.unreached"))).toEqual({
      profiles: 1,
      pages: 2,
      unreached: true,
    });
  });
});

describe("BP-S1b — the list: the named profiles, the removed ids and the one used last", () => {
  it("is empty with no file: no named profile, nothing removed, the desk's used last (its fixture is that)", () => {
    expect(emptyBrowserProfiles()).toEqual({ profiles: [], removed: [], lastUsed: "desk" });
    expect(BrowserProfiles.parse(fixture("browser-profiles.empty"))).toEqual(
      emptyBrowserProfiles(),
    );
    // a fresh object each time: no caller can change another's
    expect(emptyBrowserProfiles()).not.toBe(emptyBrowserProfiles());
  });

  it("parses the fixture main keeps and every window is told", () => {
    const list = BrowserProfiles.parse(fixture("browser-profiles.valid"));
    expect(list.profiles.map((profile) => profile.label)).toEqual(["Work", "Personal"]);
    expect(list.removed).toHaveLength(1);
    expect(list.lastUsed).toBe(list.profiles[0]?.id);
  });

  it("holds at most 63 named profiles, so with Default a person has at most 64, the most a Clear may say it cleared", () => {
    expect(BROWSER_PROFILES_NAMED_MAX).toBe(BROWSER_PROFILES_MAX - 1);
    const named = (count: number) =>
      Array.from({ length: count }, (_, index) => record(`p-${String(index).padStart(24, "0")}`));
    const of = (count: number) => ({ profiles: named(count), removed: [], lastUsed: "desk" });
    expect(BrowserProfiles.safeParse(of(BROWSER_PROFILES_NAMED_MAX)).success).toBe(true);
    expect(BrowserProfiles.safeParse(of(BROWSER_PROFILES_NAMED_MAX + 1)).success).toBe(false);
    // Clear all is the desk's and every listed one: within its answer's bound
    expect(
      BrowserDataClearResult.safeParse({ profiles: 1 + BROWSER_PROFILES_NAMED_MAX, pages: 0 })
        .success,
    ).toBe(true);
  });

  it("keeps at most 4096 removed ids", () => {
    const removed = (count: number) =>
      Array.from({ length: count }, (_, index) => `p-${String(index).padStart(24, "0")}`);
    const of = (count: number) => ({ profiles: [], removed: removed(count), lastUsed: "desk" });
    expect(BrowserProfiles.safeParse(of(BROWSER_PROFILES_REMOVED_MAX)).success).toBe(true);
    expect(BrowserProfiles.safeParse(of(BROWSER_PROFILES_REMOVED_MAX + 1)).success).toBe(false);
  });

  it("is no list if it lists an id twice, keeps a removed id twice or listed, or was last in a profile not listed", () => {
    for (const bad of [
      { profiles: [record(WORK), record(WORK, "Again")], removed: [], lastUsed: "desk" },
      { profiles: [record(WORK)], removed: [WORK], lastUsed: "desk" },
      { profiles: [], removed: [GONE, GONE], lastUsed: "desk" },
      { profiles: [record(WORK)], removed: [GONE], lastUsed: GONE },
      { profiles: [record(WORK)], removed: [], lastUsed: HOME },
      { profiles: [record(WORK)], removed: [], lastUsed: "Work" },
      { profiles: [], removed: ["desk"], lastUsed: "desk" },
      { profiles: [record(WORK)], lastUsed: "desk" },
      { profiles: [record(WORK)], removed: [] },
    ])
      expect(BrowserProfiles.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(
      BrowserProfiles.safeParse({ profiles: [record(WORK)], removed: [GONE], lastUsed: WORK })
        .success,
    ).toBe(true);
  });

  it("is kept beside the profiles' folders, never among them, under the user", () => {
    expect(LAYOUT.BROWSER_PROFILES_FILE).toEqual(["browser", "profiles.json"]);
    expect(LAYOUT.BROWSER_PROFILES_FILE.slice(0, -1)).toEqual(
      LAYOUT.BROWSER_PROFILES_DIR.slice(0, -1),
    );
    expect(
      LAYOUT.BROWSER_PROFILES_FILE.join("/").startsWith(
        `${LAYOUT.BROWSER_PROFILES_DIR.join("/")}/`,
      ),
    ).toBe(false);
  });
});

describe("BP-S1b — the door's shapes", () => {
  it("lists the list, or names the file's failed state: never an empty list for a file it can't read", () => {
    const listed = BrowserProfilesListResult.parse(fixture("browser-profiles-list-result.listed"));
    expect(listed.status === "listed" && listed.list.profiles).toHaveLength(2);
    expect(
      BrowserProfilesListResult.parse(fixture("browser-profiles-list-result.unreadable")),
    ).toEqual({ status: "unreadable", problem: "corrupt" });
    expect(
      BrowserProfilesListResult.parse({ status: "unreadable", problem: "unreadable" }),
    ).toEqual({ status: "unreadable", problem: "unreadable" });
    for (const bad of [
      { status: "unreadable" },
      { status: "unreadable", problem: "missing" },
      { status: "listed" },
      { status: "listed", list: { profiles: [] } },
      { profiles: [], removed: [], lastUsed: "desk" },
    ])
      expect(BrowserProfilesListResult.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it("asks a create by its label and light alone: main mints the id and when", () => {
    expect(
      BrowserProfileCreateParams.parse(fixture("browser-profile-create-params.valid")),
    ).toEqual({ label: "Work", color: "violet" });
    expect(BrowserProfileCreateParams.parse({ label: " Work ", color: "lime" })).toEqual({
      label: "Work",
      color: "lime",
    });
    for (const bad of [
      { label: "Work", color: "lime", id: WORK },
      { label: "Work", color: "lime", createdAt: "2026-11-27T06:20:11.482Z" },
      { label: "Work" },
      { color: "lime" },
      { label: " ", color: "lime" },
      { label: "Work", color: "orchid" },
    ])
      expect(BrowserProfileCreateParams.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  // BP-S7 (2026-11-27): the delete door (Delete…) took BP-S3's remove door's place: one request takes the profile off
  // the list, clears it at once and ends its open pages, so no door leaves a page open in a profile no longer listed.
  it("renames, recolours and deletes a named profile by its id, never the desk's", () => {
    expect(
      BrowserProfileRenameParams.parse(fixture("browser-profile-rename-params.valid")),
    ).toEqual({ id: "p-k7m2q9x4w8r1t5y3u6i0o2a4", label: "Studio" });
    expect(
      BrowserProfileRecolorParams.parse(fixture("browser-profile-recolor-params.valid")),
    ).toEqual({ id: "p-k7m2q9x4w8r1t5y3u6i0o2a4", color: "rose" });
    expect(
      BrowserProfileDeleteParams.parse(fixture("browser-profile-delete-params.valid")),
    ).toEqual({ id: "p-3fh8d2ls9vb4nq7ce1zj6wkp" });
    expect(BrowserProfileRenameParams.safeParse({ id: "desk", label: "Mine" }).success).toBe(false);
    expect(BrowserProfileRecolorParams.safeParse({ id: "desk", color: "rose" }).success).toBe(
      false,
    );
    expect(BrowserProfileDeleteParams.safeParse({ id: "desk" }).success).toBe(false);
    expect(BrowserProfileRenameParams.safeParse({ id: WORK, label: "" }).success).toBe(false);
    expect(BrowserProfileDeleteParams.safeParse({ id: WORK, also: HOME }).success).toBe(false);
    expect(IPC_CHANNELS.browserProfileDelete).toBe("vibefield:browser:profile-delete");
    expect(Object.keys(IPC_CHANNELS)).not.toContain("browserProfileRemove");
  });

  it("sets the one used last to the desk's or a named id", () => {
    expect(
      BrowserProfilesLastUsedParams.parse(fixture("browser-profiles-last-used-params.valid")),
    ).toEqual({ ref: "p-k7m2q9x4w8r1t5y3u6i0o2a4" });
    expect(BrowserProfilesLastUsedParams.parse({ ref: "desk" })).toEqual({ ref: "desk" });
    for (const bad of [{ ref: "Desk" }, { ref: "run:r1" }, {}, { ref: WORK, id: WORK }])
      expect(BrowserProfilesLastUsedParams.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it("answers a profile as it stands, or a refusal by one of four names", () => {
    const done = BrowserProfileResult.parse(fixture("browser-profile-result.done"));
    expect(done.status === "done" && done.profile.label).toBe("Work");
    expect(BrowserProfileResult.parse(fixture("browser-profile-result.full"))).toEqual({
      status: "refused",
      reason: "full",
    });
    expect(BrowserProfilesDoneResult.parse(fixture("browser-profiles-done-result.done"))).toEqual({
      status: "done",
    });
    expect(
      BrowserProfilesDoneResult.parse(fixture("browser-profiles-done-result.not-listed")),
    ).toEqual({ status: "refused", reason: "not-listed" });
    for (const reason of ["unreadable", "unwritable", "full", "not-listed"])
      expect(BrowserProfilesRefused.safeParse({ status: "refused", reason }).success).toBe(true);
    for (const bad of [
      { status: "refused", reason: "busy" },
      { status: "refused" },
      { status: "done" },
      { status: "done", profile: record(BROWSER_DESK_PROFILE_REF) },
    ])
      expect(BrowserProfileResult.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it("asks Clear for one profile or all of them, never both or neither", () => {
    expect(BrowserDataClearRequest.parse(fixture("browser-data-clear-request.all"))).toEqual({
      all: true,
    });
    expect(BrowserDataClearRequest.parse(fixture("browser-data-clear-request.profile"))).toEqual({
      profile: "p-3fh8d2ls9vb4nq7ce1zj6wkp",
    });
    expect(BrowserDataClearRequest.parse({ profile: "desk" })).toEqual({ profile: "desk" });
    for (const bad of [
      {},
      { all: false },
      { profile: "desk", all: true },
      { profile: "Work" },
      { profile: `run:${WORK}` },
      { profiles: [WORK] },
    ])
      expect(BrowserDataClearRequest.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it("answers Clear with BP-D4's counts, or a refusal before anything was cleared", () => {
    expect(BrowserDataClearAnswer.parse(fixture("browser-data-clear-answer.cleared"))).toEqual({
      profiles: 3,
      pages: 2,
    });
    expect(BrowserDataClearAnswer.parse(fixture("browser-data-clear-answer.unreadable"))).toEqual({
      status: "refused",
      reason: "unreadable",
    });
    for (const bad of [{}, { profiles: 1 }, { profiles: 65, pages: 0 }, { status: "refused" }])
      expect(BrowserDataClearAnswer.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it("carries the whole list on the changed event: its payload is the list's own shape", () => {
    expect(IPC_CHANNELS.browserProfilesChanged).toBe("vibefield:browser:profiles-changed");
    expect(BrowserProfiles.safeParse(fixture("browser-profiles.valid")).success).toBe(true);
  });
});

// BP-S7 (2026-11-27) — a page main ENDED because its browser profile was deleted says why on its closing summary: the
// error `profile-removed`, permanent (DESIGN.md §8 "A pane's browser profile", "When its profile is gone"). Main's runtime
// writes it and the window's face reads it; the fixture is read on both sides.
describe("BP-S7 — a page ended for its deleted profile says so on its closing summary", () => {
  it("reads the closing summary's error as `profile-removed`, with nothing to bring it back", () => {
    const said = LiveSurfaceRuntimeSummaryV1.parse(fixture("live-surface-summary.profile-removed"));
    expect(said.state).toBe("closed");
    expect(said.error).toEqual({
      code: "profile-removed",
      message: "the page's browser profile was deleted",
      recovery: "permanent",
    });
    expect(said.browser).toBeUndefined();
  });
});
