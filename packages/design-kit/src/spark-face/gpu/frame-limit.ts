// GP-1 (2026-12-03), moved here for GP-5b — HOW OFTEN THE FACES ARE DRAWN. What a live layer costs is the frames it
// presents, whatever its size (`pnpm perf:gpu-pieces`), and a face's motion and blink say nothing more at 120 a second
// than at 60 (DESIGN.md §2.10). The worker that draws every live face of a window (`stage-core.ts`) takes the
// display's frames through this limit: about 60 a second, half a 120 Hz display's frames passed over.

/**
 * The least time between two frames the faces are drawn on: three quarters of a 60th of a second. A display at 60
 * lands every frame past it, whatever its own clock's drift; a display at 120 lands every other one.
 */
const FRAME_GAP_MS = 12.5;

/**
 * Whether the faces are drawn on the display's frame at `now`, having last been drawn at `last` (both in ms): about
 * 60 times a second (DESIGN.md §2.10). A faster display's frames between are passed over. PURE.
 */
export function stageDraws(last: number, now: number): boolean {
  return now - last >= FRAME_GAP_MS;
}
