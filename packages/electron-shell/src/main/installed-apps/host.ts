import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  APP_INSTALL,
  type AppInstallRef,
  appInstallKey,
  type InstalledAppRecord,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { AppMenuItem } from "../app-menu-model";
import { codeRequirementOf, sha256Hex } from "./bundle";
import { installedAppMenu } from "./menu";
import type { CodeSigner } from "./signer";
import { type AppWriter, refOf } from "./writer";

// IN-4 (2026-12-03; IN-D2 (c)) — the window in its app. VibeField starts Electron's app-shim server; an installed app,
// opened from its tile, Spotlight or the shelf, connects to it, and VibeField gives the app's window to it, so the
// window, the Dock tile, the menu bar and ⌘Tab are the app's own. There is no program of ours inside the app: it is
// Electron's own loader (check C3).
//
// Any program running as the person can connect (Electron's own warning; EL7), so a connecting app gets a window only
// when all four hold, and otherwise is told to quit, with a log line and no window:
//   1. its bundle is one the writer's record names (by real path): a copy of it elsewhere is not VibeField's. The
//      record is a file the same user can write, so this step reads the entry's SEAL first (ruling 2, 2026-12-04:
//      seal.ts): at custody's `sealed` level an entry whose seal does not hold is no entry, and the writer admits no
//      entry outside its folder at any level. Without the seal a program of that user passes all four steps below by
//      writing its own bundle's facts into the record;
//   2. the running process satisfies `identifier "<the id VibeField gave it>" and cdhash H"<the hash it signed>"`:
//      another program at its place fails it, and so does its own program after its Info.plist was changed;
//   3. its host file is the one VibeField wrote (its sha256 is the record's): a changed resource is NOT seen by the
//      running process's check (2);
//   4. the bundle on disk verifies against the same requirement (`codesign --verify --strict`, its seal): any other
//      resource changed after signing (its icon).
// Measured 2026-12-04 by the lane's probe on a copy of Electron 45.6.0, each refused at its own step: a copy at
// another place (1), another program at the recorded place (2), an Info.plist changed after signing (2), a host file
// changed after signing (3, its process having passed 2).
//
// The app's life: its window closing ends the app (its tile goes, as a one-window app's does); its Quit closes its
// window, not VibeField; VibeField quitting ends every app (the loader exits with its host: C3's t2). An app written for
// another VibeField (moved, or updated) is written again once it is not running.

/** The slice of Electron's AppShimHost this host uses (a test fakes it). */
export interface AppShim {
  readonly bundlePath: string;
  readonly pid: number;
  satisfiesCodeRequirement(requirement: string): boolean;
  isConnected(): boolean;
  quit(): void;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

/** The slice of a BrowserWindow this host uses. */
export interface AppWindow {
  isDestroyed(): boolean;
  show(): void;
  focus(): void;
  readonly webContents: { reload(): void };
  once(event: "closed", listener: () => void): unknown;
}

/** IN-2's ONE function that makes an app's window, builder win's side (a port until it lands): make the app's window
 * inside `appShim` (Electron's BrowserWindow option), closing a window of the same app that is not in it. Null: the app
 * could not be opened (its own honest state is the window's to say; with no window to say it in, the app quits). */
export interface AppWindowPort<S extends AppShim = AppShim> {
  open(ref: AppInstallRef, extra: { appShim: S }): Promise<AppWindow | null>;
}

/** Electron's shim server (`app.startAppShimServer` and its two events). */
export interface AppShimServer<S extends AppShim = AppShim> {
  /** throws when it cannot start (another copy of VibeField holds the name) */
  start(name: string): void;
  stop(): void;
  onConnected(listener: (shim: S) => void): () => void;
  onVersionMismatch(listener: (bundlePath: string) => void): () => void;
}

export interface InstalledAppHostOptions<S extends AppShim> {
  writer: AppWriter;
  server: AppShimServer<S>;
  serverName: string;
  windows: AppWindowPort<S>;
  signer: Pick<CodeSigner, "verify">;
  /** open an app bundle through LaunchServices (`shell.openPath`): "" when it opened, else why not */
  launch(bundlePath: string): Promise<string>;
  /** set an app's menu bar (`shim.setApplicationMenu(Menu.buildFromTemplate(…))`) */
  setMenu(shim: S, items: AppMenuItem[]): void;
  logger?: Logger;
}

export type ShimRefusal = "unknown" | "code" | "host-file" | "seal" | "twice";

interface Live<S> {
  shim: S;
  record: InstalledAppRecord;
  window: AppWindow | null;
  opening: Promise<void> | null;
}

export class InstalledAppHost<S extends AppShim> {
  readonly #o: InstalledAppHostOptions<S>;
  readonly #log: Logger;
  readonly #live = new Map<string, Live<S>>();
  readonly #offs: Array<() => void> = [];
  #serving = false;

  constructor(options: InstalledAppHostOptions<S>) {
    this.#o = options;
    this.#log = options.logger ?? createNoopLogger();
  }

  /** Start the server. False when it could not (logged): installed apps then open as any app does. */
  start(): boolean {
    if (this.#serving) return true;
    this.#offs.push(
      this.#o.server.onConnected((shim) => {
        void this.#accept(shim).catch((error: unknown) => {
          this.#log.error(
            "desktop.apps.accept_failed",
            "An installed app's connection failed",
            error,
          );
          this.#quit(shim);
        });
      }),
      this.#o.server.onVersionMismatch((bundlePath) => {
        void this.#mismatch(bundlePath);
      }),
    );
    try {
      this.#o.server.start(this.#o.serverName);
      this.#serving = true;
      this.#log.info("desktop.apps.server_started", "Installed apps can connect");
    } catch (error) {
      this.#log.error(
        "desktop.apps.server_failed",
        "Installed apps cannot connect: the server did not start",
        error,
      );
      this.stop();
    }
    return this.#serving;
  }

  stop(): void {
    for (const off of this.#offs.splice(0)) off();
    if (this.#serving) {
      try {
        this.#o.server.stop();
      } catch {
        // stopping never fails a teardown
      }
    }
    this.#serving = false;
  }

  get serving(): boolean {
    return this.#serving;
  }

  /** Whether an installed app is running now (its process connected). */
  running(key: string): boolean {
    return this.#live.has(key);
  }

  /** Open an installed app in its own tile: its window comes forward, or the app is opened through LaunchServices and
   * gets its window when it connects. False when the app is not installed, or cannot be opened that way now. */
  async open(ref: AppInstallRef): Promise<boolean> {
    const key = appInstallKey(ref.target);
    if (this.#o.writer.record(key) === undefined || !this.#serving) return false;
    if (this.#live.has(key)) {
      await this.#openWindow(key);
      return true;
    }
    // the name or the icon may have moved since it was written
    await this.#o.writer.sync(ref);
    const record = this.#o.writer.record(key);
    if (record === undefined) return false;
    const error = await this.#o.launch(record.path).catch((thrown: unknown) => String(thrown));
    if (error !== "") {
      this.#log.warn("desktop.apps.launch_failed", "An installed app could not be opened", {
        bundleId: record.bundleId,
      });
      return false;
    }
    return true;
  }

  /** End a running app (its window closes with it): Remove does this before the app goes to the Trash. */
  quit(key: string): void {
    const live = this.#live.get(key);
    if (live !== undefined) this.#quit(live.shim);
  }

  async #accept(shim: S): Promise<void> {
    // the record is read before a connection is judged (never a later act's wait: an app that started VibeField is
    // judged against the record it was written for, before any repair rewrites it)
    await this.#o.writer.loaded();
    const record = await this.#o.writer.recordAt(shim.bundlePath);
    // ruling 2 (R2): the seal before anything else; an entry it does not cover is no entry
    if (record === undefined || !this.#o.writer.trusted(record))
      return this.#refuse(shim, "unknown");
    const requirement = codeRequirementOf(record);
    let satisfied = false;
    try {
      satisfied = shim.satisfiesCodeRequirement(requirement);
    } catch {
      satisfied = false;
    }
    if (!satisfied) return this.#refuse(shim, "code", record);
    const hostFile = await readFile(
      join(record.path, "Contents", "Resources", APP_INSTALL.HOST_FILE),
    ).catch(() => null);
    if (hostFile === null || sha256Hex(hostFile) !== record.hostFileDigest) {
      return this.#refuse(shim, "host-file", record);
    }
    if (!(await this.#o.signer.verify(record.path, requirement))) {
      return this.#refuse(shim, "seal", record);
    }
    if (!shim.isConnected()) return;
    if (this.#live.has(record.key)) return this.#refuse(shim, "twice", record);
    const live: Live<S> = { shim, record, window: null, opening: null };
    this.#live.set(record.key, live);
    shim.on("disconnected", () => {
      if (this.#live.get(record.key) !== live) return;
      this.#live.delete(record.key);
      this.#log.info("desktop.apps.app_ended", "An installed app ended", {
        bundleId: record.bundleId,
      });
      // an app written for another VibeField is written again now that it is not running
      const current = this.#o.writer.record(record.key);
      if (current !== undefined && this.#o.writer.needsRepair(current)) {
        void this.#o.writer.repairAll((key) => this.#live.has(key));
      }
    });
    shim.on("activate", () => {
      // a press on the tile, or the app opened again while it runs: its window comes forward, or back
      void this.#openWindow(record.key);
    });
    this.#o.setMenu(
      shim,
      installedAppMenu(record.name, {
        reload: () => {
          const window = this.#live.get(record.key)?.window;
          if (window !== null && window !== undefined && !window.isDestroyed()) {
            window.webContents.reload();
          }
        },
      }),
    );
    this.#log.info("desktop.apps.app_connected", "An installed app connected", {
      bundleId: record.bundleId,
    });
    await this.#openWindow(record.key);
  }

  async #openWindow(key: string): Promise<void> {
    const live = this.#live.get(key);
    if (live === undefined) return;
    const shown = live.window;
    if (shown !== null && !shown.isDestroyed()) {
      shown.show();
      shown.focus();
      return;
    }
    if (live.opening !== null) return live.opening;
    const opening = (async () => {
      const ref = refOf(this.#o.writer.record(key) ?? live.record);
      const window = await this.#o.windows
        .open(ref, { appShim: live.shim })
        .catch((error: unknown) => {
          this.#log.error(
            "desktop.apps.window_failed",
            "An installed app's window could not be made",
            error,
          );
          return null;
        });
      if (window === null) {
        // no window to say anything in: the app ends rather than stand in the Dock empty
        this.#log.warn("desktop.apps.window_unopened", "An installed app got no window; it ends", {
          bundleId: live.record.bundleId,
        });
        this.#quit(live.shim);
        return;
      }
      live.window = window;
      window.once("closed", () => {
        if (live.window !== window) return;
        live.window = null;
        // a one-window app: its window closing ends it, and its tile goes
        if (this.#live.get(key) === live) this.#quit(live.shim);
      });
    })();
    live.opening = opening;
    try {
      await opening;
    } finally {
      live.opening = null;
    }
  }

  async #mismatch(bundlePath: string): Promise<void> {
    // the app loaded a VibeField on disk that is newer than the one running (an update waits for a restart): it quit
    // by itself, and connects again once VibeField restarts. It is written again then, at the start's repair.
    const record = await this.#o.writer.recordAt(bundlePath);
    this.#log.warn(
      "desktop.apps.version_mismatch",
      "An installed app opened against a newer VibeField than the one running; it opens after VibeField restarts",
      {
        known: record !== undefined,
        ...(record === undefined ? {} : { bundleId: record.bundleId }),
      },
    );
  }

  #refuse(shim: S, why: ShimRefusal, record?: InstalledAppRecord): void {
    this.#log.warn("desktop.apps.shim_refused", "A connecting app was refused and told to quit", {
      why,
      pid: shim.pid,
      ...(record === undefined ? {} : { bundleId: record.bundleId }),
    });
    this.#quit(shim);
  }

  #quit(shim: S): void {
    try {
      if (shim.isConnected()) shim.quit();
    } catch {
      // a shim already gone is quit
    }
  }
}
