// DS-9 (2026-12-03, AT-D1 (b)) — `system.shell.pageProxy`: the floor's E3 (`native.mesh.egress.httpProxy`) handed to
// the local shell alone, against the mock mgmt server (no cargo). The answer is the contracts fixture the shell's
// reader parses (`system-shell-page-proxy.valid.json`); a window's token never reaches it, whatever scopes it holds;
// a floor with no node or no egress says so through unchanged.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MESH_EGRESS, SOCKETS, SystemShellPageProxyResult } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { bootstrap, type FielddDaemon } from "../src/index";
import { MockMgmtServer, mockEgress } from "../src/testing/mock-mgmt";
import { nativeEndpoint } from "./native-harness";
import { helloAs, WsRpc } from "./ws-rpc";

const FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "contracts",
  "fixtures",
  "system-shell-page-proxy.valid.json",
);

let cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

async function setup(): Promise<{ mock: MockMgmtServer; daemon: FielddDaemon }> {
  const dataDir = mkdtempSync(join(tmpdir(), "vf-page-proxy-"));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  mkdirSync(join(dataDir, "native", "run"), { recursive: true });
  writeFileSync(join(dataDir, "native", "pairing"), "ab".repeat(32));
  const mock = new MockMgmtServer(nativeEndpoint(dataDir, SOCKETS.MGMT));
  await mock.start();
  cleanup.push(() => mock.stop());
  const daemon = await bootstrap({ dataDir, controlPort: 0 });
  cleanup.push(() => daemon.stop());
  return { mock, daemon };
}

async function openRpc(port: number): Promise<WsRpc> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  cleanup.push(() => ws.close());
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  return new WsRpc(ws);
}

describe("DS-9 — system.shell.pageProxy", () => {
  it("hands the local shell E3's address, username and credential, in the contract's shape", async () => {
    const { mock, daemon } = await setup();
    const fixture = SystemShellPageProxyResult.parse(JSON.parse(readFileSync(FIXTURE, "utf8")));
    mock.egress = mockEgress({ httpProxy: { ...fixture } });
    const shell = await openRpc(daemon.controlPort);
    await helloAs(shell, daemon.shellToken, "shell-main");
    const answer = await shell.call("system.shell.pageProxy", {});
    expect(SystemShellPageProxyResult.parse(answer)).toEqual(fixture);
    // read at each ask: a node that restarted minted a new port and credential, and the next ask says them
    mock.egress = mockEgress({
      httpProxy: { address: "127.0.0.1:41700", username: "tsnet", credential: "minted-again" },
    });
    expect(await shell.call("system.shell.pageProxy", {})).toEqual({
      address: "127.0.0.1:41700",
      username: "tsnet",
      credential: "minted-again",
    });
  });

  it("refuses a window's token, even one that holds the shell's scope", async () => {
    const { mock, daemon } = await setup();
    mock.egress = mockEgress();
    const narrow = daemon.tokens.mint(["canvas.read"], "a-window");
    const window = await openRpc(daemon.controlPort);
    await helloAs(window, narrow.token, "renderer");
    const denied = await window.callErr("system.shell.pageProxy", {});
    expect(denied.data?.kind).toBe("FORBIDDEN_SCOPE");

    const wide = daemon.tokens.mint(["tokens.mint"], "not-the-shell");
    const other = await openRpc(daemon.controlPort);
    await helloAs(other, wide.token, "renderer");
    const refused = await other.callErr("system.shell.pageProxy", {});
    expect(refused.data?.kind).toBe("FORBIDDEN_SCOPE");
    expect(JSON.stringify(refused)).not.toContain("mock-http-credential");
  });

  it("says the floor's honest state through: no node, and no egress at all", async () => {
    const { mock, daemon } = await setup();
    const shell = await openRpc(daemon.controlPort);
    await helloAs(shell, daemon.shellToken, "shell-main");

    mock.egress = "mesh-down";
    const down = await shell.callErr("system.shell.pageProxy", {});
    expect(down.data?.kind).toBe("UNAVAILABLE");
    expect(down.data?.details).toMatchObject({
      service: MESH_EGRESS.SERVICE,
      state: MESH_EGRESS.STATE_MESH_DOWN,
    });

    mock.egress = "unsupported";
    const unsupported = await shell.callErr("system.shell.pageProxy", {});
    expect(unsupported.data?.kind).toBe("UNAVAILABLE");
    expect(unsupported.data?.details).toMatchObject({
      service: MESH_EGRESS.SERVICE,
      state: MESH_EGRESS.STATE_UNSUPPORTED,
    });
  });
});
