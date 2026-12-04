import { DEALT_ICON, DEALT_ICON_SETS, DealtIconFace } from "@vibefield/contracts";
import { createDealtIconDrawer, type DealtIconFile } from "./draw";

// AP-2 (2026-12-03) — the drawing document's one door (`electron-shell/src/renderer-host/dealt-icons.html`): Electron
// main loads it in a hidden window of its own and asks `globalThis.__vfDealtIcons.draw({face, set})` through
// `executeJavaScript`. It answers every size of the set as a PNG (base64) and the engine it drew with; main checks
// each before it writes. The document has no preload and no daemon: it draws, and nothing else.

export interface DealtIconDrawAnswer {
  readonly engine: number;
  readonly files: readonly DealtIconFile[];
}

export interface DealtIconDrawHost {
  draw(spec: unknown): Promise<DealtIconDrawAnswer>;
}

declare global {
  // the drawing document's one global, read by main through executeJavaScript
  var __vfDealtIcons: DealtIconDrawHost | undefined;
}

/** Install the door on this document. The drawer is made once; its engine starts at the first drawing. */
export function installDealtIconDrawHost(doc: Document = document): DealtIconDrawHost {
  const drawer = createDealtIconDrawer(doc);
  const host: DealtIconDrawHost = {
    async draw(spec) {
      const { face, set } = (spec ?? {}) as { face?: unknown; set?: unknown };
      const parsed = DealtIconFace.safeParse(face);
      if (!parsed.success || !(DEALT_ICON_SETS as readonly unknown[]).includes(set)) {
        throw new Error("not a dealt icon to draw");
      }
      const files = await drawer.set(parsed.data, set as "served" | "mac");
      return { engine: DEALT_ICON.ENGINE, files };
    },
  };
  globalThis.__vfDealtIcons = host;
  return host;
}
