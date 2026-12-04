// @vitest-environment happy-dom
/**
 * The liquid glass (DESIGN.md §5 "The liquid glass"; LG-1, 2026-12-03): the design kit's `/glass` leaf. The rows: the
 * lens's map, pure (the flat middle at 128, the rim's push and its band, the corners, the symmetry); the registry (one
 * `<svg>` per document, one `<filter>` per size kept with its count of wearers and removed with its last, the probe's
 * four primitives); the wearer's rules with a fake ResizeObserver (a moving piece is not bent, a settled one is, no
 * glass on glass, nothing where the lens cannot be worn, a wearer that leaves lets its lens go); and the material's
 * sheet and tokens, held to DESIGN.md's numbers.
 *
 * happy-dom draws no 2D canvas and computes no tokens, so the rows hand the registry a canvas that encodes nothing
 * and stand the tokens on the wearer's own style, as the root's cascade stands them in the app.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  acquireLens,
  GLASS_CLASS,
  GLASS_LENS_ATTRIBUTE,
  GLASS_LENS_PROPERTY,
  GLASS_SETTLE_MS,
  LENS_FLAT,
  LENS_SVG_CLASS,
  type LensSpec,
  lensMap,
  useGlassLens,
} from "@vibefield/design-kit/glass";
import { act, type CSSProperties, type ReactElement, type ReactNode, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GlassFramePlate, GlassTierPlate } from "../src/design-system/GlassPreview";
import { HeadPlaceView } from "../src/frame/HeadView";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HERE = dirname(fileURLToPath(import.meta.url));
const KIT = join(HERE, "..", "..", "design-kit", "src");
const GLASS_CSS = readFileSync(join(KIT, "glass", "glass.css"), "utf8");
const TOKENS = readFileSync(join(KIT, "tokens.css"), "utf8");
const DESIGN = readFileSync(join(HERE, "..", "..", "..", "DESIGN.md"), "utf8");

/** One pixel of a map: [red, green, blue, alpha]. */
const pixel = (map: Uint8ClampedArray, width: number, x: number, y: number): number[] => {
  const at = (y * width + x) * 4;
  return [map[at] ?? -1, map[at + 1] ?? -1, map[at + 2] ?? -1, map[at + 3] ?? -1];
};

describe("the lens's map (lens-map.ts, pure)", () => {
  it("is width × height RGBA, flat (128, 128, 128, opaque) in the middle", () => {
    const map = lensMap(300, 52, 26, 14);
    expect(map).toHaveLength(300 * 52 * 4);
    expect(pixel(map, 300, 150, 26)).toEqual([LENS_FLAT, LENS_FLAT, LENS_FLAT, 255]);
    // blue and alpha are the same everywhere
    for (let at = 0; at < map.length; at += 4) {
      expect(map[at + 2]).toBe(128);
      expect(map[at + 3]).toBe(255);
    }
  });

  it("pushes out of the piece at its rim, along the rim's normal — the rim draws what is behind it inward", () => {
    // a 200 × 100 card, corners 20, band 14: the middle of each straight edge
    const map = lensMap(200, 100, 20, 14);
    const atRim = Math.round(128 - (1 - 0.5 / 14) ** 2 * 127);
    expect(pixel(map, 200, 0, 50)).toEqual([atRim, 128, 128, 255]); // left: read from further left
    expect(pixel(map, 200, 199, 50)).toEqual([256 - atRim, 128, 128, 255]); // right: further right
    expect(pixel(map, 200, 100, 0)).toEqual([128, atRim, 128, 255]); // top: further up
    expect(pixel(map, 200, 100, 99)).toEqual([128, 256 - atRim, 128, 255]); // foot: further down
  });

  it("eases the push as the square of the depth, and pushes nothing from the band's inner edge in", () => {
    const map = lensMap(200, 100, 20, 14);
    const red = (x: number): number => pixel(map, 200, x, 50)[0] ?? -1;
    // depth 7.5 into a band of 14: (1 − 7.5/14)² of the full push
    expect(red(7)).toBe(Math.round(128 - (1 - 7.5 / 14) ** 2 * 127));
    // pixels 0…13 push, every one less than the last; from 14 (depth 14.5) on, nothing
    for (let x = 1; x < 14; x++) expect(red(x)).toBeGreaterThanOrEqual(red(x - 1));
    expect(red(12)).toBeLessThan(128);
    for (let x = 14; x <= 100; x++) expect(red(x)).toBe(128);
  });

  it("pushes nothing outside a rounded corner, and along the corner's own normal on its arc", () => {
    const map = lensMap(300, 52, 26, 14);
    // the very corner pixel lies outside the 26 arc
    expect(pixel(map, 300, 0, 0)).toEqual([128, 128, 128, 255]);
    expect(pixel(map, 300, 299, 51)).toEqual([128, 128, 128, 255]);
    // on the diagonal just inside the arc, the push is up and to the left alike
    const [r, g] = pixel(map, 300, 8, 8);
    expect(r).toBeLessThan(128);
    expect(r).toBe(g);
  });

  it("is symmetric: left against right and top against foot, to the rounding of a byte", () => {
    for (const [w, h, radius] of [
      [300, 52, 26],
      [40, 40, 20],
      [221, 40, 20],
    ] as const) {
      const map = lensMap(w, h, radius, 14);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const [r = 0, g = 0] = pixel(map, w, x, y);
          const [mirrorR = 0, sameG = 0] = pixel(map, w, w - 1 - x, y);
          expect(Math.abs(r - 128 + (mirrorR - 128))).toBeLessThanOrEqual(1);
          expect(Math.abs(g - sameG)).toBeLessThanOrEqual(1);
          const [sameR = 0, mirrorG = 0] = pixel(map, w, x, h - 1 - y);
          expect(Math.abs(g - 128 + (mirrorG - 128))).toBeLessThanOrEqual(1);
          expect(Math.abs(r - sameR)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("takes the band as the radius where the radius is smaller, holds the radius to half the shorter side, rounds the box, and bends nothing with square corners", () => {
    expect(lensMap(40, 40, 20, 40)).toEqual(lensMap(40, 40, 20, 20));
    expect(lensMap(40, 40, 99, 14)).toEqual(lensMap(40, 40, 20, 14));
    expect(lensMap(39.6, 40.4, 20, 14)).toEqual(lensMap(40, 40, 20, 14));
    expect(lensMap(80, 40, 0, 14).every((byte, at) => byte === (at % 4 === 3 ? 255 : 128))).toBe(
      true,
    );
    expect(lensMap(0, 40, 20, 14)).toHaveLength(0);
  });
});

/** The tokens' numbers (DESIGN.md §5), as a wearer reads them. */
const NUMBERS = { band: 14, blur: 3, scale: 40, saturate: 1.4 } as const;
const spec = (width: number, height: number, radius: number): LensSpec => ({
  width,
  height,
  radius,
  ...NUMBERS,
});

/** A 2D canvas that encodes nothing: the map's bytes are put and a data URL comes back. */
let encoded = 0;
function standInCanvas(): void {
  encoded = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return {
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => {
        encoded += 1;
      },
    } as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement["getContext"]);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AA");
}

const lensSvgs = (): NodeListOf<SVGSVGElement> =>
  document.querySelectorAll<SVGSVGElement>(`svg.${LENS_SVG_CLASS}`);
const filters = (): string[] =>
  [...document.querySelectorAll(`svg.${LENS_SVG_CLASS} filter`)].map((filter) => filter.id);

describe("the lenses (lens-registry.ts): one <svg> per document, one <filter> per size, counted", () => {
  beforeEach(standInCanvas);
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("makes the probe's filter for a size — image, blur, displacement, saturation — in the page's pixels", () => {
    const lens = acquireLens(document, spec(300, 52, 26));
    expect(lens?.id).toBe("vf-glass-lens-300x52r26-14-3-40-1_4");
    expect(lensSvgs()).toHaveLength(1);
    const svg = lensSvgs()[0];
    expect(svg?.getAttribute("width")).toBe("0");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    const filter = svg?.querySelector("filter");
    expect(filter?.getAttribute("primitiveUnits")).toBe("userSpaceOnUse");
    expect(filter?.getAttribute("color-interpolation-filters")).toBe("sRGB");
    expect([filter?.getAttribute("width"), filter?.getAttribute("height")]).toEqual([
      "100%",
      "100%",
    ]);
    const steps = [...(filter?.children ?? [])];
    expect(steps.map((step) => step.tagName.toLowerCase())).toEqual([
      "feimage",
      "fegaussianblur",
      "fedisplacementmap",
      "fecolormatrix",
    ]);
    const [image, blur, bend, saturate] = steps;
    expect(image?.getAttribute("href")).toBe("data:image/png;base64,AA");
    expect([image?.getAttribute("width"), image?.getAttribute("height")]).toEqual(["300", "52"]);
    expect(image?.getAttribute("preserveAspectRatio")).toBe("none");
    expect(blur?.getAttribute("in")).toBe("SourceGraphic");
    expect(blur?.getAttribute("stdDeviation")).toBe("3");
    expect(bend?.getAttribute("in")).toBe(blur?.getAttribute("result"));
    expect(bend?.getAttribute("in2")).toBe(image?.getAttribute("result"));
    expect(bend?.getAttribute("scale")).toBe("40");
    expect([
      bend?.getAttribute("xChannelSelector"),
      bend?.getAttribute("yChannelSelector"),
    ]).toEqual(["R", "G"]);
    expect(saturate?.getAttribute("in")).toBe(bend?.getAttribute("result"));
    expect([saturate?.getAttribute("type"), saturate?.getAttribute("values")]).toEqual([
      "saturate",
      "1.4",
    ]);
    lens?.release();
  });

  it("makes a size once and shares it, counting its wearers; the last to let go removes it, and the <svg> with the last lens", () => {
    const first = acquireLens(document, spec(40, 40, 20));
    const second = acquireLens(document, spec(40.2, 39.8, 20));
    expect(second?.id).toBe(first?.id);
    expect(encoded).toBe(1);
    expect(filters()).toEqual([first?.id]);
    const pill = acquireLens(document, spec(221, 40, 20));
    expect(filters()).toEqual([first?.id, pill?.id]);
    first?.release();
    first?.release(); // a second call does nothing: the circle's other wearer still holds it
    expect(filters()).toEqual([first?.id, pill?.id]);
    second?.release();
    expect(filters()).toEqual([pill?.id]);
    expect(lensSvgs()).toHaveLength(1);
    pill?.release();
    expect(filters()).toEqual([]);
    expect(lensSvgs()).toHaveLength(0);
    // made again from nothing when a wearer comes back
    const again = acquireLens(document, spec(40, 40, 20));
    expect(filters()).toEqual([again?.id]);
    expect(encoded).toBe(3);
    again?.release();
  });

  it("leaves a pill that passed through many sizes no pile", () => {
    let held = acquireLens(document, spec(100, 40, 20));
    for (let width = 101; width < 160; width++) {
      const next = acquireLens(document, spec(width, 40, 20));
      held?.release();
      held = next;
    }
    expect(filters()).toEqual([held?.id]);
    held?.release();
    expect(lensSvgs()).toHaveLength(0);
  });

  it("makes a lens per set of numbers, so a size made under other tokens is never mistaken for it", () => {
    const one = acquireLens(document, spec(40, 40, 20));
    const other = acquireLens(document, { ...spec(40, 40, 20), saturate: 1.2 });
    expect(other?.id).not.toBe(one?.id);
    one?.release();
    other?.release();
  });

  it("makes nothing for a box under a pixel, or where the document has no 2D canvas", () => {
    expect(acquireLens(document, spec(0.4, 40, 20))).toBeNull();
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    expect(acquireLens(document, spec(40, 40, 20))).toBeNull();
    expect(lensSvgs()).toHaveLength(0);
  });
});

// ── the wearer's rules ────────────────────────────────────────────────────────────────────────────────────────────

const observed = new Map<Element, ResizeObserverCallback>();
class FakeResizeObserver {
  readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe(element: Element): void {
    observed.set(element, this.callback);
  }
  unobserve(element: Element): void {
    observed.delete(element);
  }
  disconnect(): void {
    for (const [element, callback] of observed)
      if (callback === this.callback) observed.delete(element);
  }
}

/** The browser says the element's border box is now `width × height`. */
function resize(element: Element, width: number, height: number): void {
  const callback = observed.get(element);
  if (callback === undefined) throw new Error("not observed");
  act(() => {
    callback(
      [{ target: element, borderBoxSize: [{ inlineSize: width, blockSize: height }] }] as never,
      {} as ResizeObserver,
    );
  });
}

let supports = true;
let root: Root | null = null;
let host: HTMLElement;

/** The tokens and the corner as the cascade stands them on a wearer. */
const WEARER_STYLE = {
  borderRadius: "20px",
  "--vf-glass-band": "14px",
  "--vf-glass-lens-blur": "3px",
  "--vf-glass-scale": "40px",
  "--vf-glass-saturate": "1.4",
} as CSSProperties;

function Wearer({ id, children }: { id: string; children?: ReactNode }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useGlassLens(ref);
  return (
    <div ref={ref} id={id} className={GLASS_CLASS} style={WEARER_STYLE}>
      {children}
    </div>
  );
}

function mount(node: ReactElement): void {
  root = createRoot(host);
  act(() => root?.render(node));
}

const $ = (id: string): HTMLElement => {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`no #${id}`);
  return element;
};
const lensOn = (id: string): string | null =>
  $(id).hasAttribute(GLASS_LENS_ATTRIBUTE)
    ? $(id).style.getPropertyValue(GLASS_LENS_PROPERTY)
    : null;
const wait = (ms: number): void => {
  act(() => vi.advanceTimersByTime(ms));
};

/** The border box the layout gives each element at mount, by id, as a browser answers `offsetWidth`/`offsetHeight`
 * (happy-dom lays nothing out, so an element not named here is 0 × 0). */
const laidOut = new Map<string, readonly [number, number]>();
function standLayout(): void {
  laidOut.clear();
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return laidOut.get(this.id)?.[0] ?? 0;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return laidOut.get(this.id)?.[1] ?? 0;
  });
}

describe("a wearer (use-glass-lens.ts): bent only while it stands still", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    standInCanvas();
    supports = true;
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("CSS", {
      supports: (property: string, value?: string) =>
        supports && property === "backdrop-filter" && value === "url(#a)",
    });
    standLayout();
    host = document.createElement("div");
    document.body.append(host);
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    observed.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("holds the plain glass while its size moves, and puts the lens for the settled size on once it has held still", () => {
    mount(<Wearer id="line" />);
    resize($("line"), 300, 52);
    wait(GLASS_SETTLE_MS - 1);
    expect(lensOn("line")).toBeNull();
    // still moving: each change puts the settle off again
    resize($("line"), 301, 52);
    wait(GLASS_SETTLE_MS - 1);
    expect(lensOn("line")).toBeNull();
    resize($("line"), 300, 52);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("line")).toBe("url(#vf-glass-lens-300x52r20-14-3-40-1_4)");
    expect(filters()).toEqual(["vf-glass-lens-300x52r20-14-3-40-1_4"]);
  });

  it("takes the lens off the moment the size moves again, letting the old size go, and settles on the new one", () => {
    mount(<Wearer id="pill" />);
    resize($("pill"), 120, 40);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("pill")).toBe("url(#vf-glass-lens-120x40r20-14-3-40-1_4)");
    resize($("pill"), 140, 40);
    expect(lensOn("pill")).toBeNull();
    expect($("pill").style.getPropertyValue(GLASS_LENS_PROPERTY)).toBe("");
    expect(filters()).toEqual([]);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("pill")).toBe("url(#vf-glass-lens-140x40r20-14-3-40-1_4)");
    expect(filters()).toEqual(["vf-glass-lens-140x40r20-14-3-40-1_4"]);
  });

  // LG-1g — a piece that mounts at a size is not moving: it wears its lens from its first frame, and the settle is
  // for a size that has moved since
  it("wears the lens for the size it mounts at from its first frame, before any timer runs", () => {
    laidOut.set("line", [300, 52]);
    mount(<Wearer id="line" />);
    expect(lensOn("line")).toBe("url(#vf-glass-lens-300x52r20-14-3-40-1_4)");
    expect(filters()).toEqual(["vf-glass-lens-300x52r20-14-3-40-1_4"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves that lens on when the observer first reports the size it was just given, and arms no timer", () => {
    laidOut.set("line", [300, 52]);
    mount(<Wearer id="line" />);
    resize($("line"), 300, 52);
    expect(lensOn("line")).toBe("url(#vf-glass-lens-300x52r20-14-3-40-1_4)");
    expect(vi.getTimerCount()).toBe(0);
    // a fractional border box that rounds to the lens's size is that size
    resize($("line"), 300.4, 51.6);
    expect(lensOn("line")).toBe("url(#vf-glass-lens-300x52r20-14-3-40-1_4)");
    expect(vi.getTimerCount()).toBe(0);
    expect(encoded).toBe(1);
  });

  it("still takes a mounted lens off at once on a real change of size, and puts the new one on after the settle", () => {
    laidOut.set("pill", [120, 40]);
    mount(<Wearer id="pill" />);
    resize($("pill"), 120, 40);
    expect(lensOn("pill")).toBe("url(#vf-glass-lens-120x40r20-14-3-40-1_4)");
    resize($("pill"), 140, 40);
    expect(lensOn("pill")).toBeNull();
    expect(filters()).toEqual([]);
    expect(vi.getTimerCount()).toBe(1);
    wait(GLASS_SETTLE_MS - 1);
    expect(lensOn("pill")).toBeNull();
    wait(1);
    expect(lensOn("pill")).toBe("url(#vf-glass-lens-140x40r20-14-3-40-1_4)");
  });

  it("gives a piece mounted at no size its lens by the settle, once it has one", () => {
    mount(<Wearer id="line" />);
    expect(lensOn("line")).toBeNull();
    expect(lensSvgs()).toHaveLength(0);
    // the observer's first report: still no size, so nothing to wear after the settle either
    resize($("line"), 0, 0);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("line")).toBeNull();
    resize($("line"), 300, 52);
    expect(lensOn("line")).toBeNull();
    wait(GLASS_SETTLE_MS);
    expect(lensOn("line")).toBe("url(#vf-glass-lens-300x52r20-14-3-40-1_4)");
  });

  it("shares one lens between wearers of one size", () => {
    mount(
      <>
        <Wearer id="left" />
        <Wearer id="right" />
      </>,
    );
    resize($("left"), 40, 40);
    resize($("right"), 40, 40);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("left")).toBe(lensOn("right"));
    expect(filters()).toHaveLength(1);
    expect(encoded).toBe(1);
  });

  it("gives no lens to a wearer inside another wearer — no glass on glass", () => {
    mount(
      <Wearer id="outer">
        <Wearer id="inner" />
      </Wearer>,
    );
    resize($("outer"), 300, 52);
    resize($("inner"), 40, 40);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("outer")).not.toBeNull();
    expect(lensOn("inner")).toBeNull();
    expect(filters()).toHaveLength(1);
  });

  it("does nothing where the browser cannot take an SVG filter as a backdrop filter", () => {
    supports = false;
    mount(<Wearer id="line" />);
    expect(observed.size).toBe(0);
    wait(GLASS_SETTLE_MS * 4);
    expect(lensOn("line")).toBeNull();
    expect(lensSvgs()).toHaveLength(0);
  });

  it("lets its lens go when it stops wearing the class, and when it unmounts", async () => {
    mount(<Wearer id="circle" />);
    resize($("circle"), 40, 40);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("circle")).not.toBeNull();
    // the class goes (a piece folded into a bar wears none): the lens goes with it and does not come back
    $("circle").classList.remove(GLASS_CLASS);
    await act(async () => {
      await Promise.resolve();
    });
    expect(lensOn("circle")).toBeNull();
    wait(GLASS_SETTLE_MS);
    expect(lensOn("circle")).toBeNull();
    expect(filters()).toEqual([]);
    // worn again, it settles again
    $("circle").classList.add(GLASS_CLASS);
    await act(async () => {
      await Promise.resolve();
    });
    wait(GLASS_SETTLE_MS);
    expect(lensOn("circle")).not.toBeNull();
    act(() => root?.unmount());
    root = null;
    expect(lensSvgs()).toHaveLength(0);
    expect(observed.size).toBe(0);
  });

  it("makes no lens where a token cannot be read, and the Line tier stands", () => {
    mount(<Wearer id="line" />);
    $("line").style.removeProperty("--vf-glass-scale");
    resize($("line"), 300, 52);
    wait(GLASS_SETTLE_MS);
    expect(lensOn("line")).toBeNull();
    expect(lensSvgs()).toHaveLength(0);
  });
});

// ── the material's sheet and tokens ──────────────────────────────────────────────────────────────────────────────

const escaped = (selector: string): string => selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** One rule's declarations in a sheet, by its exact selector at a line's start, whitespace folded. */
const ruleIn = (sheet: string, selector: string): string =>
  (sheet.match(new RegExp(`^${escaped(selector)} \\{([^}]*)\\}`, "m"))?.[1] ?? "").replace(
    /\s+/g,
    " ",
  );
/** A token's value in a block of tokens.css (`:root` or `.dark`). */
const token = (block: ":root" | ".dark", name: string): string => {
  const at = TOKENS.indexOf(`\n${block} {`);
  const body = TOKENS.slice(at, TOKENS.indexOf("\n}", at));
  return (body.match(new RegExp(`${name}:\\s*([^;]*);`))?.[1] ?? "").replace(/\s+/g, " ");
};

describe("the material's sheet (glass.css) and its tokens, held to DESIGN.md §5", () => {
  it("is the Line tier at its base, by day and by night", () => {
    expect(ruleIn(GLASS_CSS, ".vf-glass")).toBe(
      " background: color-mix(in srgb, var(--vf-chrome-solid) 88%, transparent); backdrop-filter: blur(24px); box-shadow: 0 0 0 1px var(--vf-hairline), var(--vf-shadow-island); ",
    );
    expect(ruleIn(GLASS_CSS, ".dark .vf-glass")).toBe(
      " background: color-mix(in srgb, var(--vf-chrome-solid) 94%, transparent); box-shadow: 0 0 0 1px var(--vf-hairline-strong), var(--vf-shadow-island), inset 0 1px 0 var(--vf-glass-top-light); ",
    );
  });

  it("wears the lens it is given under the thin tint, the hairline, the island shadow and the lit rim", () => {
    const lens = ruleIn(GLASS_CSS, `.vf-glass[${GLASS_LENS_ATTRIBUTE}]`);
    expect(lens).toContain(
      "background: color-mix(in srgb, var(--vf-chrome-solid) var(--vf-glass-tint), transparent);",
    );
    expect(lens).toContain(`backdrop-filter: var(${GLASS_LENS_PROPERTY}, blur(24px));`);
    expect(lens).toContain(
      "box-shadow: 0 0 0 1px var(--vf-hairline), var(--vf-shadow-island), var(--vf-glass-rim);",
    );
    expect(ruleIn(GLASS_CSS, `.dark .vf-glass[${GLASS_LENS_ATTRIBUTE}]`)).toContain(
      "box-shadow: 0 0 0 1px var(--vf-hairline-strong), var(--vf-shadow-island), var(--vf-glass-rim);",
    );
  });

  it("is the solid chrome with no backdrop filter at all under reduced transparency, lens or not", () => {
    const at = GLASS_CSS.indexOf("@media (prefers-reduced-transparency: reduce) {");
    expect(at).toBeGreaterThan(-1);
    const reduced = GLASS_CSS.slice(at);
    const day = reduced.match(/\.vf-glass,\s*\.vf-glass\[data-glass-lens\] \{([^}]*)\}/)?.[1];
    expect(day?.replace(/\s+/g, " ")).toContain("background: var(--vf-chrome-solid);");
    expect(day).toContain("backdrop-filter: none;");
    const night = reduced.match(
      /\.dark \.vf-glass,\s*\.dark \.vf-glass\[data-glass-lens\] \{([^}]*)\}/,
    )?.[1];
    expect(night).toContain("background: var(--vf-chrome-solid);");
    expect(night).not.toContain("--vf-glass-rim");
  });

  it("travels with its class: the module that defines GLASS_CLASS imports the sheet, and the leaf's index imports nothing", () => {
    // under the kit's `sideEffects` a bundler reaches a re-exported name past the index, so a sheet imported there was
    // dropped from the catalog's bundle (LG-1's first capture: every wearer transparent, no backdrop filter)
    const hook = readFileSync(join(KIT, "glass", "use-glass-lens.ts"), "utf8");
    expect(hook).toMatch(/^import "\.\/glass\.css";$/mu);
    expect(hook).toContain(`export const GLASS_CLASS = "${GLASS_CLASS}";`);
    const index = readFileSync(join(KIT, "glass", "index.ts"), "utf8");
    expect(index).not.toMatch(/^import /mu);
  });

  it("draws every colour from a token", () => {
    expect(GLASS_CSS).not.toMatch(/#[\da-f]{3,8}\b|rgba?\(|hsla?\(|\bwhite\b|\bblack\b/i);
  });

  it("projects DESIGN.md's numbers: the tint and the rim by theme, the lens's four in both lights", () => {
    expect(token(":root", "--vf-glass-tint")).toBe("46%");
    expect(token(".dark", "--vf-glass-tint")).toBe("52%");
    expect(token(":root", "--vf-glass-lens-blur")).toBe("3px");
    expect(token(":root", "--vf-glass-saturate")).toBe("1.4");
    expect(token(":root", "--vf-glass-scale")).toBe("40px");
    expect(token(":root", "--vf-glass-band")).toBe("14px");
    expect(token(":root", "--vf-glass-top-light")).toBe("rgb(255 255 255 / 6%)");
    // the lens's numbers are one set: no theme states its own, so a change of theme never remakes a lens
    for (const name of ["lens-blur", "saturate", "scale", "band"]) {
      expect(token(".dark", `--vf-glass-${name}`), name).toBe("");
    }
    // the rim's three lights, white at 90 / 35 / 30% by day and 28 / 10 / 8% by night
    const alphas = (value: string): string[] =>
      [...value.matchAll(/rgb\(255 255 255 \/ (\d+)%\)/g)].map((match) => match[1] ?? "");
    expect(alphas(token(":root", "--vf-glass-rim"))).toEqual(["90", "35", "30"]);
    expect(alphas(token(".dark", "--vf-glass-rim"))).toEqual(["28", "10", "8"]);
    const doc = DESIGN.replace(/\s+/g, " ");
    for (const words of [
      "`--vf-glass-band` (14)",
      "`--vf-glass-lens-blur`, a standard deviation of 3",
      "`--vf-glass-scale`, 40",
      "`--vf-glass-saturate`, 1.4",
      "`--vf-glass-tint` (46% by day, 52% by night)",
      "white at 90% along the top, 35% along the foot and 30% all round by day; 28, 10 and 8% by night",
      "held still for 120ms",
    ]) {
      expect(doc).toContain(words);
    }
    expect(GLASS_SETTLE_MS).toBe(120);
  });
});

// ── the catalog's plates ─────────────────────────────────────────────────────────────────────────────────────────

const CATALOG = join(HERE, "..", "src", "design-system");

describe("the catalog's liquid glass (docs/UI_SYSTEM.md: the shipping pieces and the kit's own primitive)", () => {
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = "";
  });

  it("stands the four shipping pieces over its busy ground, each wearing the kit's class — never a copy of their markup or CSS", () => {
    host = document.createElement("div");
    document.body.append(host);
    mount(
      <>
        <GlassTierPlate />
        <GlassFramePlate view="canvas" />
        <GlassFramePlate view="covered" />
      </>,
    );
    for (const piece of [".vf-line", ".vf-head-place", ".vf-package-circle", ".vf-peek-find"]) {
      const worn = [...document.querySelectorAll(piece)];
      expect(worn.length, piece).toBeGreaterThan(0);
      for (const element of worn) expect(element.classList.contains(GLASS_CLASS), piece).toBe(true);
    }
    // the tier plate's own specimens wear the kit's class at the four sizes
    const sizes = [...document.querySelectorAll(".vf-ds-glass-piece")].map((piece) => [
      piece.classList.contains(GLASS_CLASS),
      piece.getAttribute("data-size"),
    ]);
    expect(sizes).toEqual([
      [true, "circle"],
      [true, "pill"],
      [true, "circle"],
      [true, "line"],
    ]);
    const fixture = readFileSync(join(CATALOG, "GlassPreview.tsx"), "utf8");
    expect(fixture).toContain("useGlassLens(ref)");
    expect(fixture).not.toMatch(/className="vf-(?:line|head|package|peek|glass)/u);
    expect(fixture).not.toContain("<style");
    const sheet = readFileSync(join(CATALOG, "styles", "foundations.css"), "utf8");
    expect(sheet).not.toMatch(/\.vf-(?:glass|line|head-place|package-circle|peek-find)\b/u);
    // mounted on the page, in Foundations, beside §4–5's elevation
    const page = readFileSync(join(CATALOG, "sections", "FoundationsSection.tsx"), "utf8");
    expect(page).toMatch(/<GlassTierPlate \/>/u);
    expect(page).toMatch(/<GlassFramePlate view="canvas" \/>/u);
    expect(page).toMatch(/<GlassFramePlate view="covered" \/>/u);
  });
});

describe("where the four pieces wear it (DESIGN.md §5: the name pill closed only, never a bar form)", () => {
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = "";
  });

  it("puts the glass on the name pill while it is closed and takes it off while it is the open sheet", () => {
    host = document.createElement("div");
    document.body.append(host);
    const pill = (): Element | null => document.querySelector(".vf-head-place");
    mount(<HeadPlaceView name="Studio desk" />);
    expect(pill()?.classList.contains(GLASS_CLASS)).toBe(true);
    act(() => root?.render(<HeadPlaceView name="Studio desk" shelf="fields" />));
    expect(pill()?.getAttribute("data-open")).toBe("true");
    expect(pill()?.classList.contains(GLASS_CLASS)).toBe(false);
    act(() => root?.render(<HeadPlaceView name="Studio desk" />));
    expect(pill()?.classList.contains(GLASS_CLASS)).toBe(true);
  });
});
