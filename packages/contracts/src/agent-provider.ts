import { z } from "zod";

// PB-8b (2026-12-04) — puppeteer's provider id, in a leaf of its own so that artifacts.ts (which agent-index.ts imports)
// can name the agent that published a page or an app (`ArtifactPublishedFacts.provider`) in the one grammar every row
// of History speaks. agent-index.ts re-exports it, so every importer reads it where it always did.

/** puppeteer's provider id (`AgentProviderIdSchema`, mirrored: the same
 * grammar, so a value that passes here passes there). Open. */
export const AgentProviderId = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
export type AgentProviderId = z.infer<typeof AgentProviderId>;
