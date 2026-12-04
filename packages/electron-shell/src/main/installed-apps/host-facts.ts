import { execFile } from "node:child_process";
import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { APP_INSTALL } from "@vibefield/contracts";
import { sha256Hex } from "./bundle";
import type { HostFacts } from "./writer";

// IN-3 (2026-12-03) — what an installed app is written against: the running VibeField's bundle, its id, and the
// Electron loader in its framework (checks C1 and C3 read it at
// `Contents/Frameworks/Electron Framework.framework/Versions/A/Helpers/app_shim_loader`). Read once at start; an
// update or a move gives the next start other facts, and the writer writes its apps again (`needsRepair`).

/** The bundle that holds this executable: `…/VibeField.app/Contents/MacOS/VibeField` → `…/VibeField.app`. */
function bundleOf(execPath: string): string {
  return join(execPath, "..", "..", "..");
}

export const LOADER_IN_BUNDLE = [
  "Contents",
  "Frameworks",
  "Electron Framework.framework",
  "Versions",
  "A",
  "Helpers",
  "app_shim_loader",
] as const;

/** A bundle's CFBundleIdentifier, read by the system's own `plutil` (an Info.plist may be XML or binary). */
export function bundleIdentifierOf(
  bundlePath: string,
  plutil = "/usr/bin/plutil",
): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      plutil,
      [
        "-extract",
        "CFBundleIdentifier",
        "raw",
        "-o",
        "-",
        join(bundlePath, "Contents", "Info.plist"),
      ],
      { timeout: 10_000, encoding: "utf8" },
      (error, stdout) => {
        const id = String(stdout).trim();
        resolve(error === null && /^[A-Za-z0-9.-]+$/.test(id) ? id : null);
      },
    );
  });
}

export interface HostFactsInput {
  /** `process.execPath` */
  execPath: string;
  /** `!app.isPackaged` */
  development: boolean;
  plutil?: string;
}

/** The running VibeField's facts, or null when its bundle cannot be read (no app is installed then). */
export async function readHostFacts(input: HostFactsInput): Promise<HostFacts | null> {
  const bundlePath = await realpath(bundleOf(input.execPath)).catch(() => null);
  if (bundlePath === null) return null;
  const bundleId = await bundleIdentifierOf(bundlePath, input.plutil);
  if (bundleId === null) return null;
  const loaderPath = join(bundlePath, ...LOADER_IN_BUNDLE);
  // a missing loader is the writer's `loader-missing` at the act; its digest is the empty file's
  const loader = await readFile(loaderPath).catch(() => new Uint8Array());
  return {
    bundlePath,
    bundleId,
    loaderPath,
    loaderDigest: sha256Hex(loader),
    server: input.development ? APP_INSTALL.DEV_SERVER_NAME : APP_INSTALL.SERVER_NAME,
    hostArguments: [APP_INSTALL.LAUNCH_ARG],
    development: input.development,
  };
}
