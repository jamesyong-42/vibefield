// AT-D2 (a) (IN-3, 2026-12-04) — the things installed as Mac apps, per desktop, over the settings document's root map
// `apps.installed` (contracts SETTINGS_DOC_SECTIONS.APPS_INSTALLED): `apps-installed.ts`. Each desktop writes its own
// keys alone, whole; the app's id is never stored; Keep's map is untouched. Apps alone (AP-7b, 2026-12-04): a page is
// never installed as an app.
// Unit rows over a real SettingsDocService on a temp data dir: no daemon, no mesh.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APP_INSTALL, SETTINGS_DOC_SECTIONS } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { AppsInstalled, installedDigest } from "../src/apps-installed";
import { RpcCallError } from "../src/native-link";
import { SettingsDocService } from "../src/settings-doc";

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

function tempDataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "vf-installed-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function settingsOn(dataDir: string): SettingsDocService {
  const svc = new SettingsDocService({ dataDir });
  cleanup.push(() => svc.dispose());
  return svc;
}

async function installedOn(settings: SettingsDocService, device: string | null = "mac-a") {
  const installed = await AppsInstalled.open(settings, {
    deviceId: () => device,
    now: () => 1_000,
  });
  cleanup.push(() => installed.dispose());
  return installed;
}

const ONE = "01JDQ7Z3X8K4M2N6P9R5T1V0WA";
const TWO = "01JDQ7Z3X8K4M2N6P9R5T1V0WC";
const APP = "01JDQ7Z3X8K4M2N6P9R5T1V0WB";
/** whether an app is installed on any desktop of the account */
const anywhere = (installed: AppsInstalled, artifactId: string): boolean =>
  installed.devicesOf({ kind: "app", artifactId }).size > 0;

describe("AT-D2 (a) — installed apps over the settings document", () => {
  it("writes this desktop's set whole, keyed by the target's digest and the device, and never the target", async () => {
    const settings = settingsOn(tempDataDir());
    const installed = await installedOn(settings);
    expect(
      await installed.set(
        {
          targets: [
            { kind: "app", artifactId: ONE },
            { kind: "app", artifactId: APP },
          ],
        },
        "shell",
      ),
    ).toEqual({ installed: 2, changed: true });
    const map = settings.hostDoc().getMap(SETTINGS_DOC_SECTIONS.APPS_INSTALLED).toJSON() as Record<
      string,
      unknown
    >;
    expect(Object.keys(map).sort()).toEqual(
      [
        `${installedDigest({ kind: "app", artifactId: ONE })}:mac-a`,
        `${installedDigest({ kind: "app", artifactId: APP })}:mac-a`,
      ].sort(),
    );
    const stored = JSON.stringify(settings.hostDoc().toJSON());
    expect(stored, "no id is stored").not.toContain(ONE);
    expect(stored).not.toContain(APP);
    expect(anywhere(installed, ONE)).toBe(true);
    expect(anywhere(installed, TWO)).toBe(false);
    // Keep is another map, and stays empty
    expect(settings.hostDoc().getMap(SETTINGS_DOC_SECTIONS.MADE_APPS_KEPT).size).toBe(0);
    // the same set again writes nothing
    expect(
      await installed.set(
        {
          targets: [
            { kind: "app", artifactId: ONE },
            { kind: "app", artifactId: APP },
          ],
        },
        "shell",
      ),
    ).toEqual({ installed: 2, changed: false });
  });

  it("replaces only its own device's keys: one Mac's Remove never lifts another Mac's install", async () => {
    const settings = settingsOn(tempDataDir());
    const macA = await installedOn(settings, "mac-a");
    const macB = await installedOn(settings, "mac-b");
    await macA.set({ targets: [{ kind: "app", artifactId: ONE }] }, "shell");
    await macB.set(
      {
        targets: [
          { kind: "app", artifactId: ONE },
          { kind: "app", artifactId: TWO },
        ],
      },
      "shell",
    );
    expect([...macA.devicesOf({ kind: "app", artifactId: ONE })].sort()).toEqual([
      "mac-a",
      "mac-b",
    ]);
    // Mac A removes everything
    expect(await macA.set({ targets: [] }, "shell")).toEqual({ installed: 0, changed: true });
    expect(anywhere(macA, ONE), "still installed on Mac B").toBe(true);
    expect([...macA.devicesOf({ kind: "app", artifactId: ONE })]).toEqual(["mac-b"]);
    expect(anywhere(macA, TWO)).toBe(true);
    await macB.set({ targets: [] }, "shell");
    expect(anywhere(macA, ONE)).toBe(false);
  });

  it("is read at open, and tells its listeners only when the installed keys moved", async () => {
    const dataDir = tempDataDir();
    const first = settingsOn(dataDir);
    await (await installedOn(first)).set({ targets: [{ kind: "app", artifactId: ONE }] }, "shell");
    await first.dispose();

    const settings = settingsOn(dataDir);
    const installed = await installedOn(settings);
    expect(anywhere(installed, ONE), "read at open").toBe(true);
    let heard = 0;
    installed.on(() => {
      heard += 1;
    });
    await settings.setKept("c".repeat(64), true, 2_000, "test");
    expect(heard, "a keep is not an install").toBe(0);
    // another desktop's write, merged
    settings
      .hostDoc()
      .getMap(SETTINGS_DOC_SECTIONS.APPS_INSTALLED)
      .set(`${installedDigest({ kind: "app", artifactId: TWO })}:mac-c`, 3_000);
    settings.hostDoc().commit();
    settings.hostOwner().merged?.();
    expect(heard).toBe(1);
    expect(anywhere(installed, TWO)).toBe(true);
  });

  it("skips a key or a value it cannot read, and refuses to write while the device id is unknown", async () => {
    const settings = settingsOn(tempDataDir());
    const map = settings.hostDoc().getMap(SETTINGS_DOC_SECTIONS.APPS_INSTALLED);
    await settings.ready();
    map.set("not-a-digest:mac-a", 1);
    map.set(`${installedDigest({ kind: "app", artifactId: ONE })}:mac-a`, "soon");
    settings.hostDoc().commit();
    const installed = await installedOn(settings, null);
    expect(anywhere(installed, ONE)).toBe(false);
    await expect(installed.set({ targets: [] }, "shell")).rejects.toMatchObject({
      kind: "UNAVAILABLE",
      retryable: true,
    });
  });

  it("refuses a write that would pass the document's bound, and writes nothing", async () => {
    const settings = settingsOn(tempDataDir());
    await settings.ready();
    const map = settings.hostDoc().getMap(SETTINGS_DOC_SECTIONS.APPS_INSTALLED);
    for (let n = 0; n < APP_INSTALL.INSTALLED_KEYS_MAX; n += 1) {
      map.set(`${n.toString(16).padStart(64, "0")}:mac-z`, 1);
    }
    settings.hostDoc().commit();
    const installed = await installedOn(settings);
    const refused = await installed
      .set({ targets: [{ kind: "app", artifactId: ONE }] }, "shell")
      .catch((e) => e);
    expect(refused).toBeInstanceOf(RpcCallError);
    expect(refused).toMatchObject({ kind: "RESOURCE_EXHAUSTED", retryable: false });
    expect(anywhere(installed, ONE)).toBe(false);
  });
});
