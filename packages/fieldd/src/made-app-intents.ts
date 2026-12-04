import { createHash } from "node:crypto";
import { type ArtifactMarkResult, MADE_APP_LIMITS } from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { RpcCallError } from "./native-link";
import type { SettingsDocService } from "./settings-doc";

// MA-3h — Keep, the short path (James, 2026-11-13 01:29:54Z: "agree"). The person's kept apps are rows of the
// settings document (design-06 §1; contracts' SETTINGS_DOC_SECTIONS.MADE_APPS_KEPT), which crosses every desktop of
// the account as settings do (DS-5b). A row's key is the fold key's sha256, never the fold key: a hosted fold key is a
// URL, and the document crosses every desktop. The same digest is the audit's target for a mark (and 64 lowercase hex
// is also a valid mille item id, should the drive's path come back: a1's answers, 2026-11-13).
//  - ONE object answers both injected readers: made-app-service's `MadeAppIntentReader` (`of`, `on`) and
//    index-apps-mesh's (`of`, `onChanged`). Each asks by the fold key it holds and hashes it here.
//  - It opens only once the settings document is read, so neither reader decides an idle close (or a fold) before this
//    boot knows who keeps what (A6, as Keep needs it).
//  - It tells its listeners only when the kept map moved: a local write, or a merge that changed it. Another section's
//    merge tells nothing.
//  - A write past MADE_APP_LIMITS.INTENTS is refused RESOURCE_EXHAUSTED, not retryable, and writes nothing (`full`
//    says so before the daemon audits). Stopping is never refused.
// Hide was dropped (James, 2026-11-13): nothing here hides an app, and an answer's `hidden` is always false.
// A3 (2026-12-03; AP-D8 (a), Recent is what you opened last, on any device): the same object keeps the person's last
// open of each app (the settings document's `madeApps.opened`, keyed as Keep is), which the home writes when
// `artifact.open` answers there (`opened`) and index-apps-mesh joins onto the row (`of(...).openedAt`). The mesh's
// listeners (`onChanged`) hear a move of either map; made-app-service's (`on`) only the kept map's, as an open decides
// no serve.
// AP-3 (2026-12-04; the lead's ruling 1, R4): an APP (a row of the `artifact.*` doors) has a star and a last open too,
// kept in the same two maps under its own key (`artifactIntentKey`), so Favorites and Recent hold both kinds and one
// bound counts both. The artifact door joins them onto `ArtifactView` (`ofArtifact`); `onChanged` tells it a move.

/** A kept app's key in the settings document: the fold key's sha256, 64 lowercase hex. */
export function madeAppKeptKey(foldKey: string): string {
  return createHash("sha256").update(foldKey, "utf8").digest("hex");
}

/** AP-3 (2026-12-04; the lead's ruling 1, R3 and R4) — an APP's key in the same two maps: the sha256 of its target's
 * key, `app:<artifactId>` (the kind and the id, as an install names it), hashed as Keep hashes a fold key. A page's
 * key stays its fold key's digest. The two never meet: a fold key's `app:` form is `app:<device>:<appId>`, two colons,
 * and an artifact id (a ULID) holds none. One bound counts both kinds. */
export function artifactIntentKey(artifactId: string): string {
  return madeAppKeptKey(`app:${artifactId}`);
}

/** A keep past MADE_APP_LIMITS.INTENTS: nothing is written, and nothing a retry changes until one is stopped. */
export function madeAppKeptFull(): RpcCallError {
  return new RpcCallError(
    "RESOURCE_EXHAUSTED",
    `at most ${MADE_APP_LIMITS.INTENTS} apps can be kept`,
    false,
    { limit: MADE_APP_LIMITS.INTENTS },
  );
}

export interface MadeAppKeptIntentsOptions {
  /** the writer's clock, epoch ms (a test seam) */
  now?: () => number;
  logger?: Logger;
}

export class MadeAppKeptIntents {
  readonly #settings: SettingsDocService;
  readonly #now: () => number;
  readonly #log: Logger;
  readonly #keptListeners = new Set<() => void>();
  readonly #listeners = new Set<() => void>();
  readonly #onSettings = (event: { section: string }): void => {
    if (event.section === "madeApps") this.#refresh();
  };
  #kept = new Map<string, number>();
  #opened = new Map<string, number>();

  private constructor(settings: SettingsDocService, options: MadeAppKeptIntentsOptions) {
    this.#settings = settings;
    this.#now = options.now ?? Date.now;
    this.#log = options.logger ?? createNoopLogger();
  }

  /** Read the settings document first, then listen to it. */
  static async open(
    settings: SettingsDocService,
    options: MadeAppKeptIntentsOptions = {},
  ): Promise<MadeAppKeptIntents> {
    const intents = new MadeAppKeptIntents(settings, options);
    intents.#kept = await settings.keptApps();
    intents.#opened = await settings.openedApps();
    settings.on("changed", intents.#onSettings);
    return intents;
  }

  /** The merged intent for one fold key: kept, and its last open (A3), or none. */
  of(foldKey: string): { kept?: true; openedAt?: number } | undefined {
    return this.#ofKey(madeAppKeptKey(foldKey));
  }

  /** AP-3 — the merged intent for one app (a row of the `artifact.*` doors), or none. */
  ofArtifact(artifactId: string): { kept?: true; openedAt?: number } | undefined {
    return this.#ofKey(artifactIntentKey(artifactId));
  }

  /** AP-3 — the person opened an app (the home revealed it, or a door that opened it said so). */
  async openedArtifact(artifactId: string, by: string): Promise<void> {
    await this.#settings.setOpened(artifactIntentKey(artifactId), this.#now(), by);
    this.#refresh();
  }

  /** AP-3 — whether starring an app would be refused by the bound (one bound for pages and apps). */
  fullArtifact(artifactId: string, kept: boolean): boolean {
    if (!kept || this.#kept.has(artifactIntentKey(artifactId))) return false;
    return this.#kept.size >= MADE_APP_LIMITS.INTENTS;
  }

  /** AP-3 — star an app, or take its star off, in this desktop's replica: whether it is starred once the write is made,
   * and its last open. */
  async markArtifact(
    artifactId: string,
    kept: boolean,
    by: string,
  ): Promise<{ kept: boolean; openedAt?: number }> {
    const key = artifactIntentKey(artifactId);
    const written = await this.#settings.setKept(key, kept, this.#now(), by);
    if (written === "full") throw madeAppKeptFull();
    this.#refresh();
    const openedAt = this.#opened.get(key);
    return { kept, ...(openedAt !== undefined ? { openedAt } : {}) };
  }

  #ofKey(key: string): { kept?: true; openedAt?: number } | undefined {
    const kept = this.#kept.has(key);
    const openedAt = this.#opened.get(key);
    if (!kept && openedAt === undefined) return undefined;
    return {
      ...(kept ? { kept: true as const } : {}),
      ...(openedAt !== undefined ? { openedAt } : {}),
    };
  }

  /** A3 — the person opened an app (the home's `artifact.open` answered it): its last open is now, in this desktop's
   * replica. Never refused for room (the oldest open past MADE_APP_LIMITS.OPENED is dropped). */
  async opened(foldKey: string, by: string): Promise<void> {
    await this.#settings.setOpened(madeAppKeptKey(foldKey), this.#now(), by);
    this.#refresh();
  }

  /** made-app-service's reader: called whenever the kept apps moved (an open alone never calls it: it decides no
   * serve). */
  on(listener: () => void): () => void {
    this.#keptListeners.add(listener);
    return () => {
      this.#keptListeners.delete(listener);
    };
  }

  /** index-apps-mesh's reader: called whenever the kept apps or the opened apps moved (A3: an open moves the fold's
   * rows, so a shown shelf re-pages). */
  onChanged(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Whether a mark would be refused by the bound: a new keep past MADE_APP_LIMITS.INTENTS. */
  full(foldKey: string, kept: boolean): boolean {
    if (!kept || this.#kept.has(madeAppKeptKey(foldKey))) return false;
    return this.#kept.size >= MADE_APP_LIMITS.INTENTS;
  }

  /** Keep an app, or stop keeping it, in this desktop's replica: the answer once the write is made. */
  async mark(foldKey: string, kept: boolean, by: string): Promise<ArtifactMarkResult> {
    const written = await this.#settings.setKept(madeAppKeptKey(foldKey), kept, this.#now(), by);
    if (written === "full") throw madeAppKeptFull();
    this.#refresh();
    return { foldKey, kept, hidden: false };
  }

  dispose(): void {
    this.#settings.off("changed", this.#onSettings);
    this.#keptListeners.clear();
    this.#listeners.clear();
  }

  #refresh(): void {
    const next = this.#settings.keptAppsNow();
    const opened = this.#settings.openedAppsNow();
    const keptSame =
      next.size === this.#kept.size && [...next.keys()].every((key) => this.#kept.has(key));
    const openedSame =
      opened.size === this.#opened.size &&
      [...opened].every(([key, at]) => this.#opened.get(key) === at);
    if (keptSame && openedSame) return;
    this.#kept = next;
    this.#opened = opened;
    const told = keptSame ? [...this.#listeners] : [...this.#keptListeners, ...this.#listeners];
    for (const listener of told) {
      try {
        listener();
      } catch (error) {
        this.#log.warn("fieldd.made_apps.kept_listener_failed", "A kept-apps listener threw", {
          error: error instanceof Error ? error.name : String(error),
        });
      }
    }
  }
}
