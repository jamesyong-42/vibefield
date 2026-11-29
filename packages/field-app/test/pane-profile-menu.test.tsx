// @vitest-environment happy-dom
// BP-S5b (2026-11-28; DESIGN.md §8 "A pane's browser profile", "Its list"; BP-D16 A) — THE BADGE'S LIST as the window draws
// it: the frame's solid menu grown from the badge, its eyebrow Open this page in, this Mac's profiles by name (BP mend 3) and
// the pane's own checked at the row's start, a hairline, New browser profile… whose Name field opens under it with Create.
// A row taken is the host's switch and the list closes; a refusal is said and the list stays; Esc, a press elsewhere and
// the desk hidden close it.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { keyboardClaimOf } from "@vibecook/ice/dom";
import type { BrowserProfiles, BrowserProfileTaken } from "@vibefield/plugin-sdk/desk";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PaneProfileMenuPlate } from "../src/design-system/PaneProfileMenuPreview";
import { PaneProfileMenu, profileMenuHidden } from "../src/field/desk/profiles/PaneProfileMenu";
import {
  createProfileMenu,
  followBadge,
  type ProfileMenuStore,
} from "../src/field/desk/profiles/profile-menu";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WORK = "p-work0000000000000000";
const HOME = "p-home0000000000000000";

function doorOf(answer: BrowserProfileTaken = { is: "chosen", id: HOME }) {
  const choose = vi.fn(async (_key: string, _id: string) => answer);
  const create = vi.fn(async (_key: string, _name: string) => answer);
  const door: BrowserProfiles = {
    list: () => [
      { id: "desk", name: "Default", light: null },
      { id: WORK, name: "Work", light: "violet" },
      { id: HOME, name: "Home", light: "aqua" },
    ],
    own: (key) => (key === "pane-1" ? WORK : undefined),
    choose,
    create,
  };
  return { door, choose, create };
}

let host: HTMLDivElement;
let root: Root;
let store: ProfileMenuStore;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  store = createProfileMenu();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (hidden = false) =>
  act(() => root.render(createElement(PaneProfileMenu, { hidden, store })));
const open = (door: BrowserProfiles, key = "pane-1") =>
  act(() => {
    store.open({
      key,
      badge: { x0: 400, y0: 200, x1: 450, y1: 216 },
      view: { width: 1280, height: 800 },
      door,
    });
  });
const menu = () => host.querySelector<HTMLElement>(".vf-profile-menu");
const rows = () => [...host.querySelectorAll<HTMLButtonElement>("[data-profile]")];
const settle = () => act(async () => await new Promise((done) => setTimeout(done, 0)));

describe("BP-S5b — the badge's list", () => {
  it("says Open this page in over this Mac's profiles by name alone, the pane's own checked, then New browser profile…", () => {
    render();
    expect(menu()).toBeNull();
    open(doorOf().door);
    expect(menu()?.getAttribute("role")).toBe("menu");
    expect(host.querySelector(".vf-menu-eye")?.textContent).toBe("Open this page in");
    expect(rows().map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([
      ["Default", "false"],
      ["Work", "true"],
      ["Home", "false"],
    ]);
    // BP mend 3 (2026-11-28; §2.11, §9 "over the profiles by name"): no light in the list — the badge alone draws it
    expect(host.querySelectorAll(".vf-profile-menu-light, [data-light]")).toHaveLength(0);
    // the check at the row's start, on the pane's own alone
    expect(rows().map((r) => r.querySelector(".vf-profile-menu-check svg") !== null)).toEqual([
      false,
      true,
      false,
    ]);
    expect(host.querySelector("hr.vf-profile-menu-sep")).not.toBeNull();
    expect(host.querySelector('[data-act="new-profile"]')?.textContent).toBe(
      "New browser profile…",
    );
    // it grows down from the badge: 6 under its foot, its start 6 before the badge's
    expect(menu()?.getAttribute("data-dir")).toBe("down");
    expect(menu()?.style.getPropertyValue("--vf-profile-menu-x")).toBe("394px");
    expect(menu()?.style.getPropertyValue("--vf-profile-menu-y")).toBe("222px");
  });

  it("a row taken is the host's switch for the pane, and the list closes", async () => {
    const d = doorOf();
    render();
    open(d.door);
    act(() => rows()[2]?.click());
    await settle();
    expect(d.choose.mock.calls).toEqual([["pane-1", HOME]]);
    expect(store.state()).toBeNull();
    expect(menu()).toBeNull();
  });

  it("a refusal is said in the form's words, and the list stays", async () => {
    const d = doorOf({ is: "refused", said: "VibeField couldn't save that." });
    render();
    open(d.door);
    act(() => rows()[0]?.click());
    await settle();
    expect(store.state()).not.toBeNull();
    expect(host.querySelector(".vf-profile-menu-said")?.textContent).toBe(
      "VibeField couldn't save that.",
    );
  });

  // BP mend 3 (2026-11-28; §2.5): a refusal is said in the attention ink — danger is kept for the act that destroys
  it("says its refusal in the attention ink, never the danger ink", () => {
    const css = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../src/field/desk/profiles/profile-menu.css"),
      "utf8",
    );
    const rule = /\.vf-profile-menu-said \{([^}]*)\}/u.exec(css)?.[1] ?? "";
    expect(rule).toContain("color: var(--vf-ink-attention);");
    expect(rule).not.toContain("--vf-ink-danger");
  });

  it("New browser profile… opens its Name field under its row; Create makes it with the name", async () => {
    const d = doorOf({ is: "chosen", id: "p-made0000000000000000" });
    render();
    open(d.door);
    act(() => host.querySelector<HTMLButtonElement>('[data-act="new-profile"]')?.click());
    const input = host.querySelector<HTMLInputElement>(".vf-profile-menu-input");
    expect(input).not.toBeNull();
    expect(host.querySelector(".vf-profile-menu-make")?.textContent).toBe("Create");
    // empty: Create waits
    expect(host.querySelector(".vf-profile-menu-make")?.hasAttribute("data-waits")).toBe(true);
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "Clients");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => host.querySelector<HTMLButtonElement>(".vf-profile-menu-make")?.click());
    await settle();
    expect(d.create.mock.calls).toEqual([["pane-1", "Clients"]]);
    expect(store.state()).toBeNull();
  });

  it("closes as a choice's list does: Esc, a press elsewhere, the desk hidden — and for a pane that is none of the person's", () => {
    render();
    open(doorOf().door);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(store.state()).toBeNull();
    open(doorOf().door);
    act(() => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(store.state()).toBeNull();
    open(doorOf().door);
    render(true);
    expect(store.state()).toBeNull();
    render(false);
    // a run's pane, or one living elsewhere: no rows, so no list
    open(doorOf().door, "a-run's-pane");
    expect(store.state()).toBeNull();
  });
});

// BP mend 2 (2026-11-28; DESIGN.md §8 "Its list") — Browser settings…, the list's foot: it opens the Browser's page in
// Plugins… through the host's door (`openSettings`), never Settings; a host that lends no such door shows no row.
describe("BP mend 2 — Browser settings… at the badge's list's foot", () => {
  const items = () => [...host.querySelectorAll<HTMLButtonElement>(".vf-menu-row")];
  const settings = () => host.querySelector<HTMLButtonElement>('[data-act="browser-settings"]');

  it("stands at the list's foot, after New browser profile… and its Name field; none where the host lends no door", () => {
    const d = doorOf();
    render();
    open({ ...d.door, openSettings: () => true });
    expect(items().map((row) => row.textContent)).toEqual([
      "Default",
      "Work",
      "Home",
      "New browser profile…",
      "Browser settings…",
    ]);
    expect(items().at(-1)).toBe(settings());
    expect(settings()?.getAttribute("role")).toBe("menuitem");
    // the Name field opens under its own row: Browser settings… stays the foot, after it
    act(() => host.querySelector<HTMLButtonElement>('[data-act="new-profile"]')?.click());
    const field = host.querySelector(".vf-profile-menu-field");
    expect(field).not.toBeNull();
    expect(
      (field?.compareDocumentPosition(settings() as Node) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    act(() => store.close());
    open(d.door);
    expect(settings()).toBeNull();
    expect(items().at(-1)?.textContent).toBe("New browser profile…");
  });

  it("its press asks the host to open the Browser's page in Plugins… for this pane, and the list closes", () => {
    const openSettings = vi.fn((_key: string) => true);
    render();
    open({ ...doorOf().door, openSettings });
    act(() => settings()?.click());
    expect(openSettings.mock.calls).toEqual([["pane-1"]]);
    expect(store.state()).toBeNull();
    expect(menu()).toBeNull();
    // a host that opened nothing: the list stays, and nothing is said
    open({ ...doorOf().door, openSettings: () => false });
    act(() => settings()?.click());
    expect(store.state()).not.toBeNull();
    expect(host.querySelector(".vf-profile-menu-said")).toBeNull();
  });
});

// BP mend 2 (2026-11-28; docs/UI_SYSTEM.md, Catalog fidelity) — THE CATALOG'S PLATE: the shipping list standing open over
// its fixture door, three profiles with the pane's own marked and the two acts at its foot; the window's closers are not
// bound there, and it takes no focus.
describe("BP mend 2 — the badge's list on its catalog plate", () => {
  it("stands open on the plate: three profiles, the pane's own checked, New browser profile… then Browser settings…", () => {
    act(() => root.render(createElement(PaneProfileMenuPlate, { caption: "plate" })));
    expect(menu()?.hasAttribute("data-placed")).toBe(true);
    expect(host.querySelector(".vf-menu-eye")?.textContent).toBe("Open this page in");
    expect(rows().map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([
      ["Default", "false"],
      ["Work", "true"],
      ["Home", "false"],
    ]);
    expect(
      [...host.querySelectorAll<HTMLButtonElement>(".vf-menu-row")]
        .slice(-2)
        .map((r) => r.textContent),
    ).toEqual(["New browser profile…", "Browser settings…"]);
    // grown from the badge's box by the product's own placing: 6 under it, its start 6 before it
    expect(menu()?.getAttribute("data-dir")).toBe("down");
    expect(menu()?.style.getPropertyValue("--vf-profile-menu-x")).toBe("190px");
    expect(menu()?.style.getPropertyValue("--vf-profile-menu-y")).toBe("134px");
    // the plate binds none of the window's closers and takes no focus
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(menu()).not.toBeNull();
    expect(host.contains(document.activeElement)).toBe(false);
  });
});

// BP mend 3 (2026-11-28; DESIGN.md §8 "A choice's list", its keys; the bar's own choice list is the model) — THE BADGE'S LIST
// HOLDS THE KEYBOARD: ↑ and ↓ walk its rows, Return takes the focused row and Space presses it, and no key reaches the
// desk's keymap while it is open (no nudge, no pick-up, no delete). The desk's keymap is ICE's `attachKeymap`, which acts
// on a key no one prevented; `deskKeys` stands in for it here, on the window's bubble. The first row takes the focus once
// the list is placed, never while it is hidden.
describe("BP mend 3 — the badge's list holds the keyboard", () => {
  const items = () => [...host.querySelectorAll<HTMLButtonElement>(".vf-menu-row")];
  let reached: string[];
  const deskKeys = (event: KeyboardEvent) => {
    if (!event.defaultPrevented) reached.push(event.key);
  };
  beforeEach(() => {
    reached = [];
    window.addEventListener("keydown", deskKeys);
  });
  afterEach(() => window.removeEventListener("keydown", deskKeys));
  const press = (key: string, on: EventTarget = document.activeElement ?? document.body) =>
    act(() => {
      on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });

  it("the first row takes the focus once the list is placed, never while it is hidden", () => {
    const seen: (string | null)[] = [];
    const focus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (this: HTMLElement, opts?: FocusOptions) {
      const at = this.closest(".vf-profile-menu");
      seen.push(at === null ? "outside" : at.hasAttribute("data-placed") ? "placed" : "hidden");
      focus.call(this, opts);
    };
    try {
      render();
      open(doorOf().door);
    } finally {
      HTMLElement.prototype.focus = focus;
    }
    expect(seen).toEqual(["placed"]);
    expect(document.activeElement).toBe(rows()[0]);
  });

  it("↓ and ↑ walk its rows, round its ends, and never reach the desk", () => {
    render();
    open({ ...doorOf().door, openSettings: () => true });
    expect(document.activeElement).toBe(items()[0]);
    press("ArrowDown");
    expect(document.activeElement).toBe(items()[1]);
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowDown");
    expect(document.activeElement?.textContent).toBe("Browser settings…");
    press("ArrowDown");
    expect(document.activeElement).toBe(items()[0]);
    press("ArrowUp");
    expect(document.activeElement?.textContent).toBe("Browser settings…");
    expect(reached).toEqual([]);
  });

  it("Return takes the focused row: the host's switch, and the list closes — the desk picks nothing up", async () => {
    const d = doorOf();
    render();
    open(d.door);
    press("ArrowDown");
    press("ArrowDown");
    press("Enter");
    await settle();
    expect(d.choose.mock.calls).toEqual([["pane-1", HOME]]);
    expect(store.state()).toBeNull();
    expect(reached).toEqual([]);
  });

  it("Space presses the focused row (New browser profile… opens its Name field), and the desk does not pan", () => {
    render();
    open(doorOf().door);
    press("ArrowUp");
    expect(document.activeElement?.textContent).toBe("New browser profile…");
    press(" ");
    expect(host.querySelector(".vf-profile-menu-input")).not.toBeNull();
    expect(reached).toEqual([]);
  });

  it("BP mend 4 (Q7): it holds the keyboard as a kind that holds it does — the desk's chords stand down for its keys", () => {
    render();
    open(doorOf().door);
    expect(menu()?.hasAttribute("data-canvas-keyboard")).toBe(true);
    expect(keyboardClaimOf(document.activeElement).claimed).toBe(true);
  });

  it("BP mend 4 (Q8): Tab and ⇧Tab stay inside it, round its ends, the Name field and Create among its stops", () => {
    render();
    open({ ...doorOf().door, openSettings: () => true });
    const tab = (shiftKey = false) =>
      act(() => {
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true }),
        );
      });
    expect(document.activeElement).toBe(items()[0]);
    tab(true);
    expect(document.activeElement?.textContent).toBe("Browser settings…");
    tab();
    expect(document.activeElement).toBe(items()[0]);
    // the Name field open: its field and Create are stops, in the list's order
    act(() => host.querySelector<HTMLButtonElement>('[data-act="new-profile"]')?.click());
    const seen: string[] = [];
    for (let i = 0; i < 8; i += 1) {
      tab();
      const at = document.activeElement as HTMLElement | null;
      expect(host.contains(at)).toBe(true);
      seen.push(at?.className ?? "");
    }
    // from the Name field (it takes the focus as it opens): Create, Browser settings…, the three profiles, New browser
    // profile…, and round again
    expect(seen).toEqual([
      "vf-profile-menu-make",
      "vf-menu-row",
      "vf-menu-row",
      "vf-menu-row",
      "vf-menu-row",
      "vf-menu-row",
      "vf-profile-menu-input",
      "vf-profile-menu-make",
    ]);
    expect(reached).toEqual([]);
  });

  it("BP mend 4 (Q8): Return and Space press Create as they press a row", async () => {
    for (const key of ["Enter", " "]) {
      const d = doorOf({ is: "chosen", id: "p-made0000000000000000" });
      render();
      open(d.door);
      act(() => host.querySelector<HTMLButtonElement>('[data-act="new-profile"]')?.click());
      const input = host.querySelector<HTMLInputElement>(".vf-profile-menu-input");
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, "Clients");
        input?.dispatchEvent(new Event("input", { bubbles: true }));
      });
      act(() => host.querySelector<HTMLButtonElement>(".vf-profile-menu-make")?.focus());
      press(key);
      await settle();
      expect(d.create.mock.calls, key).toEqual([["pane-1", "Clients"]]);
      expect(reached, key).toEqual([]);
    }
  });

  it("no key reaches the desk's keymap while it is open — not from a row, not from the page behind it", () => {
    render();
    open(doorOf().door);
    for (const key of ["Backspace", "Delete", "ArrowLeft", "ArrowRight", "x"]) press(key);
    // the focus gone back to the page (a press on the desk's canvas): its keys are still held, and nothing is taken
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    for (const key of ["Backspace", "Delete", "Enter", " "]) press(key, document.body);
    expect(reached).toEqual([]);
    expect(store.state()).not.toBeNull();
    // closed, the desk's keys are the desk's again
    press("Escape");
    expect(store.state()).toBeNull();
    press("Backspace", document.body);
    expect(reached).toEqual(["Backspace"]);
  });
});

// BP mend 3 (2026-11-28; DESIGN.md §8 "Its list": it closes as a choice's list does) — it closes once what it grew from
// moves (a zoom, a camera move, the pane moved: the window's list follows its badge), under the palette's scrim, and Esc
// in its Name field puts the value back first.
describe("BP mend 3 — the badge's list closes as a choice's list does", () => {
  const typeName = (value: string) =>
    act(() => {
      const input = host.querySelector<HTMLInputElement>(".vf-profile-menu-input");
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, value);
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const escIn = (target: EventTarget) =>
    act(() => {
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });

  it("Esc in its Name field puts the value back first; Esc again closes the list", () => {
    render();
    open(doorOf().door);
    act(() => host.querySelector<HTMLButtonElement>('[data-act="new-profile"]')?.click());
    typeName("Clie");
    const input = host.querySelector<HTMLInputElement>(
      ".vf-profile-menu-input",
    ) as HTMLInputElement;
    escIn(input);
    expect(store.state()).not.toBeNull();
    expect(host.querySelector<HTMLInputElement>(".vf-profile-menu-input")?.value).toBe("");
    escIn(input);
    expect(store.state()).toBeNull();
  });

  it("closes once what it grew from moves: the window's list follows its badge, and stops following once closed", () => {
    let moved: (() => void) | undefined;
    let stopped = 0;
    render();
    act(() => {
      store.open({
        key: "pane-1",
        badge: { x0: 400, y0: 200, x1: 450, y1: 216 },
        view: { width: 1280, height: 800 },
        door: doorOf().door,
        follow: (close) => {
          moved = close;
          return () => {
            stopped += 1;
          };
        },
      });
    });
    expect(moved).toBeDefined();
    act(() => moved?.());
    expect(store.state()).toBeNull();
    expect(stopped).toBe(1);
  });

  it("followBadge closes on a move of the camera or the pane, never on a change that moves neither", () => {
    let told: (() => void) | undefined;
    let stand = "0 0 1 10 10 300 200";
    const close = vi.fn();
    const stop = followBadge({
      watch: (fn) => {
        told = fn;
        return () => {
          told = undefined;
        };
      },
      stand: () => stand,
    })(close);
    told?.();
    expect(close).not.toHaveBeenCalled();
    stand = "0 0 1.25 10 10 300 200";
    told?.();
    expect(close).toHaveBeenCalledTimes(1);
    stop();
    expect(told).toBeUndefined();
  });

  it("is hidden under the palette's scrim, as whenever the bar would hide", () => {
    const none = { covered: false, boardOut: false, docsOpen: false, showSettings: false };
    expect(profileMenuHidden({ ...none, paletteOpen: false })).toBe(false);
    expect(profileMenuHidden({ ...none, paletteOpen: true })).toBe(true);
    for (const key of Object.keys(none))
      expect(profileMenuHidden({ ...none, [key]: true, paletteOpen: false }), key).toBe(true);
    const chrome = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../src/field/ChromeLayer.tsx"),
      "utf8",
    );
    expect(chrome).toContain(
      "hidden={profileMenuHidden({ covered, boardOut, docsOpen, showSettings, paletteOpen })}",
    );
  });
});
