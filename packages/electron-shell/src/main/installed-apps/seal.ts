import { createHmac } from "node:crypto";
import { CustodySecret, type InstalledAppRecord } from "@vibefield/contracts";
import { macMatches } from "@vibefield/trust";
import { targetOf } from "./bundle";

// IN-4 (ruling 2, 2026-12-04; EL7: a same-uid agent is the adversary) — the installed apps' record is sealed. The four
// checks at connect each compare a bundle with what the record says, and the record is a file the same user can write:
// without a seal, a program of that user adds an entry naming its own ad hoc bundle and any app's id and passes all
// four at the next start, then owns the window of that app (it sees it and presses in it, Share among them).
//
//  - R1: at custody's `sealed` level (a packaged, team-signed shell on macOS) every entry carries an HMAC-SHA256 under
//    a secret only main derives from custody's root (`CUSTODY.LABELS.installedApps`, the user root's real path as the
//    context: provider.ts), over the entry's key, real path, bundle id, cdhash, host file and loader digests and its
//    target (the kind and the id). The writer seals every entry it writes, again at every write of it.
//  - R2: an entry whose seal is absent or does not hold is NOT an entry: it is never loaded, so the window's ⋯ sees it
//    as not installed, nothing opens, syncs or repairs it, and an app that connects as it is refused `unknown`. The
//    compare is constant time (trust's `macMatches`).
//  - R4: at `files` (every dev run, smoke, unsigned or ad hoc package) there is nothing to seal with, and nothing a seal
//    would protect: a same-user process can already read what the daemon pair is handed there. The writer says so in
//    one log line at its start.
//  - R5: a record written before the seals has no seal on any entry, so at `sealed` none of its entries is an entry.
//    No shipped build ever wrote one; its apps are VibeField's own signed loaders and are left where they are, and the
//    next Install of the same thing writes it again, sealed (writer.ts, a leftover of the same thing). Not migrated.
//  - R6: a replayed entry is accepted. An entry VibeField once sealed (a removed app's, with its bundle brought back from
//    the Trash) still holds its seal; its bundle is VibeField's own loader signed under the hardened runtime, so nothing
//    of the adversary's runs in it, and it opens the app it always opened.

/** Where the seal's key comes from: nowhere at `files`; at `sealed`, custody's derivation, null while custody's root is
 * not available (a locked keystore before its first reading): then no entry is trusted and nothing is installed. */
export type InstalledAppSeal =
  | { readonly level: "files" }
  | { readonly level: "sealed"; secret(): string | null };

export const UNSEALED: InstalledAppSeal = { level: "files" };

/** What a seal covers: one JSON array, so no field's text can read as another's. */
const SEAL_CONTEXT = "vf-installed-app/v1";

export type SealedFields = Pick<
  InstalledAppRecord,
  "key" | "path" | "bundleId" | "cdhash" | "hostFileDigest" | "loaderDigest" | "target"
>;

/** The entry's seal: hex(HMAC-SHA256(secret, JSON of the covered fields)). Throws on a secret that is not a custody
 * secret's 64 hex characters, rather than key a MAC with what is left of it; the refusal never says the secret. */
export function sealOf(secret: string, entry: SealedFields): string {
  if (!CustodySecret.safeParse(secret).success) {
    throw new TypeError("an installed app's seal is keyed by a custody secret");
  }
  const target = targetOf(entry.target);
  const message = JSON.stringify([
    SEAL_CONTEXT,
    entry.key,
    entry.path,
    entry.bundleId,
    entry.cdhash,
    entry.hostFileDigest,
    entry.loaderDigest,
    target.kind,
    target.kind === "app" ? target.artifactId : target.appId,
  ]);
  return createHmac("sha256", Buffer.from(secret, "hex")).update(message, "utf8").digest("hex");
}

/** Whether an entry's seal holds under `secret`, compared in constant time. Never throws: an absent or malformed seal
 * holds nothing. */
export function sealHolds(secret: string, entry: SealedFields & { seal?: unknown }): boolean {
  try {
    return macMatches(entry.seal, sealOf(secret, entry));
  } catch {
    return false;
  }
}
