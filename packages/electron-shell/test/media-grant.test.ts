import { MEDIA_GRANT_MAX_CHARS, readMediaGrant } from "@vibefield/contracts";
import type { Session } from "electron";
import { describe, expect, it, vi } from "vitest";
import {
  createMediaGrantDoor,
  decideMediaGrant,
  type HeldMediaGrant,
  MEDIA_GRANT_URLS,
  MediaGrantHolder,
  type MediaGrantSender,
  type MediaRequestDetails,
} from "../src/main/media-grant";

// HR-V5 (2026-11-28, S19.5) — a video's address in the packaged app, main's half: the decision that puts the window's
// grant on a request, the door that holds it, and the hook that applies the decision. Every refusal here is a way the
// grant could leak to another origin or open the asset route to another page.

vi.mock("electron", () => ({
  app: { on: vi.fn() },
  session: { defaultSession: {} },
  shell: { openExternal: vi.fn() },
}));

const { installMediaGrantHook } = await import("../src/main/security");

const DIGEST = "1f".repeat(32);
const ORIGIN = "http://127.0.0.1:51234";
const VIDEO = `${ORIGIN}/api/assets/${DIGEST}.mp4`;
const NOW = 1_000_000;
const WINDOW = 7;
const GRANT = "eyJ2IjoxfQ.c2lnbmF0dXJl";

const held = (over: Partial<HeldMediaGrant> = {}): HeldMediaGrant => ({
  origin: ORIGIN,
  grant: GRANT,
  expiresAt: NOW + 600_000,
  webContentsId: WINDOW,
  ...over,
});

const request = (over: Partial<MediaRequestDetails> = {}): MediaRequestDetails => ({
  url: VIDEO,
  resourceType: "media",
  webContentsId: WINDOW,
  requestHeaders: { Accept: "*/*" },
  ...over,
});

describe("decideMediaGrant (S19.5)", () => {
  it("adds the grant to the window's media request for a video's asset route, and keeps every header it had", () => {
    expect(decideMediaGrant(request(), held(), NOW)).toEqual({
      Accept: "*/*",
      Authorization: `Rosetta-Grant ${GRANT}`,
    });
    expect(
      decideMediaGrant(request({ url: `${ORIGIN}/api/assets/${DIGEST}.mov` }), held(), NOW),
    ).toEqual({ Accept: "*/*", Authorization: `Rosetta-Grant ${GRANT}` });
  });

  it("puts the grant on every ranged read of a video, so a seek is answered at once (HR-R9)", () => {
    // A player seeks by asking a new range: each ask is its own request through the hook, and each must carry the
    // credential or the service answers 401 and the player stops. The range itself is the player's, untouched.
    for (const range of ["bytes=0-", "bytes=0-1", "bytes=67100000-", "bytes=33554432-33619967"]) {
      const headers = decideMediaGrant(
        request({ requestHeaders: { Range: range, Accept: "*/*" } }),
        held(),
        NOW,
      );
      expect(headers, range).toEqual({
        Range: range,
        Accept: "*/*",
        Authorization: `Rosetta-Grant ${GRANT}`,
      });
    }
  });

  it("returns new headers and never changes the request's own", () => {
    const own = { Accept: "*/*" };
    decideMediaGrant(request({ requestHeaders: own }), held(), NOW);
    expect(own).toEqual({ Accept: "*/*" });
  });

  it("holds nothing, so adds nothing", () => {
    expect(decideMediaGrant(request(), null, NOW)).toBeNull();
  });

  it.each([
    ["another port", `http://127.0.0.1:51235/api/assets/${DIGEST}.mp4`],
    ["localhost, the same port", `http://localhost:51234/api/assets/${DIGEST}.mp4`],
    ["another loopback address", `http://127.0.0.2:51234/api/assets/${DIGEST}.mp4`],
    ["https", `https://127.0.0.1:51234/api/assets/${DIGEST}.mp4`],
    ["another host", `http://evil.example:51234/api/assets/${DIGEST}.mp4`],
    ["a tailnet host", `http://host.ts.net:51234/api/assets/${DIGEST}.mp4`],
  ])("refuses another origin: %s", (_case, url) => {
    expect(decideMediaGrant(request({ url }), held(), NOW)).toBeNull();
  });

  it.each([
    "mainFrame",
    "subFrame",
    "xhr",
    "image",
    "script",
    "stylesheet",
    "font",
    "object",
    "ping",
    "webSocket",
    "other",
  ])("refuses a request that is not a media request: %s", (resourceType) => {
    expect(decideMediaGrant(request({ resourceType }), held(), NOW)).toBeNull();
  });

  it("refuses a request of another webContents, and one that names none", () => {
    expect(decideMediaGrant(request({ webContentsId: WINDOW + 1 }), held(), NOW)).toBeNull();
    expect(decideMediaGrant(request({ webContentsId: undefined }), held(), NOW)).toBeNull();
  });

  it.each([
    ["a session's page", `${ORIGIN}/api/sessions/s1/entries`],
    ["the asset list", `${ORIGIN}/api/assets`],
    ["a picture", `${ORIGIN}/api/assets/${DIGEST}.png`],
    ["an upper-case digest", `${ORIGIN}/api/assets/${DIGEST.toUpperCase()}.mp4`],
    ["a short digest", `${ORIGIN}/api/assets/${DIGEST.slice(1)}.mp4`],
    ["a long digest", `${ORIGIN}/api/assets/${DIGEST}0.mp4`],
    ["a second extension", `${ORIGIN}/api/assets/${DIGEST}.mp4.png`],
    ["a path after the member", `${ORIGIN}/api/assets/${DIGEST}.mp4/more`],
    ["a trailing slash", `${ORIGIN}/api/assets/${DIGEST}.mp4/`],
    ["the route under another root", `${ORIGIN}/x/api/assets/${DIGEST}.mp4`],
    ["a dot segment out of the route", `${ORIGIN}/api/assets/../sessions/s1/${DIGEST}.mp4`],
    ["an encoded slash", `${ORIGIN}/api/assets%2F${DIGEST}.mp4`],
    ["the origin alone", `${ORIGIN}/`],
  ])("refuses a path that is not a video's asset route: %s", (_case, url) => {
    expect(decideMediaGrant(request({ url }), held(), NOW)).toBeNull();
  });

  it("refuses an expired grant, at its expiry and after", () => {
    expect(decideMediaGrant(request(), held({ expiresAt: NOW }), NOW)).toBeNull();
    expect(decideMediaGrant(request(), held({ expiresAt: NOW - 1 }), NOW)).toBeNull();
    expect(decideMediaGrant(request(), held({ expiresAt: NOW + 1 }), NOW)).not.toBeNull();
  });

  it.each(["Authorization", "authorization", "AUTHORIZATION"])(
    "refuses a request that already carries %s: it keeps its own, never gains a second",
    (name) => {
      expect(
        decideMediaGrant(request({ requestHeaders: { [name]: "Bearer other" } }), held(), NOW),
      ).toBeNull();
    },
  );

  it("refuses an address that is not a URL", () => {
    expect(decideMediaGrant(request({ url: "not a url" }), held(), NOW)).toBeNull();
  });
});

describe("readMediaGrant (S19.5: validated, loopback origin only)", () => {
  const valid = { origin: ORIGIN, grant: GRANT, expiresAt: NOW };

  it("reads a grant, keeping its three fields alone, and null as the clear", () => {
    expect(readMediaGrant(valid)).toEqual({ ok: true, grant: valid });
    expect(readMediaGrant({ ...valid, extra: "x" })).toEqual({ ok: true, grant: valid });
    expect(readMediaGrant(null)).toEqual({ ok: true, grant: null });
  });

  it.each([
    ["a string", "grant"],
    ["a number", 1],
    ["an array", [ORIGIN, GRANT, NOW]],
    ["undefined", undefined],
  ])("refuses what is not an object: %s", (_case, raw) => {
    expect(readMediaGrant(raw)).toEqual({ ok: false, refusal: "not-an-object" });
  });

  it.each([
    "http://localhost:51234",
    "https://127.0.0.1:51234",
    "ws://127.0.0.1:51234",
    "http://127.0.0.1",
    "http://127.0.0.1:0",
    "http://127.0.0.1:65536",
    "http://127.0.0.1:051234",
    "http://127.0.0.1:51234/",
    "http://127.0.0.1:51234/api",
    "http://127.0.0.2:51234",
    "http://evil.example:51234",
    "http://host.ts.net:51234",
    "",
  ])("refuses an origin that is not the service's loopback origin: %s", (origin) => {
    expect(readMediaGrant({ ...valid, origin })).toEqual({ ok: false, refusal: "origin" });
  });

  it.each([
    ["empty", ""],
    ["a space", "abc def"],
    ["a line break", "abc\r\nX-Injected: 1"],
    ["a comma", "abc,def"],
    ["a quote", 'abc"def'],
    ["past the bound", "a".repeat(MEDIA_GRANT_MAX_CHARS + 1)],
    ["not a string", 42],
  ])("refuses a grant that is not fit for a header: %s", (_case, grant) => {
    expect(readMediaGrant({ ...valid, grant })).toEqual({ ok: false, refusal: "grant" });
  });

  it("takes a grant at the bound", () => {
    expect(readMediaGrant({ ...valid, grant: "a".repeat(MEDIA_GRANT_MAX_CHARS) }).ok).toBe(true);
  });

  it.each([
    ["zero", 0],
    ["negative", -1],
    ["not a number", Number.NaN],
    ["infinite", Number.POSITIVE_INFINITY],
    ["a string", "1000"],
    ["absent", undefined],
  ])("refuses an expiry that is not a time: %s", (_case, expiresAt) => {
    expect(readMediaGrant({ ...valid, expiresAt })).toEqual({ ok: false, refusal: "expires-at" });
  });
});

describe("MediaGrantHolder (S19.5: main holds one grant)", () => {
  const grant = { origin: ORIGIN, grant: GRANT, expiresAt: NOW };

  it("holds one grant; a new one replaces it, whichever window gives it", () => {
    const holder = new MediaGrantHolder();
    expect(holder.held()).toBeNull();
    holder.hold(grant, WINDOW);
    expect(holder.held()).toEqual({ ...grant, webContentsId: WINDOW });
    holder.hold({ ...grant, grant: "second" }, WINDOW);
    expect(holder.held()?.grant).toBe("second");
    holder.hold({ ...grant, grant: "third" }, WINDOW + 1);
    expect(holder.held()).toEqual({ ...grant, grant: "third", webContentsId: WINDOW + 1 });
  });

  it("is cleared by the window that gave it, and not by another", () => {
    const holder = new MediaGrantHolder();
    holder.hold(grant, WINDOW);
    expect(holder.clear(WINDOW + 1)).toBe(false);
    expect(holder.held()).not.toBeNull();
    expect(holder.clear(WINDOW)).toBe(true);
    expect(holder.held()).toBeNull();
    expect(holder.clear(WINDOW)).toBe(false);
  });
});

type NavigationListener = (details: { isMainFrame: boolean; isSameDocument: boolean }) => void;

function fakeSender(id: number) {
  const listeners = new Map<string, ((...args: never[]) => void)[]>();
  const sender = {
    id,
    on(event: string, fn: (...args: never[]) => void) {
      listeners.set(event, [...(listeners.get(event) ?? []), fn]);
      return sender;
    },
  };
  return {
    sender: sender as unknown as MediaGrantSender,
    navigate(isMainFrame: boolean, isSameDocument: boolean) {
      for (const fn of listeners.get("did-start-navigation") ?? []) {
        (fn as unknown as NavigationListener)({ isMainFrame, isSameDocument });
      }
    },
    emit(event: string) {
      for (const fn of listeners.get(event) ?? []) (fn as unknown as () => void)();
    },
    listenerCount: () => [...listeners.values()].reduce((n, fns) => n + fns.length, 0),
  };
}

describe("createMediaGrantDoor (S19.5: the door's main half)", () => {
  const grant = { origin: ORIGIN, grant: GRANT, expiresAt: NOW + 600_000 };

  function door(registered: readonly MediaGrantSender[]) {
    const holder = new MediaGrantHolder();
    const refused: unknown[][] = [];
    const take = createMediaGrantDoor({
      owns: (sender) => registered.includes(sender),
      holder,
      onRefused: (...args) => refused.push(args),
    });
    return { holder, refused, take };
  }

  it("holds a registered window's grant, with that window's id, and the newest replaces the last", () => {
    const a = fakeSender(WINDOW);
    const { holder, take } = door([a.sender]);
    take(a.sender, grant);
    expect(holder.held()).toEqual({ ...grant, webContentsId: WINDOW });
    take(a.sender, { ...grant, grant: "renewed" });
    expect(holder.held()?.grant).toBe("renewed");
  });

  it("refuses a window this shell did not register, and keeps what it held", () => {
    const a = fakeSender(WINDOW);
    const stranger = fakeSender(99);
    const { holder, refused, take } = door([a.sender]);
    take(a.sender, grant);
    take(stranger.sender, { ...grant, grant: "stranger" });
    take(stranger.sender, null);
    expect(holder.held()).toEqual({ ...grant, webContentsId: WINDOW });
    expect(refused).toEqual([
      [99, "sender"],
      [99, "sender"],
    ]);
    expect(stranger.listenerCount()).toBe(0);
  });

  it("refuses a malformed grant, keeps the one it held, and says why without the grant", () => {
    const a = fakeSender(WINDOW);
    const { holder, refused, take } = door([a.sender]);
    take(a.sender, grant);
    take(a.sender, { ...grant, origin: "http://evil.example:51234", grant: "leaked" });
    take(a.sender, { ...grant, grant: "a b" });
    expect(holder.held()).toEqual({ ...grant, webContentsId: WINDOW });
    expect(refused).toEqual([
      [WINDOW, "origin"],
      [WINDOW, "grant"],
    ]);
    expect(JSON.stringify(refused)).not.toContain(GRANT);
  });

  it("clears the window's own grant on its null, and another window's null leaves it", () => {
    const a = fakeSender(WINDOW);
    const b = fakeSender(WINDOW + 1);
    const { holder, take } = door([a.sender, b.sender]);
    take(a.sender, grant);
    take(b.sender, null);
    expect(holder.held()?.webContentsId).toBe(WINDOW);
    take(a.sender, null);
    expect(holder.held()).toBeNull();
  });

  it("clears the grant when its window starts another document, and keeps it for a navigation in the same one", () => {
    const a = fakeSender(WINDOW);
    const { holder, take } = door([a.sender]);
    take(a.sender, grant);
    a.navigate(true, true);
    a.navigate(false, false);
    expect(holder.held()).not.toBeNull();
    a.navigate(true, false);
    expect(holder.held()).toBeNull();
  });

  it.each(["render-process-gone", "destroyed"])(
    "clears the grant when its window's %s",
    (event) => {
      const a = fakeSender(WINDOW);
      const { holder, take } = door([a.sender]);
      take(a.sender, grant);
      a.emit(event);
      expect(holder.held()).toBeNull();
    },
  );

  it("a window's end clears only the grant it gave", () => {
    const a = fakeSender(WINDOW);
    const b = fakeSender(WINDOW + 1);
    const { holder, take } = door([a.sender, b.sender]);
    take(a.sender, grant);
    take(b.sender, { ...grant, grant: "b" });
    a.navigate(true, false);
    a.emit("destroyed");
    expect(holder.held()).toEqual({ ...grant, grant: "b", webContentsId: WINDOW + 1 });
  });

  it("watches a window once, and holds its next grant after a reload cleared the last", () => {
    const a = fakeSender(WINDOW);
    const { holder, take } = door([a.sender]);
    take(a.sender, grant);
    const watching = a.listenerCount();
    expect(watching).toBe(3);
    a.navigate(true, false);
    take(a.sender, { ...grant, grant: "after-reload" });
    take(a.sender, { ...grant, grant: "renewed" });
    expect(a.listenerCount()).toBe(watching);
    expect(holder.held()?.grant).toBe("renewed");
  });
});

describe("installMediaGrantHook (S19.5: the one hook, on the session it is given)", () => {
  type Listener = (
    details: MediaRequestDetails,
    callback: (response: { requestHeaders?: Record<string, string> }) => void,
  ) => void;

  function fakeSession() {
    const calls: { filter: unknown; listener: Listener }[] = [];
    const target = {
      webRequest: {
        onBeforeSendHeaders: (filter: unknown, listener: Listener) => {
          calls.push({ filter, listener });
        },
      },
    };
    return { target: target as unknown as Session, calls };
  }

  function answer(listener: Listener, details: MediaRequestDetails) {
    let response: unknown;
    listener(details, (r) => {
      response = r;
    });
    return response;
  }

  it("installs one listener, filtered to the loopback address and to media requests", () => {
    const { target, calls } = fakeSession();
    installMediaGrantHook(target, { held: () => null }, () => NOW);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.filter).toEqual({ urls: ["http://127.0.0.1/*"], types: ["media"] });
    expect(MEDIA_GRANT_URLS).toEqual(["http://127.0.0.1/*"]);
  });

  it("adds the grant the holder holds at the request's time, and leaves every other request as it is", () => {
    const { target, calls } = fakeSession();
    let current: HeldMediaGrant | null = held();
    installMediaGrantHook(target, { held: () => current }, () => NOW);
    const listener = calls[0]?.listener as Listener;
    expect(answer(listener, request())).toEqual({
      requestHeaders: { Accept: "*/*", Authorization: `Rosetta-Grant ${GRANT}` },
    });
    current = held({ grant: "replaced" });
    expect(answer(listener, request())).toEqual({
      requestHeaders: { Accept: "*/*", Authorization: "Rosetta-Grant replaced" },
    });
    expect(answer(listener, request({ resourceType: "xhr" }))).toEqual({});
    current = null;
    expect(answer(listener, request())).toEqual({});
  });

  it("answers every request even when reading the grant throws, and adds nothing then", () => {
    const { target, calls } = fakeSession();
    installMediaGrantHook(
      target,
      {
        held: () => {
          throw new Error("broken");
        },
      },
      () => NOW,
    );
    expect(answer(calls[0]?.listener as Listener, request())).toEqual({});
  });
});
