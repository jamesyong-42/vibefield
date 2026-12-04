import { type RefObject, useLayoutEffect } from "react";
import { acquireLens, type LensHandle, type LensSpec } from "./lens-registry";
// the material's sheet travels with its class: whoever names GLASS_CLASS reaches this module (index.ts says why)
import "./glass.css";

// The liquid glass on a wearer (DESIGN.md §5 "The liquid glass"; LG-1, 2026-12-03). A wearer is an element wearing
// the material's class; the lens is put on it here, for the size it stands at. The CSS needs none of this to be safe:
// without the lens the class is the Line tier (glass.css).
//
// The rules, each said where it is kept:
// - a piece that mounts at a size is not moving: it wears the lens for that size from its first frame (LG-1g), and
//   the observer's first report of the size it was just given changes nothing;
// - a piece whose size is moving is not bent: every real change of its border box takes the lens off at once, and the
//   lens for the size it settles at goes on GLASS_SETTLE_MS after the last change (one ResizeObserver per wearer);
// - a lens is the registry's, made once per size and shared; the wearer only holds it, and lets it go when it moves,
//   stops wearing the class, or unmounts;
// - no glass on glass: an element inside another wearer gets no lens;
// - where the browser cannot take an SVG filter as a backdrop filter, nothing is done at all.
// The lens is said on the element as `--vf-glass-lens` (the filter's `url(#id)`) beside the `data-glass-lens`
// attribute, which is what the class's lens rule matches.

/** The material's class (glass.css). */
export const GLASS_CLASS = "vf-glass";

/** How long a wearer's size holds still before its lens goes on (DESIGN.md §5: about 120ms). */
export const GLASS_SETTLE_MS = 120;

/** The attribute the class's lens rule matches, set while the lens is on. */
export const GLASS_LENS_ATTRIBUTE = "data-glass-lens";

/** The custom property that carries the lens's `url(#id)` to the backdrop filter. */
export const GLASS_LENS_PROPERTY = "--vf-glass-lens";

/** Whether this window can wear a lens: an SVG filter as a backdrop filter, and a ResizeObserver to settle by. */
export function glassLensSupported(view: Window & typeof globalThis): boolean {
  return (
    typeof view.ResizeObserver === "function" &&
    typeof view.CSS?.supports === "function" &&
    view.CSS.supports("backdrop-filter", "url(#a)")
  );
}

/** What the lens for this element at this size is made of: its corner and the tokens' four numbers, read off its
 * computed style; null when one cannot be read (no lens, and the Line tier stands). */
function lensSpecOf(
  element: HTMLElement,
  view: Window,
  width: number,
  height: number,
): LensSpec | null {
  const style = view.getComputedStyle(element);
  const read = (value: string): number => Number.parseFloat(value);
  const spec: LensSpec = {
    width,
    height,
    radius: read(style.borderTopLeftRadius),
    band: read(style.getPropertyValue("--vf-glass-band")),
    blur: read(style.getPropertyValue("--vf-glass-lens-blur")),
    scale: read(style.getPropertyValue("--vf-glass-scale")),
    saturate: read(style.getPropertyValue("--vf-glass-saturate")),
  };
  return Object.values(spec).every(Number.isFinite) ? spec : null;
}

/** Wears the liquid glass's lens on `element` while it carries the class, by the rules above. Returns the call that
 * stops: the observers go, the timer is cleared and the lens let go. */
export function wearGlass(element: HTMLElement): () => void {
  const view = element.ownerDocument.defaultView;
  if (view === null || !glassLensSupported(view)) return () => undefined;
  let lens: LensHandle | null = null;
  // the whole-pixel size the lens on the element was made for (the registry makes it at that size)
  let madeFor: readonly [number, number] | null = null;
  let timer: number | null = null;
  let width = element.offsetWidth;
  let height = element.offsetHeight;

  const takeOff = (): void => {
    if (lens === null) return;
    element.removeAttribute(GLASS_LENS_ATTRIBUTE);
    element.style.removeProperty(GLASS_LENS_PROPERTY);
    lens.release();
    lens = null;
    madeFor = null;
  };
  const wear = (): void => {
    timer = null;
    if (!element.classList.contains(GLASS_CLASS)) return;
    if (element.parentElement?.closest(`.${GLASS_CLASS}`) != null) return;
    const spec = lensSpecOf(element, view, width, height);
    lens = spec === null ? null : acquireLens(element.ownerDocument, spec);
    if (lens === null) return;
    madeFor = [Math.round(width), Math.round(height)];
    element.style.setProperty(GLASS_LENS_PROPERTY, `url(#${lens.id})`);
    element.setAttribute(GLASS_LENS_ATTRIBUTE, "");
  };
  const moved = (): void => {
    takeOff();
    if (timer !== null) view.clearTimeout(timer);
    timer = view.setTimeout(wear, GLASS_SETTLE_MS);
  };

  // mounted at a size, it is not moving: the lens for that size from its first frame, with no settle
  if (width >= 1 && height >= 1) wear();

  const sizes = new view.ResizeObserver((entries) => {
    const box = entries.at(-1)?.borderBoxSize?.[0];
    width = box?.inlineSize ?? element.offsetWidth;
    height = box?.blockSize ?? element.offsetHeight;
    // the size the lens on it was made for (the observer's first report of the size it mounted at): nothing moved
    if (lens !== null && madeFor?.[0] === Math.round(width) && madeFor[1] === Math.round(height)) {
      return;
    }
    moved();
  });
  sizes.observe(element);
  // the class it wears is what makes it a wearer: a change there is read again, as a move is
  const classes = new view.MutationObserver(moved);
  classes.observe(element, { attributes: true, attributeFilter: ["class"] });

  return () => {
    sizes.disconnect();
    classes.disconnect();
    if (timer !== null) view.clearTimeout(timer);
    timer = null;
    takeOff();
  };
}

/** The wearer's hook: the element behind `ref` wears the liquid glass's lens for as long as it is mounted (it must
 * also carry `GLASS_CLASS`, which is what draws the material). A layout effect, so a piece mounted at a size is drawn
 * with its lens in its first frame (LG-1g), never the Line tier first. */
export function useGlassLens(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = ref.current;
    return element === null ? undefined : wearGlass(element);
  }, [ref]);
}
