// PB-1 (track PB; PB-D2 (a)) — the versions doors over a real daemon and the mock floor: registered, held to their
// rows, and answering NOT_FOUND for an app this desktop does not publish. The files worker is not started in this
// harness, so a publish through the daemon is not here (publish.test.ts runs the worker's module in process).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SOCKETS } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { bootstrap } from "../src/index";
import { MockMgmtServer } from "../src/testing/mock-mgmt";
import { writeLinkFixture } from "./link-fixture";
import { nativeEndpoint } from "./native-harness";
import { helloAs, WsRpc } from "./ws-rpc";

const A = "01ARZ3NDEKTSV4RRFFQ69G5FAV";

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

async function boot() {
  const dataDir = mkdtempSync(join(tmpdir(), "vf-pb1-doors-"));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  mkdirSync(join(dataDir, "native", "run"), { recursive: true });
  writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
  writeLinkFixture(dataDir);
  const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
  await mock.start();
  cleanup.push(() => mock.stop());
  const daemon = await bootstrap({ dataDir, controlPort: 0, dataPort: 0 });
  cleanup.push(() => daemon.stop());
  const ws = new WebSocket(`ws://127.0.0.1:${daemon.controlPort}`);
  cleanup.push(() => ws.close());
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  const shell = new WsRpc(ws);
  await helloAs(shell, daemon.shellToken, "shell-main");
  return { shell };
}

describe("PB-1 — the versions doors over a real daemon", () => {
  it("answers NOT_FOUND for an app this desktop does not publish, on every door", async () => {
    const { shell } = await boot();
    for (const [method, params] of [
      ["artifact.versions", { artifactId: A }],
      ["artifact.version.show", { artifactId: A, version: 1 }],
      ["artifact.version.drop", { artifactId: A, version: 1 }],
    ] as const) {
      const error = await shell.callErr(method, params);
      expect(error.data?.kind, method).toBe("NOT_FOUND");
    }
  });

  it("refuses a malformed ask before it reaches the service", async () => {
    const { shell } = await boot();
    const error = await shell.callErr("artifact.version.show", { artifactId: A, version: 0 });
    expect(error.data?.kind).toBe("PRECONDITION_FAILED");
  });
});
