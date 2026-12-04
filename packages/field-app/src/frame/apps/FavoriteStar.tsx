import type { ReactElement } from "react";

// THE STAR OF FAVORITES (A3, 2026-12-03; DESIGN.md §8 "Artifacts — the Artifacts shelf's contents", as amended that
// day, and §13's note of the same day): The App Window's own star (AW-D6 (a)), the same path, filled in the ink it
// stands in. It marks Favorites' head and a favorite page's disc on the shelf. It is not a name in §13's set: it marks
// one place and carries no state of its own (the window's star button, on and off, is the window's).

/** The App Window's star path, in §13's 24-unit box. */
const STAR =
  "M12 3.6 14.35 9.66 20.85 10.03 15.8 14.14 17.47 20.42 12 16.9 6.53 20.42 8.2 14.14 3.15 10.03 9.65 9.66Z";

export function FavoriteStar({
  size,
  className,
}: {
  readonly size: number;
  readonly className?: string;
}): ReactElement {
  return (
    <svg
      className={className === undefined ? "vf-favorite-star" : `vf-favorite-star ${className}`}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d={STAR}
        fill="currentColor"
        stroke="currentColor"
        strokeWidth={1.2}
        strokeLinejoin="round"
      />
    </svg>
  );
}
