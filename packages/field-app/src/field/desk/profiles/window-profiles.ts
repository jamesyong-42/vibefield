import { BrowserProfiles } from "@vibefield/contracts";
import { type FieldBrowserProfilesHost, peekHost } from "../../../host";

// BP-S4 (2026-11-28) — THIS MAC'S BROWSER PROFILES AS THE WINDOW HOLDS THEM: main keeps the list (BP-S3, BP-D11: each Mac
// its own), and the window reads it once through the host's door, then follows each change main makes to it. What a pane
// opens in is read against this (pane-profile.ts), so it is read fail-closed:
//  - `waiting`: nothing has been heard yet. Nothing is said of a pane meanwhile, and nothing opens in a named profile;
//  - `listed`: main's list as it said it last (Default is never on it: the desk's profile is always there);
//  - `unreadable`: main could not read its file (its NAMED failed state), the door failed, or what it said was no list.
//    Never an empty list, which would read every named profile as unknown.
// A window with no such door (a browser harness, where main keeps no list) holds no list for good: `absent`.
// BP mend 3 (2026-11-28): a read that fails (the door threw, or main said its named failed state) is ASKED AGAIN, after 1 s
// and then twice as long each time up to a minute, until a read lists or main tells a change: main tells no change while
// its file can't be read, and the notice promises "This page opens again when it can".

export type WindowProfilesState =
  | { readonly is: "waiting" }
  | { readonly is: "listed"; readonly list: BrowserProfiles }
  | { readonly is: "unreadable" }
  | { readonly is: "absent" };

export interface WindowProfiles {
  /** The list as the window holds it now. */
  state(): WindowProfilesState;
  /** Told after every change of `state()`. Returns the unsubscribe. */
  subscribe(fn: () => void): () => void;
  /** Main's door, for the writes the window makes (none in a harness). */
  readonly door: FieldBrowserProfilesHost | undefined;
  dispose(): void;
}

const WAITING: WindowProfilesState = { is: "waiting" };
const UNREADABLE: WindowProfilesState = { is: "unreadable" };
const ABSENT: WindowProfilesState = { is: "absent" };

/** BP mend 3 — how long the window waits before it asks main's list again after the `n`th failed read (from 1): 1 s,
 * twice as long each time, at most a minute. */
export const relistMs = (n: number): number => Math.min(60_000, 1000 * 2 ** Math.max(0, n - 1));

/** A timer the window's list asks again on (a test's own; the window's `setTimeout`). Answers its cancel. */
export type RelistTimer = (ms: number, fn: () => void) => () => void;
const windowTimer: RelistTimer = (ms, fn) => {
  const handle = setTimeout(fn, ms);
  return () => clearTimeout(handle);
};

/** The list held over `door`: read at the start, then each change main tells; a failed read asked again until it lists. */
export function createWindowProfiles(
  door: FieldBrowserProfilesHost | undefined,
  timer: RelistTimer = windowTimer,
): WindowProfiles {
  let now: WindowProfilesState = door === undefined ? ABSENT : WAITING;
  let disposed = false;
  /** a change main told outranks a read still in flight (its answer is older) */
  let told = 0;
  const listeners = new Set<() => void>();
  const set = (next: WindowProfilesState): void => {
    if (disposed) return;
    now = next;
    for (const fn of [...listeners]) fn();
  };
  const listedOf = (said: unknown): WindowProfilesState => {
    const list = BrowserProfiles.safeParse(said);
    return list.success ? { is: "listed", list: list.data } : UNREADABLE;
  };
  let off: (() => void) | undefined;
  let again: (() => void) | undefined;
  let failures = 0;
  if (door !== undefined) {
    try {
      off = door.onChanged((list) => {
        told += 1;
        again?.();
        again = undefined;
        set(listedOf(list));
      });
    } catch {
      off = undefined;
    }
    const ask = (): void => {
      again = undefined;
      if (disposed) return;
      const asked = told;
      const failed = (): void => {
        if (disposed || told !== asked) return;
        set(UNREADABLE);
        failures += 1;
        again = timer(relistMs(failures), ask);
      };
      let answering: ReturnType<FieldBrowserProfilesHost["list"]>;
      try {
        answering = door.list();
      } catch {
        failed();
        return;
      }
      void answering.then((answer) => {
        if (told !== asked) return;
        const read = answer.status === "listed" ? listedOf(answer.list) : UNREADABLE;
        if (read.is === "listed") {
          failures = 0;
          set(read);
        } else failed();
      }, failed);
    };
    ask();
  }
  return {
    state: () => now,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    door,
    dispose() {
      disposed = true;
      off?.();
      again?.();
      again = undefined;
      listeners.clear();
    },
  };
}

let shared: WindowProfiles | undefined;

/** The window's one list, over the host's door (made at its first ask; a harness with no host holds none). */
export function windowProfiles(): WindowProfiles {
  shared ??= createWindowProfiles(peekHost()?.browserProfiles);
  return shared;
}
