// IN-3 (2026-12-03) — the real signer and the real loader, on this Mac (darwin only): the app writer copies the
// `app_shim_loader` of the Electron this package installs, signs the app with `/usr/bin/codesign` as Claude's and
// Chrome's installed apps are signed (check C1), and reads its code hash back; the requirement IN-4 checks holds for that
// app and no other, and an Info.plist changed after signing no longer verifies. Nothing is opened or launched, and
// everything is written under the OS temp. A tree whose Electron package has no binary skips the rows, unless
// VIBEFIELD_TEST_ELECTRON_APP names an Electron.app of the same version (an unpacked copy of its release archive).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_INSTALL, appInstallKey } from "@vibefield/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { codeRequirementOf } from "../src/main/installed-apps/bundle";
import { readHostFacts } from "../src/main/installed-apps/host-facts";
import { codesignSigner } from "../src/main/installed-apps/signer";
import { AppWriter } from "../src/main/installed-apps/writer";
import { refOf } from "./installed-apps-fakes";

const ELECTRON_APP =
  process.env["VIBEFIELD_TEST_ELECTRON_APP"] ??
  fileURLToPath(new URL("../node_modules/electron/dist/Electron.app", import.meta.url));
const runs = process.platform === "darwin" && existsSync(ELECTRON_APP);

let roots: string[] = [];
afterEach(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots = [];
});

/** What codesign displays, from both streams (it says its details on stderr). */
function shown(args: string[]): string {
  const result = spawnSync("/usr/bin/codesign", args, { encoding: "utf8" });
  return `${result.stdout}\n${result.stderr}`;
}

describe.skipIf(!runs)("IN-3 on this Mac: a real app, signed by codesign", () => {
  it("reads this VibeField's bundle, its id and Electron's loader", async () => {
    const facts = await readHostFacts({
      execPath: join(ELECTRON_APP, "Contents", "MacOS", "Electron"),
      development: true,
    });
    expect(facts).not.toBeNull();
    expect(facts?.bundleId).toBe("com.github.Electron");
    expect(existsSync(facts?.loaderPath ?? "")).toBe(true);
    expect(facts?.loaderDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(facts?.server).toBe(APP_INSTALL.DEV_SERVER_NAME);
  });

  it("writes and signs an app as Claude's and Chrome's are signed, and its requirement holds for it alone", async () => {
    const root = mkdtempSync(join(tmpdir(), "vf-installed-sign-"));
    roots.push(root);
    const facts = await readHostFacts({
      execPath: join(ELECTRON_APP, "Contents", "MacOS", "Electron"),
      development: true,
    });
    if (facts === null) throw new Error("no host facts");
    const signer = codesignSigner({ tmp: root });
    const folder = join(root, "Applications", APP_INSTALL.FOLDER);
    const writer = new AppWriter({
      folder,
      recordFile: join(root, "apps", APP_INSTALL.RECORD_FILE),
      host: facts,
      signer,
      trash: async () => {
        throw new Error("nothing is trashed here");
      },
      about: "Made in VibeField, which runs it on this Mac.",
    });
    const ref = refOf("Trip Planner");
    const result = await writer.install(ref);
    expect(result).toEqual({ ok: true, state: { state: "installed", name: "Trip Planner" } });
    const app = join(folder, "Trip Planner.app");
    const record = writer.record(appInstallKey(ref.target));
    if (record === undefined) throw new Error("not recorded");

    const details = shown(["-dvvv", app]);
    expect(details).toContain("Signature=adhoc");
    expect(details).toMatch(/flags=0x[0-9a-f]+\(adhoc,kill,restrict,runtime\)/);
    expect(details).toContain(`Identifier=${record.bundleId}`);
    expect(details).toContain(`CDHash=${record.cdhash}`);
    expect(shown(["-d", "--entitlements", "-", "--xml", app])).toContain(
      "com.apple.security.cs.disable-library-validation",
    );
    execFileSync("/usr/bin/codesign", ["--verify", "--strict", app]);

    const requirement = codeRequirementOf(record);
    expect(await signer.verify(app, requirement)).toBe(true);
    expect(await signer.verify(app, codeRequirementOf({ ...record, cdhash: "0".repeat(40) }))).toBe(
      false,
    );
    expect(
      await signer.verify(app, codeRequirementOf({ ...record, bundleId: `${record.bundleId}x` })),
    ).toBe(false);
    expect(await signer.codeHash(app)).toBe(record.cdhash);

    // an Info.plist changed after signing (another host named) no longer verifies
    const plist = join(app, "Contents", "Info.plist");
    writeFileSync(plist, readFileSync(plist, "utf8").replace(facts.bundlePath, "/tmp/Another.app"));
    expect(await signer.verify(app, requirement)).toBe(false);
  });

  it("says signing failed, and leaves nothing, when codesign cannot be run", async () => {
    const root = mkdtempSync(join(tmpdir(), "vf-installed-sign-"));
    roots.push(root);
    const facts = await readHostFacts({
      execPath: join(ELECTRON_APP, "Contents", "MacOS", "Electron"),
      development: true,
    });
    if (facts === null) throw new Error("no host facts");
    const folder = join(root, "Applications", APP_INSTALL.FOLDER);
    const writer = new AppWriter({
      folder,
      recordFile: join(root, "apps", APP_INSTALL.RECORD_FILE),
      host: facts,
      signer: codesignSigner({ codesign: join(root, "no-codesign"), tmp: root }),
      trash: async () => undefined,
      about: "a",
    });
    expect(await writer.install(refOf("Trip Planner"))).toEqual({
      ok: false,
      refusal: "signing-failed",
      state: { state: "available" },
    });
    expect(execFileSync("/bin/ls", ["-A", folder], { encoding: "utf8" })).toBe("");
  });
});
