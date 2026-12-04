import { createHash } from "node:crypto";
import {
  type AppTarget,
  appInstallKey,
  type ShellAppsGoneParams,
  type ShellAppsRetitledParams,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";

// IN-3 (2026-12-04) — an installed copy follows the thing it stands for. This desktop's installed set is the settings
// document's (`apps.installed`, `AppsInstalled`); for each thing in it, fieldd tells its LOCAL shell two facts over the
// shell provider's internal channel, and main's Install as App door acts on them (installed-apps/index.ts):
//  - THE TITLE (`shell.apps.retitled`): every installed thing a row names (an app's `artifact.list` row, a page's fold)
//    is told its title once after a shell registers, and again whenever it moves. A thing no row names is told
//    nothing: its copy is left as it is.
//  - GONE (`shell.apps.gone`), STRICT: told only when this desktop REMOVES one of its own apps (`removed`, from the
//    artifact service's unpublish). Never because a row vanished: a desktop unreachable, asleep or unlinked, a list
//    not loaded yet, a fresh start, or a row that failed to parse all look the same as a removal from here, and the
//    replicated catalog carries no tombstone for another desktop's app, so none of them says gone. A page is never
//    gone: nothing removes one in this build.
// A fact the shell cannot hear yet (no shell, or a failed call) waits in memory for the next registration; a fieldd
// that stops first forgets it, and the copy stays (the strict side).

export interface InstalledAppsFollowOptions {
  /** the installed set (AppsInstalled): the digests installed on one desktop (`installedDigest`), and told when it
   * moves */
  installed: {
    digestsOn(device: string): ReadonlySet<string>;
    on(listener: () => void): () => void;
  };
  /** this desktop's id; null before the desktop knows it (nothing is told then) */
  device: () => string | null;
  /** every thing this desktop can name now and its title: apps (`artifact.list`'s rows) and pages (the apps fold) */
  rows: () => Iterable<{ readonly target: AppTarget; readonly title: string }>;
  /** the shell's door (`ProductApi.tellInstalledApp`) */
  tell: (
    method: "shell.apps.retitled" | "shell.apps.gone",
    params: ShellAppsRetitledParams | ShellAppsGoneParams,
  ) => Promise<unknown>;
  /** a shell that hears these is registered now */
  tellable: () => boolean;
  logger?: Logger;
}

export class InstalledAppsFollow {
  readonly #o: InstalledAppsFollowOptions;
  readonly #log: Logger;
  readonly #offInstalled: () => void;
  /** removals owed to the shell, by install key */
  readonly #owedGone = new Map<string, AppTarget>();
  /** removals told this process: never retitled after */
  readonly #gone = new Set<string>();
  /** the title each installed thing was last told, by install key; cleared when a shell registers */
  readonly #told = new Map<string, string>();
  /** an install key's digest, as `apps.installed` keys it (`installedDigest`), kept so a pass hashes each row once */
  readonly #digests = new Map<string, string>();
  #chain: Promise<void> = Promise.resolve();
  #scheduled = false;
  #disposed = false;

  constructor(options: InstalledAppsFollowOptions) {
    this.#o = options;
    this.#log = options.logger ?? createNoopLogger();
    this.#offInstalled = options.installed.on(() => this.reconsider());
    this.reconsider();
  }

  /** This desktop removed one of its own things: if it is installed here, its copy goes to the Trash. */
  removed(target: AppTarget): void {
    if (this.#disposed) return;
    const key = appInstallKey(target);
    if (this.#gone.has(key)) return;
    this.#owedGone.set(key, target);
    this.reconsider();
  }

  /** The rows, the installed set or the shell moved: tell what is owed, once, soon. */
  reconsider(): void {
    if (this.#disposed || this.#scheduled) return;
    this.#scheduled = true;
    setImmediate(() => {
      this.#scheduled = false;
      if (!this.#disposed) void this.settle();
    });
  }

  /** A shell (re)registered: it may be a new main with its own record, so every installed title is told again, and
   * every removal still owed. */
  shellRegistered(): void {
    this.#told.clear();
    this.reconsider();
  }

  /** One pass, after any pass already running: what the scheduler runs, and what a test awaits. */
  settle(): Promise<void> {
    this.#chain = this.#chain.then(() =>
      this.#pass().catch((error: unknown) =>
        this.#log.warn("fieldd.apps_installed.follow_failed", "An installed-apps pass failed", {
          error: error instanceof Error ? error.name : String(error),
        }),
      ),
    );
    return this.#chain;
  }

  dispose(): void {
    this.#disposed = true;
    this.#offInstalled();
    this.#owedGone.clear();
  }

  async #pass(): Promise<void> {
    if (this.#disposed || !this.#o.tellable()) return;
    const self = this.#o.device();
    if (self === null || self.length === 0) return;
    const installed = this.#o.installed.digestsOn(self);
    if (installed.size === 0 && this.#owedGone.size === 0) return;
    const here = (key: string): boolean => installed.has(this.#digestOf(key));
    for (const [key, target] of [...this.#owedGone]) {
      if (this.#disposed) return;
      if (!here(key)) {
        this.#owedGone.delete(key);
        continue;
      }
      try {
        await this.#o.tell("shell.apps.gone", { target });
        this.#owedGone.delete(key);
        this.#gone.add(key);
        this.#told.delete(key);
        this.#log.info("fieldd.apps_installed.gone_told", "An installed app's removal was told", {
          kind: target.kind,
        });
      } catch (error) {
        this.#log.warn("fieldd.apps_installed.gone_unheard", "A removal will be told again", {
          kind: target.kind,
          error: error instanceof Error ? error.name : String(error),
        });
        return;
      }
    }
    for (const row of this.#o.rows()) {
      if (this.#disposed) return;
      const key = appInstallKey(row.target);
      if (this.#gone.has(key) || this.#owedGone.has(key)) continue;
      if (this.#told.get(key) === row.title || !here(key)) continue;
      try {
        await this.#o.tell("shell.apps.retitled", { target: row.target, title: row.title });
        this.#told.set(key, row.title);
      } catch (error) {
        this.#log.warn("fieldd.apps_installed.title_unheard", "A title will be told again", {
          kind: row.target.kind,
          error: error instanceof Error ? error.name : String(error),
        });
        return;
      }
    }
  }

  #digestOf(key: string): string {
    let digest = this.#digests.get(key);
    if (digest === undefined) {
      // the same digest `installedDigest` (apps-installed.ts) keys the settings document by
      digest = createHash("sha256").update(key, "utf8").digest("hex");
      if (this.#digests.size >= DIGEST_CACHE) this.#digests.clear();
      this.#digests.set(key, digest);
    }
    return digest;
  }
}

/** Rows a pass may name before the digest cache starts again: past the fold's and the catalog's own bounds. */
const DIGEST_CACHE = 20_000;
