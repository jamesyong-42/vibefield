import { GLASS_CLASS, useGlassLens } from "@vibefield/design-kit/glass";
import { FieldGlyph, type GlyphName } from "@vibefield/design-kit/glyphs";
import { type CSSProperties, type ReactElement, type ReactNode, useRef } from "react";
import { ComposerLineView } from "../frame/ComposerLine";
import { HeadPlaceView } from "../frame/HeadView";
import { PackageCircleView } from "../frame/PackageCircleView";
import { PeekButtonView } from "../frame/PeekView";
import { ViewsTrackView } from "../frame/ViewsTrack";

// The liquid glass's plates (DESIGN.md §5 "The liquid glass"; LG-1, 2026-12-03). The material bends what is behind
// it, so its plates stand over a busy ground: a fixture desk of cards in the kit's inks, striped like a page of words,
// with dark cards among them, so the bend can be seen and the words on the glass read where the desk is busiest and
// darkest. Two plates:
// - the tier: the kit's primitive itself, worn at the four pieces' sizes by specimens of this plate's own;
// - the frame: the four shipping pieces at their places, on fixture props — the line, the closed name pill (Canvas),
//   and under a cover the package circle and the Peek's circle. Their markup and CSS are the product's; the plate
//   replaces only the window (the desk behind them).
// The ground is a fixture, never product code: the desk draws its own on the GPU.

/** The ground's cards, row by row: a token's ink, and whether it is a page of words (striped) or a still. */
const GROUND: readonly { readonly id: string; readonly ink: string; readonly page: boolean }[] = [
  "--vf-accent-2",
  "--vf-card-dark-stock",
  "--vf-accent-5",
  "--vf-yellow",
  "--vf-accent-1",
  "--vf-accent-3",
  "--vf-card-stock",
  "--vf-accent-7",
  "--vf-accent-4",
  "--vf-mark-cobalt",
  "--vf-accent-6",
  "--vf-green",
  "--vf-card-dark-stock",
  "--vf-cyan",
  "--vf-accent-8",
  "--vf-mark-rose",
  "--vf-orange",
  "--vf-card-stock",
  "--vf-accent-2",
  "--vf-mark-mint",
  "--vf-accent-1",
  "--vf-card-dark-stock",
  "--vf-accent-5",
  "--vf-red",
  "--vf-accent-4",
  "--vf-select",
  "--vf-accent-3",
  "--vf-card-dark-stock",
].map((ink, index) => ({ id: `card-${index}`, ink, page: index % 3 !== 1 }));

/** The busy desk the plates stand their glass over. */
function GlassGround(): ReactElement {
  return (
    <div className="vf-ds-glass-ground" aria-hidden="true">
      {GROUND.map(({ id, ink, page }) => (
        <span
          key={id}
          className="vf-ds-glass-card"
          data-page={page ? "" : undefined}
          style={{ "--vf-ds-glass-ink": `var(${ink})` } as CSSProperties}
        />
      ))}
    </div>
  );
}

/** The material on a specimen of the tier plate's own: the kit's class and hook, nothing else. */
function GlassPiece({
  size,
  children,
}: {
  size: "line" | "pill" | "circle";
  children: ReactNode;
}): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useGlassLens(ref);
  return (
    <div ref={ref} className={`${GLASS_CLASS} vf-ds-glass-piece`} data-size={size}>
      {children}
    </div>
  );
}

const glyph = (name: GlyphName): ReactElement => <FieldGlyph name={name} size={16} />;

/** The tier: the kit's primitive at the line's 300 × 52, a name pill's 220 × 40 and two 40 circles. */
export function GlassTierPlate(): ReactElement {
  return (
    <div className="vf-ds-glass-plate" data-plate="tier">
      <GlassGround />
      <div className="vf-ds-glass-pieces">
        <GlassPiece size="circle">{glyph("package")}</GlassPiece>
        <GlassPiece size="pill">Studio desk · notes.md</GlassPiece>
        <GlassPiece size="circle">{glyph("search")}</GlassPiece>
        <GlassPiece size="line">views · snapshot · create</GlassPiece>
      </div>
    </div>
  );
}

/** The frame's four pieces at their places over the busy desk: on Canvas the closed name pill and the line; under a
 * cover (Godview) the package circle, the Peek's circle and the line. */
export function GlassFramePlate({ view }: { view: "canvas" | "covered" }): ReactElement {
  const lineView = view === "canvas" ? "canvas" : "godview";
  return (
    <div className="vf-ds-glass-plate" data-plate="frame" data-view={view}>
      <GlassGround />
      {view === "canvas" ? (
        <HeadPlaceView name="Studio desk" />
      ) : (
        <>
          <PackageCircleView open={false} dot={null} />
          <PeekButtonView keys="mac" open={false} onPress={() => undefined} />
        </>
      )}
      <ComposerLineView
        view={lineView}
        keys="mac"
        track={<ViewsTrackView view={lineView} keys="mac" />}
      />
    </div>
  );
}
