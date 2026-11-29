import { randomBytes, randomInt } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  unlinkSync,
} from "node:fs";
import { type FileHandle, mkdir, open, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  BROWSER_DESK_PROFILE_REF,
  BROWSER_PROFILE_ID_MINTED_CHARS,
  BROWSER_PROFILE_ID_PATTERN,
  BROWSER_PROFILES_FILE_MAX_BYTES,
  BROWSER_PROFILES_NAMED_MAX,
  BROWSER_PROFILES_REMOVED_MAX,
  type BrowserDataClearRequest,
  type BrowserDataClearResult,
  type BrowserProfileCreateParams,
  type BrowserProfileDeleteParams,
  type BrowserProfileRecolorParams,
  BrowserProfileRecord,
  type BrowserProfileRenameParams,
  type BrowserProfileResult,
  BrowserProfiles,
  type BrowserProfilesDoneResult,
  type BrowserProfilesLastUsedParams,
  type BrowserProfilesListResult,
  type BrowserProfilesRefusal,
  type BrowserProfilesRefused,
  emptyBrowserProfiles,
  LAYOUT,
} from "@vibefield/contracts";
import { durableRename, type Logger } from "@vibefield/logging";

/** BP mend 4 (2026-11-29; Q3): the list's temporaries are written in the PROFILES ROOT (`browser/profiles`,
 * LAYOUT.BROWSER_PROFILES_DIR), beside the profiles' folders, so every file main deletes is under that one root. */
const PROFILES_ROOT_NAME = LAYOUT.BROWSER_PROFILES_DIR[
  LAYOUT.BROWSER_PROFILES_DIR.length - 1
] as string;

/** The profiles root beside a list's file: `<user root>/browser/profiles` for `<user root>/browser/profiles.json`. */
export const profilesRootOf = (file: string): string => join(dirname(file), PROFILES_ROOT_NAME);

/** BP mend 4 (Q10): a leftover temporary younger than this is never taken (another main may be writing it). */
export const LEFTOVER_MIN_AGE_MS = 10_000;

/** BP mend 4 (Q5): the removed ids the list keeps even once their folders are swept, the newest, so a profile deleted
 * here still reads deleted after a restart (its badge, its notice, its photograph wiped). Only past these are swept ids
 * forgotten, the oldest first: deletions still never run out. */
export const BROWSER_PROFILES_REMOVED_KEPT = BROWSER_PROFILES_REMOVED_MAX / 2;

// BP-S3 (2026-11-27) — THE PERSON'S BROWSER PROFILES ON THIS MAC, kept by main (BP-D11: each Mac keeps its own list).
// One file per user, `<user root>/browser/profiles.json` (LAYOUT.BROWSER_PROFILES_FILE), beside the profiles' folders
// (`browser/profiles/<digest>`, browser-security.ts) and never among them. Main is its only writer:
//  - a change is written WHOLE, to a temporary beside the file and then renamed over it, so a reader (the mint below,
//    or a crash's next start) finds the old list or the new one, never a part of either; changes go one at a time;
//  - a file that is there and can't be read as a list is a NAMED failed state (`unreadable`: `corrupt` or `unreadable`),
//    never read as an empty list. Every door answers it, the mint refuses every named profile while it stands, and no
//    change is written over it, so whatever it holds stays for a person to recover until they move it aside by hand;
//  - a label is the person's own words: no log line here carries one. A log names a profile by its id;
//  - BP mend (2026-11-27): nor does a log line carry the list's path. A path under the user's root names the account
//    (its folder is the user's id), so the unreadable line names the list by its role and its failure by a code.
// A removal takes the id off the list and keeps it removed for good, and touches no folder.
// BP-S7 (2026-11-27): a removal is now the first step of the DELETE door alone (`deleteBrowserProfile`, below), which
// clears the profile at once and ends its pages in the same request; its folder is deleted at the next start
// (browser-profiles-sweep.ts). No window asks a removal by itself any more.
// BP mend 3 (2026-11-28):
//  - THE READ IS TOLERANT AND BOUNDED. A file past BROWSER_PROFILES_FILE_MAX_BYTES is `oversize` and never read. In a
//    list main can read, a record this build can't is SET ASIDE ALONE: a light it does not know is read (drawn as none),
//    and a record that fails outright, an id listed twice, one listed and removed, or one past the most a list holds is
//    listed nowhere and minted never, said by its id (or its place, never a label), and written back as it was with every
//    change, so the build that wrote it finds it again. Only a file that is no list at all (not JSON, no object, no
//    arrays where the list keeps them) is `corrupt`;
//  - CLEAR ALL IS NEVER TAKEN AWAY: while the list can't be read, or a record was set aside, it clears the desk's and
//    every open page's profile and says the rest was not reached (`unreached`);
//  - MAIN HOLDS THE NAME RULE: a create's and a rename's name is unique among the listed profiles and is never Default's
//    (case aside, as the person reads them), refused `taken`; at most BROWSER_PROFILE_NAME_MAX (the params' schema);
//  - A REMOVED ID IS FORGOTTEN once its folder is swept (`forget`, at the start's sweep): ids are never minted again
//    (36^24, and the mint draws again on any id the file holds), and the mint mints only listed ids, so a forgotten id
//    opens nothing. Deletions never run out;
//  - THE LIST'S OWN TEMPORARIES a crash left beside it are swept at the start (`sweepLeftovers`): files of the
//    temporary's own name alone, never a link, never this process's, in the list's own folder under the user's root.
// BP mend 4 (2026-11-29):
//  - THE TEMPORARY IS WRITTEN IN THE PROFILES ROOT (`browser/profiles`), made when absent, and renamed onto
//    `browser/profiles.json` (one volume: the rename stays atomic). The start's cleanup looks there alone, and takes a
//    plain file of the temporary's exact name alone: never a link (lstat, never followed), never a folder (the sweep's
//    shape), never one a live process may be writing (its pid alive, or the file younger than LEFTOVER_MIN_AGE_MS);
//  - THE READ IS BOUNDED IN TIME: opened without blocking and held to a plain file, so a FIFO (or any other kind of
//    file) planted as `profiles.json` never blocks main: it is `unreadable` by its kind;
//  - A REMOVED ID STAYS REMOVED while it is among the newest BROWSER_PROFILES_REMOVED_KEPT; and an id a set-aside record
//    carries is never forgotten (a record listed and removed, or a second copy of a removed id, never comes back).

/** What main's mint reads of a persistent ref (authority.ts): a profile listed now, one removed, one never listed, or a
 * list that can't be read. Only `listed` mints. */
export type BrowserProfileMintable = "listed" | "removed" | "unlisted" | "unreadable";

/** What Clear clears (`browser-data.ts`): the folders of these ids, and with `open`, every open page's persistent
 * profile beside them. */
export interface BrowserProfilesClearPlan {
  readonly refs: readonly string[];
  readonly open: boolean;
  /** BP mend 3: some profile this Mac keeps is not among `refs` (the list can't be read, or a record was set aside) */
  readonly unreached?: true;
}

export interface BrowserProfilesStoreOptions {
  /** `<user root>/browser/profiles.json` (LAYOUT.BROWSER_PROFILES_FILE), absolute */
  readonly file: string;
  readonly logger?: Pick<Logger, "info" | "warn">;
  /** the clock a new profile's `createdAt` is read on (unix ms); absent, `Date.now` */
  readonly now?: () => number;
  /** a new id; absent, `mintBrowserProfileId` (a CSPRNG's) */
  readonly mintId?: () => string;
  /** told the whole list after each change main wrote (main sends it to every window of the user) */
  readonly onChanged?: (list: BrowserProfiles) => void;
  /** writes the list's text whole; absent, `writeBrowserProfilesFile` (a sibling temporary, then a rename) */
  readonly write?: (file: string, text: string) => Promise<void>;
}

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
/** draws of an id before a create gives up: a collision in 36^24 is never met, so the bound is a guard, not a budget */
const MINT_DRAWS = 8;

/** A new profile's id: `p-` and BROWSER_PROFILE_ID_MINTED_CHARS of [a-z0-9], each drawn by `randomInt` (node's CSPRNG,
 * unbiased). It carries nothing of its label: a rename never moves a folder. */
export function mintBrowserProfileId(): string {
  let id = "p-";
  for (let i = 0; i < BROWSER_PROFILE_ID_MINTED_CHARS; i += 1) {
    id += ID_ALPHABET[randomInt(ID_ALPHABET.length)];
  }
  return id;
}

/** The list as its file holds it: no file is the empty list; a file whose read fails is `unreadable`, one past the bound
 * `oversize`, and one that is no list at all `corrupt`. Read whole, at each ask; a record this build can't read is set
 * aside (BP mend 3). */
export function readBrowserProfiles(file: string): BrowserProfilesListResult {
  return readBrowserProfilesFile(file).result;
}

/** BP mend 3 — what a read set aside: the records and removed entries kept in the file as they were and listed nowhere,
 * and how the log names each (an id, or its place in the file; never a label). */
interface SetAside {
  readonly profiles: readonly unknown[];
  readonly removed: readonly unknown[];
  readonly said: readonly string[];
  /** the ids of what was set aside that are an id's shape (kept off the mint's draws) */
  readonly ids: readonly string[];
}

const NONE_ASIDE: SetAside = { profiles: [], removed: [], said: [], ids: [] };

/** BP mend 3 — the file's text, read to the bound: none past it (`oversize`). */
function readBounded(file: string): { readonly text: string } | { readonly oversize: true } {
  // BP mend 4 (Q11): never blocks (a FIFO opens at once), and only a plain file is read
  const fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile())
      throw Object.assign(new Error("the list is no plain file"), {
        code: stat.isDirectory() ? "EISDIR" : "ENOTFILE",
      });
    if (stat.size > BROWSER_PROFILES_FILE_MAX_BYTES) return { oversize: true };
    const buffer = Buffer.alloc(BROWSER_PROFILES_FILE_MAX_BYTES + 1);
    let length = 0;
    for (;;) {
      const got = readSync(fd, buffer, length, buffer.length - length, null);
      if (got === 0) break;
      length += got;
      if (length > BROWSER_PROFILES_FILE_MAX_BYTES) return { oversize: true };
    }
    return { text: buffer.toString("utf8", 0, length) };
  } finally {
    closeSync(fd);
  }
}

const isRecordLike = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw);

/** How the log names one entry set aside: its id where it has one of an id's shape, else its place in the file. */
const nameOf = (raw: unknown, place: string): string => {
  const id = isRecordLike(raw) ? raw["id"] : raw;
  return typeof id === "string" && BROWSER_PROFILE_ID_PATTERN.test(id) ? id : place;
};

/** BP mend 3 — the list a raw file holds, read tolerantly: each record and each removed id alone; none of them makes the
 * list unreadable. Undefined: no list at all (no object, or no arrays where the list keeps its records and removals). */
function tolerantList(
  raw: unknown,
): { readonly list: BrowserProfiles; readonly aside: SetAside } | undefined {
  if (!isRecordLike(raw) || !Array.isArray(raw["profiles"]) || !Array.isArray(raw["removed"]))
    return undefined;
  const asideProfiles: unknown[] = [];
  const asideRemoved: unknown[] = [];
  const said: string[] = [];
  const removed: string[] = [];
  const seenRemoved = new Set<string>();
  raw["removed"].forEach((entry, index) => {
    if (
      typeof entry === "string" &&
      BROWSER_PROFILE_ID_PATTERN.test(entry) &&
      !seenRemoved.has(entry)
    ) {
      seenRemoved.add(entry);
      removed.push(entry);
      return;
    }
    asideRemoved.push(entry);
    said.push(nameOf(entry, `removed[${index}]`));
  });
  const profiles: BrowserProfileRecord[] = [];
  const listed = new Set<string>();
  raw["profiles"].forEach((entry, index) => {
    const record = BrowserProfileRecord.safeParse(entry);
    const ok =
      record.success &&
      !listed.has(record.data.id) &&
      !seenRemoved.has(record.data.id) &&
      profiles.length < BROWSER_PROFILES_NAMED_MAX;
    if (ok) {
      listed.add(record.data.id);
      profiles.push(record.data);
      return;
    }
    asideProfiles.push(entry);
    said.push(nameOf(entry, `profiles[${index}]`));
  });
  // more removed than the list keeps: the newest stand, the rest are set aside as they were
  while (removed.length > BROWSER_PROFILES_REMOVED_MAX) {
    const entry = removed.shift() as string;
    asideRemoved.push(entry);
    said.push(entry);
  }
  const used = raw["lastUsed"];
  const lastUsed =
    typeof used === "string" && (used === BROWSER_DESK_PROFILE_REF || listed.has(used))
      ? used
      : BROWSER_DESK_PROFILE_REF;
  const { profiles: _p, removed: _r, lastUsed: _l, ...rest } = raw;
  const parsed = BrowserProfiles.safeParse({ ...rest, profiles, removed, lastUsed });
  if (!parsed.success) return undefined;
  const ids = said.filter((one) => BROWSER_PROFILE_ID_PATTERN.test(one));
  return {
    list: parsed.data,
    aside:
      said.length === 0
        ? NONE_ASIDE
        : { profiles: asideProfiles, removed: asideRemoved, said, ids },
  };
}

/** BP mend (2026-11-27): the read, with what the log says of a failure: its code, never the file's path. A read that
 * fails is said by its errno (`EACCES`, `EISDIR`, …), a file that is no list by its parse failure's name (`SyntaxError`:
 * not JSON; `ZodError`: not the list's shape). BP mend 3 (2026-11-28): bounded, and tolerant of one record. */
function readBrowserProfilesFile(file: string): {
  readonly result: BrowserProfilesListResult;
  readonly code?: string;
  readonly aside: SetAside;
} {
  let read: { readonly text: string } | { readonly oversize: true };
  try {
    read = readBounded(file);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code === "ENOENT")
      return { result: { status: "listed", list: emptyBrowserProfiles() }, aside: NONE_ASIDE };
    return {
      result: { status: "unreadable", problem: "unreadable" },
      ...(typeof code === "string" ? { code } : {}),
      aside: NONE_ASIDE,
    };
  }
  if ("oversize" in read)
    return { result: { status: "unreadable", problem: "oversize" }, aside: NONE_ASIDE };
  let raw: unknown;
  try {
    raw = JSON.parse(read.text);
  } catch (error) {
    return {
      result: { status: "unreadable", problem: "corrupt" },
      ...(error instanceof Error ? { code: error.name } : {}),
      aside: NONE_ASIDE,
    };
  }
  const tolerant = tolerantList(raw);
  return tolerant === undefined
    ? { result: { status: "unreadable", problem: "corrupt" }, code: "ZodError", aside: NONE_ASIDE }
    : { result: { status: "listed", list: tolerant.list }, aside: tolerant.aside };
}

/** BP mend 3 — the name rule, as the person reads names: case aside, trimmed. */
const sameName = (a: string, b: string): boolean =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
/** Default's name: never another profile's (DESIGN.md §8, BP-D10 A). */
const DEFAULT_NAME = "Default";

/** Writes the list's text whole: a 0600 temporary in the profiles root beside the file (a 0700 folder made if absent:
 * BP mend 4), synced, then renamed over the file, and both folders synced where the file system allows. A failure
 * leaves the file as it was, and the temporary is taken away. */
export async function writeBrowserProfilesFile(file: string, text: string): Promise<void> {
  const folder = dirname(file);
  const root = profilesRootOf(file);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const temporary = join(
    root,
    `${basename(file)}.tmp-${process.pid}-${randomBytes(6).toString("hex")}`,
  );
  let handle: FileHandle | undefined;
  try {
    handle = await open(temporary, "wx", 0o600);
    await handle.writeFile(text, "utf8");
    await handle.sync();
    await handle.close();
    handle = undefined;
    await durableRename(temporary, file);
  } catch (error) {
    await handle?.close().catch(() => undefined);
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
  for (const synced of [folder, root]) {
    try {
      const record = await open(synced, "r");
      try {
        await record.sync();
      } finally {
        await record.close();
      }
    } catch {
      // some file systems refuse a folder's sync: the rename has landed
    }
  }
}

type Change = "create" | "rename" | "recolor" | "remove" | "last-used" | "forget";
/** a change's answer when it is done: a profile as it stands, or the bare done */
type ProfileDone = Extract<BrowserProfileResult, { status: "done" }>;
type Done = Extract<BrowserProfilesDoneResult, { status: "done" }>;

/** A change applied to the list as read: the list to write (null: nothing changed, nothing is written), the answer, and
 * what the log says of it (ids only); or a refusal by name. */
type Applied<T> =
  | {
      readonly next: BrowserProfiles | null;
      readonly answer: T;
      readonly said?: { readonly event: string; readonly attrs: Readonly<Record<string, unknown>> };
    }
  | BrowserProfilesRefused;

const refused = (reason: BrowserProfilesRefusal): BrowserProfilesRefused => ({
  status: "refused",
  reason,
});

/** BP mend 4 (Q10): whether a process of `pid` stands (signal 0 asks; EPERM: it stands, another user's). */
function processAlive(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException | undefined)?.code === "EPERM";
  }
}

export class BrowserProfilesStore {
  readonly #file: string;
  readonly #logger: Pick<Logger, "info" | "warn"> | undefined;
  readonly #now: () => number;
  readonly #mintId: () => string;
  readonly #onChanged: ((list: BrowserProfiles) => void) | undefined;
  readonly #write: (file: string, text: string) => Promise<void>;
  /** the changes, one at a time: each waits for the one before it to be written or refused */
  #queue: Promise<unknown> = Promise.resolve();
  /** the file's failed state was said, and has not been read as a list since */
  #saidUnreadable = false;
  /** BP mend 3: what the last read set aside, as it was said (said again only when it moves) */
  #saidAside = "";
  /** BP mend 3: what the last read set aside, written back with each change */
  #aside: SetAside = NONE_ASIDE;

  constructor(options: BrowserProfilesStoreOptions) {
    this.#file = options.file;
    this.#logger = options.logger;
    this.#now = options.now ?? Date.now;
    this.#mintId = options.mintId ?? mintBrowserProfileId;
    this.#onChanged = options.onChanged;
    this.#write = options.write ?? writeBrowserProfilesFile;
  }

  /** The list as its file holds it now. A failed state is said once each time the file goes bad: the list by its role
   * and the failure by its code, never the file's path (BP mend, 2026-11-27; the start's sweep reads the list too). */
  read(): BrowserProfilesListResult {
    const { result: read, code, aside } = readBrowserProfilesFile(this.#file);
    this.#aside = aside;
    const asideNow = aside.said.join(" ");
    if (asideNow !== this.#saidAside) {
      this.#saidAside = asideNow;
      if (asideNow !== "")
        this.#logger?.warn(
          "desktop.live_surfaces.browser_profiles_set_aside",
          "a browser profile this VibeField can't read was set aside: it is kept in the list's file as it was, and opens nowhere",
          { entries: aside.said, count: aside.said.length },
        );
    }
    if (read.status === "listed") {
      this.#saidUnreadable = false;
    } else if (!this.#saidUnreadable) {
      this.#saidUnreadable = true;
      this.#logger?.warn(
        "desktop.live_surfaces.browser_profiles_unreadable",
        "the browser profiles' list can't be read: VibeField opens no named browser profile and writes nothing over the file until it is moved aside by hand",
        { problem: read.problem, ...(code === undefined ? {} : { code }) },
      );
    }
    return read;
  }

  /** The door's list: the list, or its file's named failed state. */
  async list(): Promise<BrowserProfilesListResult> {
    return this.read();
  }

  /** What the mint reads of a ref, from the file as it stands at the ask (a removal is refused at the next mint). */
  mintable(ref: string): BrowserProfileMintable {
    const read = this.read();
    if (read.status === "unreadable") return "unreadable";
    if (read.list.removed.includes(ref)) return "removed";
    return read.list.profiles.some((profile) => profile.id === ref) ? "listed" : "unlisted";
  }

  /** What Clear clears. One profile: the desk's (found without the list, so it clears while the list can't be read) or
   * a listed one, alone. All: the desk's and every listed one, with every open page's persistent profile beside them.
   * Every open `p-` page's profile is a listed one (the mint refuses any other), so all stays within its bound. */
  toClear(request: BrowserDataClearRequest): BrowserProfilesClearPlan | BrowserProfilesRefused {
    if ("profile" in request && request.profile === BROWSER_DESK_PROFILE_REF) {
      return { refs: [BROWSER_DESK_PROFILE_REF], open: false };
    }
    const read = this.read();
    // BP mend 3: Clear all is never taken away — the desk's and every open page's, and the rest said unreached
    if (read.status === "unreadable")
      return "all" in request
        ? { refs: [BROWSER_DESK_PROFILE_REF], open: true, unreached: true }
        : refused("unreadable");
    const listed = read.list.profiles.map((profile) => profile.id);
    if ("all" in request)
      return {
        refs: [BROWSER_DESK_PROFILE_REF, ...listed],
        open: true,
        ...(this.#aside.profiles.length > 0 ? { unreached: true } : {}),
      };
    return listed.includes(request.profile)
      ? { refs: [request.profile], open: false }
      : refused("not-listed");
  }

  /** A new profile: refused `full` past the most a person has (Default and BROWSER_PROFILES_NAMED_MAX named). */
  create(params: BrowserProfileCreateParams): Promise<BrowserProfileResult> {
    return this.#change<ProfileDone>("create", (list) => {
      if (list.profiles.length >= BROWSER_PROFILES_NAMED_MAX) return refused("full");
      if (this.#nameTaken(list, params.label, null)) return refused("taken");
      const taken = new Set([
        ...list.profiles.map((profile) => profile.id),
        ...list.removed,
        ...this.#aside.ids,
      ]);
      let id = this.#mintId();
      for (let draws = 1; taken.has(id) || !BROWSER_PROFILE_ID_PATTERN.test(id); draws += 1) {
        if (draws >= MINT_DRAWS) throw new Error("no fresh browser profile id was drawn");
        id = this.#mintId();
      }
      const profile = BrowserProfileRecord.parse({
        id,
        label: params.label,
        color: params.color,
        createdAt: new Date(this.#now()).toISOString(),
      });
      return {
        next: { ...list, profiles: [...list.profiles, profile] },
        answer: { status: "done", profile },
        said: {
          event: "desktop.live_surfaces.browser_profile_created",
          attrs: { id, profiles: list.profiles.length + 1 },
        },
      };
    });
  }

  rename(params: BrowserProfileRenameParams): Promise<BrowserProfileResult> {
    return this.#edit("rename", params.id, { label: params.label });
  }

  /** BP mend 3 — the name rule: `label` is Default's, or another listed profile's than `except`. */
  #nameTaken(list: BrowserProfiles, label: string, except: string | null): boolean {
    if (sameName(label, DEFAULT_NAME)) return true;
    return list.profiles.some((profile) => profile.id !== except && sameName(profile.label, label));
  }

  /** BP mend 3 — removed ids whose folders the start's sweep found gone (browser-profiles-sweep.ts `forgettable`) leave
   * `removed`: deletions never run out. An id the list does not hold as removed is left alone; none left, nothing is
   * written. */
  forget(ids: readonly string[]): Promise<BrowserProfilesDoneResult> {
    return this.#change<Done>("forget", (list) => {
      // BP mend 4 (Q5, Q6): the newest removals stay (a deleted profile reads deleted after a restart), and an id a
      // set-aside record carries is never forgotten; past the kept, the oldest swept ids go first
      const over = list.removed.length - BROWSER_PROFILES_REMOVED_KEPT;
      const asked = new Set(ids);
      const aside = new Set(this.#aside.ids);
      const gone = new Set(
        list.removed.filter((one) => asked.has(one) && !aside.has(one)).slice(0, Math.max(0, over)),
      );
      if (gone.size === 0) return { next: null, answer: { status: "done" } };
      return {
        next: { ...list, removed: list.removed.filter((one) => !gone.has(one)) },
        answer: { status: "done" },
        said: {
          event: "desktop.live_surfaces.browser_profiles_forgotten",
          attrs: { forgotten: gone.size, removed: list.removed.length - gone.size },
        },
      };
    });
  }

  /** BP mend 3 — the list's own temporaries a crash left (`profiles.json.tmp-<pid>-<hex>`), removed at the start: a file
   * of that name alone, never a link, never this process's own. BP mend 4 (2026-11-29; Q3, Q10): in the profiles root
   * alone, which must be the user's own (`<userRoot>/browser/profiles`, real); never a folder; never one a live process
   * may be writing (its pid alive, or the file younger than LEFTOVER_MIN_AGE_MS). Answers how many were removed; the log
   * counts, never a path. */
  sweepLeftovers(userRoot: string, now: number = Date.now()): number {
    const folder = profilesRootOf(this.#file);
    const prefix = `${basename(this.#file)}.tmp-`;
    const own = new RegExp(`^${prefix.replace(/[.]/gu, "\\.")}([0-9]+)-[0-9a-f]{12}$`, "u");
    let names: string[];
    let real: string;
    try {
      real = realpathSync.native(folder);
      if (real !== join(realpathSync.native(userRoot), ...LAYOUT.BROWSER_PROFILES_DIR)) return 0;
      names = readdirSync(real);
    } catch {
      return 0;
    }
    let swept = 0;
    let failed = 0;
    for (const name of names) {
      const match = own.exec(name);
      const pid = match === null ? Number.NaN : Number(match[1]);
      if (match === null || pid === process.pid || processAlive(pid)) continue;
      const at = join(real, name);
      try {
        const stands = lstatSync(at);
        if (!stands.isFile() || stands.isSymbolicLink()) continue;
        if (now - stands.mtimeMs < LEFTOVER_MIN_AGE_MS) continue;
        unlinkSync(at);
        swept += 1;
      } catch {
        failed += 1;
      }
    }
    if (swept + failed > 0)
      this.#logger?.info(
        "desktop.live_surfaces.browser_profiles_leftovers_swept",
        "the browser profiles' list's leftover temporaries were removed at this start",
        { swept, failed },
      );
    return swept;
  }

  recolor(params: BrowserProfileRecolorParams): Promise<BrowserProfileResult> {
    return this.#edit("recolor", params.id, { color: params.color });
  }

  /** Takes a profile off the list and keeps its id removed for good; the desk's becomes the one used last if it was.
   * Its folder is left as it is. BP-S7 (2026-11-27): the delete door's first step (`deleteBrowserProfile`), which then
   * clears it at once and ends its pages; the sweep deletes its folder at the next start. */
  remove(params: BrowserProfileDeleteParams): Promise<BrowserProfilesDoneResult> {
    return this.#change<Done>("remove", (list) => {
      if (!list.profiles.some((profile) => profile.id === params.id)) return refused("not-listed");
      if (list.removed.length >= BROWSER_PROFILES_REMOVED_MAX) return refused("full");
      const removed = [...list.removed, params.id];
      return {
        next: {
          ...list,
          profiles: list.profiles.filter((profile) => profile.id !== params.id),
          removed,
          lastUsed: list.lastUsed === params.id ? BROWSER_DESK_PROFILE_REF : list.lastUsed,
        },
        answer: { status: "done" },
        said: {
          event: "desktop.live_surfaces.browser_profile_removed",
          attrs: { id: params.id, removed: removed.length },
        },
      };
    });
  }

  /** The profile a new pane starts in (BP-D18 A): the desk's or a listed one. The same one again writes nothing. */
  setLastUsed(params: BrowserProfilesLastUsedParams): Promise<BrowserProfilesDoneResult> {
    return this.#change<Done>("last-used", (list) => {
      const ref = params.ref;
      if (ref !== BROWSER_DESK_PROFILE_REF && !list.profiles.some((profile) => profile.id === ref))
        return refused("not-listed");
      if (list.lastUsed === ref) return { next: null, answer: { status: "done" } };
      return {
        next: { ...list, lastUsed: ref },
        answer: { status: "done" },
        said: { event: "desktop.live_surfaces.browser_profiles_last_used", attrs: { ref } },
      };
    });
  }

  /** A rename or a recolour of one listed profile; the others are left as they were. */
  #edit(
    change: "rename" | "recolor",
    id: string,
    patch: { readonly label?: string; readonly color?: string },
  ): Promise<BrowserProfileResult> {
    return this.#change<ProfileDone>(change, (list) => {
      const index = list.profiles.findIndex((profile) => profile.id === id);
      const current = list.profiles[index];
      if (current === undefined) return refused("not-listed");
      if (patch.label !== undefined && this.#nameTaken(list, patch.label, id))
        return refused("taken");
      const profile = BrowserProfileRecord.parse({ ...current, ...patch });
      if (profile.label === current.label && profile.color === current.color) {
        return { next: null, answer: { status: "done", profile } };
      }
      return {
        next: {
          ...list,
          profiles: list.profiles.map((other, at) => (at === index ? profile : other)),
        },
        answer: { status: "done", profile },
        said:
          change === "rename"
            ? { event: "desktop.live_surfaces.browser_profile_renamed", attrs: { id } }
            : {
                event: "desktop.live_surfaces.browser_profile_recolored",
                attrs: { id, color: profile.color },
              },
      };
    });
  }

  /** One change, after the one before it: read the file, apply, and write the list whole. Refused `unreadable` while the
   * file can't be read (nothing is written over it), `unwritable` when the write fails (the file is as it was). The
   * list is checked whole before it is written, so main never writes a list it would not read. */
  #change<T>(
    change: Change,
    apply: (list: BrowserProfiles) => Applied<T>,
  ): Promise<T | BrowserProfilesRefused> {
    const run = this.#queue.then(async (): Promise<T | BrowserProfilesRefused> => {
      const read = this.read();
      if (read.status === "unreadable") return this.#refuse(change, "unreadable");
      const applied = apply(read.list);
      if ("status" in applied) return this.#refuse(change, applied.reason);
      if (applied.next === null) return applied.answer;
      const next = BrowserProfiles.parse(applied.next);
      // BP mend 3: what was set aside goes back into the file as it was, after what this build keeps
      const aside = this.#aside;
      const written =
        aside.profiles.length === 0 && aside.removed.length === 0
          ? next
          : {
              ...next,
              profiles: [...next.profiles, ...aside.profiles],
              removed: [...next.removed, ...aside.removed],
            };
      try {
        await this.#write(this.#file, `${JSON.stringify(written, null, 2)}\n`);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | undefined)?.code;
        this.#logger?.warn(
          "desktop.live_surfaces.browser_profiles_unwritable",
          "the browser profiles' list could not be written: it is as it was",
          { change, ...(typeof code === "string" ? { code } : {}) },
        );
        return refused("unwritable");
      }
      if (applied.said !== undefined) {
        this.#logger?.info(
          applied.said.event,
          "the browser profiles' list changed",
          applied.said.attrs,
        );
      }
      try {
        this.#onChanged?.(next);
      } catch {
        this.#logger?.warn(
          "desktop.live_surfaces.browser_profiles_change_untold",
          "the browser profiles' list changed and a window could not be told",
          { change },
        );
      }
      return applied.answer;
    });
    this.#queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  #refuse(change: Change, reason: BrowserProfilesRefusal): BrowserProfilesRefused {
    this.#logger?.info(
      "desktop.live_surfaces.browser_profile_refused",
      "a change to the browser profiles' list was refused",
      { change, reason },
    );
    return refused(reason);
  }
}

/** BP-S7 (2026-11-27) — what the delete door asks of main beyond the list, for the attached user. */
export interface BrowserProfileDeleteSteps {
  /** Clears a REMOVED profile's data at once, as Clear of one clears it (this shell's own folder of it, no page reloaded:
   * its pages are ended next): `ProductionLiveSurfaceSupport.clearRemovedProfile`. Begun synchronously. */
  clear(id: string): Promise<BrowserDataClearResult>;
  /** Ends every page open in the profile, each told why on its closing summary (`profile-removed`), and answers how
   * many: `LiveSurfaceAuthority.endBrowserProfile`. */
  end(id: string): number;
}

/**
 * BP-S7 (2026-11-27) — MAIN'S DELETE DOOR (Delete…, BP-D19 A; DESIGN.md §8 "The Browser's rows": "Delete… takes the
 * profile off the list and clears it at once"). One request, in this order:
 *  1. the id off the list and kept removed for good (the store's `remove`): from here the mint refuses it, a reload's
 *     re-bind among them;
 *  2. every page open in it ended (`steps.end`), so no page of it acts, and no Clear all counts it, while the clear runs.
 *     So no page stays open in a profile the list no longer holds, and Clear all stays within its bound (BP-S3's carried
 *     case). BP mend 3 (2026-11-28): before the clear begins. *Corrected 2026-11-29 (BP mend 4)*: it said "so no page's
 *     last write (a cookie set as it unloads) lands in the data the clear empties". The end is begun here and the clear
 *     begins in the same turn, so such a write can land; the next start's folder delete takes it (the sweep);
 *  3. its data's clear begun (`steps.clear`), in the same turn.
 * Then the clear is awaited, and the answer is the list's: done, or the list's refusal by name before anything was
 * touched (`not-listed` for an id the list does not hold, the desk's among them; `unreadable`, `unwritable`, `full`).
 * A clear that fails after the removal is said and does not undo it: the profile is deleted, its pages are ended, and
 * its folder goes at the next start (the sweep). The log names the id and counts, never a label.
 */
export async function deleteBrowserProfile(
  store: Pick<BrowserProfilesStore, "remove">,
  steps: BrowserProfileDeleteSteps,
  params: BrowserProfileDeleteParams,
  logger?: Pick<Logger, "info" | "warn">,
): Promise<BrowserProfilesDoneResult> {
  const id = params.id;
  // the desk's is never deleted, and no other shape is a named profile's: refused before the list is asked
  if (id === BROWSER_DESK_PROFILE_REF || !BROWSER_PROFILE_ID_PATTERN.test(id)) {
    return refused("not-listed");
  }
  const removed = await store.remove({ id });
  if (removed.status !== "done") return removed;
  const uncleared = (error: unknown): number => {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    logger?.warn(
      "desktop.live_surfaces.browser_profile_delete_uncleared",
      "a deleted browser profile's data could not be cleared at once: its folder is removed at the next start",
      { id, ...(typeof code === "string" ? { code } : {}) },
    );
    return 0;
  };
  // BP mend 3 (2026-11-28): its pages are ended BEFORE its clear begins, so no page of it writes back into what is cleared
  let pages = 0;
  try {
    pages = steps.end(id);
  } catch {
    logger?.warn(
      "desktop.live_surfaces.browser_profile_delete_unended",
      "a deleted browser profile's open pages could not all be ended: a pane may still show one until it is closed",
      { id },
    );
  }
  let clearing: Promise<number>;
  try {
    clearing = steps.clear(id).then((counts) => counts.profiles, uncleared);
  } catch (error) {
    clearing = Promise.resolve(uncleared(error));
  }
  const cleared = await clearing;
  logger?.info(
    "desktop.live_surfaces.browser_profile_deleted",
    "a browser profile was deleted: off the list, its data cleared, its open pages ended",
    { id, cleared, pages },
  );
  return { status: "done" };
}

/** BP-S7 (2026-11-27) — the browser profiles' doors on one user's list, for the IPC door (`ipc.ts`
 * `BrowserProfilesDoors`): the list's own, and Delete… as the delete door above. */
export function browserProfilesDoors(
  store: BrowserProfilesStore,
  steps: BrowserProfileDeleteSteps,
  logger?: Pick<Logger, "info" | "warn">,
) {
  return {
    list: () => store.list(),
    create: (params: BrowserProfileCreateParams) => store.create(params),
    rename: (params: BrowserProfileRenameParams) => store.rename(params),
    recolor: (params: BrowserProfileRecolorParams) => store.recolor(params),
    delete: (params: BrowserProfileDeleteParams) =>
      deleteBrowserProfile(store, steps, params, logger),
    setLastUsed: (params: BrowserProfilesLastUsedParams) => store.setLastUsed(params),
  };
}
