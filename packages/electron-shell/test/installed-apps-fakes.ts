// IN-3 / IN-4 (2026-12-03) — stand-ins for the app writer's and the host's tests: a signer whose code hash is the
// bundle's content (so any change after signing reads as another hash, as a real one does), a Trash that is a folder of
// the test's own, and a host whose loader is a file of the test's own. Nothing here runs codesign or touches a real
// Applications folder; installed-apps-codesign.test.ts is the real signer's row.
import { createHash } from "node:crypto";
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
import type { CodeSigner } from "../src/main/installed-apps/signer";
import type { HostFacts } from "../src/main/installed-apps/writer";

export const APP_ID = "a".repeat(64);
export const OTHER_APP_ID = "b".repeat(64);

/** A page (a made app) with this title, by its app id on its desktop. */
export function refOf(title: string, appId = APP_ID, device = "desk-1"): AppInstallRef {
  return { target: { kind: "page", foldKey: `app:${device}:${appId}`, appId, device }, title };
}

/** A published app (an AH artifact) with this title. */
export function publishedRefOf(
  title: string,
  artifactId = "01HZ0000000000000000000000",
): AppInstallRef {
  return { target: { kind: "app", artifactId, device: "desk-1" }, title };
}

/** The install key of the app `refOf` names (its title never moves it). */
export function keyOf(appId = APP_ID, device = "desk-1"): string {
  return appInstallKey(refOf("x", appId, device).target);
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
