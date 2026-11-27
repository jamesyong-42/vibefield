/**
 * PG-4t — A PUPPETEER-VIEWS MODULE BY ITS PATH (VF-PM 2026-11-04 01:23Z: one shared helper, so no view lane writes
 * its own). The package's exports map names only `.`, `./physics`, `./deck`, `./launcher` and `./lab`, and no
 * `./package.json`, so a view's own modules (`views/spend/…`) are reachable by their path under the INSTALLED
 * package's dist alone: the rule `puppeteerVersions()` (`phone-goldens.ts`) already reads the version by. Under
 * `pnpm siblings use puppeteer` the same path is the overlay's link.
 *
 * The caller names the module's type: a structural type, or a relative `typeof import(…)` of the dist's `.d.ts` (a
 * relative specifier bypasses the exports map, so tsc still checks what a lane calls).
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

const PACKAGE = join(
  import.meta.dirname,
  "..",
  "..",
  "node_modules",
  "@vibefield",
  "puppeteer-views",
);

/**
 * The module at `dist/<path>` of the installed `@vibefield/puppeteer-views`:
 * `importPuppeteerViews<{ MONITOR_VIEWS: … }>("monitor/registry.js")`. It never leaves dist (no absolute path, no
 * `..`), loads only `.js`, and a path the installed package lacks rejects with the path and the version.
 */
export async function importPuppeteerViews<M>(path: string): Promise<M> {
  // By its REAL path: the root's own modules are loaded by theirs (pnpm's store, Vite's preserveSymlinks off, Node's
  // ESM resolver), so the link's path would load a second copy of the module, a registry of its own (L1, measured).
  return (await import(/* @vite-ignore */ pathToFileURL(puppeteerViewsFile(path)).href)) as M;
}

/**
 * The real path of the file `importPuppeteerViews(path)` loads from the package at `pkg`: the module the package's
 * ROOT entry loads, so a module by path is the root's own instance. The installed package's root is its `dist` (the
 * published exports), and so is the module. A linked checkout (`pnpm siblings use puppeteer`) exports its `src`: the
 * module is then `src/<path>` as `.ts` or `.tsx`, the file the package's build compiles to `dist/<path>` (its
 * tsconfig: rootDir `src`, outDir `dist`). The checkout's own `dist` there would be a second instance beside the
 * root's (HR, 2026-11-27: L1 red under the overlay).
 */
export function puppeteerViewsFile(path: string, pkg: string = PACKAGE): string {
  if (isAbsolute(path) || path.split(/[\\/]/).includes("..")) {
    throw new Error(`importPuppeteerViews: "${path}" — the loader never leaves dist`);
  }
  if (!path.endsWith(".js")) {
    throw new Error(`importPuppeteerViews: "${path}" — the loader loads only .js`);
  }
  const lacks = (linked: string) =>
    new Error(
      `importPuppeteerViews: puppeteer-views ${installedVersion(pkg)} has no dist/${path}${linked} — a puppeteer ` +
        "EL8 moved or removed it; name the module the installed package has",
    );
  if (!rootLoadsSource(pkg)) {
    const file = join(pkg, "dist", path);
    if (!existsSync(file)) throw lacks("");
    return realpathSync(file);
  }
  const stem = join(pkg, "src", path.slice(0, -".js".length));
  const file = [`${stem}.ts`, `${stem}.tsx`].find((candidate) => existsSync(candidate));
  if (file === undefined) throw lacks(" (the linked checkout's src has no module for it)");
  return realpathSync(file);
}

type Manifest = {
  version?: string;
  exports?: Record<string, string | { import?: string; default?: string }>;
};

function manifestOf(pkg: string): Manifest | null {
  try {
    return JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")) as Manifest;
  } catch {
    return null;
  }
}

/** Whether the package's root entry is its `src` (a linked checkout), as its exports map says. */
function rootLoadsSource(pkg: string): boolean {
  const root = manifestOf(pkg)?.exports?.["."];
  const entry = typeof root === "string" ? root : (root?.import ?? root?.default);
  return typeof entry === "string" && entry.startsWith("./src/");
}

/** The installed version, for a red's message (the exports map has no `./package.json`). */
function installedVersion(pkg: string): string {
  return manifestOf(pkg)?.version ?? "(unreadable version)";
}
