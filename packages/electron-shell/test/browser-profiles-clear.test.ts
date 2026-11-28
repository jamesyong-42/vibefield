import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  BROWSER_DESK_PROFILE_REF,
  BROWSER_PROFILE_COLORS,
  LAYOUT,
  type LiveSurfaceBrowserSourceV1,
} from "@vibefield/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createProductionLiveSurfaceSupport } from "../src/main/live-surfaces/authority-production";
import { BrowserProfilesStore } from "../src/main/live-surfaces/browser-profiles";
import { browserSurfaceProfileName } from "../src/main/live-surfaces/browser-security";
import { tempDir } from "./temp-dir";

// BP-S3 (2026-11-27) — Clear as main's production support does it, on the person's own list: one profile (the desk's
// or a listed one) alone, or all (the desk's, every listed one, and every open page's persistent profile), and a refusal
// by name before anything is cleared. Electron is a stub; the browser native records the profiles it is asked to clear,
// and a browser page here is a record of its source, its folder and its reloads.

const fakes = vi.hoisted(() => ({
  /** each profile folder the native was asked to clear, in order */
  cleared: [] as string[],
  /** each browser page made: its source, its folder (persistent only), its reloads */
  pages: [] as { source: unknown; folder: string | undefined; reloads: number }[],
}));

vi.mock("electron", () => ({ BrowserWindow: class {}, session: {} }));

vi.mock("../src/main/live-surfaces/browser-electron-native", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/main/live-surfaces/browser-electron-native")>();
  class ElectronBrowserSurfaceNative {
    async clearProfile(path: string): Promise<void> {
      fakes.cleared.push(path);
    }
  }
  return { ...actual, ElectronBrowserSurfaceNative };
});

vi.mock("../src/main/live-surfaces/browser-producer", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/main/live-surfaces/browser-producer")>();
  const { join: joinPath } = await import("node:path");
  const { browserSurfaceProfileName: nameOf } = await import(
    "../src/main/live-surfaces/browser-security"
  );
  class BrowserLiveSurfaceRuntime {
    readonly surfaceId: string;
    readonly source: LiveSurfaceBrowserSourceV1;
    readonly #page: { source: unknown; folder: string | undefined; reloads: number };
    constructor(options: {
      surfaceId: string;
      source: LiveSurfaceBrowserSourceV1;
      profilesRoot?: string;
      profilesPackaged?: boolean;
    }) {
      this.surfaceId = options.surfaceId;
      this.source = options.source;
      const persistent = options.source.profile.mode === "persistent";
      this.#page = {
        source: options.source,
        folder:
          persistent && options.profilesRoot !== undefined
            ? joinPath(
                options.profilesRoot,
                nameOf(options.source, options.profilesPackaged === true),
              )
            : undefined,
        reloads: 0,
      };
      fakes.pages.push(this.#page);
    }
    persistentProfilePath(): string | undefined {
      return this.#page.folder;
    }
    isClosed(): boolean {
      return false;
    }
    async navigate(command: { action: string }): Promise<void> {
      if (command.action === "reload") this.#page.reloads += 1;
    }
  }
  return { ...actual, BrowserLiveSurfaceRuntime };
});

beforeEach(() => {
  fakes.cleared.length = 0;
  fakes.pages.length = 0;
});

/** a user root with its profiles' folder and its list's file, as main joins them */
function user() {
  const userRoot = join(tempDir("vf-bp-s3-clear-"), "users", "1");
  const profilesRoot = join(userRoot, ...LAYOUT.BROWSER_PROFILES_DIR);
  const file = join(userRoot, ...LAYOUT.BROWSER_PROFILES_FILE);
  /** a profile's folder as this (unpackaged) shell names it, made on disk as a page of it would have */
  const folderOf = (ref: string, made = true): string => {
    const folder = join(
      profilesRoot,
      browserSurfaceProfileName({ profile: { mode: "persistent", ref } }, false),
    );
    if (made) mkdirSync(folder, { recursive: true });
    return folder;
  };
  return { userRoot, profilesRoot, file, folderOf };
}

const source = (ref: string): LiveSurfaceBrowserSourceV1 =>
  ({
    kind: "browser",
    initialUrl: "https://example.test/",
    profile: { mode: "persistent", ref },
    logicalViewport: { width: 320, height: 180 },
  }) as LiveSurfaceBrowserSourceV1;

async function listed(store: BrowserProfilesStore, label: string): Promise<string> {
  const made = await store.create({ label, color: BROWSER_PROFILE_COLORS[0] });
  if (made.status !== "done") throw new Error(made.reason);
  return made.profile.id;
}

describe("BP-S3 — Clear all, on the person's list", () => {
  it("reaches a listed profile no page has open, by this shell's name, beside the desk's", async () => {
    const { profilesRoot, file, folderOf } = user();
    const store = new BrowserProfilesStore({ file });
    const work = await listed(store, "Work");
    const support = createProductionLiveSurfaceSupport({
      capture: null,
      browserProfilesRoot: profilesRoot,
      browserProfiles: store,
    });
    const desk = folderOf(BROWSER_DESK_PROFILE_REF);
    const workFolder = folderOf(work);
    expect(await support.clearBrowsingData({ all: true })).toEqual({ profiles: 2, pages: 0 });
    expect(fakes.cleared).toEqual([desk, workFolder]);
  });

  // (BP mend, 2026-11-27: until then a Clear with no request, BP-D4's ask, was this; that door retired, so all is named)
  it("is the desk's, every listed one and every open page's", async () => {
    const { profilesRoot, file, folderOf } = user();
    const store = new BrowserProfilesStore({ file });
    const work = await listed(store, "Work");
    const home = await listed(store, "Home");
    const support = createProductionLiveSurfaceSupport({
      capture: null,
      browserProfilesRoot: profilesRoot,
      browserProfiles: store,
    });
    support.factories.browser("surface_home_000000001", source(home));
    support.factories.browser("surface_desk_000000002", source(BROWSER_DESK_PROFILE_REF));
    const folders = [folderOf(BROWSER_DESK_PROFILE_REF), folderOf(work), folderOf(home)];
    expect(await support.clearBrowsingData({ all: true })).toEqual({ profiles: 3, pages: 2 });
    expect(fakes.cleared).toEqual(folders);
    expect(fakes.pages.map((page) => page.reloads)).toEqual([1, 1]);
  });

  it("with no list given, is the desk's and the open pages' alone, as BP-D4's Clear was", async () => {
    const { profilesRoot, folderOf } = user();
    const support = createProductionLiveSurfaceSupport({
      capture: null,
      browserProfilesRoot: profilesRoot,
    });
    support.factories.browser("surface_desk_000000001", source(BROWSER_DESK_PROFILE_REF));
    const desk = folderOf(BROWSER_DESK_PROFILE_REF);
    expect(await support.clearBrowsingData({ all: true })).toEqual({ profiles: 1, pages: 1 });
    expect(fakes.cleared).toEqual([desk]);
    expect(await support.clearBrowsingData({ profile: `p-${"w0".repeat(12)}` })).toEqual({
      status: "refused",
      reason: "not-listed",
    });
  });
});

describe("BP-S3 — Clear of one profile", () => {
  it("clears that listed profile's folder alone and reloads its pages alone; the others' folders are untouched", async () => {
    const { profilesRoot, file, folderOf } = user();
    const store = new BrowserProfilesStore({ file });
    const work = await listed(store, "Work");
    const home = await listed(store, "Home");
    const support = createProductionLiveSurfaceSupport({
      capture: null,
      browserProfilesRoot: profilesRoot,
      browserProfiles: store,
    });
    support.factories.browser("surface_work_000000001", source(work));
    support.factories.browser("surface_home_000000002", source(home));
    support.factories.browser("surface_desk_000000003", source(BROWSER_DESK_PROFILE_REF));
    folderOf(BROWSER_DESK_PROFILE_REF);
    folderOf(home);
    const workFolder = folderOf(work);
    expect(await support.clearBrowsingData({ profile: work })).toEqual({ profiles: 1, pages: 1 });
    expect(fakes.cleared).toEqual([workFolder]);
    expect(fakes.pages.map((page) => page.reloads)).toEqual([1, 0, 0]);
    // the desk's, alone, the same way
    fakes.cleared.length = 0;
    expect(await support.clearBrowsingData({ profile: BROWSER_DESK_PROFILE_REF })).toEqual({
      profiles: 1,
      pages: 1,
    });
    expect(fakes.cleared).toEqual([folderOf(BROWSER_DESK_PROFILE_REF)]);
  });

  it("refuses a profile not listed, never one or removed, as `not-listed`, and clears nothing", async () => {
    const { profilesRoot, file, folderOf } = user();
    const store = new BrowserProfilesStore({ file });
    const work = await listed(store, "Work");
    await store.remove({ id: work });
    const support = createProductionLiveSurfaceSupport({
      capture: null,
      browserProfilesRoot: profilesRoot,
      browserProfiles: store,
    });
    folderOf(work);
    for (const profile of [work, `p-${"n4".repeat(12)}`])
      expect(await support.clearBrowsingData({ profile })).toEqual({
        status: "refused",
        reason: "not-listed",
      });
    expect(fakes.cleared).toEqual([]);
  });
});

describe("BP-S3 — Clear while the list can't be read", () => {
  // BP mend 3 (2026-11-28): Clear all is never taken away — it was refused `unreadable` while the list could not be read
  it("Clear all still clears the desk's and every open page's, and says the rest was not reached; a named profile is refused `unreadable`", async () => {
    const { profilesRoot, file, folderOf } = user();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "{ not json");
    const store = new BrowserProfilesStore({ file });
    const support = createProductionLiveSurfaceSupport({
      capture: null,
      browserProfilesRoot: profilesRoot,
      browserProfiles: store,
    });
    const desk = folderOf(BROWSER_DESK_PROFILE_REF);
    const unreadable = { status: "refused", reason: "unreadable" };
    expect(await support.clearBrowsingData({ profile: `p-${"w0".repeat(12)}` })).toEqual(
      unreadable,
    );
    expect(fakes.cleared).toEqual([]);
    expect(await support.clearBrowsingData({ all: true })).toEqual({
      profiles: 1,
      pages: 0,
      unreached: true,
    });
    expect(fakes.cleared).toEqual([desk]);
    expect(await support.clearBrowsingData({ profile: BROWSER_DESK_PROFILE_REF })).toEqual({
      profiles: 1,
      pages: 0,
    });
    expect(fakes.cleared).toEqual([desk, desk]);
  });
});

// BP-S3 — main's wiring, held in its source: ONE list per attached user, beside the profiles' folders, handed to Clear
// (the support) and to the mint (the authority), the door registered on it at call time, and a change told only to the
// windows of the user whose list it is. Without the hand-over the mint refuses every named profile, and Clear all
// misses every listed one no page has open.
describe("BP-S3 — main hands the person's list to Clear, the mint and the door — held in main's source (main/index.ts)", () => {
  const index = readFileSync(new URL("../src/main/index.ts", import.meta.url), "utf8");

  it("makes one list per attached user, beside the profiles' folders, and hands it to the support and the authority", () => {
    expect(index).toContain("file: join(userRoot, ...LAYOUT.BROWSER_PROFILES_FILE),");
    expect(index.match(/new BrowserProfilesStore\(/gu)).toHaveLength(1);
    expect(index.match(/browserProfiles: profileList,/gu)).toHaveLength(2);
  });

  it("registers the door on the attached user's list, read at call time, and Clear by its request", () => {
    // (BP-S7, 2026-11-27: read beside the same user's support and custody, which its Delete… asks too)
    expect(index).toContain("const list = support?.browserProfiles ?? null;");
    expect(index).toContain("liveSurfaceSupport?.clearBrowsingData(request)");
  });

  it("tells a change to the product windows, and only while the list is the attached user's", () => {
    expect(index).toContain("if (liveSurfaceSupport?.browserProfiles !== profileList) return;");
    expect(index).toContain("for (const contents of registry.productContents()) {");
    expect(index).toContain("contents.send(IPC_CHANNELS.browserProfilesChanged, list)");
  });
});

// BP-S7 (2026-11-27) — main's wiring of the delete, held in its source: the sweep runs in the attachment as the user's
// list is made and BEFORE that user's support and custody exist (so before any mint, and before any session of this
// process opened a folder), once per user root in a process; and Delete… is the delete door on the attached user's list,
// support and custody, read at call time.
describe("BP-S7 — main sweeps at the start, before any mint, and wires Delete… to its own door (main/index.ts)", () => {
  const index = readFileSync(new URL("../src/main/index.ts", import.meta.url), "utf8");
  const at = (text: string): number => {
    const found = index.indexOf(text);
    if (found < 0) throw new Error(`main/index.ts has no ${text}`);
    return found;
  };

  it("sweeps once, on the attached user's list as it is read at the start, before the support and custody are made", () => {
    expect(index.match(/sweepRemovedBrowserProfiles\(/gu)).toHaveLength(1);
    const sweep = at("sweepRemovedBrowserProfiles(");
    expect(sweep).toBeGreaterThan(at("new BrowserProfilesStore("));
    expect(sweep).toBeLessThan(at("liveSurfaceSupport = createProductionLiveSurfaceSupport("));
    expect(sweep).toBeLessThan(at("liveSurfaceAuthority = new LiveSurfaceAuthority("));
    expect(index).toContain("list: profileList.read(),");
    expect(index).toContain("packaged: app.isPackaged,");
  });

  it("sweeps a user root once in a process: a profile deleted while VibeField runs keeps its session until it quits", () => {
    expect(index).toContain("const sweptBrowserProfileRoots = new Set<string>();");
    expect(at("if (!sweptBrowserProfileRoots.has(userRoot)) {")).toBeLessThan(
      at("sweepRemovedBrowserProfiles("),
    );
    expect(index).toContain("sweptBrowserProfileRoots.add(userRoot);");
  });

  // BP mend 3 (2026-11-28): with the sweep, the list's leftover temporaries go, and the ids it found no folder of leave
  // `removed` (deletions never run out)
  it("at the same start, removes the list's leftover temporaries and forgets the ids the sweep found no folder of", () => {
    expect(index).toContain("profileList.sweepLeftovers(userRoot);");
    expect(at("profileList.sweepLeftovers(userRoot);")).toBeLessThan(
      at("sweepRemovedBrowserProfiles("),
    );
    expect(at("profileList.sweepLeftovers(userRoot);")).toBeGreaterThan(
      at("if (!sweptBrowserProfileRoots.has(userRoot)) {"),
    );
    expect(index).toContain("void profileList.forget(swept.forgettable);");
    expect(at("void profileList.forget(swept.forgettable);")).toBeLessThan(
      at("liveSurfaceSupport = createProductionLiveSurfaceSupport("),
    );
  });

  it("registers Delete… as the delete door on the attached user's list, support and custody", () => {
    expect(index).toContain("return browserProfilesDoors(");
    expect(index).toContain("clear: (id) => support.clearRemovedProfile(id),");
    expect(index).toContain("end: (id) => custody.endBrowserProfile(id),");
  });
});
