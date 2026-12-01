import type { ChipType } from "@vibefield/contracts";
import type { GlyphName } from "@vibefield/design-kit/glyphs";

/** The glyph each of the six types wears (DESIGN.md §13 "The six types", CS-D10 A): on a card's head and along its
 * foot, on its chip in a message, and on its bloom's buds (OB-1b). A session wears `session`, the window holding the
 * agent at work (SG-D1 A, 2026-12-01; it wore `agents`, which says a crew). */
export const TYPE_GLYPH: Readonly<Record<ChipType, GlyphName>> = {
  text: "type-text",
  image: "type-image",
  file: "document",
  link: "link",
  session: "session",
  ref: "type-ref",
};
