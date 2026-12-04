import { createHash } from "node:crypto";
import { linkSync, lstatSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  type AppTarget,
  appTargetKey,
  DEALT_ICON,
  type DealtIcon,
  type DealtIconDeal,
  type DealtIconFace,
  DealtIconGlyph,
  dealtIconGlyphOf,
  dealtIconVariant,
  LAYOUT,
  type ShellIconsDrawParams,
  type ShellIconsDrawResult,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import type { SettingsDocService } from "../settings-doc";
import { dealOne, deckReads, type Placed, placedOf } from "./dealer";

// AP-2 (2026-12-03; AP-D2 (a) and AP-D3 (a) of Apps and Pages; the lead's ruling 1, 2026-12-04) — the dealt icons on
// this desktop.
//
//  - WHAT IS DEALT. An APP (a row of the `artifact.*` doors) is dealt when its origin desktop first sees it: every app
//    this desktop's artifact service holds is dealt here, the oldest first, in one write. A PAGE (a row of
//    `index.apps.*`) is dealt only when it first needs an icon, when it is installed as a Mac app: `dealNow`, which
//    the `artifact.icon.deal` door calls, and nothing else deals a page. Every deal is written to the person's settings
//    document (SETTINGS_DOC_SECTIONS.DEALT_ICONS, keyed by the sha256 of the target's key), apps and pages in one
//    pack, so the dealer keeps both apart (`dealer.ts`) and every Mac and the phone read the same picture, for good.
//    Two desktops that deal one thing at once each write its key, and the document keeps one of the two (one register
//    per key). A deal is never taken back: a thing that goes away keeps its place in the deck's rounds, and wears its
//    picture again if it comes back.
//  - THE PICTURE. Every app this desktop holds has its picture drawn here: Electron main draws it in a hidden window
//    of its own (`shell.icons.draw`) and writes it under ARTIFACT_DEALT_ICONS_DIR, once per picture, and this service
//    hard-links the served sizes into the app's own preview folder (`previews/<artifactId>/icons/v<ENGINE>/…`), which
//    the app's listener serves beside its thumbnail: `fs.link` to a dot-temp, then a rename, never a read of the bytes
//    (EL2). One drawing at a time, asked only while a shell that draws is connected; after a failed one no drawing is
//    asked until DEALT_ICON's retry has passed or a shell registers (a shell that cannot draw one picture, with no
//    WebGPU say, cannot draw the next). A picture already linked is served whether or not any window is open. Nothing
//    serves a page's picture: the installer draws its Mac icon file itself (IN-1).
//  - THE ROW. `of(target)` answers what each door joins: the deal, the maker's glyph (`glyphOf`, read at every answer
//    and never kept in the deal: since 2026-12-04 a page's icon word, rosetta 0.1.13's, when §13 holds a glyph of
//    that name; an app's publish names no word), and for an app this desktop serves, `servedBy` this desktop.
//
// *Amended 2026-12-04 (the person's ruling of that day: an app and a page are two different things, a page gets no
// icon, the app gets its icon during its publish; AP-7a):* this service deals APPS alone, and the paragraphs above
// that speak of a page no longer hold.
//  - AT ITS PUBLISH. A publish calls `dealApp(artifactId)` once the artifact service holds the app, and answers the
//    face it gets back. The pass below deals, at every move of the artifact service, any app this desktop holds that
//    has no deal yet: that is how a live server or a served folder made by hand in the Hub is dealt as it is made (the
//    lead's default: they are apps), and how an app made before this build is dealt at its desktop's first start
//    after it.
//  - NO PAGE. `dealNow` refuses a page target (`DealtIconRefusal("page")`, the door's typed refusal), `of` answers
//    nothing for one, and no page key is written or looked up. A page's key an older build wrote stays in the
//    document; nothing removes it. A key is a hash, so the dealer cannot tell it from another desktop's app's, and it
//    still counts as one deal in the deck's rounds (`#deal`'s `placed`), which moves nothing else.
//  - THE GLYPH. An app's glyph is `dealtIconGlyphOf` of the icon word its own publish named (`iconWordOf`, the port
//    the publish fills), read at every answer and never kept in the deal.

/** A thing's key in the settings document: the sha256 of its target's key (`appTargetKey`), 64 lowercase hex, as Keep
 * hashes a fold key. */
export function dealtIconKey(target: AppTarget): string {
  return createHash("sha256").update(appTargetKey(target), "utf8").digest("hex");
}

/** An app, by its id: the one kind of thing dealt since AP-7a (2026-12-04). */
export type AppDealTarget = Extract<AppTarget, { kind: "app" }>;

/** One app this desktop can name, for the dealer. */
export interface DealSubject {
  readonly target: AppDealTarget;
  /** its project (PJ-4's key), absent with none: its neighbours for the dealer */
  readonly project: string | undefined;
  /** its own time: undealt apps are dealt oldest first */
  readonly at: number;
}

/** What a door reads: the artifact service's catalog for an app (never a page since AP-7a). */
export interface DealtIconReader {
  of(target: AppTarget): DealtIcon | undefined;
  onChanged?(listener: () => void): () => void;
}

/** Why `dealNow` dealt nothing: this build's deck table does not answer its deck, the deals are at their bound, this
 * desktop names no such app, or (AP-7a) the target is a page, which wears no icon. */
export class DealtIconRefusal extends Error {
  constructor(
    readonly reason: "deck-unreadable" | "full" | "unknown" | "page",
    message: string,
  ) {
    super(message);
    this.name = "DealtIconRefusal";
  }
}

export interface DealtIconServiceOptions {
  settings: SettingsDocService;
  /** `users/<fuid>/`: ARTIFACT_DEALT_ICONS_DIR and ARTIFACT_PREVIEWS_DIR live here */
  dataDir: string;
  /** this desktop's id: the `servedBy` of an app whose picture is linked here */
  device: () => string;
  /** the apps this desktop holds (its artifact service's own): each is dealt at once and drawn here */
  apps: () => readonly DealSubject[];
  /** other desktops' apps this desktop can name: dealt only by `dealNow` (their origin deals them first), and read for
   * their projects when one is. No page since AP-7a. */
  others?: () => readonly DealSubject[];
  /** the shell's drawing door (`shell.icons.draw`) */
  draw: (params: ShellIconsDrawParams) => Promise<ShellIconsDrawResult>;
  /** a shell that draws is connected now */
  drawAvailable: () => boolean;
  /** AP-7a — the icon word an APP's own publish gave (PB-8), as the app's record keeps it. Undefined: it named none.
   * Read at every answer, never kept; the glyph is `dealtIconGlyphOf(word)`. Absent: no app wears a glyph. */
  iconWordOf?: (artifactId: string) => string | undefined;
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
  readonly #previewsRoot: string;
  readonly #onSettings = (event: { section: string }): void => {
    if (event.section !== "dealtIcons") return;
    this.#deals = this.#opts.settings.dealtIconsNow();
    this.#tell();
    this.reconsider();
  };
  #deals = new Map<string, DealtIconDeal>();
  /** apps whose picture stands linked in their preview folder: artifactId → the variant linked */
  readonly #served = new Map<string, string>();
  /** when the last drawing failed: every drawing waits DRAW_RETRY_MS after it (a shell that cannot draw one picture,
   * with no WebGPU say, cannot draw the next), or until a shell registers */
  #failedAt: number | null = null;
  #drawing = false;
  #scheduled = false;
  /** passes and deals run one after another, never two at once */
  #chain: Promise<unknown> = Promise.resolve();
  #retry: ReturnType<typeof setTimeout> | null = null;
  #disposed = false;
  #saidDeck = false;
  #saidFull = false;

  private constructor(options: DealtIconServiceOptions) {
    this.#opts = options;
    this.#now = options.now ?? Date.now;
    this.#log = options.logger ?? createNoopLogger();
    this.#drawnRoot = join(
      options.dataDir,
      ...LAYOUT.ARTIFACT_DEALT_ICONS_DIR,
      `v${DEALT_ICON.ENGINE}`,
    );
    this.#previewsRoot = join(options.dataDir, ...LAYOUT.ARTIFACT_PREVIEWS_DIR);
  }

  /** Read the settings document first, then listen to it. */
  static async open(options: DealtIconServiceOptions): Promise<DealtIconService> {
    const service = new DealtIconService(options);
    service.#deals = await options.settings.dealtIcons();
    options.settings.on("changed", service.#onSettings);
    return service;
  }

  /** An app's icon on its row: its deal, its glyph, and this desktop when it serves its picture. A page: none (AP-7a),
   * and its key is never looked up. */
  of(target: AppTarget): DealtIcon | undefined {
    if (target.kind !== "app") return undefined;
    const deal = this.#deals.get(dealtIconKey(target));
    if (deal === undefined) return undefined;
    const face = this.#faceOf(target, deal);
    const served = this.#served.get(target.artifactId) === dealtIconVariant(face);
    return { ...face, ...(served ? { servedBy: this.#opts.device() } : {}) };
  }

  /** Told whenever a deal arrives (written here or merged from another desktop) or an app's picture is served here. */
  onChanged(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** AP-7a (2026-12-04; the person's ruling of that day: the app gets its icon during its publish) — the ONE function
   * a publish calls: deal this app now if it is not dealt yet, and answer its icon (`servedBy` comes a moment later,
   * once its picture is drawn and linked here). Call it once the artifact service holds the app, at every publish and
   * every update: it is idempotent, and a call after the publish's icon word moved has the doors read the face again
   * and the new picture drawn. Refused as `dealNow` is; a publish never fails for its icon. */
  async dealApp(artifactId: string): Promise<DealtIcon> {
    const icon = await this.dealNow({ kind: "app", artifactId });
    this.#tell();
    this.reconsider();
    return icon;
  }

  /** Deal this app now, if it is not dealt yet, and answer its icon (`artifact.icon.deal`, and `dealApp`). An app
   * already dealt keeps its deal and nothing is written. Refused (`DealtIconRefusal`) for a page (AP-7a: a page wears
   * no icon; nothing is read or written), when this desktop names no such app, the deck's table does not read, or the
   * deals are at their bound. */
  dealNow(target: AppTarget): Promise<DealtIcon> {
    if (target.kind !== "app")
      return Promise.reject(new DealtIconRefusal("page", "a page wears no icon"));
    const run = this.#chain.then(async () => {
      const already = this.of(target);
      if (already !== undefined) return already;
      if (this.#disposed) throw new DealtIconRefusal("unknown", "the dealt icons are closing");
      if (!deckReads())
        throw new DealtIconRefusal("deck-unreadable", "the deck's table does not read");
      const all = [...this.#opts.apps(), ...(this.#opts.others?.() ?? [])];
      const key = dealtIconKey(target);
      const subject = all.find((one) => dealtIconKey(one.target) === key);
      if (subject === undefined)
        throw new DealtIconRefusal("unknown", "this desktop names no such app");
      const written = await this.#deal([subject], all);
      if (written.full > 0) throw new DealtIconRefusal("full", "the deals are at their bound");
      this.reconsider();
      const icon = this.of(target);
      if (icon === undefined) throw new DealtIconRefusal("unknown", "the deal did not stand");
      return icon;
    });
    this.#chain = run.catch(() => undefined);
    return run;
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

  /** One pass, after any pass or deal already running: what the scheduler runs, and what a test awaits. */
  settle(): Promise<void> {
    const run = this.#chain.then(() =>
      this.#pass().catch((error: unknown) =>
        this.#log.warn("fieldd.dealt_icons.pass_failed", "A dealt-icon pass failed", {
          error: error instanceof Error ? error.name : String(error),
        }),
      ),
    );
    this.#chain = run;
    return run;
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
          "The deck's baked table does not answer this build's deck; nothing is dealt",
        );
      }
      return;
    }
    const apps = this.#opts.apps();
    const owed = apps.filter((app) => !this.#deals.has(dealtIconKey(app.target)));
    if (owed.length > 0) await this.#deal(owed, apps);
    this.#readServed(apps);
    this.#queueDraws(apps);
  }

  /** Deal `owed`, oldest first, in one write, over every deal the document holds. `known` names the projects of the
   * deals already made where this desktop can (a deal is keyed by a hash: a thing it cannot name counts in the deck's
   * rounds and among the last seven dealt, never as a project neighbour). */
  async #deal(
    owed: readonly DealSubject[],
    known: readonly DealSubject[],
  ): Promise<{ written: number; full: number }> {
    const sorted = [...owed].sort((a, b) => {
      const ka = appTargetKey(a.target);
      const kb = appTargetKey(b.target);
      return a.at - b.at || (ka < kb ? -1 : ka > kb ? 1 : 0);
    });
    const projectOf = new Map(known.map((one) => [dealtIconKey(one.target), one.project]));
    const placed: Placed[] = [...this.#deals.entries()]
      .sort(([ka, a], [kb, b]) => a.at - b.at || (ka < kb ? -1 : ka > kb ? 1 : 0))
      .flatMap(([key, deal]) => {
        const one = placedOf(deal, projectOf.get(key));
        return one === undefined ? [] : [one];
      });
    const at = this.#now();
    const writes: { key: string; deal: DealtIconDeal }[] = [];
    for (const subject of sorted) {
      const dealt = dealOne(
        { key: appTargetKey(subject.target), project: subject.project },
        placed,
      );
      const one = placedOf(dealt, subject.project);
      if (one !== undefined) placed.push(one);
      writes.push({ key: dealtIconKey(subject.target), deal: { ...dealt, at } });
    }
    const result = await this.#opts.settings.setDealt(writes, "fieldd");
    if (result.full > 0 && !this.#saidFull) {
      this.#saidFull = true;
      this.#log.warn(
        "fieldd.dealt_icons.full",
        "The deals are at their bound; a new thing keeps today's icon",
        { notDealt: result.full },
      );
    }
    this.#deals = this.#opts.settings.dealtIconsNow();
    if (result.written > 0) this.#tell();
    return result;
  }

  /** An app whose picture stood linked before this boot (or before its deal changed) counts as served once every
   * size stands in its folder: read for each app this desktop holds that is not known served yet. */
  #readServed(apps: readonly DealSubject[]): void {
    let changed = false;
    for (const app of apps) {
      const deal = this.#deals.get(dealtIconKey(app.target));
      if (deal === undefined) continue;
      const variant = dealtIconVariant(this.#faceOf(app.target, deal));
      const id = app.target.artifactId;
      if (this.#served.get(id) === variant) continue;
      if (this.#whole(join(this.#iconsDir(id), variant))) {
        this.#served.set(id, variant);
        changed = true;
      }
    }
    if (changed) this.#tell();
  }

  /** Link, or draw and then link, the next app's picture this desktop does not serve yet: one drawing at a time. */
  #queueDraws(apps: readonly DealSubject[]): void {
    if (this.#drawing || this.#disposed) return;
    for (const app of apps) {
      const deal = this.#deals.get(dealtIconKey(app.target));
      if (deal === undefined) continue;
      const face = this.#faceOf(app.target, deal);
      const variant = dealtIconVariant(face);
      const id = app.target.artifactId;
      if (this.#served.get(id) === variant) continue;
      // the app's preview folder is its artifact service's to make; until it stands there is nowhere to link
      if (!this.#isDir(join(this.#previewsRoot, id))) continue;
      if (this.#whole(join(this.#drawnRoot, variant))) {
        this.#linkOrLog(id, variant);
        continue;
      }
      if (!this.#opts.drawAvailable() || this.#waiting()) return;
      this.#drawing = true;
      void this.#drawOne(face, id).finally(() => {
        this.#drawing = false;
        this.reconsider();
      });
      return;
    }
  }

  /** After a failed drawing, whether the retry is still owed: it schedules the pass that ends the wait. */
  #waiting(): boolean {
    if (this.#failedAt === null) return false;
    const wait = this.#failedAt + (this.#opts.retryMs ?? DEALT_ICON.DRAW_RETRY_MS) - this.#now();
    if (wait <= 0) return false;
    this.#retryIn(wait);
    return true;
  }

  async #drawOne(face: DealtIconFace, artifactId: string): Promise<void> {
    const variant = dealtIconVariant(face);
    try {
      const answer = await this.#opts.draw({ face, set: "served" });
      if (answer.engine !== DEALT_ICON.ENGINE) {
        throw new Error(`the shell drew engine ${answer.engine}, not ${DEALT_ICON.ENGINE}`);
      }
      this.#failedAt = null;
      this.#linkOrLog(artifactId, variant);
    } catch (error) {
      this.#failedAt = this.#now();
      this.#log.warn("fieldd.dealt_icons.draw_failed", "A dealt icon was not drawn", {
        variant,
        error: error instanceof Error ? error.message.slice(0, 200) : String(error),
      });
    }
  }

  #linkOrLog(artifactId: string, variant: string): void {
    try {
      this.#link(artifactId, variant);
      this.#served.set(artifactId, variant);
      this.#tell();
    } catch (error) {
      this.#log.warn("fieldd.dealt_icons.link_failed", "A dealt icon was not linked", {
        variant,
        error: error instanceof Error ? error.message.slice(0, 200) : String(error),
      });
    }
  }

  /** Hard-link every served size of one picture from main's folder into the app's preview folder, each through a
   * dot-temp and a rename, so its listener never serves half a picture and nothing reads the bytes. Each link must be
   * the very file main wrote: a symlink, or a file swapped in meanwhile, is refused (EL7). */
  #link(artifactId: string, variant: string): void {
    const from = join(this.#drawnRoot, variant);
    const to = join(this.#iconsDir(artifactId), variant);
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

  /** `previews/<artifactId>/icons/v<ENGINE>/`: the folder an app's listener serves its picture from. */
  #iconsDir(artifactId: string): string {
    return join(this.#previewsRoot, artifactId, DEALT_ICON.DIR, `v${DEALT_ICON.ENGINE}`);
  }

  /** Every served size stands in `dir` as a regular file. */
  #whole(dir: string): boolean {
    return DEALT_ICON.SIZES.every((px) => {
      try {
        return lstatSync(join(dir, `${px}.png`)).isFile();
      } catch {
        return false;
      }
    });
  }

  #isDir(path: string): boolean {
    try {
      return lstatSync(path).isDirectory();
    } catch {
      return false;
    }
  }

  #faceOf(target: AppDealTarget, deal: DealtIconDeal): DealtIconFace {
    const glyph = DealtIconGlyph.safeParse(
      dealtIconGlyphOf(this.#opts.iconWordOf?.(target.artifactId)),
    );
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
