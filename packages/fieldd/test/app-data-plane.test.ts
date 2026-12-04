import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AppApiError } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import {
  createAppDataPlane,
  NO_SERVED_APPS_YET,
  type ServedAppFacts,
  servedAppDataApps,
} from "../src/app-data-plane";
import { AppDataService } from "../src/app-data-service";
import { ACCOUNT, fakeMac, LOGIN, tempRoot } from "./app-data-fixture";

// PB-3 — which apps this Mac serves, as the data service asks after them: PB-1's registry answers (`ServedApps`), the
// app's own `vibefield.app.json` is read from the folder its version on show is served from, and its origins are this
// Mac's MagicDNS name and its port. Until PB-1's registry answers, none.

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

const APP = "01JDQ8W3Z5K9V2M4N6P8R0T2X4";

function folderWith(manifest: string | undefined): string {
  const root = tempRoot("vf-pb3-served-");
  cleanup.push(root.done);
  const folder = join(root.dir, "v1");
  mkdirSync(folder);
  if (manifest !== undefined) writeFileSync(join(folder, "vibefield.app.json"), manifest);
  return folder;
}

describe("PB-3 — the apps this Mac serves", () => {
  it("describes a published app from its registry's facts, its folder's manifest and this Mac's name", () => {
    const folder = folderWith(JSON.stringify({ id: APP, rules: { trips: {} } }));
    const facts: ServedAppFacts = {
      key: APP,
      name: "Trip Planner",
      version: 2,
      folder,
      listenPort: 17_055,
    };
    const apps = servedAppDataApps({
      served: { app: (appId) => (appId === APP ? facts : undefined) },
      selfDnsName: () => "Studio.Tail1234.ts.net.",
    });
    expect(apps.describe(APP)).toEqual({
      appId: APP,
      key: APP,
      name: "Trip Planner",
      version: 2,
      manifest: { id: APP, rules: { trips: {} } },
      origins: { private: ["https://studio.tail1234.ts.net:17055"], public: [] },
    });
    expect(apps.describe("01JDQ8W5A0B1C2D3E4F5G6H7J8")).toBeUndefined();
    // shared (PB-2): the public door's origin joins
    facts.publicOrigin = "https://studio.tail1234.ts.net";
    expect(apps.describe(APP)?.origins.public).toEqual(["https://studio.tail1234.ts.net"]);
    // a published app with no port yet: no page's origin is its own
    delete facts.listenPort;
    expect(apps.describe(APP)?.origins.private).toEqual([]);
  });

  it("reads the manifest again when its file changes, and an app without one, or a broken one, declares nothing", () => {
    const folder = folderWith(JSON.stringify({ rules: { trips: {} } }));
    const facts: ServedAppFacts = { key: APP, folder, listenPort: 17_055 };
    const apps = servedAppDataApps({ served: { app: () => facts }, selfDnsName: () => undefined });
    expect(apps.describe(APP)?.manifest).toEqual({ rules: { trips: {} } });
    const file = join(folder, "vibefield.app.json");
    writeFileSync(file, JSON.stringify({ rules: { notes: {} } }));
    utimesSync(file, new Date(), new Date(Date.now() + 5_000));
    expect(apps.describe(APP)?.manifest).toEqual({ rules: { notes: {} } });
    // no name: no origin can be told, so no page's origin is the app's
    expect(apps.describe(APP)?.origins.private).toEqual([]);
    const bare = servedAppDataApps({
      served: { app: () => ({ ...facts, folder: folderWith(undefined) }) },
      selfDnsName: () => undefined,
    });
    expect(bare.describe(APP)?.manifest).toBeUndefined();
    const broken = servedAppDataApps({
      served: { app: () => ({ ...facts, folder: folderWith("{not json") }) },
      selfDnsName: () => undefined,
    });
    expect(broken.describe(APP)?.manifest).toBeUndefined();
  });

  it("until PB-1's registry answers, a call that reaches the door is answered UNAVAILABLE no-app", async () => {
    const root = tempRoot("vf-pb3-none-");
    const mac = fakeMac(root.dir);
    cleanup.push(root.done, () => mac.store.dispose());
    await mac.store.mount(ACCOUNT);
    const service = new AppDataService({
      store: mac.store,
      apps: servedAppDataApps({ served: NO_SERVED_APPS_YET, selfDnsName: () => undefined }),
      person: { linkedLogin: () => LOGIN, face: () => ({}) },
    });
    const answer = await service.handle({
      appId: APP,
      door: "private",
      method: "GET",
      segments: ["me"],
      query: new URLSearchParams(),
      login: LOGIN,
    });
    expect(answer.status).toBe(503);
    expect(AppApiError.parse(answer.body).error).toEqual({
      code: "UNAVAILABLE",
      room: "app",
      state: "no-app",
    });
  });

  it("builds and closes as the daemon does: the door, then the documents", async () => {
    const root = tempRoot("vf-pb3-plane-");
    cleanup.push(root.done);
    const registered: string[] = [];
    const plane = createAppDataPlane({
      dataDir: root.dir,
      register: (docId) => {
        registered.push(docId);
        return () => undefined;
      },
      replicate: () => undefined,
      apps: servedAppDataApps({ served: NO_SERVED_APPS_YET, selfDnsName: () => undefined }),
      person: { linkedLogin: () => LOGIN, face: () => ({}) },
    });
    await plane.store.mount(ACCOUNT);
    const port = await plane.door.start();
    expect(plane.door.routeFor(APP)?.targetPort).toBe(port);
    expect(registered).toHaveLength(1);
    await plane.close();
    expect(plane.door.port()).toBeUndefined();
    expect(plane.store.account()).toBeNull();
  });
});
