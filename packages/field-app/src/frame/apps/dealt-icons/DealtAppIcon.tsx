import { type ReactElement, useState } from "react";
import "./dealt-icons.css";

// AP-2 (2026-12-03; DESIGN.md §8 "The dealt icon") — an APP's dealt picture, at the address its row derives
// (`artifactDealtIconUrl`: under the app's own listener, once its origin serves it): the picture already wears its
// squircle (and its glyph, when its maker named one) in its own pixels, so it is drawn whole at its box, with the
// theme's strong hairline as its edge. Until a picture is served, and when one does not load, the host's own fallback
// stands (the fallback squircle): never a blank. A page never wears it on a shelf: a page is its preview card.

export interface DealtAppIconProps {
  /** the picture's address, or undefined while the app has none served */
  readonly url: string | undefined;
  /** the icon's side in CSS px */
  readonly size: number;
  /** what stands without a picture: the host's fallback icon */
  readonly fallback: ReactElement;
}

export function DealtAppIcon({ url, size, fallback }: DealtAppIconProps): ReactElement {
  // the address that failed to load: a new address is tried afresh
  const [failed, setFailed] = useState<string | null>(null);
  if (url === undefined || failed === url) return fallback;
  return (
    <img
      className="vf-dealt-icon"
      src={url}
      width={size}
      height={size}
      alt=""
      draggable={false}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(url)}
    />
  );
}
