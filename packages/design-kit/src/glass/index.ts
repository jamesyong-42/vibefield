// The liquid glass (DESIGN.md §5 "The liquid glass"; LG-1, 2026-12-03): the kit's `/glass` leaf. A wearer carries
// `GLASS_CLASS` and calls `useGlassLens` with a ref to itself; the rest is the material's own. The sheet is imported by
// use-glass-lens.ts, the module that defines the class, never here: under the kit's `sideEffects` a bundler reaches a
// re-exported name past this file, and an import here was dropped from the catalog's bundle (LG-1's first capture).

export { LENS_FLAT, lensMap } from "./lens-map";
export { acquireLens, LENS_SVG_CLASS, type LensHandle, type LensSpec } from "./lens-registry";
export {
  GLASS_CLASS,
  GLASS_LENS_ATTRIBUTE,
  GLASS_LENS_PROPERTY,
  GLASS_SETTLE_MS,
  glassLensSupported,
  useGlassLens,
  wearGlass,
} from "./use-glass-lens";
