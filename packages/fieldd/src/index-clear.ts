import { readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";

// HD-1 — WHAT AN OLDER `index.clear` LEFT ON THE DISK. Before the stores, a clear put the daemon down and renamed
// every entry of rosettad's in the index directory (`LAYOUT.INDEX_DIR`, per user root) into one fresh folder,
// `.cleared-<ms>`, then removed that folder, which for a long history may take a while; a fieldd that died before the
// end left the folder behind.
//
// *HR-V2 (vfs-3b, 2026-11-28; S16 item 3):* the mover is retired with the first record of stores. On such a record
// it would sweep `<db>.stores`, the Sparks store in it, with the rest: what is cleared now is a bulk's store, deleted by
// rosetta through its own door after the record names it in `delete`. What stays here is the sweep of a folder an
// older build's clear left (`removeCleared`), run once at every boot.

/** The folder an older clear moved rosettad's files into: `.cleared-<ms>` inside the index directory. */
const CLEARED_PREFIX = ".cleared-";

export interface IndexFiles {
  /** the index directory, absolute (`LAYOUT.INDEX_DIR` under the user root) */
  readonly dir: string;
}

function entries(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/** Remove every folder an older build's clear left in the index directory. Nothing else is touched. */
export async function removeCleared(files: IndexFiles): Promise<void> {
  for (const name of entries(files.dir)) {
    if (!name.startsWith(CLEARED_PREFIX)) continue;
    await rm(join(files.dir, name), { recursive: true, force: true });
  }
}
