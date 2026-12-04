// IN-3 / IN-4 (2026-12-03) — Install as App's shapes (app-install.ts): the ref the window holds, the states its ⋯
// shows, the result of a press, the host file inside an installed app and main's record of the apps it wrote.
import { describe, expect, it } from "vitest";
import {
  APP_INSTALL,
  APP_INSTALL_REFUSALS,
  AppInstallRef,
  AppInstallResult,
  AppInstallState,
  appInstallKey,
  appInstallRefusalWords,
  DESKTOP_APP_ID,
  InstalledAppHostFile,
  InstalledAppRecord,
  InstalledAppsRecord,
} from "../src/index";

const APP = "a".repeat(64);
const FOLD = `app:desk-1:${APP}`;

const RECORD = {
  key: FOLD,
  target: { kind: "page", foldKey: FOLD, appId: APP },
  title: "Trip Planner",
  name: "Trip Planner",
  path: "/Users/someone/Applications/VibeField Apps/Trip Planner.app",
  bundleId: `${DESKTOP_APP_ID}.app.${"0".repeat(32)}`,
  cdhash: "1".repeat(40),
  hostFileDigest: "2".repeat(64),
  loaderDigest: "3".repeat(64),
  hostPath: "/Applications/VibeField.app",
  server: APP_INSTALL.SERVER_NAME,
  writtenAt: 1,
};

describe("Install as App's shapes", () => {
  it("names an app by what it opens: a published app or a page, and its title", () => {
    const page = { kind: "page", foldKey: FOLD, appId: APP };
    const app = { kind: "app", artifactId: "01HZ0000000000000000000000", device: "desk-1" };
    expect(AppInstallRef.safeParse({ target: page, title: "Trip Planner" }).success).toBe(true);
    expect(
      AppInstallRef.safeParse({ target: { ...page, device: "desk-2" }, title: "x" }).success,
    ).toBe(true);
    expect(AppInstallRef.safeParse({ target: app, title: "Trip Planner" }).success).toBe(true);
    // a fold key is one of the three spellings; an id is rosetta's 64 hex or AH's ULID; a title is never blank
    expect(AppInstallRef.safeParse({ target: { ...page, foldKey: "x" }, title: "t" }).success).toBe(
      false,
    );
    expect(
      AppInstallRef.safeParse({ target: { ...page, appId: "A".repeat(64) }, title: "t" }).success,
    ).toBe(false);
    expect(
      AppInstallRef.safeParse({ target: { ...app, artifactId: "x" }, title: "t" }).success,
    ).toBe(false);
    expect(
      AppInstallRef.safeParse({ target: { kind: "app", artifactId: app.artifactId }, title: "t" })
        .success,
    ).toBe(false);
    expect(AppInstallRef.safeParse({ target: page, title: "   " }).success).toBe(false);
  });

  it("keys a page by its fold key and a published app by its desktop and id", () => {
    expect(appInstallKey({ kind: "page", foldKey: FOLD, appId: APP })).toBe(FOLD);
    expect(
      appInstallKey({ kind: "app", artifactId: "01HZ0000000000000000000000", device: "desk-1" }),
    ).toBe("artifact:desk-1:01HZ0000000000000000000000");
  });

  it("says each state ⋯ draws, and why there is no install", () => {
    for (const state of [
      { state: "available" },
      { state: "installing" },
      { state: "removing" },
      { state: "installed", name: "Trip Planner" },
      { state: "unavailable", reason: "platform" },
      { state: "unavailable", reason: "build" },
    ]) {
      expect(AppInstallState.safeParse(state).success).toBe(true);
    }
    expect(AppInstallState.safeParse({ state: "installed" }).success).toBe(false);
    expect(AppInstallState.safeParse({ state: "unavailable", reason: "later" }).success).toBe(
      false,
    );
  });

  it("answers a press with the state it ends in, and a refusal that carries no path", () => {
    expect(
      AppInstallResult.safeParse({ ok: true, state: { state: "installed", name: "Trip Planner" } })
        .success,
    ).toBe(true);
    expect(
      AppInstallResult.safeParse({
        ok: false,
        refusal: "name-taken",
        state: { state: "available" },
      }).success,
    ).toBe(true);
    expect(
      AppInstallResult.safeParse({ ok: false, refusal: "busy", state: { state: "available" } })
        .success,
    ).toBe(false);
  });

  it("reads the host file an installed app carries", () => {
    const file = {
      v: 1,
      host: { bundleId: DESKTOP_APP_ID, path: "/Applications/VibeField.app" },
      server: APP_INSTALL.SERVER_NAME,
      app: { kind: "page", foldKey: FOLD, appId: APP },
    };
    expect(InstalledAppHostFile.safeParse(file).success).toBe(true);
    expect(InstalledAppHostFile.safeParse({ ...file, v: 2 }).success).toBe(false);
  });

  it("keeps a record entry whole or not at all, and reads an unknown field as nothing", () => {
    expect(InstalledAppRecord.safeParse(RECORD).success).toBe(true);
    expect(InstalledAppRecord.safeParse({ ...RECORD, later: true }).success).toBe(true);
    expect(InstalledAppRecord.safeParse({ ...RECORD, cdhash: "1".repeat(64) }).success).toBe(false);
    expect(InstalledAppsRecord.safeParse({ v: 1, apps: [RECORD, { junk: 1 }] }).success).toBe(true);
    expect(InstalledAppsRecord.safeParse({ v: 2, apps: [] }).success).toBe(false);
  });

  it("gives an app an id under VibeField's own, and a development build ids of its own", () => {
    expect(APP_INSTALL.BUNDLE_ID_PREFIX.startsWith(`${DESKTOP_APP_ID}.`)).toBe(true);
    expect(APP_INSTALL.DEV_BUNDLE_ID_PREFIX).not.toBe(APP_INSTALL.BUNDLE_ID_PREFIX);
    expect(APP_INSTALL.DEV_SERVER_NAME).not.toBe(APP_INSTALL.SERVER_NAME);
    // Electron's server name: letters, digits, `.`, `-` and `_` only
    for (const name of [APP_INSTALL.SERVER_NAME, APP_INSTALL.DEV_SERVER_NAME]) {
      expect(name).toMatch(/^[A-Za-z0-9._-]+$/);
    }
  });

  it("says every refusal in a sentence that names the app and no path or code", () => {
    for (const refusal of APP_INSTALL_REFUSALS) {
      for (const act of ["install", "remove"] as const) {
        const words = appInstallRefusalWords(refusal, "Trip Planner", act);
        if (words === null) {
          // ⋯ has no Install row then
          expect([refusal, act]).toEqual(["unavailable", "install"]);
          continue;
        }
        expect(words.endsWith(".")).toBe(true);
        expect(words).not.toMatch(/\/|-[a-z]+-|shim|bundle|codesign/);
        if (refusal !== "loader-missing" || act === "remove")
          expect(words).toContain("Trip Planner");
      }
    }
  });
});
