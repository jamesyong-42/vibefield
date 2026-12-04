#!/usr/bin/env node
// GP-6c (2026-12-03) — R7's other half (the slice's design, risk R7: the WGSL port drifting from the GLSL look). The at-work
// marks as the OVERLAY draws them — at-work-shader.ts's GLSL on WebGL2 in Electron's Chromium — from the very rows, block
// and atlas the host pass uploaded in the Dawn stills (test/at-work.dawn.test.ts writes each job beside its stills). The
// stills' suite then lays each over the bare still, as the window's compositor does, and sets it beside the pass's
// (old | new | difference × 16) with its numbers.
//
//   node apps/plugin-playground/scripts/at-work-overlay.mjs <the stills' folder> [--electron <binary>]
//
// Host-bound and out of CI. Electron runs hidden and offscreen (at-work-overlay-render.cjs), on a profile of its own under
// the temp folder, with a watchdog inside it (5 min) and one outside (8 min); it is never shown. Its binary is this tree's
// installed one, or the one named (`--electron`, `AT_WORK_ELECTRON`); none is ever fetched here.
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..", "..");
const RENDERER = join(HERE, "at-work-overlay-render.cjs");
const JOB = /^(light|dark)-overlay-(shipped|lit)\.json$/u;

const args = process.argv.slice(2);
const named = args.indexOf("--electron");
// the folder: the first word that is neither a flag nor the binary `--electron` names
const out = args.find((a, i) => !a.startsWith("--") && (named < 0 || i !== named + 1));
if (out === undefined) {
  console.error("usage: at-work-overlay.mjs <the stills' folder> [--electron <binary>]");
  process.exit(2);
}

/** This tree's Electron, as its package installed it (`path.txt` under `dist/`), or null: never fetched. */
function installedElectron() {
  const dir = join(REPO, "apps", "desktop", "node_modules", "electron");
  const pathFile = join(dir, "path.txt");
  if (!existsSync(pathFile)) return null;
  const binary = join(dir, "dist", readFileSync(pathFile, "utf8").trim());
  return existsSync(binary) ? binary : null;
}

const binary =
  (named >= 0 ? args[named + 1] : undefined) ?? process.env.AT_WORK_ELECTRON ?? installedElectron();
if (binary === null || binary === undefined || !existsSync(binary)) {
  console.error(
    "at-work overlay: no Electron binary is installed in this tree; name one with --electron (none is fetched here)",
  );
  process.exit(2);
}

const folder = resolve(out);
const jobs = readdirSync(folder)
  .filter((name) => JOB.test(name))
  .map((name) => ({
    name: name.replace(/\.json$/u, ""),
    job: join(folder, name),
    out: join(folder, name.replace(/\.json$/u, ".rgba")),
  }));
if (jobs.length === 0) {
  console.error(`at-work overlay: no job in ${folder}: draw the stills first (pnpm still)`);
  process.exit(2);
}

const work = mkdtempSync(join(tmpdir(), "at-work-overlay-"));
const profile = join(work, "profile");
writeFileSync(join(work, "jobs.json"), JSON.stringify(jobs));
// Electron as itself: run as Node, it would have no window to draw in
const env = { ...process.env, AT_WORK_OVERLAY_WORK: work, AT_WORK_OVERLAY_PROFILE: profile };
delete env.ELECTRON_RUN_AS_NODE;
const run = spawnSync(binary, [RENDERER, `--user-data-dir=${profile}`], {
  env,
  stdio: "inherit",
  timeout: 8 * 60_000,
  killSignal: "SIGKILL",
});
if (run.status !== 0) {
  console.error(
    `at-work overlay: the renderer ended ${run.status ?? run.signal}${run.error ? ` (${run.error.message})` : ""}; its work is kept at ${work}`,
  );
  process.exit(1);
}
copyFileSync(join(work, "drawn.json"), join(folder, "overlay-drawn.json"));
console.log(`at-work overlay: ${jobs.length} drawn into ${folder} (its work kept at ${work})`);
