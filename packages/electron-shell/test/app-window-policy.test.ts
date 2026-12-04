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
  appWindowKey,
  ShellOpenAppWindowParams,
} from "@vibefield/contracts";
import { describe, expect, it } from "vitest";
import { AppWindowPreloadBridge } from "../src/app-window/app-window-bridge";
import {
  appPartitionOf,
  bandOf,
  decidePageNavigation,
  frameOf,
  frameViewHeight,
  openingBounds,
  readPlaces,
  stripDocumentUrl,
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
    expect([a, app].map(appWindowKey)).toEqual([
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
  it("joins the open's facts and what the window knows, in the contract's shape", () => {
    const frame = frameOf(SPEC, {
      page: "shown",
      band: { color: "#1d2b5e", ink: "light" },
      share: { state: "unready" },
      install: "unavailable",
      versions: false,
    });
    expect(AppWindowFrame.parse(frame)).toEqual({
      title: "Trip Planner",
      desktop: "Mac mini",
      maker: "Claude Code",
      day: SPEC.day,
      ink: 3,
      favorite: false,
      page: "shown",
      band: { color: "#1d2b5e", ink: "light" },
      share: { state: "unready" },
      install: "unavailable",
      versions: false,
    });
    expect(JSON.stringify(frame)).not.toContain(SPEC.url);
    // the star the person just pressed is the window's own fact until the next open says Keep's
    expect(
      frameOf(SPEC, {
        page: "shown",
        favorite: true,
        share: { state: "unready" },
        install: "unavailable",
        versions: false,
      }).favorite,
    ).toBe(true);
  });

  it("draws no star for an app that takes none (a live app)", () => {
    const frame = frameOf(LIVE_SPEC, {
      page: "opening",
      share: { state: "unready" },
      install: "unavailable",
      versions: false,
    });
    expect(frame).not.toHaveProperty("favorite");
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
