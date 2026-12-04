import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import type { ReactElement } from "react";
import "./favorite-star.css";

// THE STAR OF FAVORITES (A3, 2026-12-03; DESIGN.md §8 "Artifacts — the Artifacts shelf's contents", as amended that
// day): The App Window's own star (AW-D6 (a)), filled in the ink it stands in. It marks Favorites' head and a favorite
// page's disc on the shelf, and carries no state of its own (the window's star button, on and off, is the window's).
// IN-2 wiring (2026-12-04): the set took the star (§13's `star`), so this is that glyph, filled by its host's rule.

export function FavoriteStar({
  size,
  className,
}: {
  readonly size: number;
  readonly className?: string;
}): ReactElement {
  return (
    <FieldGlyph
      name="star"
      size={size}
      className={className === undefined ? "vf-favorite-star" : `vf-favorite-star ${className}`}
    />
  );
}
