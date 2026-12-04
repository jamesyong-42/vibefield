import type {
  ArtifactPreviewInput,
  ArtifactPreviewOutput,
  ArtifactPublishInput,
  ArtifactPublishOutput,
  ArtifactsListInput,
  ArtifactsListOutput,
  ArtifactUnpublishInput,
  ArtifactUnpublishOutput,
  ArtifactUpdateInput,
} from "@vibefield/contracts";
import { RpcCallError } from "../../../native-link";
import type { PublishCaller, PublishService } from "../../../publish-service";

// PB-1 (track PB; PB-D2 (a), PB-D3 (a), ruled 2026-11-26) — the artifacts room: MT-2's five verbs over this desktop's
// published apps (publish-service.ts). Every agent's (MT-D2), held to this desktop (`device`). An agent publishes a
// built folder as a version VibeField keeps, and updates or unpublishes only an app an agent published under an Agent
// Profile it holds; the service holds that rule, this room names the caller to it. NOTHING here shares: the public
// door is the person's press alone (PB-L2), and no verb or input reaches it. The plane holds each call to its row
// first and writes the audit line before the act (index.ts, MT-L2, CP-L6).

/** Who an artifacts verb answers: a spark or a settled plain run, by its run and its Agent Profiles. */
export interface ArtifactsCaller {
  readonly runtimeRunId: string;
  readonly profiles: readonly string[];
}

/** fieldd's own service, as the room needs it (daemon.ts hands the real one; tests a fake). */
export interface ArtifactsDeps {
  readonly publish: Pick<PublishService, "list" | "preview" | "publish" | "unpublish">;
}

export interface ArtifactsVerbs {
  artifacts_list(caller: ArtifactsCaller, input: ArtifactsListInput): Promise<ArtifactsListOutput>;
  artifact_preview(
    caller: ArtifactsCaller,
    input: ArtifactPreviewInput,
  ): Promise<ArtifactPreviewOutput>;
  artifact_publish(
    caller: ArtifactsCaller,
    input: ArtifactPublishInput,
  ): Promise<ArtifactPublishOutput>;
  artifact_update(
    caller: ArtifactsCaller,
    input: ArtifactUpdateInput,
  ): Promise<ArtifactPublishOutput>;
  artifact_unpublish(
    caller: ArtifactsCaller,
    input: ArtifactUnpublishInput,
  ): Promise<ArtifactUnpublishOutput>;
}

export type ArtifactsVerbName = keyof ArtifactsVerbs;
const NAMES: ReadonlySet<string> = new Set<ArtifactsVerbName>([
  "artifacts_list",
  "artifact_preview",
  "artifact_publish",
  "artifact_update",
  "artifact_unpublish",
]);
export const isArtifactsVerb = (name: string): name is ArtifactsVerbName => NAMES.has(name);

/** Run an artifacts verb on input its own schema has already parsed (the one place the union is widened). */
export function runArtifacts(
  verbs: ArtifactsVerbs,
  name: ArtifactsVerbName,
  caller: ArtifactsCaller,
  input: unknown,
): Promise<unknown> {
  return (verbs[name] as (caller: ArtifactsCaller, input: unknown) => Promise<unknown>)(
    caller,
    input,
  );
}

/** The caller as the service judges it: always an agent, under its own profiles. */
const asAgent = (caller: ArtifactsCaller): PublishCaller => ({
  by: "agent",
  profiles: [...caller.profiles],
});

export function createArtifactsVerbs(deps: ArtifactsDeps): ArtifactsVerbs {
  return {
    async artifacts_list(caller) {
      return { apps: deps.publish.list(asAgent(caller)) };
    },

    async artifact_preview(_caller, input) {
      return await deps.publish.preview(input.folder);
    },

    async artifact_publish(caller, input) {
      // only the folder and the name are read: whatever else an input carries is never an act (PB-D3 (a))
      return await deps.publish.publish({
        folder: input.folder,
        ...(input.name !== undefined ? { name: input.name } : {}),
        caller: asAgent(caller),
      });
    },

    async artifact_update(caller, input) {
      return await deps.publish.publish({
        folder: input.folder,
        id: input.id,
        caller: asAgent(caller),
      });
    },

    async artifact_unpublish(caller, input) {
      const removed = await deps.publish.unpublish(input.id, asAgent(caller));
      if (!removed.removed)
        throw new RpcCallError("NOT_FOUND", "no published app has that id on this computer", false);
      return removed;
    },
  };
}
