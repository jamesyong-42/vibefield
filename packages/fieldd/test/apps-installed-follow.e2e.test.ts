// IN-3 (2026-12-04) — an installed copy follows the thing it stands for, over a real daemon and the mock floor: the
// shell registers, says what this desktop installed (`system.shell.appsInstalled`), and is told each installed thing's
// title (`shell.apps.retitled`), a rename, and this desktop's own unpublish (`shell.apps.gone`). Nothing is told gone
// for a thing no row names, and a restart with an installed app whose desktop is not here tells nothing at all.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AppTarget,
  SHELL_PROVIDER_METHODS,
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

const MINE = "01J9ZZZZZZZZZZZZZZZZZZZZZX";
/** an app of a desktop that is not here: no row on this desktop names it */
const AWAY = "01J9ZZZZZZZZZZZZZZZZZZZZZW";
const mine: AppTarget = { kind: "app", artifactId: MINE };
const away: AppTarget = { kind: "app", artifactId: AWAY };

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

function dataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "vf-installed-follow-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "native", "run"), { recursive: true });
  writeFileSync(join(dir, "native", "pairing"), "ab".repeat(32));
  writeLinkFixture(dir);
  return dir;
}

async function floor(dir: string): Promise<MockMgmtServer> {
  const mock = new MockMgmtServer(nativeEndpoint(dir, SOCKETS.MGMT));
  await mock.start();
  cleanup.push(() => mock.stop());
  return mock;
}

/** A daemon on `dir` and its shell, registered for every shell method and answering each `shell.apps.*` call. */
async function boot(dir: string) {
  const daemon = await bootstrap({ dataDir: dir, controlPort: 0, dataPort: 0 });
  cleanup.push(() => daemon.stop());
  const shell = await connect(daemon, daemon.shellToken, "shell-main");
  const answered = new Set<string>();
  const told: ShellProviderCallParams[] = [];
  const answer = setInterval(() => {
    for (const note of shell.notifications) {
      if (note.method !== "shell.provider.call") continue;
      const call = ShellProviderCallParams.parse(note.params);
      if (!call.method.startsWith("shell.apps.") || answered.has(call.callId)) continue;
      answered.add(call.callId);
      told.push(call);
      void shell.call("shell.provider.resolve", {
        callId: call.callId,
        outcome: { result: { heard: true } },
      });
    }
  }, 10);
  cleanup.push(() => clearInterval(answer));
  await shell.call("shell.provider.register", { methods: [...SHELL_PROVIDER_METHODS] });
  return { daemon, shell, told };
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

const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

describe("IN-3 — an installed copy follows its thing, over a real daemon", () => {
  it("tells the title of what this desktop installed, a rename, and its own unpublish; never a thing no row names", async () => {
    const dir = dataDir();
    await floor(dir);
    const { shell, told } = await boot(dir);
    await shell.call("artifact.publish", {
      artifactId: MINE,
      title: "Site",
      source: { kind: "proxy", port: await localSite(), scheme: "http" },
    });
    // AP-7b (2026-12-04): a page is never installed as an app; a set that names one is refused whole
    await expect(
      shell.call("system.shell.appsInstalled", {
        targets: [mine, { kind: "page", appId: "c".repeat(64) }],
      }),
    ).rejects.toMatchObject({ rpc: { data: { kind: "PRECONDITION_FAILED" } } });
    await shell.call("system.shell.appsInstalled", { targets: [mine, away] });
    await until(() => told.length >= 1, 10_000, "the title is told");
    expect(told.map((call) => [call.method, call.params])).toEqual([
      ["shell.apps.retitled", { target: mine, title: "Site" }],
    ]);
    expect(told[0]?.caller).toMatchObject({ clientKind: "fieldd" });

    await shell.call("artifact.update", { artifactId: MINE, title: "Site, renamed" });
    await until(() => told.length >= 2, 10_000, "the rename is told");
    expect(told[1]?.method).toBe("shell.apps.retitled");
    expect(told[1]?.params).toEqual({ target: mine, title: "Site, renamed" });

    await shell.call("artifact.unpublish", { artifactId: MINE });
    await until(
      () => told.some((call) => call.method === "shell.apps.gone"),
      10_000,
      "the removal is told",
    );
    await settle();
    expect(
      told.filter((call) => call.method === "shell.apps.gone").map((call) => call.params),
    ).toEqual([{ target: mine }]);
    expect(JSON.stringify(told), "the app of a desktop not here is told nothing").not.toContain(
      AWAY,
    );
  });

  it("a restart with an installed app whose desktop is not here, and one with no row yet, tells nothing", async () => {
    const dir = dataDir();
    await floor(dir);
    const first = await boot(dir);
    await first.shell.call("system.shell.appsInstalled", { targets: [away] });
    await settle();
    expect(first.told).toEqual([]);
    await first.daemon.stop();

    const second = await boot(dir);
    await settle();
    await settle();
    expect(second.told, "a fresh fieldd says nothing is gone").toEqual([]);
  });
});
