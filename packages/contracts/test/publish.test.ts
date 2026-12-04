import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AppTarget } from "../src/app-target";
import {
  ArtifactCatalogEntry,
  ArtifactCatalogSlice,
  ArtifactPublishedFacts,
  ArtifactStatus,
  ArtifactView,
  LocalArtifactIntent,
} from "../src/artifacts";
import { METHODS, reachableFromTailnet } from "../src/methods";
import {
  MESH_PUBLIC,
  NativeMeshFunnelStatus,
  NativeMeshServeUpdateParams,
  PublicServeRoute,
  ServeConfig,
} from "../src/mgmt";
import {
  ArtifactPublishInput,
  ArtifactVersionsResult,
  cameThroughPublicDoor,
  PublicShareLink,
  PublishedAppRecord,
  publicShareLink,
  readPublishManifest,
  SHARE_STATES,
  ShareBoard,
  ShareTarget,
  ShareView,
} from "../src/publish";
import { APP_PUBLISH, PUBLIC_SHARE, TAILNET_SCOPES } from "../src/registries";
import { TOOL_SCHEMAS, TOOLS, toolRow } from "../src/tools";

const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const key = "k4fh2q7xwmrb5d3nyc6ta2pz4e";
const digest = "8f3c2a7d9b1e4f6a0c5d8e2b7a9f1c3e5d7b9a1c3e5f7d9b1a3c5e7f9d1b3a5c";

describe("AppTarget — the one word for a thing of either kind (the lead's ruling 1)", () => {
  it("reads an app by its artifactId and a page by its appId, and ShareTarget is the same schema", () => {
    expect(AppTarget.parse({ kind: "app", artifactId: id })).toEqual({
      kind: "app",
      artifactId: id,
    });
    const page = { kind: "page", appId: "a".repeat(64) };
    expect(AppTarget.parse(page)).toEqual(page);
    expect(AppTarget.safeParse({ kind: "app", appId: "a".repeat(64) }).success).toBe(false);
    expect(AppTarget.safeParse({ kind: "page", artifactId: id }).success).toBe(false);
    expect(ShareTarget).toBe(AppTarget);
  });
});

describe("PB-1 — the manifest, as publish reads it", () => {
  it("reads id, name and fallback beside today's network, and passes every other field", () => {
    const read = readPublishManifest({
      id,
      name: "Trip Planner",
      fallback: "/index.html",
      network: ["api.example.com"],
      theirs: 1,
    });
    expect(read).toEqual({
      id,
      name: "Trip Planner",
      fallback: "/index.html",
      network: ["api.example.com"],
      theirs: 1,
    });
  });

  it("strips a field it cannot read, never the manifest", () => {
    const read = readPublishManifest({
      id: "app_7Q2M",
      name: "",
      fallback: "/other.html",
      network: ["https://api.example.com", "api.example.com"],
    });
    expect(read.id).toBeUndefined();
    expect(read.name).toBeUndefined();
    expect(read.fallback).toBeUndefined();
    expect(read.network).toEqual(["api.example.com"]);
  });

  it("reads anything that is not an object as an empty manifest", () => {
    expect(readPublishManifest(null)).toEqual({});
    expect(readPublishManifest([id])).toEqual({});
    expect(readPublishManifest("x")).toEqual({});
  });
});

describe("PB-1 — the versions door", () => {
  it("drops a version it cannot read, never the list", () => {
    const read = ArtifactVersionsResult.parse({
      artifactId: id,
      current: 1,
      versions: [
        { version: 1, digest, files: 1, bytes: 10, publishedAt: 1, by: "agent" },
        { version: "two" },
      ],
    });
    expect(read.versions).toHaveLength(1);
  });

  it("the rows carry the published facts and the public mark, and lose them, never the row, when unreadable", () => {
    const base = {
      artifactId: id,
      title: "Trip Planner",
      kind: "folder",
      status: "active",
      publishedAt: 1,
      updatedAt: 2,
    };
    expect(
      ArtifactStatus.parse({
        ...base,
        published: { version: 2, versions: 3, by: "agent" },
        public: true,
      }),
    ).toMatchObject({ published: { version: 2, versions: 3, by: "agent" }, public: true });
    const hostile = ArtifactStatus.parse({ ...base, published: { version: 0 }, public: "yes" });
    expect(hostile.published).toBeUndefined();
    expect(hostile.public).toBeUndefined();
    const entry = {
      artifactId: id,
      title: "Trip Planner",
      kind: "folder",
      originDeviceId: "dev-a",
      originBootId: "boot",
      advertisedAvailability: "active",
      availabilityAt: 1,
      publishedAt: 1,
      updatedAt: 1,
    };
    expect(ArtifactCatalogEntry.parse({ ...entry, public: true }).public).toBe(true);
    expect(
      ArtifactView.parse({
        ...entry,
        artifactKey: `dev-a:${id}`,
        originDeviceName: "studio",
        originOnline: true,
        openable: true,
        availability: "active",
        editable: true,
        published: { version: 1, versions: 1, by: "person" },
      }).published,
    ).toEqual({ version: 1, versions: 1, by: "person" });
  });

  it("an intent keeps a published app's headers and facts, and an older intent reads as before", () => {
    const intent = {
      artifactId: id,
      title: "Trip Planner",
      source: { kind: "folder", path: `/data/artifacts/published/${id}/${digest}` },
      listenPort: 12000,
      allow: [],
      publicTls: true,
      desired: "published",
      retiringServeIds: [],
      createdAt: 1,
      updatedAt: 1,
    };
    expect(LocalArtifactIntent.parse(intent).headers).toBeUndefined();
    const kept = LocalArtifactIntent.parse({
      ...intent,
      headers: [{ name: "Referrer-Policy", value: "no-referrer" }],
      published: { version: 1, versions: 1, by: "agent" },
    });
    expect(kept.headers).toHaveLength(1);
    expect(kept.published?.version).toBe(1);
  });
});

describe("PB-1 — the artifacts room: five rows, and no row shares (PB-D3 (a))", () => {
  const names = TOOLS.filter((t) => t.family === "artifacts").map((t) => t.name);

  it("serves MT-2's five verbs, every agent's, held to this device", () => {
    expect(names).toEqual([
      "artifacts_list",
      "artifact_preview",
      "artifact_publish",
      "artifact_update",
      "artifact_unpublish",
    ]);
    for (const name of names) {
      const row = toolRow(name);
      expect(row?.audience, name).toBe("agent");
      expect(row?.scope, name).toBe("device");
      expect(row?.slice, name).toBe("PB-1");
      expect(Object.hasOwn(TOOL_SCHEMAS, name), name).toBe(true);
    }
  });

  it("no tool's name or input names sharing or a public link", () => {
    for (const tool of TOOLS) {
      expect(tool.name, tool.name).not.toMatch(/share|public|funnel/);
    }
    const shape = ArtifactPublishInput.shape;
    expect(Object.keys(shape).sort()).toEqual(["folder", "name"]);
    // a share asked through the input's passthrough is carried, never read: the room reads `folder` and `name` alone
    expect(ArtifactPublishInput.safeParse({ folder: "relative/dist" }).success).toBe(false);
  });
});

describe("PB-2 — the public door's floor seam", () => {
  const route = { prefix: `/s/${key}`, dir: `/data/artifacts/published/${id}/${digest}` };

  it("a public route is a key under /s/ with no trailing slash, onto a folder", () => {
    expect(PublicServeRoute.safeParse(route).success).toBe(true);
    for (const prefix of [
      `/s/${key}/`,
      `/s/${key.toUpperCase()}`,
      `/s/${key}x`,
      `/p/${key}`,
      "/",
    ]) {
      expect(PublicServeRoute.safeParse({ ...route, prefix }).success, prefix).toBe(false);
    }
    expect(MESH_PUBLIC.KEY_PATTERN).toBe("^[a-z2-7]{26}$");
    expect(MESH_PUBLIC.ROUTE_PREFIX).toBe(PUBLIC_SHARE.PATH_PREFIX);
  });

  it("the door is a public serve, open and empty or with routes, bounded by truffle's route cap", () => {
    const door = { serveId: PUBLIC_SHARE.SERVE_ID, name: PUBLIC_SHARE.SERVE_NAME };
    expect(
      ServeConfig.safeParse({ ...door, target: { kind: "public" }, publicRoutes: [] }).success,
    ).toBe(true);
    const many = Array.from({ length: MESH_PUBLIC.ROUTES_MAX + 1 }, () => route);
    expect(
      NativeMeshServeUpdateParams.safeParse({ serveId: door.serveId, publicRoutes: many }).success,
    ).toBe(false);
  });

  it("the Funnel status reads truffle's four states and refuses another", () => {
    for (const state of ["ready", "needsHttps", "needsGrant", "unavailable"]) {
      expect(NativeMeshFunnelStatus.safeParse({ state, ports: [] }).success, state).toBe(true);
    }
    expect(NativeMeshFunnelStatus.safeParse({ state: "later", ports: [] }).success).toBe(false);
  });
});

describe("PB-2 — a share's view, its link and its states", () => {
  it("composes the link from the Mac's name and the key, and refuses any other spelling", () => {
    const link = publicShareLink("studio.tail1234.ts.net", key);
    expect(link).toBe(`https://studio.tail1234.ts.net/s/${key}/`);
    expect(publicShareLink("studio", key)).toBeUndefined();
    expect(publicShareLink("studio.tail1234.ts.net", "short")).toBeUndefined();
    expect(PublicShareLink.safeParse(`https://studio.tail1234.ts.net/s/${key}`).success).toBe(
      false,
    );
    expect(PublicShareLink.safeParse(`http://studio.tail1234.ts.net/s/${key}/`).success).toBe(
      false,
    );
    expect(PublicShareLink.safeParse(`https://u@studio.tail1234.ts.net/s/${key}/`).success).toBe(
      false,
    );
  });

  it("reads a state it does not know as unavailable, and a link it cannot read as none", () => {
    const view = ShareView.parse({
      target: { kind: "app", artifactId: id },
      state: "glowing",
      link: "https://elsewhere.example/x",
    });
    expect(view.state).toBe("unavailable");
    expect(view.link).toBeUndefined();
    expect(SHARE_STATES).toContain("asleep");
  });

  it("a board keeps the shares it can read", () => {
    const board = ShareBoard.parse({
      door: { state: "open", shares: 2 },
      shares: [{ target: { kind: "app", artifactId: id }, state: "on" }, { target: "?" }],
    });
    expect(board.shares).toHaveLength(1);
  });
});

describe("cameThroughPublicDoor: the route, the engine's public mark or a public path; never the login", () => {
  const login = { "tailscale-user-login": "you@example.com" };

  it("a private route's call is not the public door's, with or without a login", () => {
    expect(cameThroughPublicDoor({ headers: login })).toBe(false);
    expect(cameThroughPublicDoor({ routeDoor: "private", headers: login })).toBe(false);
    expect(cameThroughPublicDoor({ headers: login, path: "/.vibefield/v1/me" })).toBe(false);
    // a missing, empty or doubled login is NOBODY, refused by the data service: never read here as a guest
    expect(cameThroughPublicDoor({ routeDoor: "private", headers: {} })).toBe(false);
    expect(cameThroughPublicDoor({ headers: { "tailscale-user-login": " " } })).toBe(false);
    expect(cameThroughPublicDoor({ headers: { "tailscale-user-login": ["a@x", "b@x"] } })).toBe(
      false,
    );
  });

  it("the public route, the funnel header whatever its value, or a public path read as the public door", () => {
    expect(cameThroughPublicDoor({ routeDoor: "public", headers: login })).toBe(true);
    expect(cameThroughPublicDoor({ headers: { ...login, "tailscale-funnel-request": "?1" } })).toBe(
      true,
    );
    expect(cameThroughPublicDoor({ headers: { ...login, "tailscale-funnel-request": "?0" } })).toBe(
      true,
    );
    expect(cameThroughPublicDoor({ headers: login, path: `/s/${key}/.vibefield/v1/me` })).toBe(
      true,
    );
  });
});

describe("PB-1 and PB-2 — the doors' rows", () => {
  const row = (method: string) => METHODS.find((m) => m.method === method);

  it("the versions list federates on apps.use; showing and dropping are local on artifact.publish", () => {
    expect(row("artifact.versions")).toMatchObject({ scope: "apps.use", locality: "federate" });
    for (const method of ["artifact.version.show", "artifact.version.drop"]) {
      expect(row(method), method).toMatchObject({ scope: "artifact.publish", locality: "local" });
    }
    expect(TAILNET_SCOPES).not.toContain("artifact.publish");
  });

  it("share is apps.use (the window's and the phone's), federated and idempotent, its board a whole-value stream", () => {
    for (const method of ["artifact.share.open", "artifact.share.close", "artifact.share.state"]) {
      expect(row(method), method).toMatchObject({
        surface: "product",
        scope: "apps.use",
        idempotent: true,
        locality: "federate",
      });
      expect(reachableFromTailnet(row(method)!), method).toBe(true);
    }
    expect(row("artifact.share.subscribe")).toMatchObject({ scope: "apps.use", locality: "sync" });
  });

  it("the floor's three rows are mgmt and local", () => {
    for (const method of [
      "native.mesh.serve.update",
      "native.mesh.funnel.status",
      "native.mesh.funnel.subscribe",
    ]) {
      expect(row(method), method).toMatchObject({
        surface: "mgmt",
        scope: null,
        locality: "local",
      });
    }
  });

  it("publish's bounds are stated once and the key is long enough to be the secret", () => {
    expect(APP_PUBLISH.VERSIONS_KEPT).toBeGreaterThan(1);
    expect(APP_PUBLISH.FILE_BYTES).toBeLessThanOrEqual(APP_PUBLISH.BYTES);
    // 26 base32 characters carry 130 bits
    expect(PUBLIC_SHARE.KEY_CHARS * 5).toBeGreaterThanOrEqual(128);
    expect(PUBLIC_SHARE.SHARES).toBeLessThan(MESH_PUBLIC.ROUTES_MAX);
  });
});

// PB-1 (2026-12-04; AP-D5 (a), AP-D7 (a)) — a published app's row names the session that last published it, as
// the made fold's rows name a page's, and carries the project its door joined; every field is read tolerantly.
describe("PB-1 — a published app's session and project, on its row", () => {
  const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
  const fixture = (name: string): unknown =>
    JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8"));

  it("the replicated row carries the two session ids and never a project", () => {
    const slice = ArtifactCatalogSlice.parse(fixture("artifact-catalog.published-session"));
    expect(slice.artifacts[0]?.published).toEqual({
      version: 2,
      versions: 2,
      by: "agent",
      sessionId: "01JF0000000000000000000SES",
      rootSessionId: "01JF000000000000000000ROOT",
    });
  });

  it("the view's fixture carries the session, its root and the joined project, under `published`", () => {
    const view = ArtifactView.parse(fixture("artifact-view.published"));
    expect(view.published).toEqual({
      version: 2,
      versions: 2,
      by: "agent",
      sessionId: "01JF0000000000000000000SES",
      rootSessionId: "01JF000000000000000000ROOT",
      projectKey: "r:01JF00000000000000000PROJ",
      place: { device: "01J00000000000000000000001", placeId: "pl-trips" },
      ink: 4,
    });
  });

  it("an unreadable field loses that field alone, never the facts or the row; an older row names none", () => {
    const base = { version: 1, versions: 1, by: "agent" };
    expect(ArtifactPublishedFacts.parse(base)).toEqual(base);
    const hostile = ArtifactPublishedFacts.parse({
      ...base,
      sessionId: "",
      rootSessionId: "x".repeat(257),
      projectKey: "has space",
      place: { device: "" },
      ink: -1,
    });
    expect(hostile).toEqual(base);
    expect(ArtifactPublishedFacts.parse({ ...base, sessionId: "ses-a" }).sessionId).toBe("ses-a");
  });

  it("the registry's record keeps the session that published it, and a record before it, or with a bad one, names none", () => {
    const record = {
      artifactId: id,
      title: "Trips",
      origin: { by: "agent", profiles: ["work"] },
      current: 1,
      next: 2,
      versions: [{ version: 1, digest, files: 1, bytes: 10, publishedAt: 1, by: "agent" }],
      network: [],
      createdAt: 1,
      updatedAt: 1,
    };
    expect(PublishedAppRecord.parse(record).session).toBeUndefined();
    expect(
      PublishedAppRecord.parse({
        ...record,
        session: { sessionId: "ses-a", rootSessionId: "ses-root" },
      }).session,
    ).toEqual({ sessionId: "ses-a", rootSessionId: "ses-root" });
    expect(
      PublishedAppRecord.parse({ ...record, session: { sessionId: "ses-a", rootSessionId: "" } })
        .session,
    ).toEqual({ sessionId: "ses-a" });
    const bad = PublishedAppRecord.parse({ ...record, session: { rootSessionId: "ses-root" } });
    expect(bad.session).toBeUndefined();
    expect(bad.current).toBe(1);
  });
});
