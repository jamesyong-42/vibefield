import { z } from "zod";
import { AppTarget } from "./app-target";
import { DealtIcon } from "./dealt-icons";
import { DEALT_ICON, MADE_APP_OPEN } from "./registries";

// ── AP-2 (2026-12-04; the lead's ruling 1, R3) — `artifact.icon.deal`: deal this thing now, and answer its face. ──
//
// The one door a page is dealt by: the installer asks it when a page is installed as a Mac app (IN-3), and nothing
// else deals a page. An app is dealt eagerly by its origin desktop; asked here for an app not dealt yet, the door
// deals it too. A thing already dealt keeps its deal: the door answers it and writes nothing. The desktop the caller
// is connected to answers (`local`), writing the person's settings document, which carries the deal to every desktop.
// Two desktops that deal one thing at once both answer the face they wrote, and the document keeps one of the two:
// a reader that asks again (or reads the row) after the merge reads the one that stands. Refusals: NOT_FOUND for a
// thing this desktop cannot name; RESOURCE_EXHAUSTED `{limit}` past MADE_APP_LIMITS.INTENTS deals; UNAVAILABLE
// `{service: "apps", state}`, `starting` while the dealt icons are not up (retryable) and
// DEALT_ICON.STATE_DECK_UNREADABLE when this build cannot deal at all.
//
// *Amended 2026-12-04 (the person's ruling of that day: a page gets no icon, an app gets its icon at its publish;
// AP-7a):* the door deals an APP only. A page target is still read, so its refusal is a typed word rather than a
// malformed call: PRECONDITION_FAILED `ArtifactIconDealPageRefusal`, never retryable, before anything is read or
// written. An app is dealt at its publish (fieldd's `dealApp`); this door deals one that is not dealt yet (another
// desktop's app whose origin has not dealt it, say), as before. The first paragraph's sentences about a page no
// longer hold.

export const ArtifactIconDealParams = z.object({ target: AppTarget }).passthrough();
export type ArtifactIconDealParams = z.infer<typeof ArtifactIconDealParams>;

/** The face dealt (pattern, palette, the maker's glyph if any), and `servedBy` for an app whose origin serves it. */
export const ArtifactIconDealResult = z.object({ icon: DealtIcon }).passthrough();
export type ArtifactIconDealResult = z.infer<typeof ArtifactIconDealResult>;

/** AP-7a (2026-12-04) — the door's refusal of a page target: the `details` of a PRECONDITION_FAILED, not retryable. A
 * page wears its card and nothing else, so no retry and no other desktop deals it. */
export const ArtifactIconDealPageRefusal = z
  .object({
    service: z.literal(MADE_APP_OPEN.SERVICE),
    reason: z.literal(DEALT_ICON.REASON_PAGE),
  })
  .passthrough();
export type ArtifactIconDealPageRefusal = z.infer<typeof ArtifactIconDealPageRefusal>;
