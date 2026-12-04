// IN-2 (2026-12-03) — the app's window's rules, pure (main/app-window-policy.ts), and the strip's preload bridge
// (app-window/app-window-bridge.ts): a partition per app, the page held to its own origin, the band and its ink, the
// strip's view over the page only while something of ours stands there, the frame the strip draws, the places kept,
// and a preload that passes only the presses the contract names.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  APP_WINDOW,
  APP_WINDOW_ACTS,
  AppWindowAct,
  AppWindowFrame,
  appTargetKey,
  ShellOpenAppWindowParams,
} from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { AppWindowPreloadBridge } from "../src/app-window/app-window-bridge";
import {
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
  windowShareOf,
  writablePlaces,
} from "../src/main/app-window-policy";

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "..", "contracts", "fixtures", name),
      "utf8",
    ),
  );
const SPEC = ShellOpenAppWindowParams.parse(fixture("shell-open-app-window-params.valid.json"));
const LIVE_SPEC = ShellOpenAppWindowParams.parse(fixture("shell-open-app-window-params.live.json"));

describe("IN-2 — a partition per app", () => {
  it("gives every app and page its own persistent partition, keyed as the installer keys it, naming nothing", () => {
    type Target = ShellOpenAppWindowParams["target"];
    const a: Target = { kind: "page", appId: "a".repeat(64) };
    const b: Target = { kind: "page", appId: "b".repeat(64) };
    const app: Target = { kind: "app", artifactId: "01JF3Q8Z5X7Y9V2K4M6N8P0R2T" };
    expect([a, app].map(appTargetKey)).toEqual([
      `page:${"a".repeat(64)}`,
      "app:01JF3Q8Z5X7Y9V2K4M6N8P0R2T",
    ]);
    const names = [a, b, app].map(appPartitionOf);
    expect(new Set(names).size).toBe(3);
    for (const name of names) {
      expect(name.startsWith(APP_WINDOW.PARTITION_PREFIX)).toBe(true);
      expect(name).toMatch(/^persist:vf-app-[0-9a-f]{32}$/);
      expect(name).not.toContain("01JF3Q8Z5X7Y9V2K4M6N8P0R2T");
    }
    expect(appPartitionOf({ ...a })).toBe(names[0]);
  });
});

describe("IN-2 — the page stays on its own origin; a link out asks first", () => {
  const app = SPEC.url;
  it.each([
    [`${app}trip/day-2`, "stay"],
    [`${app}?q=1#top`, "stay"],
    ["https://example.com/menu", "ask"],
    ["http://example.com/", "ask"],
    ["https://other.tail-sample.ts.net:14821/", "ask"],
    ["https://mac-mini.tail-sample.ts.net:14822/", "ask"],
    ["file:///etc/passwd", "refuse"],
    ["javascript:alert(1)", "refuse"],
    ["vibefield-app://shell/index.html", "refuse"],
    ["https://user:pass@example.com/", "refuse"],
    ["not a url", "refuse"],
  ])("%s → %s", (target, kind) => {
    expect(decidePageNavigation(app, target).kind).toBe(kind);
  });

  it("names the host the ask says", () => {
    expect(decidePageNavigation(app, "https://www.example.com/a?b")).toEqual({
      kind: "ask",
      url: "https://www.example.com/a?b",
      host: "www.example.com",
    });
  });
});

describe("IN-2 — the band takes the page's colour and the ink that reads on it", () => {
  it.each([
    ["#1D2B5E", { color: "#1d2b5e", ink: "light" }],
    ["#fff", { color: "#ffffff", ink: "dark" }],
    ["rgb(255, 214, 10)", { color: "#ffd60a", ink: "dark" }],
    ["rgba(28, 28, 30, 1)", { color: "#1c1c1e", ink: "light" }],
    ["rgb(10 20 30)", { color: "#0a141e", ink: "light" }],
  ])("%s", (raw, band) => {
    expect(bandOf(raw)).toEqual(band);
  });

  it.each([
    "rgba(0, 0, 0, 0)",
    "transparent",
    "rgba(255, 255, 255, 0.5)",
    "red",
    "rgb(300, 0, 0)",
    "",
    null,
  ])("%s is no band: the strip keeps the window's ground", (raw) => {
    expect(bandOf(raw)).toBeUndefined();
  });
});

describe("IN-2 — the strip's view over the page", () => {
  it("is the strip alone while the page is shown and nothing of ours stands over it", () => {
    const base = { overlay: false, ask: false, page: "shown" as const, refused: false };
    expect(frameViewHeight(base, 720)).toBe(APP_WINDOW.STRIP_HEIGHT);
    expect(frameViewHeight({ ...base, overlay: true }, 720)).toBe(720);
    expect(frameViewHeight({ ...base, ask: true }, 720)).toBe(720);
    expect(frameViewHeight({ ...base, page: "opening" }, 720)).toBe(720);
    expect(frameViewHeight({ ...base, page: "unreachable" }, 720)).toBe(720);
    expect(frameViewHeight({ ...base, refused: true }, 720)).toBe(APP_WINDOW.STRIP_HEIGHT + 56);
  });
});

describe("IN-2 — the frame the strip draws", () => {
  const live = {
    page: "shown" as const,
    share: { state: "off" as const },
    install: { state: "available" as const },
  };
  it("joins the open's facts and what the window knows, in the contract's shape", () => {
    const frame = frameOf(SPEC, {
      ...live,
      band: { color: "#1d2b5e", ink: "light" },
      picture: "data:image/png;base64,iVBORw0KGgo=",
    });
    expect(AppWindowFrame.parse(frame)).toEqual({
      kind: "page",
      title: "Trip Planner",
      desktop: "Mac mini",
      maker: "Claude Code",
      day: SPEC.day,
      ink: 3,
      // a page's picture is its preview, for its card (R6); it never stands as an icon
      preview: "data:image/png;base64,iVBORw0KGgo=",
      favorite: false,
      page: "shown",
      band: { color: "#1d2b5e", ink: "light" },
      share: { state: "off" },
      install: { state: "available" },
      versions: false,
    });
    expect(JSON.stringify(frame)).not.toContain(SPEC.url);
    expect(JSON.stringify(frame)).not.toContain(String(SPEC.preview));
    // the star the person just pressed is the window's own fact until the next open says the home's
    expect(frameOf(SPEC, { ...live, favorite: true }).favorite).toBe(true);
  });

  it("gives an app its dealt picture and Versions… when it is published, and a page neither", () => {
    const frame = frameOf(LIVE_SPEC, { ...live, picture: "data:image/png;base64,iVBORw0KGgo=" });
    expect(frame.kind).toBe("app");
    expect(frame.picture).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(frame).not.toHaveProperty("preview");
    expect(frame.versions).toBe(true);
    expect(frame.favorite).toBe(true);
    const { published: _published, ...unpublished } = LIVE_SPEC;
    expect(frameOf(unpublished, live).versions).toBe(false);
    expect(frameOf({ ...SPEC, published: { version: 1, versions: 1 } }, live).versions).toBe(false);
  });

  it("draws no star where the open does not say whether it is one", () => {
    const { favorite: _favorite, ...unsaid } = LIVE_SPEC;
    expect(frameOf(unsaid, live)).not.toHaveProperty("favorite");
  });
});

describe("IN-2 wiring — Share, the versions and the picture, as the window keeps them", () => {
  it("keeps of a ShareView what the card draws, and nothing of its target", () => {
    expect(
      windowShareOf({
        target: { kind: "app", artifactId: "01JF3Q8Z5X7Y9V2K4M6N8P0R2T" },
        state: "needs-approval",
        enableUrl: "https://login.tailscale.com/f/funnel",
        device: "studio",
      }),
    ).toEqual({ state: "needs-approval", enableUrl: "https://login.tailscale.com/f/funnel" });
  });

  it("lists the versions newest first, at most VERSIONS_SHOWN", () => {
    const row = (version: number) => ({
      version,
      digest: "a".repeat(64),
      files: 1,
      bytes: 1,
      publishedAt: version,
      by: "agent" as const,
    });
    const list = versionListOf({ current: 2, versions: [row(1), row(3), row(2)] });
    expect(list).toEqual({ current: 2, rows: [row(3), row(2), row(1)] });
    const many = versionListOf({
      current: 1,
      versions: Array.from({ length: APP_WINDOW.VERSIONS_SHOWN + 3 }, (_, i) => row(i + 1)),
    });
    expect(many.rows).toHaveLength(APP_WINDOW.VERSIONS_SHOWN);
    expect(many.rows[0]?.version).toBe(APP_WINDOW.VERSIONS_SHOWN + 3);
  });

  it("takes a picture by its own first bytes (PNG, JPEG, WebP) within its bound, and nothing else", () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1]);
    const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
    expect(pictureDataUrl(png)).toBe(
      `data:image/png;base64,${Buffer.from(png).toString("base64")}`,
    );
    expect(pictureDataUrl(jpeg)?.startsWith("data:image/jpeg;base64,")).toBe(true);
    expect(pictureDataUrl(webp)?.startsWith("data:image/webp;base64,")).toBe(true);
    expect(pictureDataUrl(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeUndefined();
    expect(pictureDataUrl(new Uint8Array())).toBeUndefined();
    const big = new Uint8Array(APP_WINDOW.PICTURE_BYTES + 1);
    big.set(png);
    expect(pictureDataUrl(big)).toBeUndefined();
    const data = pictureDataUrl(png) ?? "";
    expect(AppWindowFrame.shape.picture.safeParse(data).success).toBe(true);
  });

  it("refuses the bytes past the bound, so a large answer is never held whole", () => {
    const bytes = new BoundedBytes(4);
    expect(bytes.add(Uint8Array.from([1, 2]))).toBe(true);
    expect(bytes.add(Uint8Array.from([3, 4]))).toBe(true);
    expect(bytes.add(Uint8Array.from([5]))).toBe(false);
    expect([...bytes.bytes()]).toEqual([1, 2, 3, 4]);
  });
});

describe("IN-2 — the places kept per app", () => {
  it("reads tolerantly, drops what it cannot read, and keeps the newest PLACES_MAX", () => {
    const read = readPlaces({
      v: 1,
      places: {
        good: { x: 10, y: 20, width: 1024, height: 720, at: 5 },
        tiny: { x: 0, y: 0, width: 10, height: 10, at: 6 },
        junk: "no",
        nan: { x: "a", y: 0, width: 900, height: 600, at: 1 },
      },
    });
    expect([...read.keys()]).toEqual(["good"]);
    expect(readPlaces(null).size).toBe(0);
    const many = new Map(
      Array.from({ length: APP_WINDOW.PLACES_MAX + 5 }, (_, i) => [
        `k${i}`,
        { x: 0, y: 0, width: 800, height: 600, at: i },
      ]),
    );
    const written = writablePlaces(many);
    expect(Object.keys(written.places)).toHaveLength(APP_WINDOW.PLACES_MAX);
    expect(written.places["k0"]).toBeUndefined();
    expect(written.places[`k${APP_WINDOW.PLACES_MAX + 4}`]).toBeDefined();
  });

  it("opens where it was left while that place meets a display, else at its first size", () => {
    const display = { x: 0, y: 0, width: 1512, height: 944 };
    const place = { x: 100, y: 80, width: 900, height: 600, at: 1 };
    expect(openingBounds(place, [display])).toEqual({ x: 100, y: 80, width: 900, height: 600 });
    expect(openingBounds({ ...place, x: 5000 }, [display])).toEqual({ width: 900, height: 600 });
    expect(openingBounds(undefined, [display])).toEqual({
      width: APP_WINDOW.FIRST_WIDTH,
      height: APP_WINDOW.FIRST_HEIGHT,
    });
  });
});

describe("IN-2 — the strip's document and its preload bridge", () => {
  it("loads the app's own origin in a build and the dev server in dev", () => {
    expect(stripDocumentUrl("production", "http://localhost:5173/")).toBe(
      "vibefield-app://shell/app-window.html",
    );
    expect(stripDocumentUrl("dev", "http://localhost:5173/")).toBe(
      "http://localhost:5173/app-window.html",
    );
  });

  it("passes a frame on, keeps the last for a late listener, and sends only a press the contract names", () => {
    const sent: object[] = [];
    const bridge = new AppWindowPreloadBridge((a) => sent.push(a));
    const frame = fixture("app-window-frame.valid.json");
    bridge.accept(frame);
    bridge.accept("not a frame");
    bridge.accept(null);
    const heard: unknown[] = [];
    const stop = bridge.subscribe((f) => heard.push(f));
    expect(heard).toEqual([frame]);
    stop();
    bridge.act({ act: "favorite", on: true });
    bridge.act({ act: "navigate", url: "https://example.com" });
    bridge.act("reload");
    bridge.act(["reload"]);
    expect(sent).toEqual([{ act: "favorite", on: true }]);
  });

  it("names every press of the contract, and no other (APP_WINDOW_ACTS is AppWindowAct's discriminants)", () => {
    expect(AppWindowAct.options.map((option) => option.shape.act.value)).toEqual([
      ...APP_WINDOW_ACTS,
    ]);
  });

  it("is the narrowest preload: two things exposed, one channel each way, no schema and no product door", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const preload = readFileSync(
      join(here, "..", "src", "app-window", "app-window-preload.ts"),
      "utf8",
    );
    const bridge = readFileSync(
      join(here, "..", "src", "app-window", "app-window-bridge.ts"),
      "utf8",
    );
    const exposed = preload.slice(preload.indexOf("exposeInMainWorld"));
    expect(exposed).toContain('"vibefieldAppWindow"');
    expect(exposed.match(/^\s+\w+:/gm)?.map((line) => line.trim())).toEqual(["subscribe:", "act:"]);
    expect(exposed).not.toContain("ipcRenderer");
    expect(preload.match(/ipcRenderer\.\w+\(/g)).toEqual(["ipcRenderer.send(", "ipcRenderer.on("]);
    expect(preload).toContain("ipcRenderer.send(APP_WINDOW.ACT_CHANNEL, act)");
    expect(preload).toContain("ipcRenderer.on(APP_WINDOW.FRAME_CHANNEL,");
    // the preload's imports are the registries alone: no schema, no product door, no token
    for (const source of [preload, bridge])
      for (const from of source.matchAll(/from "([^"]+)"/g))
        expect(["@vibefield/contracts/registries", "electron", "./app-window-bridge"]).toContain(
          from[1],
        );
  });
});
