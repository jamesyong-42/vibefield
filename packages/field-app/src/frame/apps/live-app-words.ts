import { refusedForRoom } from "@vibefield/fieldd-client";

// The Hub's words for an act's failure (DESIGN.md §8 "Artifacts — the Artifacts shelf's contents"; §9 "Apps"), shared
// since AP-3 (2026-12-04) by Live's island, which publishes, and the shelf's app menu, which renames and removes what
// was published: one sentence per failure, whichever place the act was asked from.

/** The catalog's read, as an act's failure names it. */
export const LOAD_LIVE_APPS = "load live apps";

/** What an act on a live app says when it fails: `action` is the act's own words ("remove this app"). */
export function liveAppErrorWords(error: unknown, action: string): string {
  const kind =
    typeof error === "object" && error !== null && "kind" in error
      ? String((error as { kind: unknown }).kind)
      : "";
  const details =
    typeof error === "object" && error !== null && "details" in error
      ? (error as { details?: unknown }).details
      : undefined;
  const detailCode =
    typeof details === "object" &&
    details !== null &&
    "code" in details &&
    typeof (details as { code?: unknown }).code === "string"
      ? (details as { code: string }).code
      : "";
  if (detailCode === "STATIC_ROOT_INVALID") {
    return "That folder cannot be served. Choose another folder.";
  }
  if (kind === "UNAVAILABLE") return "Desktop services are unavailable. Try again in a moment.";
  if (kind === "UNAUTHORIZED" || kind === "FORBIDDEN_SCOPE")
    return `VibeField does not have permission to ${action}.`;
  if (kind === "CONFLICT") return "That operation is already in progress. Try again shortly.";
  // The limit is the apps' own. A feed fieldd refused for room wears the same
  // kind and is no app limit (item 476): it falls through to the act's own line.
  if (kind === "RESOURCE_EXHAUSTED" && !refusedForRoom(error))
    return "The app limit has been reached.";
  if (kind === "NOT_FOUND") {
    return action === LOAD_LIVE_APPS
      ? "Live apps are unavailable in this build."
      : "That app no longer exists.";
  }
  return `Could not ${action}. Try again.`;
}
