import type { AppInstallRef } from "@vibefield/contracts";

// IN-3 (2026-12-03; the lead's ruling 1, 2026-12-04) — the installer's ports onto other builders' sides, in one file.

/** The thing an installed app stands for (ruling 1, R1 and R2): an `app` (`artifact.*`'s row, by `artifactId`) or a
 * `page` (`index.apps.*`'s row, by `appId`). Publish's `AppTarget` under the same name, declared here until that one
 * is under this branch. */
export type AppTarget = AppInstallRef["target"];

/** A dealt icon's face (builder icons' `DealtIconFace`: the pattern, the palette, the maker's glyph), declared here
 * until icons' contracts are under this branch. */
export interface AppIconFace {
  pattern: string;
  palette: string;
  glyph?: string;
}

/** Builder icons' side of an installed app's icon (ruling 1, R3; IN-1):
 *  - `dealNow`: "deal this target now and answer its face". A page is dealt only when it is installed (never before);
 *    an app answers the deal it already has. Null: no deal can be made now.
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
