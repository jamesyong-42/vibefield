import { createHash, randomBytes } from "node:crypto";
import { mkdir, open, readFile, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { DEALT_ICON, type DealtIconFace } from "@vibefield/contracts";
import { createNoopLogger, durableRename, type Logger } from "@vibefield/logging";
import { packIcns } from "./icns";
import { type DealtIconPainter, DealtIconPainterError } from "./painter";
import { isSquarePng } from "./png";

// IN-1 (2026-12-03; IN-D1 (a), AT-D2 (a)) — an app's Mac icon file, from its dealt picture and its glyph: the
// picture on the Mac's own icon grid (the body 824 of 1024, centred, with the lab's macOS shadow; field-app's
// `draw.ts`), at every size macOS asks for, packed by main itself (`icns.ts`). The app writer (IN-3) asks for it
// when it writes an app's shim; nothing else does. An app with no deal has no icon of its own: the caller uses its
// fallback.
//  - The Mac set is drawn once per picture and kept under LAYOUT.ARTIFACT_DEALT_ICONS_DIR (`<variant>/mac/`); a
//    picture already drawn is packed without a drawing.
//  - The file is written by a dot-temp in the destination's own folder and a rename, so an app never wears half an
//    icon. Its sha256 is answered, for the writer's own record.

export type DealtMacIconResult =
  | { readonly written: true; readonly path: string; readonly sha256: string }
  | { readonly written: false; readonly reason: "not-drawn" | "unavailable" };

export interface DealtMacIcons {
  /** Write `face`'s Mac icon file at `destPath` (an absolute path the caller owns, ending in `.icns`). */
  write(face: DealtIconFace, destPath: string): Promise<DealtMacIconResult>;
}

export function createDealtMacIcons(opts: {
  painter: DealtIconPainter;
  logger?: Logger;
  randomId?: () => string;
}): DealtMacIcons {
  const log = opts.logger ?? createNoopLogger();
  const randomId = opts.randomId ?? (() => randomBytes(9).toString("base64url"));
  return {
    async write(face, destPath) {
      if (!destPath.endsWith(".icns")) throw new TypeError("a Mac icon file ends in .icns");
      if (!opts.painter.drawn(face, "mac")) {
        try {
          await opts.painter.draw(face, "mac");
        } catch (error) {
          const unavailable =
            error instanceof DealtIconPainterError && error.kind === "UNAVAILABLE";
          return { written: false, reason: unavailable ? "unavailable" : "not-drawn" };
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
            {
              px,
            },
          );
          return { written: false, reason: "not-drawn" };
        }
        pngs.set(px, bytes);
      }
      const file = packIcns(pngs);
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
      };
    },
  };
}
