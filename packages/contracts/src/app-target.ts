import { z } from "zod";
import { ArtifactId, MadeAppId } from "./artifacts";

// ── AP-2 (2026-12-04; the lead's ruling 1, R1) — the thing a door names: an APP (a row of the `artifact.*` doors,
// `ArtifactView`, by its `artifactId`) or a PAGE (a row of `index.apps.*`, `IndexApp`, by its `appId`). ──
//
// The track's ONE declaration of it (the lead's ruling 1, R1 and R2): Share (`ShareTarget`, publish.ts, is its alias)
// and the deal (`artifact.icon.deal`) take this. Install as App takes its app half alone (`AppInstallTarget`,
// app-install.ts; AP-7b, 2026-12-04: a page is never installed as an app). The mark
// door spells the same shape as `ArtifactMarkTarget` in artifacts.ts, which this file imports and so cannot be imported
// by.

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
