import {
  DeskObjectKey,
  ObjectHomeEntry,
  ObjectsHomeGetResult,
  type ObjectsHomeSetParams,
  ObjectsHomeSetResult,
  ObjectsHomeSnapshot,
} from "@vibefield/contracts";
import type { FielddClient } from "@vibefield/fieldd-client";
import { onReconnectedOver } from "../../../reconnect";

// WO-3 (2026-11-27) — the window's side of the per-Mac store: fieldd's three `objects.home.*` doors, which answer this
// desktop's own windows alone. Each answer is read as the contract says (the tolerant reader): one that does not parse
// is refused here, never handed on as a value.

/** WO mend A, 2026-11-28 (A5): a frame as the window takes it: its entries that parse, and in `unread` the keys of those
 * that do not, fieldd's own (WO mend A2, R7) and the window's (each left alone: never read as kept nothing, never written
 * over, never dropped). */
export type HomeFrame = ObjectsHomeSnapshot;

export interface HomeDoor {
  /** One object's kept props, and the desktop this fieldd is. */
  get(docId: string, key: string): Promise<ObjectsHomeGetResult>;
  /** A patch (null takes a prop out), the move's mark, or a drop. */
  set(params: ObjectsHomeSetParams): Promise<ObjectsHomeSetResult>;
  /** A board's kept entries and the desktop this fieldd is: the snapshot first, then each change, whole, and a
   * reconnect's fresh snapshot (WO mend A). `onEnded`: the subscription is over for good on this client (a replay
   * fieldd refused). */
  subscribe(
    docId: string,
    onFrame: (frame: HomeFrame) => void,
    onEnded?: (error: unknown) => void,
  ): Promise<() => void>;
  /** WO mend A (A5): heard each time the window's client is connected again (CP-3's `reconnect.ts`): a subscribe refused
   * as the socket closed under it is asked again then. Absent: no such word (a fake). */
  onReconnected?(listener: () => void): () => void;
}

type DoorClient = Pick<FielddClient, "request" | "subscribe"> &
  Partial<Pick<FielddClient, "onStatusChange" | "status">>;

/** WO mend A, 2026-11-28 (A5, D11): one frame read as its contract says, entry by entry: a frame whose envelope does not
 * parse is no frame; one entry that does not parse drops that entry, never the frame (it is named in `unread` when its
 * key reads). */
export function readHomeFrame(payload: unknown): HomeFrame | undefined {
  const whole = ObjectsHomeSnapshot.safeParse(payload);
  // WO mend A2 (R7): fieldd names the entries it cannot read itself; the window adds those it cannot read here
  if (whole.success) return { ...whole.data, unread: whole.data.unread ?? [] };
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return undefined;
  const {
    entries,
    unread: named,
    ...rest
  } = payload as {
    readonly entries?: unknown;
    readonly unread?: unknown;
  };
  if (!Array.isArray(entries)) return undefined;
  const envelope = ObjectsHomeSnapshot.safeParse({ ...rest, entries: [] });
  if (!envelope.success) return undefined;
  // WO mend A3, 2026-11-28 (T7): the keys fieldd names unread are read one by one, never with the envelope: a list past
  // the contract's bound (or one bad key) drops none of the frame, only what is not a key
  const fielddUnread: string[] = [];
  if (Array.isArray(named))
    for (const raw of named) {
      const key = DeskObjectKey.safeParse(raw);
      if (key.success) fielddUnread.push(key.data);
    }
  const good: ObjectHomeEntry[] = [];
  const unread: string[] = [];
  for (const raw of entries) {
    const entry = ObjectHomeEntry.safeParse(raw);
    if (entry.success) {
      good.push(entry.data);
      continue;
    }
    const key = DeskObjectKey.safeParse((raw as { readonly key?: unknown } | null)?.key);
    if (key.success) unread.push(key.data);
  }
  return { ...envelope.data, entries: good, unread: [...fielddUnread, ...unread] };
}

const read = <T>(
  schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } },
  value: unknown,
  method: string,
): T => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(`${method} answered what its contract does not say`);
  return parsed.data;
};

export function homeDoorOver(client: DoorClient): HomeDoor {
  return {
    get: async (docId, key) =>
      read(
        ObjectsHomeGetResult,
        await client.request("objects.home.get", { docId, key }),
        "objects.home.get",
      ),
    set: async (params) =>
      read(
        ObjectsHomeSetResult,
        await client.request("objects.home.set", params),
        "objects.home.set",
      ),
    subscribe: async (docId, onFrame, onEnded) => {
      // whole frames: one that arrives before the snapshot is answered must not be overwritten by it
      let ready = false;
      const early: unknown[] = [];
      const take = (payload: unknown): void => {
        const frame = readHomeFrame(payload);
        if (frame !== undefined) onFrame(frame);
      };
      const subscription = await client.subscribe(
        "objects.home.subscribe",
        { docId },
        // a delta and a reconnect's fresh snapshot (the client's replay) are each a whole frame (WO mend A, A5)
        (payload) => {
          if (ready) take(payload);
          else early.push(payload);
        },
        onEnded === undefined ? undefined : { onEnded },
      );
      take(subscription.snapshot);
      ready = true;
      for (const payload of early) take(payload);
      return () => subscription.unsubscribe();
    },
    onReconnected: (listener) =>
      typeof client.onStatusChange === "function"
        ? onReconnectedOver(client as FielddClient)(listener)
        : () => undefined,
  };
}
