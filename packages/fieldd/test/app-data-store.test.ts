import { afterEach, describe, expect, it } from "vitest";
import {
  type AppDataChange,
  AppDataStoreError,
  appDataDocId,
  appDataKeyHash,
} from "../src/app-data-store";
import { ACCOUNT, fakeMac, syncMacs, tempRoot } from "./app-data-fixture";

// PB-3 (PB-D4 (a)) — an app's rows live in one Loro document per app that every Mac of the person holds, found
// through the account's index, kept on disk, merged per field.

const KEY = "app_7Q2MX4KD9VN3PA8R";
const AT = "2026-12-03T23:40:11.204Z";
const ID1 = "01JDQ8W3Z5K9V2M4N6P8R0T2X4";
const ID2 = "01JDQ8W5A0B1C2D3E4F5G6H7J8";

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

function mac(name: string, maxApps?: number) {
  const root = tempRoot(`vf-pb3-${name}-`);
  const made = fakeMac(root.dir, maxApps === undefined ? {} : { maxApps });
  cleanup.push(root.done, () => made.store.dispose());
  return { ...made, dir: root.dir };
}

describe("PB-3 — the app data store", () => {
  it("names its documents by the account, the way the system documents are named", () => {
    const hash = appDataKeyHash(KEY);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(appDataDocId("index", ACCOUNT)).toMatch(uuid);
    expect(appDataDocId("app", ACCOUNT, hash)).toMatch(uuid);
    // another account never names the same document, nor does another app
    expect(appDataDocId("app", "login:bo@example.com", hash)).not.toBe(
      appDataDocId("app", ACCOUNT, hash),
    );
    expect(appDataDocId("app", ACCOUNT, appDataKeyHash("app_other"))).not.toBe(
      appDataDocId("app", ACCOUNT, hash),
    );
  });

  it("a row added on one Mac shows on the other: the index carries the app, the app's document its rows", async () => {
    const studio = mac("studio");
    const laptop = mac("laptop");
    await studio.store.mount(ACCOUNT);
    await laptop.store.mount(ACCOUNT);
    const heard: AppDataChange[] = [];
    laptop.store.on("change", (change: AppDataChange) => heard.push(change));

    const doc = await studio.store.open(KEY);
    await doc.add("trips", ID1, { city: "Osaka", nights: 3 }, "u_ada", AT);
    expect(laptop.store.find(KEY), "the laptop holds nothing before the sync").toBeUndefined();

    await syncMacs(studio, laptop);
    const there = laptop.store.find(KEY);
    expect(there?.list("trips")).toEqual([
      { id: ID1, by: "u_ada", at: AT, fields: { city: "Osaka", nights: 3 } },
    ]);
    expect(
      laptop.replicated,
      "the laptop asked for the app's document once the index named it",
    ).toContain(there?.docId);
    expect(heard).toEqual([
      { keyHash: appDataKeyHash(KEY), collection: "trips", op: "put", id: ID1, origin: "remote" },
    ]);
    expect(laptop.store.find(KEY)?.bytes()).toBe(studio.store.find(KEY)?.bytes());
  });

  it("two Macs apart keep both edits to two fields, and the later of two edits to one field", async () => {
    const studio = mac("studio");
    const laptop = mac("laptop");
    await studio.store.mount(ACCOUNT);
    await laptop.store.mount(ACCOUNT);
    await (await studio.store.open(KEY)).add(
      "trips",
      ID1,
      { city: "Osaka", nights: 3 },
      "u_ada",
      AT,
    );
    await syncMacs(studio, laptop);
    // apart: the laptop on a plane, the studio at home
    await studio.store.find(KEY)?.update("trips", ID1, { nights: 4 }, "u_ada");
    await laptop.store
      .find(KEY)
      ?.update("trips", ID1, { note: "window seat", city: "Kyoto" }, "u_ada");
    await studio.store.find(KEY)?.update("trips", ID1, { city: "Nara" }, "u_ada");
    await syncMacs(studio, laptop);
    const a = studio.store.find(KEY)?.get("trips", ID1)?.fields;
    const b = laptop.store.find(KEY)?.get("trips", ID1)?.fields;
    expect(a).toEqual(b);
    expect(a?.nights).toBe(4);
    expect(a?.note).toBe("window seat");
    // one field edited on both: one value stands on both Macs (Loro's own order decides which)
    expect(["Kyoto", "Nara"]).toContain(a?.city);
  });

  it("a removal on one Mac removes the row on the other, and is heard as one", async () => {
    const studio = mac("studio");
    const laptop = mac("laptop");
    await studio.store.mount(ACCOUNT);
    await laptop.store.mount(ACCOUNT);
    const doc = await studio.store.open(KEY);
    await doc.add("trips", ID1, { city: "Osaka" }, "u_ada", AT);
    await doc.add("trips", ID2, { city: "Kyoto" }, "u_ada", AT);
    await syncMacs(studio, laptop);
    const heard: AppDataChange[] = [];
    laptop.store.on("change", (change: AppDataChange) => heard.push(change));
    expect(await doc.remove("trips", ID1, "u_ada")).toBe(true);
    expect(await doc.remove("trips", ID1, "u_ada"), "a second removal finds nothing").toBe(false);
    await syncMacs(studio, laptop);
    expect(
      laptop.store
        .find(KEY)
        ?.list("trips")
        .map((row) => row.id),
    ).toEqual([ID2]);
    expect(heard.map((change) => [change.op, change.id])).toEqual([["delete", ID1]]);
  });

  it("keeps the rows on disk: a restarted Mac reads them, and holds every app its index lists", async () => {
    const studio = mac("studio");
    await studio.store.mount(ACCOUNT);
    await (await studio.store.open(KEY)).add("trips", ID1, { city: "Osaka" }, "u_ada", AT);
    await studio.store.dispose();
    const again = fakeMac(studio.dir);
    cleanup.push(() => again.store.dispose());
    await again.store.mount(ACCOUNT);
    expect(again.store.find(KEY)?.get("trips", ID1)?.fields).toEqual({ city: "Osaka" });
    expect([...again.held.keys()]).toEqual([
      appDataDocId("index", ACCOUNT),
      appDataDocId("app", ACCOUNT, appDataKeyHash(KEY)),
    ]);
  });

  it("re-mounts on a relink: another account's documents, never this one's", async () => {
    const studio = mac("studio");
    await studio.store.mount(ACCOUNT);
    await (await studio.store.open(KEY)).add("trips", ID1, { city: "Osaka" }, "u_ada", AT);
    await studio.store.mount("login:bo@example.com");
    expect(studio.store.find(KEY)).toBeUndefined();
    expect([...studio.held.keys()]).toEqual([appDataDocId("index", "login:bo@example.com")]);
    await studio.store.mount(ACCOUNT);
    expect(studio.store.find(KEY)?.list("trips")).toHaveLength(1);
  });

  it("refuses a new app's document past the bound, and anything while nothing is mounted", async () => {
    const studio = mac("studio", 2);
    await expect(studio.store.open(KEY)).rejects.toMatchObject({ reason: "not-mounted" });
    await studio.store.mount(ACCOUNT);
    await studio.store.open("app_one");
    await studio.store.open("app_two");
    const refused = await studio.store.open(KEY).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(AppDataStoreError);
    expect((refused as AppDataStoreError).reason).toBe("apps");
    // an app already held still opens
    expect((await studio.store.open("app_one")).count("trips")).toBe(0);
  });
});
