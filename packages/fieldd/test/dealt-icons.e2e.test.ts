// AP-2 (2026-12-04; the lead's ruling 1, R3) — the dealt icons over a real daemon and the mock floor: a published app
// is dealt at once by its own desktop, its row carries the deal, the shell is asked to draw it, the drawn sizes are
// linked into the app's own preview folder (served by its listener under ARTIFACT_PREVIEW_ROUTE), and the row then
// names this desktop as serving it. The deal door answers an app's deal and refuses what this desktop cannot name. A
// page's deal at the door needs the apps fold, which this harness has no history for: dealt-icons.test.ts deals pages.
// *Amended 2026-12-04 (the person's ruling of that day: a page gets no icon; AP-7a):* no page is dealt. The door
// refuses a page in its own word (`ArtifactIconDealPageRefusal`), whether or not any desktop names it.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ArtifactIconDealPageRefusal,
  ArtifactIconDealResult,
  ArtifactListResult,
  type ArtifactView,
  artifactDealtIconUrl,
  DEALT_ICON,
  dealtIconVariant,
  LAYOUT,
  SHELL_PROVIDER_METHODS,
  ShellIconsDrawParams,
  ShellProviderCallParams,
  SOCKETS,
} from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { bootstrap, type FielddDaemon } from "../src/index";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { writeLinkFixture } from "./link-fixture";
import { nativeEndpoint } from "./native-harness";
import { helloAs, until, WsRpc } from "./ws-rpc";

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

const ARTIFACT_ID = "01J9ZZZZZZZZZZZZZZZZZZZZZY";

interface World {
  readonly dataDir: string;
  readonly daemon: FielddDaemon;
  readonly shell: WsRpc;
  readonly window: WsRpc;
}

async function connect(daemon: FielddDaemon, token: string, clientKind = "renderer") {
  const socket = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
  cleanup.push(() => socket.close());
  await new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });
  const rpc = new WsRpc(socket);
  await helloAs(rpc, token, clientKind);
  return rpc;
}

async function boot(): Promise<World> {
  const dataDir = mkdtempSync(join(tmpdir(), "vf-dealt-e2e-"));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  mkdirSync(join(dataDir, "native", "run"), { recursive: true });
  writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
  writeLinkFixture(dataDir);
  const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
  await mock.start();
  cleanup.push(() => mock.stop());
  const daemon = await bootstrap({ dataDir, controlPort: 0, dataPort: 0 });
  cleanup.push(() => daemon.stop());
  const shell = await connect(daemon, daemon.shellToken, "shell-main");
  await shell.call("shell.provider.register", { methods: [...SHELL_PROVIDER_METHODS] });
  const window = await connect(
    daemon,
    daemon.tokens.mint(["apps.use", "workspace.read"], "window-icons").token,
  );
  return { dataDir, daemon, shell, window };
}

async function localSite(): Promise<number> {
  const site = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html" });
    response.end("ok");
  });
  await new Promise<void>((resolve, reject) => {
    site.once("error", reject);
    site.listen(0, "127.0.0.1", resolve);
  });
  cleanup.push(() => new Promise<void>((resolve) => site.close(() => resolve())));
  const address = site.address();
  if (address === null || typeof address === "string") throw new Error("the site did not bind");
  return address.port;
}

async function rowOf(world: World, want: (row: ArtifactView) => boolean): Promise<ArtifactView> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const { artifacts } = ArtifactListResult.parse(await world.window.call("artifact.list", {}));
    const row = artifacts.find(want);
    if (row !== undefined) return row;
    if (Date.now() > deadline) throw new Error(`no such row in ${JSON.stringify(artifacts)}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

function draws(shell: WsRpc): ShellProviderCallParams[] {
  return shell.notifications
    .filter((notification) => notification.method === "shell.provider.call")
    .map((notification) => ShellProviderCallParams.parse(notification.params))
    .filter((call) => call.method === "shell.icons.draw");
}

/** The daemon's own data folder: the one that holds this app's preview folder. */
function previewFolderOf(dataDir: string, artifactId: string): string {
  const tail = join(...LAYOUT.ARTIFACT_PREVIEWS_DIR, artifactId);
  const found = (readdirSync(dataDir, { recursive: true }) as string[]).find((path) =>
    path.endsWith(tail),
  );
  if (found === undefined) throw new Error("no preview folder for the app");
  return join(dataDir, found);
}

describe("AP-2 — an app dealt by its own desktop, drawn by the shell, served under its own listener", () => {
  it("deals a published app at once, asks the shell to draw it, links it, and then the row names this desktop", async () => {
    const world = await boot();
    await world.shell.call("artifact.publish", {
      artifactId: ARTIFACT_ID,
      title: "Site",
      source: { kind: "proxy", port: await localSite(), scheme: "http" },
    });
    const dealt = await rowOf(world, (row) => row.icon !== undefined);
    expect(dealt.icon?.servedBy, "dealt, not drawn yet").toBeUndefined();

    await until(() => draws(world.shell).length === 1, 10_000, "the shell is asked to draw");
    const [call] = draws(world.shell);
    const asked = ShellIconsDrawParams.parse(call?.params);
    expect(asked).toEqual({
      face: { pattern: dealt.icon?.pattern, palette: dealt.icon?.palette },
      set: "served",
    });
    expect(call?.caller).toMatchObject({ clientKind: "fieldd" });

    // main's part: write every served size under its own folder, then answer
    const previews = previewFolderOf(world.dataDir, ARTIFACT_ID);
    const root = join(previews, "..", "..", "..");
    const variant = dealtIconVariant(asked.face);
    const drawn = join(root, ...LAYOUT.ARTIFACT_DEALT_ICONS_DIR, `v${DEALT_ICON.ENGINE}`, variant);
    mkdirSync(drawn, { recursive: true });
    for (const px of DEALT_ICON.SIZES) writeFileSync(join(drawn, `${px}.png`), `png ${px}`);
    await world.shell.call("shell.provider.resolve", {
      callId: call?.callId,
      outcome: {
        result: { drawn: true, files: DEALT_ICON.SIZES.length, engine: DEALT_ICON.ENGINE },
      },
    });

    const served = await rowOf(world, (row) => row.icon?.servedBy !== undefined);
    expect(served.icon?.servedBy).toBe(served.originDeviceId);
    const linked = join(previews, DEALT_ICON.DIR, `v${DEALT_ICON.ENGINE}`, variant);
    for (const px of DEALT_ICON.SIZES) {
      expect(statSync(join(linked, `${px}.png`)).ino, "a hard link, never a copy").toBe(
        statSync(join(drawn, `${px}.png`)).ino,
      );
    }
    if (served.url !== undefined) {
      expect(artifactDealtIconUrl(served, 128)).toBe(
        `${served.url.replace(/\/$/u, "")}/.vibefield/preview/icons/v1/${variant}/128.png`,
      );
    }

    // the deal door answers the app's own deal and writes nothing new
    const answer = ArtifactIconDealResult.parse(
      await world.window.call("artifact.icon.deal", {
        target: { kind: "app", artifactId: ARTIFACT_ID },
      }),
    );
    expect(answer.icon).toEqual(served.icon);
    // and main asks it as its installer will (IN-1's `fielddDealer`, on main's own connection)
    const fromMain = ArtifactIconDealResult.parse(
      await world.shell.call("artifact.icon.deal", {
        target: { kind: "app", artifactId: ARTIFACT_ID },
      }),
    );
    expect(fromMain.icon).toEqual(served.icon);
    expect(draws(world.shell), "one drawing, never two").toHaveLength(1);
  });

  it("refuses a page in its own word, an app this desktop cannot name, and params that name no target", async () => {
    const world = await boot();
    const page = await world.window.callErr("artifact.icon.deal", {
      target: { kind: "page", appId: "a".repeat(64) },
    });
    expect(page.data?.kind).toBe("PRECONDITION_FAILED");
    expect(page.data?.retryable).toBe(false);
    expect(ArtifactIconDealPageRefusal.parse(page.data?.details)).toEqual({
      service: "apps",
      reason: DEALT_ICON.REASON_PAGE,
    });
    const unknown = await world.window.callErr("artifact.icon.deal", {
      target: { kind: "app", artifactId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" },
    });
    expect(unknown.data?.kind).toBe("NOT_FOUND");
    const bare = await world.window.callErr("artifact.icon.deal", { appId: "a".repeat(64) });
    expect(bare.data?.kind).toBe("PRECONDITION_FAILED");
    expect(draws(world.shell)).toEqual([]);
  });
});
