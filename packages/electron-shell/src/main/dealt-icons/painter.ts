import { randomBytes } from "node:crypto";
import { lstatSync } from "node:fs";
import { mkdir, open, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  DEALT_ICON,
  type DealtIconFace,
  DealtIconFace as DealtIconFaceSchema,
  dealtIconVariant,
  LAYOUT,
} from "@vibefield/contracts";
import { createNoopLogger, durableRename, type Logger } from "@vibefield/logging";
import { isSquarePng } from "./png";

// AP-2 (2026-12-03) and IN-1 — main's painter of dealt icons (DESIGN.md §8 "The dealt icon"). The picture is drawn by
// the lab's own engine, which needs WebGPU, so main draws it in a hidden window of its own that loads the app's
// drawing document (`dealt-icons.html`, field-app's `dealt-icons/host.ts`): the window answers each size as a PNG,
// main checks every one is a PNG of exactly its size, and writes them under LAYOUT.ARTIFACT_DEALT_ICONS_DIR, each by a
// dot-temp and a rename, so a reader never meets half a picture. fieldd then links the served set where the previews
// serve serves it; the Mac set stays main's, for the Mac icon file (`mac-icon.ts`).
//  - One drawing at a time. The window is made for the first and closed when no drawing has come for a moment, so no
//    hidden window outlives the work.
//  - A drawing that fails, overruns DEALT_ICON.DRAW_DEADLINE_MS or is cancelled closes the window (the next one
//    starts clean) and writes nothing it had not finished; the asker says so in its own words.
//  - The document is the app's own, on the app's own origin and content policy: no page an agent wrote is loaded
//    here, and the window holds no preload, no token and no door.

/** A hidden window that has loaded the drawing document. */
export interface DealtIconSurface {
  /** Run one script in the document and answer its value (`webContents.executeJavaScript`). */
  run(script: string): Promise<unknown>;
  destroy(): void;
}

export interface DealtIconPainterOptions {
  /** `users/<fuid>/` */
  dataDir: string;
  /** make the hidden window and load the drawing document */
  open(): Promise<DealtIconSurface>;
  /** how long the window stays open after its last drawing (default 3 s) */
  lingerMs?: number;
  /** DEALT_ICON.DRAW_DEADLINE_MS unless a test shortens it */
  deadlineMs?: number;
  randomId?: () => string;
  logger?: Logger;
}

export class DealtIconPainterError extends Error {
  constructor(
    readonly kind: "UNAVAILABLE" | "TIMEOUT" | "INTERNAL",
    message: string,
  ) {
    super(message);
    this.name = "DealtIconPainterError";
  }
}

export type DealtIconSet = "served" | "mac";

const MAX_PNG_BYTES = 16 * 1024 * 1024;

export class DealtIconPainter {
  readonly #root: string;
  readonly #opts: DealtIconPainterOptions;
  readonly #log: Logger;
  readonly #randomId: () => string;
  #surface: Promise<DealtIconSurface> | null = null;
  #linger: ReturnType<typeof setTimeout> | null = null;
  #tail: Promise<unknown> = Promise.resolve();
  #disposed = false;

  constructor(options: DealtIconPainterOptions) {
    this.#opts = options;
    this.#root = join(options.dataDir, ...LAYOUT.ARTIFACT_DEALT_ICONS_DIR, `v${DEALT_ICON.ENGINE}`);
    this.#log = options.logger ?? createNoopLogger();
    this.#randomId = options.randomId ?? (() => randomBytes(9).toString("base64url"));
  }

  /** Where one set of one picture is written: `<variant>/` (served) or `<variant>/mac/`. */
  folderOf(face: DealtIconFace, set: DealtIconSet): string {
    const dir = join(this.#root, dealtIconVariant(face));
    return set === "mac" ? join(dir, "mac") : dir;
  }

  /** The sizes one set holds. */
  static sizesOf(set: DealtIconSet): readonly number[] {
    return set === "served" ? DEALT_ICON.SIZES : DEALT_ICON.MAC_SIZES;
  }

  /** Every file of the set stands on disk (a regular file each). */
  drawn(face: DealtIconFace, set: DealtIconSet): boolean {
    const dir = this.folderOf(face, set);
    return DealtIconPainter.sizesOf(set).every((px) => {
      try {
        return lstatSync(join(dir, `${px}.png`)).isFile();
      } catch {
        return false;
      }
    });
  }

  /** Draw one set of one picture and write it; one drawing at a time. */
  draw(
    face: DealtIconFace,
    set: DealtIconSet,
    signal?: AbortSignal,
  ): Promise<{ files: number; engine: number }> {
    const run = this.#tail.then(() => this.#drawNow(face, set, signal));
    this.#tail = run.catch(() => undefined);
    return run;
  }

  dispose(): void {
    this.#disposed = true;
    this.#close();
  }

  async #drawNow(
    rawFace: DealtIconFace,
    set: DealtIconSet,
    signal: AbortSignal | undefined,
  ): Promise<{ files: number; engine: number }> {
    if (this.#disposed) throw new DealtIconPainterError("UNAVAILABLE", "main is closing");
    if (signal?.aborted === true)
      throw new DealtIconPainterError("TIMEOUT", "the drawing was cancelled");
    const face = DealtIconFaceSchema.parse(rawFace);
    if (this.#linger !== null) clearTimeout(this.#linger);
    this.#linger = null;
    let files: { px: number; bytes: Buffer }[];
    try {
      const surface = await this.#surfaceNow();
      const spec = JSON.stringify({
        face: {
          pattern: face.pattern,
          palette: face.palette,
          ...(face.glyph !== undefined ? { glyph: face.glyph } : {}),
        },
        set,
      });
      const answer = await this.#bounded(
        surface.run(
          `globalThis.__vfDealtIcons === undefined ? null : globalThis.__vfDealtIcons.draw(${spec})`,
        ),
        signal,
      );
      files = readAnswer(answer, set);
    } catch (error) {
      this.#close();
      if (error instanceof DealtIconPainterError) throw error;
      this.#log.warn("desktop.dealt_icons.draw_failed", "A dealt icon was not drawn", {
        variant: dealtIconVariant(face),
        set,
        error: error instanceof Error ? error.message.slice(0, 200) : String(error),
      });
      throw new DealtIconPainterError("INTERNAL", "the drawing window drew nothing usable");
    }
    await this.#write(this.folderOf(face, set), files);
    this.#scheduleClose();
    return { files: files.length, engine: DEALT_ICON.ENGINE };
  }

  #surfaceNow(): Promise<DealtIconSurface> {
    this.#surface ??= this.#opts.open().catch((error: unknown) => {
      this.#surface = null;
      throw error;
    });
    return this.#surface;
  }

  async #bounded<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
    const ms = this.#opts.deadlineMs ?? DEALT_ICON.DRAW_DEADLINE_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    const stop = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new DealtIconPainterError("TIMEOUT", "the drawing overran its deadline")),
        ms,
      );
      onAbort = () => reject(new DealtIconPainterError("TIMEOUT", "the drawing was cancelled"));
      signal?.addEventListener("abort", onAbort, { once: true });
    });
    try {
      return await Promise.race([work, stop]);
    } finally {
      clearTimeout(timer);
      if (onAbort !== undefined) signal?.removeEventListener("abort", onAbort);
    }
  }

  async #write(dir: string, files: readonly { px: number; bytes: Buffer }[]): Promise<void> {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    for (const { px, bytes } of files) {
      const target = join(dir, `${px}.png`);
      const temp = join(dir, `.${px}.png.${this.#randomId()}.tmp`);
      try {
        const handle = await open(temp, "wx", 0o600);
        try {
          await handle.writeFile(bytes);
          await handle.sync();
        } finally {
          await handle.close();
        }
        await durableRename(temp, target);
      } catch (error) {
        await rm(temp, { force: true }).catch(() => undefined);
        throw error;
      }
    }
  }

  #scheduleClose(): void {
    if (this.#linger !== null) clearTimeout(this.#linger);
    this.#linger = setTimeout(() => {
      this.#linger = null;
      this.#close();
    }, this.#opts.lingerMs ?? 3_000);
    this.#linger.unref?.();
  }

  #close(): void {
    if (this.#linger !== null) clearTimeout(this.#linger);
    this.#linger = null;
    const surface = this.#surface;
    this.#surface = null;
    void surface
      ?.then((s) => {
        try {
          s.destroy();
        } catch {
          // already gone
        }
      })
      .catch(() => undefined);
  }
}

/** The document's answer, held to the set: the engine this build draws, then exactly the set's sizes in order, each
 * a PNG of exactly its pixels and of bounded size. Anything else is no answer. */
function readAnswer(answer: unknown, set: DealtIconSet): { px: number; bytes: Buffer }[] {
  if (answer === null || typeof answer !== "object")
    throw new Error("the drawing document is not ready");
  const { engine, files } = answer as { engine?: unknown; files?: unknown };
  if (engine !== DEALT_ICON.ENGINE)
    throw new Error(`the drawing document draws engine ${String(engine)}`);
  const sizes = DealtIconPainter.sizesOf(set);
  if (!Array.isArray(files) || files.length !== sizes.length)
    throw new Error("the drawing document answered another set of sizes");
  return files.map((file: unknown, i) => {
    const px = sizes[i] as number;
    const { px: said, png } = (file ?? {}) as { px?: unknown; png?: unknown };
    if (said !== px || typeof png !== "string" || png.length > (MAX_PNG_BYTES * 4) / 3)
      throw new Error(`the drawing document answered no ${px}px PNG`);
    const bytes = Buffer.from(png, "base64");
    if (!isSquarePng(bytes, px)) throw new Error(`the ${px}px answer is not a ${px}px PNG`);
    return { px, bytes };
  });
}
