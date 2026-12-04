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
  PagePublishInput,
  PagePublishOutput,
  PageUpdateInput,
  PublishedAppSession,
} from "@vibefield/contracts";
import { RpcCallError } from "../../../native-link";
import type { PublishCaller, PublishService } from "../../../publish-service";

// PB-1 (track PB; PB-D2 (a), PB-D3 (a), ruled 2026-11-26) — the artifacts room: MT-2's five verbs over this desktop's
// published apps (publish-service.ts). Every agent's (MT-D2), held to this desktop (`device`). An agent publishes a
// built folder as a version VibeField keeps, and updates or unpublishes only an app an agent published under an Agent
// Profile it holds; the service holds that rule, this room names the caller to it. NOTHING here shares: the public
// door is the person's press alone (PB-L2), and no verb or input reaches it. The plane holds each call to its row
// first and writes the audit line before the act (index.ts, MT-L2, CP-L6).
//
// PB-8 (2026-12-04; the person's ruling 1b) — and its pages: `page_publish` and `page_update` publish a PAGE (one HTML
// file, a built folder, or a URL) beside the app's two, under the same rules; `artifacts_list`, `artifact_preview` and
// `artifact_unpublish` serve both kinds.

/** Who an artifacts verb answers: a spark or a settled plain run, by its run and its Agent Profiles. */
export interface ArtifactsCaller {
  readonly runtimeRunId: string;
  readonly profiles: readonly string[];
}

/** fieldd's own service, as the room needs it (daemon.ts hands the real one; tests a fake).
 *  - sessionOf: PB-1 (2026-12-04; AP-D5 (a), AP-D7 (a)) — the calling run's session as History names it (its id and
 *    its root), read when it publishes, so the app stands in that session's project and at its foot. Undefined when
 *    History has not read the session (or is off): the publish goes ahead and names none. */
export interface ArtifactsDeps {
  readonly publish: Pick<
    PublishService,
    "list" | "preview" | "publish" | "publishPage" | "unpublish"
  >;
  readonly sessionOf?: (runtimeRunId: string) => Promise<PublishedAppSession | undefined>;
  /** PB-8b (2026-12-04; AP-D4 (a)) — the calling run's agent as puppeteer names it (its row's provider id), read when
   * it publishes so the page wears its maker's seal. Undefined when the run is not listed: the publish goes ahead and
   * names none. Never compared to anything here (R23b). */
  readonly providerOf?: (runtimeRunId: string) => string | undefined;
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
  page_publish(caller: ArtifactsCaller, input: PagePublishInput): Promise<PagePublishOutput>;
  page_update(caller: ArtifactsCaller, input: PageUpdateInput): Promise<PagePublishOutput>;
}

export type ArtifactsVerbName = keyof ArtifactsVerbs;
const NAMES: ReadonlySet<string> = new Set<ArtifactsVerbName>([
  "artifacts_list",
  "artifact_preview",
  "artifact_publish",
  "artifact_update",
  "artifact_unpublish",
  "page_publish",
  "page_update",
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
  /** The publishing caller, with its session when History names it: a lookup that fails loses the session, never the
   * publish. */
  const publishing = async (caller: ArtifactsCaller): Promise<PublishCaller> => {
    const session =
      deps.sessionOf === undefined
        ? undefined
        : await deps.sessionOf(caller.runtimeRunId).catch(() => undefined);
    const provider = deps.providerOf?.(caller.runtimeRunId);
    return {
      ...asAgent(caller),
      ...(session !== undefined ? { session } : {}),
      ...(provider !== undefined ? { provider } : {}),
    };
  };

  return {
    async artifacts_list(caller) {
      return { apps: deps.publish.list(asAgent(caller)) };
    },

    async artifact_preview(_caller, input) {
      return await deps.publish.preview(input.folder);
    },

    async artifact_publish(caller, input) {
      // only the folder, the name and the icon word are read: whatever else an input carries is never an act
      // (PB-D3 (a))
      return await deps.publish.publish({
        folder: input.folder,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.icon !== undefined ? { icon: input.icon } : {}),
        caller: await publishing(caller),
      });
    },

    async artifact_update(caller, input) {
      return await deps.publish.publish({
        folder: input.folder,
        id: input.id,
        ...(input.icon !== undefined ? { icon: input.icon } : {}),
        caller: await publishing(caller),
      });
    },

    async page_publish(caller, input) {
      return await deps.publish.publishPage({
        ...pageSource(input),
        ...(input.name !== undefined ? { name: input.name } : {}),
        caller: await publishing(caller),
      });
    },

    async page_update(caller, input) {
      return await deps.publish.publishPage({
        ...pageSource(input),
        id: input.id,
        caller: await publishing(caller),
      });
    },

    async artifact_unpublish(caller, input) {
      const removed = await deps.publish.unpublish(input.id, asAgent(caller));
      if (!removed.removed)
        throw new RpcCallError(
          "NOT_FOUND",
          "no published app or page has that id on this computer",
          false,
        );
      return removed;
    },
  };
}

/** A page's source as the input names it: exactly one (its schema's refinement holds it). */
function pageSource(input: {
  folder?: string | undefined;
  file?: string | undefined;
  url?: string | undefined;
}): {
  folder?: string;
  file?: string;
  url?: string;
} {
  if (input.url !== undefined) return { url: input.url };
  if (input.file !== undefined) return { file: input.file };
  return input.folder !== undefined ? { folder: input.folder } : {};
}
