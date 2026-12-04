import { createHash } from "node:crypto";
import { linkSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  DEALT_ICON,
  type DealtIcon,
  type DealtIconDeal,
  type DealtIconFace,
  DealtIconGlyph,
  dealtIconVariant,
  LAYOUT,
  type ShellIconsDrawParams,
  type ShellIconsDrawResult,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { SettingsDocService } from "../settings-doc";
import { dealOne, deckReads, type Placed, placedOf } from "./dealer";

// A2 (2026-12-03; AP-D2 (a), AP-D3 (a)) — the dealt icons on this desktop.
//
//  - THE DEAL. Each app this desktop holds a copy of is dealt once (`dealer.ts`), the oldest first, over every deal
//    the person's settings document holds, and the deal is written there (SETTINGS_DOC_SECTIONS.MADE_APPS_DEALT,
//    keyed by the fold key's sha256), so every Mac and the phone read the same picture for it, for good. Only a
//    desktop that holds the app deals it; two that hold one app may deal it at once, and the document keeps one of
//    the two (one register per key), so both end on one deal and draw it. A deal is never taken back: an app that
//    goes away keeps its place in the deck's rounds, and wears its picture again if it comes back.
//  - THE PICTURE. Every deal of an app this desktop can show is drawn here, once per picture: Electron main draws
//    it in a hidden window of its own (`shell.icons.draw`) and writes it under ARTIFACT_DEALT_ICONS_DIR, and this
//    service hard-links the served sizes into the previews serve's folder (`made-previews/icons/v<ENGINE>/…`), as a
//    preview is linked: `fs.link` to a dot-temp, then a rename, never a read of the bytes (EL2). One drawing at a
//    time, asked only while a shell that draws is connected; after a failed one no drawing is asked until DEALT_ICON's
//    retry has passed or a shell registers (a shell that cannot draw one picture, with no WebGPU say, cannot draw the
//    next). A picture already on disk is served whether or not any window is open.
//  - THE ROW. `of(foldKey)` answers what the apps door joins (`IndexApp.icon`): the deal, the maker's glyph (none
//    today: nothing keeps the publish's icon word), and `servedBy` this desktop once the picture is linked here.

/** A dealt app's key in the settings document: the fold key's sha256, 64 lowercase hex (never the fold key: a hosted
 * one is a URL, and the document crosses every desktop). */
export function dealtIconKey(foldKey: string): string {
  return createHash("sha256").update(foldKey, "utf8").digest("hex");
}

/** One app this desktop can show, as the apps fold answers it. */
export interface DealSubject {
  readonly foldKey: string;
  /** its project (PJ-4's key), absent with none: its neighbours for the dealer */
  readonly project: string | undefined;
  /** its own time (`publishedAt ?? capturedAt ?? 0`): undealt apps are dealt oldest first */
  readonly at: number;
  /** this desktop holds a copy of it: only such an app is dealt here */
  readonly own: boolean;
}

/** What the apps door reads (index-apps-mesh's `icons`). */
export interface DealtIconReader {
  of(foldKey: string): DealtIcon | undefined;
  onChanged?(listener: () => void): () => void;
}

export interface DealtIconServiceOptions {
  settings: SettingsDocService;
  /** `users/<fuid>/`: ARTIFACT_DEALT_ICONS_DIR and ARTIFACT_MADE_PREVIEWS_DIR live here */
  dataDir: string;
  /** this desktop's id: the `servedBy` of a picture linked here */
  device: () => string;
  /** every app this desktop can show (the apps fold, mesh scope) */
  subjects: () => readonly DealSubject[];
  /** the shell's drawing door (`shell.icons.draw`) */
  draw: (params: ShellIconsDrawParams) => Promise<ShellIconsDrawResult>;
  /** a shell that draws is connected now */
  drawAvailable: () => boolean;
  /** the maker's icon word as a §13 glyph: none for every app until the agent plane keeps it */
  glyphOf?: (foldKey: string) => string | undefined;
  now?: () => number;
  /** DEALT_ICON.DRAW_RETRY_MS unless a test shortens it */
  retryMs?: number;
  logger?: Logger;
}

export class DealtIconService implements DealtIconReader {
  readonly #opts: DealtIconServiceOptions;
  readonly #now: () => number;
  readonly #log: Logger;
  readonly #listeners = new Set<() => void>();
  readonly #drawnRoot: string;
  readonly #servedRoot: string;
  readonly #onSettings = (event: { section: string }): void => {
    if (event.section !== "madeAppsDealt") return;
    this.#deals = this.#opts.settings.dealtAppsNow();
    this.#tell();
    this.reconsider();
  };
  #deals = new Map<string, DealtIconDeal>();
  /** pictures linked into the served folder, by variant */
  readonly #drawn = new Set<string>();
  /** when the last drawing failed: every drawing waits DRAW_RETRY_MS after it (a shell that cannot draw one picture,
   * with no WebGPU say, cannot draw the next), or until a shell registers */
  #failedAt: number | null = null;
  #drawing = false;
  #scheduled = false;
  /** passes run one after another, never two at once */
  #chain: Promise<void> = Promise.resolve();
  #retry: ReturnType<typeof setTimeout> | null = null;
  #disposed = false;
  #saidDeck = false;
  #saidFull = false;

  private constructor(options: DealtIconServiceOptions) {
    this.#opts = options;
    this.#now = options.now ?? Date.now;
    this.#log = options.logger ?? createNoopLogger();
    const engine = `v${DEALT_ICON.ENGINE}`;
    this.#drawnRoot = join(options.dataDir, ...LAYOUT.ARTIFACT_DEALT_ICONS_DIR, engine);
    this.#servedRoot = join(
      options.dataDir,
      ...LAYOUT.ARTIFACT_MADE_PREVIEWS_DIR,
      DEALT_ICON.DIR,
      engine,
    );
  }

  /** Read the settings document first, then listen to it. */
  static async open(options: DealtIconServiceOptions): Promise<DealtIconService> {
    const service = new DealtIconService(options);
    service.#deals = await options.settings.dealtApps();
    service.#scanServed();
    options.settings.on("changed", service.#onSettings);
    return service;
  }

  /** The row's icon for one app: its deal, its glyph, and this desktop when its picture is served here. */
  of(foldKey: string): DealtIcon | undefined {
    const deal = this.#deals.get(dealtIconKey(foldKey));
    if (deal === undefined) return undefined;
    const face = this.#faceOf(foldKey, deal);
    return {
      ...face,
      ...(this.#isDrawn(dealtIconVariant(face)) ? { servedBy: this.#opts.device() } : {}),
    };
  }

  /** Told whenever a deal arrives (written here or merged from another desktop) or a picture is served here. */
  onChanged(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** The apps, the deals or the shell moved: deal what is owed and draw what is missing, once, soon. */
  reconsider(): void {
    if (this.#disposed || this.#scheduled) return;
    this.#scheduled = true;
    setImmediate(() => {
      this.#scheduled = false;
      if (this.#disposed) return;
      void this.settle();
    });
  }

  /** A shell (re)registered: a failed drawing need not wait for its retry, since this shell may draw. */
  shellRegistered(): void {
    this.#failedAt = null;
    this.reconsider();
  }

  /** One pass, after any pass already running: what the scheduler runs, and what a test awaits. */
  settle(): Promise<void> {
    this.#chain = this.#chain.then(() =>
      this.#pass().catch((error: unknown) =>
        this.#log.warn("fieldd.dealt_icons.pass_failed", "A dealt-icon pass failed", {
          error: error instanceof Error ? error.name : String(error),
        }),
      ),
    );
    return this.#chain;
  }

  dispose(): void {
    this.#disposed = true;
    this.#opts.settings.off("changed", this.#onSettings);
    if (this.#retry !== null) clearTimeout(this.#retry);
    this.#retry = null;
    this.#listeners.clear();
  }

  // ── the pass ──

  async #pass(): Promise<void> {
    if (this.#disposed) return;
    if (!deckReads()) {
      if (!this.#saidDeck) {
        this.#saidDeck = true;
        this.#log.warn(
          "fieldd.dealt_icons.deck_unreadable",
          "The deck's baked table does not answer this build's deck; no app is dealt",
        );
      }
      return;
    }
    const subjects = this.#opts.subjects();
    await this.#deal(subjects);
    this.#queueDraws(subjects);
  }

  /** Deal every undealt app this desktop holds, oldest first, in one write. */
  async #deal(subjects: readonly DealSubject[]): Promise<void> {
    const owed = subjects
      .filter((subject) => subject.own && !this.#deals.has(dealtIconKey(subject.foldKey)))
      .sort((a, b) => a.at - b.at || (a.foldKey < b.foldKey ? -1 : a.foldKey > b.foldKey ? 1 : 0));
    if (owed.length === 0) return;
    const projectOf = new Map(
      subjects.map((subject) => [dealtIconKey(subject.foldKey), subject.project]),
    );
    const placed: Placed[] = [...this.#deals.entries()]
      .sort(([ka, a], [kb, b]) => a.at - b.at || (ka < kb ? -1 : ka > kb ? 1 : 0))
      .flatMap(([key, deal]) => {
        const one = placedOf(deal, projectOf.get(key));
        return one === undefined ? [] : [one];
      });
    const at = this.#now();
    const writes: { key: string; deal: DealtIconDeal }[] = [];
    for (const subject of owed) {
      const dealt = dealOne({ key: subject.foldKey, project: subject.project }, placed);
      const one = placedOf(dealt, subject.project);
      if (one !== undefined) placed.push(one);
      writes.push({ key: dealtIconKey(subject.foldKey), deal: { ...dealt, at } });
    }
    const result = await this.#opts.settings.setDealt(writes, "fieldd");
    if (result.full > 0 && !this.#saidFull) {
      this.#saidFull = true;
      this.#log.warn(
        "fieldd.dealt_icons.full",
        "The deals are at their bound; a new app keeps today's icon",
        { notDealt: result.full },
      );
    }
    this.#deals = this.#opts.settings.dealtAppsNow();
    if (result.written > 0) this.#tell();
  }

  /** Draw, one at a time, every picture an app here wears and this desktop does not serve yet. */
  #queueDraws(subjects: readonly DealSubject[]): void {
    if (this.#drawing || this.#disposed || !this.#opts.drawAvailable()) return;
    const retryMs = this.#opts.retryMs ?? DEALT_ICON.DRAW_RETRY_MS;
    if (this.#failedAt !== null) {
      const wait = this.#failedAt + retryMs - this.#now();
      if (wait > 0) {
        this.#retryIn(wait);
        return;
      }
    }
    let next: DealtIconFace | undefined;
    for (const subject of subjects) {
      const deal = this.#deals.get(dealtIconKey(subject.foldKey));
      if (deal === undefined) continue;
      const face = this.#faceOf(subject.foldKey, deal);
      if (this.#isDrawn(dealtIconVariant(face))) continue;
      next = face;
      break;
    }
    if (next === undefined) return;
    const face = next;
    this.#drawing = true;
    void this.#drawOne(face).finally(() => {
      this.#drawing = false;
      this.reconsider();
    });
  }

  async #drawOne(face: DealtIconFace): Promise<void> {
    const variant = dealtIconVariant(face);
    try {
      const answer = await this.#opts.draw({ face, set: "served" });
      if (answer.engine !== DEALT_ICON.ENGINE) {
        throw new Error(`the shell drew engine ${answer.engine}, not ${DEALT_ICON.ENGINE}`);
      }
      this.#link(variant);
      this.#failedAt = null;
      this.#drawn.add(variant);
      this.#tell();
    } catch (error) {
      this.#failedAt = this.#now();
      this.#log.warn("fieldd.dealt_icons.draw_failed", "A dealt icon was not drawn", {
        variant,
        error: error instanceof Error ? error.message.slice(0, 200) : String(error),
      });
    }
  }

  /** Hard-link every served size of one picture from main's folder into the previews serve's, each through a
   * dot-temp and a rename, so the serve never sees half a picture and nothing reads the bytes. Each link must be the
   * very file main wrote: a symlink, or a file swapped in meanwhile, is refused (EL7). */
  #link(variant: string): void {
    const from = join(this.#drawnRoot, variant);
    const to = join(this.#servedRoot, variant);
    mkdirSync(to, { recursive: true, mode: 0o700 });
    for (const px of DEALT_ICON.SIZES) {
      const name = `${px}.png`;
      const source = join(from, name);
      const before = lstatSync(source);
      if (!before.isFile()) throw new Error("a drawn size is not a regular file");
      const tmp = join(to, `.${name}.${process.pid}.${this.#now()}.tmp`);
      linkSync(source, tmp);
      try {
        const linked = lstatSync(tmp);
        if (!linked.isFile() || linked.ino !== before.ino || linked.dev !== before.dev) {
          throw new Error("a drawn size changed while it was linked");
        }
        renameSync(tmp, join(to, name));
      } catch (error) {
        rmSync(tmp, { force: true });
        throw error;
      }
    }
  }

  /** A picture is served here once every served size stands in the served folder. The folder is read once, at open
   * (a picture drawn before this boot counts); after that only this service links into it. */
  #isDrawn(variant: string): boolean {
    return this.#drawn.has(variant);
  }

  #scanServed(): void {
    let names: string[];
    try {
      names = readdirSync(this.#servedRoot);
    } catch {
      return; // nothing served yet
    }
    for (const variant of names) {
      if (variant.startsWith(".")) continue;
      const whole = DEALT_ICON.SIZES.every((px) => {
        try {
          return lstatSync(join(this.#servedRoot, variant, `${px}.png`)).isFile();
        } catch {
          return false;
        }
      });
      if (whole) this.#drawn.add(variant);
    }
  }

  #faceOf(foldKey: string, deal: DealtIconDeal): DealtIconFace {
    const glyph = DealtIconGlyph.safeParse(this.#opts.glyphOf?.(foldKey));
    return {
      pattern: deal.pattern,
      palette: deal.palette,
      ...(glyph.success ? { glyph: glyph.data } : {}),
    };
  }

  #retryIn(ms: number): void {
    if (this.#retry !== null || this.#disposed) return;
    this.#retry = setTimeout(() => {
      this.#retry = null;
      this.reconsider();
    }, ms);
    this.#retry.unref?.();
  }

  #tell(): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener();
      } catch (error) {
        this.#log.warn("fieldd.dealt_icons.listener_failed", "A dealt-icon listener threw", {
          error: error instanceof Error ? error.name : String(error),
        });
      }
    }
  }
}
