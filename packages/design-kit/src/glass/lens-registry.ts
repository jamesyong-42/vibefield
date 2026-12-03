import { lensMap } from "./lens-map";

// The liquid glass's lenses (DESIGN.md §5 "The liquid glass"; LG-1, 2026-12-03): ONE hidden `<svg>` of filters per
// document and one `<filter>` per lens — a size (width × height × corner) and the four numbers it was made with — kept
// with a count of its wearers. A lens is made once, the first time a wearer settles at its size, and shared by every
// wearer of that size; it is removed when its last wearer lets go, and the `<svg>` with the last lens, so a pill that
// passes through many sizes leaves no pile. Nothing here runs at import: the first lens makes the `<svg>`.
//
// A lens is the measured probe's filter: the map (lens-map.ts) as an image, the backdrop softened, displaced through
// the map and saturated. Its units are the page's pixels (`primitiveUnits="userSpaceOnUse"`), its region the piece's
// border box.

/** What a lens is made for: the piece's border box and corner, and the four numbers of DESIGN.md §5 (the tokens
 * `--vf-glass-band`, `--vf-glass-lens-blur`, `--vf-glass-scale`, `--vf-glass-saturate`). */
export interface LensSpec {
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly band: number;
  readonly blur: number;
  readonly scale: number;
  readonly saturate: number;
}

/** A wearer's hold on a lens: its filter's id, for `url(#id)`, and the one call that lets it go. */
export interface LensHandle {
  readonly id: string;
  /** Lets this hold go; the lens goes with its last hold. A second call does nothing. */
  release(): void;
}

/** The class of the document's one `<svg>` of lenses (glass.css keeps it out of the layout). */
export const LENS_SVG_CLASS = "vf-glass-lenses";

const SVG_NS = "http://www.w3.org/2000/svg";

interface Kept {
  readonly filter: SVGFilterElement;
  wearers: number;
}

interface Lenses {
  svg: SVGSVGElement | null;
  readonly kept: Map<string, Kept>;
}

const byDocument = new WeakMap<Document, Lenses>();

/** The size a lens is made at: whole pixels, the radius held to half the shorter side, as CSS draws it. */
function settled(spec: LensSpec): LensSpec {
  const width = Math.round(spec.width);
  const height = Math.round(spec.height);
  const radius = Math.round(Math.max(0, Math.min(spec.radius, width / 2, height / 2)));
  return { ...spec, width, height, radius };
}

/** The lens's id: its size and its numbers, spelled for a fragment (a `.` is written `_`). */
function lensId(spec: LensSpec): string {
  const numbers = [spec.band, spec.blur, spec.scale, spec.saturate].join("-").replaceAll(".", "_");
  return `vf-glass-lens-${spec.width}x${spec.height}r${spec.radius}-${numbers}`;
}

/** The map as a PNG data URL, drawn once on a 2D canvas; null where the document has no 2D canvas. */
function encodeMap(document: Document, spec: LensSpec): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = spec.width;
  canvas.height = spec.height;
  const context = canvas.getContext("2d");
  if (context === null) return null;
  const image = context.createImageData(spec.width, spec.height);
  image.data.set(lensMap(spec.width, spec.height, spec.radius, spec.band));
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

function svgElement<K extends keyof SVGElementTagNameMap>(
  document: Document,
  name: K,
  attributes: Readonly<Record<string, string | number>>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

/** The probe's filter: image → blur → displacement → saturation. */
function makeFilter(document: Document, id: string, map: string, spec: LensSpec): SVGFilterElement {
  const filter = svgElement(document, "filter", {
    id,
    x: 0,
    y: 0,
    width: "100%",
    height: "100%",
    "color-interpolation-filters": "sRGB",
    primitiveUnits: "userSpaceOnUse",
  });
  filter.append(
    svgElement(document, "feImage", {
      href: map,
      x: 0,
      y: 0,
      width: spec.width,
      height: spec.height,
      result: "map",
      preserveAspectRatio: "none",
    }),
    svgElement(document, "feGaussianBlur", {
      in: "SourceGraphic",
      stdDeviation: spec.blur,
      result: "soft",
    }),
    svgElement(document, "feDisplacementMap", {
      in: "soft",
      in2: "map",
      scale: spec.scale,
      xChannelSelector: "R",
      yChannelSelector: "G",
      result: "bent",
    }),
    svgElement(document, "feColorMatrix", { in: "bent", type: "saturate", values: spec.saturate }),
  );
  return filter;
}

/** The document's `<svg>` of lenses, made on the first lens: hidden, sized nothing, out of the layout. */
function svgOf(document: Document, lenses: Lenses): SVGSVGElement {
  if (lenses.svg !== null) return lenses.svg;
  const svg = svgElement(document, "svg", {
    class: LENS_SVG_CLASS,
    width: 0,
    height: 0,
    "aria-hidden": "true",
    focusable: "false",
  });
  (document.body ?? document.documentElement).append(svg);
  lenses.svg = svg;
  return svg;
}

/** A hold on the lens for this spec in this document, made now if none is kept; null where no lens can be made
 * (a box under a pixel, or no 2D canvas to draw its map). */
export function acquireLens(document: Document, wanted: LensSpec): LensHandle | null {
  const spec = settled(wanted);
  if (spec.width < 1 || spec.height < 1) return null;
  const lenses = byDocument.get(document) ?? { svg: null, kept: new Map<string, Kept>() };
  byDocument.set(document, lenses);
  const id = lensId(spec);
  let kept = lenses.kept.get(id);
  if (kept === undefined) {
    const map = encodeMap(document, spec);
    if (map === null) return null;
    const filter = makeFilter(document, id, map, spec);
    svgOf(document, lenses).append(filter);
    kept = { filter, wearers: 0 };
    lenses.kept.set(id, kept);
  }
  const held = kept;
  held.wearers += 1;
  let released = false;
  return {
    id,
    release() {
      if (released) return;
      released = true;
      held.wearers -= 1;
      if (held.wearers > 0) return;
      held.filter.remove();
      lenses.kept.delete(id);
      if (lenses.kept.size > 0) return;
      lenses.svg?.remove();
      lenses.svg = null;
    },
  };
}
