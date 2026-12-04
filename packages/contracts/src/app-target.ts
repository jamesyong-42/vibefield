import { z } from "zod";
import { ArtifactId, MadeAppId } from "./artifacts";

// ── AP-2 (2026-12-04; the lead's ruling 1, R1) — the thing a door names: an APP (a row of the `artifact.*` doors,
// `ArtifactView`, by its `artifactId`) or a PAGE (a row of `index.apps.*`, `IndexApp`, by its `appId`). ──
//
// PB-1's contracts export this same union under this name (with `ShareTarget` as its alias). It is declared here only
// until those contracts stand in this tree: when they do, this file goes, and `appTargetKey` moves beside theirs.

export const AppTarget = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("app"), artifactId: ArtifactId }).passthrough(),
  z.object({ kind: z.literal("page"), appId: MadeAppId }).passthrough(),
]);
export type AppTarget = z.infer<typeof AppTarget>;

/** A target's one spelling: `app:<artifactId>` or `page:<appId>`. What a settings key hashes (as Keep hashes a fold
 * key: sha256 of the UTF-8, 64 lowercase hex), so an app and a page can never share a key. */
export function appTargetKey(target: AppTarget): string {
  return target.kind === "app" ? `app:${target.artifactId}` : `page:${target.appId}`;
}
