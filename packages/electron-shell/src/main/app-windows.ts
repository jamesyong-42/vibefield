import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  APP_INSTALL_PAGE_STATE,
  APP_WINDOW,
  type AppInstallResult,
  type AppInstallState,
  type AppTarget,
  type AppVersion,
  type AppWindowAct,
  AppWindowAct as AppWindowActSchema,
  type AppWindowShare,
  appTargetKey,
  ShellOpenAppWindowParams,
} from "@vibefield/contracts";
import type { Logger } from "@vibefield/logging";
import {
  app,
  BaseWindow,
  type BaseWindowConstructorOptions,
  session as electronSession,
  ipcMain,
  nativeTheme,
  net,
  type Session,
  screen,
  type WebContents,
  WebContentsView,
} from "electron";
import type { PageProxy, PageProxyContents, PageProxyLoginListener } from "./app-page-proxy";
import {
  type AppWindowLive,
  type AppWindowPlace,
  appPartitionOf,
  BoundedBytes,
  bandOf,
  decidePageNavigation,
  frameOf,
  frameViewHeight,
  openingBounds,
  pictureDataUrl,
  readPlaces,
  stripDocumentUrl,
  versionListOf,
  writablePlaces,
} from "./app-window-policy";
import type { ShellMode } from "./modes";
import { assertSecurePreferences, webPreferences } from "./window-policy";

// IN-2 (2026-12-03; AW-D2 (a), AT-D1 (b), IN-D2 (c)) — THE APP'S WINDOW ON THE MAC (DESIGN.md §8 "The app's window";
// contracts `app-window.ts`). Every open of an app or a page on this Mac is a window of its own:
//  - a BaseWindow with the Mac's own lights inset in a strip 38 tall, and two views: the thing's PAGE, sandboxed, with
//    no preload, no node and no reach into VibeField, on its OWN persistent partition (`appPartitionOf`: two never
//    share storage); and over it the STRIP, VibeField's own document (field-app's strip, `app-window.html`) with a
//    narrow preload of its own, transparent wherever it draws nothing;
//  - the page reaches the thing at its real HTTPS address through the page proxy on its partition (DS-9,
//    app-page-proxy.ts), and its partition answers no permission and takes no download: the page reaches nothing
//    beyond itself without the person (IN-D3 (a));
//  - the page stays on its own origin: a link elsewhere asks first ("Open ‹site› in your browser?"), and opens no window
//    of its own (`decidePageNavigation`);
//  - the strip's view grows over the page while a card, ⋯, the versions' sheet, the ask or a face stands, and back;
//  - one window per thing (`appTargetKey`); it remembers its size and place per thing; ⌘W and the red light close it,
//    and its page stays warm for APP_WINDOW.WARM_MS; closing VibeField's own window leaves it; quitting closes it.
// `createAppWindow` is the ONE function a window is made through. It takes the options an installed app's shim adds
// (IN-4: `appShim`). The installer reaches it by `openInShim(target, extra)`: fieldd is asked to reveal the target by
// the doors a window uses today (`reveal`), and its `shell.openAppWindow` makes the window inside the shim.
//
// IN-2 wiring (2026-12-04): the window meets the doors the other slices made, each through `AppWindowPorts` —
// Install as App (IN-3/IN-4's door in main), Share (PB-2's doors in fieldd), the versions (PB-1's), the star and the
// open's record (AP-3's mark door by target) — and the thing's own picture (an app's dealt icon, AP-2; a page's
// preview), fetched through the thing's own partition, bounded, and handed to the strip as bytes.

/** A window's thing as the installer's ports take it: an app or a page, and its title. The installer takes an app
 * alone (AP-7b, 2026-12-04: a page is never installed as an app); its ports answer a page themselves. */
export interface AppWindowThing {
  target: AppTarget;
  title: string;
}

/** What the installer's ports answer for a page's install or removal, asked anyway (AP-7b). */
export const PAGE_INSTALL_REFUSED: AppInstallResult = {
  ok: false,
  refusal: "not-an-app",
  state: APP_INSTALL_PAGE_STATE,
};

/** Where the parts other slices own meet the window. `APP_WINDOW_PORTS_NOT_YET` is each one's honest "not yet". */
export interface AppWindowPorts {
  /** IN-4: an installed app's own tile takes the open first; true when it did. False for a page, always. */
  openInstalled(thing: AppWindowThing): Promise<boolean>;
  /** IN-3: Install as App's state for this thing, and its two acts. A page's state is `unavailable` with `page`, and
   * its acts are refused `not-an-app`, the installer never asked (AP-7b). */
  installState(thing: AppWindowThing): AppInstallState;
  installApp(thing: AppWindowThing): Promise<AppInstallResult>;
  removeApp(thing: AppWindowThing): Promise<AppInstallResult>;
  /** PB-2: Share's state and its two acts, at the desktop that serves the thing. */
  shareState(target: AppTarget, device: string): Promise<AppWindowShare>;
  shareOpen(target: AppTarget, device: string): Promise<AppWindowShare>;
  shareClose(target: AppTarget, device: string): Promise<AppWindowShare>;
  /** PB-1: a published app's versions, and showing or dropping one (on this desktop). */
  versions(
    artifactId: string,
    device: string,
  ): Promise<{ current: number; versions: AppVersion[] }>;
  versionShow(artifactId: string, version: number): Promise<void>;
  versionDrop(artifactId: string, version: number): Promise<boolean>;
  /** AP-3: the star by target, and the record of an open the home did not make itself (Recent). */
  favorite(target: AppTarget, device: string, on: boolean): Promise<void>;
  opened(target: AppTarget, device: string): Promise<void>;
}

/** Every port's "not yet": nothing installed (this build installs nothing), no share door, no versions, no star. */
export const APP_WINDOW_PORTS_NOT_YET: AppWindowPorts = {
  openInstalled: async () => false,
  installState: (thing) =>
    thing.target.kind === "page"
      ? APP_INSTALL_PAGE_STATE
      : { state: "unavailable", reason: "build" },
  installApp: async (thing) =>
    thing.target.kind === "page"
      ? PAGE_INSTALL_REFUSED
      : { ok: false, refusal: "unavailable", state: { state: "unavailable", reason: "build" } },
  removeApp: async (thing) =>
    thing.target.kind === "page"
      ? PAGE_INSTALL_REFUSED
      : { ok: false, refusal: "unavailable", state: { state: "unavailable", reason: "build" } },
  shareState: async () => ({ state: "unready" }),
  shareOpen: async () => ({ state: "unready" }),
  shareClose: async () => ({ state: "unready" }),
  versions: async () => {
    throw new Error("versions-unavailable");
  },
  versionShow: async () => {
    throw new Error("versions-unavailable");
  },
  versionDrop: async () => {
    throw new Error("versions-unavailable");
  },
  favorite: async () => {
    throw new Error("favorite-unavailable");
  },
  opened: async () => {},
};

export interface AppWindowHostOptions {
  mode: ShellMode;
  viteUrl: string;
  /** the strip's own preload (`dist/preload/app-window.cjs`) */
  preloadPath: string;
  pageProxy: PageProxy;
  /** the default browser, through main's one gate (a harness records instead) */
  openExternal(url: string): Promise<void>;
  writeClipboard(text: string): void;
  quit(): void;
  /** where the places are kept (main's own data) */
  placesFile: string;
  /** IN-4's way in: ask fieldd to reveal the target (a page by `artifact.open`, an app by `artifact.reveal`), whose
   * `shell.openAppWindow` then comes back to `open` */
  reveal(target: AppTarget): Promise<void>;
  /** read at each use, so a door that starts after the host (Install as App) is the one asked */
  ports?: () => AppWindowPorts;
  logger: Logger;
}

/** The window as an installer's tile holds it (IN-4): a BrowserWindow's few calls it needs. */
export interface AppWindowHandle {
  isDestroyed(): boolean;
  show(): void;
  focus(): void;
  readonly webContents: { reload(): void };
  once(event: "closed", listener: () => void): void;
}

/** One share as this desktop's board lists it, by the thing's key (`appTargetKey`). */
export interface AppWindowBoardShare {
  key: string;
  share: AppWindowShare;
}

export interface AppWindowHost {
  /** `shell.openAppWindow`: open the thing's window, or bring the open one forward with these facts. */
  open(spec: ShellOpenAppWindowParams): Promise<void>;
  /** THE one function a window for an app is made through; `extra` is what an installed app's shim adds. */
  createAppWindow(
    spec: ShellOpenAppWindowParams,
    extra?: Pick<BaseWindowConstructorOptions, "appShim">,
  ): AppWindowHandle;
  /** IN-4: the target's window, made inside its installed app's shim (a window of it not in the shim closes first).
   * fieldd is asked to reveal it, and the open that comes back is made with `extra`. Null when no open came back in
   * time (the thing is gone, its desktop said no) or the reveal was refused. */
  openInShim(
    target: AppTarget,
    extra: Pick<BaseWindowConstructorOptions, "appShim">,
  ): Promise<AppWindowHandle | null>;
  /** IN-3: an installed copy's state moved (the door's `onChanged`): an open window's ⋯ follows. */
  installChanged(key: string, state: AppInstallState): void;
  /** PB-2: this desktop's board, whole (`artifact.share.subscribe`): its windows' cards and "· Public" follow. A
   * window whose share was opening or on and is no longer listed asks its own desktop again (a share stopped
   * elsewhere, or one served by another desktop, which this board never lists). */
  sharesChanged(shares: readonly AppWindowBoardShare[]): void;
  /** Whether these contents are one of the windows' own (the strip or a page): main's backstop leaves them be. */
  owns(contents: WebContents): boolean;
  /** Whether this session is a thing's own partition, guarded here (main's backstop leaves it be). */
  isAppSession(target: Session): boolean;
  /** Quitting: every window closes, warm or not. */
  closeAll(): void;
}

const DEV_LOAD_TRIES = 40;
const DEV_LOAD_WAIT_MS = 500;
const REFUSED_SHOWN_MS = 4_000;
const PLACES_SAVE_MS = 500;
/** How long a shim's ask waits for fieldd's open to come back. */
const SHIM_OPEN_WAIT_MS = 15_000;
/** The isolated world main reads the page's colour in: never the page's own. */
const PAGE_COLOUR_WORLD = 1_017;
const PAGE_COLOUR_READ = `(() => {
  const meta = document.querySelector('meta[name="theme-color"]');
  const theme = meta === null ? "" : String(meta.getAttribute("content") || "");
  if (theme !== "") return theme;
  const body = document.body === null ? "" : getComputedStyle(document.body).backgroundColor;
  if (body !== "" && body !== "rgba(0, 0, 0, 0)" && body !== "transparent") return body;
  return getComputedStyle(document.documentElement).backgroundColor;
})()`;

interface OpenWindow {
  key: string;
  spec: ShellOpenAppWindowParams;
  live: AppWindowLive;
  window: BaseWindow;
  page: WebContentsView;
  strip: WebContentsView;
  overlay: boolean;
  pendingAsk: string | null;
  warmTimer: ReturnType<typeof setTimeout> | null;
  refusedTimer: ReturnType<typeof setTimeout> | null;
  openingTimer: ReturnType<typeof setTimeout> | null;
  stopChallenges: () => void;
  stripReady: boolean;
  /** the handle `createAppWindow` gave out, and whether the window stands in an installed app's shim */
  handle: AppWindowHandle | null;
  inShim: boolean;
  /** the address the picture was last fetched from (each address is fetched once) */
  pictureFrom: string | null;
}

/** The thing as the installer's ports name it (an app or a page: the ports answer a page themselves). */
const refOf = (spec: ShellOpenAppWindowParams): AppWindowThing => ({
  target: spec.target,
  title: spec.title,
});

export function createAppWindowHost(opts: AppWindowHostOptions): AppWindowHost {
  const ports = (): AppWindowPorts => opts.ports?.() ?? APP_WINDOW_PORTS_NOT_YET;
  const log = opts.logger;
  const windows = new Map<string, OpenWindow>();
  const guarded = new WeakSet<Session>();
  let quitting = false;
  /** true while a window's views are being made: Electron says a view's contents are born before they are kept */
  let making = false;
  /** IN-4: a shim waiting for its target's open, by key */
  const shimAsks = new Map<
    string,
    {
      extra: Pick<BaseWindowConstructorOptions, "appShim">;
      settle: (handle: AppWindowHandle | null) => void;
    }
  >();

  // ── places ──
  let places = new Map<string, AppWindowPlace>();
  try {
    places = readPlaces(JSON.parse(readFileSync(opts.placesFile, "utf8")));
  } catch {
    // none kept yet, or unreadable: every app opens at its first size
  }
  let placesTimer: ReturnType<typeof setTimeout> | null = null;
  const savePlaces = (): void => {
    if (placesTimer !== null) return;
    placesTimer = setTimeout(() => {
      placesTimer = null;
      const body = `${JSON.stringify(writablePlaces(places))}\n`;
      const temp = `${opts.placesFile}.tmp`;
      void mkdir(dirname(opts.placesFile), { recursive: true })
        .then(() => writeFile(temp, body, { mode: 0o600 }))
        .then(() => rename(temp, opts.placesFile))
        .catch((error: unknown) =>
          log.warn("desktop.app_window.places_unsaved", "An app window's place was not kept", {
            reason: error instanceof Error ? error.name : "unknown",
          }),
        );
    }, PLACES_SAVE_MS);
  };

  // ── the strip's frame ──
  const send = (w: OpenWindow): void => {
    if (!w.stripReady || w.strip.webContents.isDestroyed()) return;
    w.strip.webContents.send(APP_WINDOW.FRAME_CHANNEL, frameOf(w.spec, w.live));
  };
  const layout = (w: OpenWindow): void => {
    if (w.window.isDestroyed()) return;
    const { width, height } = w.window.getContentBounds();
    w.page.setBounds({
      x: 0,
      y: APP_WINDOW.STRIP_HEIGHT,
      width,
      height: Math.max(0, height - APP_WINDOW.STRIP_HEIGHT),
    });
    w.strip.setBounds({
      x: 0,
      y: 0,
      width,
      height: frameViewHeight(
        {
          overlay: w.overlay,
          ask: w.live.ask !== undefined,
          page: w.live.page,
          refused: w.live.refused !== undefined,
        },
        height,
      ),
    });
  };
  const changed = (w: OpenWindow): void => {
    layout(w);
    send(w);
  };
  const refuse = (w: OpenWindow, what: NonNullable<AppWindowLive["refused"]>): void => {
    w.live.refused = what;
    if (w.refusedTimer !== null) clearTimeout(w.refusedTimer);
    w.refusedTimer = setTimeout(() => {
      w.refusedTimer = null;
      w.live.refused = undefined;
      w.live.installRefusal = undefined;
      changed(w);
    }, REFUSED_SHOWN_MS);
    changed(w);
  };

  // ── the thing's own partition ──
  const partitionSession = (target: AppTarget): Session => {
    const ses = electronSession.fromPartition(appPartitionOf(target), { cache: true });
    if (!guarded.has(ses)) {
      guarded.add(ses);
      // IN-D3 (a): the page reaches nothing beyond itself without the person — no permission, no download
      ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
      ses.setPermissionCheckHandler(() => false);
      ses.on("will-download", (event) => event.preventDefault());
    }
    return ses;
  };

  // ── the thing's picture, fetched through its own partition (the strip's session has no page proxy) ──
  const fetchPicture = (w: OpenWindow): void => {
    const address = w.spec.target.kind === "app" ? w.spec.icon : w.spec.preview;
    if (address === undefined || w.pictureFrom === address) return;
    w.pictureFrom = address;
    let request: Electron.ClientRequest;
    try {
      request = net.request({
        url: address,
        session: w.page.webContents.session,
        redirect: "error",
        useSessionCookies: false,
        credentials: "omit",
      });
    } catch {
      return;
    }
    const bytes = new BoundedBytes(APP_WINDOW.PICTURE_BYTES);
    let finished = false;
    // the proxy's challenge is answered here as on the page: for that proxy alone
    const asContents: PageProxyContents = {
      on: (_event, listener: PageProxyLoginListener) => {
        request.on("login", (authInfo, callback) =>
          listener({ preventDefault() {} }, {}, authInfo, callback),
        );
        return asContents;
      },
      removeListener: () => asContents,
    };
    const stopChallenges = opts.pageProxy.answerChallenges(asContents);
    const timer = setTimeout(() => request.abort(), APP_WINDOW.PICTURE_MS);
    const done = (picture: string | undefined): void => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      stopChallenges();
      if (picture === undefined || w.pictureFrom !== address || w.window.isDestroyed()) return;
      w.live.picture = picture;
      send(w);
    };
    request.on("response", (response) => {
      if (response.statusCode !== 200) {
        done(undefined);
        request.abort();
        return;
      }
      response.on("data", (chunk: Buffer) => {
        if (!bytes.add(chunk)) {
          done(undefined);
          request.abort();
        }
      });
      response.on("end", () => done(pictureDataUrl(bytes.bytes())));
      response.on("error", () => done(undefined));
    });
    request.on("error", () => done(undefined));
    request.on("abort", () => done(undefined));
    request.end();
  };

  // ── the share, asked of the desktop that serves the thing ──
  const readShare = (w: OpenWindow): void => {
    void ports()
      .shareState(w.spec.target, w.spec.device)
      .then(
        (share) => {
          w.live.share = share;
          send(w);
        },
        () => {
          w.live.share = { state: "unready" };
          send(w);
        },
      );
  };

  // ── loading the page through the proxy ──
  const load = async (w: OpenWindow): Promise<void> => {
    const ses = w.page.webContents.session;
    w.live.page = "opening";
    w.live.band = undefined;
    if (w.openingTimer !== null) clearTimeout(w.openingTimer);
    // the face says "Opening on ‹desktop›…" only when the page is late
    w.openingTimer = setTimeout(() => {
      w.openingTimer = null;
      if (w.live.page === "opening") changed(w);
    }, APP_WINDOW.OPENING_FACE_MS);
    const applied = await opts.pageProxy.apply(ses);
    if (applied.state === "unavailable") {
      w.live.page = "offline";
      changed(w);
      return;
    }
    if (w.page.webContents.isDestroyed()) return;
    fetchPicture(w);
    w.page.webContents.loadURL(w.spec.url).catch(() => {
      // did-fail-load says it
    });
  };

  const readBand = (w: OpenWindow): void => {
    const contents = w.page.webContents;
    if (contents.isDestroyed()) return;
    contents
      .executeJavaScriptInIsolatedWorld(PAGE_COLOUR_WORLD, [{ code: PAGE_COLOUR_READ }])
      .then((raw: unknown) => {
        const band = bandOf(typeof raw === "string" ? raw : null);
        if (band === undefined || w.live.band !== undefined) return;
        w.live.band = band;
        send(w);
      })
      .catch(() => {
        // a page that went away before it answered: the strip keeps the window's ground
      });
  };

  // ── chords: ⌘W closes, ⌘R reloads, ⌘Q quits, above the page and the strip alike ──
  const chords = (w: OpenWindow, contents: WebContents): void => {
    contents.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown" || !input.meta || input.control || input.alt) return;
      const key = input.key.toLowerCase();
      if (key !== "w" && key !== "r" && key !== "q") return;
      event.preventDefault();
      if (input.isAutoRepeat) return;
      if (key === "w") w.window.close();
      else if (key === "r") void act(w, { act: "reload" });
      else opts.quit();
    });
  };

  const guardPage = (w: OpenWindow): void => {
    const contents = w.page.webContents;
    const ask = (url: string, host: string): void => {
      if (w.live.ask !== undefined) return; // one ask at a time
      w.pendingAsk = url;
      w.live.ask = { host };
      changed(w);
    };
    contents.on("will-navigate", (event) => {
      if (!event.isMainFrame) return;
      const decision = decidePageNavigation(w.spec.url, event.url);
      if (decision.kind === "stay") return;
      event.preventDefault();
      if (decision.kind === "ask") ask(decision.url, decision.host);
    });
    contents.on("will-redirect", (event) => {
      if (!event.isMainFrame) return;
      const decision = decidePageNavigation(w.spec.url, event.url);
      if (decision.kind === "stay") return;
      event.preventDefault();
      if (decision.kind === "ask") ask(decision.url, decision.host);
    });
    contents.setWindowOpenHandler(({ url }) => {
      const decision = decidePageNavigation(w.spec.url, url);
      if (decision.kind === "ask") ask(decision.url, decision.host);
      return { action: "deny" };
    });
    contents.on("will-attach-webview", (event) => event.preventDefault());
    w.stopChallenges = opts.pageProxy.answerChallenges(contents);
    contents.on("did-fail-load", (_event, errorCode, _description, _url, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return; // -3: aborted by a newer load of the same page
      w.live.page = "unreachable";
      changed(w);
    });
    contents.on("did-finish-load", () => {
      if (w.live.page === "unreachable" || w.live.page === "offline") return;
      w.live.page = "shown";
      changed(w);
      readBand(w);
    });
    contents.on("did-change-theme-color", (_event, color) => {
      const band = bandOf(color);
      if (band === undefined) return;
      w.live.band = band;
      send(w);
    });
    contents.on("render-process-gone", () => {
      w.live.page = "unreachable";
      changed(w);
    });
    chords(w, contents);
  };

  // ── the versions' sheet (PB-1): a published app's alone ──
  const readVersions = async (w: OpenWindow): Promise<void> => {
    const target = w.spec.target;
    if (target.kind !== "app" || w.spec.published === undefined) return;
    try {
      w.live.versionList = versionListOf(await ports().versions(target.artifactId, w.spec.device));
    } catch {
      w.live.versionList = undefined;
      refuse(w, "versions");
      return;
    }
    send(w);
  };
  const versionAct = async (
    w: OpenWindow,
    version: number,
    run: (artifactId: string) => Promise<unknown>,
    after: () => void,
  ): Promise<void> => {
    const target = w.spec.target;
    const list = w.live.versionList;
    if (target.kind !== "app" || list === undefined || list.busy !== undefined) return;
    w.live.versionList = { ...list, busy: version };
    send(w);
    try {
      await run(target.artifactId);
      after();
    } catch {
      refuse(w, "version");
    }
    if (w.live.versionList !== undefined) {
      const { busy: _busy, ...rest } = w.live.versionList;
      w.live.versionList = rest;
    }
    await readVersions(w);
  };

  // ── a press in the strip ──
  const act = async (w: OpenWindow, a: AppWindowAct): Promise<void> => {
    switch (a.act) {
      case "overlay":
        w.overlay = a.open;
        // the versions' sheet is read when it opens and let go when it closes: a frame stays small
        if (!a.open && w.live.versionList !== undefined) {
          w.live.versionList = undefined;
          send(w);
        }
        layout(w);
        return;
      case "reload":
      case "retry":
        if (w.live.page === "shown" && a.act === "reload") w.page.webContents.reload();
        else await load(w);
        return;
      case "favorite": {
        if (w.spec.favorite === undefined && w.live.favorite === undefined) return;
        const before = w.live.favorite ?? w.spec.favorite?.on ?? false;
        w.live.favorite = a.on;
        send(w);
        try {
          await ports().favorite(w.spec.target, w.spec.device, a.on);
        } catch {
          w.live.favorite = before;
          refuse(w, "favorite");
        }
        return;
      }
      case "browser":
        try {
          await opts.openExternal(w.spec.url);
        } catch {
          refuse(w, "open");
        }
        return;
      case "ask": {
        const url = w.pendingAsk;
        w.pendingAsk = null;
        w.live.ask = undefined;
        changed(w);
        if (a.open && url !== null) {
          try {
            await opts.openExternal(url);
          } catch {
            refuse(w, "open");
          }
        }
        return;
      }
      case "versions":
        await readVersions(w);
        return;
      case "version-show":
        await versionAct(
          w,
          a.version,
          (artifactId) => ports().versionShow(artifactId, a.version),
          // the app's address now serves that version: the page shows it
          () => {
            if (!w.page.webContents.isDestroyed()) w.page.webContents.reload();
          },
        );
        return;
      case "version-drop":
        await versionAct(
          w,
          a.version,
          async (artifactId) => {
            if (!(await ports().versionDrop(artifactId, a.version))) throw new Error("not-dropped");
          },
          () => {},
        );
        return;
      case "install":
      case "remove": {
        // AP-7b: a page's ⋯ offers neither; a press that names one anyway changes nothing
        if (w.spec.target.kind === "page") {
          log.warn(
            "desktop.app_window.page_install_refused",
            "A page is never installed as an app",
          );
          w.live.install = APP_INSTALL_PAGE_STATE;
          send(w);
          return;
        }
        const ref = refOf(w.spec);
        const verb = a.act;
        w.live.install = { state: verb === "install" ? "installing" : "removing" };
        send(w);
        const result = await (verb === "install"
          ? ports().installApp(ref)
          : ports().removeApp(ref)
        ).catch(
          (): AppInstallResult => ({
            ok: false,
            refusal: "failed",
            state: ports().installState(ref),
          }),
        );
        w.live.install = result.state;
        if (!result.ok && result.refusal !== "unavailable" && result.refusal !== "not-an-app") {
          w.live.installRefusal = result.refusal;
          refuse(w, verb);
          return;
        }
        send(w);
        return;
      }
      case "share":
      case "share-stop": {
        const asked = a.act === "share" ? "shareOpen" : "shareClose";
        if (a.act === "share") {
          w.live.share = { state: "opening" };
          send(w);
        }
        try {
          w.live.share = await ports()[asked](w.spec.target, w.spec.device);
        } catch {
          refuse(w, "share");
          readShare(w);
          return;
        }
        send(w);
        return;
      }
      case "share-allow": {
        // Tailscale's own page for allowing this Mac to share, as the share names it (never composed here)
        const enableUrl = w.live.share.enableUrl;
        if (w.live.share.state !== "needs-approval" || enableUrl === undefined) return;
        if (decidePageNavigation(w.spec.url, enableUrl).kind !== "ask") return;
        try {
          await opts.openExternal(enableUrl);
        } catch {
          refuse(w, "open");
        }
        return;
      }
      case "copy-link":
      case "send":
        // Send… hands the link to the Mac's share menu once there is one; until then both copy it
        if (w.live.share.state === "on" && w.live.share.link !== undefined)
          opts.writeClipboard(w.live.share.link);
        return;
    }
  };

  // a quit closes every window, warm or not: a window whose close is kept for warmth would hold the quit back
  app.on("before-quit", () => {
    quitting = true;
  });

  ipcMain.on(APP_WINDOW.ACT_CHANNEL, (event, raw: unknown) => {
    const w = [...windows.values()].find((each) => each.strip.webContents === event.sender);
    if (w === undefined || event.senderFrame !== event.sender.mainFrame) return;
    const parsed = AppWindowActSchema.safeParse(raw);
    if (!parsed.success) return;
    void act(w, parsed.data).catch((error: unknown) =>
      log.warn("desktop.app_window.act_failed", "A press in an app's window did not finish", {
        act: parsed.data.act,
        reason: error instanceof Error ? error.name : "unknown",
      }),
    );
  });

  const loadStrip = async (w: OpenWindow): Promise<void> => {
    const url = stripDocumentUrl(opts.mode, opts.viteUrl);
    const tries = opts.mode === "dev" ? DEV_LOAD_TRIES : 1;
    for (let attempt = 0; attempt < tries; attempt++) {
      try {
        await w.strip.webContents.loadURL(url);
        return;
      } catch (error) {
        if (attempt === tries - 1 || w.strip.webContents.isDestroyed()) throw error;
        await new Promise((resolve) => setTimeout(resolve, DEV_LOAD_WAIT_MS));
      }
    }
  };

  /** AP-3: an open the home did not make itself (a window brought back by its installed app's tile) is recorded for
   * Recent over main's own connection; an open through `artifact.open` or `artifact.reveal` is the home's already. */
  const recordOpened = (w: OpenWindow): void => {
    void ports()
      .opened(w.spec.target, w.spec.device)
      .catch(() => {
        // Recent misses one open; nothing the person sees waits on it
      });
  };

  const createAppWindow: AppWindowHost["createAppWindow"] = (raw, extra) => {
    const spec = ShellOpenAppWindowParams.parse(raw);
    const key = appTargetKey(spec.target);
    const bounds = openingBounds(
      places.get(key),
      screen.getAllDisplays().map((d) => d.workArea),
    );
    const window = new BaseWindow({
      ...bounds,
      minWidth: APP_WINDOW.MIN_WIDTH,
      minHeight: APP_WINDOW.MIN_HEIGHT,
      show: false,
      title: spec.title,
      titleBarStyle: "hiddenInset",
      trafficLightPosition: { x: 14, y: 13 },
      backgroundColor: nativeTheme.shouldUseDarkColors
        ? APP_WINDOW.GROUND_DARK
        : APP_WINDOW.GROUND_LIGHT,
      ...(extra?.appShim !== undefined ? { appShim: extra.appShim } : {}),
    });
    // the partition is guarded BEFORE its first contents exist, so main's backstop sees it as this host's
    const ses = partitionSession(spec.target);
    making = true;
    let page: WebContentsView;
    let strip: WebContentsView;
    try {
      page = new WebContentsView({
        webPreferences: {
          session: ses,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          nodeIntegrationInWorker: false,
          webviewTag: false,
          webSecurity: true,
          allowRunningInsecureContent: false,
          experimentalFeatures: false,
          spellcheck: false,
          safeDialogs: true,
        },
      });
      strip = new WebContentsView({
        webPreferences: assertSecurePreferences(webPreferences(opts.preloadPath)),
      });
    } finally {
      making = false;
    }
    strip.setBackgroundColor("#00000000");
    window.contentView.addChildView(page);
    window.contentView.addChildView(strip);
    const w: OpenWindow = {
      key,
      spec,
      live: {
        page: "opening",
        share: { state: "unready" },
        install: ports().installState(refOf(spec)),
      },
      window,
      page,
      strip,
      overlay: false,
      pendingAsk: null,
      warmTimer: null,
      refusedTimer: null,
      openingTimer: null,
      stopChallenges: () => {},
      stripReady: false,
      handle: null,
      inShim: extra?.appShim !== undefined,
      pictureFrom: null,
    };
    windows.set(key, w);
    guardPage(w);
    chords(w, strip.webContents);
    strip.webContents.on("did-finish-load", () => {
      w.stripReady = true;
      send(w);
    });
    window.on("resize", () => layout(w));
    const remember = (): void => {
      if (window.isDestroyed() || window.isFullScreen()) return;
      const b = window.getBounds();
      places.set(key, { ...b, at: Date.now() });
      savePlaces();
    };
    window.on("resized", remember);
    window.on("moved", remember);
    window.on("close", (event) => {
      // its place is kept at its close too: a size or place set by anything but the person's drag says no "resized"
      remember();
      // a quit, or a window in an installed app's shim (its tile goes with it), closes at once
      if (quitting || w.inShim) return;
      // ⌘W and the red light: the window goes, its page stays warm a while (AW habits)
      event.preventDefault();
      window.hide();
      if (w.warmTimer !== null) clearTimeout(w.warmTimer);
      w.warmTimer = setTimeout(() => {
        w.warmTimer = null;
        destroy(w);
      }, APP_WINDOW.WARM_MS);
    });
    window.once("closed", () => {
      tidy(w);
    });
    layout(w);
    void loadStrip(w).catch((error: unknown) =>
      log.error("desktop.app_window.strip_failed", "An app window's strip did not load", error),
    );
    void load(w);
    readShare(w);
    w.handle = {
      isDestroyed: () => window.isDestroyed(),
      show: () => {
        // the installed app's tile brought it back (IN-4): an open the home did not see
        if (!window.isVisible()) recordOpened(w);
        window.show();
      },
      focus: () => window.focus(),
      webContents: { reload: () => void act(w, { act: "reload" }) },
      once: (_event, listener) => {
        window.once("closed", listener);
      },
    };
    return w.handle;
  };

  const tidy = (w: OpenWindow): void => {
    for (const timer of [w.warmTimer, w.refusedTimer, w.openingTimer])
      if (timer !== null) clearTimeout(timer);
    w.stopChallenges();
    for (const view of [w.page, w.strip])
      if (!view.webContents.isDestroyed()) view.webContents.close();
    if (windows.get(w.key) === w) windows.delete(w.key);
  };
  const destroy = (w: OpenWindow): void => {
    if (!w.window.isDestroyed()) w.window.destroy();
    tidy(w);
  };

  const present = (w: OpenWindow): void => {
    if (w.window.isMinimized()) w.window.restore();
    w.window.show();
    w.window.focus();
  };

  return {
    async open(raw) {
      const spec = ShellOpenAppWindowParams.parse(raw);
      const key = appTargetKey(spec.target);
      const shim = shimAsks.get(key);
      if (shim !== undefined) {
        // IN-4: the open a shim asked for comes back here: its window is made inside the shim
        shimAsks.delete(key);
        const stale = windows.get(key);
        if (stale !== undefined && !stale.inShim) destroy(stale);
        const handle = createAppWindow(spec, shim.extra);
        const made = windows.get(key);
        if (made !== undefined) present(made);
        shim.settle(handle);
        return;
      }
      const open = windows.get(key);
      if (open !== undefined && !open.window.isDestroyed()) {
        if (open.warmTimer !== null) {
          clearTimeout(open.warmTimer);
          open.warmTimer = null;
        }
        const moved = open.spec.url !== spec.url;
        open.spec = spec;
        open.live.favorite = undefined; // the open's fact is the newer
        open.live.install = ports().installState(refOf(spec));
        if (moved || open.live.page === "unreachable" || open.live.page === "offline")
          await load(open);
        else fetchPicture(open);
        readShare(open);
        changed(open);
        present(open);
        return;
      }
      // IN-4: an installed copy takes the open in its own tile, as its door asks (it then comes back by `openInShim`)
      if (
        await ports()
          .openInstalled(refOf(spec))
          .catch(() => false)
      )
        return;
      createAppWindow(spec);
      const made = windows.get(key);
      if (made !== undefined) present(made);
      log.info("desktop.app_window.opened", "An app opened in a window of its own", {
        kind: spec.target.kind,
      });
    },
    createAppWindow,
    openInShim(target, extra) {
      const key = appTargetKey(target);
      const open = windows.get(key);
      const held = open?.inShim === true && !open.window.isDestroyed() ? open.handle : null;
      if (open !== undefined && held !== null) {
        if (open.warmTimer !== null) {
          clearTimeout(open.warmTimer);
          open.warmTimer = null;
        }
        if (!open.window.isVisible()) recordOpened(open);
        present(open);
        return Promise.resolve(held);
      }
      shimAsks.get(key)?.settle(null);
      return new Promise<AppWindowHandle | null>((resolve) => {
        let settled = false;
        const settle = (handle: AppWindowHandle | null): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (shimAsks.get(key)?.settle === settle) shimAsks.delete(key);
          resolve(handle);
        };
        const timer = setTimeout(() => settle(null), SHIM_OPEN_WAIT_MS);
        shimAsks.set(key, { extra, settle });
        opts.reveal(target).catch((error: unknown) => {
          log.warn(
            "desktop.app_window.shim_reveal_refused",
            "An installed app's open was refused",
            {
              kind: target.kind,
              reason: error instanceof Error ? error.name : "unknown",
            },
          );
          settle(null);
        });
      });
    },
    installChanged(key, state) {
      const w = windows.get(key);
      if (w === undefined) return;
      w.live.install = state;
      send(w);
    },
    sharesChanged(shares) {
      const listed = new Map(shares.map((each) => [each.key, each.share]));
      for (const w of windows.values()) {
        const share = listed.get(w.key);
        if (share !== undefined) {
          w.live.share = share;
          send(w);
        } else if (w.live.share.state === "on" || w.live.share.state === "opening") readShare(w);
      }
    },
    owns: (contents) =>
      making ||
      [...windows.values()].some(
        (w) => w.page.webContents === contents || w.strip.webContents === contents,
      ),
    isAppSession: (target) => guarded.has(target),
    closeAll() {
      // destroyed, never asked: no close is kept for warmth, and nothing waits on a page
      for (const w of [...windows.values()]) destroy(w);
      for (const ask of [...shimAsks.values()]) ask.settle(null);
    },
  };
}
