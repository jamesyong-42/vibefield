import { createHash } from "node:crypto";
import { APP_INSTALL, type AppInstallTarget } from "@vibefield/contracts";

// IN-3 (2026-12-03; IN-D2 (c)) — what an installed app's bundle holds, as text: pure, so every byte the writer puts on
// disk is decided here and tested here. The bundle is the one checks C1 and C3 read and ran on this Mac (Claude's own
// installed app, and a shim of ours against Electron 45.6.0):
//   Contents/Info.plist            the app's name and id, its icon, and the four keys Electron's loader reads
//   Contents/PkgInfo               APPL????
//   Contents/MacOS/<EXECUTABLE>    a copy of Electron's `app_shim_loader`, from the running VibeField's framework
//   Contents/Resources/<HOST_FILE> which VibeField runs it and which app it is (contracts `InstalledAppHostFile`)
//   Contents/Resources/app.icns    the app's Mac icon, when there is one
// signed ad hoc with the hardened runtime and leave to load Electron's framework (`disable-library-validation`), as
// Claude's and Chrome's are: C3 saw a shim given the runtime WITHOUT that leave fail to load the framework.

/** The bundle id of an app: APP_INSTALL's prefix and the first BUNDLE_ID_HEX hex of its key's sha256
 * (`appInstallKey`). A development build's apps have ids of their own, so the two never stand for one another. */
export function bundleIdOf(key: string, development: boolean): string {
  const digest = createHash("sha256").update(key, "utf8").digest("hex");
  const prefix = development ? APP_INSTALL.DEV_BUNDLE_ID_PREFIX : APP_INSTALL.BUNDLE_ID_PREFIX;
  return `${prefix}${digest.slice(0, APP_INSTALL.BUNDLE_ID_HEX)}`;
}

/** What a title is called in the apps folder: one line, no `/` or `:` (Finder's and the file system's separators),
 * no leading dot (a hidden file), at most NAME_CHARS, cut at a space where one is near the end. An empty result is
 * "App". */
export function bundleNameOf(title: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this strips
  const flat = title.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, " ");
  const clean = flat.replace(/[/:]/g, "-").replace(/\s+/g, " ").trim().replace(/^\.+/, "").trim();
  const chars = [...clean];
  let name = clean;
  if (chars.length > APP_INSTALL.NAME_CHARS) {
    const cut = chars.slice(0, APP_INSTALL.NAME_CHARS).join("");
    const space = cut.lastIndexOf(" ");
    name = (space >= APP_INSTALL.NAME_CHARS / 2 ? cut.slice(0, space) : cut).trim();
  }
  return name.length > 0 ? name : "App";
}

/** The name with a number after it, for a second app of VibeField's with the same title: "Trip Planner 2". */
export function numberedName(name: string, n: number): string {
  if (n <= 1) return name;
  const suffix = ` ${n}`;
  const room = APP_INSTALL.NAME_CHARS - suffix.length;
  const chars = [...name];
  return `${chars.length > room ? chars.slice(0, room).join("").trim() : name}${suffix}`;
}

function xml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export interface InfoPlistSpec {
  name: string;
  bundleId: string;
  /** the running VibeField's bundle and its id (`ElectronAppShimHostPath`, `…HostBundleIdentifier`) */
  hostPath: string;
  hostBundleId: string;
  /** `ElectronAppShimServerName` */
  server: string;
  /** `ElectronAppShimHostArguments`: what VibeField is started with when the app opens while it is not running */
  hostArguments: readonly string[];
  /** whether Resources holds `app.icns` */
  icon: boolean;
  /** the About panel's line under the name (DESIGN.md §9, "Install as App") */
  about: string;
}

/** The app's Info.plist. The four `ElectronAppShim*` keys are Electron's (checks C1 and C3); the rest are a plain Mac
 * app's, as C3's trial shims carried them. */
export function infoPlistOf(spec: InfoPlistSpec): string {
  const string = (key: string, value: string): string =>
    `  <key>${key}</key><string>${xml(value)}</string>`;
  const lines = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">`,
    `<plist version="1.0">`,
    `<dict>`,
    string("CFBundleDevelopmentRegion", "en"),
    string("CFBundleExecutable", APP_INSTALL.EXECUTABLE),
    string("CFBundleIdentifier", spec.bundleId),
    string("CFBundleName", spec.name),
    string("CFBundleDisplayName", spec.name),
    ...(spec.icon ? [string("CFBundleIconFile", APP_INSTALL.ICON_NAME)] : []),
    string("CFBundleInfoDictionaryVersion", "6.0"),
    string("CFBundlePackageType", "APPL"),
    string("CFBundleSignature", "????"),
    string("CFBundleShortVersionString", "1"),
    string("CFBundleVersion", "1"),
    string("LSMinimumSystemVersion", APP_INSTALL.MIN_SYSTEM),
    `  <key>NSHighResolutionCapable</key><true/>`,
    string("NSHumanReadableCopyright", spec.about),
    string("NSPrincipalClass", "NSApplication"),
    string("ElectronAppShimHostPath", spec.hostPath),
    string("ElectronAppShimHostBundleIdentifier", spec.hostBundleId),
    string("ElectronAppShimServerName", spec.server),
    `  <key>ElectronAppShimHostArguments</key><array>${spec.hostArguments
      .map((argument) => `<string>${xml(argument)}</string>`)
      .join("")}</array>`,
    `</dict>`,
    `</plist>`,
    ``,
  ];
  return lines.join("\n");
}

export const PKG_INFO = "APPL????";

/** The leave Electron's loader needs to load VibeField's framework under the hardened runtime: an ad hoc signature
 * has no team to match VibeField's (C3: without it, "Electron Framework could not be loaded"). */
export const SHIM_ENTITLEMENTS = [
  `<?xml version="1.0" encoding="UTF-8"?>`,
  `<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">`,
  `<plist version="1.0">`,
  `<dict>`,
  `  <key>com.apple.security.cs.disable-library-validation</key><true/>`,
  `</dict>`,
  `</plist>`,
  ``,
].join("\n");

export interface HostFileSpec {
  hostBundleId: string;
  hostPath: string;
  server: string;
  target: AppInstallTarget;
}

/** The host file (contracts `InstalledAppHostFile`), one line of JSON in a fixed key order. */
export function hostFileOf(spec: HostFileSpec): string {
  return `${JSON.stringify({
    v: 1,
    host: { bundleId: spec.hostBundleId, path: spec.hostPath },
    server: spec.server,
    app: targetOf(spec.target),
  })}\n`;
}

/** The fields of a target that name the app, in a fixed order: what the host file and a comparison read (a window's
 * passthrough fields never reach the disk). */
export function targetOf(target: AppInstallTarget): AppInstallTarget {
  return target.kind === "app"
    ? { kind: "app", artifactId: target.artifactId, device: target.device }
    : {
        kind: "page",
        foldKey: target.foldKey,
        appId: target.appId,
        ...(target.device === undefined ? {} : { device: target.device }),
      };
}

export function sha256Hex(bytes: string | Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The code hash `codesign -dvvv` reports (on stderr), or null. */
export function cdhashOf(codesignOutput: string): string | null {
  const match = /^CDHash=([0-9a-f]{40})$/m.exec(codesignOutput);
  return match?.[1] ?? null;
}

/** The code requirement a connecting app must satisfy: the id VibeField gave it and the code hash it signed. C3 saw
 * Electron's `satisfiesCodeRequirement` tell a shim's own cdhash from another's, and its id from another's. */
export function codeRequirementOf(record: { bundleId: string; cdhash: string }): string {
  return `identifier "${record.bundleId}" and cdhash H"${record.cdhash}"`;
}
