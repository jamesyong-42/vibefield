// @vitest-environment happy-dom

// IN-2 (2026-12-03) — the app's window's strip (DESIGN.md §8 "The app's window"): the shipping view over the
// catalog's own fixture frames, so the plate a person looks at and the rows below are one page. The frame is the
// contracts' (`app-window-frame.*.json` parse into it); a press is said as the contract's act; the strip's height
// and the window's ground are the tokens main projects (`APP_WINDOW`).

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_WINDOW, type AppWindowAct, AppWindowFrame } from "@vibefield/contracts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppWindow, type AppWindowDoor, AppWindowView } from "../src/frame/apps/window/AppWindow";
import {
  dayWords,
  faceWords,
  madeByWords,
  refusedWords,
  shareWords,
  starWords,
} from "../src/frame/apps/window/app-window-words";
import {
  APP_WINDOW_FIXTURE,
  APP_WINDOW_PREVIEW_STATES,
  appWindowFixture,
} from "../src/frame/apps/window/design-system";

const here = dirname(fileURLToPath(import.meta.url));
const tokens = readFileSync(join(here, "..", "..", "design-kit", "src", "tokens.css"), "utf8");
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(here, "..", "..", "contracts", "fixtures", name), "utf8"));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(
  frame: AppWindowFrame,
  acts: AppWindowAct[] = [],
  overlay?: "card" | "menu" | null,
) {
  act(() => {
    root.render(
      createElement(AppWindowView, {
        frame,
        act: (a: AppWindowAct) => acts.push(a),
        ...(overlay !== undefined ? { overlay } : {}),
      }),
    );
  });
  return acts;
}

const press = (el: Element | null): void => {
  if (el === null) throw new Error("nothing to press");
  act(() => {
    (el as HTMLElement).click();
  });
};

describe("IN-2 — the strip", () => {
  it("draws the name, the star right after it, and ⋯; private says nothing, shared says Public", () => {
    render(APP_WINDOW_FIXTURE);
    const name = host.querySelector(".vf-appwin-name");
    expect(name?.textContent).toContain("Trip Planner");
    expect(name?.textContent).not.toContain("Public");
    const star = host.querySelector(".vf-appwin-star");
    expect(star?.getAttribute("aria-label")).toBe("Add to Favorites");
    expect(star?.getAttribute("aria-pressed")).toBe("false");
    // the star stands right after the name, in the strip's middle
    expect(name?.nextElementSibling).toBe(star);
    expect(host.querySelector(".vf-appwin-more")?.getAttribute("aria-label")).toBe("More");

    render(appWindowFixture("shared").frame);
    expect(host.querySelector(".vf-appwin-name em")?.textContent).toBe("· Public");
  });

  it("is Keep renamed: pressing the star asks to make it a favorite, and a favorite's star asks the opposite", () => {
    const acts = render(APP_WINDOW_FIXTURE);
    press(host.querySelector(".vf-appwin-star"));
    expect(acts).toEqual([{ act: "favorite", on: true }]);
    const again = render({ ...APP_WINDOW_FIXTURE, favorite: true });
    expect(host.querySelector(".vf-appwin-star")?.getAttribute("aria-label")).toBe(
      "Remove from Favorites",
    );
    press(host.querySelector(".vf-appwin-star"));
    expect(again.at(-1)).toEqual({ act: "favorite", on: false });
  });

  it("draws no star for an app that cannot be a favorite (a live app)", () => {
    const { favorite: _favorite, ...live } = APP_WINDOW_FIXTURE;
    render(live);
    expect(host.querySelector(".vf-appwin-star")).toBeNull();
  });

  it("stands on the page's colour with the ink that reads on it, and on the window's ground before that", () => {
    render(APP_WINDOW_FIXTURE);
    const before = host.querySelector(".vf-appwin") as HTMLElement;
    expect(before.dataset["band"]).toBe("ground");
    render(appWindowFixture("band").frame);
    const after = host.querySelector(".vf-appwin") as HTMLElement;
    expect(after.dataset["band"]).toBe("page");
    expect(after.dataset["ink"]).toBe("light");
    expect(after.style.getPropertyValue("--vf-appwin-band")).toBe("#1d2b5e");
  });
});

describe("IN-2 — the card, ⋯ and the ask", () => {
  it("opens the card from the name and says so to the host, and a press outside closes it", () => {
    const acts = render(APP_WINDOW_FIXTURE);
    press(host.querySelector(".vf-appwin-name"));
    expect(host.querySelector(".vf-appwin-card")).not.toBeNull();
    expect(acts).toEqual([{ act: "overlay", open: true }]);
    expect(host.querySelector(".vf-appwin-card__who span")?.textContent).toBe(
      "Made by Claude Code · Mac mini",
    );
    press(host.querySelector(".vf-appwin-dismiss"));
    expect(host.querySelector(".vf-appwin-card")).toBeNull();
    expect(acts.at(-1)).toEqual({ act: "overlay", open: false });
  });

  it("says Share is not on this Mac yet, its button held, until the share door answers", () => {
    render(APP_WINDOW_FIXTURE, [], "card");
    const go = host.querySelector(".vf-appwin-card__go") as HTMLButtonElement | null;
    expect(go?.textContent).toContain("Share");
    expect(go?.disabled).toBe(true);
    expect(host.querySelector(".vf-appwin-card__line")?.textContent).toContain("isn’t on this Mac");
  });

  it("shows the QR code first once shared, with the link, Copy, Send… and Stop sharing", () => {
    const acts = render(appWindowFixture("shared").frame, [], "card");
    const share = host.querySelector(".vf-appwin-card__share");
    expect(share?.firstElementChild?.className).toBe("vf-appwin-card__qr");
    expect(host.querySelector(".vf-appwin-card__url span")?.textContent).toBe(
      "https://mac-mini.tail-sample.ts.net/s/k7Pq2x9/",
    );
    press(host.querySelector(".vf-appwin-card__url button"));
    const [send, stop] = host.querySelectorAll(".vf-appwin-card__acts button");
    press(send ?? null);
    press(stop ?? null);
    expect(acts).toEqual([{ act: "copy-link" }, { act: "send" }, { act: "share-stop" }]);
  });

  it("holds Reload, Versions…, Open in Browser and Install as App…, each greyed while its door is not here", () => {
    const acts = render(APP_WINDOW_FIXTURE, [], "menu");
    const rows = [...host.querySelectorAll(".vf-appwin-menu button")] as HTMLButtonElement[];
    expect(rows.map((row) => row.textContent)).toEqual([
      "Reload⌘R",
      "Versions…",
      "Open in Browser",
      "Install as App…",
    ]);
    expect(rows.map((row) => row.disabled)).toEqual([false, true, false, true]);
    press(rows[0] ?? null);
    press(rows[2] ?? null);
    expect(acts).toEqual([{ act: "reload" }, { act: "browser" }]);
  });

  it("asks before a link leaves the app, and says the answer", () => {
    const acts = render(appWindowFixture("ask").frame);
    expect(host.querySelector(".vf-appwin-ask b")?.textContent).toBe(
      "Open example.com in your browser?",
    );
    const [cancel, go] = host.querySelectorAll(".vf-appwin-ask button");
    press(cancel ?? null);
    press(go ?? null);
    expect(acts).toEqual([
      { act: "ask", open: false },
      { act: "ask", open: true },
    ]);
  });
});

describe("IN-2 — the faces and the words", () => {
  it("says where the app is while its page is not shown, with Try Again where it can help", () => {
    const acts = render(appWindowFixture("unreachable").frame);
    expect(host.querySelector(".vf-appwin-face__title")?.textContent).toBe("Can’t reach Mac mini");
    press(host.querySelector(".vf-appwin-face button"));
    expect(acts).toEqual([{ act: "retry" }]);
    render(appWindowFixture("opening").frame);
    expect(host.querySelector(".vf-appwin-face__title")?.textContent).toBe("Opening on Mac mini…");
    expect(host.querySelector(".vf-appwin-face button")).toBeNull();
  });

  it("words every share state and every refusal, and says no Keep anywhere", () => {
    for (const share of [
      { state: "unready" },
      { state: "off" },
      { state: "opening" },
      { state: "on", link: "https://a.ts.net/s/x/", code: "https://a.ts.net/s/x/" },
      { state: "needs-approval" },
      { state: "needs-https" },
      { state: "unavailable" },
      { state: "stopped" },
    ] as const) {
      const words = shareWords(share, "Mac mini");
      expect(Object.values(words).length, share.state).toBeGreaterThan(0);
      expect(JSON.stringify(words)).not.toMatch(/\bKeep\b|proxy|artifact|funnel|shim|partition/i);
    }
    for (const refused of ["favorite", "share", "install", "open"] as const)
      expect(refusedWords({ refused, title: "Trip Planner", favorite: false })).toBeTruthy();
    expect(starWords(false)).toBe("Add to Favorites");
    expect(madeByWords({ desktop: "Mac mini" })).toBe("On Mac mini");
    expect(dayWords(Date.UTC(2026, 11, 1, 12))).toBe("Dec 1, 2026");
    expect(faceWords({ page: "offline", desktop: "Mac mini" }).retry).toBe(true);
  });

  it("draws every catalog state without throwing", () => {
    for (const state of APP_WINDOW_PREVIEW_STATES) {
      const { frame, overlay } = appWindowFixture(state);
      render(AppWindowFrame.parse(frame), [], overlay ?? null);
      expect(host.querySelector(".vf-appwin"), state).not.toBeNull();
    }
  });
});

describe("IN-2 — the door, the contract and the tokens", () => {
  it("draws what the door says, and parses the contracts' frame fixtures", () => {
    let listener: ((frame: AppWindowFrame) => void) | null = null;
    const said: AppWindowAct[] = [];
    const door: AppWindowDoor = {
      subscribe: (next) => {
        listener = next;
        return () => {
          listener = null;
        };
      },
      act: (a) => said.push(a),
    };
    act(() => root.render(createElement(AppWindow, { door })));
    expect(host.querySelector(".vf-appwin")).toBeNull();
    for (const name of [
      "app-window-frame.valid.json",
      "app-window-frame.shared.json",
      "app-window-frame.unreachable.json",
    ]) {
      const frame = AppWindowFrame.parse(fixture(name));
      act(() => listener?.(frame));
      expect(host.querySelector(".vf-appwin-name b")?.textContent, name).toBe(frame.title);
    }
  });

  it("keeps the strip's height and the window's ground equal to what main projects (APP_WINDOW)", () => {
    expect(tokens).toContain(`--vf-appwin-strip-h: ${APP_WINDOW.STRIP_HEIGHT}px;`);
    const root = tokens.slice(0, tokens.indexOf(".dark {"));
    const dark = tokens.slice(tokens.indexOf(".dark {"));
    expect(root).toContain(`--vf-appwin-ground: ${APP_WINDOW.GROUND_LIGHT};`);
    expect(dark).toContain(`--vf-appwin-ground: ${APP_WINDOW.GROUND_DARK};`);
  });
});
