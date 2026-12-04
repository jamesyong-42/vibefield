import type { AppInstallRef } from "@vibefield/contracts";

// IN-3 (2026-12-03; the lead's ruling 1, 2026-12-04) — the installer's ports onto other builders' sides, in one file.

/** The thing an installed app stands for: an app (`artifact.*`'s row, by `artifactId`). A page is never installed as an
 * app (AP-7b, 2026-12-04). Contracts' `AppInstallTarget`, under the name the installer's modules use. */
export type AppTarget = AppInstallRef["target"];

/** A dealt icon's face (builder icons' `DealtIconFace`: the pattern, the palette, the maker's glyph), declared here
 * until icons' contracts are under this branch. */
export interface AppIconFace {
  pattern: string;
  palette: string;
  glyph?: string;
}

/** Builder icons' side of an installed app's icon (IN-1):
 *  - `dealNow`: "deal this app now and answer its face": the deal it already has, or one made now. Asked of an app
 *    alone (AP-7b: a page is never installed, and never dealt). Null: no deal can be made now.
 *  - `macIcon`: the Mac icon file (`.icns` bytes) drawn from a face, or null when it cannot be drawn.
 * With no face or no drawing the app is written without an icon (macOS's plain app icon) and is re-iconed when one
 * comes (the writer's `sync`). */
export interface AppIconPort {
  dealNow(target: AppTarget): Promise<AppIconFace | null>;
  macIcon(face: AppIconFace): Promise<Uint8Array | null>;
}

/** No deal and no icon file yet: every app is written without an icon. */
export const NO_APP_ICONS: AppIconPort = {
  dealNow: async () => null,
  macIcon: async () => null,
};

/** The face a window's ref carries along (an app's row has its own `icon`), if it reads as one. */
export function faceCarriedBy(ref: AppInstallRef): AppIconFace | null {
  const icon = (ref as { icon?: unknown }).icon;
  if (typeof icon !== "object" || icon === null) return null;
  const { pattern, palette, glyph } = icon as Record<string, unknown>;
  if (typeof pattern !== "string" || typeof palette !== "string") return null;
  return typeof glyph === "string" ? { pattern, palette, glyph } : { pattern, palette };
}
