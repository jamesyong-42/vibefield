import { createHash, randomBytes } from "node:crypto";
import { mkdir, open, readFile, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  type AppTarget,
  ArtifactIconDealResult,
  DEALT_ICON,
  type DealtIconFace,
} from "@vibefield/contracts";
import { createNoopLogger, durableRename, type Logger } from "@vibefield/logging";
import { packIcns } from "./icns";
import { type DealtIconPainter, DealtIconPainterError } from "./painter";
import { isSquarePng } from "./png";

// IN-1 (2026-12-03; IN-D1 (a), AT-D2 (a)) — a thing's Mac icon file, from its dealt picture and its glyph: the
// picture on the Mac's own icon grid (the body 824 of 1024, centred, with the lab's macOS shadow; field-app's
// `draw.ts`), at every size macOS asks for, packed by main itself (`icns.ts`). The installer (IN-3) asks for it when
// it installs an app or a page as a Mac app; nothing else does.
//  - `writeFor(target, destPath)` (the lead's ruling 1, R3 and R6, 2026-12-04): the installer names the thing by its
//    `AppTarget`, and the face is asked of fieldd (`artifact.icon.deal`), which deals a page then and there: a page
//    is dealt only when it is installed. A thing fieldd cannot deal has no icon of its own (`not-dealt`): the caller
//    uses its fallback. `write(face, destPath)` writes a face the caller already holds (an app's row's `icon`).
//  - The Mac set is drawn once per picture and kept under LAYOUT.ARTIFACT_DEALT_ICONS_DIR (`<variant>/mac/`); a
//    picture already drawn is packed without a drawing.
//  - The file is written by a dot-temp in the destination's own folder and a rename, so an app never wears half an
//    icon. Its sha256 is answered, for the writer's own record.
// *Amended 2026-12-04 (the person's ruling of that day: a page gets no icon and is never installed as an app; AP-7a):*
// these functions deal and draw an APP alone. Handed a page, `fielddDealer`, `writeFor` and `dealNow` answer no face
// (`not-dealt`, null) without asking fieldd, whose door would refuse it in its own word anyway; the first bullet's
// "which deals a page then and there" no longer holds. The installer's own refusal of a page is AP-7b's.

export type DealtMacIconResult =
  | {
      readonly written: true;
      readonly path: string;
      readonly sha256: string;
      readonly face: DealtIconFace;
    }
  | { readonly written: false; readonly reason: "not-dealt" | "not-drawn" | "unavailable" };

export interface DealtMacIcons {
  /** `face`'s Mac icon file as bytes, its Mac set drawn first when it is not kept yet. */
  pack(
    face: DealtIconFace,
  ): Promise<
    | { readonly packed: true; readonly file: Buffer }
    | { readonly packed: false; readonly reason: "not-drawn" | "unavailable" }
  >;
  /** Write `face`'s Mac icon file at `destPath` (an absolute path the caller owns, ending in `.icns`). */
  write(face: DealtIconFace, destPath: string): Promise<DealtMacIconResult>;
  /** Deal `target` if it is not dealt yet (fieldd's `artifact.icon.deal`), then write its Mac icon file. A page is
   * `not-dealt` at once (AP-7a). */
  writeFor(target: AppTarget, destPath: string): Promise<DealtMacIconResult>;
}

/** What answers a target's face: fieldd's `artifact.icon.deal`, asked through main's client of the moment. */
export type DealtIconDealer = (target: AppTarget) => Promise<DealtIconFace | null>;

/** The dealer main asks: the live client's `artifact.icon.deal`, its answer re-read through the contract. No client,
 * a refusal, or an answer outside the contract is no face (the caller's fallback), never a throw. A page is no face
 * and is never asked (AP-7a: a page wears no icon). */
export function fielddDealer(
  client: () => { request(method: string, params: unknown): Promise<unknown> } | null,
  logger: Logger = createNoopLogger(),
): DealtIconDealer {
  return async (target) => {
    if (target.kind !== "app") return null;
    const live = client();
    if (live === null) return null;
    try {
      const answer = ArtifactIconDealResult.safeParse(
        await live.request("artifact.icon.deal", { target }),
      );
      if (!answer.success) return null;
      const { servedBy: _servedBy, ...face } = answer.data.icon;
      return face;
    } catch (error) {
      logger.info("desktop.dealt_icons.deal_refused", "fieldd dealt no icon for an install", {
        kind: target.kind,
        error: error instanceof Error ? error.name : String(error),
      });
      return null;
    }
  };
}

export function createDealtMacIcons(opts: {
  painter: DealtIconPainter;
  /** how a target's face is asked for (`fielddDealer`); absent, `writeFor` deals nothing */
  deal?: DealtIconDealer;
  logger?: Logger;
  randomId?: () => string;
}): DealtMacIcons {
  const log = opts.logger ?? createNoopLogger();
  const randomId = opts.randomId ?? (() => randomBytes(9).toString("base64url"));
  const icons: DealtMacIcons = {
    async writeFor(target, destPath) {
      // AP-7a: a page wears no icon, and no dealer is asked for one
      if (target.kind !== "app") return { written: false, reason: "not-dealt" };
      const face = (await opts.deal?.(target)) ?? null;
      if (face === null) return { written: false, reason: "not-dealt" };
      return await icons.write(face, destPath);
    },
    async pack(face) {
      if (!opts.painter.drawn(face, "mac")) {
        try {
          await opts.painter.draw(face, "mac");
        } catch (error) {
          const unavailable =
            error instanceof DealtIconPainterError && error.kind === "UNAVAILABLE";
          return { packed: false, reason: unavailable ? "unavailable" : "not-drawn" };
        }
      }
      const dir = opts.painter.folderOf(face, "mac");
      const pngs = new Map<number, Buffer>();
      for (const px of DEALT_ICON.MAC_SIZES) {
        const bytes = await readFile(join(dir, `${px}.png`)).catch(() => null);
        if (bytes === null || !isSquarePng(bytes, px)) {
          log.warn(
            "desktop.dealt_icons.mac_set_unreadable",
            "A kept Mac icon drawing is unreadable",
            { px },
          );
          return { packed: false, reason: "not-drawn" };
        }
        pngs.set(px, bytes);
      }
      return { packed: true, file: packIcns(pngs) };
    },
    async write(face, destPath) {
      if (!destPath.endsWith(".icns")) throw new TypeError("a Mac icon file ends in .icns");
      const packed = await icons.pack(face);
      if (!packed.packed) return { written: false, reason: packed.reason };
      const file = packed.file;
      const folder = dirname(destPath);
      await mkdir(folder, { recursive: true });
      const temp = join(folder, `.${basename(destPath)}.${randomId()}.tmp`);
      try {
        const handle = await open(temp, "wx", 0o644);
        try {
          await handle.writeFile(file);
          await handle.sync();
        } finally {
          await handle.close();
        }
        await durableRename(temp, destPath);
      } catch (error) {
        await rm(temp, { force: true }).catch(() => undefined);
        throw error;
      }
      return {
        written: true,
        path: destPath,
        sha256: createHash("sha256").update(file).digest("hex"),
        face,
      };
    },
  };
  return icons;
}

/** What the installer's port takes (the lead's third slice, 2026-12-04; the installer's `installApp`): two plain
 * functions over fieldd's deal door and main's painter.
 *  - `dealNow(target)`: deal the app now if it has no deal (`artifact.icon.deal`), draw its Mac set, and answer its
 *    face `{pattern, palette, glyph?}`. Null when fieldd deals nothing (no client, a refusal, an app it cannot name):
 *    the installer's fallback icon. A drawing that fails does not unmake the deal: the face is answered, and
 *    `macIcon` tries the drawing again. *Amended 2026-12-04 (AP-7a):* a page target is null at once, never asked of
 *    fieldd: a page wears no icon.
 *  - `macIcon(face)`: the face's Mac icon file (`.icns`) as bytes, drawn once and kept by main. Null when no drawing
 *    could be made (no WebGPU in the drawing window, say) or main is closing. */
export interface DealtIconInstaller {
  dealNow(target: AppTarget): Promise<DealtIconFace | null>;
  macIcon(face: DealtIconFace): Promise<Uint8Array | null>;
}

export function createDealtIconInstaller(opts: {
  painter: DealtIconPainter;
  deal: DealtIconDealer;
  logger?: Logger;
}): DealtIconInstaller {
  const log = opts.logger ?? createNoopLogger();
  const icons = createDealtMacIcons({ painter: opts.painter, deal: opts.deal, logger: log });
  return {
    async dealNow(target) {
      // AP-7a: a page wears no icon, and no dealer is asked for one
      if (target.kind !== "app") return null;
      const face = await opts.deal(target);
      if (face === null) return null;
      if (!opts.painter.drawn(face, "mac")) {
        await opts.painter.draw(face, "mac").catch((error: unknown) => {
          log.info(
            "desktop.dealt_icons.install_draw_failed",
            "A dealt Mac icon was not drawn yet",
            {
              kind: target.kind,
              error: error instanceof DealtIconPainterError ? error.kind : "INTERNAL",
            },
          );
        });
      }
      return face;
    },
    async macIcon(face) {
      const packed = await icons.pack(face);
      return packed.packed ? packed.file : null;
    },
  };
}
