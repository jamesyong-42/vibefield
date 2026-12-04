// PB-1 (track PB, Publish and Share; PB-D2 (a) a built folder kept as a version, PB-D3 (a) an agent publishes and never
// shares; ruled 2026-11-26) — the published apps of this desktop. An agent names a BUILT folder; the files worker checks
// it and copies it once (workspace/host/keep-version.ts, EL2: this process opens no file in it); this service keeps
// the app's record (its versions, the one on show, who published it) and asks the artifact service to serve the
// version on show as a folder artifact under the app's policy headers (`ArtifactService.publishKept`). So the app opens
// after its project folder is gone, keeps its address for life, and every earlier version can be shown again.
//
// The record is the private registry `registries/field.published-apps.v1.json` (`PublishedAppsRegistry`, atomic 0600;
// an unreadable file moved aside, an unreadable record dropped and logged). The kept folders live under
// `artifacts/published/<artifactId>/<digest>/`; this service removes a folder when its version is dropped or its app
// unpublished, and never reads one.
//
// Who may change an app: the person, from a window (`artifact.version.*`, `artifact.unpublish`); an agent, only an app an
// agent published under an Agent Profile it holds (`mayChange`). Nothing here shares: the public door is
// share-service.ts's, and no agent reaches it (PB-L2).
//
// The order of a publish, so a crash leaves nothing a restart cannot finish: the check (a dry run, which also reads
// the manifest), the copy into a staging folder renamed to its digest, the record written, then the serve re-pointed.
// `start()` re-points every app whose serve is not on its version, and removes staging folders a crash left.

import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  APP_PUBLISH,
  type AppVersion,
  type ArtifactPreviewOutput,
  type ArtifactPublishedFacts,
  type ArtifactPublishOutput,
  type ArtifactStatus,
  type ArtifactsListApp,
  type ArtifactVersionsResult,
  LAYOUT,
  madeAppPolicyFromManifest,
  madeAppServeHeaders,
  PUBLISHED_APP_REGISTRY_FILE,
  PublishedAppRecord,
  type PublishedAppSession,
  PublishedAppsRegistry,
  type PublishProblem,
  readAppDataDeclaration,
  readPublishManifest,
  type ServeHeader,
  ShareRecord,
  VibefieldAppManifest,
} from "@vibefield/contracts";
import { createNoopLogger, durableRenameSync, type Logger } from "@vibefield/logging";
import { ulid } from "@vibefield/users";
import { APP_DATA_BRIEFING } from "./app-data-briefing";
import type { KeptArtifactParams } from "./artifact-service";
import type { AppProjectJoin } from "./index-apps-mesh";
import { RpcCallError } from "./native-link";
import type { KeepVersionArgs, KeepVersionValue } from "./workspace/protocol";

/** Who asks: an agent run, under its Agent Profiles, or the person at a window.
 *  - session: PB-1 (2026-12-04) — the agent's session as History names it, when the tool door could read it; a
 *    publish that names one moves the app to that session (`PublishedAppRecord.session`). A person's names none. */
export interface PublishCaller {
  readonly by: "agent" | "person";
  readonly profiles: readonly string[];
  readonly session?: PublishedAppSession;
}

/** The files worker's half (workspace supervisor `keepVersion`). */
export interface PublishFiles {
  keep(args: KeepVersionArgs): Promise<KeepVersionValue>;
}

/** The artifact service's half: the serve, and the rows the shelves read. */
export interface PublishArtifacts {
  publishKept(params: KeptArtifactParams): Promise<ArtifactStatus>;
  unpublish(artifactId: string): Promise<{ removed: boolean }>;
  statuses(): ArtifactStatus[];
}

export interface PublishServiceOptions {
  /** the user root */
  dataDir: string;
  files: PublishFiles;
  artifacts: PublishArtifacts;
  /** whether this desktop has a linked login: nothing serves a published app without one */
  linked: () => boolean;
  logger?: Logger;
  now?: () => number;
  /** test seam: a new app's id */
  mintId?: () => string;
  /** test seam: the registry's write */
  writeFile?: (path: string, body: string) => void;
}

/** A version's folder and serve, as the public door needs it (PB-2). */
export interface PublishedServe {
  artifactId: string;
  folder: string;
  fallback?: "/index.html";
  headers: ServeHeader[];
}

const ATOMIC_SUFFIX = ".tmp";

/** Whether `caller` may change `app` (module header). */
export function mayChange(app: PublishedAppRecord, caller: PublishCaller): boolean {
  if (caller.by === "person") return true;
  if (app.origin.by !== "agent") return false;
  if (app.origin.profiles.length === 0) return caller.profiles.length === 0;
  return app.origin.profiles.some((profile) => caller.profiles.includes(profile));
}

/** The words an agent reads for a problem: what is wrong, where, and what to do (the tool door's voice). */
export function problemWords(problem: PublishProblem): string {
  const at = problem.file !== undefined ? problem.file : "the folder";
  switch (problem.problem) {
    case APP_PUBLISH.PROBLEM_NO_FOLDER:
      return "that path is not a folder on this computer";
    case APP_PUBLISH.PROBLEM_NO_INDEX:
      return "there is no index.html at the folder's root";
    case APP_PUBLISH.PROBLEM_LINK:
      return `${at} is a link or a special file; publish copies only files and folders`;
    case APP_PUBLISH.PROBLEM_ABSOLUTE_URL:
      return (
        `${at}${problem.line !== undefined ? ` line ${problem.line}` : ""} loads ${problem.url ?? "a URL"}, ` +
        "which starts at the site's root; a shared app is served under a path, so build with a relative base " +
        "(Vite: base: './') and relative links"
      );
    case APP_PUBLISH.PROBLEM_TOO_MANY_FILES:
      return `the folder holds more than ${APP_PUBLISH.FILES} files`;
    case APP_PUBLISH.PROBLEM_TOO_LARGE:
      return `the folder holds more than ${APP_PUBLISH.BYTES / (1024 * 1024)} MiB`;
    case APP_PUBLISH.PROBLEM_FILE_TOO_LARGE:
      return `${at} is larger than ${APP_PUBLISH.FILE_BYTES / (1024 * 1024)} MiB`;
    case APP_PUBLISH.PROBLEM_TOO_DEEP:
      return `${at} is nested deeper than ${APP_PUBLISH.DEPTH} folders`;
    case APP_PUBLISH.PROBLEM_LONG_PATH:
      return `${at}: a path longer than ${APP_PUBLISH.PATH_BYTES} bytes`;
    case APP_PUBLISH.PROBLEM_NAME:
      return `a name in ${at} holds a control character`;
    case APP_PUBLISH.PROBLEM_UNREADABLE:
      return `${at} could not be read, or changed while it was copied`;
    default:
      return `${at}: ${problem.problem}`;
  }
}

const LIMIT_PROBLEMS = new Set<string>([
  APP_PUBLISH.PROBLEM_TOO_MANY_FILES,
  APP_PUBLISH.PROBLEM_TOO_LARGE,
  APP_PUBLISH.PROBLEM_FILE_TOO_LARGE,
  APP_PUBLISH.PROBLEM_TOO_DEEP,
  APP_PUBLISH.PROBLEM_LONG_PATH,
]);

/** A folder that cannot be published as it is: PRECONDITION_FAILED, its fact `limit` when a bound is met and
 * `bad-input` otherwise, the problems in its details and the first three in its words. */
function folderRefusal(problems: readonly PublishProblem[]): RpcCallError {
  const fact = problems.some((p) => LIMIT_PROBLEMS.has(p.problem)) ? "limit" : "bad-input";
  const words = problems.slice(0, 3).map(problemWords);
  const more = problems.length > 3 ? ` (and ${problems.length - 3} more)` : "";
  return new RpcCallError(
    "PRECONDITION_FAILED",
    `This folder can't be published as it is: ${words.join("; ")}${more}.`,
    false,
    { fact, problems: problems.slice(0, APP_PUBLISH.PROBLEMS) },
  );
}

function unavailable(state: string, message: string): RpcCallError {
  return new RpcCallError("UNAVAILABLE", message, true, { service: APP_PUBLISH.SERVICE, state });
}

function notFound(artifactId: string): RpcCallError {
  return new RpcCallError("NOT_FOUND", "no published app has that id on this computer", false, {
    artifactId,
  });
}

function notYours(): RpcCallError {
  return new RpcCallError(
    "PRECONDITION_FAILED",
    "that app was not published by an agent under your Agent Profile, so you can't change it; ask the user",
    false,
    { fact: "forbidden" },
  );
}

/** PB-3 — what a folder's vibefield.app.json declares of the app's data (contracts' `readAppDataDeclaration`, the data
 * door's own reader): it declares when `uses` names a room or `rules` a collection. */
export function appDataOf(manifest: unknown): {
  declares: boolean;
  collections: string[];
  stripped?: string[];
} {
  const declaration = readAppDataDeclaration(manifest ?? {});
  const collections = Object.keys(declaration.collections);
  const stripped =
    manifest === undefined ? [] : declaration.stripped.slice(0, APP_PUBLISH.PROBLEMS);
  return {
    declares: (declaration.uses?.length ?? 0) > 0 || collections.length > 0,
    collections,
    ...(stripped.length > 0 ? { stripped: stripped.map((line) => line.slice(0, 200)) } : {}),
  };
}

function withData(version: AppVersion, declares: boolean): AppVersion {
  const { data: _was, ...rest } = version;
  return declares ? { ...rest, data: true } : rest;
}

/** PB-1 — the session an app's row names (`ArtifactPublishedFacts.sessionId`, `rootSessionId`), from its record. */
function publishedSessionFacts(session: PublishedAppSession): {
  sessionId: string;
  rootSessionId?: string;
} {
  return {
    sessionId: session.sessionId,
    ...(session.rootSessionId !== undefined ? { rootSessionId: session.rootSessionId } : {}),
  };
}

/** PB-1 (2026-12-04; AP-D5 (a)) — a published app's row with its project joined at the answering door: from the root of
 * the session that last published it, on the app's own desktop, through the made fold's join (daemon.ts'
 * `appProjectOf`). A row's own project (a replicated claim) is never read. A row that names no session, or whose
 * session's project is unknown, joins none: the app stands on No project. */
export function publishedWithProject(
  published: ArtifactPublishedFacts,
  device: string,
  projectOf: (device: string, rootSessionId: string) => AppProjectJoin | undefined,
): ArtifactPublishedFacts {
  const { projectKey: _key, place: _place, ink: _ink, ...facts } = published;
  const root = facts.rootSessionId ?? facts.sessionId;
  const project = root === undefined ? undefined : projectOf(device, root);
  return project === undefined ? facts : { ...facts, ...project };
}

/** The app's serve headers from its manifest's hosts (DR-D3 (a)); a policy that cannot be composed is the closed one. */
export function publishedHeaders(network: readonly string[]): ServeHeader[] {
  const manifest = VibefieldAppManifest.safeParse({ network: [...network] });
  const policy = madeAppPolicyFromManifest(manifest.success ? manifest.data : {});
  const headers = madeAppServeHeaders(policy);
  if (headers.ok) return headers.headers;
  const closed = madeAppServeHeaders({ source: "manifest", hosts: {} });
  return closed.ok ? closed.headers : [];
}

export class PublishService {
  readonly #opts: PublishServiceOptions;
  readonly #logger: Logger;
  readonly #now: () => number;
  readonly #root: string;
  readonly #registryPath: string;
  #apps = new Map<string, PublishedAppRecord>();
  #shares: ShareRecord[] = [];
  #chain: Promise<void> = Promise.resolve();
  readonly #listeners = new Set<(artifactId: string) => void>();

  constructor(opts: PublishServiceOptions) {
    this.#opts = opts;
    this.#logger = (opts.logger ?? createNoopLogger()).child({ component: "publish" });
    this.#now = opts.now ?? Date.now;
    this.#root = join(opts.dataDir, ...LAYOUT.ARTIFACT_PUBLISHED_DIR);
    this.#registryPath = join(opts.dataDir, ...LAYOUT.REGISTRIES_DIR, PUBLISHED_APP_REGISTRY_FILE);
    this.#load();
  }

  /** The published root, made 0700 when it is not there (the files worker makes nothing above an app's folder). */
  root(): string {
    mkdirSync(this.#root, { recursive: true, mode: 0o700 });
    return this.#root;
  }

  /** Re-point every app whose serve is not on its version, and remove the staging folders a crash left. */
  start(): Promise<void> {
    return this.#enqueue(async () => {
      this.#sweepStaging();
      const statuses = new Map(this.#opts.artifacts.statuses().map((s) => [s.artifactId, s]));
      for (const app of this.#apps.values()) {
        const status = statuses.get(app.artifactId);
        if (
          status?.published?.version === app.current &&
          status.title === app.title &&
          status.published.sessionId === app.session?.sessionId &&
          status.published.rootSessionId === app.session?.rootSessionId
        )
          continue;
        try {
          await this.#serve(app);
        } catch (error) {
          this.#logger.warn(
            "fieldd.publish.serve_deferred",
            "A published app's serve is not up yet",
            {
              artifactId: app.artifactId,
              error: error instanceof Error ? error.message : String(error),
            },
          );
        }
      }
    });
  }

  /** Something about an app's version on show changed (shown, published, unpublished): the share service re-routes. */
  onChanged(fn: (artifactId: string) => void): () => void {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }

  /** The check alone (`artifact_preview`): nothing kept and nothing served. */
  async preview(folder: string): Promise<ArtifactPreviewOutput> {
    const checked = await this.#keep({ source: folder, artifactId: ulid(), dryRun: true });
    const manifest = readPublishManifest(checked.manifest);
    const appData = appDataOf(checked.manifest);
    const known =
      manifest.id !== undefined && this.#apps.has(manifest.id) ? manifest.id : undefined;
    return {
      ready: checked.ok,
      name:
        manifest.name ??
        (known !== undefined ? this.#apps.get(known)?.title : undefined) ??
        folderName(folder),
      ...(known !== undefined ? { id: known } : {}),
      files: checked.files,
      bytes: checked.bytes,
      problems: checked.problems,
      ...(checked.unscanned.length > 0 ? { unscanned: checked.unscanned } : {}),
      ...(checked.skipped > 0 ? { skipped: checked.skipped } : {}),
      // PB-3 — every preview teaches the app API, so an agent learns `vf.*` before it publishes
      appData: { ...appData, guide: APP_DATA_BRIEFING },
    };
  }

  /** Publish a built folder: a new app, or (when `id` names one, or the folder's manifest does) its next version. */
  publish(params: {
    folder: string;
    name?: string;
    id?: string;
    caller: PublishCaller;
  }): Promise<ArtifactPublishOutput> {
    return this.#enqueue(async () => {
      if (!this.#opts.linked())
        throw unavailable(
          APP_PUBLISH.STATE_NOT_LINKED,
          "this computer is not connected to a Tailscale account, so nothing can serve an app it publishes",
        );
      const first = await this.#keep({ source: params.folder, artifactId: ulid(), dryRun: true });
      if (!first.ok) throw folderRefusal(first.problems);
      const manifest = readPublishManifest(first.manifest);
      const appData = appDataOf(first.manifest);
      const named = params.id ?? manifest.id;
      let app = named !== undefined ? this.#apps.get(named) : undefined;
      if (params.id !== undefined && app === undefined) throw notFound(params.id);
      if (app !== undefined && !mayChange(app, params.caller)) throw notYours();
      if (app === undefined && named !== undefined)
        this.#logger.info(
          "fieldd.publish.manifest_id_unknown",
          "A manifest named an app this desktop does not hold",
          {
            artifactId: named,
          },
        );
      const artifactId = app?.artifactId ?? (this.#opts.mintId ?? ulid)();
      const kept = await this.#keep({ source: params.folder, artifactId });
      if (!kept.ok || kept.digest === undefined) throw folderRefusal(kept.problems);
      const now = this.#now();
      const title = params.name ?? manifest.name ?? app?.title ?? folderName(params.folder);
      // PB-1 — the session that publishes it now, else the one that last did (a person's publish names none)
      const session = params.caller.session ?? app?.session;
      const same = app?.versions.find((v) => v.digest === kept.digest);
      let version: number;
      if (app !== undefined && same !== undefined) {
        version = same.version;
        // the same bytes carry the same file; a version kept before PB-3 learns whether it declares data here
        const versions = app.versions.map((v) =>
          v.version !== version ? v : withData(v, appData.declares),
        );
        app = {
          ...app,
          title,
          current: version,
          versions,
          ...(session !== undefined ? { session } : {}),
          updatedAt: now,
        };
      } else {
        version = app?.next ?? 1;
        const entry: AppVersion = {
          version,
          digest: kept.digest,
          files: kept.files,
          bytes: kept.bytes,
          publishedAt: now,
          by: params.caller.by,
          ...(appData.declares ? { data: true as const } : {}),
        };
        const versions = [entry, ...(app?.versions ?? [])];
        const dropped: AppVersion[] = [];
        while (versions.length > APP_PUBLISH.VERSIONS_KEPT) {
          const oldest = versions.pop();
          if (oldest !== undefined) dropped.push(oldest);
        }
        app = PublishedAppRecord.parse({
          artifactId,
          title,
          origin: app?.origin ?? { by: params.caller.by, profiles: [...params.caller.profiles] },
          ...(session !== undefined ? { session } : {}),
          current: version,
          next: version + 1,
          versions,
          ...(manifest.fallback !== undefined ? { fallback: manifest.fallback } : {}),
          network: manifest.network ?? [],
          createdAt: app?.createdAt ?? now,
          updatedAt: now,
        });
        for (const gone of dropped) this.#removeFolder(artifactId, gone.digest);
      }
      // the serve follows the manifest of the bytes on show (the same bytes carry the same manifest)
      const { fallback: _was, ...rest } = app;
      app = PublishedAppRecord.parse({
        ...rest,
        network: manifest.network ?? [],
        ...(manifest.fallback !== undefined ? { fallback: manifest.fallback } : {}),
      });
      this.#put(app);
      const status = await this.#serve(app);
      this.#tell(artifactId);
      return {
        id: artifactId,
        name: app.title,
        version,
        state: status.status,
        ...(status.url !== undefined ? { url: status.url } : {}),
        ...(same !== undefined ? { unchanged: true as const } : {}),
        ...(kept.skipped > 0 ? { skipped: kept.skipped } : {}),
        // PB-3 — what the version declares of its data; the guide while it declares nothing (one that does knows it)
        appData: appData.declares ? appData : { ...appData, guide: APP_DATA_BRIEFING },
      };
    });
  }

  /** Remove an app, its record and every version it kept. False when this desktop holds no such app. */
  unpublish(artifactId: string, caller: PublishCaller): Promise<{ removed: boolean }> {
    return this.#enqueue(async () => {
      const app = this.#apps.get(artifactId);
      if (app === undefined) return { removed: false };
      if (!mayChange(app, caller)) throw notYours();
      this.#apps.delete(artifactId);
      this.#shares = this.#shares.filter(
        (share) => !(share.target.kind === "app" && share.target.artifactId === artifactId),
      );
      this.#write();
      await this.#opts.artifacts.unpublish(artifactId);
      rmSync(join(this.#root, artifactId), { recursive: true, force: true });
      this.#tell(artifactId);
      return { removed: true };
    });
  }

  /** The window's Live unpublish of a published app: the record and its folders go with it. */
  forget(artifactId: string): Promise<void> {
    return this.#enqueue(async () => {
      if (!this.#apps.has(artifactId)) return;
      this.#apps.delete(artifactId);
      this.#shares = this.#shares.filter(
        (share) => !(share.target.kind === "app" && share.target.artifactId === artifactId),
      );
      this.#write();
      rmSync(join(this.#root, artifactId), { recursive: true, force: true });
      this.#tell(artifactId);
    });
  }

  /** This desktop's published apps, as an agent is listed them. */
  list(caller: PublishCaller): ArtifactsListApp[] {
    const statuses = new Map(this.#opts.artifacts.statuses().map((s) => [s.artifactId, s]));
    return [...this.#apps.values()].map((app) => {
      const status = statuses.get(app.artifactId);
      return {
        id: app.artifactId,
        name: app.title,
        version: app.current,
        versions: app.versions.length,
        state: status?.status ?? "starting",
        ...(status?.url !== undefined ? { url: status.url } : {}),
        yours: mayChange(app, caller),
        ...(status?.public === true ? { public: true as const } : {}),
      };
    });
  }

  /** An app's versions, newest first. */
  versions(artifactId: string): ArtifactVersionsResult {
    const app = this.#apps.get(artifactId);
    if (app === undefined) throw notFound(artifactId);
    return { artifactId, current: app.current, versions: [...app.versions] };
  }

  /** Make a kept version the one on show. */
  show(artifactId: string, version: number): Promise<ArtifactStatus> {
    return this.#enqueue(async () => {
      const app = this.#apps.get(artifactId);
      if (app === undefined) throw notFound(artifactId);
      if (!app.versions.some((v) => v.version === version))
        throw new RpcCallError("NOT_FOUND", "that app keeps no such version", false, { version });
      const next = { ...app, current: version, updatedAt: this.#now() };
      this.#put(next);
      const status = await this.#serve(next);
      this.#tell(artifactId);
      return status;
    });
  }

  /** Remove a kept version and its folder; the one on show is refused. */
  drop(artifactId: string, version: number): Promise<{ dropped: boolean }> {
    return this.#enqueue(async () => {
      const app = this.#apps.get(artifactId);
      if (app === undefined) throw notFound(artifactId);
      const gone = app.versions.find((v) => v.version === version);
      if (gone === undefined) return { dropped: false };
      if (version === app.current)
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          "that version is the one on show; show another version first",
          false,
          { problem: "current" },
        );
      const next = PublishedAppRecord.parse({
        ...app,
        versions: app.versions.filter((v) => v.version !== version),
        updatedAt: this.#now(),
      });
      this.#put(next);
      this.#removeFolder(artifactId, gone.digest);
      await this.#serve(next);
      return { dropped: true };
    });
  }

  /** The version on show of an app, as the public door serves it (PB-2); undefined for an app this desktop does not
   * publish. */
  served(artifactId: string): PublishedServe | undefined {
    const app = this.#apps.get(artifactId);
    const shown = app?.versions.find((v) => v.version === app.current);
    if (app === undefined || shown === undefined) return undefined;
    return {
      artifactId,
      folder: join(this.#root, artifactId, shown.digest),
      ...(app.fallback !== undefined ? { fallback: app.fallback } : {}),
      headers: publishedHeaders(app.network),
    };
  }

  /** PB-3's port (builder data's `ServedApps.app`, app-data-plane.ts): a published app as its data door reads it, the
   * manifest's id as its key, its name, the version on show and that version's kept folder (whose `vibefield.app.json`
   * the data door reads). The daemon's adapter adds the listener's port (`ArtifactService.keptIntent`) and, while it is
   * shared, the public origin (`ShareService.publicOrigin`). Undefined for an app this desktop does not publish. */
  servedApp(
    artifactId: string,
  ): { key: string; name: string; version: number; folder: string } | undefined {
    const app = this.#apps.get(artifactId);
    const shown = this.served(artifactId);
    if (app === undefined || shown === undefined) return undefined;
    return { key: artifactId, name: app.title, version: app.current, folder: shown.folder };
  }

  /** Whether this desktop publishes the app. */
  has(artifactId: string): boolean {
    return this.#apps.has(artifactId);
  }

  // ---- PB-2: the shares live in the same file, so one write keeps both ----

  shares(): readonly ShareRecord[] {
    return this.#shares;
  }

  /** Replace the share records, durably, before the door is told (share-service.ts). */
  setShares(shares: readonly ShareRecord[]): void {
    this.#shares = [...shares];
    this.#write();
  }

  // ---- internals ----

  async #keep(args: Omit<KeepVersionArgs, "root">): Promise<KeepVersionValue> {
    try {
      return await this.#opts.files.keep({ ...args, root: this.root() });
    } catch (error) {
      if (error instanceof RpcCallError) throw error;
      // the files worker's refusal (`FilesHostRefusal.error.code`), or a test's error with its own code
      const shaped = error as { code?: unknown; error?: { code?: unknown } } | null;
      const code = shaped?.error?.code ?? shaped?.code;
      if (code === "invalid")
        throw new RpcCallError(
          "PRECONDITION_FAILED",
          error instanceof Error ? error.message : "that folder can't be published",
          false,
          { fact: "bad-input" },
        );
      throw unavailable(
        APP_PUBLISH.STATE_FILES_DOWN,
        "VibeField's files service is not answering; ask again in a moment",
      );
    }
  }

  async #serve(app: PublishedAppRecord): Promise<ArtifactStatus> {
    const shown = app.versions.find((v) => v.version === app.current);
    if (shown === undefined) throw notFound(app.artifactId);
    return await this.#opts.artifacts.publishKept({
      artifactId: app.artifactId,
      title: app.title,
      folder: join(this.#root, app.artifactId, shown.digest),
      ...(app.fallback !== undefined ? { fallback: app.fallback } : {}),
      headers: publishedHeaders(app.network),
      published: {
        version: app.current,
        versions: app.versions.length,
        by: shown.by,
        // PB-3 — the version on show declares data: its private serve carries the data route (artifact-service.ts)
        ...(shown.data === true ? { data: true as const } : {}),
        // PB-1 — the session that last published it: its row stands in that session's project and at its foot
        ...(app.session !== undefined ? publishedSessionFacts(app.session) : {}),
      },
    });
  }

  /** PB-3 — whether the app's version on show declares its data, so its private serve carries `/.vibefield/v1`. */
  carriesData(artifactId: string): boolean {
    const app = this.#apps.get(artifactId);
    return app?.versions.find((v) => v.version === app.current)?.data === true;
  }

  #put(app: PublishedAppRecord): void {
    this.#apps.set(app.artifactId, app);
    this.#write();
  }

  #tell(artifactId: string): void {
    for (const fn of this.#listeners) {
      try {
        fn(artifactId);
      } catch (error) {
        this.#logger.warn("fieldd.publish.listener_failed", "A published app's listener threw", {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  #removeFolder(artifactId: string, digest: string): void {
    try {
      rmSync(join(this.#root, artifactId, digest), { recursive: true, force: true });
    } catch (error) {
      this.#logger.warn(
        "fieldd.publish.folder_left",
        "A dropped version's folder could not be removed",
        {
          artifactId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
    }
  }

  #sweepStaging(): void {
    let apps: string[];
    try {
      apps = readdirSync(this.#root);
    } catch {
      return;
    }
    for (const app of apps) {
      let names: string[];
      try {
        names = readdirSync(join(this.#root, app));
      } catch {
        continue;
      }
      for (const name of names)
        if (name.startsWith(".staging-"))
          rmSync(join(this.#root, app, name), { recursive: true, force: true });
    }
  }

  #load(): void {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(this.#registryPath, "utf8"));
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === "ENOENT") return;
      this.#quarantine();
      return;
    }
    const read = PublishedAppsRegistry.safeParse(raw);
    if (!read.success) {
      this.#quarantine();
      return;
    }
    let dropped = 0;
    for (const entry of read.data.apps) {
      const app = PublishedAppRecord.safeParse(entry);
      if (app.success && app.data.versions.some((v) => v.version === app.data.current))
        this.#apps.set(app.data.artifactId, app.data);
      else dropped += 1;
    }
    for (const entry of read.data.shares) {
      const share = ShareRecord.safeParse(entry);
      if (share.success) this.#shares.push(share.data);
      else dropped += 1;
    }
    if (dropped > 0)
      this.#logger.warn(
        "fieldd.publish.records_dropped",
        "Records the published apps' file could not read",
        {
          dropped,
        },
      );
  }

  #quarantine(): void {
    const aside = `${this.#registryPath}.unreadable-${this.#now()}`;
    try {
      renameSync(this.#registryPath, aside);
    } catch {
      // nothing to move aside
    }
    this.#logger.warn(
      "fieldd.publish.registry_unreadable",
      "The published apps' file was unreadable and moved aside",
    );
  }

  #write(): void {
    const body = `${JSON.stringify({ v: 1, apps: [...this.#apps.values()], shares: this.#shares })}\n`;
    (this.#opts.writeFile ?? atomicWrite)(this.#registryPath, body);
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.#chain.then(operation);
    this.#chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

function folderName(folder: string): string {
  const parts = folder.split("/").filter((part) => part.length > 0);
  const last = parts.at(-1) ?? "App";
  const generic = new Set(["dist", "build", "out", "public", "www", "site", "_site"]);
  const name = generic.has(last.toLowerCase()) && parts.length > 1 ? (parts.at(-2) ?? last) : last;
  return name.slice(0, 128);
}

/** Written whole beside the file, fsynced, then renamed over it: the file is whole or the old one stands. */
function atomicWrite(path: string, body: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}${ATOMIC_SUFFIX}`;
  writeFileSync(tmp, body, { mode: 0o600 });
  const handle = openSync(tmp, "r+");
  try {
    fsyncSync(handle);
  } finally {
    closeSync(handle);
  }
  durableRenameSync(tmp, path);
}
