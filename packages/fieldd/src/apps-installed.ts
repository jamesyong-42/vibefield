import { createHash } from "node:crypto";
import {
  APP_INSTALL,
  appInstallKey,
  type SystemShellAppsInstalledParams,
  type SystemShellAppsInstalledResult,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { RpcCallError } from "./native-link";
import type { SettingsDocService } from "./settings-doc";

// AT-D2 (a) (IN-3, 2026-12-04; "three reasons, one star") — the things installed as Mac apps, per desktop, in the
// settings document's root map `apps.installed` (contracts SETTINGS_DOC_SECTIONS.APPS_INSTALLED), which crosses every
// desktop of the account as Keep does. A key is `<sha256 of the target's install key>:<the installing desktop's id>`:
// the target itself (an app's or a page's id) is never stored, and each desktop writes its own keys alone, whole
// (`system.shell.appsInstalled`, the local shell's set after every install and removal), so one Mac's Remove never
// lifts another Mac's install and a lost call heals at the next.
//  - The reader made-app-service takes (`pageStaysOpen`): an installed PAGE's serve, on the desktop that serves it,
//    never closes for a quiet day, as a kept one does. The fold (the star, Favorites) never reads this: an installed
//    page wears no star unless it is starred. An app (`artifact.*`) has no idle close to stop.
//  - Its listeners hear only a change of the installed keys (a local write, or a merge that moved them).

/** The digest an installed key starts with: the target's install key's sha256. */
export function installedDigest(target: SystemShellAppsInstalledParams["targets"][number]): string {
  return createHash("sha256").update(appInstallKey(target), "utf8").digest("hex");
}

export interface AppsInstalledOptions {
  /** this desktop's device id: the keys it writes end with it. Null before the desktop knows its id: nothing is
   * written then (UNAVAILABLE, retryable). */
  deviceId: () => string | null;
  /** the writer's clock, epoch ms (a test seam) */
  now?: () => number;
  logger?: Logger;
}

export class AppsInstalled {
  readonly #settings: SettingsDocService;
  readonly #o: AppsInstalledOptions;
  readonly #now: () => number;
  readonly #log: Logger;
  readonly #listeners = new Set<() => void>();
  readonly #onSettings = (event: { section: string }): void => {
    if (event.section === "appsInstalled") this.#refresh();
  };
  /** digest → the devices it is installed on */
  #installed = new Map<string, Set<string>>();
  #keys = new Set<string>();

  private constructor(settings: SettingsDocService, options: AppsInstalledOptions) {
    this.#settings = settings;
    this.#o = options;
    this.#now = options.now ?? Date.now;
    this.#log = options.logger ?? createNoopLogger();
  }

  /** Read the settings document first, then listen to it. */
  static async open(
    settings: SettingsDocService,
    options: AppsInstalledOptions,
  ): Promise<AppsInstalled> {
    const installed = new AppsInstalled(settings, options);
    installed.#read(await settings.installedApps());
    settings.on("changed", installed.#onSettings);
    return installed;
  }

  /** Whether a page is installed on any desktop of the account: its serve stays open (made-app-service). */
  pageStaysOpen(appId: string): boolean {
    return this.#installed.has(installedDigest({ kind: "page", appId }));
  }

  /** The desktops a target is installed on. */
  devicesOf(target: SystemShellAppsInstalledParams["targets"][number]): ReadonlySet<string> {
    return this.#installed.get(installedDigest(target)) ?? new Set();
  }

  /** IN-3 (2026-12-04) — the digests (`installedDigest`) installed on one desktop: what the installed-apps follower
   * matches its rows against. */
  digestsOn(device: string): ReadonlySet<string> {
    const out = new Set<string>();
    for (const [digest, devices] of this.#installed) if (devices.has(device)) out.add(digest);
    return out;
  }

  /** Called whenever the installed keys moved. */
  on(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** `system.shell.appsInstalled`: this desktop's whole set. Past the document's bound it is RESOURCE_EXHAUSTED and
   * writes nothing. */
  async set(
    params: SystemShellAppsInstalledParams,
    by: string,
  ): Promise<SystemShellAppsInstalledResult> {
    const deviceId = this.#o.deviceId();
    if (deviceId === null || deviceId.length === 0) {
      throw new RpcCallError("UNAVAILABLE", "this desktop does not know its device id yet", true, {
        service: "apps",
        state: "starting",
      });
    }
    const digests = new Set(params.targets.map((target) => installedDigest(target)));
    const written = await this.#settings.setInstalledApps(deviceId, digests, this.#now(), by);
    if (written === "full") {
      throw new RpcCallError(
        "RESOURCE_EXHAUSTED",
        `at most ${APP_INSTALL.INSTALLED_KEYS_MAX} installed apps are kept across the account's desktops`,
        false,
        { limit: APP_INSTALL.INSTALLED_KEYS_MAX },
      );
    }
    this.#refresh();
    return { installed: digests.size, changed: written === "written" };
  }

  dispose(): void {
    this.#settings.off("changed", this.#onSettings);
    this.#listeners.clear();
  }

  #read(keys: Map<string, number>): boolean {
    const next = new Set(keys.keys());
    if (next.size === this.#keys.size && [...next].every((key) => this.#keys.has(key)))
      return false;
    this.#keys = next;
    const installed = new Map<string, Set<string>>();
    for (const key of next) {
      const digest = key.slice(0, 64);
      const device = key.slice(65);
      const devices = installed.get(digest) ?? new Set<string>();
      devices.add(device);
      installed.set(digest, devices);
    }
    this.#installed = installed;
    return true;
  }

  #refresh(): void {
    if (!this.#read(this.#settings.installedAppsNow())) return;
    for (const listener of [...this.#listeners]) {
      try {
        listener();
      } catch (error) {
        this.#log.warn(
          "fieldd.apps_installed.listener_failed",
          "An installed-apps listener threw",
          {
            error: error instanceof Error ? error.name : String(error),
          },
        );
      }
    }
  }
}
