import {
  DEALT_ICON_PALETTES,
  DEALT_ICON_PATTERNS,
  type DealtIconPalette,
  type DealtIconPattern,
} from "@vibefield/contracts";
import { DECK } from "./deck.generated";

// AP-2 (2026-12-03; AP-D3 (a) of Apps and Pages, "apart from its neighbours") — the dealer, ported from the design
// page's own (`src/icons.js`, `deal(apps, "apart")`), its arithmetic unchanged (the things with no project are one
// neighbourhood, as the page's own were: an app's row carries no project, so the apps are kept apart from each
// other as well as from the last seven dealt). No palette comes round again
// until every palette has been dealt, nor a pattern until every pattern has; among those left, the pattern and
// palette that read farthest from the app's project and the last seven dealt anywhere, by DECK (how each of the 196
// icons reads, baked from the same drawings). The page dealt a whole shelf at once, in order; the product deals one
// app at a time as it arrives, over every deal already made, which is the same loop resumed. Its one seed is the
// app's own key, so one app is dealt the same wherever it is dealt from the same deals.

const NP = DEALT_ICON_PATTERNS.length;
const NQ = DEALT_ICON_PALETTES.length;

/** What is drawn, as the dealer weighs it: which patterns share a construction and a texture. */
const GEO: Readonly<Record<DealtIconPattern, string>> = {
  mobius: "rays",
  night: "rays",
  print: "rays",
  wormhole: "rays",
  warp: "rays",
  equipotential: "field",
  contour: "contour",
};
const TEX: Readonly<Partial<Record<DealtIconPattern, string>>> = {
  print: "line",
  contour: "line",
  warp: "dash",
};

/** One deal already made, in the order it was dealt: its pattern and palette (indices into the deck's lists) and the
 * project of its app (absent: no project, or one this desktop cannot see). */
export interface Placed {
  readonly pat: number;
  readonly pal: number;
  readonly project: string | undefined;
}

/** Whether the baked table answers this deck: 196 rows, in the contracts' order. */
export function deckReads(): boolean {
  return (
    DECK.d.length === NP * NQ &&
    DECK.pats.length === NP &&
    DECK.pats.every((id, i) => id === DEALT_ICON_PATTERNS[i]) &&
    DECK.pals.length === NQ &&
    DECK.pals.every((id, i) => id === DEALT_ICON_PALETTES[i])
  );
}

const read = (pat: number, pal: number): readonly number[] => DECK.d[pat * NQ + pal] ?? [];

function lookGap(i: number, j: number): number {
  if (i === j) return 0;
  const a = DEALT_ICON_PATTERNS[i] as DealtIconPattern;
  const b = DEALT_ICON_PATTERNS[j] as DealtIconPattern;
  return (
    0.2 +
    0.5 * (GEO[a] !== GEO[b] ? 1 : 0) +
    0.3 * ((TEX[a] ?? "smooth") !== (TEX[b] ?? "smooth") ? 1 : 0)
  );
}

/** How far apart two icons' colours read: cell by cell over the 3 x 3 grid, in OKLab. */
function colourGap(x: readonly number[], y: readonly number[]): number {
  let s = 0;
  for (let k = 0; k < 27; k += 3) {
    s += Math.hypot(
      (x[k] ?? 0) - (y[k] ?? 0),
      (x[k + 1] ?? 0) - (y[k + 1] ?? 0),
      (x[k + 2] ?? 0) - (y[k + 2] ?? 0),
    );
  }
  return s / 9;
}

/** How far apart two icons read: their colours, what is drawn, and whether they share a palette. */
export function gap(c1: { pat: number; pal: number }, c2: { pat: number; pal: number }): number {
  return (
    2.2 * colourGap(read(c1.pat, c1.pal), read(c2.pat, c2.pal)) +
    0.5 * lookGap(c1.pat, c2.pat) +
    (c1.pal === c2.pal ? 0 : 0.15)
  );
}

/** FNV-1a over UTF-16 code units, unsigned: the page's `hashStr`. */
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** The Park–Miller stream the page seeds per app: `rng(seed)`. */
export function rng(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Deal one thing over the deals already made (`placed`, oldest first). `key` seeds the tie-break (the page's app id;
 * here the target's key, `appTargetKey`), `project` names its neighbours (absent: every other thing with none). */
export function dealOne(
  app: { readonly key: string; readonly project: string | undefined },
  placed: readonly Placed[],
): { pattern: DealtIconPattern; palette: DealtIconPalette } {
  const palUse = new Array<number>(NQ).fill(0);
  const patUse = new Array<number>(NP).fill(0);
  for (const deal of placed) {
    palUse[deal.pal] = (palUse[deal.pal] ?? 0) + 1;
    patUse[deal.pat] = (patUse[deal.pat] ?? 0) + 1;
  }
  const jit = rng(hashStr(app.key) + 7);
  const near = placed.filter((s) => s.project === app.project).concat(placed.slice(-7));
  const minPal = Math.min(...palUse);
  const minPat = Math.min(...patUse);
  let best = { pat: 0, pal: 0 };
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let pi = 0; pi < NP; pi++) {
    if ((patUse[pi] ?? 0) > minPat) continue;
    for (let qi = 0; qi < NQ; qi++) {
      if ((palUse[qi] ?? 0) > minPal) continue;
      const cand = { pat: pi, pal: qi };
      let score = near.length > 0 ? Math.min(...near.map((s) => gap(cand, s))) : 1;
      score += jit() * 0.02;
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
  }
  return {
    pattern: DEALT_ICON_PATTERNS[best.pat] as DealtIconPattern,
    palette: DEALT_ICON_PALETTES[best.pal] as DealtIconPalette,
  };
}

/** A deal's indices into the deck's lists, or undefined for a word this build does not hold. */
export function placedOf(
  deal: { pattern: string; palette: string },
  project: string | undefined,
): Placed | undefined {
  const pat = (DEALT_ICON_PATTERNS as readonly string[]).indexOf(deal.pattern);
  const pal = (DEALT_ICON_PALETTES as readonly string[]).indexOf(deal.palette);
  return pat < 0 || pal < 0 ? undefined : { pat, pal, project };
}
