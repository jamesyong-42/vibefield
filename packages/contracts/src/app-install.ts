import { z } from "zod";
import {
  ARTIFACT_LIMITS,
  ArtifactId,
  MADE_APP_FOLD_KEY_CHARS,
  MadeAppFoldKey,
  MadeAppId,
} from "./artifacts";
import { DESKTOP_APP_ID, MESH_CONTROL_LIMITS } from "./registries";

// IN-3 and IN-4 (2026-12-03; IN-D1 (a), IN-D2 (c), IN-D3 (a), AT-D2 (a)) — Install as App on the Mac. An installed app
// is a small Mac app of its own in the person's `~/Applications/VibeField Apps`: Electron's own app-shim loader as its
// program, an Info.plist naming VibeField as its host, a host file saying which app it stands for, and the app's icon,
// signed ad hoc on the Mac. VibeField's one Electron makes the app's window and shows it inside that small app, under
// its own name, Dock tile and menu bar; no second Electron runs. Electron main writes, signs, renames and trashes them
// (`electron-shell/src/main/installed-apps/`), keeps a record of every one it wrote with the code hash it signed, and
// gives a window only to a connecting app that matches its record (EL7: any program running as the person can connect).
//
// TS-only: Electron main and the window's strip are the two sides (the strip asks main through its preload; main keeps
// the record in the user root). fieldd and field-native read none of it.

export const APP_INSTALL = {
  /** The folder under `~/Applications` a packaged VibeField writes its apps to (IN-D1 (a)). */
  FOLDER: "VibeField Apps",
  /** Main's record of the apps it wrote, in the user root's `apps/` folder. */
  RECORD_FILE: "installed-apps.v1.json",
  /** `app.startAppShimServer({ name })`, and every app's `ElectronAppShimServerName`. A development build has its own,
   * so a packaged VibeField and a development one never answer each other's apps. */
  SERVER_NAME: "vibefield-apps",
  DEV_SERVER_NAME: "vibefield-apps-dev",
  /** The argument an app passes when it has to start VibeField (`ElectronAppShimHostArguments`): VibeField starts
   * quietly, without its own window, and opens the app. */
  LAUNCH_ARG: "--vibefield-app-launch",
  /** The program's file name inside `Contents/MacOS` (a copy of Electron's `app_shim_loader`). */
  EXECUTABLE: "vibefield-app",
  /** The host file inside `Contents/Resources`: which VibeField runs this app and which app it is. */
  HOST_FILE: "vibefield-app.json",
  /** `CFBundleIconFile`: `Contents/Resources/app.icns`. */
  ICON_NAME: "app",
  /** An app's bundle id is this prefix and the first BUNDLE_ID_HEX hex of its key's sha256 (`appInstallKey`). */
  BUNDLE_ID_PREFIX: `${DESKTOP_APP_ID}.app.`,
  DEV_BUNDLE_ID_PREFIX: `${DESKTOP_APP_ID}.dev-app.`,
  BUNDLE_ID_HEX: 32,
  /** The longest name an app's bundle takes before `.app`; a longer title is cut at a word where it can be. */
  NAME_CHARS: 64,
  /** The apps one person installs on one Mac, at most. */
  APPS_MAX: 256,
  /** `LSMinimumSystemVersion`, as Claude's and Chrome's apps say it. */
  MIN_SYSTEM: "13.0",
} as const;

/** A code hash as macOS names it (`CDHash=` in `codesign -dvvv`; `cdhash H"…"` in a code requirement): 20 bytes. */
export const CodeHashHex = z.string().regex(/^[0-9a-f]{40}$/);
export type CodeHashHex = z.infer<typeof CodeHashHex>;

const Sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);

/** What an installed app opens, by the shelf's two shapes (AP-D1 (a)): an `app`, published and kept by VibeField (an
 * AH artifact, PB-1: its id and the desktop that owns it), or a `page` an agent presented (a made app: its fold key,
 * the person's identity of it that Keep keys by, and the app on its desktop, what `artifact.open` takes). Main hands
 * it back to the window's one open door as it was given; it never opens anything itself. */
export const AppInstallTarget = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("app"),
      artifactId: ArtifactId,
      device: z.string().min(1).max(MESH_CONTROL_LIMITS.OWNER_CHARS),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal("page"),
      foldKey: MadeAppFoldKey,
      appId: MadeAppId,
      device: z.string().min(1).max(MESH_CONTROL_LIMITS.OWNER_CHARS).optional(),
    })
    .passthrough(),
]);
export type AppInstallTarget = z.infer<typeof AppInstallTarget>;

/** The app a window holds, as the strip and the shelf know it: what it opens and its title. */
export const AppInstallRef = z
  .object({
    target: AppInstallTarget,
    title: z.string().trim().min(1).max(ARTIFACT_LIMITS.TITLE_CHARS),
  })
  .passthrough();
export type AppInstallRef = z.infer<typeof AppInstallRef>;

/** An installed app's one key, the same on every start: a page's fold key, or `artifact:<device>:<artifactId>` for a
 * published app (AH's `artifactKey`, prefixed so it never reads as a fold key). Its sha256 names the app's bundle id. */
export function appInstallKey(target: AppInstallTarget): string {
  return target.kind === "page" ? target.foldKey : `artifact:${target.device}:${target.artifactId}`;
}

/** The longest key `appInstallKey` spells. */
export const APP_INSTALL_KEY_CHARS = Math.max(
  MADE_APP_FOLD_KEY_CHARS,
  "artifact:".length + MESH_CONTROL_LIMITS.OWNER_CHARS + 1 + 26,
);

/** Why Install as App is not offered: `platform`, not on this system (VibeField's Windows and Linux builds install
 * nothing yet); `build`, a build with no app writer (a test harness's run). */
export const APP_INSTALL_UNAVAILABLE_REASONS = ["platform", "build"] as const;

/** What the window's ⋯ shows for an app.
 *  - available: Install as App…
 *  - installing, removing: the row while it runs.
 *  - installed: Installed, and Remove. `name` is the Mac app's name (its bundle's, without `.app`).
 *  - unavailable: no install on this system or in this build. */
export const AppInstallState = z.discriminatedUnion("state", [
  z.object({ state: z.literal("available") }).passthrough(),
  z.object({ state: z.literal("installing") }).passthrough(),
  z.object({ state: z.literal("removing") }).passthrough(),
  z
    .object({
      state: z.literal("installed"),
      name: z
        .string()
        .min(1)
        .max(APP_INSTALL.NAME_CHARS + 8),
    })
    .passthrough(),
  z
    .object({ state: z.literal("unavailable"), reason: z.enum(APP_INSTALL_UNAVAILABLE_REASONS) })
    .passthrough(),
]);
export type AppInstallState = z.infer<typeof AppInstallState>;

/** Why an install or a removal did nothing. None carries a path.
 *  - folder-not-writable: the apps folder cannot be made or written.
 *  - name-taken: something VibeField did not write already has the app's name there.
 *  - signing-failed: `codesign` refused or could not be run; nothing was left in the folder.
 *  - loader-missing: this VibeField's Electron has no app-shim loader to copy.
 *  - not-installed: Remove, for an app with no installed copy.
 *  - unavailable: not on this system, or not in this build (`AppInstallState`'s reason says which).
 *  - full: APP_INSTALL.APPS_MAX apps are installed already.
 *  - failed: anything else the disk said; logged by main. */
export const APP_INSTALL_REFUSALS = [
  "folder-not-writable",
  "name-taken",
  "signing-failed",
  "loader-missing",
  "not-installed",
  "unavailable",
  "full",
  "failed",
] as const;
export const AppInstallRefusal = z.enum(APP_INSTALL_REFUSALS);
export type AppInstallRefusal = z.infer<typeof AppInstallRefusal>;

/** What `installApp` and `removeApp` answer: the app's state after the act, and why it did nothing when it did not. */
export const AppInstallResult = z.union([
  z.object({ ok: z.literal(true), state: AppInstallState }).passthrough(),
  z
    .object({ ok: z.literal(false), refusal: AppInstallRefusal, state: AppInstallState })
    .passthrough(),
]);
export type AppInstallResult = z.infer<typeof AppInstallResult>;

/** Install as App's words (DESIGN.md §9 "Install as App" is the source and governs: a word changes there first, then
 * here). Drafts until they are ruled. */
export const APP_INSTALL_WORDS = {
  installing: "Installing…",
  removing: "Removing…",
  /** the About panel's line under an installed app's name (its Info.plist's NSHumanReadableCopyright) */
  about: "Made in VibeField, which runs it on this Mac.",
  /** the installed app's menu bar, beside macOS's own roles */
  menuFile: "File",
  menuView: "View",
  menuReload: "Reload",
} as const;

/** Why a press did nothing, in a sentence: never a code and never a path (DESIGN.md §9 "Install as App"). `app` is the
 * app's title. `unavailable` has none: ⋯ shows no Install row then. */
export function appInstallRefusalWords(
  refusal: AppInstallRefusal,
  app: string,
  act: "install" | "remove",
): string | null {
  if (act === "remove") {
    return refusal === "not-installed" ? `${app} isn't installed.` : `Couldn't remove ${app}.`;
  }
  switch (refusal) {
    case "folder-not-writable":
      return `Couldn't install ${app}. VibeField can't write to the VibeField Apps folder in your Applications.`;
    case "name-taken":
      return `Couldn't install ${app}. Something in the VibeField Apps folder already has its name.`;
    case "signing-failed":
      return `Couldn't install ${app}. This Mac didn't accept it, and nothing was left behind.`;
    case "loader-missing":
      return "This VibeField can't install apps. Reinstalling VibeField fixes it.";
    case "full":
      return `You've installed as many apps as VibeField holds. Remove one to install ${app}.`;
    case "unavailable":
      return null;
    case "not-installed":
    case "failed":
      return `Couldn't install ${app}.`;
  }
}

/** The host file (APP_INSTALL.HOST_FILE) inside an installed app: the VibeField that runs it and the app it is. It is
 * sealed by the app's signature, and main compares it with its record before it gives the app a window. */
export const InstalledAppHostFile = z
  .object({
    v: z.literal(1),
    host: z.object({ bundleId: z.string().min(1), path: z.string().min(1) }).passthrough(),
    server: z.string().min(1),
    app: AppInstallTarget,
  })
  .passthrough();
export type InstalledAppHostFile = z.infer<typeof InstalledAppHostFile>;

/** One app main wrote, as its record keeps it.
 *  - key: `appInstallKey(target)`; target, title: the app (`AppInstallRef`), as it was last written.
 *  - name: the bundle's name without `.app`; path: the bundle's real path.
 *  - bundleId: the id main gave it (APP_INSTALL.BUNDLE_ID_PREFIX and the key's digest).
 *  - cdhash: the code hash `codesign` reported for what main signed. A connecting app must satisfy
 *    `identifier "<bundleId>" and cdhash H"<cdhash>"`.
 *  - hostFileDigest: the sha256 of the host file main wrote.
 *  - loaderDigest: the sha256 of the Electron loader it was copied from; hostPath: the VibeField it names. Either one
 *    moving (an update, a moved VibeField) means the app is written again.
 *  - server: the server name it was written for.
 *  - iconDigest: the sha256 of the icon file written, absent when none was (macOS draws its plain app icon). */
export const InstalledAppRecord = z
  .object({
    key: z.string().min(1).max(APP_INSTALL_KEY_CHARS),
    target: AppInstallTarget,
    title: z.string().min(1).max(ARTIFACT_LIMITS.TITLE_CHARS),
    name: z
      .string()
      .min(1)
      .max(APP_INSTALL.NAME_CHARS + 8),
    path: z.string().min(1),
    bundleId: z.string().min(1).max(256),
    cdhash: CodeHashHex,
    hostFileDigest: Sha256Hex,
    loaderDigest: Sha256Hex,
    hostPath: z.string().min(1),
    server: z.string().min(1),
    iconDigest: Sha256Hex.optional(),
    writtenAt: z.number().int().nonnegative(),
  })
  .passthrough();
export type InstalledAppRecord = z.infer<typeof InstalledAppRecord>;

/** Main's whole record (APP_INSTALL.RECORD_FILE). A reader keeps each entry it can read and drops the rest, logged:
 * an app whose entry is dropped is no longer VibeField's, and is left on disk as it is. */
export const InstalledAppsRecord = z
  .object({
    v: z.literal(1),
    apps: z.array(z.unknown()).max(APP_INSTALL.APPS_MAX),
  })
  .passthrough();
export type InstalledAppsRecord = z.infer<typeof InstalledAppsRecord>;
