import { z } from "zod";
import { artifactRootUrlClaim } from "./artifacts";
import { DEALT_ICON } from "./registries";

// ── A2 — the dealt icons (2026-12-03; the Apps Track: AP-D2 (a) the picture and its glyph, AP-D3 (a) dealt apart from
// its neighbours) ──
//
// Every app is dealt ONE picture: one of the deck's seven patterns in one of its 28 palettes, the Mark Lab's own
// shader and colours (196 pictures). The deal is the person's, kept once per app in the synced settings document
// (SETTINGS_DOC_SECTIONS.MADE_APPS_DEALT), so an app wears the same picture on every Mac and on the phone, for good.
// A Mac draws the picture (Electron main, `shell.icons.draw`) and serves it beside the previews; a reader fetches it
// by the row's `icon` (`IndexApp.icon`) and the source that serves it. It replaces the preview crop as an APP's icon
// (MA-D10 (b) stays a PAGE's card). An app whose maker named an icon word also wears that word's glyph on a pool of
// its own picture; nothing keeps that word yet, so every real app is its picture alone until the agent plane does.

/** The deck's patterns, in the deck's order (the order is the dealer's and its baked tables'): the lab's five looks
 * with the loop lifted, then the first drawing's two, Warp (after Wormhole) and Contour (after Equipotential). */
export const DEALT_ICON_PATTERNS = [
  "mobius",
  "night",
  "equipotential",
  "print",
  "wormhole",
  "warp",
  "contour",
] as const;
export const DealtIconPattern = z.enum(DEALT_ICON_PATTERNS);
export type DealtIconPattern = z.infer<typeof DealtIconPattern>;

/** The Mark Lab's 28 palettes, in its order. */
export const DEALT_ICON_PALETTES = [
  "prism",
  "velvet",
  "orphic",
  "rouge",
  "oxblood",
  "lacquer",
  "enamel",
  "ultramarine",
  "afterglow",
  "champagne",
  "malachite",
  "pearl",
  "obsidian",
  "accretion",
  "neptune",
  "comet",
  "redshift",
  "saturn-blue",
  "fiery-warm",
  "ocean-teal",
  "neon-tunnel",
  "cosmic-vortex",
  "nebula-flow",
  "crimson-supernova",
  "golden-rings",
  "solar-flare",
  "emerald-ripple",
  "plasma-arc",
] as const;
export const DealtIconPalette = z.enum(DEALT_ICON_PALETTES);
export type DealtIconPalette = z.infer<typeof DealtIconPalette>;

/** A glyph's name in the chrome's icon law (DESIGN.md §13; the design kit's `GLYPH_NAMES`): lowercase words joined by
 * `-`, at most 32. The contract checks the spelling only, so a name a reader's kit does not hold costs the glyph,
 * never the icon: a picture that names one is drawn with it, or not drawn at all. */
export const DealtIconGlyph = z
  .string()
  .max(32)
  .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, "a glyph's name (DESIGN.md §13)");
export type DealtIconGlyph = z.infer<typeof DealtIconGlyph>;

/** An app's dealt icon, as the apps door joins it to the row (`IndexApp.icon`).
 *  - pattern, palette: the deal. The same on every Mac and on the phone, for good.
 *  - glyph: the maker's icon word as a §13 glyph (AP-D2 (a)). Absent for every real app until the agent plane keeps
 *    the publish's icon word. When present, the served picture already wears it on its pool: a reader draws nothing
 *    more.
 *  - servedBy: the desktop whose previews serve holds this picture drawn at every size of DEALT_ICON.SIZES (today the
 *    answering desktop, since every Mac draws every deal it holds). Absent: dealt, not drawn there yet.
 * A reader draws today's icon (the preview crop, or the fallback squircle, DESIGN.md §2.9's exception) when `icon` is
 * absent, when it names no `servedBy`, or when the source it names carries no `previewsBase`: never a blank. A field
 * this build cannot read costs the field; a pattern or palette it cannot read costs the icon (the door's `.catch`). */
export const DealtIcon = z
  .object({
    pattern: DealtIconPattern,
    palette: DealtIconPalette,
    glyph: DealtIconGlyph.optional().catch(undefined),
    servedBy: z.string().min(1).max(256).optional().catch(undefined),
  })
  .passthrough();
export type DealtIcon = z.infer<typeof DealtIcon>;

/** What a picture is drawn from: the deal and its glyph (never who serves it). */
export const DealtIconFace = z
  .object({
    pattern: DealtIconPattern,
    palette: DealtIconPalette,
    glyph: DealtIconGlyph.optional(),
  })
  .passthrough();
export type DealtIconFace = z.infer<typeof DealtIconFace>;

/** One served size (DEALT_ICON.SIZES), and one size of the Mac icon file's drawings (DEALT_ICON.MAC_SIZES). */
export type DealtIconSize = (typeof DEALT_ICON.SIZES)[number];
export type DealtIconMacSize = (typeof DEALT_ICON.MAC_SIZES)[number];

/** A picture's folder name: `<pattern>.<palette>`, and `.<glyph>` when it wears one. Every part is `[a-z0-9-]`, so it
 * is one path segment and never a traversal. */
export function dealtIconVariant(
  face: Pick<DealtIconFace, "pattern" | "palette" | "glyph">,
): string {
  const base = `${face.pattern}.${face.palette}`;
  return face.glyph === undefined ? base : `${base}.${face.glyph}`;
}

/** The smallest served size at or above `pixels` (what the reader shows, in device pixels), else the largest. */
export function dealtIconSizeFor(pixels: number): DealtIconSize {
  for (const size of DEALT_ICON.SIZES) if (size >= pixels) return size;
  return DEALT_ICON.SIZES[DEALT_ICON.SIZES.length - 1] as DealtIconSize;
}

/** The address of a dealt picture: `${previewsBase}icons/v<ENGINE>/<variant>/<px>.png`, whichever way the listener
 * spelled the root's trailing slash. Derived by every reader and never stored, as `madeAppPreviewUrl` is. The engine
 * is in the path, so the bytes at an address never change and a reader may cache by the address alone.
 * `previewsBase` must already have passed `artifactRootUrlClaim` with its host bound to the serving desktop; a base
 * that fails the claim derives nothing. */
export function dealtIconUrl(
  previewsBase: string,
  face: Pick<DealtIconFace, "pattern" | "palette" | "glyph">,
  px: DealtIconSize,
): string | undefined {
  if (artifactRootUrlClaim(previewsBase) === null) return undefined;
  if (!(DEALT_ICON.SIZES as readonly number[]).includes(px)) return undefined;
  const root = previewsBase.endsWith("/") ? previewsBase : `${previewsBase}/`;
  return `${root}${DEALT_ICON.DIR}/v${DEALT_ICON.ENGINE}/${dealtIconVariant(face)}/${px}.png`;
}

/** A row's picture at `px`, from the sources of the same answer: the source the icon names as `servedBy`, and its
 * `previewsBase`. Undefined (draw today's icon) when the row has no icon, the icon names no server, or that source is
 * absent or carries no base. */
export function dealtIconImageUrl(
  row: { icon?: DealtIcon | undefined },
  sources: readonly { device: string; previewsBase?: string | undefined }[],
  px: DealtIconSize,
): string | undefined {
  const icon = row.icon;
  if (icon?.servedBy === undefined) return undefined;
  const base = sources.find((source) => source.device === icon.servedBy)?.previewsBase;
  return base === undefined ? undefined : dealtIconUrl(base, icon, px);
}

/** One app's deal as the settings document keeps it (SETTINGS_DOC_SECTIONS.MADE_APPS_DEALT, keyed by the sha256 of
 * the app's fold key): the pattern, the palette, and `at`, the dealer's clock in epoch ms (the order of the "last
 * dealt", never a merge rule). One register per app: two Macs that deal one app at once each write the key, and the
 * document keeps ONE of the two values, the same one on every Mac (Loro's order, never the clock). A value this build
 * cannot read is no deal: the app is dealt again by the next writer that sees it. */
export const DealtIconDeal = z
  .object({
    pattern: DealtIconPattern,
    palette: DealtIconPalette,
    at: z.number().int().nonnegative(),
  })
  .passthrough();
export type DealtIconDeal = z.infer<typeof DealtIconDeal>;

/** `shell.icons.draw` (internal; only fieldd's dealt-icon service dispatches it): draw one picture at every size of
 * one set and write it under LAYOUT.ARTIFACT_DEALT_ICONS_DIR. No bytes ride the call (EL2): the answer says the files
 * are there, and fieldd links the served set where the previews serve serves it.
 *  - face: what to draw.
 *  - set: `served` (DEALT_ICON.SIZES, the iOS squircle in the picture's own alpha) or `mac` (DEALT_ICON.MAC_SIZES, on
 *    the Mac's own icon grid; IN-1). */
export const DEALT_ICON_SETS = ["served", "mac"] as const;
export const ShellIconsDrawParams = z
  .object({
    face: DealtIconFace,
    set: z.enum(DEALT_ICON_SETS),
  })
  .passthrough();
export type ShellIconsDrawParams = z.infer<typeof ShellIconsDrawParams>;

/** What `shell.icons.draw` answers once every file of the set is written: how many, and the engine they were drawn
 * by (DEALT_ICON.ENGINE; a shell on another engine wrote them under its own path). */
export const ShellIconsDrawResult = z
  .object({
    drawn: z.literal(true),
    files: z.number().int().positive(),
    engine: z.number().int().positive(),
  })
  .passthrough();
export type ShellIconsDrawResult = z.infer<typeof ShellIconsDrawResult>;
