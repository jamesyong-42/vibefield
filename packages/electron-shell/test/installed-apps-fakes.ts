// IN-3 / IN-4 (2026-12-03) — stand-ins for the app writer's and the host's tests: a signer whose code hash is the
// bundle's content (so any change after signing reads as another hash, as a real one does), a Trash that is a folder of
// the test's own, and a host whose loader is a file of the test's own. Nothing here runs codesign or touches a real
// Applications folder; installed-apps-codesign.test.ts is the real signer's row.
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import {
  APP_INSTALL,
  type AppInstallRef,
  appInstallKey,
  DESKTOP_APP_ID,
} from "@vibefield/contracts";
import { vi } from "vitest";
import type { AppShim, AppShimServer, AppWindow } from "../src/main/installed-apps/host";
import type { CodeSigner } from "../src/main/installed-apps/signer";
import type { HostFacts } from "../src/main/installed-apps/writer";

export const APP_ID = "a".repeat(64);
export const OTHER_APP_ID = "b".repeat(64);

/** A page (`index.apps.*`'s row, a made app) with this title, by its app id. */
export function refOf(title: string, appId = APP_ID): AppInstallRef {
  return { target: { kind: "page", appId }, title };
}

export const ARTIFACT_ID = "01HZ0000000000000000000000";

/** An app (`artifact.*`'s row) with this title, by its artifact id. */
export function appRefOf(title: string, artifactId = ARTIFACT_ID): AppInstallRef {
  return { target: { kind: "app", artifactId }, title };
}

/** The install key of the page `refOf` names (its title never moves it). */
export function keyOf(appId = APP_ID): string {
  return appInstallKey(refOf("x", appId).target);
}

function filesOf(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(path);
    }
  };
  walk(root);
  return out;
}

/** The bundle's content hash, 40 hex: its files' paths and bytes. */
export function contentHash(bundle: string): string {
  const hash = createHash("sha256");
  for (const file of filesOf(bundle)) {
    hash.update(relative(bundle, file));
    hash.update(readFileSync(file));
  }
  return hash.digest("hex").slice(0, 40);
}

export interface FakeSigner extends CodeSigner {
  signed: string[];
  fail: boolean;
}

export function fakeSigner(): FakeSigner {
  const signer: FakeSigner = {
    signed: [],
    fail: false,
    async sign(bundlePath) {
      signer.signed.push(basename(bundlePath));
      if (signer.fail) return { ok: false, why: "codesign exited 1" };
      return { ok: true, cdhash: contentHash(bundlePath) };
    },
    async codeHash(bundlePath) {
      try {
        return contentHash(bundlePath);
      } catch {
        return null;
      }
    },
    async verify(bundlePath, requirement) {
      try {
        return requirement.includes(`cdhash H"${contentHash(bundlePath)}"`);
      } catch {
        return false;
      }
    },
  };
  return signer;
}

export interface Rig {
  root: string;
  folder: string;
  recordFile: string;
  trashDir: string;
  trashed: string[];
  trash(path: string): Promise<void>;
  host: HostFacts;
  cleanup(): void;
}

export function rig(): Rig {
  const root = mkdtempSync(join(tmpdir(), "vf-installed-apps-"));
  const folder = join(root, "Applications", APP_INSTALL.FOLDER);
  const trashDir = join(root, "Trash");
  mkdirSync(trashDir, { recursive: true });
  const loaderPath = join(root, "VibeField.app", "Contents", "Frameworks", "app_shim_loader");
  mkdirSync(join(loaderPath, ".."), { recursive: true });
  writeFileSync(loaderPath, "loader v1");
  const trashed: string[] = [];
  return {
    root,
    folder,
    recordFile: join(root, "user", "apps", APP_INSTALL.RECORD_FILE),
    trashDir,
    trashed,
    async trash(path) {
      trashed.push(path);
      renameSync(path, join(trashDir, `${trashed.length}-${basename(path)}`));
    },
    host: {
      bundlePath: join(root, "VibeField.app"),
      bundleId: DESKTOP_APP_ID,
      loaderPath,
      loaderDigest: createHash("sha256").update("loader v1").digest("hex"),
      server: APP_INSTALL.SERVER_NAME,
      hostArguments: [APP_INSTALL.LAUNCH_ARG],
      development: false,
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

/** Wait for what a connection's judgement ends in (it reads the disk, so it is not a fixed number of turns). */
export function until(check: () => void): Promise<void> {
  return vi.waitFor(check, { timeout: 5_000, interval: 5 });
}

/** Electron's AppShimHost, its window and its server, as the host sees them. */
export class FakeShim extends EventEmitter implements AppShim {
  connected = true;
  quits = 0;
  requirements: string[] = [];
  constructor(
    readonly bundlePath: string,
    private readonly satisfies: (requirement: string) => boolean,
    readonly pid = 4242,
  ) {
    super();
  }
  satisfiesCodeRequirement(requirement: string): boolean {
    this.requirements.push(requirement);
    return this.satisfies(requirement);
  }
  isConnected(): boolean {
    return this.connected;
  }
  quit(): void {
    this.quits += 1;
    this.connected = false;
    this.emit("disconnected", {});
  }
}

export class FakeWindow extends EventEmitter implements AppWindow {
  destroyed = false;
  shown = 0;
  focused = 0;
  reloads = 0;
  readonly webContents = {
    reload: () => {
      this.reloads += 1;
    },
  };
  isDestroyed(): boolean {
    return this.destroyed;
  }
  show(): void {
    this.shown += 1;
  }
  focus(): void {
    this.focused += 1;
  }
  close(): void {
    this.destroyed = true;
    this.emit("closed");
  }
}

export class FakeServer implements AppShimServer<FakeShim> {
  started: string[] = [];
  stopped = 0;
  throws = false;
  readonly #connected = new Set<(shim: FakeShim) => void>();
  readonly #mismatch = new Set<(path: string) => void>();
  start(name: string): void {
    if (this.throws) throw new Error("another copy holds the name");
    this.started.push(name);
  }
  stop(): void {
    this.stopped += 1;
  }
  onConnected(listener: (shim: FakeShim) => void): () => void {
    this.#connected.add(listener);
    return () => this.#connected.delete(listener);
  }
  onVersionMismatch(listener: (path: string) => void): () => void {
    this.#mismatch.add(listener);
    return () => this.#mismatch.delete(listener);
  }
  connect(shim: FakeShim): void {
    for (const listener of this.#connected) listener(shim);
  }
}
