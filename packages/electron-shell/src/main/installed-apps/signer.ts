import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cdhashOf, SHIM_ENTITLEMENTS } from "./bundle";

// IN-3 (2026-12-03) — the app writer's signing, through the system's own `/usr/bin/codesign` and nothing else: an ad
// hoc signature (`--sign -`), never a keychain identity and never the `security` tool. The options are Claude's and
// Chrome's installed apps' (check C1: `flags=0x10a02(adhoc,kill,restrict,runtime)` and one entitlement,
// `disable-library-validation`), which check C3 ran against VibeField's Electron.

export type SignResult = { ok: true; cdhash: string } | { ok: false; why: string };

export interface CodeSigner {
  /** Sign a bundle ad hoc, replacing any signature, and answer the code hash macOS reports for it. */
  sign(bundlePath: string): Promise<SignResult>;
  /** The code hash of a bundle on disk, or null when it carries none this reader can read. */
  codeHash(bundlePath: string): Promise<string | null>;
  /** Whether the bundle on disk is intact (its seal: Info.plist, resources, code) and satisfies `requirement`. */
  verify(bundlePath: string, requirement: string): Promise<boolean>;
}

export interface CodesignSignerOptions {
  /** the tool, `/usr/bin/codesign` (a test may name a stand-in) */
  codesign?: string;
  /** where the entitlements file is written for one signing, the OS temp by default */
  tmp?: string;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;

function run(
  tool: string,
  args: readonly string[],
  timeoutMs: number,
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      tool,
      [...args],
      { timeout: timeoutMs, maxBuffer: 1024 * 1024, encoding: "utf8" },
      (error, stdout, stderr) => {
        // a non-zero exit names its number; a tool that could not start, or ran past its time, is -1
        const code = error === null ? 0 : typeof error.code === "number" ? error.code : -1;
        resolve({ code, stdout: String(stdout), stderr: String(stderr) });
      },
    );
  });
}

export function codesignSigner(options: CodesignSignerOptions = {}): CodeSigner {
  const tool = options.codesign ?? "/usr/bin/codesign";
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const codeHash = async (bundlePath: string): Promise<string | null> => {
    const shown = await run(tool, ["-dvvv", bundlePath], timeoutMs);
    if (shown.code !== 0) return null;
    return cdhashOf(`${shown.stderr}\n${shown.stdout}`);
  };
  return {
    codeHash,
    async sign(bundlePath) {
      const folder = await mkdtemp(join(options.tmp ?? tmpdir(), "vibefield-app-sign-"));
      try {
        const entitlements = join(folder, "app.entitlements");
        await writeFile(entitlements, SHIM_ENTITLEMENTS);
        const signed = await run(
          tool,
          [
            "--force",
            "--sign",
            "-",
            "--options",
            "kill,restrict,runtime",
            "--entitlements",
            entitlements,
            bundlePath,
          ],
          timeoutMs,
        );
        if (signed.code !== 0) {
          return { ok: false, why: `codesign exited ${signed.code}` };
        }
        const cdhash = await codeHash(bundlePath);
        return cdhash === null
          ? { ok: false, why: "codesign reported no code hash" }
          : { ok: true, cdhash };
      } finally {
        await rm(folder, { recursive: true, force: true }).catch(() => undefined);
      }
    },
    async verify(bundlePath, requirement) {
      const checked = await run(
        tool,
        ["--verify", "--strict", `-R=${requirement}`, bundlePath],
        timeoutMs,
      );
      return checked.code === 0;
    },
  };
}
