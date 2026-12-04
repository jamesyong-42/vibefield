import {
  AppInstallRef,
  type AppInstallRef as AppInstallRefType,
  type AppInstallResult,
  type AppInstallState,
  appInstallKey,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { AppShim, InstalledAppHost } from "./host";
import { type AppWriter, refOf } from "./writer";

// IN-3 and IN-4 (2026-12-03) — Install as App's ONE door in Electron main. The window's ⋯ (builder win's strip, through
// its preload) asks it: `state` decides the rows (Install as App…, or Installed and Remove), `installApp` and
// `removeApp` are the two presses, and the window's one open door asks `openInstalled` first, so an installed app
// opens in its own tile. Contracts: `app-install.ts`. Nothing here is a wire of its own; every input is parsed.

export interface InstalledApps {
  state(ref: AppInstallRefType): AppInstallState;
  installApp(ref: AppInstallRefType): Promise<AppInstallResult>;
  removeApp(ref: AppInstallRefType): Promise<AppInstallResult>;
  /** True: the app is installed and was opened in its own tile. False: open it as any app opens. */
  openInstalled(ref: AppInstallRefType): Promise<boolean>;
  /** The app as the person sees it now (its title moved, say): an installed copy follows it. */
  appChanged(ref: AppInstallRefType): void;
  /** The app itself is gone (unpublished, or its desktop's library dropped it): its installed copy goes to the Trash.
   * Whoever learns it first calls this (a port: nothing in main watches the catalog yet). */
  appRemoved(key: string): Promise<void>;
  onChanged(listener: (key: string, state: AppInstallState) => void): () => void;
  dispose(): void;
}

/** AT-D2 (a): an installed app stays open (its serve never closes idle), without a star. Where the open state of apps
 * is kept is fieldd's (the made-app serve's idle close); this is the port main tells it through. */
export interface AppStaysOpenPort {
  installed(ref: AppInstallRefType, installed: boolean): Promise<void>;
}

/** No door to fieldd for it yet: said in the log, the record in main is the only place "installed" is kept. */
export function staysOpenUnbuilt(logger: Logger = createNoopLogger()): AppStaysOpenPort {
  return {
    installed: async (_ref, installed) => {
      logger.info(
        "desktop.apps.stays_open_unbuilt",
        "fieldd has no door yet for an installed app staying open; it closes after a quiet day as any app does",
        { installed },
      );
    },
  };
}

const MALFORMED: AppInstallResult = {
  ok: false,
  refusal: "failed",
  state: { state: "available" },
};

/** Not on this system, or not in this build: every app says why, and nothing is written. */
export function unavailableInstalledApps(reason: "platform" | "build"): InstalledApps {
  const state: AppInstallState = { state: "unavailable", reason };
  return {
    state: () => state,
    installApp: async () => ({ ok: false, refusal: "unavailable", state }),
    removeApp: async () => ({ ok: false, refusal: "unavailable", state }),
    openInstalled: async () => false,
    appChanged: () => undefined,
    appRemoved: async () => undefined,
    onChanged: () => () => undefined,
    dispose: () => undefined,
  };
}

export interface ComposeInstalledAppsOptions<S extends AppShim> {
  writer: AppWriter;
  host: InstalledAppHost<S>;
  staysOpen: AppStaysOpenPort;
  logger?: Logger;
  /** after the start, how long before apps written for another VibeField are written again (an app that started
   * VibeField connects first, against the record it was written for) */
  repairDelayMs?: number;
  setTimer?: (fn: () => void, ms: number) => () => void;
}

const REPAIR_DELAY_MS = 20_000;

export function composeInstalledApps<S extends AppShim>(
  options: ComposeInstalledAppsOptions<S>,
): InstalledApps {
  const { writer, host, staysOpen } = options;
  const log = options.logger ?? createNoopLogger();
  const tell = (ref: AppInstallRefType, installed: boolean): void => {
    void staysOpen.installed(ref, installed).catch((error: unknown) => {
      log.warn("desktop.apps.stays_open_failed", "fieldd was not told an app's install", {
        installed,
        error: error instanceof Error ? error.name : typeof error,
      });
    });
  };
  void writer.load();
  host.start();
  const setTimer =
    options.setTimer ??
    ((fn: () => void, ms: number) => {
      const timer = setTimeout(fn, ms);
      timer.unref?.();
      return () => clearTimeout(timer);
    });
  const cancelRepair = setTimer(() => {
    void writer.repairAll((key) => host.running(key));
  }, options.repairDelayMs ?? REPAIR_DELAY_MS);
  return {
    state(raw) {
      const ref = AppInstallRef.safeParse(raw);
      return ref.success ? writer.state(appInstallKey(ref.data.target)) : { state: "available" };
    },
    async installApp(raw) {
      const ref = AppInstallRef.safeParse(raw);
      if (!ref.success) return MALFORMED;
      const result = await writer.install(ref.data);
      if (result.ok) {
        tell(ref.data, true);
        // the tile comes: the app opens in it, and its window moves there
        void host.open(ref.data).catch(() => false);
      }
      return result;
    },
    async removeApp(raw) {
      const ref = AppInstallRef.safeParse(raw);
      if (!ref.success) return MALFORMED;
      host.quit(appInstallKey(ref.data.target));
      const result = await writer.remove(appInstallKey(ref.data.target), "person");
      if (result.ok) tell(ref.data, false);
      return result;
    },
    async openInstalled(raw) {
      const ref = AppInstallRef.safeParse(raw);
      if (!ref.success) return false;
      return host.open(ref.data);
    },
    appChanged(raw) {
      const ref = AppInstallRef.safeParse(raw);
      if (ref.success) void writer.sync(ref.data);
    },
    async appRemoved(key) {
      const record = writer.record(key);
      if (record === undefined) return;
      host.quit(key);
      const result = await writer.remove(key, "app-gone");
      if (result.ok) tell(refOf(record), false);
    },
    onChanged: (listener) => writer.onChanged(listener),
    dispose() {
      cancelRepair();
      host.stop();
    },
  };
}
