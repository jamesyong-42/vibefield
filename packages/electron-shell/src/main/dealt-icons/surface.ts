import { APP_ORIGIN } from "../app-origin";
import type { ShellMode } from "../modes";
import { createDealtIconWindow } from "../windows";
import type { DealtIconSurface } from "./painter";

// AP-2 (2026-12-03) — the painter's window on the real Electron: the hidden drawing window (`windows.ts`), loaded with
// the drawing document from the app's own origin in a build, or from the dev server in dev.

const DEALT_ICONS_DOCUMENT = "/dealt-icons.html";

/** The drawing document's URL: the app's own origin in a build, the dev server in dev. */
export function dealtIconsDocumentUrl(mode: ShellMode, viteUrl: string): string {
  return mode === "dev"
    ? new URL(DEALT_ICONS_DOCUMENT, viteUrl).href
    : `${APP_ORIGIN}${DEALT_ICONS_DOCUMENT}`;
}

export async function openDealtIconSurface(url: string): Promise<DealtIconSurface> {
  const window = createDealtIconWindow();
  try {
    await window.loadURL(url);
  } catch (error) {
    if (!window.isDestroyed()) window.destroy();
    throw error;
  }
  return {
    run: (script) => {
      if (window.isDestroyed()) return Promise.reject(new Error("the drawing window is gone"));
      return window.webContents.executeJavaScript(script, false);
    },
    destroy: () => {
      if (!window.isDestroyed()) window.destroy();
    },
  };
}
