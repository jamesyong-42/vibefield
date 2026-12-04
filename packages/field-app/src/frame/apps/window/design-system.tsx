import type { AppWindowAct, AppWindowFrame } from "@vibefield/contracts";
import type { ReactElement } from "react";
import { AppWindowView } from "./AppWindow";

// THE CATALOG'S ADAPTER for the app's window (docs/UI_SYSTEM.md "Catalog fidelity"): the SHIPPING `AppWindowView` over
// a fixture frame per state, its presses going nowhere. The page under the strip is the host's (a view of its own in
// the product), so the stage stands a plain page there; everything VibeField draws in the window is the product's
// own markup and CSS. IN-2 wiring (2026-12-04): a state per door the window meets — a page's preview on its card,
// each Share state with its words, Install as App's rows, the versions' sheet — over the same view.

export type AppWindowPreviewState =
  | "strip"
  | "band"
  | "card"
  | "page-card"
  | "share-opening"
  | "shared"
  | "share-approval"
  | "share-https"
  | "share-unavailable"
  | "share-stopped"
  | "menu"
  | "menu-installed"
  | "menu-installing"
  | "versions"
  | "versions-reading"
  | "ask"
  | "opening"
  | "unreachable"
  | "offline"
  | "refused"
  | "refused-install";

export const APP_WINDOW_PREVIEW_STATES: readonly AppWindowPreviewState[] = [
  "strip",
  "band",
  "card",
  "page-card",
  "share-opening",
  "shared",
  "share-approval",
  "share-https",
  "share-unavailable",
  "share-stopped",
  "menu",
  "menu-installed",
  "menu-installing",
  "versions",
  "versions-reading",
  "ask",
  "opening",
  "unreachable",
  "offline",
  "refused",
  "refused-install",
];

/** A dealt-looking picture and a page's preview, small, as main would hand them (bytes, never an address). */
const FIXTURE_PICTURE =
  "data:image/png;base64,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";
const FIXTURE_PREVIEW =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAoCAIAAADBrGu+AAAAXklEQVR42u3TMQ2AMBBA0RpBARY6VwYCO1cYC+mKiCaEu77kG3jDL8d5ha4AAAAAACwB5nOHDgAAIB+g1vZ9AJkAJgZYBPQ+/tk2AA8A5Jh4Y4AHAAAAAAAAAACi9AK97ZaVQinQ5QAAAABJRU5ErkJggg==";

/** The fixture: Trip Planner, an app an agent published on Mac mini, with its dealt picture, a favorite or not. */
export const APP_WINDOW_FIXTURE: AppWindowFrame = {
  kind: "app",
  title: "Trip Planner",
  desktop: "Mac mini",
  maker: "Claude Code",
  day: Date.UTC(2026, 11, 1, 12),
  ink: 3,
  picture: FIXTURE_PICTURE,
  favorite: false,
  page: "shown",
  share: { state: "off" },
  install: { state: "available" },
  versions: true,
};

const SHARED_LINK = "https://mac-mini.tail-sample.ts.net/s/k7pq2xzabcdefghijklmnopqrs/";

const VERSIONS: NonNullable<AppWindowFrame["versionList"]> = {
  current: 3,
  rows: [3, 2, 1].map((version) => ({
    version,
    digest: String(version).repeat(64),
    files: 10 + version,
    bytes: 46_000 + version * 1_100,
    publishedAt: Date.UTC(2026, 11, version, 12),
    by: version === 2 ? ("person" as const) : ("agent" as const),
  })),
};

export function appWindowFixture(state: AppWindowPreviewState): {
  frame: AppWindowFrame;
  overlay?: "card" | "menu" | "versions" | null;
} {
  const base = APP_WINDOW_FIXTURE;
  switch (state) {
    case "strip":
      return { frame: base };
    case "band":
      return { frame: { ...base, favorite: true, band: { color: "#1d2b5e", ink: "light" } } };
    case "card":
      return { frame: base, overlay: "card" };
    case "page-card": {
      const { picture: _picture, ...page } = base;
      return {
        // a page is never installed as an app (AP-7b): the installer says so for it
        frame: {
          ...page,
          kind: "page",
          preview: FIXTURE_PREVIEW,
          versions: false,
          install: { state: "unavailable", reason: "page" },
        },
        overlay: "card",
      };
    }
    case "share-opening":
      return { frame: { ...base, share: { state: "opening" } }, overlay: "card" };
    case "shared":
      return {
        frame: {
          ...base,
          favorite: true,
          share: { state: "on", link: SHARED_LINK, code: SHARED_LINK },
        },
        overlay: "card",
      };
    case "share-approval":
      return {
        frame: {
          ...base,
          share: { state: "needs-approval", enableUrl: "https://login.tailscale.com/f/funnel" },
        },
        overlay: "card",
      };
    case "share-https":
      return { frame: { ...base, share: { state: "needs-https" } }, overlay: "card" };
    case "share-unavailable":
      return {
        frame: {
          ...base,
          share: {
            state: "unavailable",
            reason: "control",
            text: "Funnel is not enabled for this tailnet.",
          },
        },
        overlay: "card",
      };
    case "share-stopped":
      return { frame: { ...base, share: { state: "stopped" } }, overlay: "card" };
    case "menu":
      return { frame: base, overlay: "menu" };
    case "menu-installed":
      return {
        frame: { ...base, install: { state: "installed", name: "Trip Planner" } },
        overlay: "menu",
      };
    case "menu-installing":
      return { frame: { ...base, install: { state: "installing" } }, overlay: "menu" };
    case "versions":
      return { frame: { ...base, versionList: VERSIONS }, overlay: "versions" };
    case "versions-reading":
      return { frame: base, overlay: "versions" };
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
    case "refused-install":
      return { frame: { ...base, refused: "install", installRefusal: "name-taken" } };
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
