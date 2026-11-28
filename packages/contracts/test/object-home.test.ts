import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DeskInverse } from "../src/desk-kinds";
import { METHODS } from "../src/methods";
import {
  OBJECT_HOME_LIMITS,
  ObjectHome,
  ObjectHomeEntry,
  ObjectHomeKept,
  ObjectRecord,
  ObjectsHomeGetResult,
  ObjectsHomeSetParams,
  ObjectsHomeSnapshot,
} from "../src/objects";
import { PLUGIN_LIMITS } from "../src/plugins";
import { TAILNET_SCOPES } from "../src/registries";
import { SUBSCRIPTION_ADMISSION } from "../src/subscription-admission";

// WO-2, WO-3 (2026-11-27) — where a where-made object lives (its home, a cell on the board), and the props that stay on
// that desktop (fieldd's record of the object, behind the three `objects.home.*` doors).

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));

describe("an object's home (WO-2)", () => {
  it("names the desktop by its stable id, when, and how it was written", () => {
    const home = ObjectHome.parse({
      device: "local-0f3c9a52-8d1e-4b7a-9c3e-2f1a6b5d4e70",
      at: "2026-11-27T06:30:00.000Z",
      how: "made",
    });
    expect(home.how).toBe("made");
    expect(ObjectHome.safeParse({ ...home, how: "claimed" }).success).toBe(true);
  });

  it("refuses a home with no desktop or an unknown how, and keeps a field it does not know", () => {
    const at = "2026-11-27T06:30:00.000Z";
    expect(ObjectHome.safeParse({ device: "", at, how: "made" }).success).toBe(false);
    expect(ObjectHome.safeParse({ device: "local-a", at, how: "taken" }).success).toBe(false);
    expect(ObjectHome.parse({ device: "local-a", at, how: "made", later: 1 })).toMatchObject({
      later: 1,
    });
  });
});

describe("the per-Mac store's doors (WO-3)", () => {
  const HOME_ROWS = ["objects.home.get", "objects.home.set", "objects.home.subscribe"];

  it("is three rows, each the window's own (`objects.window`) and local, never on the tailnet", () => {
    for (const method of HOME_ROWS) {
      const row = METHODS.find((m) => m.method === method);
      expect(row, method).toBeDefined();
      expect(row?.scope, method).toBe("objects.window");
      expect(row?.locality, method).toBe("local");
    }
    expect(TAILNET_SCOPES).not.toContain("objects.window");
  });

  it("admits one board's subscription per key, as the intents' row does", () => {
    expect(SUBSCRIPTION_ADMISSION["objects.home.subscribe"]).toMatchObject({
      class: "things",
      identity: { docId: {} },
    });
  });

  it("reads the snapshot fixture: the desktop this fieldd is, and each object's kept props by version", () => {
    const snapshot = ObjectsHomeSnapshot.parse(fixture("objects-home.snapshot.json"));
    expect(snapshot.device).toMatch(/^local-/);
    const [pane, phone] = snapshot.entries;
    expect(pane).toMatchObject({ key: "peer-a-7", version: 3, moved: true });
    expect(pane?.props).toMatchObject({ url: "https://mail.example.com/inbox", muted: false });
    // a json prop is kept as its value, never the board's string
    expect(phone?.props["binding"]).toEqual({
      deviceType: "com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro",
      runtime: "com.apple.CoreSimulator.SimRuntime.iOS-26-1",
    });
  });

  it("takes a patch (null takes a prop out), the move's mark, or a drop, and nothing mixed with a drop", () => {
    const sets = fixture("objects-home-set.valid.json") as unknown[];
    for (const set of sets)
      expect(ObjectsHomeSetParams.safeParse(set).success, JSON.stringify(set)).toBe(true);
    const at = { docId: "doc-1", key: "k1" };
    expect(ObjectsHomeSetParams.safeParse({ ...at, patch: { url: null } }).success).toBe(true);
    expect(ObjectsHomeSetParams.safeParse({ ...at, drop: true, patch: { url: "x" } }).success).toBe(
      false,
    );
    expect(ObjectsHomeSetParams.safeParse({ ...at, drop: true, moved: true }).success).toBe(false);
    expect(ObjectsHomeSetParams.safeParse(at).success).toBe(false);
  });

  it("bounds what one object keeps: its kind's props at most, and the entry's bytes", () => {
    expect(OBJECT_HOME_LIMITS.PROPS).toBe(PLUGIN_LIMITS.PROPS_MAX);
    const at = { docId: "doc-1", key: "k1" };
    const many = Object.fromEntries(
      Array.from({ length: OBJECT_HOME_LIMITS.PROPS + 1 }, (_, i) => [`p${i}`, i]),
    );
    expect(ObjectsHomeSetParams.safeParse({ ...at, patch: many }).success).toBe(false);
    const big = { url: "x".repeat(OBJECT_HOME_LIMITS.ENTRY_BYTES) };
    expect(ObjectsHomeSetParams.safeParse({ ...at, patch: big }).success).toBe(false);
  });

  it("answers a get with the desktop and an entry, or none", () => {
    expect(ObjectsHomeGetResult.safeParse({ device: "local-a", entry: null }).success).toBe(true);
    expect(
      ObjectsHomeGetResult.safeParse({
        device: "local-a",
        entry: { key: "k1", version: 1, props: { url: "https://a.example/" } },
      }).success,
    ).toBe(true);
  });

  it("keeps the store on the object's own record, which an older record (none kept) still parses as", () => {
    const base = { format: 1, ref: "vf:obj/7hk2qx4m", docId: "doc-1", key: "k1" };
    expect(ObjectRecord.safeParse(base).success).toBe(true);
    const kept = ObjectRecord.parse({
      ...base,
      home: { version: 2, props: { url: "https://a.example/" }, moved: true },
    });
    expect(kept.home).toEqual({ version: 2, props: { url: "https://a.example/" }, moved: true });
    // WO mend A, 2026-11-28 (A3): a home that does not parse reads as none, and the record keeps its name and grants
    const unreadable = ObjectRecord.safeParse({ ...base, home: { version: 0, props: {} } });
    expect(unreadable.success).toBe(true);
    expect(unreadable.success && unreadable.data.home).toBeUndefined();
    const fixed = ObjectRecord.parse(fixture("object-record.home-unreadable.json"));
    expect(fixed).toMatchObject({ ref: "vf:obj/7hk2qx4m", key: "peer-a-7" });
    expect(fixed.home).toBeUndefined();
  });

  it("marks an entry gone, and takes the mark back, changing nothing else (WO mend A, A11)", () => {
    const at = { docId: "doc-1", key: "k1" };
    expect(ObjectsHomeSetParams.safeParse({ ...at, gone: true }).success).toBe(true);
    expect(ObjectsHomeSetParams.safeParse({ ...at, gone: false }).success).toBe(true);
    expect(ObjectsHomeSetParams.safeParse({ ...at, drop: true, gone: true }).success).toBe(false);
    expect(
      ObjectRecord.parse({
        format: 1,
        ref: "vf:obj/7hk2qx4m",
        docId: "doc-1",
        key: "k1",
        home: { version: 3, props: {}, gone: true },
      }).home?.gone,
    ).toBe(true);
  });

  it("carries what a move took off the board with its mark alone, and never with a drop (WO mend A, the put-back)", () => {
    const at = { docId: "doc-1", key: "k1" };
    const took = { url: "https://a.example/" };
    expect(ObjectsHomeSetParams.safeParse({ ...at, patch: took, moved: true, took }).success).toBe(
      true,
    );
    expect(ObjectsHomeSetParams.safeParse({ ...at, patch: took, took }).success).toBe(false);
    expect(ObjectsHomeSetParams.safeParse({ ...at, drop: true, took }).success).toBe(false);
    expect(
      ObjectRecord.parse({
        format: 1,
        ref: "vf:obj/7hk2qx4m",
        docId: "doc-1",
        key: "k1",
        home: { version: 1, props: { url: "https://b.example/" }, moved: true, took },
      }).home?.took,
    ).toEqual(took);
  });

  it("holds what a move took within the entry's own bound, beside its props (WO mend A2, 2026-11-28, R14)", () => {
    const half = "x".repeat(OBJECT_HOME_LIMITS.ENTRY_BYTES / 2);
    const entry = { key: "k1", version: 1, props: { url: half }, moved: true, took: { url: half } };
    expect(ObjectHomeEntry.safeParse(entry).success).toBe(false);
    const { key: _key, ...kept } = entry;
    expect(ObjectHomeKept.safeParse(kept).success).toBe(false);
    expect(ObjectHomeEntry.safeParse({ ...entry, took: { url: "x" } }).success).toBe(true);
  });

  it("carries when an entry went, and the keys fieldd cannot read in a frame (WO mend A2, cost 4, R7)", () => {
    expect(
      ObjectHomeEntry.parse({ key: "k1", version: 2, props: {}, gone: true, goneAt: 1_700 }).goneAt,
    ).toBe(1_700);
    expect(OBJECT_HOME_LIMITS.GONE_KEEP_MS).toBe(30 * 24 * 60 * 60 * 1000);
    const frame = { docId: "doc-1", device: "local-a", entries: [], unread: ["k9"] };
    expect(ObjectsHomeSnapshot.parse(frame).unread).toEqual(["k9"]);
    // WO mend A3 (T7): the keys a frame names unread have a sanity bound of their own, far above the live entries'
    const many = (n: number) => Array.from({ length: n }, (_, i) => `k${i}`);
    expect(OBJECT_HOME_LIMITS.UNREAD).toBeGreaterThan(OBJECT_HOME_LIMITS.ENTRIES);
    expect(ObjectsHomeSnapshot.safeParse({ ...frame, unread: many(257) }).success).toBe(true);
    expect(
      ObjectsHomeSnapshot.safeParse({ ...frame, unread: many(OBJECT_HOME_LIMITS.UNREAD) }).success,
    ).toBe(true);
    expect(
      ObjectsHomeSnapshot.safeParse({ ...frame, unread: many(OBJECT_HOME_LIMITS.UNREAD + 1) })
        .success,
    ).toBe(false);
  });

  it("bounds the entries one board keeps on one desktop, and so one frame (WO mend A, A11)", () => {
    const entry = (i: number) => ({ key: `k${i}`, version: 1, props: {} });
    const frame = (n: number) => ({
      docId: "doc-1",
      device: "local-a",
      entries: Array.from({ length: n }, (_, i) => entry(i)),
    });
    expect(ObjectsHomeSnapshot.safeParse(frame(OBJECT_HOME_LIMITS.ENTRIES)).success).toBe(true);
    expect(ObjectsHomeSnapshot.safeParse(frame(OBJECT_HOME_LIMITS.ENTRIES + 1)).success).toBe(
      false,
    );
  });
});

// WO mend B (2026-11-28) — an agent's remove records the home its object carried, so its undo puts the same cell back.
describe("a remove's undo carries the object's home (WO mend B, B1)", () => {
  const REMOVE = {
    op: "remove",
    type: "vibefield.browser-pane",
    rect: { x: 0, y: 0, w: 640, h: 400 },
    props: { device: "laptop" },
  };
  const HOME = { device: "local-a", at: "2026-11-28T00:00:00.000Z", how: "made" };

  it("reads the home it carried, and one recorded before it as none", () => {
    expect(DeskInverse.parse({ ...REMOVE, home: HOME })).toMatchObject({ home: HOME });
    expect(DeskInverse.parse(REMOVE)).not.toHaveProperty("home");
  });

  it("reads a home it cannot read as none, never refusing the undo for it", () => {
    const read = DeskInverse.parse({ ...REMOVE, home: { device: "", how: "moved" } });
    expect(read).toMatchObject({ op: "remove", type: REMOVE.type });
    expect((read as { home?: unknown }).home).toBeUndefined();
  });
});
