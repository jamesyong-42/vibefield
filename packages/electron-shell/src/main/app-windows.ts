import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  APP_WINDOW,
  type AppWindowAct,
  AppWindowAct as AppWindowActSchema,
  type AppWindowInstall,
  type AppWindowShare,
  appWindowKey,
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
  type Session,
  screen,
  type WebContents,
  WebContentsView,
} from "electron";
import type { PageProxy } from "./app-page-proxy";
import {
  type AppWindowLive,
  type AppWindowPlace,
  appPartitionOf,
  bandOf,
  decidePageNavigation,
  frameOf,
  frameViewHeight,
  openingBounds,
  readPlaces,
  stripDocumentUrl,
  writablePlaces,
} from "./app-window-policy";
import type { ShellMode } from "./modes";
import { assertSecurePreferences, webPreferences } from "./window-policy";

// IN-2 (2026-12-03; AW-D2 (a), AT-D1 (b), IN-D2 (c)) — THE APP'S WINDOW ON THE MAC (DESIGN.md §8 "The app's window";
// contracts `app-window.ts`). Every open of an app on this Mac is a window of its own:
//  - a BaseWindow with the Mac's own lights inset in a strip 38 tall, and two views: the app's PAGE, sandboxed, with no
//    preload, no node and no reach into VibeField, on the app's OWN persistent partition (`appPartitionOf`: two apps
//    never share storage); and over it the STRIP, VibeField's own document (field-app's strip, `app-window.html`) with
//    a narrow preload of its own, transparent wherever it draws nothing;
//  - the page reaches the app at its real HTTPS address through the page proxy on its partition (DS-9,
//    app-page-proxy.ts), and its partition answers no permission and takes no download: the page reaches nothing
//    beyond itself without the person (IN-D3 (a));
//  - the page stays on its own origin: a link elsewhere asks first ("Open ‹site› in your browser?"), and opens no window
//    of its own (`decidePageNavigation`);
//  - the strip's view grows over the page while a card, ⋯, the ask or a face stands, and back (`frameViewHeight`);
//  - one window per app (`appWindowKey`); it remembers its size and place per app; ⌘W and the red light close it, and
//    its page stays warm for APP_WINDOW.WARM_MS; closing VibeField's own window leaves it; quitting closes it.
// `createAppWindow` is the ONE function a window for an app is made through. It takes the options an installed app's
// shim adds (IN-4: `appShim`). The installer reaches it by `openInShim(target, extra)`: fieldd is asked to reveal the
// target by the doors a window uses today (`reveal`), and its `shell.openAppWindow` makes the window inside the shim.

/** Where the parts other slices own meet the window, each with an honest "not yet" until its door answers here. */
export interface AppWindowPorts {
  /** IN-4 (the installer): an installed app's own tile takes the open first; true when it did. */
  openInstalled(spec: ShellOpenAppWindowParams): Promise<boolean>;
  /** IN-3 (the installer): Install as App…'s state, and the act. */
  installState(spec: ShellOpenAppWindowParams): AppWindowInstall;
  installApp(spec: ShellOpenAppWindowParams): Promise<boolean>;
  /** PB-2 (Publish and Share): Share's state and its two acts. */
  shareState(spec: ShellOpenAppWindowParams): AppWindowShare;
  shareOpen(spec: ShellOpenAppWindowParams): Promise<AppWindowShare>;
  shareClose(spec: ShellOpenAppWindowParams): Promise<AppWindowShare>;
  /** PB-1 (Publish and Share): whether Versions… opens anything, and opening it. */
  versions(spec: ShellOpenAppWindowParams): boolean;
  openVersions(spec: ShellOpenAppWindowParams): void;
  /** A2 (the dealt icons): the app's icon's address, once there is one. */
  iconUrl(spec: ShellOpenAppWindowParams): string | undefined;
}

/** Every port's "not yet": nothing installed, no share door, no versions, the fallback icon. */
export const APP_WINDOW_PORTS_NOT_YET: AppWindowPorts = {
  openInstalled: async () => false,
  installState: () => "unavailable",
  installApp: async () => false,
  shareState: () => ({ state: "unready" }),
  shareOpen: async () => ({ state: "unready" }),
  shareClose: async () => ({ state: "unready" }),
  versions: () => false,
  openVersions: () => {},
  iconUrl: () => undefined,
};

export interface AppWindowHostOptions {
  mode: ShellMode;
  viteUrl: string;
  /** the strip's own preload (`dist/preload/app-window.cjs`) */
  preloadPath: string;
  pageProxy: PageProxy;
  /** Keep's door, renamed the star (AW-D7 (a)): fieldd's `artifact.mark`, asked as the local shell */
  favorite(foldKey: string, on: boolean): Promise<void>;
  /** the default browser, through main's one gate (a harness records instead) */
  openExternal(url: string): Promise<void>;
  writeClipboard(text: string): void;
  quit(): void;
  /** where the places are kept (main's own data) */
  placesFile: string;
  /** IN-4's way in: ask fieldd to reveal the target (a page by `artifact.open`, an app by `artifact.reveal`), whose
   * `shell.openAppWindow` then comes back to `open` */
  reveal(target: ShellOpenAppWindowParams["target"]): Promise<void>;
  ports?: AppWindowPorts;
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

export interface AppWindowHost {
  /** `shell.openAppWindow`: open the app's window, or bring the open one forward with these facts. */
  open(spec: ShellOpenAppWindowParams): Promise<void>;
  /** THE one function a window for an app is made through; `extra` is what an installed app's shim adds. */
  createAppWindow(
    spec: ShellOpenAppWindowParams,
    extra?: Pick<BaseWindowConstructorOptions, "appShim">,
  ): AppWindowHandle;
  /** IN-4: the target's window, made inside its installed app's shim (a window of it not in the shim closes first).
   * fieldd is asked to reveal it, and the open that comes back is made with `extra`. Null when no open came back in
   * time (the app is gone, its desktop said no) or the reveal was refused. */
  openInShim(
    target: ShellOpenAppWindowParams["target"],
    extra: Pick<BaseWindowConstructorOptions, "appShim">,
  ): Promise<AppWindowHandle | null>;
  /** Whether these contents are one of the windows' own (the strip or a page): main's backstop leaves them be. */
  owns(contents: WebContents): boolean;
  /** Whether this session is an app's own partition, guarded here (main's backstop leaves it be). */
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
}

export function createAppWindowHost(opts: AppWindowHostOptions): AppWindowHost {
  const ports = opts.ports ?? APP_WINDOW_PORTS_NOT_YET;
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
      changed(w);
    }, REFUSED_SHOWN_MS);
    changed(w);
  };

  // ── the app's own partition ──
  const partitionSession = (target: ShellOpenAppWindowParams["target"]): Session => {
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

  // ── a press in the strip ──
  const act = async (w: OpenWindow, a: AppWindowAct): Promise<void> => {
    switch (a.act) {
      case "overlay":
        w.overlay = a.open;
        layout(w);
        return;
      case "reload":
      case "retry":
        if (w.live.page === "shown" && a.act === "reload") w.page.webContents.reload();
        else await load(w);
        return;
      case "favorite": {
        const fold = w.spec.favorite;
        if (fold === undefined) return;
        const before = w.live.favorite ?? fold.on;
        w.live.favorite = a.on;
        send(w);
        try {
          await opts.favorite(fold.foldKey, a.on);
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
        if (ports.versions(w.spec)) ports.openVersions(w.spec);
        return;
      case "install":
        w.live.install = "installing";
        send(w);
        if (!(await ports.installApp(w.spec).catch(() => false))) refuse(w, "install");
        w.live.install = ports.installState(w.spec);
        send(w);
        return;
      case "share":
        w.live.share = { state: "opening" };
        send(w);
        w.live.share = await ports.shareOpen(w.spec).catch(() => {
          refuse(w, "share");
          return ports.shareState(w.spec);
        });
        send(w);
        return;
      case "share-stop":
        w.live.share = await ports.shareClose(w.spec).catch(() => ports.shareState(w.spec));
        send(w);
        return;
      case "copy-link":
      case "send":
        // Send… hands the link to the Mac's share menu once Share is live; until then both copy it
        if (w.live.share.state === "on") opts.writeClipboard(w.live.share.link);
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

  const createAppWindow: AppWindowHost["createAppWindow"] = (raw, extra) => {
    const spec = ShellOpenAppWindowParams.parse(raw);
    const key = appWindowKey(spec.target);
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
        share: ports.shareState(spec),
        install: ports.installState(spec),
        versions: ports.versions(spec),
        iconUrl: ports.iconUrl(spec),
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
      inShim: false,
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
    w.handle = {
      isDestroyed: () => window.isDestroyed(),
      show: () => window.show(),
      focus: () => window.focus(),
      webContents: { reload: () => void act(w, { act: "reload" }) },
      once: (_event, listener) => {
        window.once("closed", listener);
      },
    };
    w.inShim = extra?.appShim !== undefined;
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
      const key = appWindowKey(spec.target);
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
        open.live.install = ports.installState(spec);
        if (moved || open.live.page === "unreachable" || open.live.page === "offline")
          await load(open);
        changed(open);
        present(open);
        return;
      }
      if (await ports.openInstalled(spec).catch(() => false)) return;
      createAppWindow(spec);
      const made = windows.get(key);
      if (made !== undefined) present(made);
      log.info("desktop.app_window.opened", "An app opened in a window of its own", {
        kind: spec.target.kind,
      });
    },
    createAppWindow,
    openInShim(target, extra) {
      const key = appWindowKey(target);
      const open = windows.get(key);
      const held = open?.inShim === true && !open.window.isDestroyed() ? open.handle : null;
      if (open !== undefined && held !== null) {
        if (open.warmTimer !== null) {
          clearTimeout(open.warmTimer);
          open.warmTimer = null;
        }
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
