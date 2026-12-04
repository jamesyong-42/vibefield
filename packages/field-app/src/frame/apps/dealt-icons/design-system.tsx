import {
  DEALT_ICON_PALETTES,
  DEALT_ICON_PATTERNS,
  type DealtIconFace,
  dealtIconVariant,
} from "@vibefield/contracts";
import { type ReactElement, useEffect, useState } from "react";
import { MadeAppFallbackIcon } from "../MadeAppTile";
import { DealtAppIcon } from "./DealtAppIcon";
import { createDealtIconDrawer } from "./draw";

// THE CATALOG'S ADAPTER for the dealt icon (docs/UI_SYSTEM.md "Catalog fidelity"; DESIGN.md §8 "The dealt icon"): the
// SHIPPING `DealtAppIcon` over pictures this page draws itself, with the same drawing main's hidden window runs (the
// catalog has no previews serve). The deck: every pattern in every palette, 196, then four of them wearing a glyph on
// its pool. Without WebGPU each icon stands as its fallback, and the caption says so.

const SIDE = 52;

/** The deck in its order (pattern by pattern), then the glyph row. */
const DECK: readonly DealtIconFace[] = DEALT_ICON_PATTERNS.flatMap((pattern) =>
  DEALT_ICON_PALETTES.map((palette) => ({ pattern, palette })),
);
const GLYPHS: readonly DealtIconFace[] = [
  { pattern: "mobius", palette: "golden-rings", glyph: "globe" },
  { pattern: "print", palette: "pearl", glyph: "document" },
  { pattern: "wormhole", palette: "neon-tunnel", glyph: "terminal" },
  { pattern: "contour", palette: "champagne", glyph: "folder" },
];

type DrawState = "drawing" | "drawn" | "unavailable";

/** The fixture transport: each face drawn here at twice the icon's side, as an object URL. */
function useDrawnPictures(faces: readonly DealtIconFace[]): {
  urls: ReadonlyMap<string, string>;
  state: DrawState;
} {
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map());
  const [state, setState] = useState<DrawState>("drawing");
  useEffect(() => {
    let stopped = false;
    const made: string[] = [];
    const drawer = createDealtIconDrawer(document);
    const px = SIDE * 2;
    (async () => {
      const next = new Map<string, string>();
      for (const [i, face] of faces.entries()) {
        if (stopped) return;
        const rgba = await drawer.picture(face, px);
        const canvas = document.createElement("canvas");
        canvas.width = px;
        canvas.height = px;
        canvas
          .getContext("2d")
          ?.putImageData(new ImageData(new Uint8ClampedArray(rgba), px, px), 0, 0);
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/png"),
        );
        if (blob === null) continue;
        const url = URL.createObjectURL(blob);
        made.push(url);
        next.set(dealtIconVariant(face), url);
        if (i % 28 === 27 || i === faces.length - 1) setUrls(new Map(next));
      }
      if (!stopped) setState("drawn");
    })().catch(() => {
      if (!stopped) setState("unavailable");
    });
    return () => {
      stopped = true;
      for (const url of made) URL.revokeObjectURL(url);
    };
  }, [faces]);
  return { urls, state };
}

function Icon({ face, url }: { face: DealtIconFace; url: string | undefined }): ReactElement {
  return (
    <span title={dealtIconVariant(face)}>
      <DealtAppIcon
        url={url}
        size={SIDE}
        fallback={
          <MadeAppFallbackIcon initial={face.palette.charAt(0).toUpperCase()} ink={undefined} />
        }
      />
    </span>
  );
}

/** The deck of 196 and four glyphs on their pools, drawn in this page. */
export function DealtIconDeck(): ReactElement {
  const deck = useDrawnPictures(DECK);
  const glyphs = useDrawnPictures(GLYPHS);
  const unavailable = deck.state === "unavailable" || glyphs.state === "unavailable";
  return (
    <div className="vf-ds-dealt-deck">
      {DEALT_ICON_PATTERNS.map((pattern) => (
        <div key={pattern} className="vf-ds-dealt-row">
          {DECK.filter((face) => face.pattern === pattern).map((face) => (
            <Icon
              key={dealtIconVariant(face)}
              face={face}
              url={deck.urls.get(dealtIconVariant(face))}
            />
          ))}
        </div>
      ))}
      <div className="vf-ds-dealt-row">
        {GLYPHS.map((face) => (
          <Icon
            key={dealtIconVariant(face)}
            face={face}
            url={glyphs.urls.get(dealtIconVariant(face))}
          />
        ))}
      </div>
      {unavailable && (
        <p className="vf-ds-stage-caption">
          This browser draws no WebGPU, so each icon stands as its fallback.
        </p>
      )}
    </div>
  );
}
