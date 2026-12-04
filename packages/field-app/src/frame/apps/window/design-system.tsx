import type { AppWindowAct, AppWindowFrame } from "@vibefield/contracts";
import type { ReactElement } from "react";
import { AppWindowView } from "./AppWindow";

// THE CATALOG'S ADAPTER for the app's window (docs/UI_SYSTEM.md "Catalog fidelity"): the SHIPPING `AppWindowView` over
// a fixture frame per state, its presses going nowhere. The page under the strip is the host's (a view of its own in
// the product), so the stage stands a plain page there; everything VibeField draws in the window is the product's
// own markup and CSS.

export type AppWindowPreviewState =
  | "strip"
  | "band"
  | "card"
  | "shared"
  | "menu"
  | "ask"
  | "opening"
  | "unreachable"
  | "offline"
  | "refused";

export const APP_WINDOW_PREVIEW_STATES: readonly AppWindowPreviewState[] = [
  "strip",
  "band",
  "card",
  "shared",
  "menu",
  "ask",
  "opening",
  "unreachable",
  "offline",
  "refused",
];

/** The fixture: Trip Planner, made by Claude Code on Mac mini, a favorite or not. */
export const APP_WINDOW_FIXTURE: AppWindowFrame = {
  title: "Trip Planner",
  desktop: "Mac mini",
  maker: "Claude Code",
  day: Date.UTC(2026, 11, 1, 12),
  ink: 3,
  favorite: false,
  page: "shown",
  share: { state: "unready" },
  install: "unavailable",
  versions: false,
};

const SHARED_LINK = "https://mac-mini.tail-sample.ts.net/s/k7Pq2x9/";

export function appWindowFixture(state: AppWindowPreviewState): {
  frame: AppWindowFrame;
  overlay?: "card" | "menu" | null;
} {
  const base = APP_WINDOW_FIXTURE;
  switch (state) {
    case "strip":
      return { frame: base };
    case "band":
      return { frame: { ...base, favorite: true, band: { color: "#1d2b5e", ink: "light" } } };
    case "card":
      return { frame: base, overlay: "card" };
    case "shared":
      return {
        frame: {
          ...base,
          favorite: true,
          share: { state: "on", link: SHARED_LINK, code: SHARED_LINK },
        },
        overlay: "card",
      };
    case "menu":
      return { frame: { ...base, install: "available", versions: true }, overlay: "menu" };
    case "ask":
      return { frame: { ...base, ask: { host: "example.com" } } };
    case "opening":
      return { frame: { ...base, page: "opening" } };
    case "unreachable":
      return { frame: { ...base, page: "unreachable" } };
    case "offline":
      return { frame: { ...base, page: "offline" } };
    case "refused":
      return { frame: { ...base, refused: "favorite" } };
  }
}

const nowhere = (_act: AppWindowAct): void => {};

export function AppWindowPreview({ state }: { state: AppWindowPreviewState }): ReactElement {
  const { frame, overlay } = appWindowFixture(state);
  return (
    <div className="vf-ds-appwin-stage">
      <div className="vf-ds-appwin-page" aria-hidden="true" />
      <div className="vf-ds-appwin-frame">
        <AppWindowView frame={frame} act={nowhere} overlay={overlay ?? null} />
      </div>
    </div>
  );
}
