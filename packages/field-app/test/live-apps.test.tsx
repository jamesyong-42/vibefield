// @vitest-environment happy-dom

import type { ArtifactView } from "@vibefield/contracts";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveApps } from "../src/frame/apps/LiveApps";
import type { MadeAppsClient } from "../src/frame/apps/made-apps";
import { SurfaceErrorBoundary } from "../src/hud/PluginSurfaceSlot";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root !== null) act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  vi.useRealTimers();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function client(
  artifacts: ArtifactView[],
  request: MadeAppsClient["request"] = vi.fn(async () => ({})),
): MadeAppsClient {
  return {
    request,
    subscribe: vi.fn(async (_method, _params, _onEvent) => ({
      snapshot: artifacts,
      unsubscribe: () => undefined,
    })),
  };
}

async function mount(productClient: MadeAppsClient): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<LiveApps client={productClient} />);
    await Promise.resolve();
    await Promise.resolve();
  });
}

function button(label: string): HTMLButtonElement {
  const match = [...(container?.querySelectorAll("button") ?? [])].find(
    (candidate) =>
      candidate.textContent?.trim() === label ||
      candidate.querySelector("strong")?.textContent?.trim() === label ||
      candidate.getAttribute("aria-label") === label ||
      candidate.getAttribute("title") === label,
  );
  // a missing button is a failed expectation, said by its name (a red row fails on its assertion)
  expect(match, `the button "${label}"`).toBeDefined();
  return match as HTMLButtonElement;
}

/** MA-4c (MA-D13 (a): "Artifact" is the code's word, never the screen's) — every word the panel
 * puts on screen or in a name: its text, and each aria-label, title, placeholder and alt. */
function screenWords(): string[] {
  const named = [...(container?.querySelectorAll("*") ?? [])].flatMap((element) =>
    ["aria-label", "title", "placeholder", "alt"]
      .map((attribute) => element.getAttribute(attribute))
      .filter((value): value is string => value !== null),
  );
  return [container?.textContent ?? "", ...named];
}

/** The panel's quiet state: its heading and its line. */
function quietWords(): { title: string | undefined; detail: string | undefined } {
  const state = container?.querySelector(".vf-artifact-quiet");
  return {
    title: state?.querySelector(".vf-ui-empty-state__title")?.textContent ?? undefined,
    detail: state?.querySelector(".vf-ui-empty-state__description")?.textContent ?? undefined,
  };
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

const ARTIFACT: ArtifactView = {
  artifactId: "01J3QH5XX6M8QPK7R2B4F9C1TZ",
  artifactKey: "device-a:01J3QH5XX6M8QPK7R2B4F9C1TZ",
  title: "Vite prototype",
  kind: "proxy",
  originDeviceId: "device-a",
  originDeviceName: "Studio Mac",
  originBootId: "boot-a",
  originOnline: true,
  url: "https://studio-mac.example.ts.net:12000/",
  advertisedAvailability: "active",
  availability: "active",
  availabilityAt: 1_722_000_000_000,
  publishedAt: 1_722_000_000_000,
  updatedAt: 1_722_000_000_000,
  openable: true,
  editable: true,
};

describe("LiveApps", () => {
  it("publishes one exact proxy request even when submit is repeated", async () => {
    const gate = deferred<unknown>();
    const request = vi.fn((method: string, _params?: unknown) =>
      method === "artifact.publish" ? gate.promise : Promise.resolve({}),
    );
    await mount(client([], request));
    act(() => button("Publish…").click());
    act(() => button("Proxy").click());
    act(() => button("HTTPS").click());
    const port = container?.querySelector<HTMLInputElement>('input[type="number"]');
    if (port === null || port === undefined) throw new Error("missing proxy port input");
    act(() => setInputValue(port, "5173"));
    const form = container?.querySelector("form");
    if (form === null || form === undefined) throw new Error("missing proxy form");
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    const publishes = request.mock.calls.filter(([method]) => method === "artifact.publish");
    expect(publishes).toHaveLength(1);
    expect(publishes[0]?.[1]).toMatchObject({
      artifactId: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{26}$/),
      idempotencyKey: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{26}$/),
      title: "localhost:5173",
      source: { kind: "proxy", scheme: "https", port: 5173 },
    });
    await act(async () => gate.resolve({}));
  });

  it("uses the native picker, renders only the basename, and publishes the selected path", async () => {
    const folderPath = "/Users/james/Private Sites/secret-site";
    const request = vi.fn(async (method: string) => {
      if (method === "shell.dialog.pickFolder") return { canceled: false, path: folderPath };
      throw Object.assign(new Error("invalid folder"), {
        kind: "PRECONDITION_FAILED",
        details: { code: "STATIC_ROOT_INVALID" },
      });
    });
    await mount(client([], request));
    act(() => button("Publish…").click());
    await act(async () => button("Folder").click());
    expect(request).toHaveBeenCalledWith("shell.dialog.pickFolder", {
      purpose: "artifact.publish",
    });
    expect(container?.textContent).toContain("secret-site");
    expect(container?.textContent).not.toContain("/Users/james");
    expect(
      [...(container?.querySelectorAll("input") ?? [])].some((input) => input.value === folderPath),
    ).toBe(false);

    const checkbox = container?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    act(() => checkbox?.click());
    const form = container?.querySelector("form");
    await act(async () =>
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
    );
    expect(request).toHaveBeenCalledWith(
      "artifact.publish",
      expect.objectContaining({
        title: "secret-site",
        source: { kind: "folder", path: folderPath, spaFallback: "/index.html" },
      }),
    );
    expect(container?.textContent).toContain(
      "That folder cannot be served. Choose another folder.",
    );
  });

  it("AP-3: says a catalog with serves in the same ONE ROW — its serves are icons on the islands — and Publish… turns the panel in place to its step, Publish — Proxy and Folder, its two cards (HN-8, PL-D3; ruling 11)", async () => {
    await mount(client([ARTIFACT]));
    expect(container?.querySelector(".vf-artifact-list"), "no second listing").toBeNull();
    expect(container?.textContent).not.toContain(ARTIFACT.title);
    const row = container?.querySelector(".vf-artifact-empty-row");
    expect(row?.querySelector("span")?.textContent).toBe("Publish a proxy or a folder");
    const buttons = [...(container?.querySelectorAll("button") ?? [])];
    expect(
      buttons.map((found) => found.textContent),
      "one Publish…, no round plus",
    ).toEqual(["Publish…"]);
    act(() => buttons[0]?.click());
    // the act's one name: the step is headed "Publish", never "Add app"
    const heading = (): Element | null | undefined =>
      container?.querySelector(".vf-artifact-flow-heading");
    expect(heading()?.querySelector("strong")?.textContent).toBe("Publish");
    expect(heading()?.querySelector("small")?.textContent).toBe(
      "Choose what this computer should share.",
    );
    expect(container?.textContent).not.toContain("Add app");
    // its two choices stand together, the pair the island lays side by side as cards
    expect(
      [...(container?.querySelectorAll(".vf-artifact-choices > .vf-artifact-choice") ?? [])].map(
        (choice) => choice.querySelector("strong")?.textContent,
      ),
    ).toEqual(["Proxy", "Folder"]);
    expect(button("Proxy")).not.toBeNull();
    expect(button("Folder")).not.toBeNull();
    act(() => button("Back").click());
    expect(container?.querySelector(".vf-artifact-empty-row")).not.toBeNull();
  });

  it("says an empty catalog in ONE ROW, in the act's name — Publish a proxy or a folder — with one Publish…, which opens the step (HN-8, ruling 11; MA-D16)", async () => {
    await mount(client([]));
    // MA-D16 (2026-11-24): no quiet state, no art and no heading: they filled the open sheet above the
    // person's own apps, and "No apps yet" was false while those stood below
    expect(container?.querySelector(".vf-artifact-quiet")).toBeNull();
    expect(container?.textContent).not.toContain("No apps yet");
    const quiet = container?.querySelector(".vf-artifact-empty-row");
    expect(quiet?.querySelector("span")?.textContent).toBe("Publish a proxy or a folder");
    const buttons = [...(quiet?.querySelectorAll("button") ?? [])];
    expect(buttons.map((found) => found.textContent)).toEqual(["Publish…"]);
    act(() => buttons[0]?.click());
    expect(container?.querySelector(".vf-artifact-flow-heading strong")?.textContent).toBe(
      "Publish",
    );
    expect(button("Proxy")).not.toBeNull();
  });

  it("draws no close of its own: the shelf's Escape, its dim and its button close it (HN-8)", async () => {
    await mount(client([ARTIFACT]));
    expect(container?.textContent).not.toContain("Close panel");
    expect(container?.querySelector(".vf-artifact-close")).toBeNull();
  });
});

describe("FL-2: the panel is the window's", () => {
  it("a panel that throws is held to its own group, in Live's words", async () => {
    function Boom(): null {
      throw new Error("boom");
    }
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <SurfaceErrorBoundary surfaceId="live-apps" title="Live apps unavailable">
          <Boom />
        </SurfaceErrorBoundary>,
      );
      await Promise.resolve();
    });
    expect(container.textContent).toContain("Live apps unavailable");
  });
});

describe('LiveApps says Live, in Apps\' words (MA-4c; MA-D13 (a); DESIGN.md §8 "Artifacts — the Artifacts shelf\'s contents" as amended, §9 "Apps")', () => {
  /** Mount again over another client, the last mount let go first. */
  async function remount(productClient: MadeAppsClient): Promise<void> {
    if (root !== null) act(() => root?.unmount());
    root = null;
    container?.remove();
    container = null;
    await mount(productClient);
  }

  /** A client whose catalog never answers: the panel is still reading it. */
  function unanswered(): MadeAppsClient {
    return {
      request: vi.fn(async () => ({})),
      subscribe: vi.fn(() => new Promise<never>(() => undefined)),
    };
  }

  it("heads its island Live — its header and its region — and keeps its quiet count as it stands", async () => {
    await mount(client([ARTIFACT]));
    const panel = container?.querySelector("section.vf-artifact-panel");
    expect(panel?.querySelector(".vf-artifact-header h2")?.textContent).toBe("Live");
    expect(panel?.getAttribute("aria-label")).toBe("Live");
    // ‹for James›: the header's quiet count, kept as it stands until he words it
    expect(container?.querySelector(".vf-artifact-header span")?.textContent).toBe("1 shared");
  });

  it("says its quiet states in Apps' words: reading, a catalog it cannot read, a build without it", async () => {
    await mount(unanswered());
    expect(quietWords()).toEqual({
      title: "Loading live apps",
      detail: "Reading the shared catalog…",
    });
    await remount(client([{ artifactId: "not-an-id" } as unknown as ArtifactView]));
    expect(quietWords()).toEqual({
      title: "Live apps unavailable",
      detail: "The app catalog could not be read.",
    });
    await remount({
      request: vi.fn(async () => ({})),
      subscribe: vi.fn(async () => {
        throw { kind: "NOT_FOUND" };
      }),
    });
    expect(quietWords()).toEqual({
      title: "Live apps unavailable",
      detail: "Live apps are unavailable in this build.",
    });
  });

  it("says a publish's failure in Apps' words: the limit (an act on a serve says its own on the shelf, AP-3)", async () => {
    const limited = vi.fn(async (method: string) => {
      if (method === "artifact.publish") throw { kind: "RESOURCE_EXHAUSTED" };
      return {};
    });
    await mount(client([], limited));
    act(() => button("Publish…").click());
    act(() => button("Proxy").click());
    const port = container?.querySelector<HTMLInputElement>('input[type="number"]');
    expect(port, "the proxy step's port").not.toBeNull();
    act(() => setInputValue(port as HTMLInputElement, "5173"));
    await act(async () =>
      container
        ?.querySelector("form")
        ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
    );
    expect(container?.querySelector('[role="alert"]')?.textContent).toBe(
      "The app limit has been reached.",
    );
  });

  it("says a catalog fieldd refused for room in the load's own line, never as the app limit, which a limit of the apps' own still reads (item 476)", async () => {
    /** A client whose catalog is refused with `refusal`. */
    const refused = (refusal: unknown): MadeAppsClient => ({
      request: vi.fn(async () => ({})),
      subscribe: vi.fn(async () => {
        throw refusal;
      }),
    });
    // fieldd's refusal of a subscribe for want of room wears the kind a limit wears, and its
    // details say what ran out: subscriptions, never apps
    await mount(
      refused({
        kind: "RESOURCE_EXHAUSTED",
        message: "this connection holds too many live subscriptions",
        details: { resource: "subscriptions", limit: 8 },
      }),
    );
    expect(quietWords()).toEqual({
      title: "Live apps unavailable",
      detail: "Could not load live apps. Try again.",
    });
    expect(container?.textContent).not.toContain("The app limit has been reached.");
    // and none of fieldd's words for it is drawn or named
    expect(screenWords().filter((words) => /connection|subscriptions/iu.test(words))).toEqual([]);
    // a limit that names no subscriptions is the apps' own: the load reads it as an act does
    await remount(refused({ kind: "RESOURCE_EXHAUSTED" }));
    expect(quietWords()).toEqual({
      title: "Live apps unavailable",
      detail: "The app limit has been reached.",
    });
    await remount(refused({ kind: "RESOURCE_EXHAUSTED", details: { limit: 64 } }));
    expect(quietWords().detail).toBe("The app limit has been reached.");
  });

  it("asks again by itself for a catalog fieldd refused for room, and its line goes when the catalog comes (item 473)", async () => {
    vi.useFakeTimers();
    let asks = 0;
    await mount({
      request: vi.fn(async () => ({})),
      subscribe: vi.fn(async () => {
        asks += 1;
        if (asks === 1) {
          throw {
            kind: "RESOURCE_EXHAUSTED",
            message: "this connection holds too many live subscriptions",
            details: { resource: "subscriptions", limit: 8 },
          };
        }
        return { snapshot: [ARTIFACT], unsubscribe: () => undefined };
      }),
    });
    expect(quietWords()).toEqual({
      title: "Live apps unavailable",
      detail: "Could not load live apps. Try again.",
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(asks, "the catalog was asked again").toBe(2);
    expect(container?.textContent).not.toContain("Live apps unavailable");
    expect(container?.querySelector(".vf-artifact-header span")?.textContent).toBe("1 shared");
  });

  it('never says "artifact" — the code\'s word — in anything it draws or names, in any state (MA-D13 (a); L17)', async () => {
    const said: string[] = [];
    const away: ArtifactView = {
      ...ARTIFACT,
      artifactId: "01J3QH5XX6M8QPK7R2B4F9C1TY",
      artifactKey: "device-b:01J3QH5XX6M8QPK7R2B4F9C1TY",
      title: "Docs",
      originDeviceName: "mini",
      originOnline: false,
      availability: "offline",
      openable: false,
      editable: false,
    };
    // a catalog with serves (each an icon on the islands since AP-3; the island says its row)
    await mount(client([ARTIFACT, away]));
    said.push(...screenWords());
    // the Publish step, and its proxy step
    act(() => button("Publish…").click());
    said.push(...screenWords());
    act(() => button("Proxy").click());
    said.push(...screenWords());
    // the empty catalog, the reading and the unreadable one
    await remount(client([]));
    said.push(...screenWords());
    await remount(unanswered());
    said.push(...screenWords());
    await remount(client([{ artifactId: "not-an-id" } as unknown as ArtifactView]));
    said.push(...screenWords());
    expect(said.filter((words) => /artifact/iu.test(words))).toEqual([]);
  });
});
