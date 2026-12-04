import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import { AgentIcon } from "@vibefield/puppeteer-view-sdk/react";
import type { ReactElement } from "react";
import { FavoriteStar } from "./FavoriteStar";
import { SHELF_WORDS } from "./shelf";

// THE STICKERS ON A PICTURE (A3, 2026-12-03; DESIGN.md §8 "Artifacts — the Artifacts shelf's contents", as amended that
// day): the maker's seal at a page's bottom left (AP-D4 (a)), the globe at any picture's bottom right when it is public
// (AP-D9 (a)), and a favorite page's star on its dark disc at the top right. Each is drawn on the sticker's own paper
// (§2.8) by `apps-shelf.css`; these only say what is on it.

/** The maker's seal (AP-D4 (a)): the agent's own mark on a die-cut square of sticker paper; a page whose agent the
 * catalog does not name wears §13's `document`. Decorative: the card's words name the page. */
export function ShelfSeal({ makerId }: { readonly makerId: string | undefined }): ReactElement {
  return (
    <span className="vf-shelf-seal" aria-hidden="true">
      {makerId === undefined ? (
        <FieldGlyph name="document" size={16} />
      ) : (
        <span className="vf-shelf-seal__mark">
          <AgentIcon providerId={makerId} />
        </span>
      )}
    </span>
  );
}

/** The globe sticker (AP-D9 (a)): `globe` on the seal's paper at the picture's bottom right, said "Public". */
export function ShelfGlobe(): ReactElement {
  return (
    <span className="vf-shelf-globe" role="img" aria-label={SHELF_WORDS.public}>
      <FieldGlyph name="globe" size={14} />
    </span>
  );
}

/** A favorite page's star (AP-D6 (a)): white on a dark disc at the preview's top right, said "Favorite". */
export function ShelfFavoriteDisc(): ReactElement {
  return (
    <span className="vf-shelf-star" role="img" aria-label={SHELF_WORDS.favorite}>
      <FavoriteStar size={14} />
    </span>
  );
}
