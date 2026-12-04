import {
  APP_INSTALL_PAGE_STATE,
  type AppInstallRef,
  type AppTarget,
  type ArtifactMarkTarget,
  ArtifactVersionDropResult,
  ArtifactVersionsResult,
  appOpenedMark,
  appTargetKey,
  ShareBoard,
  ShareView,
} from "@vibefield/contracts";
import { windowShareOf } from "./app-window-policy";
import {
  type AppWindowBoardShare,
  type AppWindowPorts,
  type AppWindowThing,
  PAGE_INSTALL_REFUSED,
} from "./app-windows";
import type { InstalledApps } from "./installed-apps";

// IN-2 wiring (2026-12-04) — the app's window's ports on the doors the other slices made, apart from Electron so the
// mapping is tested without it:
//  - Install as App (IN-3/IN-4): main's own door, `InstalledApps` (read at each use: it starts after the window may),
//    asked about an app alone: a page is never installed as an app (AP-7b, 2026-12-04), so a page's state and its acts
//    are answered here and the installer never hears of it;
//  - Share (PB-2): fieldd's `artifact.share.state` / `.open` / `.close {target, device}`, and the board
//    `artifact.share.subscribe` this desktop's windows follow (`shareBoardOf`);
//  - the versions (PB-1): `artifact.versions {artifactId, device}`, `artifact.version.show` / `.drop` (this desktop's);
//  - the star and Recent (AP-3): `artifact.mark {target, kept}`, and `appOpenedMark(target)` for an open the home did not
//    make itself.
// Every fieldd call is main's own connection (the shell-main principal on loopback): `ask`. A page's target carries
// its desktop to the mark door (`ArtifactMarkTarget`'s `device`), so a page two desktops hold is the one this window
// shows.

/** The installer's ref for a window's thing: an app's, or none for a page (AP-7b). */
export function installRefOf(thing: AppWindowThing): AppInstallRef | null {
  return thing.target.kind === "app" ? { target: thing.target, title: thing.title } : null;
}

/** One request on main's own fieldd connection. */
export type AppWindowAsk = (method: string, params: unknown) => Promise<unknown>;

/** The mark door's target for this window's thing: a page says which desktop's copy. */
export function markTargetOf(target: AppTarget, device: string): ArtifactMarkTarget {
  return target.kind === "page" ? { kind: "page", appId: target.appId, device } : target;
}

export function appWindowPortsOver(opts: {
  ask: AppWindowAsk;
  installed: () => InstalledApps;
}): AppWindowPorts {
  const { ask } = opts;
  const share = async (method: string, target: AppTarget, device: string) =>
    windowShareOf(ShareView.parse(await ask(method, { target, device })));
  return {
    openInstalled: async (thing) => {
      const ref = installRefOf(thing);
      return ref === null ? false : opts.installed().openInstalled(ref);
    },
    installState: (thing) => {
      const ref = installRefOf(thing);
      return ref === null ? APP_INSTALL_PAGE_STATE : opts.installed().state(ref);
    },
    installApp: async (thing) => {
      const ref = installRefOf(thing);
      return ref === null ? PAGE_INSTALL_REFUSED : opts.installed().installApp(ref);
    },
    removeApp: async (thing) => {
      const ref = installRefOf(thing);
      return ref === null ? PAGE_INSTALL_REFUSED : opts.installed().removeApp(ref);
    },
    shareState: (target, device) => share("artifact.share.state", target, device),
    shareOpen: (target, device) => share("artifact.share.open", target, device),
    shareClose: (target, device) => share("artifact.share.close", target, device),
    versions: async (artifactId, device) => {
      const answer = ArtifactVersionsResult.parse(
        await ask("artifact.versions", { artifactId, device }),
      );
      return { current: answer.current, versions: answer.versions };
    },
    versionShow: async (artifactId, version) => {
      await ask("artifact.version.show", { artifactId, version });
    },
    versionDrop: async (artifactId, version) =>
      ArtifactVersionDropResult.parse(await ask("artifact.version.drop", { artifactId, version }))
        .dropped,
    favorite: async (target, device, on) => {
      await ask("artifact.mark", { target: markTargetOf(target, device), kept: on });
    },
    opened: async (target, device) => {
      const mark = appOpenedMark(markTargetOf(target, device));
      await ask(mark.method, mark.params);
    },
  };
}

/** `artifact.share.subscribe`'s value as the windows read it: each share by its thing's key. A value this build cannot
 * read is no board (undefined), never an empty one: an empty one would stop every window's share. */
export function shareBoardOf(raw: unknown): AppWindowBoardShare[] | undefined {
  const board = ShareBoard.safeParse(raw);
  if (!board.success) return undefined;
  return board.data.shares.map((view) => ({
    key: appTargetKey(view.target),
    share: windowShareOf(view),
  }));
}
